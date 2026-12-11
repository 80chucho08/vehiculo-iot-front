# Gemelo digital de la excavadora 970 (práctica 5.4)

Página `gemelo.html` de CONTROL. El modelo 3D articulado es el elemento central y se mueve con las **cuatro
modalidades** de la materia (joystick, gestos, giroscopio y voz) a través de un **controlador común**. Funciona en
**DEMO** (simulador local, predeterminado) y en **REAL** (REST + WSS contra las 21 APIs en AWS, armado manual).

- Sitio: `https://80chucho08.github.io/vehiculo-iot-front/gemelo.html`
- Rama: `practica-5-4-gemelo-digital`
- Pruebas unitarias: `npm test` (Node ≥ 20, sin dependencias)

## Arquitectura

```
fuentes/joystick (control/joystick.js reutilizado) ─┐
fuentes/gestos-source.js     (MediaPipe, 5.1)       ├─► input-controller.js ─┬─ DEMO ─► twin-motion.js ─► twin-kinematics.js
fuentes/giroscopio-source.js (sensores, 5.2)        │   (1 fuente activa,     │                                  │
fuentes/voz-source.js        (IA + confirmación,5.3)┘    STOP al cambiar)     └─ REAL ─► twin-rest.js ─► core/api.js (REST)
                                                                                                                  │
core/ws.js (WSS) ─► core/events.js ─► twin-sync.js (valida, deduplica, descarta obsoletos) ─► twin-motion.js ◄───┘
                                                                                                  │
twin-scene.js (Three.js, un solo requestAnimationFrame, delta acotado) ◄── pose ── twin-kinematics.js
twin-model.js (geometría procedural con nodos de nombre estable)
```

| Módulo | Responsabilidad (SRP) | Depende de |
|---|---|---|
| `twin-config.js` | Medidas, materiales, articulaciones (límites, pose inicial, signos, velocidad), mapa código → movimiento, seguridad, escena | nada |
| `twin-kinematics.js` | Cinemática **pura**: articulaciones con límites y piso, orugas diferenciales `v=(vR+vL)/2`, `ω=(vR−vL)/sep` | config |
| `twin-motion.js` | Movimiento **continuo** por delta de tiempo; se detiene por STOP, plazo autorizado o límite | kinematics |
| `twin-sync.js` | Clasifica eventos WSS (vehículo, tipo, `id_solicitud`, duplicados, obsoletos) | config |
| `twin-rest.js` | Envío REST (ejecutar/detener) y mapeo del catálogo real por **código** | `core/api.js` inyectado |
| `input-controller.js` | Arbitraje de fuentes, DEMO/REAL, armado, frecuencia, DETENER prioritario | interfaces inyectadas (DIP) |
| `twin-model.js` | Geometría y aplicación de pose (solo rotaciones locales de pivotes) | Three.js |
| `twin-scene.js` | Renderer, cámara, luces, sombras, suelo, OrbitControls, resize, bucle | Three.js, model |
| `fuentes/*` | Cada modalidad traduce su sensor a intenciones `{move|toggle|stop}` | motores portados en `fuentes/lib/` |
| `main.js` | Orquestador de la página (único que conoce a todos) | todos |

**OCP:** una fuente nueva solo implementa `activate()/deactivate()` y emite intenciones; un código nuevo se agrega en
`MOTIONS` de `twin-config.js` sin tocar el resto. **DIP:** el controlador recibe `motion`, `rest`, `sync` y `canArm`
por inyección (las pruebas los sustituyen sin red).

Reutilizado de CONTROL sin cambios: `core/api.js` (cliente REST = *api-client*), `core/ws.js` (cliente WSS =
*ws-client*, con ticket de un solo uso), `core/events.js`, `core/health.js`, `core/sesion.js`,
`core/selector-unidad.js` y `control/joystick.js`. Portados de las prácticas 5.1–5.3 a `assets/js/gemelo/fuentes/lib/`:
`gesture-engine.js`, `hand-tracker.js`, `camera.js`, `orientation-engine.js`, `shake-engine.js`, `sensor-manager.js`,
`ai-client.js`, `audio-manager.js`.

