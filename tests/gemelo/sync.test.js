import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTwinSync } from '../../assets/js/gemelo/twin-sync.js';

const CATALOGO = [
  { id_comando: 101, codigo: 1 }, { id_comando: 112, codigo: 12 }, { id_comando: 108, codigo: 8 }, { id_comando: 113, codigo: 13 }
];
const sync = () => { const s = createTwinSync({ vehicleId: 1 }); s.setCatalog(CATALOGO); return s; };
const done = (over = {}) => ({ tipo: 'comando_individual_completado', id_vehiculo: 1, id_solicitud: 'a', id_comando: 112, comando: 'AVANZAR', estado: 'procesado_por_firmware', ...over });

test('ejecución reportada por firmware → movimiento con el código del catálogo', () => {
  const r = sync().classify(done(), 0);
  assert.equal(r.action, 'motion'); assert.equal(r.code, 12); assert.equal(r.firmware, true);
});

test('entregado a observadores (sin ESP) → movimiento marcado sin firmware', () => {
  const r = sync().classify(done({ estado: 'entregado_a_observadores' }), 0);
  assert.equal(r.action, 'motion'); assert.equal(r.firmware, false);
});

test('APAGAR_TODO → stop', () => {
  assert.equal(sync().classify(done({ id_comando: null, comando: 'APAGAR_TODO' }), 0).action, 'stop');
});

test('duplicados se ignoran', () => {
  const s = sync();
  assert.equal(s.classify(done(), 0).action, 'motion');
  const r = s.classify(done(), 5);
  assert.equal(r.action, 'ignore'); assert.match(r.reason, /duplicado/);
});

test('otra unidad, tipo desconocido, JSON raro y sin id_solicitud se ignoran', () => {
  const s = sync();
  assert.match(s.classify(done({ id_vehiculo: 2 }), 0).reason, /otra unidad/);
  assert.match(s.classify({ tipo: 'hackeo', id_vehiculo: 1 }, 0).reason, /desconocido/);
  assert.equal(s.classify(null, 0).action, 'ignore');
  assert.equal(s.classify([1, 2], 0).action, 'ignore');
  assert.match(s.classify(done({ id_solicitud: undefined }), 0).reason, /id_solicitud/);
  assert.match(s.classify(done({ estado: 'otro' }), 0).reason, /estado/);
});

test('id_comando fuera del catálogo o código excluido (13) se ignora', () => {
  const s = sync();
  assert.match(s.classify(done({ id_comando: 999 }), 0).reason, /catálogo/);
  assert.equal(s.classify(done({ id_solicitud: 'b', id_comando: 113 }), 0).action, 'ignore');
});

test('comando_individual es despacho, no ejecución; aporta el código para el completado', () => {
  const s = createTwinSync({ vehicleId: 1 }); // sin catálogo
  const d = s.classify({ tipo: 'comando_individual', id_vehiculo: 1, id_solicitud: 'z', id_comando: 7, codigo: 3, comando: 'BAJAR' }, 0);
  assert.equal(d.action, 'dispatch');
  const r = s.classify(done({ id_solicitud: 'z', id_comando: 7 }), 10);
  assert.equal(r.action, 'motion'); assert.equal(r.code, 3);
});

test('orden propia pedida antes de un DETENER llega obsoleta y no se reproduce', () => {
  const s = sync();
  s.registerRequest('p1', 12, 0);
  s.markStop();
  const r = s.classify(done({ id_solicitud: 'p1' }), 100);
  assert.equal(r.action, 'ignore'); assert.match(r.reason, /obsoleto/);
});

test('orden propia tardía (más de staleMs) es obsoleta; a tiempo se mide la latencia', () => {
  const s = sync();
  s.registerRequest('p2', 12, 0);
  assert.match(s.classify(done({ id_solicitud: 'p2' }), 9000).reason, /obsoleto/);
  s.registerRequest('p3', 12, 1000);
  const ok = s.classify(done({ id_solicitud: 'p3' }), 1250);
  assert.equal(ok.action, 'motion'); assert.equal(ok.own, true); assert.equal(ok.latencyMs, 250);
});

test('tras reconectar se olvida lo pendiente (sin replay)', () => {
  const s = sync();
  s.registerRequest('p4', 12, 0);
  s.resetPending();
  const r = s.classify(done({ id_solicitud: 'p4' }), 10);
  // ya no es "propia": se trata como evento externo válido, pero nunca se reenvía nada
  assert.equal(r.own, false);
});

test('comando_demo usa su duración (acotada) y toggles se distinguen', () => {
  const s = sync();
  const r = s.classify({ tipo: 'comando_demo', id_vehiculo: 1, id_solicitud: 'd1', codigo: 1, duracion_ms: 99999 }, 0);
  assert.equal(r.action, 'motion'); assert.equal(r.durationMs, 3000);
  assert.equal(s.classify(done({ id_solicitud: 't', id_comando: 108 }), 0).action, 'toggle');
});

test('estado_inicial es telemetría, no movimiento', () => {
  const r = sync().classify({ tipo: 'estado_inicial', id_vehiculo: 1, estado: [{ comando: 'AVANZAR', conectado: true }] }, 0);
  assert.equal(r.action, 'state');
});
