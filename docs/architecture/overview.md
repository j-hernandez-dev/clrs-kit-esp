# Arquitectura y composición

## Visión arquitectónica

CLRS Kit Español contiene cuatro sistemas principales que comparten el modelo del lenguaje, pero conservan responsabilidades independientes:

| Sistema | Responsabilidad principal | Autoridad |
|---|---|---|
| Lenguaje CLRS | Lexer, parser, AST, semántica, transpilación y runtime. | `src/` |
| Integración VS Code | Comandos, proveedores del editor, terminal, diagnósticos y DAP. | `extension/` |
| Herramientas visuales | Diagrama, informe de complejidad y ventana de requisitos. | Host en `extension/`; presentación en `frontend/` |
| Pruebas CLRS | [Biblioteca `clrs.lib.tst`](../testing/library-3.0.md): ejecución aislada de cada caso, panel nativo, depuración y cobertura. | Núcleo en `src/testing/` y `src/runtime/testing/`; Testing API en `extension/testing/` |

```text
Documento .clrs → Extension Host → Frontend del lenguaje → AST validado
                                                               │
   ┌───────────────────────────────────────────────────────────┘
   ├─ Semántica ───────────────── Proveedores nativos de VS Code
   ├─ Transpilación JavaScript ── Runtime Node.js instrumentado
   ├─ Pruebas deterministas ───── Testing API de VS Code
   ├─ Análisis de complejidad ─── Webview de informe
   └─ Modelo de diagrama ──────── Webview de diagrama
```

### Principios estructurales

- **Límites verificables:** los consumidores cruzan hacia el núcleo mediante las [entradas compartidas y de host](module-boundaries.md); el corpus integral comprueba direcciones, ciclos y compatibilidad del navegador.
- **Capacidades del Host:** las operaciones sensibles consultan la [confianza de VS Code](../platform/workspace-trust.md). La política no cambia la semántica CLRS ni concede permisos al Webview.
- **Un frontend compartido:** `src/language/LanguageFrontend.js` es la entrada común para Node.js, VS Code y los consumidores del navegador.
- **AST como frontera estable:** los consumidores operan sobre nodos validados y recorren el árbol mediante visitantes especializados.
- **Composición en los bordes:** [la raíz de la extensión](extension-composition.md) conecta las capacidades. Cada una posee sus adaptadores, registros y recursos.
- **Puertos verificables:** las dependencias externas se validan mediante `src/application/ports/ApplicationPorts.js`.
- **Webview sin autoridad:** la UI solicita acciones y proyecta estado; no decide ediciones, ejecuciones ni acceso a archivos.
- **Resultados conservadores:** el analizador de complejidad distingue demostración exacta, cota, condición, parcialidad y desconocimiento.
- **Errores por audiencia:** el usuario recibe mensajes en español; los detalles de implementación y logs para desarrollo conservan inglés cuando corresponde.

---

## Mapa del repositorio

```text
clrs-kit-esp-gpt/
├── extension/              # Adaptación a VS Code y raíz de composición
├── extension-dist/         # Bundles publicados del Host y del CLI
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
├── README.md               # Manual para usuarios
└── docs/                   # Documentación técnica modular
```

### `src/`