Dependencias externas por CDN con versión fijada (sin build): Three.js 0.170.0 (MIT) y MediaPipe Tasks Vision 1.2.3
(Apache-2.0, se carga solo al elegir «Gestos»).

## Jerarquía cinemática y nodos

```
twin_root (escala 0.01: modelo en cm → escena en metros)
└─ excavator_root          traslación x/z + rumbo
   └─ chassis               bastidor, ruedas, eslabones (track_links)
      ├─ track_left         −Z
      ├─ track_right        +Z
      ├─ turntable
      └─ turret_pivot       eje Y local · + = izquierda
         ├─ cabin (+ lamp)
         ├─ boom_pivot      eje Z local · + = sube       (pasador A, pie del brazo)
         │  └─ stick_pivot  eje Z local · + = extiende   (pasador B)
         │     └─ bucket_pivot  eje Z local · − = recoge (pasador C)
         └─ pistons         boom_cylinder, stick_cylinder, bucket_cylinder (se estiran entre anclajes cada cuadro)
```

Cada pivote está en el **centro del pasador**; la pose solo cambia rotaciones locales, así los hijos acompañan al
padre sin separarse (prueba `jerarquía` en `tests/gemelo/kinematics.test.js`). El cucharón nunca atraviesa el piso.

| Articulación | Mín | Máx | Inicial | Velocidad estimada |
|---|---|---|---|---|
| Plataforma (`turret_pivot`) | −90° | +90° | 0° | 45 °/s |
| Brazo principal (`boom_pivot`) | −30° (o el piso) | 52° | 40° | 20 °/s |
| Brazo secundario (`stick_pivot`) | −140° | −55° | −105° | 35 °/s |
| Cucharón (`bucket_pivot`) | −100° | 15° | −35° | 60 °/s |
| Orugas | — | ±90 cm del origen | — | 3 cm/s avance · 40 °/s giro |

Las velocidades son **estimaciones** iniciales: se calibran con la Prueba F (`docs/gemelo/pruebas.md`).

## Tabla real de movimientos

Códigos del firmware `wifi_excavadora` (mismo catálogo que CONTROL y 5.1–5.3). El `id_comando` se toma del catálogo
real de la unidad (`GET /api/vehiculos/{id}/comandos`) y se relaciona por **código**; no se inventan movimientos.

| Código | Símbolo | Gemelo | Joystick | Gestos | Giroscopio | Voz |
|---|---|---|---|---|---|---|
| 12 | AVANZAR | ambas orugas +v | orugas ↑ | izq. índice ↑ | inclinar adelante | «avanza» |
| 10 | RETROCEDER | ambas orugas −v | orugas ↓ | izq. V | inclinar atrás | «retrocede» |
| 4 | ORUGAS_IZQUIERDA | vL=−v, vR=+v | orugas ← | izq. inclinada ← | inclinar a la izq. | «gira a la izquierda» |
| 2 | ORUGAS_DERECHA | vL=+v, vR=−v | orugas → | izq. inclinada → | inclinar a la der. | «gira a la derecha» |
| 11 | CABINA_IZQUIERDA | `turret_pivot` + | pala ← | der. inclinada ← | girar teléfono ↺ | «cabina a la izquierda» |
| 9 | CABINA_DERECHA | `turret_pivot` − | pala → | der. inclinada → | girar teléfono ↻ | «cabina a la derecha» |
| 1 | SUBIR_PALA | `boom_pivot` + | pala ↑ | der. índice ↑ | sacudida ↑ (500 ms) | «sube la pala» |
| 3 | BAJAR_PALA | `boom_pivot` − | pala ↓ | der. índice ↓ | sacudida ↓ (500 ms) | «baja la pala» |
| 8 | LUZ | alterna el faro | botón | der. pinza | — | «prende la luz» |
| 7 | VELOCIDAD_X2 | ×2 velocidades estimadas | botón | — | — | «velocidad doble» |
| 6 / 5 | SONIDO / CONTROL_ON_OFF | sin efecto visual | botón | — | — | sí |
| 0 | DETENER | detiene todo | botón, Esc, soltar | puño | neutral/obsoleto | «alto» (sin confirmar) |
| 13 | demo local del firmware | **excluido** | — | — | — | — |

