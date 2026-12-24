# Rendimiento del diagrama

Cuánto cuesta dibujar, mover y exportar un diagrama con el [motor del diagrama](diagram-engine.md), y cómo volver a medirlo.
Los informes son observaciones de un equipo, no resultados que se regeneren al ejecutar las pruebas:
[programas corrientes](baselines/diagram.v1.json) y [programas de estrés](baselines/diagram-stress.v1.json).

## Cómo repetirlo

Con las dependencias de la raíz y del frontend instaladas:

```powershell
npm --prefix frontend run build
$browserPath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
node scripts/diagram/benchmark.mjs --browser $browserPath --rounds 5 --json
node scripts/diagram/benchmark.mjs --corpus stress --browser $browserPath --rounds 3 --json
```

Usar la ruta del Edge o Chromium local; no se descarga ninguno. Sin `--browser` se mide sólo el Host. `--case calculator`
elige una entrada y puede repetirse, `--rounds` acepta de 1 a 100 muestras además del calentamiento y `--dist` indica otra
compilación. Medir con el equipo libre y comparar sólo cifras de la misma tanda: con el equipo ocupado pueden duplicarse.

## Programas de ensayo

Las [16 entradas corrientes](../../test/fixtures/diagram-performance-corpus.v1.js) y las
[11 de estrés](../../test/fixtures/diagram-stress-corpus.v1.js) son fijas. Se mide el documento completo, en vertical y con
conexión curva, con la letra a 14 px y un lienzo de 1000 × 700.

| Entrada | Propósito |
|---|---|
| `empty` | Documento vacío, con Inicio y Fin |
| `catalog` | Las nueve figuras, ambas direcciones de `para` y la lógica |
| `calculator` | Retornos tempranos, decisiones encadenadas y ciclo |
| `nested-12`, `nested-60` | Decisiones anidadas |
| `functions-20` | Veinte funciones y sus llamadas |
| `labels`, `text-below`, `text-above` | Textos largos y caracteres de marcado |
| `linear-*` | Escala por número de figuras seguidas |
| `program-*` | Programas de muchas funciones, de 1000 a 10 000 figuras |
| `single-*` | Lo mismo en una sola función |
| `branches-200` | Una cadena de 200 `sino si` |

Una [prueba](../../test/diagram.performance.corpus.test.js) compara las entradas y sus modelos con los informes, y exige que
todos los casos se dibujen completos. No impone tiempos.

## Qué se mide

Cada par de los informes es **[p50, p95]** por rango más próximo. Los tiempos están en milisegundos.

| Medidas | Alcance |
|---|---|
| `analysisMs`, `projectionMs`, `encodeMs` | Host: analizar el código, construir el modelo y serializar el mensaje |
| `decodeMs` | Validar y restaurar el mensaje en la vista |
| `sceneMs`, `measureMs`, `layoutMs`, `mountMs` | Escena; textos, figuras y puertos; distribución; dibujo y visor |
| `bindMs`, `minimapMs` | Enlazar la interacción y crear el minimapa |
| `frameMs`, `renderMs` | Dos fotogramas tras montar; total desde la escena |
| `searchMs`, `centerMs`, `interactionFrameMs` | Buscar «a», enfocar la última figura y el conjunto con dos fotogramas |
| `stepMs` | Pasar del penúltimo al último paso, en programas lineales |
| `exportMs`, `svgUnits`, `svgBytes` | Dibujar el archivo y su tamaño |
| `domElements` | Elementos montados a tamaño de lectura |
| `liveHeapDeltaBytes`, `disposedHeapDeltaBytes` | Memoria JavaScript con la vista viva y tras liberarla |
| `assets` | JavaScript y CSS de la compilación |

La página de ensayo usa el dibujo, los estilos y la política de contenidos reales, pero no el árbol React ni VS Code.

## Resultados

Intel Core Ultra 7 155H, Edge 159.0.4402.55 sin interfaz ni aceleración gráfica. Medianas en ms; «Host» suma sus
tres fases y «Dibujar» incluye la distribución. «Interactuar» incluye dos fotogramas, unos 33 ms.

