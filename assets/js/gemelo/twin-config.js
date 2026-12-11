// Configuración del gemelo digital (práctica 5.4). SIN dependencias (ni Three.js ni DOM): la usan el modelo,
// la cinemática pura, el controlador de movimiento y las pruebas en Node. Sin secretos.
//
// Sistema de coordenadas del MODELO (1 unidad = 1 cm físico; la escena aplica escala 0.01 → metros):
//   +X = frente del vehículo · +Y = arriba · +Z = derecha del operador (−Z = izquierda).
//   Origen = centro de la base, al nivel del suelo. Ángulos en grados aquí; la cinemática usa radianes.
// Las medidas vienen de la especificación del vehículo real usada en la práctica 5.1 (docs/gemelo/medidas.md).

// ===== Dimensiones físicas (cm), medidas del vehículo real =====
export const DIMS = Object.freeze({
  track: Object.freeze({ length: 6.5, height: 1.5, width: 1, innerGap: 2, wheelsPerTrack: 2, links: 46 }),
  chassis: Object.freeze({ length: 4.6, height: 0.8, width: 2, y: 0.35 }),
  turntable: Object.freeze({ diameter: 2, height: 0.18 }),
  upper: Object.freeze({
    length: 5.5, width: 4, height: 2,
    baseHeight: 0.3,          // franja gris oscura inferior de la carrocería
    rearRadius: 1.2,          // esquinas curvas del contrapeso
    frontDeckX: 0.9,          // desde aquí hacia el frente la carrocería baja a "cubierta" (soporte del brazo)
    deckHeight: 1.05          // altura de la cubierta frontal sobre la base de la carrocería
  }),
  cabin: Object.freeze({ length: 1.7, width: 1.2, height: 2.2, roof: 0.14 }),
  engineCover: Object.freeze({ length: 2, width: 1.4, height: 0.2 }),
  boom: Object.freeze({
    pivotDistance: 5,         // A (pie) → B (unión con el brazo secundario). PROVISIONAL (pendiente confirmar)
    kneeAt: 2.0,              // posición del codo a lo largo de A→B
    kneeRise: 1.3,            // cuánto se separa el codo de la línea A→B (perfil curvo característico)
    thicknessBase: 1.4, thicknessTip: 0.7, width: 0.7,
    footX: 1.55, footY: 1.45, footZ: 0.15  // pie del brazo en coordenadas de la carrocería (origen en la tornamesa)
  }),
  stick: Object.freeze({ pivotDistance: 3.2, totalLength: 4.5, thickness: 1, width: 0.5, cylinderAnchor: 3.5 }),
  bucket: Object.freeze({ depth: 2, height: 1.5, width: 2, teeth: 5, toothLength: 0.5 }),
  hydraulic: Object.freeze({ barrelDiameter: 0.4, rodDiameter: 0.2, barrelLength: 1.7 }),
  pin: Object.freeze({ diameter: 0.28 })
});

// ===== Perfil lateral del cucharón (cm, marco local del cucharón) =====
// Origen = pasador con el brazo secundario. +x = hacia los dientes. La boca abre hacia −y.
// Lo usan el modelo (geometría) y la cinemática (contacto con el piso), así siempre coinciden.
export const BUCKET_PROFILE = Object.freeze({
  // Concha: de la orilla de la boca junto al pasador, rodeando la espalda, hasta el labio de los dientes.
  shell: Object.freeze([
    [0.12, -0.42], [-0.12, -0.05], [-0.1, 0.38], [0.25, 0.78], [0.75, 0.95], [1.2, 0.82],
    [1.5, 0.45], [1.62, -0.05], [1.5, -0.5]
  ]),
  lip: Object.freeze([1.5, -0.5]),
  tip: Object.freeze([1.98, -0.62]),       // punta de los dientes (profundidad total ≈ 2 cm)
  cavity: Object.freeze([0.78, 0.22])      // donde se acomoda lo que carga
});