Supuesto declarado: el vehículo solo tiene motor en el brazo principal («pala»); brazo secundario y cucharón no
tienen comando y solo se prueban en el panel «Prueba de articulaciones» (DEMO).

## Contratos usados (sin cambios en la API)

| Uso | Método y ruta | Auth |
|---|---|---|
| Salud API / RDS | `GET /` · `GET /health/db` | no |
| Catálogo | `GET /api/vehiculos/{id}/comandos` → `{comandos:[{id_comando,codigo,nombre,tipo,activo}]}` | Bearer |
| Ejecutar | `POST /api/vehiculos/{id}/comandos/{id_comando}/ejecutar` → `{estado,id_solicitud}` | Bearer |
| Detener | `POST /api/vehiculos/{id}/detener` → `{estado,id_solicitud}` | Bearer |
| Ticket WSS | `POST /api/ws/ticket` `{id_vehiculo}` → `{ticket}` (un uso) | Bearer |
| WSS | `wss://vehiculo-iot-itp.duckdns.org/ws/vehiculos/{id}?ticket=…` | ticket |

Significado de cada evento WSS (tomado del código de `vehiculo_iot_api`):

| Evento | Significa | Qué hace el gemelo |
|---|---|---|
| HTTP 2xx de ejecutar | **aceptado** por la API | «Aceptado (API)»; el modelo **no** se mueve |
| `comando_individual` | orden **despachada** (solo observadores con `recibir_comandos=1` sin ESP) | guarda el código; no mueve |
| `comando_individual_completado` `procesado_por_firmware` | **ejecución reportada** por el ESP | mueve (REAL) hasta STOP, plazo o límite |
| `comando_individual_completado` `entregado_a_observadores` | sin ESP: entregado a observadores | mueve marcado «sin firmware» |
| `…_completado` con `APAGAR_TODO` / `id_comando:null` | DETENER | detiene |
| `comando_demo` | paso de demo con `codigo` y `duracion_ms` | mueve esa duración (acotada) |
| `estado_inicial` | **telemetría** del último estado en RDS | informa; no es pose medida |
| `dispositivo_estado` | ESP conectado/desconectado | informa |

Limitación encontrada (sin modificar la API, que no está autorizado): cuando el ESP **sí** confirma un DETENER, la
API no publica evento a observadores. Por eso el gemelo REAL se detiene por el DETENER local (prioritario), por el
plazo autorizado o por el evento cuando existe. Ningún evento trae secuencia ni hora: se correlaciona por
`id_solicitud` y por la generación de DETENER (una orden pedida antes del último DETENER llega **obsoleta**).

## Seguridad

- DEMO predeterminado: no sale ninguna petición de movimiento.
- REAL arranca **desarmado**; para armar se exige sesión, catálogo real, API y WSS en línea y la casilla de
  verificación física (zona despejada, parada local y watchdog del ESP).
- Cada movimiento tiene duración autorizada (máx. 3 s; voz 0.5–1 s). Al vencer se pide DETENER. Nunca se reintenta
  un movimiento; ante respuesta incierta se pide DETENER de seguridad.
- Frecuencia limitada: una orden en vuelo, mínimo 150 ms entre órdenes; la más reciente reemplaza a la pendiente.
- DETENER detiene la animación al instante y pide la parada física (un reintento). Si no se confirma lo dice.
- Pérdida de WSS en REAL → desarme, DETENER y pose «desconocida»; al reconectar no se reproduce nada.
- «Pose inicial» es un **reset visual**: no mueve ni reinicia el vehículo.
- Sin secretos en el front: el token de sesión vive en `sessionStorage`; las claves de IA solo en el servidor de voz.
