# Las vistas

El diagrama, el informe de complejidad y los requisitos son páginas hechas con React que VS Code muestra en un Webview.

`frontend/src/main.jsx` selecciona una de tres aplicaciones mediante la meta `clrs-webview-mode`:

| Modo | Componente raíz | Vista |
|---|---|---|
| `diagram` | `DiagramRoot` | Diagrama de flujo |
| `complexity-report` | `ComplexityReportApp` | Informe de complejidad |
| `requirements` | `RequirementsApp` | [Especificación de requisitos](../tools/requirements.md#ventana) |

Las aplicaciones se cargan de forma diferida. Vite produce un único `frontend/dist/index.html` y un chunk separado para cada una. `main.jsx` no usa `Suspense`: React retiene 300 ms cualquier pantalla de carga que llegue a dibujar, y la vista suele estar lista en menos de 100.

KaTeX y su CSS se importan mediante `useKaTeXHtml` la primera vez que se necesitan; después, una fórmula sale en el mismo dibujo que el resto. `Formula` recibe también su texto: lo lee un lector de pantalla y es lo que se ve si la fórmula no se puede dibujar. Vite no incrusta ninguna fuente, porque la CSP no admite fuentes `data:`.

Las vistas comparten [`controls.css`](../../frontend/src/controls.css): las variables `--ui-*` (medidas, tipografía y colores tomados del tema activo de VS Code) y los controles `ui-select` y `ui-button`, con el estilo de su editor de configuración. Las listas se crean con [`Select`](../../frontend/src/controls/Select.jsx), que corta con puntos suspensivos la opción elegida cuando no cabe. Las variables `--ui-code-font`, `--ui-code-font-size` y `--ui-code-font-weight` contienen la fuente del código del usuario; las usan las figuras del diagrama y sus campos de edición. Una vista nueva debe partir de ahí y no fijar colores propios. El informe y la especificación comparten además [`document-view.css`](../../frontend/src/document-view.css): lateral, documento con scroll, avisos y enlaces. [`DocumentSidebar`](../../frontend/src/controls/DocumentSidebar.jsx) es ese lateral, con el nombre de la vista, un buscador y la lista de lo que contiene; busca con `matchesSearch`, de `src/api/shared/text.js`, sin distinguir mayúsculas ni acentos. [`SidebarToggle`](../../frontend/src/controls/SidebarToggle.jsx) es la barra con el botón que oculta el lateral. El título, el buscador y los elementos del lateral ocupan el mismo ancho; la barra de desplazamiento va en su margen. Los iconos salen del [banco de iconos](../development/guide.md#añadir-o-usar-un-icono).

### Pantallas de carga y de error

Son iguales en las tres vistas y sólo cambian el icono de la carga y los textos. Están en [`ViewState.jsx`](../../frontend/src/controls/ViewState.jsx):

| Pantalla | Cuándo aparece |
|---|---|
| `LoadingState` | Mientras se descarga la vista y hasta que tiene algo que mostrar; en el diagrama, hasta su primer dibujo. El progreso es como el del editor de VS Code. Una carga de menos de 200 ms no la enseña. |
| `ErrorState` | No hay nada que mostrar: el programa tiene un error de sintaxis, el archivo no se puede leer o la vista falla. Explica el motivo y, si está en el código, la línea. |

- El informe la muestra con cualquier error de sintaxis. El diagrama conserva el último dibujo válido con su aviso, y sólo la muestra si nunca hubo uno. La ruta de archivos y las inclusiones quedan a la vista, para volver o corregir una inclusión.
- Si falla el dibujo de un programa correcto, ocupa sólo el lienzo y ofrece reintentar.
- [`ViewBoundary`](../../frontend/src/controls/ViewBoundary.jsx) la muestra también si la vista no se descarga o tiene un fallo interno, en lugar de una pestaña en blanco.

Un programa correcto sin funciones o sin requisitos no es un error: el documento lleva un aviso que dice cómo empezar.

El [adaptador común](../../extension/adapters/VSCodeWebviewPanel.js) crea un canal aislado por panel. `loadWebviewHtml`:

1. lee el build;
2. convierte assets a `webview.asWebviewUri`;
3. inyecta la CSP antes de los recursos;
4. añade el modo solicitado.

## Protocolo y sesión

Las vistas documentales usan el [contrato compartido v1](../../src/webview/VisualizationProtocol.js):
`{ protocol, protocolVersion, direction, type, payload }`. El navegador y el
Host validan la dirección, la versión, el tipo permitido y el esquema. El
Host deriva el remitente de la suscripción al panel real, no de una URI ni de
un ID declarado por la vista. Al cerrarlo se retiran sus listeners. En el
navegador sólo se aceptan eventos nativos del mismo origen efectivo y de otro
frame; se verifica el padre cuando el contenedor no oculta `window.parent`.

| Vista | Acciones Webview → Host | Alcance |
|---|---|---|
| Diagrama | Abrir canal, navegar, editar, agregar y quitar inclusiones, abrir archivos incluidos, volver a un archivo anterior, guardar, ejecutar, detener y solicitar/contestar exportación SVG | Panel, documento enlazado y revisión. La edición exige un plan válido contra el AST; detener sólo afecta a la ejecución del documento enlazado. |
| Requisitos | Abrir canal, abrir un destino, solicitar el Markdown y solicitar/contestar la exportación PDF | Panel y última publicación. El destino es un índice: la vista no recibe ni envía rutas. |
| Informe | Abrir canal, elegir función, navegar y solicitar/contestar la exportación PDF | Panel y revisión del informe publicado; sólo se puede elegir o exportar una función que aparezca en él. |

Las vistas descartan actualizaciones documentales atrasadas. El Host verifica
el panel y la revisión antes de cada operación vinculada; también los vuelve a
comprobar tras una espera cuando todavía queda un efecto por realizar. Si
«Guardar como» cambia un documento, el Host usa la URI devuelta por VS Code y
enlaza el mismo panel con ella, sin adoptar el editor que accidentalmente quedó
activo.

`diagram-model` lleva estado, topología, identidades y diagnósticos, junto
con el origen, la selección y la versión. No lleva el documento fuente ni
su AST. El navegador proyecta la traza sobre ese grafo y gestiona el SVG y
su viewport; el Host mantiene la captura y aplica la edición.

El panel del diagrama puede cambiar de documento al abrir un archivo incluido.
El Host envía entonces `diagram-document` con un `bindingId` nuevo y el nombre
del archivo, e ignora los mensajes de la vista hasta recibir `document-ready`
con ese mismo identificador. Así ninguna acción pedida sobre el archivo
anterior llega al nuevo. `diagram-includes` lleva la cabecera, su estado, las
funciones del programa que se pueden llamar y los nombres de las bibliotecas que
ve el documento; la vista ya conoce las funciones de cada una.

La vista nunca envía una ruta para abrir. `include-open` e `include-remove`
indican la posición y el texto de una inclusión, que el Host comprueba contra
la cabecera vigente. `include-add` no lleva ruta: la biblioteca o el archivo se
eligen en los diálogos nativos. `trail-open` indica un paso de la ruta que conserva el Host.

La petición de guardar un SVG recibe un ticket de un solo uso, válido por 30 s
para ese panel y esa revisión. La vista debe exportar una imagen renderizada
de la revisión solicitada. El Host comprueba el ticket y valida el XML antes
de ofrecer el diálogo nativo; si la sesión ya no está vigente al aceptar el
diálogo, no escribe. La [política de seguridad](security.md)
describe el contenido admitido y los presupuestos.

## Exportación del informe en PDF

El recorrido es parecido al del SVG, con un ticket de 60 s:

1. La vista envía `request-export-pdf` con la función elegida.
2. El Host comprueba la confianza del espacio de trabajo y responde `export-pdf` con lo que la vista no tiene: el código de la función, separado en clases léxicas por [`SourceHighlighting`](../../src/language/SourceHighlighting.js), y el nombre y la versión de la extensión.
3. La vista genera el archivo y contesta `pdf`, en base64, o `pdf-error`.
4. El Host valida el archivo con `decodeGeneratedPdf`, abre el diálogo nativo y lo guarda.

[`PdfExport`](../../extension/controllers/PdfExport.js) lleva el ticket, el permiso y el resultado, y [`saveExportFile`](../../extension/adapters/ExportFile.js), el diálogo y la escritura, también para otros formatos. Sirven para cualquier vista: cada una indica qué versión exporta, qué datos envía y con qué nombre se guarda.

El PDF describe la revisión que se pidió. Editar el programa después de recibir `export-pdf` no lo invalida; cerrar el panel sí.

El generador se carga sólo al exportar y no usa bibliotecas externas. La base común, en `frontend/src/pdf/`, no sabe de informes:

| Pieza | Responsabilidad |
|---|---|
| `PdfComposer` | Clase base de un documento: encabezado, pie, portada, apartados numerados, datos, listas y tablas. |
| `PdfStyle` | Medidas de la página, colores y estilos de texto. |
| `PdfLayout` | Filas, sangrías, fondos, columnas y reparto en páginas, con las tablas que continúan. |
| `TextShaper` | Fuente de cada carácter, anchos y partición de líneas. |
| `PdfDocument`, `PdfPage` | Escritura del archivo PDF 1.7, sus operadores y los enlaces entre sus partes: un tramo de texto con `link` lleva a la fila que se marcó con `destination`. |
| `TrueTypeFont`, `StandardFont` | Métricas de las fuentes de KaTeX incrustadas y de las estándar del formato. |
| `RasterCharacter` | Dibuja como imagen los caracteres que ninguna fuente tiene. |
| `PdfAssets` | Fuentes de símbolos e icono incluidos en el chunk, porque la CSP no admite conexiones. |

El informe, en `frontend/src/report/pdf/`, aporta su contenido:

| Pieza | Responsabilidad |
|---|---|
| `ReportPdf` | Apartados del informe. Es puro: recibe el informe, las fuentes y el icono, y se prueba en Node. |
| `FormulaGeometry`, `FormulaRows` | Miden en el navegador la fórmula que dibuja KaTeX y la pasan al documento. Una fórmula ancha se reparte en líneas y, si no cabe, se reduce. |
| `GrowthChartDrawing` | Gráfica de crecimiento vectorial. Comparte la geometría de la curva y sus marcas ([`GrowthCurve.js`](../../frontend/src/report/GrowthCurve.js)) con la de la vista. |
| `ReportPdfAssets` | KaTeX y las demás fuentes de las fórmulas. |

La [especificación de requisitos](../tools/requirements.md#exportación-a-pdf) es el otro documento, en `frontend/src/requirements/pdf/`. Un documento nuevo hereda de `PdfComposer`, devuelve sus filas a `save` y no cambia la base salvo que la pieza sirva a varios.

`extension-icon.png` es una copia de `extension/images/icon.png`, reducida a 160 × 160 y con fondo blanco, sin transparencia. Si cambia el icono de la extensión, hay que volver a crearla.
