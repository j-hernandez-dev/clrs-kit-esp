# Motor del diagrama

El diagrama de flujo se dibuja con código propio, sin una biblioteca de diagramas. Esta guía explica cómo se
construye, qué garantiza y cómo se comprueba. El [comportamiento para quien lo usa](flow-diagrams.md), el
[rendimiento](diagram-performance.md) y los [contratos de los Webviews](../webviews/frontend.md) están aparte.

**CLRS decide qué existe, qué significa y qué se puede editar.** El motor sólo decide dónde situarlo y cómo se ve, y
devuelve la identidad del objeto sobre el que actúa el usuario.

## Del código al dibujo

```text
Código CLRS → AST → modelo del diagrama                                  Extension Host
                          │  mensaje diagram-model
                          ▼
modelo → escena → medidas de texto → figuras → puertos → distribución    Webview
                                                               │
                                          descripción del SVG ◄┘
                                             │              │
                                        lienzo vivo    archivo SVG
```

| Paso | Módulo | Resultado |
|---|---|---|
| Escena | [`DiagramScene`](../../frontend/src/scene/DiagramScene.js) | Grupos, figuras y flechas del alcance visible |
| Medidas | [`DiagramTypography`](../../frontend/src/renderer/DiagramTypography.js), [`DiagramLabelMetrics`](../../frontend/src/scene/DiagramLabelMetrics.js) | Tamaño y renglones de cada texto |
| Figuras | [`DiagramFigureGeometry`](../../frontend/src/scene/DiagramFigureGeometry.js) | Contorno y caja de texto de cada figura |
| Puertos | [`DiagramPorts`](../../frontend/src/scene/DiagramPorts.js) | Dónde toca cada flecha a sus figuras |
| Distribución | [`DiagramLayout`](../../frontend/src/layout/DiagramLayout.js) | Posiciones y recorridos absolutos |
| Dibujo | [`NativeSvgDrawing`](../../frontend/src/renderer/NativeSvgDrawing.js) | SVG del panel o del archivo |

Cada paso devuelve datos inmutables y no conoce los siguientes. Todos recorren el modelo un número fijo de veces.

## Sesión y vista

La [sesión](../../frontend/src/renderer/DiagramRenderJob.js) es una por panel y la única dueña de lo que se ve.
`start(...)` abre un trabajo y cancela el anterior; `render(request)` y `prepare(request)` reciben:

- `scene`, `container`, `themeConfig`, `bindingId`, `documentVersion` y `signal`, que hay que comprobar tras cada espera.
- `measureLabels()`, `measureFigures()`, `resolvePorts()` y `resolveLayout()`: promesas que comparten el trabajo. Cada
  paso se calcula una vez, cuando alguien lo pide.
- `breathe()`: con más de 400 figuras cede el paso entre fases, para que el panel responda y un trabajo sustituido no siga.

| Miembro de la vista | Para qué |
|---|---|
| `svgElement`, `viewport` | Raíz del dibujo y [controlador del encuadre](../../frontend/src/navigation/DiagramViewport.js). |
| `findNode`, `findEdge` | Elemento montado, o `null`. Reciben `node.id` y `edge.identity.modelId`. |
| `hasNode`, `hasEdge`, `getNodeBox`, `getEdgeBox` | Si una pieza existe y dónde está, aunque no esté montada. |
| `isWindowed`, `isDetailed`, `identify`, `keep`, `onMounted` | Dibujo por partes: si lo es, si una pieza muestra su texto, a cuál pertenece un elemento, cuáles mantener montadas y qué se acaba de montar. |
| `getShapes`, `readStyles` | Contornos y colores para la miniatura, sin leer el documento. |
| `prepare(request)` | Calcula otra revisión sin cambiar lo que se ve y devuelve la función que la muestra. |
| `applyTheme(themeConfig)` | Cambia los colores sin medir ni distribuir. Rechaza un tema inválido sin pintar nada. |
| `exportSvg()`, `dispose()` | Archivo autónomo y liberación del dibujo. |

- **Vigencia.** Sólo el último trabajo llega a verse. Uno sustituido termina con `null`, aunque repita archivo y versión.
- **Error.** Rechaza `ready` y retira el dibujo, que ya no corresponde al programa. El panel lo explica y ofrece reintentar.
- **Exportación.** Exige el vínculo y la revisión vigentes, y espera si esa revisión todavía se está dibujando.
- **Arranque.** Hasta que el Host envía el programa no se dibuja nada: un `Inicio → Fin` provisional parecería el suyo.

## Escena

`createDiagramScene(model, { direction, connectionStyle })` transforma el modelo después de elegir el alcance.

| Registro | Datos |
|---|---|
| Grupo | `id`, `kind`, `title`, `nodes` y `edges`. El flujo simple no tiene marco ni título. |
| Figura | `id`, `type`, `shape`, `label`, `identity`, `location`, `synthetic` y `reference`. |
| Flecha | `id`, `source`, `target`, `label` e `identity`, con su relación y su punto de inserción. Dos flechas paralelas son distintas. |
| Etiqueta | `{ id, kind, text }`, con el texto original, sin escapes ni recortes. La de una estructura lleva además `sections`: cuántas líneas tiene cada compartimento. |

