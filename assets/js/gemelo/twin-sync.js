// Sincronización del gemelo REAL con los eventos WSS de la API. PURO: sin DOM, sin red, sin reloj propio.
// Clasifica cada mensaje y decide qué debe hacer el gemelo; quien lo usa (main.js) aplica la decisión solo
// en modo REAL armado. Contratos tomados del código de vehiculo_iot_api (routes/operaciones.py,
// services/demo_executor.py, routes/websocket.py); NO se inventan campos.
//
// Significado de cada evento (práctica 5.4, 1.5):
//   comando_individual            ORDEN DESPACHADA (solo la reciben observadores con recibir_comandos=1 cuando no
//                                 hay ESP). No es ejecución: el gemelo NO se mueve; se guarda su código.
//   comando_individual_completado EJECUCIÓN REPORTADA. estado = procesado_por_firmware (el ESP confirmó) o
//                                 entregado_a_observadores (sin ESP: solo simulación). Trae id_comando, no código.
//                                 comando = APAGAR_TODO e id_comando = null → DETENER.
//   comando_demo                  paso de una demo con codigo y duracion_ms.
//   estado_inicial                TELEMETRÍA del último estado registrado en RDS (no es pose medida).
//   dispositivo_estado            el ESP se conectó o desconectó.
// Ningún evento trae número de secuencia ni marca de tiempo: la correlación es por id_solicitud y por la
// generación de DETENER local (una orden pedida ANTES del último DETENER llega obsoleta).
import { EXCLUDED_CODES, MOTIONS, SAFETY, STOP_CODE, TOGGLES } from './twin-config.js';

export const KNOWN_TYPES = Object.freeze([
  'estado_inicial', 'dispositivo_estado', 'estado_actualizado', 'comando_individual', 'comando_individual_completado',
  'comando_demo', 'demo_iniciada', 'demo_completada', 'demo_cancelada', 'demo_error', 'reserva_finalizada', 'error'
]);
const REPORTED_STATES = Object.freeze(['procesado_por_firmware', 'entregado_a_observadores']);
const isCode = (c) => Number.isInteger(c) && (c === STOP_CODE || Boolean(MOTIONS[c]) || Boolean(TOGGLES[c]));

/**
 * @param {object} o
 * @param {number} o.vehicleId unidad que representa el gemelo
 * @param {number} [o.maxSeen] tamaño de la memoria de id_solicitud (duplicados)
 * @param {number} [o.staleMs] una respuesta a una orden propia que tarde más que esto es obsoleta
 */
