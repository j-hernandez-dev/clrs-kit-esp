# Inicio guiado y contextual

La experiencia de incorporación utiliza superficies nativas de VS Code y no introduce un Webview adicional.

### Inicio guiado

VS Code abre esta guía al instalar la extensión. Está hecha para que se llegue a ejecutar un programa sin leer nada más:

| Paso | Qué hace su botón | Cuándo se marca |
|---|---|---|
| Instala CLRS SDK | Abre la página de descarga | Cuando se encuentra uno que sirve, lo haya abierto o no el botón |
| Crea un programa | Abre una plantilla al lado | Al crearlo |
| Ejecuta el código | Guarda el programa y lo ejecuta | Cuando el programa empieza. Si falta algo, no |
| Observa el diagrama de flujo | Abre el diagrama | Al abrirlo |
| Depura paso a paso | Empieza a depurar | Cuando la sesión empieza |
| Comprueba el comportamiento | Crea sus pruebas al lado | Al crearlas |

En macOS sólo aparece un paso, **La versión 4 no funciona en macOS**, con el botón para [volver a la 3.0.0](sdk.md#qué-se-dice-cuando-no-se-puede-usar). Si VS Code está conectado a otro equipo, se ven los de siempre, porque ahí es donde se ejecutan los programas.

La guía es `contributes.walkthroughs`, en `package.json`:

- **Los pasos que se marcan solos** usan `onContext`, con dos claves que pone la extensión: `clrs.sdkReady` (`VSCodeSdkHost`) y `clrs.hasRunProgram` (`VSCodeProgramRunner`). El de depurar usa `debugType`, de VS Code. Los demás, `onCommand`.
- **Un botón** es un enlace solo en su línea. Lo que va entre dos comillas invertidas se muestra como código.
- **Nada tapa la guía.** `command:toSide:` abre al lado, pero sólo si la guía ocupa toda la ventana. Cuando ya está a un lado, lo nuevo se abre donde está el último programa (`columnForNewFile`, en `extension/commands/CommandTarget.js`), y al guardar un programa se queda donde estaba.
- **El programa en uso.** Mientras la guía tiene el foco no hay un programa activo, así que los pasos usan [el último que se abrió](../architecture/extension-composition.md#el-programa-en-uso).
- **Sus ilustraciones** son los SVG de `extension/images/screenshots/start/`, que van dentro del VSIX: se ven sin conexión y son las de la versión instalada.

`GettingStartedCommands` registra las acciones auxiliares:

| Comando | Comportamiento |
|---|---|
| `CLRS.openWalkthrough` | Abre `j-hernandez-dev.clrs-kit-esp#clrsGettingStarted`. |
| `CLRS.createFirstProgram` | **Crear programa CLRS** crea un `TextDocument` CLRS sin guardar. |
| `CLRS.createTestFile` | **Crear archivo de pruebas CLRS** escribe `nombre.prueba.clrs` junto al programa y lo abre. |
| `CLRS.createExampleProject` | **Crear proyecto CLRS de CLI** escribe `programa.clrs` y sus pruebas en una carpeta vacía seleccionada explícitamente. |
| `CLRS.createGuiProject` | **Crear proyecto CLRS de GUI** escribe `programa.clrs` con la interfaz gráfica inicial y sus pruebas en una carpeta vacía seleccionada explícitamente. |

El programa inicial queda sin guardar para que el usuario decida su ubicación. Al ejecutarlo o depurarlo, VS Code pide su nombre y deja abierto el archivo guardado. Las pruebas, en cambio, incluyen el programa por su ruta, así que se escriben junto a él (`extension/commands/CreateTestFile.js`):

- El programa es el que está en uso. Sin uno, se toma el único del espacio de trabajo o se pregunta cuál.
- Si el archivo de pruebas ya existe, sólo se abre. Nunca se reemplaza.
- Un programa sin guardar no se puede incluir: se pide guardarlo antes.
- Sin ningún programa, se abre un ejemplo completo sin guardar.
- Escribir exige confianza en el espacio de trabajo, como los proyectos.

Ambos proyectos exigen una carpeta vacía y nunca sobrescriben archivos: materializan únicamente `programa.clrs` y `programa.prueba.clrs`; no generan un README local. Después ofrecen abrir el programa en la ventana vigente o el proyecto completo en otra ventana. El programa CLI y el documento creado por **Crear programa CLRS** contienen sólo `Principal` y el saludo `¡Hola mundo!`; su prueba compara esa salida. El proyecto GUI conserva el ejemplo de ventana, caja, etiqueta, botón y callback, y su prueba comprueba lo que hace el botón.

La definición fuente vive en `extension/getting-started/CLRSExampleProject.js`. `test/testing.start.test.js` ejecuta de verdad las pruebas de los dos proyectos, la que crea el comando, los fragmentos `prueba`, `pruebacasos` y `archivopruebas`, y los ejemplos del README y de Copilot.

### Inicio contextual

`CLRS.openContextualStart` consulta como máximo un programa y un archivo de pruebas del workspace, además del programa en uso. `resolveCLRSContextualStart` clasifica cinco estados inmutables:

| Estado | Acciones principales |
|---|---|
| `empty` | Crear proyecto, crear programa o abrir el walkthrough. |
| `program-available` | Abrir el programa, crear sus pruebas o consultar el recorrido. |
| `program-active` | Ejecutar, diagramar, depurar o abrir/crear pruebas. |
| `tests-active` | Ejecutar o depurar las pruebas, abrir el panel Pruebas o regresar al programa. |
| `tested-project` | Abrir programa, abrir Pruebas o consultar el walkthrough. |

Si no hay un [CLRS SDK](sdk.md) que sirva, lo primero de la lista es arreglarlo, sea cual sea el estado.

La clasificación es neutral y se prueba sin VS Code en `test/getting.started.context.test.js`. `ContextualStartCommands` adapta el resultado a `showQuickPick`, abre únicamente el documento seleccionado o ejecuta el comando elegido. No modifica el progreso de la guía, no almacena telemetría y no escribe archivos por sí mismo.

---

