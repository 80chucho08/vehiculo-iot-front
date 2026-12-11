// Cinemática PURA del gemelo: sin Three.js, sin DOM, sin reloj propio (el tiempo llega en integrate(dt)).
// Se prueba en Node (tests/gemelo/kinematics.test.js).
//
// Pose (cm y radianes, marco del modelo):
//   x, z     posición del centro de la base sobre el piso · heading = rumbo de las orugas (+ = izquierda)
//   turret   giro de la plataforma respecto al chasis (+ = izquierda)       límites JOINTS.turret
//   boom     brazo principal respecto a la horizontal (+ = arriba)            límites JOINTS.boom y el piso
//   stick    brazo secundario respecto al principal                          límites JOINTS.stick
//   bucket   cucharón respecto al brazo secundario (− = recogido)           límites JOINTS.bucket
//   trackL, trackR  avance acumulado de cada oruga (cm) para animar los eslabones
import { BUCKET_PROFILE, DIMS, GROUND_CLEARANCE_CM, JOINTS, TRACKS } from './twin-config.js';

export const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Normaliza un ángulo a [−π, π) sin acumular vueltas (evita deriva numérica en giros largos). */
export const wrapAngle = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Altura (cm) del plano de la tornamesa: origen vertical de la plataforma giratoria. */
export const upperBaseY = (dims = DIMS) => dims.track.height + dims.turntable.height;

/**
 * Cinemática directa en el plano del brazo (marco de la plataforma: x al frente, y arriba, cm).
 * Devuelve los pasadores A (pie del brazo), B (brazo secundario), C (cucharón) y el contorno del cucharón
 * en ALTURA DEL MUNDO.
 */
export function forwardKinematics(pose, dims = DIMS, profile = BUCKET_PROFILE) {
  const y0 = upperBaseY(dims);
  const A = [dims.boom.footX, dims.boom.footY + y0];
  const b = pose.boom;
  const B = [A[0] + dims.boom.pivotDistance * Math.cos(b), A[1] + dims.boom.pivotDistance * Math.sin(b)];
  const s = b + pose.stick;
  const C = [B[0] + dims.stick.pivotDistance * Math.cos(s), B[1] + dims.stick.pivotDistance * Math.sin(s)];
  const k = s + pose.bucket;
  const ck = Math.cos(k); const sk = Math.sin(k);
  const toWorld = ([px, py]) => [C[0] + px * ck - py * sk, C[1] + px * sk + py * ck];
  return { A, B, C, tip: toWorld(profile.tip), hull: [...profile.shell, profile.tip].map(toWorld) };
}

/** Altura (cm) del punto más bajo del cucharón para una pose. */
export function lowestBucketY(pose, dims = DIMS, profile = BUCKET_PROFILE) {
  return Math.min(...forwardKinematics(pose, dims, profile).hull.map((p) => p[1]));
}

/**
 * Ángulo mínimo del brazo principal con el que el cucharón no atraviesa el piso (bisección).
 * Si ni con el brazo al máximo queda sobre el piso, devuelve el máximo.
 */
export function groundBoomLimit(stick, bucket, joints = JOINTS, dims = DIMS, profile = BUCKET_PROFILE) {
  let lo = joints.boom.minDeg * RAD;
  let hi = joints.boom.maxDeg * RAD;
  const f = (boom) => lowestBucketY({ boom, stick, bucket }, dims, profile) - GROUND_CLEARANCE_CM;
  if (f(lo) >= 0) return lo;
  if (f(hi) <= 0) return hi;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return hi;
}

/** Velocidades de cada oruga → velocidad lineal y angular del vehículo. Pura. */
export function differentialDrive(vL, vR, separation = TRACKS.separationCm) {
  return { v: (vR + vL) / 2, omega: (vR - vL) / separation };
}

/**
 * Estado cinemático del gemelo.
 * @param {{joints?:object, tracks?:object, dims?:object, profile?:object}} [opts]
 */
export function createKinematics({ joints = JOINTS, tracks = TRACKS, dims = DIMS, profile = BUCKET_PROFILE } = {}) {
  let s;
  const lim = (name) => [joints[name].minDeg * RAD, joints[name].maxDeg * RAD];

  function initialPose() {
    return {
      x: 0, z: 0, heading: 0, trackL: 0, trackR: 0,
      turret: joints.turret.initDeg * RAD, boom: joints.boom.initDeg * RAD,
      stick: joints.stick.initDeg * RAD, bucket: joints.bucket.initDeg * RAD
    };
  }
  function reset() { s = initialPose(); enforceGround(); }

  function minBoom() { return Math.max(lim('boom')[0], groundBoomLimit(s.stick, s.bucket, joints, dims, profile)); }
  function enforceGround() { if (s.boom < minBoom()) s.boom = minBoom(); }

  /**
   * Gira una articulación a `rate` rad/s durante dt. Devuelve true si llegó al límite (y se queda en él).
   * Para stick/bucket, si el cucharón tocaría el piso se sube el brazo principal (lo haría el operador).
   */
  function moveJoint(name, rate, dt) {
    const [lo0, hi] = lim(name);
    const lo = name === 'boom' ? minBoom() : lo0;
    const next = s[name] + rate * dt;
    const clamped = clamp(next, lo, hi);
    s[name] = clamped;
    if (name !== 'boom') enforceGround();
    return clamped !== next;
  }

  /**
   * Integra las orugas con cinemática diferencial. vL, vR en cm/s. Devuelve true si tocó la orilla del piso.
   */
  function driveTracks(vL, vR, dt) {
    const { v, omega } = differentialDrive(vL, vR, tracks.separationCm);
    // Integración por punto medio: el rumbo a mitad del paso reduce el error en giros con avance.
    const hMid = s.heading + (omega * dt) / 2;
    const nx = s.x + Math.cos(hMid) * v * dt;
    const nz = s.z - Math.sin(hMid) * v * dt;
    const L = tracks.floorLimitCm;
    const x = clamp(nx, -L, L); const z = clamp(nz, -L, L);
    const blocked = x !== nx || z !== nz;
    if (blocked) return true; // en la orilla no se avanza ni giran los eslabones
    s.x = x; s.z = z;
    s.heading = wrapAngle(s.heading + omega * dt);
    s.trackL += vL * dt; s.trackR += vR * dt;
    return false;
  }

  /** Fija una articulación (panel de pruebas). Respeta límites y piso. */
  function setJoint(name, rad) {
    const [lo, hi] = lim(name);
    s[name] = clamp(rad, name === 'boom' ? minBoom() : lo, hi);
    if (name !== 'boom') enforceGround();
  }

  reset();
  return {
    reset, moveJoint, driveTracks, setJoint, minBoom,
    get pose() { return { ...s }; },
    kinematics: () => forwardKinematics(s, dims, profile)
  };
}
