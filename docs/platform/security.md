# Seguridad

La GUI carga y valida el addon nativo únicamente en procesos Node hijos.
El aprovisionamiento modifica npm privado, nunca paquetes nativos del SO.
Las fronteras de entorno, reparación y aislamiento se mantienen en el
[pipeline GUI](../gui/runtime-pipeline.md). Los callbacks sólo reciben
valores CLRS; no se expone reflexión libre sobre objetos GTK.

La [política de confianza y capacidades](workspace-trust.md) define qué
puede iniciarse en modo restringido y qué permisos conserva un programa
ejecutado. No inicia ejecución ni escrituras por el simple hecho de abrir un
workspace restringido.

### Webviews

Los dos paneles deshabilitan los URI de comandos y no declaran port mapping.
Sus recursos locales se limitan a `frontend/dist`. La CSP de denegación por
defecto se declara antes de los recursos e impide frames, workers, objetos,
formularios y media. Scripts, hojas de estilo y fuentes se cargan únicamente
desde el origen de recursos de la vista. Ningún panel admite conexiones,
imágenes de otro origen, `data:` o `blob:`, ni scripts inline. Sólo el informe
admite atributos de estilo, que KaTeX necesita para sus fórmulas. La [guía oficial de webviews](https://code.visualstudio.com/api/extension-guides/webview#security)
describe las medidas de defensa en profundidad del contenedor.

El [diagrama](../visualization/diagram-engine.md#dibujo) crea sus elementos SVG
uno a uno. El texto del programa sólo llega a `textContent`: nunca forma
nombres, atributos, estilos ni selectores, y no se interpreta HTML.
[KaTeX](https://katex.org/docs/options.html) usa `trust: false` fijo, con un
máximo de 8 192 unidades de texto, 300 expansiones y `maxSize: 24`.

El SVG guardado no hereda la CSP de VS Code. El Host lo analiza como XML
estricto, limita el tamaño y sólo acepta los elementos y atributos que escribe
el dibujo: geometría, texto, colores y puntas de flecha del propio archivo. No
admite HTML, hojas ni atributos de estilo, enlaces, scripts, eventos, imágenes,
DTD ni instrucciones de procesamiento.

El PDF del informe se escribe con un generador propio, sin dependencias ni
conexiones. [ReportPdf](../../extension/security/ReportPdf.js) comprueba en el
Host la codificación, el tamaño, el encabezado y el cierre del archivo, y
rechaza los nombres de acciones, scripts, formularios y adjuntos.

### Protocolo

El [contrato Host ↔ Webviews](../webviews/frontend.md#protocolo-y-sesión)
vincula acciones al panel real, documento y revisión. El adaptador limita a
240 mensajes entrantes por panel cada 10 s (incluidos los inválidos) y 12
solicitudes concurrentes por panel documental. La validación acota profundidad,
elementos y texto sin volver a serializar datos no confiables. Los mensajes
documentales tienen 96 Ki unidades de texto de presupuesto normal para
peticiones, con límites explícitos de 512 Ki para fuente, 8 Mi para SVG y
16 Mi para el PDF en base64. Los
presupuestos se aplican después de que VS Code deserializa el mensaje y no
convierten al webview en un origen de confianza.

### Secretos y logs

- CLRS Kit no guarda credenciales ni se conecta a servicios remotos.
- Los mensajes públicos se normalizan; los metadatos técnicos seguros van al logger de desarrollo.

---

Las dependencias se documentan en [Entorno y dependencias](../development/environment.md).