// ===== Colores y materiales (MeshStandardMaterial) =====
export const MATERIALS = Object.freeze({
  body: Object.freeze({ color: '#C38A21', metalness: 0.35, roughness: 0.45 }),
  track: Object.freeze({ color: '#242424', metalness: 0.10, roughness: 0.90 }),
  wheel: Object.freeze({ color: '#303030', metalness: 0.20, roughness: 0.75 }),
  chassis: Object.freeze({ color: '#303030', metalness: 0.30, roughness: 0.65 }),
  bucket: Object.freeze({ color: '#42464B', metalness: 0.65, roughness: 0.45 }),
  cabin: Object.freeze({ color: '#BFC0B9', metalness: 0.25, roughness: 0.40 }),
  window: Object.freeze({ color: '#20292E', metalness: 0.20, roughness: 0.15 }),
  cabinRoof: Object.freeze({ color: '#353535', metalness: 0.25, roughness: 0.65 }),
  barrel: Object.freeze({ color: '#42464B', metalness: 0.65, roughness: 0.45 }),
  rod: Object.freeze({ color: '#A6A9AD', metalness: 0.90, roughness: 0.20 }),
  pin: Object.freeze({ color: '#A6A9AD', metalness: 0.90, roughness: 0.25 }),
  engineCover: Object.freeze({ color: '#303030', metalness: 0.30, roughness: 0.65 }),
  railing: Object.freeze({ color: '#242424', metalness: 0.30, roughness: 0.65 }),
  decal: Object.freeze({ color: '#151515', metalness: 0.00, roughness: 0.80 }),
  lamp: Object.freeze({ color: '#fff3c4', emissive: '#ffd970' })
});

// ===== Articulaciones: límites, pose inicial y velocidad ESTIMADA (°/s) =====
// Signos: turret + = gira a la izquierda (antihorario visto desde arriba) · boom + = sube ·
// stick + = extiende · bucket − = recoge. Los límites son conservadores (se fijan sin forzar mecanismos);
// las velocidades son estimaciones iniciales que se calibran con la Prueba F (docs/gemelo/pruebas.md).
export const JOINTS = Object.freeze({
  turret: Object.freeze({ node: 'turret_pivot', axis: 'y', minDeg: -90, maxDeg: 90, initDeg: 0, rateDeg: 45, label: 'Plataforma (giro)' }),
  boom: Object.freeze({ node: 'boom_pivot', axis: 'z', minDeg: -30, maxDeg: 52, initDeg: 40, rateDeg: 20, label: 'Brazo principal' }),
  stick: Object.freeze({ node: 'stick_pivot', axis: 'z', minDeg: -140, maxDeg: -55, initDeg: -105, rateDeg: 35, label: 'Brazo secundario' }),
  bucket: Object.freeze({ node: 'bucket_pivot', axis: 'z', minDeg: -100, maxDeg: 15, initDeg: -35, rateDeg: 60, label: 'Cucharón' })
});
export const GROUND_CLEARANCE_CM = 0.06; // el punto más bajo del cucharón nunca baja de aquí

// ===== Orugas (cinemática diferencial) =====
// v = (vR + vL) / 2 · ω = (vR − vL) / separación. La separación es entre centros de oruga (cm).
export const TRACKS = Object.freeze({
  separationCm: DIMS.track.innerGap + DIMS.track.width, // 3 cm
  driveSpeedCmS: 3,        // avance/retroceso estimado (cm/s) a velocidad normal
  turnRateDegS: 40,        // giro en el lugar estimado (°/s): cada oruga a ±ω·sep/2
  floorLimitCm: 90         // el centro del vehículo no sale de ±90 cm (orilla del piso de la escena)
});
export const SPEED_X2_FACTOR = 2; // comando 7 (Velocidad ×2, toggle): multiplica las velocidades ESTIMADAS

