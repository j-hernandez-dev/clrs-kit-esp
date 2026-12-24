# Diagramador · auditoría y contrato de equivalencia funcional

**Bloque 1 · contrato v1 · Mermaid → ELK.js + SVG nativo.** Referencia: árbol de trabajo de CLRS Kit
sobre `d1f4f03`, incluidas las modificaciones locales de GUI. Alcance: el diagramador de la extensión
y su archivo SVG, no los diagramas Markdown de la documentación. Este documento complementa el
[comportamiento actual](flow-diagrams.md) y los [contratos de Webviews](../webviews/frontend.md).
No introduce un segundo motor, cambia el protocolo ni certifica aún la equivalencia.

## 1. Decisión y límites de la sustitución

**CLRS decide qué existe, qué significa y qué se puede editar.** El motor de disposición sólo decide
dónde situarlo. El SVG lo dibuja y devuelve la identidad del objeto sobre el que actúa el usuario.
Una diferencia de coordenadas puede ser correcta; perder el destino de una flecha, aunque se vea igual, no.

| Tramo actual | Responsabilidad que se conserva | Límite de la migración |
|---|---|---|
| [Controlador](../../extension/controllers/DiagramCommandController.js) y [adaptador VS Code](../../extension/adapters/VSCodeDiagramHost.js) | Panel, documento o selección vinculados, vigencia, ciclo de vida, navegación, permisos, guardado, ejecución y exportación. | No elegir el archivo según el foco ni otorgar autoridad sobre el documento al renderizador. |
| [Proyección documental](../../src/diagram/document/DiagramDocumentProjection.js) → [modelo](../../src/diagram/model/DiagramModelProjector.js) → [paquete](../../src/diagram/model/DiagramModelPacket.js) | Captura de revisión, visitantes, bloques, nodos, conexiones, destinos de inserción, identidad y ubicación. | Conservar el grafo previo al texto Mermaid. No inferir ramas por posición ni recompilar código en la vista. |
| [Protocolo](../../src/webview/VisualizationProtocol.js) → [Bridge](../../frontend/src/extension/Bridge.js) → [estado](../../frontend/src/state/DiagramModelStore.js) | Validación, transporte y reconstrucción del modelo; `identity`, `location` y `synthetic` no se conservan mediante una copia enumerable ingenua. | Mantener los mensajes de aplicación independientes de ELK y del DOM. |
| [Vista](../../frontend/src/preview/DiagramPreview.jsx) → [trabajo de render](../../frontend/src/renderer/DiagramRenderJob.js) → [constructores](../../frontend/src/builders/) | Alcance visible, dirección, etiquetas, formas, estilo y control de resultados asíncronos. | Separar proyección visible, medidas, disposición y escena. Mantener inicialmente la ruta de referencia. |
| [Renderizador](../../frontend/src/renderer/MermaidRenderer.js) → [estilo](../../frontend/src/renderer/DiagramSvgStyler.js) → [interacción](../../frontend/src/interaction/DiagramDomInteraction.js) | Pintura, referencias a figuras y flechas, acciones y capas transitorias. | Sustituir el acoplamiento al marcado de Mermaid por consultas de identidad y geometría. |
| [Edición](../../src/diagram/editing/DiagramSourceEditService.js) y [recorrido](../../src/diagram/execution/DiagramExecutionProjection.js) | AST y secuencia de ejecución son autoridades independientes del dibujo. | No cambiar la validez de una operación ni inventar pasos a partir de segmentos SVG. |
| [Exportación](../../frontend/src/renderer/SvgExporter.js) → [validación en el Host](../../extension/security/StandaloneDiagramSvg.js) | Imagen autónoma del flujo visible vigente y escritura autorizada. | Compartir geometría con la vista, no depender de su zoom ni de un segundo layout. |

## 2. Inventario de dependencias y riesgos

