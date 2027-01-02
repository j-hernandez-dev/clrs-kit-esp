# Seguridad

Qué puede hacer la extensión en cada espacio de trabajo, cómo se protegen sus vistas y qué guarda. Abrir una carpeta nunca ejecuta ni escribe
nada.

## Confianza en el espacio de trabajo

CLRS Kit Español declara soporte **limitado** para el
[modo restringido de VS Code](https://code.visualstudio.com/api/extension-guides/workspace-trust).
El Extension Host decide según el valor actual de `vscode.workspace.isTrusted`.
El contenido de un documento, de una prueba o de un mensaje de Webview no puede
declarar el espacio como confiable. Si no hay una decisión afirmativa de VS Code,
la acción sensible se rechaza con `CLRS_WORKSPACE_TRUST_REQUIRED`.

### Qué funciona en modo restringido

| Operación | Política y punto de control |
|---|---|
| Resaltado, análisis, diagnósticos, autocompletado, formato y correcciones | Disponibles. Las ediciones nativas del editor y el guardado manual se mantienen bajo el control del usuario. Las da [CLRS SDK](sdk.md), que es del equipo y no del proyecto. Analizar un archivo con `incluir` lee los `.clrs` que indica su cabecera, también fuera del espacio de trabajo; no los ejecuta ni los modifica. |
| Diagrama, navegación e informe de complejidad | Disponibles para consultar. El Host verifica por separado las solicitudes del diagrama para ejecutar, editar, agregar o quitar archivos incluidos, guardar y exportar SVG, y la solicitud del informe para exportar un PDF, incluso si vienen de un panel que ya estaba abierto. |
| Plantillas sin guardar y lista de pruebas | Disponibles. Detectar y presentar una prueba no ejecuta código CLRS. |
| Ejecución y depuración | Requieren confianza. Se verifica antes de guardar el programa, iniciar la terminal o abrir la sesión. F5 y `launch.json` pasan por el proveedor de configuración. Detener y cancelar siguen disponibles. |
| Perfiles Ejecutar, Cobertura y Depurar de Testing | Requieren confianza. Un perfil restringido marca los casos seleccionados con un mensaje y no inicia el ejecutor. La confianza se comprueba otra vez justo antes de ejecutar. |
| Crear proyectos CLI/GUI, exportar SVG o PDF e instalar instrucciones de Copilot CLI | Requieren confianza antes de abrir diálogos de destino, escribir archivos o tocar la configuración personal. La confirmación para instalar instrucciones sigue siendo independiente de la confianza. |

Las restricciones de la paleta y los menús sólo sirven para comunicar la
disponibilidad. El control efectivo lo realiza el Host con
[WorkspaceCapabilities](../../extension/security/WorkspaceCapabilities.js),
también ante invocaciones directas por comandos, DAP, Testing y Webviews.
Las operaciones iniciadas de forma explícita pueden pedir consentimiento
adicional. Otorgar confianza no envía código a ningún servicio remoto.

### Qué aislamiento ofrece

Workspace Trust controla qué acciones inicia **CLRS Kit Español en VS Code**. No es
un sandbox para el programa, una auditoría de cada `.clrs` ni una frontera
frente a otras extensiones. Las instrucciones estáticas de CLRS para Copilot
Chat siguen siendo pasivas; esta política no controla a Copilot ni a otras
herramientas.

`clrs`, invocado desde una terminal, y los ejecutables que exporta se ejecutan bajo la autoridad de quien los inicia. No consultan la
confianza del editor. Un programa que se ejecuta en un espacio confiable conserva
los permisos de la cuenta. Los límites de las pruebas no restringen
por sí mismos los accesos del programa al sistema de archivos o a la red.
Tampoco revocan retroactivamente una operación que ya comenzó. Para ejecutar
código no confiable se necesita un aislamiento externo que limite los permisos,
los archivos accesibles, la red, los procesos y los recursos.

### Comprobarlo

```sh
node --test test/workspace.capabilities.test.js
npm run build
npm run test:extension:trust
```

El cierre integral ejecuta las suites unitarias y las pruebas de ambos modos.
Ambas sesiones de VS Code usan perfiles desechables para no heredar estado
de otras pruebas. La prueba restringida también usa un proyecto temporal y
arranca sin `--disable-workspace-trust`. Falla si
`workspace.isTrusted` no es `false` o si las acciones protegidas guardan,
crean o ejecutan. Usa VS Code local cuando está disponible; en otros casos
usa la instalación de pruebas de `@vscode/test-electron`.

## Webviews

Las tres vistas deshabilitan los URI de comandos y no declaran port mapping.
Sus recursos locales se limitan a `frontend/dist`. La CSP de denegación por
defecto se declara antes de los recursos e impide frames, workers, objetos,
formularios y media. Scripts, hojas de estilo y fuentes se cargan únicamente
desde el origen de recursos de la vista. Ningún panel admite conexiones,
imágenes de otro origen, `data:` o `blob:`, ni scripts inline. Sólo el informe
admite atributos de estilo, que KaTeX necesita para sus fórmulas. La [guía oficial de webviews](https://code.visualstudio.com/api/extension-guides/webview#security)
describe las medidas de defensa en profundidad del contenedor.

El [diagrama](../tools/diagram-engine.md#dibujo) crea sus elementos SVG
uno a uno. El texto del programa sólo llega a `textContent`: nunca forma
nombres, atributos, estilos ni selectores, y no se interpreta HTML.
[KaTeX](https://katex.org/docs/options.html) usa `trust: false` fijo, con un
máximo de 8 192 unidades de texto, 300 expansiones y `maxSize: 24`.

El SVG guardado no hereda la CSP de VS Code. El Host lo analiza como XML
estricto, limita el tamaño y sólo acepta los elementos y atributos que escribe
el dibujo: geometría, texto, colores y puntas de flecha del propio archivo. No
admite HTML, hojas ni atributos de estilo, enlaces, scripts, eventos, imágenes,
DTD ni instrucciones de procesamiento.

El PDF se escribe con un generador propio, sin dependencias ni
conexiones. [GeneratedPdf](../../extension/security/GeneratedPdf.js) comprueba en el
Host la codificación, el tamaño, el encabezado y el cierre del archivo, y
rechaza los nombres de acciones, scripts, formularios y adjuntos.

## Protocolo

El [contrato Host ↔ Webviews](webviews.md#protocolo-y-sesión)
vincula acciones al panel real, documento y revisión. El adaptador limita a
240 mensajes entrantes por panel cada 10 s (incluidos los inválidos) y 12
solicitudes concurrentes por panel documental. La validación acota profundidad,
elementos y texto sin volver a serializar datos no confiables. Los mensajes
documentales tienen 96 Ki unidades de texto de presupuesto normal para
peticiones, con límites explícitos de 512 Ki para fuente, 8 Mi para SVG y
16 Mi para el PDF en base64. Los
presupuestos se aplican después de que VS Code deserializa el mensaje y no
convierten al webview en un origen de confianza.

## Secretos y logs

- CLRS Kit Español no guarda credenciales ni se conecta a servicios remotos.
- Los mensajes públicos se normalizan; los metadatos técnicos seguros van al logger de desarrollo.

## Lo que se guarda

CLRS Kit Español no guarda datos propios en el perfil de VS Code: no usa `ExtensionContext.globalState`, `workspaceState` ni `SecretStorage`. Lo que persiste son archivos del usuario, que el usuario elige y guarda: programas `.clrs`, sus pruebas `.prueba.clrs`, diagramas SVG, informes PDF y, si se solicita, las instrucciones personales de Copilot CLI.
