// Fuente "Giroscopio" (electrónica sensorial, práctica 5.2 portada a CONTROL). Las lecturas se procesan solo
// en el navegador. Requiere HTTPS y, en iOS, permiso pedido desde un toque. Siempre se calibra la neutral.
// Inclinar adelante/atrás = avanzar/retroceder · inclinar a los lados = girar orugas · girar el teléfono =
// cabina · sacudida arriba/abajo = PULSO de pala (500 ms). Postura inválida, datos viejos o conflicto → DETENER.
import { ORIENTATION_CONFIG, SENSOR_CONFIG, SHAKE_CONFIG, TILT_CODES } from '../fuentes-config.js';
import { captureNeutral, interpretOrientation } from './lib/orientation-engine.js';
import { initialShakeState, linearVertical, stepShake, validateGravity } from './lib/shake-engine.js';
import { checkSupport, createSensorManager, requestPermissions } from './lib/sensor-manager.js';
import { createStabilizer } from './estabilizador.js';

// interpretOrientation devuelve SÍMBOLOS de un mapa; aquí el "símbolo" es directamente el código real.
const AXIS_MAP = Object.freeze({ pitch: TILT_CODES.pitch, roll: TILT_CODES.roll, yaw: TILT_CODES.yaw, shake: TILT_CODES.shake });

/**
 * @param {object} o
 * @param {{status:HTMLElement, calibrate:HTMLButtonElement, readings:HTMLElement}} o.els
 * @param {(intent:object)=>void} o.emit
 * @param {(msg:string, level?:string)=>void} o.log
 */
export function createGiroscopioSource({ els, emit, log }) {
  const filter = createStabilizer({ stableMs: SENSOR_CONFIG.stableMs, lossMs: SENSOR_CONFIG.staleMs });
  let enabled = false;
  let neutral = null;
  let gravity = null;
  let prev = null;
  let shake = initialShakeState();
  let gravityState = null;
  let lastSampleAt = 0;
  let watchdog = 0;
  let calibrating = null; // { until, samples: [] }
  const setStatus = (t) => { els.status.textContent = t; };

  const sensors = createSensorManager({
    onSample: ({ kind, orientation, motion }) => {
      const now = performance.now();
      if (kind === 'orientation' && orientation) {
        lastSampleAt = now;
        if (calibrating) { calibrating.samples.push({ ...orientation, accG: motion?.accG ?? null }); return; }
        if (!neutral) return;
        const r = interpretOrientation(orientation, neutral, ORIENTATION_CONFIG, AXIS_MAP, prev);
        prev = r.state;
        if (r.filtered) els.readings.textContent = `adelante ${r.filtered.pitch.toFixed(0)}° · lado ${r.filtered.roll.toFixed(0)}° · giro ${r.filtered.yaw === null ? '—' : `${r.filtered.yaw.toFixed(0)}°`}`;
        const c = r.candidate;
        const cand = c.kind === 'MOVE' ? { kind: 'move', code: c.symbol } : { kind: 'none', reason: c.reason };
        const intent = filter.update(now, cand);
        if (intent) emit(intent);
      } else if (kind === 'motion' && motion && neutral && gravity?.ok && filter.active === null) {
        // Sacudida solo con el teléfono en neutral (no mezcla con un movimiento de orugas o cabina).
        const lin = linearVertical(motion, orientation, gravity, gravityState, SHAKE_CONFIG);
        gravityState = lin.state;
        const s = stepShake(shake, { t: motion.t, v: lin.value }, SHAKE_CONFIG, AXIS_MAP);
        shake = s.state;
        if (s.event?.type === 'SHAKE') {
          log(`Sacudida ${s.event.dir === 'UP' ? 'arriba' : 'abajo'} (${s.event.peak.toFixed(1)} m/s²): pulso de pala.`, 'info');
          emit({ type: 'move', code: s.event.symbol, durationMs: SENSOR_CONFIG.shakePulseMs });
        }
      }
    }
  });

  function calibrate() {
    if (!enabled) return;
    neutral = null; prev = null; filter.reset();
    emit({ type: 'stop', reason: 'calibración del giroscopio' });
    calibrating = { samples: [] };
    setStatus('Calibrando: deja el teléfono quieto en tu posición neutral…');
    setTimeout(() => {
      const samples = calibrating?.samples ?? [];
      calibrating = null;
      const r = captureNeutral(samples, { maxSpreadDeg: SENSOR_CONFIG.calibrationMaxSpreadDeg, maxTiltDeg: ORIENTATION_CONFIG.maxCalibrationTiltDeg });
      if (!r.ok) { setStatus(`Calibración rechazada: ${r.reason}. Vuelve a intentarlo.`); return; }
      neutral = r.neutral;
      gravity = validateGravity(samples, SHAKE_CONFIG);
      shake = initialShakeState(); gravityState = null;
      setStatus(`Calibrado. ${gravity.ok ? 'Sacudidas activas.' : `Sacudidas desactivadas (${gravity.reason}).`}`);
    }, SENSOR_CONFIG.calibrationMs);
  }
  els.calibrate.addEventListener('click', calibrate);

  return {
    name: 'giroscopio',
    async activate() {
      const sup = checkSupport(window);
      if (!sup.secure || !sup.orientation) {
        setStatus(!sup.secure ? 'Requiere HTTPS.' : 'Este dispositivo no expone DeviceOrientationEvent (usa un teléfono).');
        log('Giroscopio no disponible en este dispositivo.', 'err');
        return;
      }
      // Debe ejecutarse dentro del toque que eligió la fuente (requisito de iOS).
      const p = await requestPermissions(window);
      if (p.orientation === 'denied' || p.orientation.startsWith('error')) { setStatus(`Permiso de orientación: ${p.orientation}.`); return; }
      sensors.start(); enabled = true; lastSampleAt = performance.now();
      els.calibrate.disabled = false;
      clearInterval(watchdog);
      // Datos obsoletos (pestaña en segundo plano, sensor congelado) → candidato nulo → DETENER.
      watchdog = setInterval(() => {
        const now = performance.now();
        if (enabled && neutral && now - lastSampleAt > SENSOR_CONFIG.staleMs) {
          const intent = filter.update(now, { kind: 'none', reason: 'datos del sensor obsoletos' });
          if (intent) emit(intent);
        }
      }, 100);
      calibrate();
    },
    deactivate() {
      enabled = false; calibrating = null; neutral = null; prev = null; filter.reset();
      clearInterval(watchdog); sensors.stop();
      els.calibrate.disabled = true;
      setStatus('Sensores apagados.');
    }
  };
}