// ===== Código real del catálogo → movimiento del gemelo =====
// Códigos del firmware wifi_excavadora (los mismos de CONTROL, 5.1, 5.2 y 5.3). El id_comando real se toma del
// catálogo de la unidad (GET /api/vehiculos/{id}/comandos) y se relaciona por CÓDIGO. El 13 (demo local del
// firmware) se excluye a propósito. Supuesto documentado: el vehículo solo tiene motor en el brazo principal
// ("pala"); brazo secundario y cucharón no tienen comando propio y solo se prueban en el panel de articulaciones.
export const MOTIONS = Object.freeze({
  12: Object.freeze({ symbol: 'AVANZAR', kind: 'drive', dir: +1, label: 'Avanzar' }),
  10: Object.freeze({ symbol: 'RETROCEDER', kind: 'drive', dir: -1, label: 'Retroceder' }),
  4: Object.freeze({ symbol: 'ORUGAS_IZQUIERDA', kind: 'turn', dir: +1, label: 'Orugas: girar a la izquierda' }),
  2: Object.freeze({ symbol: 'ORUGAS_DERECHA', kind: 'turn', dir: -1, label: 'Orugas: girar a la derecha' }),
  11: Object.freeze({ symbol: 'CABINA_IZQUIERDA', kind: 'joint', joint: 'turret', dir: +1, label: 'Cabina: girar a la izquierda' }),
  9: Object.freeze({ symbol: 'CABINA_DERECHA', kind: 'joint', joint: 'turret', dir: -1, label: 'Cabina: girar a la derecha' }),
  1: Object.freeze({ symbol: 'SUBIR_PALA', kind: 'joint', joint: 'boom', dir: +1, label: 'Subir pala' }),
  3: Object.freeze({ symbol: 'BAJAR_PALA', kind: 'joint', joint: 'boom', dir: -1, label: 'Bajar pala' })
});
export const TOGGLES = Object.freeze({
  8: Object.freeze({ symbol: 'LUZ', label: 'Luz (alternar)' }),
  6: Object.freeze({ symbol: 'SONIDO', label: 'Sonido' }),
  7: Object.freeze({ symbol: 'VELOCIDAD_X2', label: 'Velocidad ×2' }),
  5: Object.freeze({ symbol: 'CONTROL_ON_OFF', label: 'Control ON/OFF' })
});
export const STOP_CODE = 0;
export const EXCLUDED_CODES = Object.freeze([13]);
/** Símbolo → código (vocabulario común de las 4 fuentes y del servicio de voz de la 5.3). */
export const SYMBOL_CODES = Object.freeze(Object.fromEntries([
  ...Object.entries(MOTIONS).map(([c, m]) => [m.symbol, Number(c)]),
  ...Object.entries(TOGGLES).map(([c, t]) => [t.symbol, Number(c)]),
  ['DETENER', STOP_CODE]
]));

// ===== Seguridad del movimiento =====
export const SAFETY = Object.freeze({
  maxMoveMs: 3000,         // duración AUTORIZADA máxima de un movimiento sostenido (luego se detiene solo)
  voiceMinMs: 500,         // voz: pulso entre 500 …
  voiceMaxMs: 1000,        // … y 1000 ms (igual que la 5.3)
  minCommandGapMs: 150,    // frecuencia máxima de órdenes nuevas hacia la API
  maxDeltaS: 0.1           // delta de tiempo máximo por cuadro (tras pausas o pestaña oculta)
});

// ===== Escena (metros) =====
export const SCENE = Object.freeze({
  modelScale: 0.01,        // cm → m
  floorSizeM: 2,
  gridDivisions: 40,       // celdas de 5 cm
  camera: Object.freeze({ fov: 38, position: Object.freeze([0.13, 0.09, -0.19]), target: Object.freeze([0.025, 0.026, 0]) }),
  maxPixelRatio: 1.75,
  shadows: true
});
