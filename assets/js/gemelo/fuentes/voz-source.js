// Fuente "Voz" (IA, práctica 5.3 portada a CONTROL). El audio va al servicio auxiliar /voice/interpret del
// mismo dominio HTTPS con el token de la sesión de CONTROL; las claves de IA viven solo en el servidor.
// Regla de seguridad conservada de la 5.3: TODA orden propuesta por la IA se confirma con un clic; "alto"
// (DETENER) se aplica de inmediato sin confirmar. Movimiento = pulso de 500–1000 ms.
import { AI_TIMEOUT_MS, VOICE_API_BASE, VOICE_CONFIG, VOICE_ROUTES } from '../fuentes-config.js';
import { SAFETY, SYMBOL_CODES, TOGGLES } from '../twin-config.js';
import { createAiClient } from './lib/ai-client.js';
import { classifyRecording, createAudioManager } from './lib/audio-manager.js';

/**
 * Valida la respuesta JSON del servicio de IA. Pura (exportada para pruebas). Mismo contrato que la 5.3:
 * { valido:boolean, transcripcion:string, codigo:SÍMBOLO, duracion_ms:int, codigo_real?:int, motivo?:string }
 */
export function validateVoiceProposal(raw, { minMs = SAFETY.voiceMinMs, maxMs = SAFETY.voiceMaxMs } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'respuesta de IA no es un objeto JSON' };
  const { valido, transcripcion, codigo, duracion_ms: dur } = raw;
  if (typeof valido !== 'boolean') return { ok: false, reason: 'campo "valido" no es booleano' };
  if (typeof transcripcion !== 'string' || transcripcion.length > 500) return { ok: false, reason: 'transcripción inválida' };
  if (!valido) return { ok: false, reason: typeof raw.motivo === 'string' && raw.motivo ? raw.motivo.slice(0, 300) : 'la IA no reconoció una orden válida', transcripcion };
  if (typeof codigo !== 'string' || !Object.hasOwn(SYMBOL_CODES, codigo)) return { ok: false, reason: 'código fuera del catálogo autorizado', transcripcion };
  const code = SYMBOL_CODES[codigo];
  if (Number.isInteger(raw.codigo_real) && raw.codigo_real !== code) return { ok: false, reason: 'el código real no coincide con el catálogo local', transcripcion };
  if (code === 0) return { ok: true, proposal: { symbol: codigo, code, kind: 'stop', durationMs: 0, transcripcion } };
  if (TOGGLES[code]) return { ok: true, proposal: { symbol: codigo, code, kind: 'toggle', durationMs: 0, transcripcion } };
  if (!Number.isInteger(dur) || dur < minMs || dur > maxMs) return { ok: false, reason: `duración fuera de rango (${minMs}–${maxMs} ms)`, transcripcion };
  return { ok: true, proposal: { symbol: codigo, code, kind: 'move', durationMs: dur, transcripcion } };
}

/**
 * @param {object} o
 * @param {{status:HTMLElement, record:HTMLButtonElement, text:HTMLInputElement, send:HTMLButtonElement,
 *          provider:HTMLSelectElement, proposal:HTMLElement, confirm:HTMLButtonElement, discard:HTMLButtonElement}} o.els
 * @param {(intent:object)=>void} o.emit
 * @param {(msg:string, level?:string)=>void} o.log
 * @param {() => string|null} o.getToken
 */
export function createVozSource({ els, emit, log, getToken }) {
  const ai = createAiClient({ baseUrl: VOICE_API_BASE, routes: VOICE_ROUTES, getToken, timeoutMs: AI_TIMEOUT_MS });
  const audio = createAudioManager({ config: VOICE_CONFIG });
  let enabled = false;
  let proposal = null; // { ...proposal, expires }
  let busy = false;
  let ttl = 0;
  const setStatus = (t) => { els.status.textContent = t; };

  function setProposal(p) {
    proposal = p;
    clearTimeout(ttl);
    els.confirm.disabled = !p; els.discard.disabled = !p;
    els.proposal.textContent = p ? `${p.symbol}${p.kind === 'move' ? ` · ${p.durationMs} ms` : ''} — «${p.transcripcion}» · pendiente de confirmar` : '—';
    if (p) ttl = setTimeout(() => { if (proposal === p) { setProposal(null); setStatus('La propuesta caducó sin confirmar.'); } }, VOICE_CONFIG.proposalTtlMs);
  }

  async function interpret(entrada) {
    if (!getToken()) { setStatus('Inicia sesión en Ajustes: el servicio de IA usa el token de la API.'); return; }
    busy = true; setProposal(null); setStatus('Interpretando…');
    try {
      const provider = els.provider.value;
      const raw = entrada.blob
        ? await ai.interpretAudio({ blob: entrada.blob, mime: entrada.mime, durationMs: entrada.durationMs, provider })
        : await ai.interpretText({ text: entrada.text, provider });
      if (!enabled) return; // la fuente cambió mientras se interpretaba: la propuesta tardía se ignora
      const v = validateVoiceProposal(raw);
      if (!v.ok) { setStatus(`Sin orden: ${v.reason}${v.transcripcion ? ` («${v.transcripcion}»)` : ''}`); return; }
      if (v.proposal.kind === 'stop') { emit({ type: 'stop', reason: `voz: «${v.proposal.transcripcion}»` }); setStatus('DETENER por voz (sin confirmación).'); return; }
      setProposal(v.proposal);
      setStatus('Revisa la propuesta y confírmala.');
      els.confirm.focus({ preventScroll: true });
    } catch (e) {
      setStatus(`Error de IA: ${e.message}`);
      log(`Voz: ${e.message}`, 'err');
    } finally { busy = false; }
  }

  els.record.addEventListener('click', async () => {
    if (!enabled) return;
    if (audio.recording) { audio.finish(); return; }
    if (busy) return;
    els.record.textContent = 'Terminar'; els.record.setAttribute('aria-pressed', 'true');
    setStatus('Grabando… (máx. 8 s)');
    try {
      const r = await audio.start();
      const c = classifyRecording(r, VOICE_CONFIG);
      if (!c.ok) { setStatus(`No se envió: ${c.reason}`); return; }
      await interpret(r);
    } catch (e) {
      if (e?.kind !== 'cancelled') setStatus(e.message);
    } finally { els.record.textContent = 'Hablar'; els.record.setAttribute('aria-pressed', 'false'); }
  });
  els.send.addEventListener('click', () => {
    const text = els.text.value.trim();
    if (enabled && text && !busy) void interpret({ text });
  });
  els.text.addEventListener('keydown', (e) => { if (e.key === 'Enter') els.send.click(); });
  els.confirm.addEventListener('click', () => {
    const p = proposal;
    if (!p || !enabled) return;
    setProposal(null);
    emit(p.kind === 'toggle' ? { type: 'toggle', code: p.code } : { type: 'move', code: p.code, durationMs: p.durationMs });
    setStatus(`Confirmado: ${p.symbol}.`);
  });
  els.discard.addEventListener('click', () => { setProposal(null); setStatus('Propuesta descartada.'); });

  return {
    name: 'voz',
    activate() {
      enabled = true;
      for (const b of [els.record, els.send]) b.disabled = false;
      setStatus(getToken() ? 'Listo: pulsa Hablar o escribe una orden.' : 'Inicia sesión en Ajustes para usar la IA.');
    },
    deactivate() {
      enabled = false; audio.cancel(); ai.abort(); setProposal(null);
      for (const b of [els.record, els.send]) b.disabled = true;
      setStatus('Micrófono apagado.');
    }
  };
}
