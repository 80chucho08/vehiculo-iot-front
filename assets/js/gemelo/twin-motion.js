// Controlador de movimiento del gemelo: PURO (sin Three.js, sin DOM, sin red). Traduce un código REAL del
// catálogo a una articulación, dirección y velocidad, y lo integra CONTINUAMENTE por delta de tiempo.
//
// Reglas (práctica 5.4, 7.3):
//  - Un solo movimiento activo. Uno nuevo reemplaza al anterior.
//  - Se detiene al recibir STOP, al vencer la duración AUTORIZADA o al alcanzar un límite.
//  - Nunca ejecuta una animación fija por evento ni prolonga un movimiento por falta de STOP.
//  - Los toggles (luz, velocidad ×2, …) no mueven articulaciones.
import { JOINTS, MOTIONS, SAFETY, SPEED_X2_FACTOR, STOP_CODE, TOGGLES, TRACKS } from './twin-config.js';
import { RAD } from './twin-kinematics.js';

/** Describe un código del catálogo. Pura. */
export function describeCode(code) {
  const c = Number(code);
  if (c === STOP_CODE) return { kind: 'stop', code: c, label: 'DETENER' };
  if (MOTIONS[c]) return { ...MOTIONS[c], code: c };
  if (TOGGLES[c]) return { kind: 'toggle', code: c, ...TOGGLES[c] };
  return null;
}

/**
 * Velocidades de un movimiento. Pura.
 * @returns {{joint?:string, rate?:number, vL?:number, vR?:number}} rad/s o cm/s
 */
export function motionRates(motion, { speedFactor = 1, joints = JOINTS, tracks = TRACKS } = {}) {
  if (motion.kind === 'joint') return { joint: motion.joint, rate: motion.dir * joints[motion.joint].rateDeg * RAD * speedFactor };
  if (motion.kind === 'drive') {
    const v = motion.dir * tracks.driveSpeedCmS * speedFactor;
    return { vL: v, vR: v };
  }
  if (motion.kind === 'turn') {
    // Giro en el lugar: ω = (vR − vL)/sep → cada oruga a ±ω·sep/2 (+ = izquierda: la derecha avanza).
    const w = tracks.turnRateDegS * RAD * speedFactor;
    const vt = (w * tracks.separationCm) / 2;
    return { vL: -motion.dir * vt, vR: motion.dir * vt };
  }
  return {};
}

/**
 * @param {object} o
 * @param {ReturnType<import('./twin-kinematics.js').createKinematics>} o.kinematics
 * @param {object} [o.safety]
 */
export function createTwinMotion({ kinematics, safety = SAFETY } = {}) {
  let active = null;   // { code, motion, origin, startedAt, deadline, lastNow, requestId }
  let lamp = true;     // la luz arranca encendida en el firmware (LUZ_ESTADO_INICIAL de CONTROL)
  let speedX2 = false;
  let controlOn = true;
  let lastLimit = null;

  /**
   * Inicia un movimiento.
   * @param {{code:number, durationMs?:number, origin?:string, now:number, requestId?:string}} o
   * @returns {{ok:boolean, reason?:string, kind?:string}}
   */
  function start({ code, durationMs = safety.maxMoveMs, origin = 'desconocido', now, requestId = null }) {
    const d = describeCode(code);
    if (!d) return { ok: false, reason: `código ${code} fuera del catálogo del gemelo` };
    if (!Number.isFinite(now)) return { ok: false, reason: 'tiempo inválido' };
    if (d.kind === 'stop') { stop('DETENER', now); return { ok: true, kind: 'stop' }; }
    if (d.kind === 'toggle') { toggle(d.code); return { ok: true, kind: 'toggle' }; }
    const authorized = Math.max(0, Math.min(Number(durationMs) || 0, safety.maxMoveMs));
    if (authorized <= 0) return { ok: false, reason: 'duración no autorizada' };
    active = { code: d.code, motion: d, origin, startedAt: now, deadline: now + authorized, lastNow: now, requestId };
    lastLimit = null;
    return { ok: true, kind: d.kind };
  }

  let lastStop = null;
  function stop(reason = 'DETENER', now = null) {
    const had = active;
    active = null;
    lastStop = { reason, at: now, code: had?.code ?? null };
    return Boolean(had);
  }

  function toggle(code) {
    if (code === 8) lamp = !lamp;
    else if (code === 7) speedX2 = !speedX2;
    else if (code === 5) controlOn = !controlOn;
    // 6 (sonido) no tiene efecto visual persistente.
  }

  /**
   * Avanza hasta el instante `now` (ms). Integra el tiempo REAL transcurrido desde el último paso (no solo `dt`),
   * en subpasos de `maxDeltaS`: si la pestaña estuvo oculta o el cuadro llegó tarde, el gemelo se pone al día sin
   * saltos (cada subpaso respeta límites y piso) y nunca integra más allá del plazo autorizado.
   * @returns {Array<{type:'deadline'|'limit', code:number, kind?:string}>}
   */
  function step(dt, now) {
    const events = [];
    if (!active || !(dt > 0)) return events;
    const elapsed = Number.isFinite(now) ? Math.max(0, (now - active.lastNow) / 1000) : dt;
    const remaining = Math.max(0, (active.deadline - active.lastNow) / 1000);
    let eff = Math.min(elapsed, remaining);
    active.lastNow = now;
    const r = motionRates(active.motion, { speedFactor: speedX2 ? SPEED_X2_FACTOR : 1 });
    let hit = false;
    while (eff > 1e-9 && !hit) {
      const h = Math.min(eff, safety.maxDeltaS);
      if (r.joint) hit = kinematics.moveJoint(r.joint, r.rate, h);
      else if (r.vL !== undefined) hit = kinematics.driveTracks(r.vL, r.vR, h);
      else break;
      eff -= h;
    }
    if (hit) {
      const kind = r.joint ?? 'piso';
      lastLimit = kind;
      events.push({ type: 'limit', code: active.code, kind });
      stop(`límite de ${kind}`, now);
    } else if (now >= active.deadline) {
      events.push({ type: 'deadline', code: active.code });
      stop('duración autorizada vencida', now);
    }
    return events;
  }

  return {
    start, stop, step, toggle,
    reset() { active = null; lastLimit = null; kinematics.reset(); },
    get status() {
      return {
        active: active ? { code: active.code, label: active.motion.label, origin: active.origin, startedAt: active.startedAt, deadline: active.deadline, requestId: active.requestId } : null,
        lamp, speedX2, controlOn, lastLimit, lastStop
      };
    }
  };
}
