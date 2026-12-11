// Controlador común de entradas del gemelo (práctica 5.4, 8.1 y 9). Sin DOM: recibe intenciones de las cuatro
// fuentes (joystick, gestos, giroscopio, voz) y decide qué hacer según la modalidad DEMO/REAL.
//
//  - Una sola fuente activa. Cambiar de fuente o de modalidad = DETENER.
//  - DEMO (predeterminado): las órdenes van SOLO al simulador local; no sale ninguna petición de movimiento.
//  - REAL: exige armado explícito. Las órdenes van por REST; el gemelo NO se mueve por el clic ni por la
//    respuesta HTTP: espera el evento WSS (main.js → twin-sync.js). Cada movimiento tiene una duración
//    autorizada; al vencer se pide DETENER. Nunca se reintenta un movimiento automáticamente.
//  - STOP es prioritario: detiene la animación al instante y pide la parada física aunque el sistema esté
//    desarmado; si no hay confirmación, lo dice (no presupone que llegó).
import { SAFETY } from './twin-config.js';
import { describeCode } from './twin-motion.js';

export const SOURCES = Object.freeze(['joystick', 'gestos', 'giroscopio', 'voz']);
export const MODES = Object.freeze({ DEMO: 'DEMO', REAL: 'REAL' });

/**
 * @param {object} o
 * @param {{start:Function, stop:Function}} o.motion    twin-motion (simulador local)
 * @param {{execute:(code:number)=>Promise<any>, stop:()=>Promise<any>, supports:(code:number)=>boolean}} o.rest
 * @param {{registerRequest:Function, markStop:Function}} o.sync
 * @param {() => {ok:boolean, reason?:string}} o.canArm  requisitos de REAL (sesión, catálogo, API y WSS)
 * @param {(e:object)=>void} [o.onChange]
 * @param {(msg:string, level?:string)=>void} [o.log]
 * @param {() => number} [o.now]
 * @param {{setTimeout:Function, clearTimeout:Function}} [o.timers]
 */
