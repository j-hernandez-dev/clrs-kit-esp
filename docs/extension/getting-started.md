# Inicio guiado y contextual

La experiencia de incorporación utiliza superficies nativas de VS Code y no introduce un Webview adicional.

### Walkthrough

`package.json` contribuye `clrsGettingStarted` mediante `contributes.walkthroughs`. Sus cinco pasos enlazan comandos existentes para crear un programa, ejecutar, abrir el diagrama, depurar y crear sus pruebas. Cada paso declara un `completionEvent` basado en el comando correspondiente. Sus ilustraciones son los SVG de `extension/images/screenshots/start/`, que van dentro del VSIX: se ven sin conexión y son las de la versión instalada. El recorrido no conserva estado persistente propio.

Mientras el recorrido ocupa el editor no hay un programa activo, así que los pasos usan [el último que se abrió](../architecture/extension-composition.md#el-programa-en-uso). En las descripciones, VS Code muestra como código lo que va entre dos comillas invertidas.

Las versiones hasta la 2.2.0 piden esas mismas ilustraciones a la rama `main` de GitHub, y también `start-broker95.png`. Por eso no se mueven ni se borran mientras alguien las use.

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

La clasificación es neutral y se prueba sin VS Code en `test/getting.started.context.test.js`. `ContextualStartCommands` adapta el resultado a `showQuickPick`, abre únicamente el documento seleccionado o ejecuta el comando elegido. No muestra avisos de inicio automáticos, no modifica progreso, no almacena telemetría y no escribe archivos por sí mismo.

---

