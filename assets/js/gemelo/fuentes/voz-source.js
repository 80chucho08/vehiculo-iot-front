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
  const maxMs = VOICE_CONFIG.maxRecordMs;
  const g = els.wave?.getContext('2d');
  function setProgress(ms) {
    if (!els.progress) return;
    els.progress.firstElementChild.style.width = `${Math.min(100, (ms / maxMs) * 100)}%`;
    els.progress.setAttribute('aria-valuenow', (ms / 1000).toFixed(1));
    els.time.textContent = `${(ms / 1000).toFixed(1)} / ${maxMs / 1000} s`;
  }
  function clearWave() {
    if (!g) return;
    const { width: w, height: h } = els.wave;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(140,150,160,.5)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  }
  /** Onda en vivo: verde si hay voz por encima del umbral de silencio. */
  function drawWave({ samples, level, elapsedMs }) {
    setProgress(elapsedMs);
    if (!g) return;
    const { width: w, height: h } = els.wave;
    g.clearRect(0, 0, w, h);
    g.lineWidth = 2; g.strokeStyle = level > VOICE_CONFIG.silenceRms ? '#19c39c' : '#7a8794';
    g.beginPath();
    const step = samples.length / w;
    for (let x = 0; x < w; x += 1) {
      const y = h / 2 + samples[Math.floor(x * step)] * h * 1.6;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  function setRecordingUi(on) {
    els.record.classList.toggle('grabando', on);
    els.record.setAttribute('aria-pressed', String(on));
    if (els.recordLabel) els.recordLabel.textContent = on ? 'Grabando' : 'Hablar';
    if (els.finish) els.finish.disabled = !on;
    if (els.cancel) els.cancel.disabled = !on;
    if (!on) { clearWave(); setProgress(0); }
  }
  const audio = createAudioManager({ config: VOICE_CONFIG, onLevel: drawWave });
  clearWave();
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
    if (!getToken()) { setStatus('Inicia sesión en Ajustes: el servicio de IA usa el token de la API.'); return; }
    setRecordingUi(true);
    setStatus(`Grabando… habla ahora (máx. ${maxMs / 1000} s). Pulsa de nuevo o «Finalizar» al terminar.`);
    try {
      const r = await audio.start();
      setRecordingUi(false);
      const c = classifyRecording(r, VOICE_CONFIG);
      if (!c.ok) { setStatus(`No se envió: ${c.reason}`); return; }
      await interpret(r);
    } catch (e) {
      setStatus(e?.kind === 'cancelled' ? 'Grabación cancelada.' : e.message);
    } finally { setRecordingUi(false); }
  });
  els.finish?.addEventListener('click', () => { if (audio.recording) audio.finish(); });
  els.cancel?.addEventListener('click', () => { if (audio.recording) audio.cancel(); });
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
      els.send.disabled = false;
      const sup = audio.support();
      els.record.disabled = !sup.ok;
      if (!sup.ok) setStatus(`Micrófono no disponible: ${sup.reason}. Usa la entrada de texto de prueba.`);
      else setStatus(getToken() ? 'Listo: pulsa Hablar y di la orden (p. ej. «sube la pala un segundo»).' : 'Inicia sesión en Ajustes para usar la IA.');
    },
    deactivate() {
      enabled = false; audio.cancel(); ai.abort(); setProposal(null); setRecordingUi(false);
      for (const b of [els.record, els.send]) b.disabled = true;
      setStatus('Micrófono apagado.');
    }
  };
}