Una escena incoherente (extremos en otro grupo, identificadores repetidos) se rechaza antes de medir. Si dos funciones
tienen el mismo nombre, cada declaración recibe [su propio ámbito](../../src/diagram/model/DiagramUtilities.js):
`function_F` y `function_F-2`. Así el diagrama se ve mientras se corrige el error.

`describeDiagramDrawing` resume todo lo que puede cambiar el dibujo. Si dos revisiones coinciden, como al escribir un
comentario, las figuras adoptan sus líneas nuevas y no se dibuja nada.

## Medidas de texto

Las etiquetas usan la fuente del editor. `.diagram-canvas` la declara en CSS y `DiagramTypography` la lee de ahí para medir
en un lienzo Canvas 2D, antes del zoom.

- Cada etiqueta tiene `width`, `height` y `lines`, con su línea base y su avance. Un texto se parte a partir de 640 px, por un
  espacio o entre grafemas. No se trunca ninguno.
- En una etiqueta con compartimentos sólo se centra el primero; las demás líneas empiezan a la izquierda. Cada
  una deja 8 px hasta la línea que separa los compartimentos; el nombre, 4.
- Las figuras de instrucción reservan al menos 96 px y el ancho de 12 ceros.
- Las medidas se comparten entre revisiones: hasta 1024 entradas y 65 536 caracteres.
  [`PassCache`](../../frontend/src/scene/PassCache.js) nunca expulsa lo que usa el dibujo en curso.
- Cambiar de fuente, tamaño o grosor obliga a medir de nuevo; cambiar de color, no.

## Figuras

Coordenadas locales en píxeles CSS, con el origen en la esquina superior izquierda. `outline` recorre el centro del trazo:
un estado que lo engrosa no mueve nada.

| Forma | Dimensiones |
|---|---|
| Proceso | Rectángulo con 8 px de margen por lado. |
| Llamada | Dos franjas más de 8 px, con sus separadores. |
| Terminal | Extremos semicirculares fuera de la anchura del texto. Inicio, firma, retorno y fin. |
| Decisión | Rombo de diagonales `w + √(wh)` y `h + √(wh)`, con `w` y `h` del texto con margen. |
| Preparación | Hexágono con puntas de un cuarto de la menor dimensión. |
| Entrada y salida | Paralelogramo cuya parte recta contiene todo el texto. |
| Estructura | Rectángulo con una línea entre el nombre, los campos y los métodos. Tiene 8 px de margen, y 4 encima del nombre, que ocupa menos alto. |
| Unión | Círculo de radio 4, sin texto. |

## Puertos

Cada flecha tiene un puerto en cada extremo, con su rol, su lado y su contacto exacto sobre el
[contorno](../../frontend/src/scene/DiagramOutline.js). La rama la decide la relación del modelo, no el texto del rótulo.

| Uso | Vertical | Horizontal |
|---|---|---|
| Entrada y avance | Norte → sur | Oeste → este |
| Salidas de `si` | Sur: Sí a la izquierda, No a la derecha | Este: Sí arriba, No abajo |
| Salidas de ciclo | Sur: la salida en el eje, el cuerpo a la derecha | Este: la salida en el eje, el cuerpo debajo |
| Unión | Entradas sobre el arco superior | Entradas sobre el arco izquierdo |
| Regreso de ciclo | Lado este | Lado sur |

## Distribución

[`ForwardFlow`](../../frontend/src/layout/ForwardFlow.js) coloca cada ámbito a partir de su estructura. No hay otro motor de
respaldo: reconoce cualquier modelo que produce el diagramador, y rechaza un grafo que no sea el flujo de un programa.

1. **Carriles.** Cada bloque ocupa uno. Un `sino si` va en el No anterior. Un No sin cuerpo conserva su flecha y su punto
   de inserción.
2. **Anchura.** Las figuras de una secuencia comparten eje. Cada lado reserva el ancho real de sus ramas y rótulos.
3. **Avance.** Separación regular. Lo que sigue a una decisión empieza después de su rama más larga.
4. **Ciclos.** El cuerpo queda a un lado y su regreso lo rodea por fuera, uno por nivel. Un cuerpo vacío vuelve sin
   inventar una instrucción. Un `retornar` no regresa. `mientras` es un rombo con Sí y No. `para` es sólo su hexágono: el
   texto ya dice inicio, límite y paso, así que comprobar y actualizar van implícitos y sus dos salidas no llevan rótulo.
5. **Uniones.** Sólo se reúnen las ramas que llegan. Si todas retornan, no hay unión.

El [trazo](../../frontend/src/layout/ConnectionPath.js) es una decisión aparte: cambiar de estilo conserva puertos, sentido
y rótulos.

| Tramo | Curvo | Recto | Ortogonal |
|---|---|---|---|
| Del rombo a su carril | Curva que llega siguiendo el carril | Diagonal | Baja, cruza y baja |
| De `para` a su cuerpo | Curva en S, perpendicular al hexágono | Sale recta y cruza en diagonal | Baja, cruza y baja |
| Del carril a la unión | Curva con llegada inclinada | Diagonal, con un quiebre si viene de lejos | Codo a 12 px |
| Regreso de ciclo | Esquinas de 28 px | Esquinas recortadas de 16 px | Ángulos rectos |

