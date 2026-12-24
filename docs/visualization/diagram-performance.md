# Diagramador · línea base de rendimiento y corpus v1

**Bloque 2 · referencia Mermaid.** Este ensayo fija el punto de partida del
[contrato de equivalencia](diagram-renderer-equivalence.md). No cambia los límites de Mermaid ni
instrumenta la extensión distribuida. El [informe JSON](baselines/mermaid.v1.json)
es una observación histórica, no un resultado que se regenere al ejecutar las pruebas.
Desde el bloque 13 el mismo banco mide también el [motor SVG nativo](#motor-nativo-tras-el-bloque-13).

## Cómo repetirlo

Desde la raíz del repositorio, con las dependencias de desarrollo de la raíz y del frontend instaladas:

```powershell
npm run test:diagram:corpus
npm run bench:diagram
```

La primera orden verifica la integridad del corpus y del informe junto a las pruebas del diagramador.
La segunda mide el Host sin abrir un navegador. Para obtener también la medición del renderizado:

```powershell
npm --prefix frontend run build
$browserPath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
node scripts/diagram/benchmark.mjs --browser $browserPath --rounds 5 --json
```

Cambiar la ruta por la del ejecutable local de Chromium o Edge. No se descargan navegadores.
Si el intérprete de npm no resuelve Node o PowerShell bloquea el lanzador de Vite, la compilación
equivalente desde la raíz es `node frontend/node_modules/vite/bin/vite.js build frontend`.

Para medir el motor nativo, compilarlo en una carpeta propia y señalarla con `--dist`:

```powershell
node frontend/node_modules/vite/bin/vite.js build frontend --mode diagram-native --outDir ../.runtime/diagram-native --emptyOutDir
node scripts/diagram/benchmark.mjs --engine native --dist .runtime/diagram-native --browser $browserPath --rounds 5 --json
```

El banco rechaza una compilación que no corresponda al motor elegido. Cada página de ensayo carga
un solo motor. `--case calculator` selecciona una entrada y puede repetirse. `--rounds` acepta de 1 a 100 muestras **además**
del calentamiento. Con `--json` se imprime el informe en la salida estándar, sin modificar la referencia.
Sin `--json` se muestran las medianas de proyección y renderizado por caso.
No comparar una ejecución parcial y una completa como si tuvieran el mismo arranque.

## Carga de referencia

Las [16 entradas CLRS](../../test/fixtures/diagram-performance-corpus.v1.js) son fijas. Las secuencias
se generan por tamaño, sin aleatoriedad ni reloj. Se mide el documento completo, dirección vertical,
conexión curva, tema VS Code de reserva, fuente monoespaciada y lienzo de 1000 × 700 píxeles CSS.

| Entrada | Propósito |
|---|---|
| `empty` | Ruta de documento vacío, con Inicio y Fin. Primera carga del módulo de flujo en la ronda completa. |
| `catalog` | Combina los nueve tipos de nodo, declaraciones, llamadas, ambas direcciones de `para`, `mientras`, lógica y E/S. |
| `calculator` | Función de calculadora con retornos tempranos, decisiones encadenadas, ciclo, llamada en expresión y cierre natural de Principal. |
| `nested-12` | Doce niveles de decisiones anidadas, ramas y fusiones. |
| `functions-20` | Veinte funciones con ciclo y retorno, sus llamadas en Principal y el flujo global. |
| `labels` | Arreglo, índices, Unicode, espacios, caracteres de marcado y texto extenso. |
| `linear-10/50/100/250/500/501/502/1000` | Escalado por número total de figuras, incluidas Inicio y Fin. Las asignaciones idénticas exigen distinguir por ID, no por etiqueta. |
| `text-below` y `text-above` | 100 salidas con longitudes distintas, mismo número de nodos y conexiones. Aíslan el tope de texto sin acercarse al de aristas. |

El [verificador determinista](../../test/diagram.performance.corpus.test.js) compara SHA-256 de las
entradas y del modelo serializado, incluidos metadatos de edición, con el informe. Los casos deben
analizarse sin diagnósticos, cruzar el canal real del modelo y reconstruir las identidades. Un cambio
intencional de contrato requiere explicar el cambio y versionar la referencia si deja de ser comparable.
Nunca regenerar la base automáticamente al probar otro motor.

## Qué se mide

El [ejecutor](../../scripts/diagram/benchmark.mjs) procesa los casos en orden, sin paralelismo.
Cada uno tiene una pasada de calentamiento excluida y después cinco pasadas medidas en la referencia.
Cada par de valores es **[p50, p95]** por rango más próximo (`ceil(p × n)`, base 1). Con cinco muestras
el p95 es el máximo observado; indica dispersión, no una estimación estable de la cola.
No sumar percentiles para reconstruir el tiempo total. La carga inicial y la primera pasada del primer
caso se registran por separado (`browser.startupMs` y `firstRun`).

| Medidas | Alcance exacto |
|---|---|
| `analysisMs`, `projectionMs`, `encodeMs` | [Host](../../scripts/diagram/reference.mjs): análisis de una revisión en sesión nueva sin costo algorítmico, proyección desde el análisis compartido, validación y serialización del mensaje. Sin tiempo de IPC. |
| `decodeMs`, `definitionMs` | [Sonda](../../scripts/diagram/browser-probe.mjs): validar y restaurar el paquete recibido en la página; generar la definición de Mermaid. Desde el bloque 4, `definitionMs` incluye la proyección del modelo visible a la escena. La medición histórica se conserva sin cambios. |
| `prepareMs`, `engineMs`, `mountMs` | Espera de fuentes, pausa programada de 300 ms e inicialización; llamada a `mermaid.render` (incluye disposición **y** generación SVG); procesamiento posterior, saneamiento, estilos, captura de exportación y visor. |
| `bindMs`, `minimapMs` | Enlazar nodos y aristas con sus acciones; construir la representación del minimapa sin esperar la decodificación asíncrona de su imagen. |
| `frameMs`, `renderMs` | Dos `requestAnimationFrame` desde la preparación de la escena; total desde el inicio de generación de la definición hasta ese segundo callback. Es una oportunidad de pintura, no una medida de GPU ni el final de la transición CSS. |
| `searchMs`, `centerMs`, `interactionFrameMs` | Buscar «a» y aplicar coincidencias, enfocar la última figura y medir el conjunto de ambas acciones hasta otra oportunidad de pintura. Tras el ajuste inicial; no incluye interacción física o React. |
| `stepMs` | Sólo en secuencias lineales completas: coste de actualizar el resaltado del penúltimo al último paso, con identidades de cada transición. No mide ejecutar CLRS, reloj de reproducción ni animación. |
| `exportMs`, `svgUnits`, `svgBytes` | Transformar la captura de vista previa con el exportador real y medir la longitud UTF-16 y el tamaño UTF-8. No incluye diálogo, validación final del Host o escritura en disco. |
| `domElements`, `liveHeapDeltaBytes`, `disposedHeapDeltaBytes` | Elementos del SVG interactivo incluido el propio SVG. Diferencia del heap JS usado en Chromium respecto al inicio de cada muestra, con escena viva y tras liberar; recolección forzada por CDP fuera de las fases cronometradas. |
| `assets` | Archivos JS y CSS de `frontend/dist/assets` producidos por Vite, bytes originales y suma gzip por archivo, con `DiagramRoot` aparte. No equivale a la descarga inicial, el peso privativo de Mermaid ni el tamaño del VSIX. |

**Fases del motor nativo.** Usa las mismas claves para poder comparar. `definitionMs` es la
proyección a la escena; `prepareMs`, la medición de textos, figuras y puertos; `engineMs`, la
distribución con ELK.js, incluido el viaje al worker; `mountMs`, el dibujo, la captura y el visor.
El worker se conserva entre muestras, como en un panel abierto: su arranque sólo aparece en
`firstRun`. Su memoria está en otro hilo y no entra en los deltas de heap de la página.
`definitionUnits` describe la entrada de referencia y no interviene en este motor.

La sonda ejecuta el renderizador, las hojas de estilo, la navegación, la interacción, el minimapa y la
exportación de producción en una página local con la política del diagramador y perfil temporal.
Usa esbuild para la sonda, no para calcular el tamaño de producción. La carga de la página no incluye
la activación de VS Code ni el árbol React. Los deltas de heap excluyen memoria nativa y pueden ser
negativos; no demuestran fugas por sí solos. Los tiempos de CDP y las comprobaciones exhaustivas de
identidad no se incluyen en `renderMs`.

## Resultados de la referencia

Árbol de trabajo sobre `c6d0964`. Windows x64, Intel Core Ultra 7 155H, Node.js 24.16.0,
Edge 159.0.4402.55 sin interfaz, Mermaid 11.16.0. **13 escenas completas de 16** en cada ronda.
Cifras en ms, mediana de cinco muestras, excepto figuras y elementos DOM. «Modelo» es sólo la
proyección del Host. «Motor» está incluido en «Render». «Interacción» incluye búsqueda y centrado.
Un guion en Paso significa que no se simuló una traza para esa topología.

| Caso | Figuras | Modelo | Motor | Render | Interacción | Paso | Exportar | DOM |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `empty` | 2 | 0,6 | 75,2 | 423,1 | 44,8 | — | 2,4 | 72 |
| `catalog` | 23 | 2,4 | 260,7 | 679,6 | 42,7 | — | 3,7 | 537 |
| `calculator` | 38 | 1,4 | 392,6 | 822,2 | 34,3 | — | 4,9 | 832 |
| `nested-12` | 40 | 1,4 | 423,5 | 924,2 | 31,2 | — | 4,2 | 914 |
| `functions-20` | 104 | 3,1 | 1232,1 | 2066,1 | 33,5 | — | 6,5 | 2388 |
| `labels` | 5 | 0,3 | 42,2 | 373,7 | 32,9 | — | 1,1 | 129 |
| `linear-10` | 10 | 1,0 | 151,1 | 530,7 | 42,1 | 2,0 | 1,9 | 224 |
| `linear-50` | 50 | 2,1 | 278,7 | 692,0 | 33,9 | 9,2 | 3,3 | 984 |
| `linear-100` | 100 | 1,8 | 492,2 | 989,8 | 33,2 | 30,2 | 3,1 | 1934 |
| `linear-250` | 250 | 5,7 | 1278,7 | 2135,6 | 93,9 | 187,0 | 6,8 | 4784 |
| `linear-500` | 500 | 13,8 | 5496,0 | 7502,1 | 200,3 | 729,5 | 11,2 | 9534 |
| `linear-501` | 501 | 15,2 | 2494,5 | 4311,5 | 203,2 | 613,7 | 11,5 | 9553 |
| `text-below` | 102 | 3,3 | 497,7 | 1403,7 | 38,3 | — | 5,3 | 1972 |

### Límites reproducidos

| Entrada | Aristas | Unidades de definición | Resultado de Mermaid |
|---|---:|---:|---|
| `linear-501` | 500 | 34 745 | Última secuencia del ensayo que sí cabe por aristas. |
| `linear-502` | 501 | 34 814 | Rechazo del motor (`edge-limit`). |
| `linear-1000` | 999 | 69 179 | Supera ambos límites. Primero ocurre el aviso de texto (`text-limit`). |
| `text-below` | 101 | 49 914 | Flujo íntegro. |
| `text-above` | 101 | 52 914 | Se monta un SVG de aviso en vez del programa (`text-limit`). |

Los límites se aplican a **500 aristas y 50 000 unidades UTF-16 de la definición generada**,
no a 500 líneas ni a 50 000 caracteres del programa. Un aviso no se contabiliza como un renderizado
rápido. Para aceptar una muestra la sonda verifica el recuento de figuras y la resolución de cada
identidad de nodo y conexión; cualquier otro fallo interrumpe la medición.

### Lectura para la migración

- En la calculadora el modelo se proyectó en 1,4 ms; en la vista se midieron 822,2 ms hasta la
  oportunidad de pintura. La espera programada ya consume unos 300 ms aun en la escena vacía.
  El primer arranque de la página de ensayo fue de 1666,4 ms, separado del primer dibujo vacío (602,5 ms).
- Actualizar el último paso tomó 30,2, 187,0 y 729,5 ms para 100, 250 y 500 figuras. Con 500 figuras excedió
  incluso la cadencia de reproducción de 2× (250 ms). Es una medición de actualización de estado, no
  una prueba del tiempo de ejecución del programa. Conviene indexar elementos por identidad y evitar
  reaplicar todo el historial; reemplazar sólo la disposición no aborda ese trabajo.
- Con 500 figuras se observaron 9534 elementos en el SVG, 783,0 ms de asociación de interacciones
  y 351,6 ms de creación del minimapa. El heap JS vivo aumentó en una mediana de 1 480 564 bytes;
  tras liberar quedó una diferencia de 1956 bytes. Conviene medir también el coste del DOM por separado.
- Los 131 archivos JS/CSS de producción sumaron 4 428 663 bytes (1 357 268 gzip). La entrada
  `DiagramRoot` ocupó 264 652 bytes (81 836 gzip). No confundir esa entrada con todas las dependencias
  cargadas de manera diferida.

**Control de variación.** 500 y 501 figuras dieron medianas distintas (7502,1 y 4311,5 ms).
En una [segunda ejecución aislada](baselines/mermaid-linear-500.v1.json) con perfil nuevo y
`--case linear-500`, el render dio 6675,4 ms y el último paso 809,7 ms. No se sustituyó el
resultado original ni se mezclaron las muestras. No deducir una discontinuidad de rendimiento en
500 figuras: varían también la carga del equipo y el calentamiento. El límite de 501 **aristas**,
en cambio, se identificó por el rechazo explícito del motor.

## Motor nativo tras el bloque 13

[Informe JSON](baselines/native.v1.json): mismo equipo, navegador, corpus, geometría y rondas que la
referencia, con ELK.js 0.12.2. **16 escenas completas de 16.** Cada celda con flecha es
Mermaid → nativo, en ms y mediana de cinco muestras. «ELK» está incluido en «Render».

| Caso | Figuras | Render | ELK | Interacción | Paso | DOM |
|---|---:|---:|---:|---:|---:|---:|
| `empty` | 2 | 423,1 → 33,9 | 8,9 | 44,8 → 33,0 | — | 72 → 21 |
| `catalog` | 23 | 679,6 → 116,0 | 78,8 | 42,7 → 30,0 | — | 537 → 283 |
| `calculator` | 38 | 822,2 → 91,7 | 60,6 | 34,3 → 32,2 | — | 832 → 468 |
| `nested-12` | 40 | 924,2 → 93,0 | 57,5 | 31,2 → 21,7 | — | 914 → 521 |
| `functions-20` | 104 | 2066,1 → 252,5 | 151,9 | 33,5 → 34,3 | — | 2388 → 1346 |
| `labels` | 5 | 373,7 → 15,5 | 4,1 | 32,9 → 33,2 | — | 129 → 56 |
| `linear-10` | 10 | 530,7 → 19,7 | 5,2 | 42,1 → 32,5 | 2,0 → 0,3 | 224 → 101 |
| `linear-50` | 50 | 692,0 → 54,7 | 21,6 | 33,9 → 33,0 | 9,2 → 2,2 | 984 → 501 |
| `linear-100` | 100 | 989,8 → 110,7 | 46,3 | 33,2 → 24,0 | 30,2 → 4,4 | 1934 → 1001 |
| `linear-250` | 250 | 2135,6 → 268,8 | 116,5 | 93,9 → 46,3 | 187,0 → 27,9 | 4784 → 2501 |
| `linear-500` | 500 | 7502,1 → 537,8 | 209,9 | 200,3 → 81,1 | 729,5 → 71,1 | 9534 → 5001 |
| `linear-501` | 501 | 4311,5 → 533,7 | 217,3 | 203,2 → 84,2 | 613,7 → 75,8 | 9553 → 5011 |
| `linear-502` | 502 | — → 514,2 | 195,2 | — → 66,6 | — → 66,8 | — → 5021 |
| `linear-1000` | 1000 | — → 1104,5 | 426,5 | — → 253,1 | — → 393,8 | — → 10001 |
| `text-below` | 102 | 1403,7 → 131,7 | 38,0 | 38,3 → 30,7 | — | 1972 → 1621 |
| `text-above` | 102 | — → 142,3 | 42,4 | — → 36,5 | — | — → 1621 |

- **Presupuestos.** Se cumplen los de apertura, interacción, recursos y exportación en los 13 casos
  comparables. Las tres entradas que Mermaid rechaza se dibujan completas, sin elevar sus límites.
- **Exportación.** La captura ya existe al montar la vista: pedirla cuesta 0,1 ms o menos.
- **Primera apertura.** El primer dibujo de la página tomó 567,4 ms, de los cuales 459,5 ms son la
  carga y el arranque del worker. La referencia tomó 602,5 ms. La mejora se nota sobre todo al
  redibujar.
- **Entrega.** La compilación nativa suma 26 archivos, 2 961 684 bytes (968 390 gzip), frente a los
  131 archivos y 4 428 663 bytes (1 357 268 gzip) de la referencia. Hasta el bloque 24 la compilación
  normal contiene Mermaid y también el módulo de ELK.js, aunque no lo solicite.
- **Trabajo pendiente.** Con 1000 figuras, actualizar un paso tomó 393,8 ms, por encima de la
  cadencia de 250 ms. El coste está en reaplicar el historial, no en el dibujo: corresponde al bloque 22.

### Control simultáneo de Mermaid

La referencia es anterior al bloque 3, que indexó los elementos por identidad, y se midió con otra
carga del equipo. Mermaid se repitió minutos después del motor nativo en cuatro casos, con cinco
muestras. **Es la comparación más justa**; la tabla anterior exagera la diferencia:

| Caso | Render | Interacción | Paso | Enlazar acciones |
|---|---:|---:|---:|---:|
| `calculator` | 697,0 → 91,7 | 33,4 → 32,2 | — | 4,6 → 2,1 |
| `functions-20` | 1116,9 → 252,5 | 34,2 → 34,3 | — | 8,7 → 7,6 |
| `linear-250` | 1466,3 → 268,8 | 34,2 → 46,3 | 32,3 → 27,9 | 26,5 → 18,1 |
| `linear-500` | 2831,2 → 537,8 | 82,9 → 81,1 | 111,7 → 71,1 | 75,9 → 52,2 |

El render nativo tarda entre cuatro y ocho veces menos en estos casos. En la actualización de un paso
la ventaja es mucho menor, porque ambos motores comparten el mismo código de estados.

## Presupuestos para la comparación con el candidato

Criterios de ingeniería fijados antes de implementar el reemplazo. Aplicar al comparar dos ejecuciones
en el **mismo equipo**, con igual navegador, geometría, escala, versiones de herramientas, casos,
orden y rondas. No imponer estas cifras como límites del lenguaje ni como pruebas de reloj de CI.

| Indicador | Presupuesto o criterio |
|---|---|
| Corrección | Conservar los 13 casos que dibuja la referencia; ningún caso nuevo se acepta por tiempo si faltan figuras o conexiones. Resolver las 3 limitaciones sin elevar silenciosamente los límites de Mermaid. |
| Apertura completa | Por caso comparable, p50 de `renderMs` no mayor que la referencia más el mayor de 16,7 ms y 10 %. Objetivo de mejora: reducir al menos 20 % en `linear-250` y `linear-500`. |
| Interacción | Comparar `interactionFrameMs` y `stepMs` por separado. Tolerancia de p50: el mayor de un cuadro (16,7 ms) o 10 % adicional. Objetivo de respuesta visual: menos de 100 ms. |
| Recursos | Para ≥100 figuras: no aumentar el número de elementos del SVG; p50 de heap vivo no mayor que la referencia más el mayor de 1 MiB o 10 %. Si el delta tras liberar crece repetidamente, investigar con una prueba de retención antes de concluir que existe fuga. |
| Exportación | Sin pérdida de contenido; p50 de conversión no mayor que la referencia más el mayor de 5 ms o 10 %. El archivo debe pasar las políticas del Host, no sólo producir texto SVG. |
| Entrega | Comparar JS + CSS de producción en bruto y gzip con la misma configuración. Al retirar Mermaid, no exceder el tamaño gzip inicial. Durante la convivencia registrar el coste de ambos por separado, sin atribuir todo el frontend a uno. |

Si se supera un presupuesto, repetir tres series alternando motores y documentar dispersión y causa.
Para evaluar el p95 repetir con `--rounds 20` o más y el mismo conjunto de casos. Los límites observados
no tienen un tiempo de render exitoso con el que comparar: en esos casos se exige primero integridad y
luego se registra una medición nueva. La referencia no sustituye los recorridos de accesibilidad, interacción
o integración en VS Code del bloque 1.
