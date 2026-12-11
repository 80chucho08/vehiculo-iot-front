import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStabilizer } from '../../assets/js/gemelo/fuentes/estabilizador.js';

const mk = () => createStabilizer({ stableMs: 250, lossMs: 200 });
const feed = (s, from, to, cand, step = 20) => { const out = []; for (let t = from; t <= to; t += step) { const r = s.update(t, cand); if (r) out.push({ t, ...r }); } return out; };

test('un gesto breve (<250 ms) no activa movimiento', () => {
  const s = mk();
  assert.deepEqual(feed(s, 0, 200, { kind: 'move', code: 12 }), []);
});

test('un gesto sostenido 250 ms activa una sola vez', () => {
  const s = mk();
  const out = feed(s, 0, 1000, { kind: 'move', code: 12 });
  assert.equal(out.length, 1); assert.equal(out[0].type, 'move'); assert.ok(out[0].t >= 250);
});

test('neutral sostenido 200 ms con movimiento activo → DETENER', () => {
  const s = mk();
  feed(s, 0, 400, { kind: 'move', code: 12 });
  const out = feed(s, 420, 800, { kind: 'none', reason: 'manos perdidas' });
  assert.equal(out.length, 1); assert.equal(out[0].type, 'stop');
});

test('un parpadeo de neutral (<200 ms) no detiene', () => {
  const s = mk();
  feed(s, 0, 400, { kind: 'move', code: 12 });
  assert.deepEqual(feed(s, 420, 560, { kind: 'none' }), []);
  assert.deepEqual(feed(s, 580, 800, { kind: 'move', code: 12 }), []);
});

test('puño = DETENER inmediato, una vez por gesto', () => {
  const s = mk();
  feed(s, 0, 400, { kind: 'move', code: 1 });
  const out = feed(s, 420, 900, { kind: 'stop' });
  assert.equal(out.length, 1); assert.equal(out[0].t, 420);
});

test('toggle (pinza) se dispara una vez; hay que soltar para repetir', () => {
  const s = mk();
  assert.equal(feed(s, 0, 2000, { kind: 'toggle', code: 8 }).length, 1);
  feed(s, 2020, 2300, { kind: 'none' });
  assert.equal(feed(s, 2320, 2800, { kind: 'toggle', code: 8 }).length, 1);
});
