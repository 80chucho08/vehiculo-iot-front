// Filtro temporal común de gestos y giroscopio: PURO (el tiempo llega como argumento).
// - Un candidato de movimiento se acepta solo si se mantiene `stableMs` (evita activar por gestos ambiguos).
// - Sin candidato válido (neutral, pérdida, conflicto) durante `lossMs` con un movimiento activo → DETENER.
// - Un candidato de DETENER (puño) se aplica al instante, una vez por gesto.
// - Un toggle (pinza = luz) se dispara una sola vez por gesto: hay que soltarlo para repetir.

/**
 * @param {{stableMs:number, lossMs:number}} cfg
 */
export function createStabilizer({ stableMs, lossMs }) {
  let active = null;      // código en movimiento
  let pending = null;     // { key, since }
  let noneSince = null;
  let latchedKey = null;  // toggle o stop ya disparado y aún sostenido

  function reset() { active = null; pending = null; noneSince = null; latchedKey = null; }

  /**
   * @param {number} t ms
   * @param {{kind:'move'|'toggle', code:number} | {kind:'stop'} | {kind:'none', reason?:string}} cand
   * @returns {null | {type:'move', code:number} | {type:'toggle', code:number} | {type:'stop', reason:string}}
   */
  function update(t, cand) {
    const key = cand.kind === 'none' ? null : `${cand.kind}:${cand.code ?? ''}`;
    if (key !== latchedKey) latchedKey = null; // el gesto cambió: se puede volver a disparar

    if (cand.kind === 'stop') {
      pending = null; noneSince = null;
      if (latchedKey === key) return null;
      latchedKey = key; active = null;
      return { type: 'stop', reason: 'gesto de DETENER' };
    }
    if (cand.kind === 'none') {
      pending = null;
      if (active === null) { noneSince = null; return null; }
      if (noneSince === null) noneSince = t;
      if (t - noneSince >= lossMs) { active = null; noneSince = null; return { type: 'stop', reason: cand.reason || 'neutral' }; }
      return null;
    }
    noneSince = null;
    if (cand.kind === 'move' && active === cand.code) { pending = null; return null; }
    if (latchedKey === key) return null;
    if (!pending || pending.key !== key) { pending = { key, since: t }; return null; }
    if (t - pending.since < stableMs) return null;
    pending = null;
    if (cand.kind === 'toggle') { latchedKey = key; return { type: 'toggle', code: cand.code }; }
    active = cand.code;
    return { type: 'move', code: cand.code };
  }

  return { update, reset, get active() { return active; } };
}
