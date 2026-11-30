# Seguridad

La GUI carga y valida el addon nativo únicamente en procesos Node hijos.
El aprovisionamiento modifica npm privado, nunca paquetes nativos del SO.
Las fronteras de entorno, reparación y aislamiento se mantienen en el
[pipeline GUI](../gui/runtime-pipeline.md). Los callbacks sólo reciben
valores CLRS; no se expone reflexión libre sobre objetos GTK.

La [política de confianza y capacidades](workspace-trust.md) define qué
puede iniciarse en modo restringido y qué permisos conserva un programa
ejecutado. No inicia ejecución, escrituras ni conexiones de BROKER.95 por
el simple hecho de abrir un workspace restringido.

### Webviews

Los tres paneles deshabilitan los URI de comandos y no declaran port mapping.
Sus recursos locales se limitan a `frontend/dist`. La CSP de denegación por
defecto se declara antes de los recursos e impide frames, workers, objetos,
formularios y media. Scripts, hojas de estilo y fuentes se cargan únicamente
desde el origen de recursos de la vista. Se permiten los atributos de estilo
que necesitan React, Mermaid y KaTeX, sin permitir scripts inline.

El informe y BROKER.95 no admiten conexiones ni imágenes de red. El diagrama
permite conexiones al origen de recursos y las imágenes locales `data:` y
`blob:`. La [guía oficial de webviews](https://code.visualstudio.com/api/extension-guides/webview#security)
describe las medidas de defensa en profundidad del contenedor.

[Mermaid usa nivel `strict`](https://mermaid.js.org/config/schema-docs/config-properties-securitylevel.html).
Las etiquetas CLRS se entregan como texto, no como directivas o fórmulas
Mermaid; el SVG se analiza en un template inerte y se filtra antes de entrar al
DOM. El HTML permitido en etiquetas es únicamente estructural.
[KaTeX](https://katex.org/docs/options.html) usa `trust: false` fijo, con un
máximo de 8 192 unidades de texto, 300 expansiones y `maxSize: 24`.

El SVG guardado no hereda la CSP de VS Code. El Host lo analiza como XML
estricto, limita el tamaño y sólo acepta geometría, texto, estilos de
presentación y referencias locales de SVG. No admite HTML, enlaces,
scripts, eventos, imágenes, DTD, instrucciones de procesamiento ni CSS que
cargue recursos. La captura conserva la geometría previa al zoom y convierte
las etiquetas HTML a texto SVG autónomo.

### Protocolo

El [contrato Host ↔ Webviews](../webviews/frontend.md#protocolo-y-sesión)
vincula acciones al panel real, documento y revisión. El adaptador limita a
240 mensajes entrantes por panel cada 10 s (incluidos los inválidos) y 12
solicitudes concurrentes por panel documental. La validación acota profundidad,
elementos y texto sin volver a serializar datos no confiables. Los mensajes
documentales tienen 96 Ki unidades de texto de presupuesto normal para
peticiones, con límites explícitos de 512 Ki para fuente y 8 Mi para SVG. Los
presupuestos se aplican después de que VS Code deserializa el mensaje y no
convierten al webview en un origen de confianza.

`BrokerProtocolCodec` valida envelopes y payloads exactos. `BrokerWebviewRequestGuard` añade:

- protección contra replay;
- máximo de 8 solicitudes simultáneas;
- memoria acotada de 512 IDs;
- límite de 120 solicitudes por ventana de 10 segundos.

`BrokerOperationCoordinator` agrega single-flight, exclusión por recurso e idempotencia acotada mediante fingerprints SHA-256 que no retienen el contenido original.

### Secretos y logs

- Las credenciales guardadas no regresan al Webview: el Host sólo proyecta su presencia. El formulario envía el nuevo valor al Host únicamente para guardarlo o eliminarlo y limpia su borrador cuando cambia el proveedor.
- Las claves se aíslan por proveedor.
- Los adaptadores no deben registrar bodies remotos ni credenciales.
- Los mensajes públicos se normalizan; los metadatos técnicos seguros van al logger de desarrollo.
- Las claves se envían exclusivamente al endpoint del proveedor seleccionado para autenticar la petición. Con un proveedor remoto, las consultas y el contexto CLRS necesario también abandonan el equipo; el almacenamiento seguro local de la credencial no implica procesamiento local de la consulta ni controla la retención del servicio remoto.

---

Las dependencias se documentan en [Entorno y dependencias](../development/environment.md).