| Caso | Figuras | Host | Distribuir | Dibujar | Interactuar | Paso | Exportar | Elementos | Memoria (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `empty` | 2 | 0,8 | 0,1 | 19,5 | 33,2 | — | 0,7 | 19 | 0,1 |
| `catalog` | 21 | 3,2 | 0,3 | 15,2 | 33,3 | — | 1,5 | 207 | 0,2 |
| `calculator` | 38 | 3,4 | 0,4 | 14,7 | 33,3 | — | 2,4 | 392 | 0,2 |
| `nested-12` | 40 | 3,1 | 0,5 | 13,3 | 33,1 | — | 2,2 | 419 | 0,3 |
| `functions-20` | 104 | 7,3 | 1,1 | 32,6 | 33,0 | — | 4,2 | 1142 | 0,6 |
| `labels` | 5 | 1,1 | 0,1 | 17,7 | 33,1 | — | 0,8 | 48 | 0,1 |
| `linear-10` | 10 | 1,1 | 0,2 | 17,2 | 32,9 | 0,1 | 0,8 | 101 | 0,1 |
| `linear-50` | 50 | 2,6 | 0,3 | 11,3 | 33,7 | 0,2 | 2,1 | 501 | 0,3 |
| `linear-100` | 100 | 2,9 | 1,1 | 12,2 | 31,5 | 0,3 | 3,0 | 1001 | 0,5 |
| `linear-250` | 250 | 5,3 | 1,1 | 32,1 | 33,7 | 0,5 | 5,8 | 2501 | 1,2 |
| `linear-500` | 500 | 12,6 | 2,0 | 23,1 | 33,1 | 0,9 | 13,9 | 35 | 1,8 |
| `linear-501` | 501 | 8,7 | 1,7 | 23,0 | 33,2 | 1,0 | 10,6 | 35 | 1,8 |
| `linear-502` | 502 | 10,4 | 1,9 | 20,8 | 32,7 | 0,9 | 10,7 | 35 | 1,8 |
| `linear-1000` | 1000 | 23,2 | 2,9 | 25,4 | 33,3 | 1,0 | 15,7 | 35 | 3,5 |
| `text-below` | 102 | 3,0 | 0,4 | 30,5 | 26,9 | — | 4,8 | 1419 | 0,6 |
| `text-above` | 102 | 3,4 | 0,5 | 33,9 | 25,2 | — | 5,1 | 1419 | 0,6 |

| Estrés | Figuras | Host | Distribuir | Dibujar | Interactuar | Exportar | Elementos | Memoria (MiB) | SVG (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `program-1000` | 1042 | 69,5 | 6,9 | 48,8 | 20,4 | 28,4 | 78 | 4,4 | 0,7 |
| `program-3000` | 3100 | 131,6 | 17,5 | 90,2 | 31,5 | 59,5 | 78 | 12,7 | 2,1 |
| `program-5000` | 5131 | 190,1 | 25,4 | 128,1 | 37,7 | 107,5 | 78 | 20,9 | 3,5 |
| `program-10000` | 10 304 | 378,6 | 40,2 | 234,9 | 55,1 | 242,3 | 78 | 41,9 | 7,1 |
| `single-1000` | 957 | 35,2 | 6,5 | 37,6 | 32,3 | 21,0 | 38 | 4,4 | 0,7 |
| `single-2000` | 1907 | 81,2 | 17,8 | 76,2 | 29,5 | 36,4 | 38 | 8,8 | 1,4 |
| `single-5000` | 4739 | 204,1 | 35,1 | 143,5 | 39,6 | 96,6 | 38 | 22,1 | 3,7 |
| `linear-5000` | 5000 | 117,1 | 15,7 | 84,2 | 35,2 | 73,2 | 35 | 17,5 | 2,7 |
| `linear-10000` | 10 000 | 239,5 | 32,4 | 154,6 | 46,5 | 200,6 | 35 | 34,9 | 5,4 |
| `branches-200` | 407 | 12,6 | 5,9 | 37,6 | 32,9 | 17,3 | 623 | 2,6 | 0,4 |
| `nested-60` | 94 | 12,9 | 2,3 | 26,3 | 32,9 | 6,3 | 1325 | 0,9 | 0,1 |

- Con más de 400 figuras sólo se montan las que se ven: por eso `linear-500` tiene menos elementos que `linear-250`.
- Tras liberar la vista no queda memoria retenida. En `linear-10000` puede tardar unos 300 ms en recogerse.
- La compilación suma 18 archivos JavaScript y CSS, 1 355 568 bytes (500 774 con gzip). La entrada del diagrama ocupa
  274 575.

### Mientras se usa el panel

La tarea más larga que detiene el panel completo, en ms. Se midió con el equipo ocupado: son cifras prudentes.

| Operación | 3000 figuras | 5000 en una función | 10 000 figuras |
|---|---:|---:|---:|
| Cambiar un texto | 139 | 257 | 395 |
| Insertar una instrucción | 103 | 195 | 386 |
| Desplazar viéndolo todo | 64 | 112 | 229 |
| Desplazar o ampliar a tamaño de lectura | 19 | 18 | 18 |
| Buscar | 28 | 23 | 39 |
| Cambiar de tema | 26 | 31 | 257 |
| Volver de una función al programa entero | 77 | 107 | 316 |
| Un paso de la ejecución | 32 | 21 | 18 |

## Presupuestos

Al cambiar el motor, comparar dos tandas seguidas en el mismo equipo. No son límites del lenguaje ni pruebas de reloj.

| Indicador | Criterio |
|---|---|
| Corrección | Ningún caso se acepta por tiempo si faltan figuras o flechas |
| Dibujar e interactuar | Mediana no mayor que la anterior más 16,7 ms o el 10 %, lo que sea más |
| Recursos | Sin más elementos montados; memoria viva no mayor que la anterior más 1 MiB o el 10 % |
| Exportar | Mediana no mayor que la anterior más 5 ms o el 10 %, y el archivo pasa la validación del Host |
| Entrega | Sin aumentar el tamaño comprimido sin motivo |
