# Confianza y capacidades de CLRS Kit

CLRS Kit declara soporte **limitado** para el
[modo restringido de VS Code](https://code.visualstudio.com/api/extension-guides/workspace-trust).
El Extension Host decide según el valor actual de `vscode.workspace.isTrusted`.
El contenido de un documento, de una suite o de un mensaje de Webview no puede
declarar el espacio como confiable. Si no hay una decisión afirmativa de VS Code,
la acción sensible se rechaza con `CLRS_WORKSPACE_TRUST_REQUIRED`.

## Qué funciona en modo restringido

| Operación | Política y punto de control |
|---|---|
| Resaltado, análisis, diagnósticos, autocompletado, formato y correcciones | Disponibles. Las ediciones nativas del editor y el guardado manual se mantienen bajo el control del usuario. |
| Diagrama, navegación e informe de complejidad | Disponibles para consultar. El Host verifica por separado las solicitudes del diagrama para ejecutar, editar, guardar y exportar SVG, incluso si vienen de un panel que ya estaba abierto. |
| Plantillas sin guardar y descubrimiento de suites declarativas | Disponibles. Detectar y presentar una prueba no ejecuta código CLRS. |
| Ejecución y depuración | Requieren confianza. Se verifica antes de guardar el programa, iniciar la terminal o lanzar el DAP. F5 y `launch.json` pasan por el proveedor de configuración y el lanzador DAP. Detener y cancelar siguen disponibles. |
| Perfiles Ejecutar, Cobertura y Depurar de Testing | Requieren confianza. Un perfil restringido marca los casos seleccionados con un mensaje y no inicia el ejecutor. El puerto de procesos vuelve a comprobar la confianza. |
| Preparar la GUI | Requiere confianza. Las ejecuciones del CLI lanzadas desde la extensión están protegidas antes del inicio; las pruebas que preparan el runtime gráfico también pasan por un puerto protegido. Abrir un archivo CLRS con código GUI no activa npm ni GTK. |
| Crear proyectos CLI/GUI, exportar JavaScript o SVG e instalar instrucciones de Copilot CLI | Requieren confianza antes de abrir diálogos de destino, iniciar la generación, escribir archivos o tocar la configuración personal. La confirmación para instalar instrucciones sigue siendo independiente de la confianza. |
| BROKER.95, operaciones del juego y llamadas a proveedores | Requieren confianza. La activación restringida no inicia la partida persistida, la conversación, la configuración ni la lectura de credenciales. Al conceder confianza se inicializa el estado local. El controlador comprueba la autorización de cada solicitud de panel y los puertos comprueban las llamadas al proveedor, incluidas las pruebas de conexión y las sondas locales. |

Las restricciones de la paleta y los menús sólo sirven para comunicar la
disponibilidad. El control efectivo lo realiza el Host con
[WorkspaceCapabilities](../../extension/security/WorkspaceCapabilities.js),
también ante invocaciones directas por comandos, DAP, Testing y Webviews.
Las operaciones iniciadas de forma explícita pueden pedir consentimiento
adicional. Otorgar confianza no envía código a un proveedor. BROKER.95 sólo lo
envía como parte de operaciones que lo requieren y mantiene la selección del
proveedor y sus credenciales separadas del Webview.

## Qué aislamiento ofrece

Workspace Trust controla qué acciones inicia **CLRS Kit en VS Code**. No es
un sandbox para el programa, una auditoría de cada `.clrs` ni una frontera
frente a otras extensiones. Las instrucciones estáticas de CLRS para Copilot
Chat siguen siendo pasivas; esta política no controla a Copilot ni a otras
herramientas.

El CLI invocado desde una terminal y el JavaScript o los ejecutables ya
exportados se ejecutan bajo la autoridad de quien los inicia. No consultan la
confianza del editor. El proceso Node lanzado en un espacio confiable conserva
los permisos de la cuenta. La separación de procesos, el filtrado de entorno
en las pruebas, sus presupuestos y la limpieza de temporales no restringen
por sí mismos los accesos del programa al sistema de archivos o a la red.
Tampoco revocan retroactivamente una operación que ya comenzó. Para ejecutar
código no confiable se necesita un aislamiento externo que limite los permisos,
los archivos accesibles, la red, los procesos y los recursos.

### Compatibilidad de globales

[StandardSymbols.js](../../src/semantic/StandardSymbols.js) sigue siendo el
inventario canónico de globales JavaScript y Node admitidos por el analizador.
La captura de contratos 2.0.4 fija el inventario completo y el corpus real del
CLI comprueba el uso de `Number`, `process`, `Buffer` y `globalThis`.
Se conservan estos nombres y el resto del inventario en esta fase. Quitar
nombres como `process` o `Function` de una lista podría romper programas
compatibles sin crear un límite de permisos confiable.

## Reproducción

```sh
npm run test:trust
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
