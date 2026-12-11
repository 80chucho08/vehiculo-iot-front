import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputController } from '../../assets/js/gemelo/input-controller.js';
import { createKinematics } from '../../assets/js/gemelo/twin-kinematics.js';
import { createTwinMotion } from '../../assets/js/gemelo/twin-motion.js';
import { createTwinSync } from '../../assets/js/gemelo/twin-sync.js';

function fakeTimers() {
  let t = 0; let id = 0; const q = new Map();
  return {
    now: () => t,
    setTimeout(fn, ms) { id += 1; q.set(id, { fn, at: t + ms }); return id; },
    clearTimeout(i) { q.delete(i); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...q.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        q.delete(next[0]); t = next[1].at; next[1].fn();
      }
      t = end;
    }
  };
}
const tick = () => new Promise((r) => setImmediate(r));

function setup({ rest = {}, canArm = () => ({ ok: true }) } = {}) {
  const timers = fakeTimers();
  const motion = createTwinMotion({ kinematics: createKinematics() });
  const sync = createTwinSync({ vehicleId: 1 });
  const calls = [];
  const r = {
    supports: () => true,
    execute: async (code) => { calls.push(['exec', code]); return { estado: 'procesado_por_firmware', id_solicitud: `id-${calls.length}` }; },
    stop: async () => { calls.push(['stop']); return { estado: 'procesado_por_firmware' }; },
    ...rest
  };
  const c = createInputController({ motion, rest: r, sync, canArm, now: timers.now, timers });
  return { c, motion, calls, timers };
}

test('DEMO: la orden mueve el simulador y NO genera tráfico REST', () => {
  const { c, motion, calls } = setup();
  assert.equal(c.state.mode, 'DEMO');
  c.intent('joystick', { type: 'move', code: 12 });
  assert.equal(motion.status.active.code, 12);
  assert.equal(calls.length, 0);
});

test('solo la fuente activa manda; las demás se ignoran', () => {
  const { c, motion } = setup();
  assert.equal(c.intent('gestos', { type: 'move', code: 12 }), false);
  assert.equal(motion.status.active, null);
});

test('cambiar de fuente o de modalidad detiene el movimiento', () => {
  const { c, motion } = setup();
  c.intent('joystick', { type: 'move', code: 1 });
  c.setSource('voz');
  assert.equal(motion.status.active, null);
  c.setSource('joystick');
  c.intent('joystick', { type: 'move', code: 1 });
  c.setMode('REAL');
  assert.equal(motion.status.active, null);
});

test('REAL inicia desarmado: no envía nada hasta armar', async () => {
  const { c, calls } = setup();
  c.setMode('REAL');
  await tick();
  calls.length = 0; // el DETENER de cambio de modo no cuenta aquí
  assert.equal(c.intent('joystick', { type: 'move', code: 12 }), false);
  assert.equal(calls.length, 0);
});

test('armar exige los requisitos (canArm)', () => {
  const { c } = setup({ canArm: () => ({ ok: false, reason: 'WSS desconectado' }) });
  c.setMode('REAL');
  assert.equal(c.arm().ok, false);
  assert.equal(c.state.armed, false);
});

test('REAL armado: envía REST pero el gemelo NO se mueve por la respuesta HTTP', async () => {
  const { c, motion, calls } = setup();
  c.setMode('REAL'); await tick(); calls.length = 0;
  c.arm();
  c.intent('joystick', { type: 'move', code: 12 });
  await tick();
  assert.deepEqual(calls, [['exec', 12]]);
  assert.equal(motion.status.active, null);
  assert.equal(c.state.accepted.code, 12);
});

test('REAL: al vencer la duración autorizada se pide DETENER automáticamente', async () => {
  const { c, calls, timers } = setup();
  c.setMode('REAL'); await tick(); calls.length = 0;
  c.arm();
  c.intent('voz', { type: 'move', code: 1 }); // no es la fuente activa
  c.setSource('voz'); await tick(); calls.length = 0;
  c.intent('voz', { type: 'move', code: 1, durationMs: 700 });
  await tick();
  timers.advance(700); await tick();
  assert.deepEqual(calls, [['exec', 1], ['stop']]);
});

test('error incierto de red en un movimiento → DETENER de seguridad, sin reintentar el movimiento', async () => {
  const err = Object.assign(new Error('timeout'), { kind: 'timeout' });
  const { c, calls } = setup({ rest: { execute: async (code) => { calls.push(['exec', code]); throw err; } } });
  c.setMode('REAL'); await tick(); calls.length = 0;
  c.arm();
  c.intent('joystick', { type: 'move', code: 12 });
  await tick(); await tick();
  assert.deepEqual(calls, [['exec', 12], ['stop']]);
});

test('DETENER sin confirmar se reintenta UNA vez y luego se informa "no confirmado"', async () => {
  const err = Object.assign(new Error('red'), { kind: 'network' });
  const { c, calls } = setup({ rest: { stop: async () => { calls.push(['stop']); throw err; } } });
  c.setMode('REAL'); await tick(); await tick(); calls.length = 0;
  await c.stop('prueba');
  assert.equal(calls.length, 2);
  assert.equal(c.state.stop.state, 'no confirmado');
});

test('pérdida de WSS en REAL desarma, detiene y exige rearme manual', async () => {
  const { c, calls } = setup();
  c.setMode('REAL'); await tick(); c.arm();
  calls.length = 0;
  c.connectionLost('WSS cerrado');
  await tick();
  assert.equal(c.state.armed, false);
  assert.deepEqual(calls, [['stop']]);
  assert.equal(c.intent('joystick', { type: 'move', code: 12 }), false);
});

test('STOP se acepta desde cualquier fuente aunque no sea la activa', () => {
  const { c, motion } = setup();
  c.intent('joystick', { type: 'move', code: 11 });
  c.intent('voz', { type: 'stop', reason: 'alto por voz' });
  assert.equal(motion.status.active, null);
});

test('frecuencia limitada: una orden en vuelo a la vez, la más reciente espera su turno', async () => {
  let release;
  const { c, calls } = setup({ rest: { execute: (code) => { calls.push(['exec', code]); return new Promise((r) => { release = () => r({ id_solicitud: 'x' }); }); } } });
  c.setMode('REAL'); await tick(); calls.length = 0; c.arm();
  c.intent('joystick', { type: 'move', code: 12 });
  c.intent('joystick', { type: 'move', code: 10 });
  c.intent('joystick', { type: 'move', code: 4 });
  assert.deepEqual(calls, [['exec', 12]]);
  release(); await tick(); await tick();
  assert.deepEqual(calls.map((x) => x[1]), [12]); // espera minCommandGapMs (timer falso)
});
