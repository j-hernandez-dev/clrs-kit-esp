# Composición y ciclo de vida de la extensión

[createExtensionApplication.js](../../extension/composition/createExtensionApplication.js)
conecta las capacidades y publica el objeto de aplicación. Cada capacidad
construye sus adaptadores, registra sus entradas y posee sus recursos. Los
comandos, los menús y las activaciones declarados en el manifiesto conservan
sus identificadores y su orden visual.

## Capacidades y propietarios

| Capacidad | Posee | Recibe de otras capacidades |
|---|---|---|
| [CLRS SDK](../../extension/composition/createSdk.js) | Dónde está el [SDK instalado](../extension/sdk.md) y qué se dice si falta. | |
| [Lenguaje y editor](../../extension/composition/createLanguageCapability.js) | Las ayudas de `clrs lsp`, la lectura de los programas, su análisis documental, el documento activo y la presentación del costo. | CLRS SDK y el análisis de costos. |
| [Requisitos](../../extension/composition/createRequirementsCapability.js) | [Proyectos de requisitos](../language/requirements.md), sus avisos y la ayuda para escribirlos. | Resolutor de archivos fuente y la lectura de los programas, para saber de qué función es cada enlace. |
| [Ejecución](../../extension/composition/createExecutionCapability.js) | Comandos de código, la terminal de cada programa y sus pasos, y la configuración de las sesiones de depuración. Registra el CodeLens de costo y los eventos que actualizan sus decoraciones. | CLRS SDK, documento activo y presentación del costo del editor. |
| [Testing](../../extension/composition/createTestingCapability.js) | El árbol de los archivos `.prueba.clrs`, los perfiles Ejecutar, Depurar y Cobertura, y la última cobertura y los últimos resultados de cada archivo. | CLRS SDK, las ayudas del editor, que dicen qué pruebas hay, y la traza de ▶, por la que llegan sus resultados. |
| [Visualización](../../extension/composition/createVisualizationCapability.js) | Comandos y sesiones del diagrama y del informe de complejidad. | Análisis y documento, cobertura y resultados de Testing, y puertos de ejecución y traza. |
| [Inicio y Copilot](../../extension/composition/createOnboardingCapability.js) | Registros del inicio guiado y contextual, plantillas, proyectos e instalación de instrucciones de Copilot CLI. | Programa en uso del editor. |

[createHostEnvironment.js](../../extension/composition/createHostEnvironment.js)
valida los puertos nativos e inyecta configuración, confianza, presentación,
medición y un contexto público que contiene las rutas de la extensión. CLRS Kit
no usa `globalState` ni `SecretStorage`.

El único import directo de `vscode` permanece en `extension/extension.js`.
Los adaptadores reciben la API por inyección. Una prueba compone la extensión
completa con un doble de VS Code y sólo sustituye lo que no puede usar de verdad:
los archivos, las páginas de las vistas y los procesos.

## El programa en uso

Todo comando actúa sobre un documento, y
[VSCodeClrsDocumentResolver](../../extension/adapters/VSCodeClrsDocumentResolver.js) decide cuál:

1. El del botón que se pulsó. VS Code lo pasa al comando, y puede no ser el activo si hay varios
   grupos de editores.
2. El del editor activo.
3. El último que se usó, si el foco está donde no hay un programa: el inicio guiado, una ventana de
   CLRS o el panel **Salida**, que para VS Code también es un editor de texto. Al pasar a otro
   archivo se olvida.

Ejecutar, exportar y abrir el diagrama o el informe admiten además un archivo activo con otra
extensión. [EditorDocument](../../extension/adapters/EditorDocument.js) lo guarda antes de
ejecutarlo: un documento nuevo pide su nombre, sigue abierto y es el que se ejecuta.

## Activación y cierre

1. La raíz crea el entorno común y conecta las capacidades en el orden de sus
   dependencias. Cada fábrica llama a `host.createScope()` antes de registrar
   usos de VS Code. El ámbito ya pertenece al ciclo de vida de la aplicación
   si un registro posterior falla.
2. Al terminar, la raíz publica un único descartable en
   `context.subscriptions`. La UI del editor y sus comandos quedan disponibles;
   abrir un panel es lo que carga su HTML, y cada vista descarga sólo su parte.
3. El panel Pruebas aparece al encontrar la primera prueba. Activar la
   extensión nunca inicia un programa.
4. La desactivación libera los ámbitos en orden inverso. Primero se retiran
   los registros y recursos que consumen otros módulos. Después se retiran
   proveedores, trazas y servicios compartidos. Las tareas pendientes del
   Explorador no reabren suscripciones ni repueblan el árbol tras cerrar.

[DisposableStore](../../extension/application/DisposableStore.js) retira
cada recurso una vez dentro de su ámbito y continúa con los demás si uno
falla. Una activación interrumpida libera lo ya adquirido y conserva el error
original. Los grupos que se construyen antes de entregar su suscripción a un
ámbito, como los observadores de archivos, limpian también sus adquisiciones
parciales.

## Añadir una capacidad

Crea una fábrica de composición con un ámbito propio. Pide desde la raíz
los puertos que necesita y devuelve sólo los servicios que otros módulos
deban consumir. Cada registro se adopta al crearse, antes de solicitar el
siguiente. Conserva los objetos que realmente son compartidos en su ámbito
dueño y evita que dos módulos registren su disposición. Las reglas de
[dependencias](module-boundaries.md) siguen aplicándose a todas las fábricas.

Para verificar el ciclo de vida de forma enfocada:

```sh
node --test test/application.composition.test.js test/extension.lifecycle.test.js test/lazy.loading.test.js
```

`npm run release:check` ejecuta también las pruebas nativas de activación,
registros y desactivación, además de la prueba real en modo restringido.