Cada curva queda dentro de la banda libre que se comprobó para ella. Varias llegadas a una unión por el mismo lado se abren
en abanico, para que se distingan y se puedan pulsar.

La [composición](../../frontend/src/layout/ScopeLayout.js) reparte los ámbitos en una fila o, a partir de cuatro, en la
combinación de filas de menor lado máximo. En horizontal son columnas. El título deja 12 px por arriba y 20 a cada lado.
Aislar una función no cambia su geometría.

## Dibujo

El dibujo se describe entero como datos y [`SvgTree`](../../frontend/src/renderer/SvgTree.js) escribe sólo lo que difiere de
la descripción anterior. Actualizar equivale siempre a dibujar de nuevo, pero conserva los elementos que siguen ahí.
[`SceneTracker`](../../frontend/src/scene/SceneTracker.js) reconoce cada figura entre revisiones: las funciones por su
nombre y las figuras por lo que hay antes y después del cambio.

| Operación | Distribución | Dibujo |
|---|---|---|
| Señalar, enfocar, seleccionar, un paso, cobertura, errores, cursor, búsqueda, zoom, minimapa | No | No |
| Cambiar de tema | No | Sólo colores |
| Comentario o línea en blanco | No | No |
| Otro texto con las mismas medidas | Sí | Sólo ese texto |
| Insertar, eliminar o cambiar medidas | Sí | Lo que cambia y lo que se desplaza |
| Orientación o estilo | Sí | Posiciones y trazos |

- Mientras se calcula se sigue viendo el dibujo anterior y el lienzo lleva `aria-busy`. Pulsar una figura elige la misma en
  la revisión nueva; si ya no existe, no ocurre nada.
- Todas las flechas comparten una punta, que toma el color de su línea. Sólo la que se señala, se enfoca o se selecciona
  [recibe la suya](../../frontend/src/presentation/DiagramArrowheads.js), para poder crecer desde el vértice hacia atrás.
- La línea [termina dentro de la punta](../../frontend/src/renderer/ArrowShape.js), a 7,5 px de la figura, y el vértice queda
  en el contacto. Así puede engrosarse sin asomar por delante. La distribución y los puertos no lo saben.
- Las figuras y flechas en reposo no llevan filtros: uno, aunque fuera neutro, obligaría a pintarlas por separado.
- El texto del programa sólo llega a `textContent`. Nunca forma nombres, atributos, estilos ni selectores.

### Sólo se monta lo que se ve

Con más de 400 figuras se montan las que tocan el área visible y medio lienzo más por cada lado
([`DrawingWindow`](../../frontend/src/renderer/DrawingWindow.js)). Una flecha larga se comprueba tramo a tramo. De lejos,
cuando la letra mide menos de 3 px, quedan los contornos sin texto. Comparar todas las piezas de 10 000 figuras tarda menos
de 1 ms, así que no hay índice espacial.

| Abarca el programa entero | Cómo |
|---|---|
| Búsqueda | Recorre el modelo. Ir a una coincidencia la centra y la monta. |
| Teclado | `Tab` recorre todo en el mismo orden: la pieza anterior y la siguiente están siempre montadas y la vista sigue al foco. |
| Ejecución, cobertura, errores y cursor | El estado se guarda por identidad y aparece al montar la figura. |
| Edición | Un formulario no depende de que su figura esté a la vista; al cerrarlo recupera el foco. |
| Minimapa y exportación | Salen de la descripción, no del documento. |

## Temas

[`themes/`](../../frontend/src/themes/ThemeManager.js) define seis temas con colores literales. `defineDiagramTheme` los
valida y congela.

| Token | Uso |
|---|---|
| `canvas.background`, `appearance` | Lienzo y si es claro u oscuro |
| `arrow` | Flechas y puntas |
| `branch` | Fondo y texto de Sí y No |
| `subgraph` | Marco y título de cada ámbito |
| `nodes[tipo]` | Relleno, contorno, grosor y texto de los diez tipos |
| `--diagram-state-*` | Colores de los estados, como variables CSS del lienzo |

Se exige un contraste de 4,5 para texto y 3 para contornos, flechas y estados, contando la transparencia.
`ensureContrast` ajusta lo mínimo y conserva el tono. Los colores de VS Code y los de los estados se comprueban contra el
lienzo elegido. El recorrido de la ejecución tiene un verde propio, vivo sobre fondo oscuro e intenso sobre claro, con un
contraste de 4: el verde del editor, que usa la cobertura, queda apagado en un lienzo claro.

## Estados

Una figura tiene un solo contorno. [`DiagramVisualState`](../../frontend/src/presentation/DiagramVisualState.js) decide
quién lo ocupa; los demás pasan a un anillo o a una insignia.

| Prioridad | Aspecto | Si otro lo ocupa |
|---|---|---|
| 1. Fallo de ejecución | Rojo, 5 px, brillo | — |
| 2. En espera o pausado | Atención, 5 px | — |
| 3. Paso actual | Ejecución, 5 px, brillo; late en vivo | — |
| 4. Ejecutado | Ejecución, 3 px | — |
| 5. Diagnóstico | Rojo, 5 px, brillo e insignia `!` | Anillo e insignia |
| 6. Búsqueda activa | Atención, 5 px, brillo | Anillo continuo |
| 7. Coincidencia | Atención, 3 px, segmentado | Anillo segmentado |
| 8. Ubicación en el código | Ubicación, 4 px, brillo | Anillo |
| 9. Foco del teclado | Foco, 3 px | Anillo exterior |
| 10. Cobertura parcial, ausente o desconocida | Patrón e insignia `◐`, `○` o `?` | Insignia |

