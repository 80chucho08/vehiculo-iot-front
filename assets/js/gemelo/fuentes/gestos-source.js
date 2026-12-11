// Fuente "Gestos" (visión por computadora, práctica 5.1 portada a CONTROL). La cámara y la inferencia corren
// SOLO en el navegador (MediaPipe WASM); el video nunca se transmite. Se libera todo al desactivar la fuente.
// Mano izquierda: orugas (inclinar = girar, índice arriba = avanzar, V = retroceder).
// Mano derecha: cabina (inclinar), pala (índice arriba/abajo), luz (pinza). Puño = DETENER.
import { GESTURE_CODES, GESTURE_CONFIG, GESTURE_FILTER } from '../fuentes-config.js';
import { classifyHand, resolveHandedness } from './lib/gesture-engine.js';
import { initHandTracker, detect, closeHandTracker } from './lib/hand-tracker.js';
import { startCamera, stopCamera } from './lib/camera.js';
import { createStabilizer } from './estabilizador.js';
import { MOTIONS, TOGGLES } from '../twin-config.js';

/** Candidato del cuadro a partir de las manos clasificadas. Pura (exportada para pruebas). */
export function candidateFromHands(hands) {
  if (!hands.length) return { kind: 'none', reason: 'sin manos' };
  if (hands.some((h) => h.gesture === 'FIST')) return { kind: 'stop' };
  const codes = hands.map((h) => GESTURE_CODES[h.hand]?.[h.gesture]).filter((c) => c !== undefined);
  const moves = codes.filter((c) => MOTIONS[c]);
  const toggles = codes.filter((c) => TOGGLES[c]);
  if (moves.length > 1) return { kind: 'none', reason: 'conflicto: dos movimientos a la vez' };
  if (hands.some((h) => h.gesture === 'AMBIGUOUS') && !moves.length && !toggles.length) return { kind: 'none', reason: 'gesto ambiguo' };
  if (moves.length === 1) return { kind: 'move', code: moves[0] };
  if (toggles.length === 1) return { kind: 'toggle', code: toggles[0] };
  return { kind: 'none', reason: 'neutral' };
}

/**
 * @param {object} o
 * @param {{video:HTMLVideoElement, status:HTMLElement, invert:HTMLInputElement}} o.els
 * @param {(intent:object)=>void} o.emit
 * @param {(msg:string, level?:string)=>void} o.log
 */
export function createGestosSource({ els, emit, log }) {
  const filter = createStabilizer({ stableMs: GESTURE_FILTER.stableMs, lossMs: GESTURE_FILTER.lossMs });
  let running = false;
  let session = 0; // invalida una activación que termina después de desactivar
  let raf = 0;
  let lastDetect = 0;
  const prevGesture = { Left: null, Right: null };
  const setStatus = (t) => { els.status.textContent = t; };

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (now - lastDetect < 1000 / GESTURE_FILTER.fps || els.video.readyState < 2) return;
    lastDetect = now;
    let raw;
    try { raw = detect(els.video, now); } catch (e) { log(`Error de detección: ${e.message}`, 'err'); return; }
    const hands = [];
    for (const h of raw) {
      const hand = resolveHandedness(h.label, els.invert.checked);
      if (!hand || hands.some((x) => x.hand === hand)) continue; // dos manos con la misma lateralidad = ambiguo
      const r = classifyHand(h.landmarks, hand, GESTURE_CONFIG, { aspect: els.video.videoWidth / els.video.videoHeight || 1, prev: prevGesture[hand] });
      prevGesture[hand] = r.gesture;
      hands.push({ hand, gesture: r.gesture, reason: r.reason });
    }
    const cand = candidateFromHands(hands);
    const txt = hands.length ? hands.map((h) => `${h.hand === 'Left' ? 'Izq' : 'Der'}: ${h.gesture}`).join(' · ') : 'sin manos';
    setStatus(`${txt} → ${cand.kind === 'move' || cand.kind === 'toggle' ? `código ${cand.code}` : cand.kind === 'stop' ? 'DETENER' : cand.reason}`);
    const intent = filter.update(now, cand);
    if (intent) emit(intent);
  }

  return {
    name: 'gestos',
    async activate() {
      if (running) return;
      const my = ++session;
      setStatus('Abriendo cámara…');
      try {
        await startCamera(els.video);
        await initHandTracker((m) => setStatus(m));
      } catch (e) {
        stopCamera(els.video);
        setStatus(`No disponible: ${e.message}`);
        log(`Gestos no disponible: ${e.message}`, 'err');
        return;
      }
      if (my !== session) { stopCamera(els.video); closeHandTracker(); return; }
      running = true; filter.reset();
      setStatus('Listo. Muestra las manos frente a la cámara.');
      raf = requestAnimationFrame(loop);
    },
    deactivate() {
      session += 1;
      running = false; cancelAnimationFrame(raf); filter.reset();
      stopCamera(els.video); closeHandTracker();
      setStatus('Cámara apagada.');
    }
  };
}
