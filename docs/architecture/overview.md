# Arquitectura

CLRS Kit Español es la extensión de VS Code para CLRS. No lee ni ejecuta los programas por su cuenta: eso lo hace [CLRS SDK](sdk.md), que cada persona
instala aparte. La extensión lo lleva al editor y añade lo que se ve: los diagramas, el análisis de complejidad, los requisitos y el panel de
pruebas.

| Parte | Qué hace | Dónde está |
|---|---|---|
| Lenguaje | Lee, comprueba, ejecuta y depura los programas | [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/README.md) |
| Integración con VS Code | Comandos, terminal, ayudas del editor, errores y sesiones de depuración | `extension/` |
| Cálculo | El modelo del diagrama, el costo de cada función y los requisitos | `src/` |
| Vistas | El diagrama, el informe de complejidad y la especificación de requisitos | `frontend/` |

```text
Documento .clrs → Extension Host ⇄ CLRS SDK
                        │
                        ├─ Ayudas del editor, errores, ejecución, depuración y pruebas: del SDK
                        ├─ Árbol del programa ── Análisis de complejidad ── Webview de informe
                        │                     └─ Modelo de diagrama ────── Webview de diagrama
                        └─ Comentarios ───────── Requisitos ────────────── Webview de requisitos
```

## Principios

- **Límites verificables:** los consumidores cruzan hacia el núcleo mediante las [entradas compartidas y de host](boundaries.md); el corpus integral comprueba direcciones, ciclos y compatibilidad del navegador.
- **Capacidades del Host:** las operaciones sensibles consultan la [confianza de VS Code](security.md). La política no cambia la semántica CLRS ni concede permisos al Webview.
- **Un solo lector:** los programas los lee CLRS SDK. La extensión no tiene otra gramática.
- **El árbol es la frontera:** quienes calculan o dibujan parten de él y lo recorren mediante visitantes especializados.
- **Composición en los bordes:** [la raíz de la extensión](composition.md) conecta las capacidades. Cada una posee sus adaptadores, registros y recursos.
- **Puertos verificables:** las dependencias externas se validan mediante `src/application/ports/ApplicationPorts.js`.
- **Webview sin autoridad:** la UI solicita acciones y proyecta estado; no decide ediciones, ejecuciones ni acceso a archivos.
- **Resultados conservadores:** el analizador de complejidad distingue demostración exacta, cota, condición, parcialidad y desconocimiento.
- **Errores por audiencia:** el usuario recibe mensajes en español; los detalles de implementación y logs para desarrollo conservan inglés cuando corresponde.

## El proyecto

CLRS está repartido en cuatro repositorios:

| Repositorio | Qué es |
|---|---|
| [clrs-sdk](https://github.com/j-hernandez-dev/clrs-sdk) | El compilador, la máquina virtual, las bibliotecas y la orden `clrs`, en Rust |
| **clrs-kit-esp** | Éste: la extensión para Visual Studio Code |
| [clrs-website](https://github.com/j-hernandez-dev/clrs-website) | El sitio, [clrs-lang.org](https://clrs-lang.org) |
| [clrs-website-api](https://github.com/j-hernandez-dev/clrs-website-api) | El servidor del sitio, que todavía no está empezado |

## Mapa del repositorio

```text
clrs-kit-esp/
├── extension/              # Adaptación a VS Code y raíz de composición
├── extension-dist/         # Bundle publicado de la extensión
├── frontend/               # Aplicación Vite/React para los tres Webviews
│   ├── src/
│   └── dist/               # Build publicado dentro del VSIX
├── src/                    # Dominio y lógica independiente de VS Code
├── resources/icons/        # Banco de iconos de toda la extensión
├── copilot/                # Instrucciones de CLRS para Copilot
├── test/                   # Pruebas unitarias, corpus y Extension Host
├── scripts/                # Empaquetado, ensayos opcionales, informes y mediciones
├── package.json            # Manifiesto de la extensión, comandos y archivos del VSIX
├── .vscode-test.mjs        # Configuración de pruebas reales en VS Code
├── README.md               # Presentación para usuarios
└── docs/                   # Esta documentación
```

### `src/`

| Carpeta | Contenido |
|---|---|
| `api/` | [Entradas](boundaries.md#entradas-por-capacidad) para la extensión (`host/`) y para las vistas (`shared/`). |
| `application/` | Puertos y resultados. |
| `ast/` | Los tipos de nodo del árbol que da el SDK, y cómo se recorre. |
| `call-graph/` | Grafo dirigido y sus ciclos, para llamadas y módulos. |
| `complex/` | Álgebra de costos, CFG/SSA, ciclos, sumatorias, recurrencias, cobertura e informe. |
| `copilot/` | Instalación opcional de las instrucciones de Copilot CLI. |
| `diagram/` | Modelo del diagrama, proyección de la traza y planificación de ediciones. |
| `errors/` | Jerarquía de errores estructurados y formateadores. |
| `icons/` | Figuras de los iconos, generadas desde `resources/icons/source`. |
| `infrastructure/` | Archivos del disco. |
| `language/` | Lo que dice el SDK de cada documento, los archivos de un programa, los comentarios y el enlace de métodos. |
| `requirements/` | [Requisitos escritos en comentarios](../tools/requirements.md): lector, proyecto y enlaces con el código. |
| `runtime/` | Los pasos de una ejecución y qué se mide al probar. |
| `semantic/` | A qué se refiere cada nombre y qué valores puede tener cada expresión, para el análisis de costo. |
| `standard-library/` | Nombres públicos, parámetros, costo y efectos simbólicos de las funciones de biblioteca. |
| `testing/` | Los pasos y la cobertura de las pruebas. |
| `text/` | Comparación y búsqueda de textos sin mayúsculas ni acentos, y el nombre más parecido a otro. |
| `webview/` | Protocolo entre la extensión y sus vistas, y qué SVG se admite. |

### `extension/`

| Carpeta | Responsabilidad |
|---|---|
| `adapters/` | Documentos, archivos, terminales, trazas y Webviews de VS Code. |
| `commands/` | Registro de comandos y proveedores nativos. Los botones del editor pasan su documento. |
| `composition/` | Construcción completa de la aplicación. |
| `controllers/` | Orquestación de cada capacidad visible. |
| `debug/` | Cómo empieza una sesión de [depuración](../tools/debugger.md). |
| `getting-started/` | Definiciones inmutables del proyecto inicial y resolución del inicio contextual. |
| `language/`, `sdk/` | La [conversación con CLRS SDK](sdk.md) y las ayudas del editor. |
| `providers/` | CodeLens y decoraciones del costo, y ayuda de los requisitos. |
| `testing/` | Panel de pruebas: árbol, perfiles Ejecutar, Depurar y Cobertura, y lo que muestra el diagrama. |
| `syntaxes/`, `snippets/`, `language-config/` | Integración declarativa del lenguaje. |

### `frontend/src/`

| Carpeta | Responsabilidad |
|---|---|
| `scene/`, `layout/` | Escena del diagrama, medidas, figuras, puertos y distribución. |
| `renderer/`, `themes/`, `presentation/` | Dibujo SVG, exportación, temas y estados visuales. |
| `navigation/`, `interaction/`, `execution/` | Zoom, minimapa, selección y reproducción de trazas. |
| `preview/`, `editor/`, `includes/` | Pantalla del diagrama, sus formularios y el panel de inclusiones. |
| `controls/`, `icons/`, `hooks/`, `state/` | Controles, iconos y estado que comparten las vistas. |
| `report/`, `math/` | Informe de complejidad, con sus fórmulas y su grafo de llamadas. |
| `requirements/` | Ventana de la especificación de requisitos. |
| `pdf/` | Generador de los PDF del informe y de los requisitos. |
| `extension/` | Comunicación de cada vista con el Extension Host. |

## Activación y composición

La extensión se activa al abrir un archivo CLRS, al usar un comando, al abrir su inicio guiado o al iniciar una sesión de depuración `clrs`. VS Code deduce las tres primeras de `contributes`, así que `activationEvents` sólo declara la última y los archivos de pruebas. El código fuente comienza en [`extension/extension.js`](../../extension/extension.js) y es empaquetado como la entrada pública `extension-dist/extension.js`:

1. recibe `ExtensionContext`;
2. llama a `createExtensionApplication`;
3. conserva una única aplicación activa;
4. libera todos los recursos en `deactivate()`.

[`extension/composition/createExtensionApplication.js`](../../extension/composition/createExtensionApplication.js)
conecta editor, ejecución, pruebas, vistas e inicio mediante
puertos explícitos. Cada módulo registra su propio ámbito de `DisposableStore`;
la raíz libera esos ámbitos en orden inverso. El mapa de propietarios y el
procedimiento de extensión están en [Composición y ciclo de vida](composition.md).

Las implementaciones de dominio no deben importar `vscode`. Si una capacidad requiere el editor, un archivo, una terminal o un Webview, se expone mediante un adaptador en `extension/adapters/`.

El manifiesto también activa la extensión cuando un workspace contiene `*.prueba.clrs`. De este modo el panel Pruebas las muestra sin que el usuario abra antes un archivo.

### Comandos de la extensión

| Comando contribuido | Controlador o registro | Función |
|---|---|---|
| `CLRS.runCode` | `CodeCommands` | Ejecuta el documento con [CLRS SDK](sdk.md). |
| `CLRS.stopCode` | `CodeCommands` | Detiene el programa que se está ejecutando. |
| `CLRS.testCode` | `CodeCommands` | Abre el explorador de pruebas de VS Code. |
| `CLRS.compileCode`, `CLRS.exportCode` | `CodeCommands` | [Crean el archivo compilado o el ejecutable](sdk.md#generar-archivos) junto al programa. |
| `CLRS.toggleCost` | `CodeCommands` | Alterna decoraciones y CodeLens de costo, ocultos al iniciar. |
| `CLRS.toggleInlayHints` | `LanguageCommands` | Alterna los Inlay Hints, visibles al iniciar. |
| `CLRS.showComplexityReport` | `ComplexityReportCommands` | Abre el informe por función. |
| `CLRS.showRequirements` | `RequirementCommands` | Abre la [especificación de requisitos](../tools/requirements.md#ventana) del proyecto. |
| `CLRS.toggleDiagram` | `DiagramCommands` | Abre o revela el diagrama sincronizado. |
| `CLRS.debugCode` | `DebugCommands` | Inicia una configuración DAP `clrs`. |
| `CLRS.formatDocument` | `LanguageCommands` | Formatea el documento CLRS activo. |
| `CLRS.openWalkthrough` | `GettingStartedCommands` | Abre el walkthrough nativo de la extensión. |
| `CLRS.createFirstProgram` | `GettingStartedCommands` | Expone **Crear programa** y abre una plantilla sin guardar. |
| `CLRS.createTestFile` | `GettingStartedCommands` | Expone **Crear prueba**, escribe `nombre.prueba.clrs` junto al programa y abre el explorador de pruebas. |
| `CLRS.createExampleProject` | `GettingStartedCommands` | Expone **Crear proyecto CLI** y materializa `programa.clrs` con sus pruebas en una carpeta vacía. |
| `CLRS.createGuiProject` | `GettingStartedCommands` | Expone **Crear proyecto GUI** y materializa el ejemplo gráfico con sus pruebas en una carpeta vacía. |
| `CLRS.downloadSdk` | `SdkCommands` | Abre la página de descarga de [CLRS SDK](sdk.md#qué-se-dice-cuando-no-se-puede-usar). |
| `CLRS.chooseSdkFolder` | `SdkCommands` | Pregunta en qué carpeta está CLRS SDK y la guarda si sirve. |
| `CLRS.openContextualStart` | `ContextualStartCommands` | Descubre el contexto local y presenta acciones nativas relevantes. |
| `CLRS.installCopilotCliSupport` | `CopilotCommands` | Instala las [instrucciones de Copilot CLI](../tools/copilot.md). |

Todos llevan `"category": "CLRS"` y su título no la repite: en la paleta, VS Code los muestra como **CLRS: Depurar algoritmo**.

`editor/title` muestra cinco submenús, en este orden: **Crear**, **Ejecutar**, **Herramientas**, **Visualización** y **Generar**. Los de CLRS SDK, los dos inicios y el soporte para Copilot CLI sólo tienen comando, y **Formatear documento** está además en el menú del clic derecho. La exportación SVG no tiene comando: se solicita desde el diagramador.

`CLRS.explainCorrection` no se contribuye: lo usa la bombilla del editor.

Lo que muestran u ocultan `CLRS.toggleCost` y `CLRS.toggleInlayHints` vive en `ViewState` y dura la sesión de la ventana.