La cobertura completa sólo lleva la insignia `✓`. La selección recorre el contorno con trazos móviles, o un anillo si el
dueño necesita un trazo continuo.

[`DiagramStatePresenter`](../../frontend/src/presentation/DiagramStatePresenter.js) guarda los estados por identidad y
escribe sólo lo que cambia. Cada función de resaltado sustituye su capa y no conoce las demás. Las clases
`clrs-diagram-*` y los atributos ARIA describen todos los hechos, se vean o no en el contorno. Una única regla de la hoja
de estilos pinta el contorno; una prueba impide añadir otra que compita. Lo que lleva `data-clrs-transient` no entra en el
minimapa ni en el archivo.

## Interacción y edición

[`DiagramDomInteraction`](../../frontend/src/interaction/DiagramDomInteraction.js) atiende todo con un juego de manejadores
en el SVG. Cada flecha tiene una zona de clic de 18 px (24 con puntero grueso), siempre debajo de los trazos visibles:
responde la línea pulsada.

- **El formulario sigue a su figura.** Si el código cambia antes de aceptar,
  [`followDiagramEntity`](../../frontend/src/editor/DiagramEditContinuity.js) busca la misma figura en el modelo nuevo y
  conserva lo escrito. Si cambió o desapareció, el formulario se cierra: nunca actúa sobre otra.
- **El foco vuelve** a la figura editada, a la nueva o a la que ocupa el lugar de la eliminada; tras un rechazo, al campo que
  se escribía. Una flecha sólo se resalta por tener el foco si se llegó a ella con el teclado.
- Con el tabulador se recorren, por ámbito, las flechas y después las figuras.

## Encuadre, zoom y minimapa

[`useDiagramFraming`](../../frontend/src/hooks/useDiagramFraming.js) decide el encuadre; el controlador sólo mueve la vista.

| Situación | Encuadre |
|---|---|
| Primer dibujo, u otro archivo, alcance u orientación | A tamaño legible. Si no cabe, por la primera figura del programa. |
| Edición, cambio en el código, estilo o fuente | Mismo zoom; la figura más próxima al centro sigue en su sitio. |
| Se veía el diagrama completo | Se vuelve a ajustar completo. |
| Cambia el tamaño del panel | El punto central sigue en el centro. |

Ajustar y centrar usan el espacio que no cubren las barras ni los formularios. El zoom va de 0,05 a 24 veces el ajuste
completo, y siempre llega al 400 %.

El [minimapa](../../frontend/src/navigation/DiagramMinimap.js) se pinta en un Canvas a partir de la descripción del dibujo,
agrupada por aspecto. Mover la vista sólo desplaza su recuadro.

## Reproducción

[`DiagramExecutionProjection`](../../src/diagram/execution/DiagramExecutionProjection.js) convierte la traza en una sola
secuencia, de la que salen el contador, la figura activa, el recorrido y el centrado. Continúa donde quedó con cada lote de
pasos. [`useDiagramPlayback`](../../frontend/src/hooks/useDiagramPlayback.js) elige el paso y la cadencia, sin enviar nada
al Host.

| Velocidad | Entre pasos | Animación |
|---|---:|---:|
| `0.1×` | 5000 ms | 4200 ms |
| `0.5×` | 900 ms | 800 ms |
| `1×` | 500 ms | 480 ms |
| `2×` | 250 ms | 240 ms |

Al avanzar un paso, [el flujo pasa de una figura a la siguiente](../../frontend/src/execution/DiagramPlaybackAnimation.js):

1. **Viaje, 60 % del tiempo.** Un cometa recorre las flechas del paso como un solo trayecto, sin detenerse en las uniones, y
   las enciende a su paso. Una que ya se había recorrido sigue encendida.
2. **Llegada, 40 %.** La luz rodea el contorno desde el punto de contacto, por los dos lados, tiñe la figura un instante y se
   disipa en una onda. Un salto entre funciones no inventa una flecha: sólo tiene llegada.

Hasta que llega el flujo, el presentador retiene el aspecto anterior de la figura y de las flechas (`hold`). Los datos, las
clases y ARIA ya son los nuevos. El cometa y la luz son trazos superpuestos, sin filtros.

La barra dice qué hace el programa en cada paso. [`describeExecutionStep`](../../frontend/src/execution/ExecutionTraceState.js)
usa siempre los términos del lenguaje, en gerundio y con el código de la figura, en una sola línea:

| Paso | Mensaje |
|---|---|
| Proceso, entrada y salida | `Asignando total = 0`, `Leyendo dato`, `Escribiendo total` |
| Decisión y `mientras` | `Evaluando si total > 5`, `Evaluando ciclo mientras n > 0` |
| `para`, al empezar y en cada vuelta | `Preparando ciclo para i = 1 hasta 5`, `Actualizando ciclo para i = 1 hasta 5` |
| Llamada, firma, retorno y Fin de función | `Llamando a Doble(2)`, `Entrando a Doble`, `Retornando n * 2 desde Doble`, `Saliendo de Principal` |
| Inicio y Fin globales | `Iniciando el programa`, `Finalizando el programa` |
| Archivo incluido, espera y pausa | `Ejecutando util.clrs`, `Esperando un cuadro de diálogo`, `Esperando al depurador` |

