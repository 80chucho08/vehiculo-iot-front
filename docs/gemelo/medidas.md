# Medidas del vehículo y del modelo (Prueba A)

Escala: **1 unidad del modelo = 1 cm**; `twin_root` aplica 0.01 → la escena está en **metros**. Suelo en y = 0,
frente del vehículo hacia +X, izquierda del operador hacia −Z.

Las medidas «modelo» salen de `assets/js/gemelo/twin-config.js` (`DIMS`), construidas con la especificación en cm y
las fotos de la excavadora 970 que se usaron en la práctica 5.1. La columna «medida real» la llena quien mide la
unidad física con cinta o vernier; **no se inventan valores**. Error relativo = |modelo − real| / real × 100
(objetivo orientativo ≤ 5 % donde se pueda medir con fiabilidad).

| Pieza | Medida | Modelo (cm) | Medida real (cm) | Error % | Notas |
|---|---|---|---|---|---|
| Oruga | largo | 6.5 | | | |
| Oruga | alto | 1.5 | | | |
| Oruga | ancho | 1.0 | | | |
| Orugas | separación interior | 2.0 | | | |
| Orugas | separación entre centros (cinemática) | 3.0 | | | usada en ω = (vR − vL)/sep |
| Chasis | largo × ancho × alto | 4.6 × 2 × 0.8 | | | |
| Tornamesa | diámetro | 2.0 | | | |
| Carrocería | largo × ancho × alto | 5.5 × 4 × 2 | | | |
| Cabina | largo × ancho × alto | 1.7 × 1.2 × 2.2 | | | |
| Brazo principal | pasador A → pasador B | 5.0 | | | **provisional** en la 5.1: confirmar |
| Brazo secundario | pasador B → pasador C | 3.2 | | | |
| Brazo secundario | largo total | 4.5 | | | |
| Cucharón | profundidad × alto × ancho | 2 × 1.5 × 2 | | | 5 dientes |
| Pistón | diámetro camisa / vástago | 0.4 / 0.2 | | | |
| Pasadores | diámetro | 0.28 | | | |

## Detalles distintivos de esta unidad

| Detalle | En el modelo | Verificado con foto |
|---|---|---|
| Cuerpo amarillo `#C38A21`, franja de contrapeso más oscura | sí | |
| Cabina gris claro a la izquierda, techo oscuro con costillas, puerta y manija | sí | |
| Número «970» en ambos costados | sí (textura) | |
| Caja con rejilla al frente derecho | sí | |
| Rejillas de ventilación laterales y trasera, tapa de motor con ranuras | sí | |
| Barandales negros sobre la carrocería | sí | |
| Dos ruedas visibles por oruga, panel lateral con 4 tornillos | sí | |
| Cucharón gris metálico con 5 dientes y costillas | sí | |
| Faro en el techo de la cabina (comando Luz) | sí | |
| Modificaciones propias (ESP, cables, baterías, calcomanías) | **pendiente** | |

## Comparación de seis vistas

Toma fotos de la unidad (frente, atrás, izquierda, derecha, arriba, 45°) con una regla visible y compáralas con el
visor en la misma vista (OrbitControls + «Ejes»). Anota diferencias de silueta, proporciones, ruedas, dientes,
cabina y accesorios y corrígelas en `twin-config.js` (`DIMS`, `MATERIALS`) o `twin-model.js`.

| Vista | Diferencias encontradas | Corrección aplicada |
|---|---|---|
| Frente | | |
| Atrás | | |
| Izquierda | | |
| Derecha | | |
| Arriba | | |
| 45° | | |
