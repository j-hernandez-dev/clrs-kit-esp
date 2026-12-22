# Frontend y webviews

## Frontend y Webviews

`frontend/src/main.jsx` selecciona una de dos aplicaciones mediante la meta `clrs-webview-mode`:

| Modo | Componente raíz | Vista |
|---|---|---|
| `diagram` | `DiagramRoot` | Diagrama de flujo |
| `complexity-report` | `ComplexityReportApp` | Informe de complejidad |

Las aplicaciones se cargan de forma diferida. Vite produce un único `frontend/dist/index.html` y chunks separados para `DiagramRoot` y `ComplexityReportApp`. Mermaid sólo entra al solicitar el diagramador; KaTeX y su CSS se importan mediante `useKaTeXHtml` cuando una fórmula necesita renderizado.

Las dos vistas comparten [`controls.css`](../../frontend/src/controls.css): las variables `--ui-*` (medidas, tipografía y colores tomados del tema activo de VS Code) y los controles `ui-select` y `ui-button`, con el estilo de su editor de configuración. Una vista nueva debe partir de ahí y no fijar colores propios. Los iconos salen del [banco de iconos](../development/change-guides.md#añadir-o-usar-un-icono).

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
| Diagrama | Abrir canal, navegar, editar, agregar, quitar y abrir archivos incluidos, volver a un archivo anterior, guardar, ejecutar, detener y solicitar/contestar exportación SVG | Panel, documento enlazado y revisión. La edición exige un plan válido contra el AST; detener sólo afecta a la ejecución del documento enlazado. |
| Informe | Abrir canal, elegir función, navegar | Panel y revisión del informe publicado; sólo se puede elegir una función que aparezca en él. |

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
anterior llega al nuevo. `diagram-includes` lleva la cabecera, su estado y las
funciones que se pueden llamar.

La vista nunca envía una ruta para abrir. `include-open` e `include-remove`
indican la posición y el texto de una inclusión, que el Host comprueba contra
la cabecera vigente. `include-add` no lleva ruta: el archivo se elige en el
diálogo nativo. `trail-open` indica un paso de la ruta que conserva el Host.

La petición de guardar un SVG recibe un ticket de un solo uso, válido por 30 s
para ese panel y esa revisión. La vista debe exportar una imagen renderizada
de la revisión solicitada. El Host comprueba el ticket y valida el XML antes
de ofrecer el diálogo nativo; si la sesión ya no está vigente al aceptar el
diálogo, no escribe. La [política de seguridad](../platform/security.md)
describe el contenido admitido y los presupuestos.