| Carpeta | Contenido |
|---|---|
| `api/` | [Entradas](module-boundaries.md#entradas-por-capacidad) para la extensión (`host/`) y para las vistas (`shared/`). |
| `application/` | Casos de uso, puertos, presentadores y composición reutilizable fuera de VS Code. |
| `ast/` | Nodos, constructores CST→AST, validación, esquemas y `ASTVisitor`. |
| `call-graph/` | Grafo dirigido y sus ciclos, para llamadas y módulos. |
| `compiler/` | Generación JavaScript, artefactos, runtime, emisión, ejecución y exportación de proyectos. |
| `complex/` | Álgebra de costos, CFG/SSA, ciclos, sumatorias, recurrencias, cobertura e informe. |
| `copilot/` | Instalación opcional de las instrucciones de Copilot CLI. |
| `diagram/` | Modelo del diagrama, proyección de la traza y planificación de ediciones. |
| `errors/` | Jerarquía de errores estructurados y formateadores. |
| `icons/` | Figuras de los iconos, generadas desde `resources/icons/source`. |
| `infrastructure/` | Archivos, procesos, npm y preparación de GTK. |
| `language/` | Frontend compartido, enlace de los archivos de un programa, sesión documental, diagnósticos e inteligencia. |
| `lexer/` | Tokens Chevrotain e inserción de indentación. |
| `parser/` | Gramática Chevrotain dividida por construcciones. |
| `performance/` | Medición de cada etapa, sin guardar contenido. |
| `requirements/` | [Requisitos escritos en comentarios](../language/requirements.md): lector, proyecto y enlaces con el código. |
| `runtime/` | Lo que se copia en el programa generado de las bibliotecas gráfica, de [memoria](../memory/library-3.0.md#qué-es-y-cómo-funciona) y de pruebas, y la traza de una ejecución. |
| `semantic/` | Ámbitos, símbolos, bindings, referencias y navegación, y qué tiene cada variable de la memoria en cada punto. |
| `standard-library/` | Catálogo canónico, ayuda, costo, efectos simbólicos y nombres públicos (`LibraryNames.js`). |
| `testing/` | Lectura de las pruebas de un archivo, sus avisos y etiquetas, ejecución en su propio proceso y cobertura. |
| `text/` | Comparación y búsqueda de textos sin mayúsculas ni acentos, y el nombre más parecido a otro. |
| `webview/` | Protocolo entre la extensión y sus vistas, y qué SVG se admite. |

### `extension/`

| Carpeta | Responsabilidad |
|---|---|
| `adapters/` | Documentos, archivos, terminales, trazas y Webviews de VS Code. |
| `commands/` | Registro de comandos y proveedores nativos. Los botones del editor pasan su documento. |
| `composition/` | Construcción completa de la aplicación. |
| `controllers/` | Orquestación de cada capacidad visible. |
| `debug/` | [Depurador](../tooling/debugger.md): adaptador DAP, puntos de interrupción, archivos y variables. |
| `getting-started/` | Definiciones inmutables del proyecto inicial y resolución del inicio contextual. |
| `providers/` | CodeLens, decoraciones, símbolos, inteligencia, tokens y rename. |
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

---

## Activación y composición

La extensión se activa al abrir un archivo CLRS, al usar un comando o al iniciar una sesión de depuración `clrs`. VS Code deduce las dos primeras de `contributes`, así que `activationEvents` sólo declara la última y los archivos de pruebas. El código fuente comienza en [`extension/extension.js`](../../extension/extension.js) y es empaquetado como la entrada pública `extension-dist/extension.js`:

1. recibe `ExtensionContext`;
2. llama a `createExtensionApplication`;
3. conserva una única aplicación activa;
4. libera todos los recursos en `deactivate()`.

[`extension/composition/createExtensionApplication.js`](../../extension/composition/createExtensionApplication.js)
conecta editor, ejecución, pruebas, vistas e inicio mediante
puertos explícitos. Cada módulo registra su propio ámbito de `DisposableStore`;
la raíz libera esos ámbitos en orden inverso. El mapa de propietarios y el
procedimiento de extensión están en [Composición y ciclo de vida](extension-composition.md).

Las implementaciones de dominio no deben importar `vscode`. Si una capacidad requiere el editor, un archivo, una terminal o un Webview, se expone mediante un adaptador en `extension/adapters/`.

El manifiesto también activa la extensión cuando un workspace contiene `*.prueba.clrs`. De este modo el panel Pruebas las muestra sin que el usuario abra antes un archivo.

### Comandos de la extensión

| Comando contribuido | Controlador o registro | Función |
|---|---|---|
| `CLRS.runCode` | `CodeCommands` | Compila y ejecuta el documento. |
| `CLRS.stopCode` | `CodeCommands` | Detiene la ejecución normal activa y limpia sus artefactos temporales. |
| `CLRS.generateCode` | `CodeCommands` | Genera el artefacto JavaScript. |
| `CLRS.toggleCost` | `CodeCommands` | Alterna decoraciones y CodeLens de costo, ocultos al iniciar. |
| `CLRS.toggleInlayHints` | `LanguageIntelligence` | Alterna los Inlay Hints, visibles al iniciar. |
| `CLRS.showComplexityReport` | `ComplexityReportCommands` | Abre el informe por función. |
| `CLRS.showRequirements` | `RequirementCommands` | Abre la [especificación de requisitos](../language/requirements.md#ventana) del proyecto. |
| `CLRS.toggleDiagram` | `DiagramCommands` | Abre o revela el diagrama sincronizado. |
| `CLRS.debugCode` | `DebugCommands` | Inicia una configuración DAP `clrs`. |
| `CLRS.formatDocument` | `LanguageFormatting` | Formatea el documento CLRS activo. |
| `CLRS.openWalkthrough` | `GettingStartedCommands` | Abre el walkthrough nativo de la extensión. |
| `CLRS.createFirstProgram` | `GettingStartedCommands` | Expone **Crear programa CLRS** y abre una plantilla sin guardar. |
| `CLRS.createTestFile` | `GettingStartedCommands` | Expone **Crear archivo de pruebas CLRS** y escribe `nombre.prueba.clrs` junto al programa. |
| `CLRS.createExampleProject` | `GettingStartedCommands` | Expone **Crear proyecto CLRS de CLI** y materializa `programa.clrs` con sus pruebas en una carpeta vacía. |
| `CLRS.createGuiProject` | `GettingStartedCommands` | Expone **Crear proyecto CLRS de GUI** y materializa el ejemplo gráfico con sus pruebas en una carpeta vacía. |
| `CLRS.openContextualStart` | `ContextualStartCommands` | Descubre el contexto local y presenta acciones nativas relevantes. |
| `CLRS.installCopilotCliSupport` | `CopilotCommands` | Instala las [instrucciones de Copilot CLI](../editor/copilot.md). |

`editor/title` muestra, en este orden, los submenús **Crear** y **Ejecutar** y los comandos **Depurar**, **Diagrama de flujo**, **Complejidad algorítmica**, **Requisitos** y **Generar código JavaScript**. Los nombres breves salen de `shortTitle`; la paleta conserva el título completo. El inicio guiado y contextual, el soporte para Copilot CLI, el costo en línea y los Inlay Hints sólo tienen comando. La exportación SVG no tiene comando: se solicita desde el diagramador.

`CLRS.explainCorrection` no se contribuye: lo usa la bombilla del editor.

Lo que muestran u ocultan `CLRS.toggleCost` y `CLRS.toggleInlayHints` vive en `ViewState` y dura la sesión de la ventana.

---

