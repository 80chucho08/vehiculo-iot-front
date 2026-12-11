// Configuración de las cuatro fuentes de entrada del gemelo. Valores tomados de las prácticas 5.1 (gestos),
// 5.2 (giroscopio) y 5.3 (voz), donde se ajustaron con pruebas reales. Sin secretos: las claves de IA viven
// solo en el servidor auxiliar de voz.
import { API_BASE } from '../core/config.js';

// ===== Gestos (5.1): MediaPipe Hand Landmarker, versiones fijadas =====
export const MEDIAPIPE_VERSION = '1.2.3';
export const MEDIAPIPE = Object.freeze({
  bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`,
  wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
  model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  numHands: 2,
  minHandDetectionConfidence: 0.6,
  minHandPresenceConfidence: 0.6,
  minTrackingConfidence: 0.5
});
export const GESTURE_CONFIG = Object.freeze({
  tiltEnterDeg: 25, tiltExitDeg: 15, tiltMaxDeg: 70, maxCalibrationOffsetDeg: 20,
  fingerExtendedMaxDeg: 50, fingerFoldedMinDeg: 110,
  pinchEnter: 0.28, pinchExit: 0.40, pointConeDeg: 40, minPalmLength: 0.06
});
// Mano izquierda = desplazamiento (orugas). Mano derecha = mecanismos. Valor = código real del catálogo.
export const GESTURE_CODES = Object.freeze({
  Left: Object.freeze({ TILT_LEFT: 4, TILT_RIGHT: 2, POINT_UP: 12, VICTORY: 10 }),
  Right: Object.freeze({ TILT_LEFT: 11, TILT_RIGHT: 9, POINT_UP: 1, POINT_DOWN: 3, PINCH: 8 })
});
export const GESTURE_FILTER = Object.freeze({
  stableMs: 250,   // un gesto debe mantenerse este tiempo para aceptarse
  lossMs: 200,     // pérdida de manos / ambigüedad / conflicto sostenidos → DETENER
  fps: 24          // detecciones por segundo (ahorra batería en móvil)
});

// ===== Giroscopio y acelerómetro (5.2) =====
export const ORIENTATION_CONFIG = Object.freeze({
  pitchSign: -1, rollSign: 1, yawSign: 1,
  deadZoneTrackDeg: 10, deadZoneCabinDeg: 15, hysteresisDeg: 4,
  maxTiltDeg: 60, maxCalibrationTiltDeg: 75, filterTauMs: 120
});
export const SHAKE_CONFIG = Object.freeze({
  thresholdMs2: 5, brakeRatio: 0.6, windowMinMs: 100, windowMaxMs: 300,
  lockoutMs: 800, rejectLockoutMs: 300, gravityTauMs: 400, gravityTolMs2: 1.5, standardGravity: 9.80665
});
// Eje relativo → código real. La sacudida es un PULSO de pala (500 ms + DETENER).
export const TILT_CODES = Object.freeze({
  pitch: Object.freeze({ POS: 12, NEG: 10 }),
  roll: Object.freeze({ POS: 2, NEG: 4 }),
  yaw: Object.freeze({ POS: 11, NEG: 9 }),
  shake: Object.freeze({ UP: 1, DOWN: 3 })
});
export const SENSOR_CONFIG = Object.freeze({ staleMs: 300, calibrationMs: 1500, calibrationMaxSpreadDeg: 3, stableMs: 250, shakePulseMs: 500 });

// ===== Voz con IA (5.3): servicio auxiliar /voice/* detrás del mismo dominio HTTPS (Caddy) =====
const enLocal = ['localhost', '127.0.0.1'].includes(globalThis.location?.hostname);
export const VOICE_API_BASE = enLocal && new URLSearchParams(globalThis.location?.search).get('voz') === 'local' ? 'http://localhost:8001' : API_BASE;
export const VOICE_ROUTES = Object.freeze({ interpret: '/voice/interpret', health: '/voice/health' });
export const AI_PROVIDERS = Object.freeze([
  Object.freeze({ id: 'groq', etiqueta: 'Groq (gratuito)' }),
  Object.freeze({ id: 'gemini', etiqueta: 'Gemini (gratuito)' })
]);
export const AI_TIMEOUT_MS = 25000;
export const VOICE_CONFIG = Object.freeze({
  maxRecordMs: 8000, maxBytes: 2 * 1024 * 1024, minRecordMs: 400, silenceRms: 0.015, audioBitsPerSecond: 32000,
  mimeCandidates: ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'],
  proposalTtlMs: 15000      // una propuesta caduca si no se confirma a tiempo
});
