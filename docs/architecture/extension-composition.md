# Composición y ciclo de vida de la extensión

[createExtensionApplication.js](../../extension/composition/createExtensionApplication.js)
conecta las capacidades y publica el objeto de aplicación. Cada capacidad
construye sus adaptadores, registra sus entradas y posee sus recursos. Los
comandos, los menús y las activaciones declarados en el manifiesto conservan
sus identificadores y su orden visual.

## Capacidades y propietarios

| Capacidad | Posee | Recibe de otras capacidades |
|---|---|---|
| [Lenguaje y editor](../../extension/composition/createLanguageCapability.js) | Análisis documental, documento activo, diagnósticos, proveedores y estado de presentación del costo. | Servicios base de compilación y análisis de costo. |
| [Ejecución](../../extension/composition/createExecutionCapability.js) | Servicios de compilación, comandos de código, terminales y trazas, configuración y adaptadores DAP. Registra el CodeLens de costo y los eventos que actualizan sus decoraciones. | Documento activo y presentación del costo del editor. |
| [Testing](../../extension/composition/createTestingCapability.js) | Descubrimiento, observadores, controlador y perfiles, ejecutor y cobertura. La preparación GUI y el proceso de pruebas pasan por la política del Host. | Generador JavaScript, análisis documental y traza de depuración. |
| [Visualización](../../extension/composition/createVisualizationCapability.js) | Comandos y sesiones del diagrama y del informe de complejidad. | Análisis y documento, cobertura de Testing y puertos de ejecución y traza. |
| [BROKER.95](../../extension/composition/createBrokerCapability.js) | Juego, configuración, historial, proveedores, sesión del panel y fuente de los casos del contrato activo. | Puertos de Testing, análisis documental y compilación. Sus almacenes se inyectan por separado. |
| [Inicio y Copilot](../../extension/composition/createOnboardingCapability.js) | Registros del inicio guiado y contextual, plantillas, proyectos e instalación de instrucciones de Copilot CLI. | Configuración y política de confianza del Host. |

[createHostEnvironment.js](../../extension/composition/createHostEnvironment.js)
valida los puertos nativos e inyecta configuración, confianza, presentación,
medición y un contexto público que contiene las rutas de la extensión.
`globalState` y `SecretStorage` se pasan únicamente a la composición interna de
BROKER.95. La capacidad de Testing permite registrar fuentes externas; decide
cómo suscribirlas y proyectarlas sin conocer el juego.

El único import directo de `vscode` permanece en `extension/extension.js`.
Los adaptadores reciben la API por inyección. Las fábricas permiten cambiar
puertos en las pruebas, sin importar VS Code ni ejecutar Node o GTK durante la
composición de una prueba unitaria.

## Activación y cierre

1. La raíz crea el entorno común y conecta las capacidades en el orden de sus
   dependencias. Cada fábrica llama a `host.createScope()` antes de registrar
   usos de VS Code. El ámbito ya pertenece al ciclo de vida de la aplicación
   si un registro posterior falla.
2. Al terminar, la raíz publica un único descartable en
   `context.subscriptions`. La UI del editor y sus comandos quedan disponibles;
   abrir un panel es lo que dispara la carga de su HTML. React mantiene las
   entradas del diagrama, informe y juego como cargas diferidas.
3. La Testing API crea su controlador al encontrar pruebas declarativas o
   casos del contrato activo. BROKER.95 inicia su estado local sólo bajo la
   [política de confianza](../platform/workspace-trust.md). Nada de esto inicia
   un programa CLRS ni consulta un proveedor por el hecho de activar.
4. La desactivación libera los ámbitos en orden inverso. Primero se retiran
   los registros y recursos que consumen otros módulos. Después se retiran
   proveedores, trazas y servicios compartidos. Las tareas pendientes del
   Explorador no reabren suscripciones ni repueblan el árbol tras cerrar.
   BROKER.95 descarta las operaciones en cola de un panel que ya se cerró.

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