Al terminar con error, los retornos finales de la traza son marcos deshechos y no cuentan. Cambiar de alcance conserva el
paso, o el último visible hasta ese momento.

### Pruebas

En un archivo `.prueba.clrs` la barra es de una prueba, y una lista permite [cambiar a otra](../testing/library-3.0.md#diagrama-de-flujo).
[`DiagramTests`](../../extension/controllers/DiagramTests.js), en el Host, conserva los pasos de todas y elige cuál se ve; la
vista sólo recibe los de esa, en `diagram-tests`, y pide otra con `select-test`. La secuencia se calcula igual que la de un
programa, con dos diferencias:

- `trace.isTest` omite el Inicio y el Fin del flujo global.
- Al abrir una prueba se muestra su función entera, moviendo lo justo y sin que la tapen el minimapa ni las barras
  (`showFlow`). Si no cabe, se centra la figura donde terminó. Recorrerla centra cada paso, como en un programa.

La lista es el mismo [`Select`](../../frontend/src/controls/Select.jsx) de las demás barras, con un símbolo y un dato en cada
opción.

## Diagnósticos y cobertura

`findDiagramNodeAtLocation` relaciona cada línea con su figura: manda la instrucción que **empieza** en ella. Con un error
de sintaxis se conserva el último dibujo válido o, si no hay ninguno, se muestra la
[pantalla de error](../webviews/frontend.md#pantallas-de-carga-y-de-error), y
[`DiagramRevisionDrift`](../../src/diagram/model/DiagramRevisionDrift.js) traduce el error y el cursor a sus figuras. Los
formularios explican por qué no pueden aplicar cambios. La cobertura corresponde a la revisión que se probó.

## Exportación

[`exportNativeSvg`](../../frontend/src/renderer/NativeSvgExporter.js) dibuja el archivo al pedirlo, con la misma función
que el lienzo y sin conocer la vista: no puede contener zoom, estados ni interacción.

- Un color translúcido se guarda como el opaco que se ve sobre el lienzo. El fondo queda transparente.
- Cada renglón lleva escrito su ancho: si falta la fuente, el texto se ajusta a su figura.
- Un carácter que XML no admite se guarda como `�`.
- El Host [valida el archivo](../../extension/security/StandaloneDiagramSvg.js) contra una
  [lista cerrada](../../src/webview/DiagramSvgPolicy.js): sólo los elementos y atributos que escribe el dibujo. Sin hojas de
  estilo, HTML, imágenes, enlaces ni scripts.

## Seguridad

La [política de contenidos](../../extension/commands/webview/WebViewContent.js) del panel sólo admite recursos de la
extensión. No conecta a ninguna parte, no abre workers, no carga imágenes `data:` ni `blob:` y no admite estilos en
atributos. Las suites de navegador fallan si el panel intenta algo que la política impide.

## Límites

Los tamaños se expresan en figuras, que en un programa corriente equivalen aproximadamente a líneas de código.

| Tamaño | Qué esperar |
|---|---|
| Hasta 1000 figuras | Un cambio se ve al momento. |
| Hasta 5000 | En menos de un segundo, con la pausa de 200 ms que se espera al escribir en un archivo de más de 32 KiB. |
| Hasta 10 000 | Entre uno y dos segundos. Sirve para consultar, no para escribir con comodidad. |
| Más de 16 000, o un archivo de más de 512 KiB | No se dibuja. Un aviso propone repartirlo con `incluir` o abrir una selección. |
| SVG de más de 8 MiB, unas 11 000 figuras | No se exporta entero. Un aviso propone hacerlo por funciones. |

- En una unión ortogonal con tres o más ramas por el mismo lado, los últimos 30 px coinciden.
- Un lector de pantalla que explore sin `Tab` sólo encuentra las figuras montadas.
- En un programa de consola, una pausa del depurador muestra el paso activo sin distinguirlo como espera.
- Con un tema oscuro las flechas son claras: para papel blanco conviene exportar con un tema claro.

## Criterios de aceptación

Cualquier cambio del motor debe conservarlos. Pueden variar las coordenadas, los recorridos y la estructura del SVG; no el
grafo, su significado, su legibilidad ni el resultado de cada acción.

### Sesión, modelo y entrega

| ID | Criterio |
|---|---|
| SES-01 | `CLRS.toggleDiagram` abre el diagrama desde editor, paleta e inicio contextual. Conserva apertura, revelado, ocultación, movimiento y cierre; una vista oculta no pierde su vínculo. `CLRS.generateCodeDiagram` es un registro vacío de compatibilidad, no otra vía de exportación. |
| SES-02 | Documento completo o fragmento: respetar URI, versión, rango, primera columna y origen de línea; otro editor activo no redirige Ir, Guardar, ejecutar ni editar. Usar el diagrama de un archivo cerrado lo vuelve a abrir; si cambió en el disco, se ve lo que tiene. Verificar Guardar como y fuente no disponible. |
| SES-03 | `idle` vacío permite primera inserción; `ready` muestra el modelo; carga, error y recuperación no confunden revisiones. Una fuente inválida puede conservar el último dibujo válido del mismo vínculo, nunca autorizar una edición obsoleta ni mostrarlo como resultado de otro archivo. |
| SES-04 | Respetar `webview-ready` → `diagram-document` → `document-ready` con `bindingId`. Ignorar respuestas desfasadas, eventos de otro modo y resultados tras desmontaje. Al sustituir la vista liberar listeners, temporizadores, animaciones y visor. |
| SES-05 | Entrada rápida, cambio de tema/alcance u ocultar y volver durante un render: sólo queda una escena vigente; sin superposición de resultados, doble acción ni captura vieja exportable. Error de render recuperable al siguiente modelo válido. |

### Grafo, etiquetas y conexiones

El [catálogo de formas](../../frontend/src/scene/DiagramScene.js) tiene diez tipos de nodo.
No confundirlos con los nueve tipos de sentencia editables: varios usan la misma forma y no toda
figura es una sentencia.

| ID | Criterio |
|---|---|
| GRA-01 | `start`: terminal de Inicio, firma de función y Fin según el modelo; `return`: terminal de retorno. Distinguir origen, cierre natural y salida explícita. Una firma muestra el nombre y sus parámetros. |
| GRA-02 | `process` rectángulo de asignación, `call` subproceso con doble lateral, `read` y `write` paralelogramos diferenciados por Entrada y Salida, `structure` rectángulo con compartimentos. Conservar símbolos y textos del modelo. |
| GRA-03 | `decision` rombo de condición, `preparation` hexágono de `para`, con su comprobación implícita, `merge` unión circular auxiliar. Contornos y puntas se tocan en el borde real, sin penetrar texto ni quedar separados. |
| GRA-04 | Secuencia y ramas Sí/No de `si`, `sino si` y `sino`: distinguir rama ausente de retorno. Continuar por el sucesor correcto aunque esté en un bloque exterior. No crear fusiones huérfanas cuando todas las ramas retornan. |
| GRA-05 | `mientras` y `para`: distinguir entrada, cuerpo, retroceso y salida; respetar ciclos anidados, cero iteraciones, `hasta`, `bajahasta` y `paso`. Una salida falsa lleva a la continuación o al cierre del ámbito; un retorno no vuelve al ciclo. |
| GRA-06 | Mantener flujo principal, global y funciones según existan. Títulos, límites y contenidos no se solapan ni mezclan. Una función declarada dentro de otra tiene su propio marco, y ninguna flecha sale de él. No dibujar enlaces físicos entre llamador y función que no estén en el modelo. |
| GRA-07 | Conservar etiquetas largas, índices, operadores, cadenas, espacios significativos, tildes, `VERDAD`, `FALSO`, `NULO` y `Retornar expresión` sin salto impuesto. Probar caracteres HTML y directivas como texto literal, sin doble escape. El editor obtiene la expresión original, no el texto decorado. |
| GRA-08 | Cada flecha conserva ID, extremos, sentido, rótulo y destino editable aunque se redirija o comparta recorrido parcial. La punta no cambia en otra flecha al resaltar ésta. No confundir puntos de enrutamiento con fusiones semánticas. |

### Presentación y navegación

| ID | Criterio |
|---|---|
| VIS-01 | Al montar: tema `vscode`, vertical `TB`, curvo, diagrama completo, minimapa visible. Preservar opciones durante redibujos del panel; no exigir persistencia nueva entre sesiones. |
| VIS-02 | Temas `vscode`, `classic`, `modern`, `pastel`, `sober` y `dark`. Revisar VS Code claro, oscuro y alto contraste, cambios en vivo y familia, tamaño y peso de la fuente. Los controles siguen el editor independientemente del lienzo. |
| VIS-03 | Vertical `TB` y horizontal `LR` × curvo, lineal y ortogonal. Respetar sentido de llegada y etiquetas Sí/No al alternar; el esquema temático no cambia las conexiones. |
| VIS-04 | Aislar principal, global o función sólo cuando existan, sin mutar el original. Si el ámbito desaparece, volver al completo. Buscar en el flujo visible sin distinguir mayúsculas ni tildes, indicar coincidencias y activa, recorrer circularmente con botones, Enter y Mayús+Enter. |
| VIS-05 | Encuadre inicial legible, arrastre, zoom con rueda, límites del visor, Ajustar el flujo visible y Centrar y ajustar el nodo activo. Tras cambiar el ancho, centrar en una sola acción; prioridad coincidencia activa → foco de ejecución → nodo del editor. Deshabilitar sin destino. |
| VIS-06 | Alternar minimapa, actualizar el rectángulo visible con zoom, desplazamiento y tamaño; clic para navegar. Conservar geometrías y colores sin exigir etiquetas del lienzo ni capturar el pulso. |
| VIS-07 | Distinguir reposo, puntero, foco, selección editable, ubicación en código, coincidencias, ejecución, diagnóstico y cobertura. Al retirar una capa reaparecen las restantes y su tema, sin estilos acumulados. Con movimiento reducido conservar indicación sin animación. |
| VIS-08 | Activar nodos y conexiones operables por puntero, Enter y espacio; conservar orden de tabulación, rol, nombre, foco visible y `aria-pressed`. Zona de flecha 18 px (24 con puntero grueso), sin iniciar paneo accidental. Escape y fondo limpian según el contexto del formulario. |

### Edición estructural

La fuente de los campos es [DiagramEditSchema](../../src/diagram/editing/DiagramEditSchema.js):
`return` (expresión), `assignment` (destino y expresión), `read` (variables), `write` (expresiones),
`if` y `while` (condición), `for-to` y `for-downto` (variable, inicialización, límite, paso opcional),
`function-call` (identificador, argumentos opcionales). `function-declaration` es estructural
(identificador, parámetros opcionales), no una décima sentencia insertable.

| ID | Criterio |
|---|---|
| EDI-01 | Seleccionar abre el formulario correcto sin saltar al editor. Ir navega al rango; Cancelar/Escape no mutan. Cursor del editor señala la figura más específica. Tras redibujar, mantener selección por identidad válida, no por referencia DOM. |
| EDI-02 | `update-node` respeta borrador, validación y campos, indentación, cuerpo, saltos y hermanos. Sólo escribe los campos que cambiaron: los demás, el formato y los comentarios de la instrucción quedan como estaban. Paso vacío implica 1 sin cláusula, paso explícito reaparece. Las etiquetas no alteran cadenas, arreglos ni literales al aceptar. |
| EDI-03 | `insert-node` al inicio, entre sentencias o al final, dentro de secuencia o ramas; insertar en No ausente materializa `sino`. En vacío usar `Inicio → Fin`. No separar un comentario de la instrucción que describe; el cuerpo provisional de una estructura no introduce errores. No ofrecer `retornar` fuera de funciones ni inserción sin punto estructural. |
| EDI-04 | `create-function` sólo en documento completo: validar nombre, evitar duplicados e insertar antes de Principal con cuerpo válido. La firma admite edición y eliminación; la llamada automática global es consultable, pero ni editable ni eliminable, incluso con mensaje manipulado. |
| EDI-05 | `delete-node` exige confirmar en dos etapas el impacto real: instrucción, rama, bloque o función. Escape desde el aviso vuelve al editor de figura. Proteger cuerpos obligatorios y cierre final; retirar sólo el `sino si` elegido o el `sino` que queda vacío. |
| EDI-06 | Retornos tempranos eliminables según estructura. Vaciar el retorno final produce Fin sintético editable no eliminable; aceptar vacío allí no escribe, dar expresión restaura retorno. Distinguirlo del Fin global. |
| EDI-07 | El Host revalida `requestId`, revisión, identidad, ámbito, origen, texto y operación. Mientras espera, no sustituir el destino. Rechazar fragmento inseguro, mensaje inválido o revisión vieja sin escritura, y decir la causa en el formulario; toda petición recibe respuesta. Una parte editada no deja inválido el archivo. Éxito: una sola edición reversible con Deshacer. |

### Ejecución, depuración y reproducción

| ID | Criterio |
|---|---|
| TRA-01 | Distinguir ejecutar/detener el documento enlazado de reproducir/pausar su historial. Preservar estado, contador accesible, límites de pasos y acciones habilitadas. Volver al inicio, anterior, reproducir/pausar, siguiente, último/seguir en vivo; poder revisar una ejecución terminada. |
| TRA-02 | Una única secuencia gobierna contador, activo, recorrido y centrado. Inicio global es el primer paso; llamada automática y firma de Principal son pasos distintos aunque coincida la ubicación. Cada invocación entra por su firma, nunca por otro Inicio global. |
| TRA-03 | Cada evaluación de condición es un paso. En `para`, cada visita es un solo paso: iniciar o actualizar y comprobar. Sólo recorrer aristas tomadas; atravesar fusiones sin contarlas. Desde un ámbito aislado, recuperar la vista completa si el paso local pertenece a otro flujo. |
| TRA-04 | Respetar pila por contexto, llamadas repetidas, anidadas, recursivas y en expresiones. Retorno explícito sale de inmediato; cierre natural visita Fin de función; continuar en el llamador sin repetir su llamada. No completar Fin global artificialmente en error, cancelación o truncamiento. |
| TRA-05 | Eventos incrementales y capturas completas equivalentes. El prefijo hasta el paso elegido determina visitados, aristas entrantes, activo, ejecución en vivo, espera y fallo. Rebobinar o cambiar de traza elimina sólo lo que ya no corresponde. |
| TRA-06 | Cadencia 0,1× / 0,5× / 1× / 2×: 5000 / 900 / 500 / 250 ms (inicial 1×). Animación de 4200 / 800 / 480 / 240 ms, el último 40 % para la llegada; sólo avance consecutivo. Cancelar al regenerar, retroceder o cambiar de traza. Sin animación, mismo resultado. |
| TRA-07 | Mantener espera, callbacks GUI superpuestos, diálogos, reanudación, pausa y continuación DAP; sin figuras ficticias. Cerrar o regenerar la vista no detiene ni reanuda el depurador. |
| TRA-08 | La lista de pruebas sólo aparece en un `.prueba.clrs` con alguna, también antes de ejecutar. Abrir la primera que no pasa, con su motivo; respetar la elegida hasta la siguiente ejecución. Reproducir sólo sus pasos, sin Inicio ni Fin globales. Retirar los resultados al editar. Usable con teclado; con cientos de casos se desplaza por dentro. |

### Diagnósticos, pruebas e inclusiones

| ID | Criterio |
|---|---|
| INT-01 | Asociar diagnóstico localizable al nodo más específico, con cantidad, indicación de error y `aria-invalid`. No ocultarlo al buscar o reproducir. Limpiar al resolverlo; actualizar si cambia una dependencia sin cambiar la revisión local. Con AST y error semántico conservar edición válida. |
| INT-02 | Mantener leyenda y proyección de cobertura del archivo probado: completa, parcial, ausente y desconocida; respetar origen de fragmento, ramas y revisión. No transferir datos de otro archivo. |
| INT-03 | Panel o pastilla Inclusiones, sólo documento completo. Bibliotecas y archivos directos: correcta, No existe, Con errores y Sin revisar; cabecera disponible aun con sintaxis rota. Verificar apertura inicial con archivos/problemas y pastilla con sólo bibliotecas. |
| INT-04 | Agregar biblioteca o archivo por ruta relativa, quitar de la cabecera y deshacer. Conservar comprobaciones de permisos, duplicados, otra unidad, rutas y archivos sin guardar. Abrir sólo archivos; navegar en el mismo panel y volver por la ruta, invalidar tramos si cambia una inclusión. |
| INT-05 | Sugerencias de llamadas: locales, incluidas y bibliotecas visibles, con precedencia de funciones del programa. Avisar de biblioteca faltante sin bloquear por ese solo motivo. No incorporar nodos del archivo incluido al documento actual. |
| INT-06 | `INCLUDED_FILE_STEP` cuenta, indica archivo y conserva resaltada la llamada local cuando existe; código global incluido no inventa un nodo local. No interpretar sus líneas como propias. |

### Exportación, límites y seguridad

| ID | Criterio |
|---|---|
| EXP-01 | Conservar Guardar y Exportar como acciones distintas en la barra del diagrama. Exportar el alcance representado completo, no el recorte de pantalla ni el documento oculto. Repetir con paneo, zoom, tema, orientación y función aislada. |
| EXP-02 | SVG autónomo con `viewBox`, formas, texto, caracteres especiales, títulos, flechas y saltos legibles. Sin paneles, minimapa, selección, pulsos, objetivos invisibles, transformación de zoom ni `foreignObject`. Abrir sin VS Code y sin recursos externos. |
| EXP-03 | Solicitud asociada a revisión y ticket, éxito, error, cancelación del usuario y caducidad (30 s). Rechazar respuesta duplicada, vieja, de otro panel o excesiva (`MAX_DIAGRAM_SVG_UNITS = 8 × 1024 × 1024` unidades de cadena, no bytes). Sin escritura al fallar. |
| SEG-01 | Tratar todo texto del programa como datos; no interpretar HTML, scripts, manejadores, directivas, recursos remotos ni URLs activas. El Host valida el archivo. Vale para caracteres especiales y contenido no confiable. |
| SEG-02 | Mantener las comprobaciones de confianza y capacidades, incluida `WRITE_FILES` cuando corresponda. Sin permisos implícitos por abrir un diagrama, ejecutar una animación o distribuir. Probar sesión restringida y autorizada. |
| SEG-03 | Vistas grandes, cancelación y reapertura: no truncar silenciosamente, presentar fallo controlado sin afectar el editor, liberar recursos. Si se omite DOM fuera de pantalla, conservar búsqueda, navegación, paso activo y exportación del alcance entero. |

## Cómo comprobarlo

`node --test "test/diagram.*.test.js"` cubre las reglas sin navegador. Las suites optativas usan el panel compilado, el controlador
real y eventos del navegador; reciben la ruta de Edge o Chromium:

```powershell
npm run test:webview:navigation -- "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
```

| Suite | Qué comprueba |
|---|---|
| `test:webview:chromium` | Medidas, contornos y anclajes con la geometría del navegador; zonas de clic; exportación |
| `test:webview:editing` | Cada figura y flecha se selecciona, edita, inserta y elimina; el código es idéntico al del servicio |
| `test:webview:navigation` | Encuadre, búsqueda, zoom y minimapa, sin redibujar |
| `test:webview:playback` | Cada paso de trazas reales, cadencia, animación del flujo y ejecución en vivo |
| `test:webview:tests` | La lista de pruebas con resultados reales: elegir, reproducir, repetir, editar y paneles estrechos |
| `test:webview:integration` | Diagnósticos, cobertura, cursor, fragmentos y archivos incluidos |
| `test:webview:export` | El archivo, pieza por pieza e imagen contra imagen, en seis temas |
| `test:webview:incremental` | Cuántos elementos crea, retira o mueve cada operación, y que no se acumule memoria |
| `test:webview:large` | Programas de hasta 10 304 figuras: contenido completo, escritura rápida, aperturas repetidas y fallos |

Todas aceptan `--only <texto>` y `--verbose`. Para que las pruebas de distribución no dependan de los ejemplos, usan además
[programas al azar](../../test/fixtures/diagram-random-programs.js).
