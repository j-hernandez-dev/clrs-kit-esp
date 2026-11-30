# Frontend y webviews

## Frontend y Webviews

`frontend/src/main.jsx` selecciona una de tres aplicaciones mediante la meta `clrs-webview-mode`:

| Modo | Componente raíz | Vista |
|---|---|---|
| `diagram` | `DiagramRoot` | Diagrama de flujo |
| `complexity-report` | `ComplexityReportApp` | Informe de complejidad |
| `broker95` | `Broker95App` | Videojuego y aprendizaje |

Las aplicaciones se cargan de forma diferida. Vite produce un único `frontend/dist/index.html` y chunks separados para `DiagramRoot`, `ComplexityReportApp` y `Broker95App`. Mermaid sólo entra al solicitar el diagramador; Kaplay sólo al abrir la escena de BROKER.95; KaTeX y su CSS se importan mediante `useKaTeXHtml` cuando una fórmula necesita renderizado.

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
| Diagrama | Abrir canal, navegar, editar, guardar, ejecutar, detener y solicitar/contestar exportación SVG | Panel, documento enlazado y revisión. La edición exige un plan válido contra el AST; detener sólo afecta a la ejecución del documento enlazado. |
| Informe | Abrir canal, elegir función, navegar | Panel y revisión del informe publicado; sólo se puede elegir una función que aparezca en él. |
| BROKER.95 | Operaciones registradas por su codec v8 | Panel activo, capacidades de confianza y guardas existentes de identidad, tasa, repetición y operaciones. No cambia el formato v8 ni el estado persistido. |

Las vistas descartan actualizaciones documentales atrasadas. El Host verifica
el panel y la revisión antes de cada operación vinculada; también los vuelve a
comprobar tras una espera cuando todavía queda un efecto por realizar. Si
«Guardar como» cambia un documento, el Host usa la URI devuelta por VS Code y
abre una nueva sesión, sin adoptar el editor que accidentalmente quedó activo.

`diagram-model` lleva estado, topología, identidades y diagnósticos, junto
con el origen, la selección y la versión. No lleva el documento fuente ni
su AST. El navegador proyecta la traza sobre ese grafo y gestiona el SVG y
su viewport; el Host mantiene la captura y aplica la edición.

La petición de guardar un SVG recibe un ticket de un solo uso, válido por 30 s
para ese panel y esa revisión. La vista debe exportar una imagen renderizada
de la revisión solicitada. El Host comprueba el ticket y valida el XML antes
de ofrecer el diálogo nativo; si la sesión ya no está vigente al aceptar el
diálogo, no escribe. La [política de seguridad](../platform/security.md)
describe el contenido admitido y los presupuestos.

