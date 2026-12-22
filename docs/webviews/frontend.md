# Frontend y webviews

## Frontend y Webviews

`frontend/src/main.jsx` selecciona una de dos aplicaciones mediante la meta `clrs-webview-mode`:

| Modo | Componente raíz | Vista |
|---|---|---|
| `diagram` | `DiagramRoot` | Diagrama de flujo |
| `complexity-report` | `ComplexityReportApp` | Informe de complejidad |

Las aplicaciones se cargan de forma diferida. Vite produce un único `frontend/dist/index.html` y chunks separados para `DiagramRoot` y `ComplexityReportApp`. Mermaid sólo entra al solicitar el diagramador; KaTeX y su CSS se importan mediante `useKaTeXHtml` cuando una fórmula necesita renderizado.

Las dos vistas comparten [`controls.css`](../../frontend/src/controls.css): las variables `--ui-*` (medidas, tipografía y colores tomados del tema activo de VS Code) y los controles `ui-select` y `ui-button`, con el estilo de su editor de configuración. Las listas se crean con [`Select`](../../frontend/src/controls/Select.jsx), que corta con puntos suspensivos la opción elegida cuando no cabe. Las variables `--ui-code-font`, `--ui-code-font-size` y `--ui-code-font-weight` contienen la fuente del código del usuario; las usan las figuras del diagrama y sus campos de edición. Una vista nueva debe partir de ahí y no fijar colores propios. Los iconos salen del [banco de iconos](../development/change-guides.md#añadir-o-usar-un-icono).

El [adaptador común](../../extension/adapters/VSCodeWebviewPanel.js) crea un canal aislado por panel. `loadWebviewHtml`:

1. lee el build;
2. convierte assets a `webview.asWebviewUri`;
3. inyecta la CSP antes de los recursos;
4. añade el modo solicitado.

## Protocolo y sesión

Las dos vistas documentales usan el [contrato compartido v1](../../src/webview/VisualizationProtocol.js):
`{ protocol, protocolVersion, direction, type, payload }`. El navegador y el
Host validan la dirección, la versión, el tipo permitido y el esquema. El
Host deriva el remitente de la suscripción al panel real, no de una URI ni de
un ID declarado por la vista. Al cerrarlo se retiran sus listeners. En el
navegador sólo se aceptan eventos nativos del mismo origen efectivo y de otro
frame; se verifica el padre cuando el contenedor no oculta `window.parent`.

| Vista | Acciones Webview → Host | Alcance |
|---|---|---|
| Diagrama | Abrir canal, navegar, editar, agregar y quitar inclusiones, abrir archivos incluidos, volver a un archivo anterior, guardar, ejecutar, detener y solicitar/contestar exportación SVG | Panel, documento enlazado y revisión. La edición exige un plan válido contra el AST; detener sólo afecta a la ejecución del documento enlazado. |
| Informe | Abrir canal, elegir función, navegar y solicitar/contestar la exportación PDF | Panel y revisión del informe publicado; sólo se puede elegir o exportar una función que aparezca en él. |

Las vistas descartan actualizaciones documentales atrasadas. El Host verifica
el panel y la revisión antes de cada operación vinculada; también los vuelve a
comprobar tras una espera cuando todavía queda un efecto por realizar. Si
«Guardar como» cambia un documento, el Host usa la URI devuelta por VS Code y
abre una nueva sesión, sin adoptar el editor que accidentalmente quedó activo.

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
diálogo, no escribe. La [política de seguridad](../platform/security.md)
describe el contenido admitido y los presupuestos.

## Exportación del informe en PDF

El recorrido es parecido al del SVG, con un ticket de 60 s:

1. La vista envía `request-export-pdf` con la función elegida.
2. El Host comprueba la confianza del espacio de trabajo y responde `export-pdf` con lo que la vista no tiene: el código de la función, separado en clases léxicas por [`SourceHighlighting`](../../src/language/SourceHighlighting.js), y el nombre y la versión de la extensión.
3. La vista genera el archivo y contesta `pdf`, en base64, o `pdf-error`.
4. El Host valida el archivo con `decodeReportPdf`, abre el diálogo nativo y lo guarda.

El PDF describe la revisión que se pidió. Editar el programa después de recibir `export-pdf` no lo invalida; cerrar el panel sí.

El código está en `frontend/src/report/pdf/` y se carga sólo al exportar. No usa bibliotecas externas:

| Pieza | Responsabilidad |
|---|---|
| `ReportPdf` | Contenido y estilo del documento. Es puro: recibe el informe, las fuentes y el icono, y se prueba en Node. |
| `PdfLayout` | Filas, sangrías, fondos, columnas y reparto en páginas. |
| `TextShaper` | Fuente de cada carácter, anchos y partición de líneas. |
| `FormulaGeometry`, `FormulaRows` | Miden en el navegador la fórmula que dibuja KaTeX y la pasan al documento. Una fórmula ancha se reparte en líneas y, si no cabe, se reduce. |
| `GrowthChartDrawing` | Gráfica de crecimiento vectorial, con el mismo perfil que la de la vista. |
| `PdfDocument`, `PdfPage` | Escritura del archivo PDF 1.7 y sus operadores. |
| `TrueTypeFont`, `StandardFont` | Métricas de las fuentes de KaTeX incrustadas y de las estándar del formato. |
| `RasterCharacter` | Dibuja como imagen los caracteres que ninguna fuente tiene. |
| `ReportPdfAssets` | Fuentes e icono incluidos en el chunk, porque la CSP del informe no admite conexiones. |

`extension-icon.png` es una copia de `extension/images/icon.png`, reducida a 160 × 160 y con fondo blanco, sin transparencia. Si cambia el icono de la extensión, hay que volver a crearla.