| Punto auditado | Acoplamiento actual | Condición para retirarlo |
|---|---|---|
| [Manifest del frontend](../../frontend/package.json) y [lock](../../frontend/package-lock.json) | Mermaid 11.16.0 resuelto; arrastra, entre otros, `@mermaid-js/parser`, `dagre-d3-es`, D3, Cytoscape, DOMPurify, KaTeX y Rough.js. `svg-pan-zoom` 3.6.2 es una dependencia separada. | Comparar árbol y artefactos empaquetados; una dependencia transitiva no equivale a bytes cargados. No retirar librerías compartidas con otros visores por coincidencia de nombre. |
| Tres consumidores directos | [MermaidInitializer](../../frontend/src/renderer/MermaidInitializer.js) configura el singleton; `MermaidRenderer` renderiza; `SvgExporter` también puede renderizar cuando falta la captura. | Encapsular los tres, no sólo la llamada de la vista. El camino nuevo no debe cargar Mermaid para exportar. |
| Lenguaje intermedio | `DiagramBuilder`, nodos, aristas, subgrafos, `MermaidLabel`, clases y `MermaidThemeVariables` producen gramática, escapes, estilos y orden propios de Mermaid. | La nueva escena parte del modelo, no del DSL, su texto escapado o la numeración del DOM. |
| Marcado y geometría | `.node`, `.nodeLabel`, `.flowchart-link`, `.edgePath`, IDs, marcadores, `foreignObject`, CSS y estilos en línea afectan interacción, animación, minimapa y exportación. | Mapear cada objeto por identidad, conservar puntos y límites utilizables. Revisar también CSS, selectores de pruebas y la sonda de navegador. |
| Vista y archivo | Se captura después de aplicar estilos, antes del visor. Se marcan saltos de texto y se convierten las etiquetas HTML en texto SVG; la ruta alternativa cambia y restaura la configuración global. | Conservar los saltos y el contenido, no la conversión HTML ni el estado global. Probar dos renderizados sucesivos con temas distintos. |
| Webview | La [CSP](../../extension/commands/webview/WebViewContent.js) de referencia declaraba `worker-src 'none'`. El [bloque 9](#13-bloque-9--distribución-en-web-worker) habilita `blob:` sólo para el diagrama. | Antes de introducir un worker, acreditar carga local empaquetada, política mínima, cancelación y descarte al cerrar. No abrir red ni relajar otros visores. |

**Hipótesis, no resultados de rendimiento.** La configuración base consultada de Mermaid usa Dagre,
`maxEdges = 500` y `maxTextSize = 50000` (texto de la definición generada, no del archivo CLRS).
Son límites de referencia que se deben ensayar, no topes nuevos del lenguaje. El render espera las fuentes
y añade una espera de 300 ms. Las búsquedas repetidas en el DOM al proyectar recorridos, las copias
para minimapa/exportación y el redibujado completo son candidatos a medición en el bloque 2.
No se presupone que ELK sea más rápido, más pequeño o que deba sustituirse el visor de zoom.

## 3. Regla de equivalencia

Para una misma **entrada** (vínculo y revisión, origen/selección, modelo, alcance, ajustes, dimensiones
del panel, fuentes y secuencia de eventos), comparar la referencia con el candidato en cada acción
y al finalizar las tareas asíncronas. No comparar SVG como cadenas ni imágenes píxel a píxel.

1. **Grafo:** correspondencia uno a uno por identidad CLRS en el mismo modelo, incluyendo ámbito,
   función, clase de figura, texto lógico, procedencia, marca sintética, descriptor de edición y
   extremos, dirección, relación, rama y punto de inserción de cada conexión. Comparar multiconjuntos:
   dos aristas con los mismos extremos no son necesariamente la misma. Conservar orden estructural.
   Los puertos, codos, tramos y nodos auxiliares de layout no son entidades CLRS.
2. **Comportamiento:** para cada acción comparar entidad elegida, disponibilidad, intención o mensaje,
   resultado observable, edición exacta (o ausencia de cambio), navegación y estado por paso.
   Repetir al redibujar y al cambiar de documento. Una identidad local no es una clave permanente
   entre archivos ni una garantía de estabilidad tras editar el AST.
3. **Presentación:** pueden cambiar coordenadas, separaciones, trayectorias, cortes de línea seguros,
   identificadores internos SVG, clases y estructura DOM. Son obligatorios la forma reconocible, texto
   íntegro y legible, ámbito, dirección, etiquetas inequívocas, contraste, accesibilidad y objetivos
   interactivos. No aceptar figuras superpuestas, recortes, flechas sin destino, rótulos sobre texto
   ajeno o cruces que parezcan uniones. Un cruce geométrico no crea conectividad.
4. **Aislamiento:** el último trabajo válido del vínculo y revisión vigentes prevalece. Descartar resultados
   antiguos incluso con el mismo número de versión en archivos distintos. Respecto de la misma entrada,
   cambiar zoom, foco o paso no debe cambiar el grafo, el código ni el contenido exportable.
5. **Discrepancias:** si la implementación heredada contradice el contrato del lenguaje, registrar un
   caso mínimo y resolverlo con evidencia del modelo o del Host. No perpetuar un defecto por igualdad
   visual ni actualizar el resultado esperado sólo para que pase el candidato.

### Frontera del Webview

Inventario del protocolo de diagrama por dirección. Preservar esquemas, modo, versión, correlación y
rechazos; no agregar mensajes de layout al canal de aplicación.

| Vista → Host | Host → vista |
|---|---|
| `webview-ready`, `document-ready`, `trail-open` | `diagram-document`, `diagram-model`, `source-unavailable` |
| `include-add`, `include-remove`, `include-open` | `diagram-includes` |
| `navigate`, `diagram-edit`, `save-document` | `selection`, `diagram-edit-result` |
| `execute-document`, `stop-document` | `execution-trace`, `execution-event`, `test-coverage` |
| `request-export-svg`, `svg`, `svg-error` | `export-svg` |

## 4. Matriz de aceptación

Cada fila es obligatoria. **Base** remite a familias de pruebas de la sección 5: son puntos de
partida, no una afirmación de cobertura total. **V** requiere además comparación en navegador;
**H** requiere integración con VS Code. La última columna asigna la comprobación a los bloques
posteriores; el cierre del bloque 24 vuelve a evaluar **todas** las filas.

### Sesión, modelo y entrega

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| SES-01 | `CLRS.toggleDiagram` abre el diagrama desde editor, paleta e inicio contextual. Conservar apertura, revelado, ocultación, movimiento y cierre; una vista oculta no pierde su vínculo. `CLRS.generateCodeDiagram` es un registro vacío de compatibilidad, no otra vía de exportación. | SY, H | 3, 18 |
| SES-02 | Documento completo o fragmento: respetar URI, versión, rango, primera columna y origen de línea; otro editor activo no redirige Ir, Guardar, ejecutar ni editar. Verificar Guardar como y fuente no disponible. | PR, SY, H | 3, 17 |
| SES-03 | `idle` vacío permite primera inserción; `ready` muestra el modelo; carga, error y recuperación no confunden revisiones. Una fuente inválida puede conservar el último dibujo válido del mismo vínculo, nunca autorizar una edición obsoleta ni mostrarlo como resultado de otro archivo. | MO, PR, SY, V | 3, 4, 20 |
| SES-04 | Respetar `webview-ready` → `diagram-document` → `document-ready` con `bindingId`. Ignorar respuestas desfasadas, eventos de otro modo y resultados tras desmontaje. Al sustituir la vista liberar listeners, temporizadores, animaciones y visor. | LI, SY, WE, H | 3, 9, 22 |
| SES-05 | Entrada rápida, cambio de tema/alcance u ocultar y volver durante un render: sólo queda una escena vigente; sin superposición de resultados, doble acción ni captura vieja exportable. Error de render recuperable al siguiente modelo válido. | SY, V, H | 3, 9, 22 |

### Grafo, etiquetas y conexiones

El [catálogo de formas actual](../../frontend/src/scene/DiagramScene.js) tiene nueve tipos de nodo.
No confundirlos con los nueve tipos de sentencia editables: varios usan la misma forma y no toda
figura es una sentencia.

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| GRA-01 | `start`: terminal de Inicio, firma de función y Fin según el modelo; `return`: terminal de retorno. Distinguir origen, cierre natural y salida explícita. Una firma muestra el nombre y sus parámetros. | MO, TR, V | 4–6, 12 |
| GRA-02 | `process` rectángulo de asignación, `call` subproceso con doble lateral, `read` y `write` paralelogramos diferenciados por Entrada y Salida. Conservar símbolos y textos del modelo. | MO, ED, V | 5, 6 |
| GRA-03 | `decision` rombo de condición, `preparation` hexágono de preparación de `para`, `merge` unión circular auxiliar. Contornos y puntas se tocan en el borde real, sin penetrar texto ni quedar separados. | MO, TR, V | 6, 7, 11 |
| GRA-04 | Secuencia y ramas Sí/No de `si`, `sino si` y `sino`: distinguir rama ausente de retorno. Continuar por el sucesor correcto aunque esté en un bloque exterior. No crear fusiones huérfanas cuando todas las ramas retornan. | MO, TR, ED, V | 7, 10 |
| GRA-05 | `mientras` y `para`: distinguir entrada, cuerpo, retroceso y salida; respetar ciclos anidados, cero iteraciones, `hasta`, `bajahasta` y `paso`. Una salida falsa lleva a la continuación o al cierre del ámbito; un retorno no vuelve al ciclo. | MO, TR, V | 7, 11 |
| GRA-06 | Mantener flujo principal, global y funciones según existan. Títulos, límites y contenidos no se solapan ni mezclan. No dibujar enlaces físicos entre llamador y función que no estén en el modelo. | MO, NA, TR, V | 8, 12 |
| GRA-07 | Conservar etiquetas largas, índices, operadores, cadenas, espacios significativos, tildes, `VERDAD`, `FALSO`, `NULO` y `Retornar expresión` sin salto impuesto. Probar caracteres HTML y directivas como texto literal, sin doble escape. El editor obtiene la expresión original, no el texto decorado. | MO, ED, SV, V | 5, 6, 13 |
| GRA-08 | Cada flecha conserva ID, extremos, sentido, rótulo y destino editable aunque se redirija o comparta recorrido parcial. La punta no cambia en otra flecha al resaltar ésta. No confundir puntos de enrutamiento con fusiones semánticas. | MO, SY, TR, V | 7, 8, 14 |

### Presentación y navegación

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| VIS-01 | Al montar: tema `vscode`, vertical `TB`, curvo, diagrama completo, minimapa visible. Preservar opciones durante redibujos del panel; no exigir persistencia nueva entre sesiones. | NA, TH, V | 3, 15, 18 |
| VIS-02 | Temas `vscode`, `classic`, `modern`, `pastel`, `sober` y `dark`. Revisar VS Code claro, oscuro y alto contraste, cambios en vivo y familia, tamaño y peso de la fuente. Los controles siguen el editor independientemente del lienzo. | TH, V, H | 5, 15 |
| VIS-03 | Vertical `TB` y horizontal `LR` × curvo, lineal y ortogonal. Respetar sentido de llegada y etiquetas Sí/No al alternar; el esquema temático no cambia las conexiones. | MO, TH, V | 8, 14, 15 |
| VIS-04 | Aislar principal, global o función sólo cuando existan, sin mutar el original. Si el ámbito desaparece, volver al completo. Buscar en el flujo visible sin distinguir mayúsculas ni tildes, indicar coincidencias y activa, recorrer circularmente con botones, Enter y Mayús+Enter. | NA, V | 12, 18 |
| VIS-05 | Encuadre inicial legible, arrastre, zoom con rueda, límites del visor (referencia 0,05–24), Ajustar el flujo visible y Centrar y ajustar el nodo activo. Tras cambiar el ancho, centrar en una sola acción; prioridad coincidencia activa → foco de ejecución → nodo del editor. Deshabilitar sin destino. | NA, SY, V, H | 18, 19 |
| VIS-06 | Alternar minimapa, actualizar el rectángulo visible con zoom, desplazamiento y tamaño; clic para navegar. Conservar geometrías y colores sin exigir etiquetas del lienzo ni capturar el pulso. | NA, V | 18, 22 |
| VIS-07 | Distinguir reposo, puntero, foco, selección editable, ubicación en código, coincidencias, ejecución, diagnóstico y cobertura. Al retirar una capa reaparecen las restantes y su tema, sin estilos acumulados. Con movimiento reducido conservar indicación sin animación. | TH, SY, GU, V | 15, 16 |
| VIS-08 | Activar nodos y conexiones operables por puntero, Enter y espacio; conservar orden de tabulación, rol, nombre, foco visible y `aria-pressed`. Zona de flecha 18 px (24 con puntero grueso), sin iniciar paneo accidental. Escape y fondo limpian según el contexto del formulario. | SY, TH, V | 16–18 |

### Edición estructural

La fuente de los campos es [DiagramEditSchema](../../src/diagram/editing/DiagramEditSchema.js):
`return` (expresión), `assignment` (destino y expresión), `read` (variables), `write` (expresiones),
`if` y `while` (condición), `for-to` y `for-downto` (variable, inicialización, límite, paso opcional),
`function-call` (identificador, argumentos opcionales). `function-declaration` es estructural
(identificador, parámetros opcionales), no una décima sentencia insertable.

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| EDI-01 | Seleccionar abre el formulario correcto sin saltar al editor. Ir navega al rango; Cancelar/Escape no mutan. Cursor del editor señala la figura más específica. Tras redibujar, mantener selección por identidad válida, no por referencia DOM. | SY, ED, H | 16, 17 |
| EDI-02 | `update-node` respeta borrador, validación y campos, indentación, cuerpo, saltos y hermanos. Paso vacío implica 1 sin cláusula, paso explícito reaparece. Las etiquetas no alteran cadenas, arreglos ni literales al aceptar. | ED, PR, MO | 17 |
| EDI-03 | `insert-node` al inicio, entre sentencias o al final, dentro de secuencia o ramas; insertar en No ausente materializa `sino`. En vacío usar `Inicio → Fin`. No ofrecer `retornar` fuera de funciones ni inserción sin punto estructural. | ED, PR, V | 10, 11, 17 |
| EDI-04 | `create-function` sólo en documento completo: validar nombre, evitar duplicados e insertar antes de Principal con cuerpo válido. La firma admite edición y eliminación; la llamada automática global es consultable, pero ni editable ni eliminable, incluso con mensaje manipulado. | ED, WE, V | 12, 17 |
| EDI-05 | `delete-node` exige confirmar en dos etapas el impacto real: instrucción, rama, bloque o función. Escape desde el aviso vuelve al editor de figura. Proteger cuerpos obligatorios y cierre final; retirar sólo el `sino si` elegido o el `sino` que queda vacío. | ED, V | 17 |
| EDI-06 | Retornos tempranos eliminables según estructura. Vaciar el retorno final produce Fin sintético editable no eliminable; aceptar vacío allí no escribe, dar expresión restaura retorno. Distinguirlo del Fin global. | ED, TR, V | 17, 19 |
| EDI-07 | El Host revalida `requestId`, revisión, identidad, ámbito, origen, texto y operación. Mientras espera, no sustituir el destino. Rechazar fragmento inseguro, mensaje inválido o revisión vieja sin escritura; éxito: una sola edición reversible con Deshacer. | ED, PR, SY, WE, H | 3, 17 |

### Ejecución, depuración y reproducción

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| TRA-01 | Distinguir ejecutar/detener el documento enlazado de reproducir/pausar su historial. Preservar estado, contador accesible, límites de pasos y acciones habilitadas. Volver al inicio, anterior, reproducir/pausar, siguiente, último/seguir en vivo; poder revisar una ejecución terminada. | SY, TR, GU, H | 19 |
| TRA-02 | Una única secuencia gobierna contador, activo, recorrido y centrado. Inicio global es el primer paso; llamada automática y firma de Principal son pasos distintos aunque coincida la ubicación. Cada invocación entra por su firma, nunca por otro Inicio global. | TR, GU, V | 19 |
| TRA-03 | Cada evaluación de condición es un paso. En `para` separar preparación inicial o actualización y decisión. Sólo recorrer aristas tomadas; atravesar fusiones sin contarlas. Desde un ámbito aislado, recuperar la vista completa si el paso local pertenece a otro flujo. | TR, GU, NA, V | 10–12, 19 |
| TRA-04 | Respetar pila por contexto, llamadas repetidas, anidadas, recursivas y en expresiones. Retorno explícito sale de inmediato; cierre natural visita Fin de función; continuar en el llamador sin repetir su llamada. No completar Fin global artificialmente en error, cancelación o truncamiento. | TR, GU | 19 |
| TRA-05 | Eventos incrementales y capturas completas equivalentes. El prefijo hasta el paso elegido determina visitados, aristas entrantes, activo, ejecución en vivo, espera y fallo. Rebobinar o cambiar de traza elimina sólo lo que ya no corresponde. | TR, SY, GU, V | 16, 19 |
| TRA-06 | Cadencia 0,5× / 1× / 2×: 900 / 500 / 250 ms (inicial 1×). Pulso separado de 650 / 450 / 250 ms, últimos 100 ms para llegada; sólo avance consecutivo. Cancelar al regenerar, retroceder o cambiar de traza. Sin animación, mismo resultado. | SY, V | 16, 19 |
| TRA-07 | Mantener espera, callbacks GUI superpuestos, diálogos, reanudación, pausa y continuación DAP; sin figuras ficticias. Cerrar o regenerar la vista no detiene ni reanuda el depurador. | GU, TR, H | 19, 20 |

### Diagnósticos, pruebas e inclusiones

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| INT-01 | Asociar diagnóstico localizable al nodo más específico, con cantidad, indicación de error y `aria-invalid`. No ocultarlo al buscar o reproducir. Limpiar al resolverlo; actualizar si cambia una dependencia sin cambiar la revisión local. Con AST y error semántico conservar edición válida. | PR, SY, LI, V | 16, 20 |
| INT-02 | Mantener leyenda y proyección de cobertura del archivo probado: completa, parcial, ausente y desconocida; respetar origen de fragmento, ramas y revisión. No transferir datos de otro archivo. | SY, LI, V, H | 16, 20 |
| INT-03 | Panel o pastilla Inclusiones, sólo documento completo. Bibliotecas y archivos directos: correcta, No existe, Con errores y Sin revisar; cabecera disponible aun con sintaxis rota. Verificar apertura inicial con archivos/problemas y pastilla con sólo bibliotecas. | LI, V | 20 |
| INT-04 | Agregar biblioteca o archivo por ruta relativa, quitar de la cabecera y deshacer. Conservar comprobaciones de permisos, duplicados, otra unidad, rutas y archivos sin guardar. Abrir sólo archivos; navegar en el mismo panel y volver por la ruta, invalidar tramos si cambia una inclusión. | LI, H | 20 |
| INT-05 | Sugerencias de llamadas: locales, incluidas y bibliotecas visibles, con precedencia de funciones del programa. Avisar de biblioteca faltante sin bloquear por ese solo motivo. No incorporar nodos del archivo incluido al documento actual. | LI, V | 17, 20 |
| INT-06 | `INCLUDED_FILE_STEP` cuenta, indica archivo y conserva resaltada la llamada local cuando existe; código global incluido no inventa un nodo local. No interpretar sus líneas como propias. | LI, TR, V | 19, 20 |

### Exportación, límites y seguridad

| ID | Verificación observable | Base | Bloques |
|---|---|---|---|
| EXP-01 | Conservar Guardar y Exportar como acciones distintas en la barra del diagrama. Exportar el alcance representado completo, no el recorte de pantalla ni el documento oculto. Repetir con paneo, zoom, tema, orientación y función aislada. | SV, H, V | 21 |
| EXP-02 | SVG autónomo con `viewBox`, formas, texto SVG, caracteres especiales, estilos, títulos, flechas, marcadores y saltos legibles. Sin paneles, minimapa, selección, pulsos, objetivos invisibles, transformación de zoom ni `foreignObject`. Abrir sin VS Code y sin recursos externos. | SV, BR, V | 13, 21 |
| EXP-03 | Solicitud asociada a revisión y ticket, éxito, error, cancelación del usuario y caducidad (30 s). Rechazar respuesta duplicada, vieja, de otro panel o excesiva (`MAX_DIAGRAM_SVG_UNITS = 8 × 1024 × 1024` unidades de cadena, no bytes). Sin escritura al fallar. | WE, SV, H | 3, 21 |
| SEG-01 | Tratar todo texto del programa como datos; no interpretar HTML, scripts, manejadores, directivas, recursos remotos ni URLs activas. Mantener validación de vista previa y del archivo en el Host. Repetir con caracteres especiales y contenido no confiable. | WE, SV, BR | 5, 9, 13, 21 |
| SEG-02 | Mantener las comprobaciones de confianza y capacidades, incluida `WRITE_FILES` cuando corresponda. Sin permisos implícitos por abrir un diagrama, ejecutar una animación o cargar el worker. Probar sesión restringida y autorizada. | WE, H | 3, 9, 21 |
| SEG-03 | Vistas grandes, cancelación y reapertura: no truncar silenciosamente, presentar fallo controlado sin afectar el editor, liberar recursos. Si se omite DOM fuera de pantalla, conservar búsqueda, navegación, paso activo y exportación del alcance entero. | V, H | 9, 22, 23 |

## 5. Evidencia de referencia y brechas

| Base | Pruebas relacionadas |
|---|---|
| MO | [diagram.application](../../test/diagram.application.test.js) · [diagram.characterization](../../test/diagram.characterization.test.js) · [diagram.visitors](../../test/diagram.visitors.test.js) |
| PR | [diagram.projection.contract](../../test/diagram.projection.contract.test.js) |
| ED | [diagram.editing.corpus](../../test/diagram.editing.corpus.test.js) |
| TR | [diagram.execution.corpus](../../test/diagram.execution.corpus.test.js) |
| SY | [diagram.synchronization](../../test/diagram.synchronization.test.js) |
| NA | [diagram.navigation](../../test/diagram.navigation.test.js) |
| TH | [diagram.themes](../../test/diagram.themes.test.js) |
| LI | [diagram.linked.host](../../test/diagram.linked.host.test.js) · [diagram.linked.panel](../../test/diagram.linked.panel.test.js) · [diagram.linked.playback](../../test/diagram.linked.playback.test.js) · [library.diagram](../../test/library.diagram.test.js) |
| GU | [gui.diagram.trace](../../test/gui.diagram.trace.test.js) |
| SV | [svg.export](../../test/svg.export.test.js) |
| WE | [webview.contracts](../../test/webview.contracts.test.js) · [webview.security](../../test/webview.security.test.js) |
| BR | [Sonda Chromium](../../scripts/architecture/verify-webview-render.mjs) y [escena de prueba](../../test/fixtures/webview/render-probe.js) |

**Línea funcional ejecutada en el bloque 1** (Windows, Node.js 24.16.0):

- Las 16 suites de la tabla salvo GU y BR: **233/233** pruebas aprobadas, sin omisiones.
- GU sobre el árbol de trabajo actual: **40/40** aprobadas, sin omisiones.
- BR con Edge sin interfaz: **aprobada**. Comprueba etiquetas especiales, marcadores, flechas,
  sanitización de la vista y archivo SVG válido. No prueba la interfaz completa en VS Code.
- El [corpus de edición](../../test/fixtures/diagram-editing-corpus.v1.json) declara 31 casos y el
  [corpus de ejecución](../../test/fixtures/diagram-execution-corpus.v1.json), 17 casos A–Q.
  Son insumos de las suites, no 48 pruebas adicionales que sumar al total.

Para repetir desde la raíz con dependencias instaladas (PowerShell):

```powershell
$diagramTests = (Get-ChildItem test/diagram.*.test.js).FullName
node --test --test-concurrency=3 $diagramTests test/library.diagram.test.js test/svg.export.test.js test/webview.contracts.test.js test/webview.security.test.js
node --test --test-concurrency=1 test/gui.diagram.trace.test.js
node scripts/architecture/verify-webview-render.mjs "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
```

La última línea acepta la ruta absoluta de Chromium o Edge en el equipo de prueba.
`npm run test:diagram:corpus` reúne ED, TR y PR con los contratos de rendimiento, escena y
renderizado. No sustituye la comprobación completa ni ejecuta el navegador.

### Qué sigue sin demostrar la línea base

Varias pruebas inspeccionan cadenas Mermaid, selectores, estilos o simulaciones de DOM. BR usa
`DiagramService.buildFromSource` con una escena de prueba y no reproduce el vínculo real del Host.
Mantener esas pruebas como referencia durante la transición; añadir verificaciones de resultados
independientes del motor antes de retirar las que dependan del marcado. No homologar ambos motores
porque compartan un adaptador o porque ambos produzcan un SVG no vacío.

**Recorridos pendientes V/H.** Comparar las dos rutas con la misma entrada y registrar evidencia:

| Caso | Procedimiento mínimo | Resultado decisivo |
|---|---|---|
| Calculadora | En una función anidar alternativas con retorno en todas las hojas. En Principal ejecutar un `mientras`, continuar una vez y salir. Rebobinar y avanzar. | Cero uniones huérfanas. Inicio y firma cuentan por separado. Última evaluación → No → Fin de función → Fin global al concluir correctamente. |
| Fuente y panel | Dos documentos de igual versión, selección que empieza a media línea, Guardar como, cambio de foco y de tamaño durante el dibujo. Buscar, centrar y probar una edición desfasada. | Sin edición fuera de selección, sin escritura cruzada y centrado correcto sin ajuste previo. |
| Ida y vuelta | Desde vacío insertar una decisión, crear `sino` en No, asignar `VERDAD` y `FALSO`, editar su función y transformar Fin en retorno y viceversa. Cancelar, confirmar y deshacer. | Coinciden destinos, rangos, texto, errores, número de operaciones y estado del formulario. |
| Capas simultáneas | Combinar búsqueda, selección por teclado, diagnóstico y cobertura. Ejecutar, pausar, cambiar tema, volver al inicio y resolver el error. | Sólo se retiran las indicaciones que ya no aplican. Contador, foco y recorrido coinciden en cada paso. |
| Múltiples archivos y GUI | Abrir una inclusión, volver, cambiar la cabecera y reproducir pasos externos. Probar espera GUI, callbacks y pausa DAP. | Sin salto a líneas ajenas, fuga de cobertura o cambios en la sesión del depurador. |
| Geometría y salida | En una escena con todos los tipos, comparar 6 temas × 2 direcciones × 3 conexiones. Probar panel estrecho, rótulos largos, función aislada y SVG abierto por separado. | Mismas entidades y rutas semánticas, lectura sin recorte, navegación operable y archivo autónomo. |
| Concurrencia y límites | Generar revisiones rápidas, cambiar de panel, cancelar exportación y cerrar con trabajo pendiente. Repetir con grafo grande y documento inválido. | Sin resultado antiguo, escritura tardía, bloqueo persistente ni pérdida silenciosa de contenido. |

## 6. Criterio de cierre

Para cada fila guardar: **ID · revisión de la extensión · entrada y acciones · entorno y ajustes ·
resultado de referencia · resultado candidato · evidencia · estado** (pendiente, conforme o divergente).
Una divergencia debe incluir un reproductor mínimo. Una fila sin evidencia sigue pendiente.

- **Bloque 1:** inventario, contrato y evidencia del motor de referencia. No supone paridad con ELK.
- **[Bloque 2](diagram-performance.md):** fijar entradas reproducibles y presupuestos antes de optimizar. Separar arranque,
  disposición, pintura y actualización de estados; medir latencia, respuesta al interactuar, memoria,
  tamaño del DOM y peso empaquetado con el mismo entorno y ejecuciones repetidas.
- **Bloques 3–23:** para cada capacidad migrada ejecutar su base, contrastar grafo, interacción y
  salida visible, y añadir las pruebas que falten. Mantener disponible la referencia mientras dure la comparación.
- **Bloque 24:** retirar Mermaid del diagramador sólo con la matriz completa conforme, recorridos V/H
  acreditados, presupuestos verificados y paquete revisado. No retirar controles de seguridad ni
  actualizar oráculos para ocultar diferencias. Una pérdida funcional bloquea el cambio de motor.

## 7. Bloque 3 · frontera de renderizado implantada

El inventario de los apartados 1–2 describe la línea base previa a la extracción. El punto de
sustitución actual es [DiagramRoot](../../frontend/src/DiagramRoot.jsx): crea el único adaptador
activo y lo inyecta en la [composición del panel](../../frontend/src/composition/createWebviewApplication.js).
La compilación normal usa [MermaidRenderer](../../frontend/src/renderer/MermaidRenderer.js); la de
comparación, el [renderizador nativo del bloque 13](#17-bloque-13--renderizador-svg-nativo). El modelo
también puede componerse sin motor en pruebas sin DOM. No hay selector de motor, un segundo
render simultáneo ni cambios en los mensajes del Host.

### Contrato del adaptador

La [sesión](../../frontend/src/renderer/DiagramRenderJob.js) recibe un objeto con `render(request)`.
`session.start` acepta el modelo visible, la dirección y el estilo de conexión. Desde el bloque 4
los transforma en una escena antes de invocar al adaptador. Este puede devolver una vista o una
promesa de vista. La solicitud contiene:

- `scene`: escena del alcance visible, con `direction` y `connectionStyle`.
- `measureLabels()`: promesa de las cajas tipográficas de esa escena si las requiere el adaptador (bloque 5).
- `measureFigures()`: promesa de la geometría local por ID de nodo, derivada de las mismas medidas (bloque 6).
- `resolvePorts()`: promesa de los puertos por extremo de cada flecha visible (bloque 7).
- `resolveLayout()`: promesa de la distribución global de esa escena por el motor inyectado (bloque 8).
- `container` y `themeConfig`: destino y tema, externos a la escena.
- `bindingId` y `documentVersion`: vínculo y revisión del documento.
- `signal`: cancelación. Comprobarla después de cada espera y antes de publicar elementos.

| Resultado obligatorio | Consumidor y responsabilidad |
|---|---|
| `svgElement` | Raíz SVG de la vista. Las capas de estado y el minimapa siguen trabajando sobre SVG, no sobre el DSL del motor. |
| `findNode(id)`, `findEdge(id)` | Grupo del nodo o trayecto de la flecha, o `null` si no existe en el alcance. Reciben `node.id` y `edge.identity.modelId`. El [índice de Mermaid](../../frontend/src/renderer/MermaidElements.js) se crea una vez antes de añadir las áreas de clic. Un motor nativo puede registrar elementos al crearlos. |
| `viewport` | `fitAll`, `focusNode`, `centerNode`, `setLeftInset`, `getSnapshot`, `subscribe` y `panToPoint` para encuadre, centrado y minimapa. |
| `exportSvg()` | SVG autónomo de esa vista sin estado transitorio. El adaptador conserva su [captura privada](../../frontend/src/renderer/SvgExporter.js) previa al zoom e inyecta las operaciones de Mermaid en la ruta alternativa. No existe captura global. |
| `dispose()` | Retirar sólo el dibujo propio, cancelar ajustes pendientes y liberar el visor. No vaciar un contenedor que ya pueda pertenecer al siguiente trabajo. |

### Propiedad, cancelación y errores

- `session.start(...)` invalida el trabajo anterior aunque se repitan archivo y versión (p. ej.,
  cambio de tema o alcance). Devuelve `{ ready, dispose }`. Sólo la vista vigente llega a
  `onRendered`. La tarea obsoleta resuelve a `null` y libera cualquier vista tardía.
- Un fallo vigente rechaza `ready`, no publica captura y permite reintentar. Cancelar no implica
  interrumpir internamente una llamada de Mermaid ya iniciada: se descarta su resultado.
- `session.exportSvg(...)` exige el vínculo y la revisión correctos, una vista publicada y la misma
  tarea después de la espera. El puente también comprueba que el Host no haya cambiado de archivo.
  Los rechazos mantienen el mensaje `svg-error` y la validación final del Host permanece intacta.
- React libera las interacciones, el minimapa y la animación al cambiar o desmontar la vista.
  La aplicación libera la sesión completa al cerrarse. No conservar índices de una revisión a otra.

**Verificación.** [Pruebas del contrato](../../test/diagram.renderer.contract.test.js) incorporadas
a `npm run test:diagram:corpus` y a la suite unitaria. Incluyen un motor simulado sin Mermaid,
dos paneles independientes, sustitución asíncrona, errores y exportaciones concurrentes con cambio
de vínculo. La [sonda Chromium](../../test/fixtures/webview/render-probe.js) valida el adaptador
real y el [banco de rendimiento](diagram-performance.md) recorre la misma sesión sin modificar
la instancia global de Mermaid. Las reglas CSS y de etiquetas específicas de la implementación
actual se conservan hasta los bloques de SVG y presentación.

## 8. Bloque 4 · escena gráfica independiente del motor

[`createDiagramScene`](../../frontend/src/scene/DiagramScene.js) transforma el modelo **después**
de seleccionar el alcance. No importa React, el DOM, Mermaid ni ELK.js. La escena es un valor
inmutable, serializable como JSON y copiable con `structuredClone`. No es otro mensaje del canal
Host ↔ Webview. El modelo CLRS continúa siendo la autoridad para editar, buscar y ejecutar.

| Registro | Datos e invariantes |
|---|---|
| Escena v1 | `schemaVersion: 1`, `direction` (`TB` o `LR`), `connectionStyle` (`curved`, `straight` u `orthogonal`) y `groups` en orden de aparición. |
| Grupo | `id`, `kind`, `title`, `nodes` y `edges`. El flujo simple (`__main__`) no tiene marco ni título y se omite si está vacío. El flujo global (`top_level`) y cada función conservan el ID y el título de su subgrafo. |
| Figura | `id`, `type` semántico, `shape` gráfica, `label`, `identity`, `location`, `synthetic` y `reference`. Inicio y retorno comparten terminal; lectura y escritura, paralelogramo. El rol distingue firma, retorno explícito y cierre natural. |
| Flecha | `id` de `identity.modelId`, `source`, `target`, `label` e `identity` con la relación y el punto de inserción cuando existe. No se agrupa por extremos: dos flechas paralelas siguen siendo distintas. |
| Etiqueta | `{ id, kind, text }`. ID estable `label:<kind>:<id>` con `kind` igual a `node`, `edge` o `group`. Texto original, sin escapes, recortes ni relleno. Las uniones conservan el texto vacío; sin rótulo de flecha o título de grupo se usa `null`. |

La proyección explicita metadatos no enumerables del modelo, incluidas las ubicaciones originales
de una selección y los permisos de edición. Una llamada puede mencionar una función oculta sin
añadir su grupo ni dibujar un enlace. Cada flecha física debe tener ambos extremos y su eventual
inserción en su propio grupo. Se comprueban los identificadores y los extremos con conjuntos
temporales, sin seguir recursivamente los ciclos. El coste es lineal en el tamaño del modelo
visible. Si la escena es incoherente, `ready` rechaza antes de llamar al motor.

El [generador de Mermaid](../../frontend/src/builders/DiagramGenerator.js) traduce la escena al
formato actual. La entrada histórica `generateDiagram(model)` de los corpus usa la misma proyección.
El tema y los escapes se aplican fuera de la escena. La medición tipográfica es una etapa separada.
Las dimensiones de las figuras, posiciones, puertos y rutas no forman parte de esta proyección.

**Verificación.** Las [pruebas de escena](../../test/diagram.scene.test.js) comparan los corpus
de ejecución y de rendimiento con el modelo antes y después del transporte. También cubren el
documento vacío, aislamiento de funciones, selección parcial, serialización, conexiones paralelas
y rechazo de escenas incoherentes. Se ejecutan con `npm run test:diagram:corpus`.

## 9. Bloque 5 · medición tipográfica y dimensionamiento de etiquetas

Cada trabajo ofrece `await request.measureLabels()`. La primera llamada espera las fuentes del
documento y mide sólo el alcance visible. Las siguientes comparten la promesa. Si se cancela
durante la espera, devuelve `null` sin esperar a la descarga ni publicar datos. Como en el resto
del contrato, el consumidor comprueba `signal.aborted` después de cada espera. Mermaid ya mide
internamente: **no** se ejecutan dos mediciones en producción. El adaptador nativo podrá usar
la tabla antes de construir las figuras, sin consultar el DOM ni analizar el DSL.

El [adaptador tipográfico](../../frontend/src/renderer/DiagramTypography.js) toma la fuente
calculada del lienzo con el mismo CSS del SVG, antes del zoom. Un contexto Canvas 2D separado
del DOM proporciona avances y límites de tinta. Cada sesión conserva sólo la tipografía vigente.
Cambiar el documento del Webview, la disponibilidad de fuentes, la familia, el tamaño, el peso o
la altura de línea invalida las medidas. Los seis temas reaccionan al cambio de fuente; sólo el
adaptativo necesita regenerarse ante un cambio exclusivo de colores.

El [dimensionador](../../frontend/src/scene/DiagramLabelMetrics.js) no depende de Canvas, del
navegador ni del motor. Recibe `measureText` y produce una tabla inmutable y clonable:

- `font` contiene `fontFamily`, `fontWeight`, `fontSize` y `lineHeight`. Las medidas son píxeles CSS.
- `byId[label.id]` contiene `width`, `height` y `lines`. Se incluyen títulos, figuras y rótulos
  de flecha; una unión sin texto no reserva altura. Cada línea tiene `text`, `width` y `baseline`
  desde el borde superior de la caja. Se centra horizontalmente por su avance, reservando el
  espacio de tinta que sobresalga. No se incluyen contornos, márgenes de figura ni coordenadas.
- `maxWidth` es el umbral de ajuste (640 px). Se respetan saltos explícitos y espacios. Se prefiere
  partir por un espacio; sin separador se corta entre grafemas completos. Si uno solo no cabe, se
  amplía la caja. No se truncan cadenas ni se interpreta marcado. El texto original de la escena
  permanece intacto, incluido `Retornar expresión` sin saltos artificiales.
- Procesos, llamadas, terminales, preparaciones y E/S reservan al menos 96 px y el ancho de
  12 ceros. Este mínimo se aplica **después** de medir, sin introducir espacios en la etiqueta.
  El adaptador histórico conserva su relleno para no cambiar la definición de referencia.
- La caché por tipografía comparte textos repetidos entre revisiones y está acotada a 1024 entradas
  y 65 536 unidades UTF-16. Las etiquetas más largas se miden sin guardarlas.

**Evidencia.** [Pruebas deterministas](../../test/diagram.typography.test.js) con medidas
inyectadas, corpus de ejecución y rendimiento, Unicode, invalidación y cancelación. La
[sonda Chromium](../../test/fixtures/webview/render-probe.js) pide las medidas mediante el
contrato del motor y contrasta muestras proporcionales a 14 y 24 px con el `getBBox()` de
texto SVG nativo bajo la CSP real. La tolerancia de los límites es de un píxel CSS.
No equivale a probar manualmente todas las fuentes instaladas en VS Code.

## 10. Bloque 6 · geometría y dimensionamiento de figuras

[`createDiagramFigureGeometry(scene, measurements)`](../../frontend/src/scene/DiagramFigureGeometry.js)
produce una tabla inmutable y serializable `byId[node.id]`. Cada figura corresponde a un único
nodo visible. Los títulos y rótulos de flechas siguen en la tabla tipográfica; no son figuras.
La sesión ofrece `await request.measureFigures()` bajo demanda. Reutiliza la promesa de
`measureLabels()` y devuelve `null` si se cancela la espera. Mermaid sigue usando su geometría
interna; no se construye un segundo dibujo en el panel.

**Coordenadas locales.** El origen es la esquina superior izquierda de la caja de `width` por
`height`, en píxeles CSS sin zoom. `outline` recorre el centro del trazo: cambios de grosor por
selección, diagnóstico o ejecución no redistribuyen el grafo. Los polígonos se cierran del último
vértice al primero, en sentido horario con Y creciente hacia abajo. `labelBox` identifica la
etiqueta y su rectángulo centrado. Cada línea se centra en `width / 2` y su línea base queda en
`labelBox.y + line.baseline`. Las barras interiores no forman parte del contorno de conexión.

| Forma | Regla de dimensionamiento |
|---|---|
| Proceso | Rectángulo con 8 px de margen por lado y altura de texto de al menos una línea. |
| Llamada | Reserva dos franjas adicionales de 8 px. `bars` contiene las dos coordenadas X de los separadores verticales de altura completa. |
| Terminal | Dos extremos semicirculares de radio `height / 2`, fuera de la anchura de la etiqueta. Incluye inicio, firma, retorno y fin. |
| Decisión | Si `w` y `h` son las dimensiones del texto con margen, las diagonales son `w + √(wh)` y `h + √(wh)`. Las cuatro esquinas del rectángulo con margen tocan los lados sin imponer una altura igual al ancho. |
| Preparación | Hexágono con dos puntas externas, cada una de un cuarto de la menor dimensión del rectángulo con margen. |
| Entrada y salida | Paralelogramo inclinado a la derecha. La intersección horizontal entre base y lado superior contiene todo el texto con margen. |
| Unión | Círculo de radio 4 px, sin texto ni altura de línea. |

El cálculo es lineal en el número de figuras, sin recorrer de nuevo el texto. No incluye
coordenadas globales, puertos, intersecciones de conectores, disposición ni rutas.

**Verificación.** El [corpus geométrico](../../test/diagram.geometry.test.js) comprueba las
distancias a los lados y arcos, los separadores, la correspondencia por ID, el aislamiento de
funciones y la transferencia sin DOM. La [sonda Chromium](../../test/fixtures/webview/render-probe.js)
contrasta las siete formas a 14 y 24 px mediante `getBBox()` e `isPointInFill()` sobre SVG de prueba.

## 11. Bloque 7 · puertos y puntos de conexión

[`createDiagramPorts(scene, figures)`](../../frontend/src/scene/DiagramPorts.js) asigna un puerto
de origen y uno de destino a cada conexión física del alcance visible. No crea flechas por llamadas
a funciones ni agrega entidades al modelo CLRS. La sesión expone `await request.resolvePorts()`:
reutiliza `measureFigures()`, comparte la promesa dentro del trabajo y devuelve `null` si se cancela
durante la espera. El adaptador sigue comprobando `signal` antes de publicar la vista.

La tabla es inmutable y serializable. `byEdgeId[edge.id]` contiene los ID `source` y `target`;
`byNodeId[node.id]` enumera los ID incidentes. `byId[portId]` devuelve el nodo, la flecha, el
extremo (`end`), el rol, el lado preferido (`side`), `x`, `y` y la normal unitaria exterior.
El identificador `port:<edgeId>:<end>` distingue flechas paralelas y ambos extremos de un bucle
propio. La referencia al punto de inserción permanece en la identidad de la flecha original.

| Uso | Vertical (`TB`) | Horizontal (`LR`) |
|---|---|---|
| Entrada y avance | Norte → sur | Oeste → este |
| Salidas de `si` | Sur: afirmativa a la izquierda, negativa a la derecha | Este: afirmativa arriba, negativa abajo |
| Salidas de ciclo | Sur: No en el eje y Sí a la derecha | Este: No en el eje y Sí debajo |
| Unión | Entradas distribuidas sobre el arco superior | Entradas distribuidas sobre el arco izquierdo |
| Regreso de ciclo | Lado este | Lado sur |

La relación y el bloque de inserción determinan la rama, no el texto ni el orden en que se emite
`sino si`. Una salida `loop-exit` que cierra el cuerpo de un ciclo exterior y apunta a su decisión
o preparación conserva la salida negativa y llega al puerto lateral del ciclo exterior. Si apunta
al ciclo siguiente, entra por el lado normal. Un cuerpo vacío conserva separados su salida
afirmativa y su regreso. Una rama que termina en retorno no adquiere una salida artificial.

El lado es una **preferencia de disposición**, no el punto de contacto. En cada lado se distribuyen
los rayos desde el centro hacia intervalos separados, con orden estable dentro de cada rol. En las uniones manda el orden de las ramas, con el No ausente al final.
[`intersectFigureOutline(figure, dx, dy)`](../../frontend/src/scene/DiagramOutline.js) devuelve el
contacto local con el eje del trazo exterior. Respeta las rectas y los semicírculos de las
terminales, los lados inclinados, las puntas y el círculo de unión. En un vértice usa la bisectriz
exterior. Las barras de una llamada no son superficies de conexión.

La [suite de puertos](../../test/diagram.ports.test.js) cubre las dos orientaciones, el aislamiento,
las ramas, los ciclos anidados, las flechas paralelas y los bucles propios. Las
[pruebas de contornos](../../test/diagram.geometry.test.js) contrastan 72 direcciones por forma;
la sonda Chromium verifica además el relleno SVG a ambos lados del contacto. No se asignan todavía
coordenadas globales ni se trazan rutas en esta fase de puertos. Mermaid mantiene sus conexiones durante la transición.

## 12. Bloque 8 · distribución con ELK.js

[DiagramRoot](../../frontend/src/DiagramRoot.jsx) inyecta un motor de distribución por panel,
independiente del motor que pinta. `await request.resolveLayout()` reúne la escena y las promesas
de etiquetas, figuras y puertos del mismo trabajo. La primera solicitud carga
[ELK.js](https://github.com/kieler/elkjs) desde un módulo local separado del paquete inicial.
No hay CDN, mensajes nuevos al Host ni selector de motor. **La vista y el SVG
exportado siguen usando Mermaid**, que no solicita esta operación. La sonda de prueba sí la pide.

### Del modelo al grafo

El [adaptador](../../frontend/src/layout/ElkLayout.js) entrega al algoritmo `layered` un
[grafo desechable](../../frontend/src/layout/ElkGraph.js) por ámbito en el orden de la escena.
ELK puede modificar sus propios objetos sin alterar el modelo. Recibe los ID internos, las medidas
y los puertos, sin código, expresiones, títulos, rutas de archivo ni metadatos de edición. Para
reservar las dimensiones de los rótulos de conexión usa un marcador fijo que no llega al resultado.

- Orientación `TB` → `DOWN`; `LR` → `RIGHT`. Estilos curvo → `SPLINES`, lineal → `POLYLINE` y
  ortogonal → `ORTHOGONAL`. El orden del modelo y la semilla son explícitos.
- Cada flecha conserva origen y destino incluso si comparte extremos con otra. Los puertos usan
  [posición fija](https://eclipse.dev/elk/reference/options/org-eclipse-elk-portConstraints.html)
  y [desplazamiento del borde](https://eclipse.dev/elk/reference/options/org-eclipse-elk-port-borderOffset.html)
  para no confundir el rectángulo de la figura con su contorno.
- En vertical los ámbitos avanzan por filas; en horizontal, por columnas. El
  [bloque 12](#16-bloque-12--funciones-y-subprocesos) define los marcos y su composición.

### Resultado y ciclo de vida

La [normalización](../../frontend/src/layout/DiagramLayout.js) devuelve datos inmutables y
clonables: `{ direction, connectionStyle, width, height, groups }`. Todas las posiciones son
absolutas en píxeles CSS antes del zoom. Cada grupo tiene `id`, `kind`, su caja, `titleBox`
opcional, `contentBox`, `nodes` y `edges` en orden CLRS. Cada flecha conserva sus ID, puertos, `labelBox` opcional y `points`
desde el origen hasta el destino. En [modo curvo](https://eclipse.dev/elk/reference/options/org-eclipse-elk-edgeRouting.html)
los puntos intermedios son puntos de control, no vértices de una polilínea.

El contrato no admite pérdidas o duplicados de nodos y flechas, cambios de tamaño, extremos
invertidos, desplazamiento de los puertos ni coordenadas no finitas o fuera del ámbito.
No se propagan marcas internas de ELK. Una cancelación devuelve `null` y evita procesar
los ámbitos restantes. El [bloque 9](#13-bloque-9--distribución-en-web-worker) añade la
interrupción del cálculo en curso sin cambiar la estructura del resultado.

**Evidencia.** [Pruebas de distribución](../../test/diagram.layout.test.js) con ELK real y las
dos colecciones de referencia, incluidas las tres entradas que superan límites de Mermaid.
La [sonda Chromium](../../scripts/architecture/verify-webview-render.mjs) ejercita la solicitud con
las medidas del navegador y valida por separado el SVG actual. No acredita paridad gráfica
del futuro renderizador ni una mejora de tiempos respecto a la línea base.

**Licencias.** [CLRS Kit Español](../../LICENSE) se distribuye bajo `GPL-3.0-only`.
[ELK.js](https://github.com/kieler/elkjs/blob/master/package.json) mantiene su declaración
`EPL-2.0 OR GPL-3.0-or-later` en el [lockfile del frontend](../../frontend/package-lock.json).
Conservar los avisos de terceros al distribuir el frontend.

## 13. Bloque 9 · distribución en Web Worker

El protocolo de la sesión no cambia: un consumidor pide `request.resolveLayout()` una vez
por revisión y comparte la promesa. El modelo, las medidas de texto, las figuras y los puertos
se preparan en el panel. **El algoritmo de distribución de ELK se ejecuta en un hilo aparte**.
Al volver al panel se validan todos los ámbitos y se normalizan las coordenadas. No se publican
resultados parciales ni se envían mensajes nuevos al Host.

### Carga local y permisos

- [El adaptador de worker](../../frontend/src/layout/ElkWorker.js) importa bajo demanda
  `elk-api.js` y el script autónomo `elk-worker.min.js?raw` de la misma versión de
  [ELK.js](https://github.com/kieler/elkjs#usage). Vite los empaqueta aparte. La API registra
  `layered`, asocia respuestas a solicitudes y envía por `postMessage` sólo los grafos del bloque 8.
- Por las [restricciones de VS Code](https://github.com/microsoft/vscode-docs/blob/main/api/extension-guides/webview.md#using-web-workers),
  el worker clásico nace de un `Blob` con el texto fijo de la dependencia, sin concatenar datos
  CLRS, sin `fetch`, `importScripts` ni importaciones desde el worker. La URL temporal se revoca
  incluso si el constructor falla. La [CSP](../../extension/commands/webview/WebViewContent.js)
  permite `worker-src blob:` sólo en el diagrama; no se amplían `script-src` ni `connect-src`.
- Mermaid sigue pintando y exportando. No se abre un worker especulativo ni hay un segundo
  cálculo de distribución en la ruta actual. La integración no sustituye aún el renderizador SVG.

### Sustitución, cancelación y recuperación

Cada [sesión de distribución](../../frontend/src/layout/ElkLayout.js) admite **un trabajo activo**.
El worker se reutiliza entre ámbitos y revisiones completadas. Iniciar otra distribución sustituye
a la anterior. La [sesión de renderizado](../../frontend/src/renderer/DiagramRenderJob.js) también
aborta por `AbortSignal` al cambiar de trabajo o cerrar la vista.

| Situación | Resultado observable |
| --- | --- |
| Cancelación antes de cargar o durante la importación | `null`. La carga de módulos puede terminar, pero ya no crea un worker para ese trabajo. |
| Cancelación durante ELK | Se llama a `terminate()` y se resuelve la espera con `null` sin esperar una respuesta del hilo detenido. Los mensajes tardíos no pueden afectar a la revisión nueva. |
| Error de carga, inicio, cálculo, transporte o geometría; 30 s sin completar el trabajo | Se rechaza la solicitud vigente y se descarta la instancia. La siguiente petición puede reintentar, sin ejecutar ELK en el hilo de la interfaz. |
| Cierre | Se retiran listeners y temporizadores, se termina incluso el worker en reposo y se impide reabrir esa sesión. |

**Evidencia.** Las [pruebas de ciclo de vida](../../test/diagram.worker.test.js) usan la API real y
un transporte controlado. El [corpus geométrico](../../test/diagram.layout.test.js) usa ELK en
proceso sólo como referencia de prueba. La [sonda de navegador](../../test/fixtures/webview/render-probe.js)
cambia de revisión justo después del envío, comprueba que el worker anterior se termina, distribuye
los ámbitos con uno nuevo y verifica su cierre y la exportación de referencia.

## 14. Bloque 10 · flujos lineales y condicionales

**Ámbito.** La distribución se decide por grupo visible. Incluye el programa vacío,
secuencias de operaciones, condicionales simples, cadenas `sino si`, alternativas anidadas
y ramas con retorno. La referencia actual de vista y exportación sigue siendo Mermaid.

1. El [adaptador de ELK](../../frontend/src/layout/ElkGraph.js) pide en flujos sin ciclos
   [capas desde el origen](https://eclipse.dev/elk/reference/options/org-eclipse-elk-layered-layering-strategy.html)
   (`LONGEST_PATH_SOURCE`) y [rótulos próximos a la salida](https://eclipse.dev/elk/reference/options/org-eclipse-elk-layered-edgeLabels-centerLabelPlacementStrategy.html)
   (`TAIL_LAYER`). ELK calcula la disposición en el worker del bloque 9. El panel valida el
   resultado completo **antes** de ajustar coordenadas.
2. [ForwardFlow](../../frontend/src/layout/ForwardFlow.js) identifica los carriles por
   `containerId`, las conexiones `branch` y `branch-chain` y los roles de los puertos.
   Usa los ID como claves opacas, sin interpretar su texto, el código ni los rótulos.
   Un `sino si` ocupa la alternativa No anterior, no el eje exterior. Una alternativa
   ausente conserva su flecha a la unión y el punto de inserción para materializar `sino`.
3. Las figuras de una secuencia comparten eje. Las dimensiones reales de figuras y
   etiquetas reservan espacio independiente a ambos lados: Sí a la izquierda y No a la
   derecha en `TB`; Sí arriba y No abajo en `LR`. Se conservan las capas de ELK como
   avance mínimo. La pila de distribución reserva espacio hasta el final de las dos ramas,
   aunque una termine en `retornar`. Sólo se reúnen las flechas que realmente llegan a la
   unión del modelo. Si todas retornan no se inventa una unión ni un cierre.
4. Los [puertos de unión](../../frontend/src/scene/DiagramPorts.js) siguen el orden
   estructural de las ramas, con el No ausente al final. Los cambios de carril se hacen
   en bandas libres tras la decisión y antes de la unión. Una ruta curva usa grupos de
   tres puntos después del inicial (dos controles y destino); las rutas lineales y
   ortogonales usan vértices. El rótulo se coloca junto a su carril, fuera del trazo.
5. La [normalización](../../frontend/src/layout/DiagramLayout.js) comprueba nuevamente
   los límites, centra el título y traslada el grupo completo al sistema de coordenadas
   globales antes de congelarlo. Los ajustes son lineales en figuras y conexiones, sin
   recursión sobre las sentencias ni otra petición al worker.

**Límites.** El [bloque 11](#15-bloque-11--ciclos-y-conexiones-de-retorno) extiende estos
carriles a los ciclos. Se conserva el enrutado general de ELK para grupos con componentes
desconectados o flechas paralelas no estructuradas. Esto no afecta a los demás grupos.

**Pruebas.** La [suite de distribución](../../test/diagram.layout.test.js) contrasta
las seis configuraciones, rótulos y tramos, doce niveles de anidamiento, inserción
en No, salidas tempranas y los ocho retornos de `CALCULAR`. La
[sonda Chromium](../../test/fixtures/webview/render-probe.js) comprueba con medidas
tipográficas reales que la rama sin cuerpo conserva su carril y su unión centrada.

## 15. Bloque 11 · ciclos y conexiones de retorno

**Contrato GRA-05.** La distribución se basa en las identidades, las relaciones de arista y los
[puertos](../../frontend/src/scene/DiagramPorts.js), no en las palabras de las etiquetas, en el
valor de la condición ni en el número de iteraciones de una traza. Conserva las mismas figuras,
flechas y posiciones de inserción, también para cero iteraciones.

| Elemento | Regla de disposición |
|---|---|
| `mientras` | El regreso lateral llega a la decisión del ciclo. |
| `para` | Preparación y decisión comparten eje. El regreso llega a la preparación, también con `bajahasta` y `paso`. |
| Sí | Abre el cuerpo a la derecha en `TB` y debajo en `LR`. Con cuerpo vacío vuelve a la cabecera sin inventar una sentencia. |
| No | Sigue el eje hacia el sucesor, la unión o el cierre del ámbito. Si el ciclo es el último elemento de otro cuerpo, puede ser la propia vuelta exterior. |
| `retornar` | Termina la rama. Sólo se traza vuelta si el modelo aporta una conexión que regresa a la cabecera. |

### Del grafo a la ruta

En grupos con ciclos, el [grafo de ELK](../../frontend/src/layout/ElkGraph.js) selecciona
[`MODEL_ORDER` para romper ciclos](https://eclipse.dev/elk/reference/options/org-eclipse-elk-layered-cycleBreaking-strategy.html):
las cabeceras preceden a su cuerpo en el modelo. Así evitamos que la distribución reserve
capas antes de Inicio por invertir la entrada en lugar del regreso. Los grupos sin ciclos
mantienen la estrategia del bloque 10.

[ForwardFlow](../../frontend/src/layout/ForwardFlow.js) excluye las llegadas al puerto `back`
del conteo de entradas de avance. No elimina flechas ni deduce el regreso por la posición del
nodo. Cuando una `loop-exit` vuelve a una cabecera exterior, participa en la salida del ciclo
interior y en el trazado lateral del exterior, **con un solo ID y un solo rótulo**.

El cálculo de anchura incluye los rótulos, la preparación, el cuerpo completo y su canal de
vuelta, desde dentro hacia fuera. Un ciclo consecutivo reutiliza espacio lateral; uno anidado
queda dentro de la vuelta anterior. El Sí de cuerpo vacío y el No que vuelve al ciclo exterior
doblan en una banda libre al final del cuerpo. Cada regreso termina en el contorno lateral
con codos ortogonales, segmentos lineales o controles cúbicos según el estilo. Se mantienen
los límites locales y el desplazamiento absoluto de cada grupo del bloque 8.

**Validación.** [Pruebas de puertos](../../test/diagram.ports.test.js) y
[distribución](../../test/diagram.layout.test.js): 16 entradas × 6 configuraciones, cuerpos
vacíos del proyector, retornos tempranos, anidamiento, salida hacia otro ciclo y geometría
de etiquetas y rutas. La [sonda Chromium](../../test/fixtures/webview/render-probe.js)
comprueba los dos regresos de un `mientras` dentro de `para` con el worker real. Esto valida
la geometría candidata, no sustituye aún la vista ni la exportación de Mermaid.

## 16. Bloque 12 · funciones y subprocesos

**Contrato (GRA-01, GRA-06, VIS-04, EDI-04).** El selector determina qué ámbitos aparecen.
El [adaptador](../../frontend/src/layout/ElkLayout.js) distribuye una vez cada grupo visible,
no una vez por llamada. La [composición](../../frontend/src/layout/ScopeLayout.js) sólo decide
dónde colocar esos dibujos, en el orden de la escena.

| Ámbito o figura | Regla |
|---|---|
| Flujo simple | Sin título ni franja adicional. Si al introducir una función desaparece este ámbito, la [navegación](../../frontend/src/navigation/DiagramNavigation.js) muestra el diagrama completo. |
| Flujo global | Marco independiente. La invocación automática de Principal conserva su ID sintético y de sólo lectura; no es la firma de Principal. |
| Función o subproceso | Título medido y centrado sobre el cuerpo. La firma con parámetros es su primera figura. El cierre natural y los retornos explícitos son los del modelo; no se añade un Fin a una ruta que ya retorna. |
| Invocación | Permanece en el llamador, aunque el destino esté oculto. La referencia al destino se conserva en la escena. No se duplica el cuerpo ni se añade una flecha entre marcos por repetir una llamada o por recursión. |

### Composición de marcos

- El título deja 12 px por arriba y al menos 20 px a cada lado. Si es más ancho que el
  cuerpo, el marco se ensancha y centra el cuerpo sin alterar su escala. La firma puede
  ocupar varias líneas independientemente del título.
- Hasta tres ámbitos se conserva una sola fila en `TB` o columna en `LR`. A partir de cuatro
  también se prueban tres límites de fila o columna: 1, 1,5 y 2 veces la raíz del área sumada
  de los marcos con separación. La distancia mínima entre marcos es de 40 px.
- Se descartan alternativas con mayor área total que la disposición en una sola banda.
  Se elige la de menor lado máximo y, en empate, la de menor área. Son recorridos lineales
  sobre los ámbitos; no se repite ELK para comparar alternativas ni se consulta el zoom.
- `contentBox` señala el origen de la traslación de figuras, rótulos y puntos de las rutas.
  Al aislar un ámbito, su marco vuelve a `(0, 0)` y su geometría relativa permanece intacta.

**Validación.** Las [pruebas de distribución](../../test/diagram.layout.test.js) comparan las
vistas completa y aislada en seis configuraciones. Con `functions-20` (22 ámbitos) y las medidas
deterministas de prueba, el rectángulo exterior pasó de 7199 × 2063 a 3039 × 3175 px en `TB` y
de 4122 × 5976 a 4942 × 3390 px en `LR`. Son ejemplos de geometría, no umbrales de rendimiento.
La [sonda de Chromium](../../test/fixtures/webview/render-probe.js) verifica el cambio a Principal,
una sola solicitud adicional al worker y la exportación del ámbito seleccionado. La vista visible
y la exportación siguen a cargo de Mermaid.

## 17. Bloque 13 · renderizador SVG nativo

**Contrato (GRA-01 a GRA-03, GRA-07, EXP-02, SEG-01).** El
[adaptador nativo](../../frontend/src/renderer/NativeSvgRenderer.js) cumple el contrato del
[bloque 3](#7-bloque-3--frontera-de-renderizado-implantada) sin Mermaid: espera las medidas, las
figuras y la distribución del mismo trabajo, dibuja una vez y publica la vista. Mermaid sigue
siendo el motor de la extensión hasta el bloque 24.

### Selección del motor

El motor se elige **al compilar**, no en tiempo de ejecución. No hay ajuste de usuario, mensaje del
Host ni panel con los dos motores. Desde la raíz, en una carpeta aparte:

```powershell
node frontend/node_modules/vite/bin/vite.js build frontend --mode diagram-native --outDir ../.runtime/diagram-native --emptyOutDir
```

Para verlo dentro de VS Code, compilar con ese modo y sin `--outDir`, abrir el Extension Host de
desarrollo y restaurar después la compilación normal con `npm run build:webview`. No empaquetar un
VSIX desde una compilación `diagram-native`.

### Del resultado de ELK al dibujo

[`drawNativeSvg`](../../frontend/src/renderer/NativeSvgDrawing.js) crea el árbol completo fuera del
lienzo, con coordenadas ya resueltas. No mide, no distribuye y no consulta el DOM montado.

| Capa, de atrás hacia delante | Contenido |
|---|---|
| Raíz | `viewBox` con 8 px de margen, fuente medida, `<title>` accesible y un marcador de flecha con ID propio de la vista. |
| Marco del ámbito | Rectángulo y título, sólo si la distribución aporta `titleBox`. |
| Conexiones | Un `path` por flecha con los puntos del layout: curva cúbica en el estilo curvo y segmentos en los demás. La punta termina en el contorno de la figura. |
| Rótulos Sí y No | Fondo con el relleno del marco y texto con el color de texto del marco. |
| Figuras | Grupo trasladado con su contorno, las dos barras de una llamada y su etiqueta en `text` y `tspan`, una línea por renglón medido. |

- `findNode` y `findEdge` consultan dos `Map` llenados al dibujar. No se busca por ID ni por clase en
  el DOM. Se conservan las clases `node`, `node-<tipo>`, `flowchart-link`, `edgeLabel` y `cluster`:
  la interacción, los estados y el minimapa comparten hoja de estilos con la referencia.
- El texto del programa sólo llega a `textContent`. Nunca forma nombres, atributos, estilos ni
  selectores. Los colores deben ser hexadecimales; otro valor rechaza el trabajo. No se generan
  `foreignObject`, `style`, imágenes, enlaces ni scripts.
- La exportación es la serialización del SVG **antes** de montar el visor. No contiene selección,
  zoom ni áreas de clic, y pedirla no repite ningún cálculo. El Host aplica la misma validación.
- La cancelación se comprueba tras la espera y antes de publicar. `dispose()` cancela el encuadre
  pendiente, libera el visor, retira sólo su SVG y vacía los índices. No se añade la espera de 300 ms.

### Diferencias visuales revisadas

Comparación en Edge con la CSP real, con las mismas entradas. Colores, tipografía, grosor de
2 px y marcos coinciden. Las diferencias aceptadas son:

| Diferencia | Motivo |
|---|---|
| Las terminales se ven más finas. | Mermaid superpone dos trayectos de 2 px con el mismo contorno. El nativo dibuja uno, como en las demás figuras. |
| Sí y No usan el color de texto del marco. | En pantalla, Mermaid los muestra en negro o blanco; al exportar, con el color de la flecha, que en Modern sólo alcanza un contraste de 4,04. El nativo usa el mismo color en ambos casos y supera 4,5 en los seis temas. |
| Rombos más bajos y anchos; figuras más compactas. | Reglas de dimensionamiento del [bloque 6](#10-bloque-6--geometría-y-dimensionamiento-de-figuras). |
| Orden de los marcos y carriles. | Distribución de los bloques [10](#14-bloque-10--flujos-lineales-y-condicionales), [11](#15-bloque-11--ciclos-y-conexiones-de-retorno) y [12](#16-bloque-12--funciones-y-subprocesos). |

**Pendiente para otros bloques.** En el estilo curvo los tramos son casi rectos, con codos de radio
corto: el trazo queda más cerca del ortogonal que en la referencia (bloque 14). Varias figuras de
Modern tienen un contraste de texto menor de 4,5 en ambos motores (bloque 15). El coste de
actualizar un paso aún crece con el historial recorrido (bloque 22).

### Evidencia

- [Pruebas del dibujo](../../test/diagram.native-svg.test.js): las siete formas en seis
  configuraciones, textos literales y largos, colores y contraste de ramas en los seis temas,
  recursos locales por vista y casos grandes sin pérdida de figuras ni flechas. El doble de DOM sólo
  acepta elementos y atributos admitidos por la política del Host.
- [Sonda Chromium](../../test/fixtures/webview/native-svg-probe.js): contornos, texto dentro de su
  caja, extremos sobre los puertos, revisión obsoleta, teclado, búsqueda, encuadre, liberación y
  exportación completa y aislada con el worker y la CSP reales.
- [Medición de ambos motores](diagram-performance.md#motor-nativo-tras-el-bloque-13).

Queda por acreditar en VS Code la vista nativa con el Host real (recorridos V/H de la sección 5).