export function createInputController({
  motion, rest, sync, canArm, onChange = () => {}, log = () => {},
  now = () => performance.now(), timers = globalThis, safety = SAFETY
}) {
  const st = {
    mode: MODES.DEMO, armed: false, source: 'joystick',
    requested: null,   // { code, label, source, at }
    accepted: null,    // { code, requestId, at, estado }
    reported: null,    // { code, phase, at, firmware }  (lo llena main.js con el evento WSS)
    stop: null,        // { state: 'solicitado'|'aceptado'|'no confirmado'|'rechazado', reason, at }
    inFlight: false, lastSentAt: -Infinity, activeRealCode: null
  };
  let autoStopTimer = null;
  let pendingTimer = null;
  let desired = null; // última intención REAL que esperaba turno (gana la más reciente)
  let stopPromise = null;

  const emit = () => { try { onChange(snapshot()); } catch (e) { console.warn(e); } };
  const snapshot = () => ({ ...st });

  function clearTimers() {
    timers.clearTimeout(autoStopTimer); autoStopTimer = null;
    timers.clearTimeout(pendingTimer); pendingTimer = null;
    desired = null;
  }

  function setSource(name) {
    if (!SOURCES.includes(name) || name === st.source) return;
    void stop(`cambio de modalidad a ${name}`);
    st.source = name;
    log(`Fuente activa: ${name}. Las demás se ignoran.`, 'info');
    emit();
  }

  function setMode(mode) {
    if (!Object.values(MODES).includes(mode) || mode === st.mode) return;
    void stop(`cambio a ${mode}`);
    st.mode = mode; st.armed = false;
    st.requested = null; st.accepted = null; st.reported = null;
    log(mode === MODES.DEMO ? 'DEMO: las órdenes solo mueven el simulador; no sale tráfico físico.' : 'REAL seleccionado: DESARMADO. Verifica la zona y arma manualmente.', mode === MODES.DEMO ? 'info' : 'warn');
    emit();
  }

  function arm() {
    if (st.mode !== MODES.REAL) return { ok: false, reason: 'Solo se arma en REAL.' };
    const c = canArm();
    if (!c.ok) { log(`No se puede armar: ${c.reason}`, 'err'); return c; }
    st.armed = true;
    log('REAL ARMADO: las órdenes se envían a la API.', 'warn');
    emit();
    return { ok: true };
  }

  function disarm(reason) {
    const was = st.armed;
    st.armed = false;
    clearTimers();
    if (was) log(`REAL DESARMADO: ${reason}. Rearme manual requerido.`, 'warn');
    emit();
  }

  /**
   * Intención de una fuente.
   * @param {string} source
   * @param {{type:'move', code:number, durationMs?:number} | {type:'toggle', code:number} | {type:'stop', reason?:string}} it
   */
  function intent(source, it) {
    if (it?.type === 'stop') {
      // STOP se acepta de cualquier fuente (es prioritario).
      return stop(it.reason || `DETENER desde ${source}`);
    }
    if (source !== st.source) { log(`Ignorado: ${source} no es la fuente activa (${st.source}).`, 'info'); return false; }
    const d = describeCode(it?.code);
    if (!d || d.kind === 'stop') { log(`Ignorado: código ${it?.code} no autorizado.`, 'err'); return false; }
    const durationMs = d.kind === 'toggle' ? 0 : Math.min(Number(it.durationMs) || safety.maxMoveMs, safety.maxMoveMs);
    st.requested = { code: d.code, label: d.label, source, at: now() };

    if (st.mode === MODES.DEMO) {
      const r = motion.start({ code: d.code, durationMs, origin: `${source} (DEMO)`, now: now() });
      if (r.ok) { st.accepted = { code: d.code, requestId: null, at: now(), estado: 'simulador local' }; st.reported = { code: d.code, phase: 'simulado (DEMO)', at: now(), firmware: false }; }
      emit();
      return r.ok;
    }

    if (!st.armed) { log('REAL desarmado: la orden no se envió.', 'err'); emit(); return false; }
    if (!rest.supports(d.code)) { log(`El código ${d.code} no está en el catálogo real de la unidad.`, 'err'); emit(); return false; }
    if (d.kind !== 'toggle' && st.activeRealCode === d.code && !st.inFlight) return false; // ya está en curso
    desired = { code: d.code, kind: d.kind, durationMs, source };
    pump();
    emit();
    return true;
  }

  /** Envía la intención pendiente si no hay otra en vuelo y respeta la frecuencia máxima. */
  function pump() {
    if (!desired || st.inFlight || stopPromise || !st.armed) return;
    const wait = st.lastSentAt + safety.minCommandGapMs - now();
    if (wait > 0) { timers.clearTimeout(pendingTimer); pendingTimer = timers.setTimeout(() => { pendingTimer = null; pump(); }, wait); return; }
    const job = desired; desired = null;
    void send(job);
  }

  async function send(job) {
    st.inFlight = true; st.lastSentAt = now();
    const sentAt = now();
    const myStopGen = stopGeneration;
    emit();
    try {
      const r = await rest.execute(job.code);
      if (myStopGen !== stopGeneration) return; // llegó después de un DETENER: no cuenta
      st.accepted = { code: job.code, requestId: r?.id_solicitud ?? null, at: now(), estado: r?.estado ?? 'aceptado', latencyMs: now() - sentAt };
      sync.registerRequest(r?.id_solicitud, job.code, sentAt);
      if (job.kind !== 'toggle') {
        st.activeRealCode = job.code;
        timers.clearTimeout(autoStopTimer);
        autoStopTimer = timers.setTimeout(() => { autoStopTimer = null; void stop(`duración autorizada (${job.durationMs} ms) vencida`); }, job.durationMs);
      }
      log(`API aceptó ${describeCode(job.code).label} (${r?.estado ?? 'sin estado'}). Esperando el evento WSS…`, 'ok');
    } catch (error) {
      if (myStopGen !== stopGeneration) return;
      log(`La API no aceptó ${describeCode(job.code).label}: ${error?.message || error}`, 'err');
      // Si no se sabe si llegó (red/tiempo), se pide DETENER por seguridad. Nunca se reintenta el movimiento.
      if (job.kind !== 'toggle' && ['timeout', 'network', 'abort'].includes(error?.kind)) void stop('seguridad: respuesta incierta de la API');
    } finally {
      if (myStopGen === stopGeneration) { st.inFlight = false; emit(); pump(); }
    }
  }

  let stopGeneration = 0;
  /**
   * DETENER prioritario. Siempre detiene la animación; en REAL además pide la parada física (aunque esté
   * desarmado) con un reintento si la respuesta es incierta.
   */
  function stop(reason = 'DETENER') {
    clearTimers();
    stopGeneration += 1;
    sync.markStop();
    motion.stop(reason, now());
    st.activeRealCode = null; st.inFlight = false;
    st.requested = { code: 0, label: 'DETENER', source: reason, at: now() };
    if (st.mode !== MODES.REAL) { st.stop = { state: 'local', reason, at: now() }; emit(); return Promise.resolve(true); }
    if (stopPromise) return stopPromise;
    st.stop = { state: 'solicitado', reason, at: now() };
    emit();
    stopPromise = (async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const r = await rest.stop();
          st.stop = { state: 'aceptado', reason, at: now(), estado: r?.estado ?? null };
          log(`DETENER aceptado por la API (${r?.estado ?? 'sin estado'}).`, 'ok');
          return true;
        } catch (error) {
          const http = error?.kind === 'http' && error.status >= 400 && error.status < 500;
          if (http) { st.stop = { state: 'rechazado', reason, at: now() }; log(`DETENER rechazado (HTTP ${error.status}): ${error.message}`, 'err'); return false; }
          if (attempt === 0) { log('DETENER sin confirmar; se reintenta una vez.', 'warn'); continue; }
          st.stop = { state: 'no confirmado', reason, at: now() };
          log('DETENER NO CONFIRMADO: no se puede afirmar que el vehículo se detuvo. Usa la parada local.', 'err');
          return false;
        }
      }
      return false;
    })().finally(() => { stopPromise = null; emit(); });
    return stopPromise;
  }

  /** Pérdida de WSS en REAL: desarma, detiene la animación y pide DETENER si hay red. */
  function connectionLost(reason) {
    if (st.mode !== MODES.REAL) return;
    disarm(reason);
    void stop(`pérdida de conexión: ${reason}`);
  }

  /** Lo llama main.js cuando un evento WSS válido mueve el gemelo REAL. */
  function reported(info) { st.reported = { ...info, at: now() }; emit(); }

  return {
    setSource, setMode, arm, disarm, intent, stop, connectionLost, reported,
    get state() { return snapshot(); }
  };
}
