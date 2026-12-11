import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKinematics, RAD } from '../../assets/js/gemelo/twin-kinematics.js';
import { createTwinMotion, describeCode, motionRates } from '../../assets/js/gemelo/twin-motion.js';
import { JOINTS, SAFETY, TRACKS } from '../../assets/js/gemelo/twin-config.js';

const setup = () => { const k = createKinematics(); return { k, m: createTwinMotion({ kinematics: k }) }; };
const run = (m, fromMs, toMs, stepMs = 16) => {
  const ev = [];
  for (let t = fromMs + stepMs; t <= toMs; t += stepMs) ev.push(...m.step(stepMs / 1000, t));
  return ev;
};

test('cada código real del catálogo tiene un movimiento definido; 13 no', () => {
  for (const c of [1, 2, 3, 4, 9, 10, 11, 12]) assert.ok(['joint', 'drive', 'turn'].includes(describeCode(c).kind), `código ${c}`);
  for (const c of [5, 6, 7, 8]) assert.equal(describeCode(c).kind, 'toggle');
  assert.equal(describeCode(0).kind, 'stop');
  assert.equal(describeCode(13), null);
  assert.equal(describeCode(99), null);
});

test('giro de orugas: velocidades opuestas y ω coincide con la tasa configurada', () => {
  const r = motionRates(describeCode(4));
  assert.ok(r.vR > 0 && r.vL < 0);
  const omega = (r.vR - r.vL) / TRACKS.separationCm;
  assert.ok(Math.abs(omega - TRACKS.turnRateDegS * RAD) < 1e-9);
});

test('movimiento continuo: avanza mientras dura y se detiene al vencer la duración autorizada', () => {
  const { k, m } = setup();
  m.start({ code: 12, durationMs: 1000, origin: 'test', now: 0 });
  const ev = run(m, 0, 2000);
  assert.ok(ev.some((e) => e.type === 'deadline'));
  assert.equal(m.status.active, null);
  // 1 s a 3 cm/s ≈ 3 cm (no se integra más allá del plazo aunque sigan llegando cuadros)
  assert.ok(Math.abs(k.pose.x - TRACKS.driveSpeedCmS * 1) < 0.06, `x=${k.pose.x}`);
});

test('la duración se acota al máximo autorizado aunque se pida más', () => {
  const { m } = setup();
  m.start({ code: 1, durationMs: 60000, now: 0 });
  assert.equal(m.status.active.deadline, SAFETY.maxMoveMs);
});

test('STOP detiene de inmediato y no se reanuda solo', () => {
  const { k, m } = setup();
  m.start({ code: 11, now: 0 });
  run(m, 0, 200);
  const a = k.pose.turret;
  m.start({ code: 0, now: 200 });
  run(m, 200, 1000);
  assert.equal(k.pose.turret, a);
  assert.equal(m.status.active, null);
});

test('alcanzar el límite detiene el movimiento y emite "limit"', () => {
  const { k, m } = setup();
  m.start({ code: 11, durationMs: 3000, now: 0 });
  const ev = run(m, 0, 3000);
  assert.ok(ev.some((e) => e.type === 'limit' && e.kind === 'turret'));
  assert.ok(Math.abs(k.pose.turret - JOINTS.turret.maxDeg * RAD) < 1e-9);
});

test('pestaña congelada: se pone al día en subpasos sin pasar el plazo autorizado', () => {
  const { k, m } = setup();
  m.start({ code: 12, durationMs: 3000, now: 0 });
  const ev = m.step(5, 5000);
  assert.ok(Math.abs(k.pose.x - TRACKS.driveSpeedCmS * 3) < 1e-6);
  assert.ok(ev.some((e) => e.type === 'deadline'));
  assert.equal(m.status.active, null);
});

test('pestaña congelada: los límites se respetan en cada subpaso', () => {
  const { k, m } = setup();
  m.start({ code: 11, durationMs: 3000, now: 0 });
  const ev = m.step(5, 5000);
  assert.ok(ev.some((e) => e.type === 'limit' && e.kind === 'turret'));
  assert.ok(k.pose.turret <= JOINTS.turret.maxDeg * RAD + 1e-9);
});

test('tras volver de oculto (primer cuadro dt=0) integra el tiempo real transcurrido', () => {
  const { k, m } = setup();
  m.start({ code: 12, durationMs: 2000, now: 0 });
  m.step(0, 1500); // primer cuadro tras reanudar: no integra
  m.step(0.016, 1516);
  assert.ok(Math.abs(k.pose.x - TRACKS.driveSpeedCmS * 1.516) < 1e-6);
});

test('velocidad ×2 (toggle 7) duplica la tasa estimada', () => {
  const a = setup(); const b = setup();
  b.m.start({ code: 7, now: 0 });
  a.m.start({ code: 12, durationMs: 500, now: 0 }); b.m.start({ code: 12, durationMs: 500, now: 0 });
  run(a.m, 0, 600); run(b.m, 0, 600);
  assert.ok(Math.abs(b.k.pose.x - 2 * a.k.pose.x) < 1e-6);
});

test('la luz alterna con el código 8 sin mover articulaciones', () => {
  const { k, m } = setup();
  const before = k.pose;
  const lamp = m.status.lamp;
  m.start({ code: 8, now: 0 });
  assert.equal(m.status.lamp, !lamp);
  assert.deepEqual(k.pose, before);
});

test('código desconocido se rechaza', () => {
  const { m } = setup();
  assert.equal(m.start({ code: 42, now: 0 }).ok, false);
});
