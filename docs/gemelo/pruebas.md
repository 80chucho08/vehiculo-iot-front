# Pruebas del gemelo digital

Registra aquí los resultados **observados**. No se escriben resultados que no se hayan medido.

## Pruebas unitarias (automáticas)

`npm test` → `tests/gemelo/*.test.js` (Node, sin red ni navegador):

| Archivo | Qué cubre |
|---|---|
| `kinematics.test.js` | pose inicial, cinemática diferencial, signos, deriva de ángulos, límites, piso, distancias entre pasadores (jerarquía), orilla |
| `motion.test.js` | cada código real, giro de orugas, movimiento continuo y plazo autorizado, STOP, límites, delta acotado, velocidad ×2, luz, código desconocido |
| `sync.test.js` | ejecución reportada vs. despacho, sin firmware, APAGAR_TODO, duplicados, otra unidad, tipo desconocido, catálogo, obsoletos, reconexión sin replay, demo, telemetría |
| `controller.test.js` | DEMO sin tráfico, fuente única, STOP al cambiar, REAL desarmado, requisitos de armado, HTTP no mueve el gemelo, auto-DETENER, error incierto, reintento de DETENER, pérdida de WSS, frecuencia |
| `estabilizador.test.js` | filtro de 250 ms, pérdida 200 ms, puño, toggle una vez por gesto |

Resultado de la última corrida: 51 pruebas, 0 fallas (2026-12-10).

En la página, `gemelo.simularWss({...})` (consola del navegador) inyecta un evento sintético por el MISMO camino
que el WSS real, para probar duplicados, tardíos y desconocidos.

## Prueba A · Parecido físico
Ver `medidas.md`.

## Prueba B · DEMO sin tráfico físico
Con la pestaña Red del navegador abierta, verifica que ninguna orden genera `POST …/ejecutar`.

| Caso | Esperado | Observado |
|---|---|---|
| Cada código 1, 2, 3, 4, 9, 10, 11, 12 desde el joystick | se mueve la articulación correcta en el sentido correcto | |
| Plataforma hasta ±90° | se detiene y registra «Límite alcanzado» | |
| Brazo hacia abajo | el cucharón no atraviesa el piso | |
| Giro de orugas | gira en el lugar; los eslabones avanzan en sentidos opuestos | |
| Mantener el joystick > 3 s | se detiene por «duración autorizada» | |
| DETENER / Esc / soltar | se detiene al instante | |
| Panel de articulaciones (brazo secundario y cucharón) | hijos acompañan al padre sin separarse | |
| FPS escritorio / móvil (HUD) | ≥ 30 FPS orientativo | |

## Prueba C · Hardware desconectado (REST y WSS externo)
Abre un cliente WSS independiente (Postman) con `…/ws/vehiculos/{id}?ticket=…&recibir_comandos=1`.

| Caso | Esperado | Observado |
|---|---|---|
| Cada modalidad en REAL armado envía su código | Postman recibe `comando_individual` con el código | |
| El gemelo se mueve | solo al llegar `comando_individual_completado` (`entregado_a_observadores`) | |
| DETENER | `APAGAR_TODO` en Postman; el gemelo se detiene | |
| Latencia evento → render (HUD) | | |

## Prueba D · Fallas
| Caso | Esperado | Observado |
|---|---|---|
| Cortar la red / cerrar WSS en REAL | desarma, DETENER, pose «desconocida», no se reanuda | |
| Evento duplicado (`gemelo.simularWss` dos veces) | el segundo se ignora | |
| Evento de otra unidad / tipo desconocido | se ignora y se registra | |
| Orden propia que llega tras un DETENER | «obsoleto», no se anima | |
| Error REST (sin sesión, 409, 401) | se informa; el movimiento no se reintenta | |
| Cambio de modalidad con movimiento activo | DETENER | |

## Prueba E · REAL supervisado (con autorización docente)
Requisitos previos: zona despejada, parada local a la mano, watchdog del ESP verificado (sin WSS el firmware manda
código 0), baja velocidad, movimientos breves.

| Movimiento | Duración | Vehículo (observado) | Gemelo (observado) | Diferencia |
|---|---|---|---|---|
| | | | | |

## Prueba F · Calibración de velocidades
Mide distancia o ángulo y tiempo con movimientos breves y seguros; ajusta `JOINTS[*].rateDeg` y `TRACKS` en
`twin-config.js` y repite. Sin sensores no se afirma coincidencia angular exacta ni posición real medida.

| Código | Tiempo (s) | Medido (cm o °) | Velocidad real | Velocidad en el modelo | Ajuste |
|---|---|---|---|---|---|
| 12 avanzar | | | | 3 cm/s | |
| 4 girar orugas | | | | 40 °/s | |
| 11 cabina | | | | 45 °/s | |
| 1 subir pala | | | | 20 °/s | |