export function createTwinSync({ vehicleId, maxSeen = 300, staleMs = 6000 } = {}) {
  const seen = new Map();       // id_solicitud → tipo ya aplicado
  const codesByRequest = new Map(); // id_solicitud → código (de comando_individual o de una orden propia)
  const own = new Map();        // id_solicitud → { code, generation, sentAt }
  let catalog = new Map();      // id_comando → código (catálogo REAL de la unidad)
  let generation = 0;           // sube con cada DETENER local

  const remember = (map, key, value) => {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > maxSeen) map.delete(map.keys().next().value);
  };

  /** Catálogo real: [{id_comando, codigo}] → mapa id → código. */
  function setCatalog(list) {
    catalog = new Map((list || []).filter((c) => Number.isInteger(c?.id_comando) && Number.isInteger(c?.codigo)).map((c) => [c.id_comando, c.codigo]));
  }
  /** Una orden propia aceptada por la API (respuesta REST con id_solicitud). No mueve el gemelo. */
  function registerRequest(id, code, sentAt) {
    if (typeof id !== 'string' || !id) return;
    remember(own, id, { code, generation, sentAt });
    remember(codesByRequest, id, code);
  }
  /** DETENER local: toda orden propia anterior queda obsoleta. */
  function markStop() { generation += 1; }
  /** Reconexión: se olvida lo pendiente para no reproducir órdenes antiguas. */
  function resetPending() { own.clear(); codesByRequest.clear(); generation += 1; }

  const ignore = (reason, extra = {}) => ({ action: 'ignore', reason, ...extra });

  /**
   * Clasifica un mensaje WSS ya parseado.
   * @param {unknown} msg
   * @param {number} receivedAt performance.now() al recibirlo
   * @returns {{action:'ignore'|'motion'|'stop'|'toggle'|'dispatch'|'state'|'device'|'info', reason?:string, code?:number,
   *            phase?:string, durationMs?:number, requestId?:string, own?:boolean, firmware?:boolean, latencyMs?:number}}
   */
  function classify(msg, receivedAt) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return ignore('no es un objeto JSON');
    const tipo = msg.tipo;
    if (typeof tipo !== 'string' || !KNOWN_TYPES.includes(tipo)) return ignore(`tipo desconocido: ${String(tipo)}`);
    if (Object.hasOwn(msg, 'id_vehiculo') && Number(msg.id_vehiculo) !== vehicleId) return ignore(`otra unidad (${msg.id_vehiculo})`);

    if (tipo === 'estado_inicial') {
      const e = Array.isArray(msg.estado) ? msg.estado[0] : null;
      return { action: 'state', reason: 'último estado registrado en RDS (telemetría, no pose medida)', lastCommand: e?.comando ?? e?.id_comando ?? null, connected: e?.conectado ?? null };
    }
    if (tipo === 'dispositivo_estado') {
      return typeof msg.conectado === 'boolean' ? { action: 'device', connected: msg.conectado } : ignore('dispositivo_estado sin "conectado" booleano');
    }

    const id = msg.id_solicitud;
    if (tipo === 'comando_individual' || tipo === 'comando_individual_completado' || tipo === 'comando_demo') {
      if (typeof id !== 'string' || !id) return ignore('sin id_solicitud');
    }

    if (tipo === 'comando_individual') {
      const code = msg.codigo;
      if (!Number.isInteger(code)) return ignore('comando_individual sin código entero');
      remember(codesByRequest, id, code);
      return { action: 'dispatch', code, requestId: id, reason: 'orden despachada (aún no es ejecución)' };
    }

    if (tipo === 'comando_individual_completado' || tipo === 'comando_demo') {
      const key = `${tipo}:${id}`;
      if (seen.has(key)) return ignore('evento duplicado', { requestId: id });
      let code; let durationMs = SAFETY.maxMoveMs; let firmware = false; let phase;
      if (tipo === 'comando_demo') {
        code = msg.codigo;
        if (!Number.isInteger(msg.duracion_ms) || msg.duracion_ms <= 0) return ignore('comando_demo sin duracion_ms válida');
        durationMs = Math.min(msg.duracion_ms, SAFETY.maxMoveMs);
        phase = 'demo';
      } else {
        if (!REPORTED_STATES.includes(msg.estado)) return ignore(`estado no reconocido: ${String(msg.estado)}`);
        firmware = msg.estado === 'procesado_por_firmware';
        phase = firmware ? 'reportado por firmware' : 'entregado sin firmware';
        if (msg.comando === 'APAGAR_TODO' || msg.id_comando === null) code = STOP_CODE;
        else code = catalog.get(msg.id_comando) ?? codesByRequest.get(id);
        if (code === undefined) return ignore(`id_comando ${msg.id_comando} no está en el catálogo cargado`, { requestId: id });
      }
      if (!isCode(code)) return ignore(`código ${code} sin movimiento en el gemelo`);
      if (EXCLUDED_CODES.includes(code)) return ignore(`código ${code} excluido`);
      remember(seen, key, true);
      const mine = own.get(id);
      let latencyMs;
      if (mine) {
        latencyMs = receivedAt - mine.sentAt;
        if (code !== STOP_CODE && mine.generation !== generation) return ignore('obsoleto: hubo un DETENER después de pedirlo', { requestId: id, code });
        if (code !== STOP_CODE && latencyMs > staleMs) return ignore(`obsoleto: llegó ${Math.round(latencyMs)} ms después de pedirlo`, { requestId: id, code });
      }
      const base = { code, phase, durationMs, requestId: id, own: Boolean(mine), firmware, latencyMs };
      if (code === STOP_CODE) return { action: 'stop', ...base };
      if (TOGGLES[code]) return { action: 'toggle', ...base };
      return { action: 'motion', ...base };
    }

    return { action: 'info', reason: tipo };
  }

  return { classify, setCatalog, registerRequest, markStop, resetPending, get generation() { return generation; } };
}
