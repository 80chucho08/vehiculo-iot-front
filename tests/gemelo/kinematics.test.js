import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKinematics, differentialDrive, forwardKinematics, lowestBucketY, RAD, wrapAngle } from '../../assets/js/gemelo/twin-kinematics.js';
import { JOINTS, TRACKS, GROUND_CLEARANCE_CM } from '../../assets/js/gemelo/twin-config.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test('pose inicial: articulaciones en su valor inicial y cucharón sobre el piso', () => {
  const k = createKinematics();
  const p = k.pose;
  near(p.turret, JOINTS.turret.initDeg * RAD);
  near(p.stick, JOINTS.stick.initDeg * RAD);
  assert.ok(lowestBucketY(p) >= GROUND_CLEARANCE_CM - 1e-6);
});

test('cinemática diferencial: v=(vR+vL)/2, ω=(vR−vL)/sep', () => {
  const r = differentialDrive(1, 3, 2);
  near(r.v, 2); near(r.omega, 1);
  const turn = differentialDrive(-1, 1, TRACKS.separationCm);
  near(turn.v, 0);
});

test('avanzar con ambas orugas iguales no cambia el rumbo y mueve en +X', () => {
  const k = createKinematics();
  for (let i = 0; i < 10; i += 1) k.driveTracks(2, 2, 0.1);
  near(k.pose.heading, 0); near(k.pose.x, 2); near(k.pose.z, 0);
  near(k.pose.trackL, 2); near(k.pose.trackR, 2);
});

test('giro en el lugar: la posición no cambia y el rumbo gira hacia + (izquierda) si la oruga derecha avanza', () => {
  const k = createKinematics();
  k.driveTracks(-1, 1, 0.5);
  near(k.pose.x, 0); near(k.pose.z, 0);
  assert.ok(k.pose.heading > 0);
});

test('signo: rumbo + y avance mueve hacia −Z (izquierda del operador)', () => {
  const k = createKinematics();
  k.driveTracks(-1, 1, Math.PI / 2 * TRACKS.separationCm / 2); // ~90°
  k.driveTracks(1, 1, 1);
  assert.ok(k.pose.z < -0.9);
});

test('wrapAngle evita deriva: 100 vueltas siguen en [−π, π)', () => {
  near(wrapAngle(200 * Math.PI + 0.3), 0.3, 1e-9);
  const k = createKinematics();
  for (let i = 0; i < 5000; i += 1) k.driveTracks(-1, 1, 0.1);
  assert.ok(k.pose.heading >= -Math.PI && k.pose.heading < Math.PI);
});

test('límites: la plataforma se detiene en ±90° y lo informa', () => {
  const k = createKinematics();
  let hit = false;
  for (let i = 0; i < 100 && !hit; i += 1) hit = k.moveJoint('turret', 45 * RAD, 0.1);
  assert.ok(hit);
  near(k.pose.turret, JOINTS.turret.maxDeg * RAD);
  assert.equal(k.moveJoint('turret', -45 * RAD, 0.1), false);
});

test('el brazo principal no atraviesa el piso al bajar', () => {
  const k = createKinematics();
  for (let i = 0; i < 200; i += 1) k.moveJoint('boom', -20 * RAD, 0.1);
  assert.ok(lowestBucketY(k.pose) >= GROUND_CLEARANCE_CM - 1e-3);
  near(k.pose.boom, k.minBoom(), 1e-9);
});

test('al extender el brazo secundario con el brazo abajo, el principal sube para no tocar el piso', () => {
  const k = createKinematics();
  for (let i = 0; i < 200; i += 1) k.moveJoint('boom', -20 * RAD, 0.1);
  for (let i = 0; i < 50; i += 1) k.moveJoint('stick', 35 * RAD, 0.1);
  assert.ok(lowestBucketY(k.pose) >= GROUND_CLEARANCE_CM - 1e-3);
});

test('jerarquía: el pasador del cucharón acompaña al brazo principal (distancias de pasadores constantes)', () => {
  const k = createKinematics();
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const before = forwardKinematics(k.pose);
  k.moveJoint('boom', 20 * RAD, 0.5); k.moveJoint('stick', 35 * RAD, 0.5);
  const after = forwardKinematics(k.pose);
  near(d(before.A, before.B), d(after.A, after.B), 1e-9);
  near(d(before.B, before.C), d(after.B, after.C), 1e-9);
  near(before.A[0], after.A[0]); near(before.A[1], after.A[1]); // el pie del brazo no se mueve
});

test('la orilla del piso bloquea el avance sin mover las orugas', () => {
  const k = createKinematics({ tracks: { ...TRACKS, floorLimitCm: 1 } });
  let hit = false;
  for (let i = 0; i < 20 && !hit; i += 1) hit = k.driveTracks(3, 3, 0.1);
  assert.ok(hit);
  assert.ok(k.pose.x <= 1);
});
