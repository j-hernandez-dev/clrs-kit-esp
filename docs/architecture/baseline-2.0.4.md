# Línea base arquitectónica de CLRS Kit Español 2.0.4

Referencia previa a la refactorización. Describe el código de `f229815` (`v2.0.4`) y la evidencia local obtenida el 28 de noviembre de 2026. La [arquitectura general](overview.md) explica la estructura del proyecto. Esta página fija qué comportamientos se deben comprobar al cambiarla.

## 1. Contratos a conservar

| Superficie | Contrato de 2.0.4 | Evidencia reproducible |
|---|---|---|
| Extensión y edición | ID `j-hernandez-dev.clrs-kit-esp`, lenguaje `clrs-es`, extensión `.clrs`, motor VS Code `^1.125.0` y 17 comandos contribuidos. Se conservan activación, menús, inicio guiado, navegación, jerarquía, formateador, acciones rápidas y diagnósticos por documento. | [Manifiesto](../../package.json), [servicios del editor](../editor/services.md), [pruebas del Extension Host](../../test/extension/extension.test.js). |
| Lenguaje y diagnósticos | Indentación estructural, `=` para asignar, `==` para comparar, `VERDAD`/`FALSO`/`NULO`, arreglos y ámbitos. Los diagnósticos preservan código, fase, severidad y rango CLRS. La proyección a nombres JavaScript conserva los nombres públicos de CLRS. | [Frontend](../language/frontend.md), [diagnósticos](../language/diagnostics.md), [caracterización](../../test/frontend.characterization.test.js), [semántica](../../test/semantic.analysis.test.js). |
| CLI y ejecución | El bundle `extension-dist/clrs-cli.js` ejecuta archivos CLRS con Node. Se preservan entrada/salida, cancelación, fases y códigos de diagnóstico, salida `0` en éxito y `1` en fallo del CLI, trazas y limpieza de artefactos temporales. | [Compilación](../language/compilation.md), [terminal](../../test/terminal.cli.integration.test.js), [traza con procesos reales](../../test/execution.trace.test.js). |
| DAP y pruebas del usuario | Tipo DAP `clrs`, depuración con ubicaciones CLRS y sesiones independientes. Suites `*.clrs-tests.json` v1, estados, comparadores, límites, resultados de prueba y cobertura por documento y versión. | [Depurador](../tooling/debugger.md), [marco de pruebas](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/docs/testing/framework.md), [ejecutor determinista](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/test/clrs.testing.execution.test.js). |
| Diagrama y SVG | Ediciones validadas contra la versión y la identidad del AST. Secuencia reproducible de Inicio, ramas, ciclos, llamadas, retornos y Fin cuando se alcanzan. Las etiquetas y ediciones conservan `VERDAD`/`FALSO` y la exportación genera SVG autónomo. | [Diagrama](../visualization/flow-diagrams.md), [edición](../../test/diagram.editing.corpus.test.js), [recorridos A–Q](../../test/diagram.execution.corpus.test.js), [SVG](../../test/diagram.native-svg.test.js). |
| Costos y complejidad | Costos y órdenes asintóticos con condiciones y proveniencia. Las incertidumbres siguen visibles como resultados parciales o `O(?)`. | [Análisis](../analysis/complexity.md), [solidez](../../test/complexity.soundness.test.js), [sistemas de recurrencias](../../test/recurrence.system.test.js). |
| Biblioteca GUI | Catálogo GUI v1 con 61 funciones públicas y 24 componentes. La semántica detecta uso gráfico, el runtime usa IDs de cadena y reserva los objetos nativos dentro de la sesión. `node-gtk@4.1.1` se prepara bajo demanda y requiere GTK 4.10 o superior. | [Catálogo](../gui/api-catalog.md), [runtime GUI](../gui/runtime-pipeline.md), [corpus](../../test/gui.corpus.test.js). |
| Exportación JavaScript | Raíz `app/<nombre>`, identidad legible, tres archivos iniciales en CLI y cinco en GUI. `npm start` usa el JavaScript normal. Los builds se dirigen al sistema anfitrión y publican en `dist/`. La transacción preserva la exportación anterior si falla o se cancela un reemplazo. | [Contrato operativo](../gui/javascript-export.md), [perfiles](../../test/cli.export.profile.test.js), [transacción CLI](../../test/cli.export.transaction.test.js), [corpus portable](../../test/portable.export.corpus.test.js). |
| BROKER.95 | Protocolo Host/Webview v8, protocolo neutral LLM v1. Versiones de modelo y snapshot: partida 4, ajustes 5, conversación 1. Se preservan claves de almacenamiento, aislamiento de credenciales por proveedor y persistencia por revisión. El Host valida contratos, evaluaciones, pagos y progreso. | [Dominio](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/docs/broker95/overview.md), [persistencia](../platform/persistence.md), [pruebas de estado](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/test/broker95.persistence.test.js), [evaluación y transición](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/test/broker95.submission.push.test.js). |
| Copilot y VSIX | Instrucción canónica `copilot/clrs.instructions.md`. Chat se restringe a `clrs-es` y CLI a `**/*.clrs`. El VSIX incluye bundles, webviews y contribuciones declarativas. | [Copilot](../editor/copilot.md), [pruebas de instrucciones](../../test/copilot.instructions.test.js), [regresiones de empaquetado](../../test/platform.regression.test.js). |

La [captura JSON](baselines/2.0.4.contracts.json) fija las declaraciones del manifiesto, ejemplos de diagnóstico, nombres de biblioteca, formatos de pruebas, manifiestos exportados de ejemplo y versiones y campos de los protocolos. Los originales siguen definidos por sus manifiestos, catálogos, codecs y especificaciones. El corpus documenta comportamiento que requiere ejecutar escenarios y que una comparación JSON por sí sola no cubre. Las rutas de fuente, las clases internas, los nombres de chunks y el texto interno generado para ayudar al runtime pueden cambiar cuando se mantiene el comportamiento observado.

Para aprobar un cambio de contrato, registrar primero el motivo, los consumidores afectados y el plan de compatibilidad. Si cambia un formato persistido, probar lectura y recuperación con datos de 2.0.4 y documentar la compatibilidad al volver a esa versión. Conservar la captura histórica como referencia y crear una nueva si se acuerda un cambio.

## 2. Dependencias y puntos de concentración

El [colector](../../scripts/architecture/module-graph.mjs) usa el parser de ESLint y el grafo dirigido del proyecto. Examina los archivos JS/JSX de `src/`, `extension/` y `frontend/src/`, incluidos los nuevos archivos de esas raíces que Git no ignore. Cuenta un enlace por par origen-destino. Considera imports y reexportaciones relativos, imports dinámicos literales y llamadas literales a `require`. El resultado completo incluye rutas, líneas y áreas para que el siguiente bloque pueda definir reglas verificables.

| Origen | Módulos | Aristas hacia otras raíces |
|---|---:|---|
| `src/` | 462 | 1 hacia `frontend/src/`, desde el ejemplo histórico `src/compiler/test/diagram_test.js`, [ahora en pruebas](../../test/internal/diagram-demo.mjs). |
| `extension/` | 76 | 149 hacia `src/`. |
| `frontend/src/` | 93 | 34 hacia `src/`. |

El total es **631 módulos y 1,797 aristas locales**. Hay 0 ciclos y 0 referencias relativas sin resolver en las rutas examinadas. El alcance estático desde `frontend/src/main.jsx` comprende 255 módulos del proyecto y 0 referencias directas a módulos nativos de Node o a `vscode` entre ellos. Queda registrado un import calculado del [probador de entorno GTK](../../src/runtime/gui/GuiEnvironmentProbe.js), fuera del alcance del navegador. El análisis excluye código inyectado como cadena, resolución interna de dependencias de terceros y rutas de carga calculadas. El build real sigue siendo la comprobación de los bundles.

| Punto | Evidencia | Uso en la refactorización |
|---|---|---|
| Composición | 2,358 líneas en [createExtensionApplication](../../extension/composition/createExtensionApplication.js). Importa adaptadores, comandos, proveedores y lógica del juego. | Delimitar registros y ciclo de vida por capacidad en el bloque 4. |
| Compilación y ejecución | [CompilationService](../../src/compiler/services/CompilationService.js) también instancia infraestructura y delega costos. [StandartLibrary](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/src/compiler/StandartLibrary.js) contiene 1,798 líneas de código inyectado. [ProgramKey](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/src/compiler/utils/ProgramKey.js) establece identidad global. | Caracterizar las entradas normales antes de separar generación, escritura y ejecución en el bloque 6. |
| Diagramador | [DiagramSourceEditService](../../src/diagram/editing/DiagramSourceEditService.js) tiene 2,244 líneas. [DiagramService](../../frontend/src/services/DiagramService.js) vuelve a analizar la fuente para construir el modelo visual. | Medir la reutilización del AST y separar transformación, traza y renderizado en el bloque 9. |
| Complejidad | [LoopIterationAnalyzer](../../src/complex/iteration/LoopIterationAnalyzer.js) y [AsymptoticAnalysisService](../../src/complex/asymptotic/AsymptoticAnalysisService.js) tienen 4,147 y 2,995 líneas. | Extraer responsabilidades con pruebas de solidez en el bloque 10. |
| BROKER.95 | [BrokerCommandController](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/extension/controllers/BrokerCommandController.js) tiene 2,097 líneas y [Broker95App](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/frontend/src/broker95/Broker95App.jsx), 3,633. | Distinguir orquestación, estado y presentación en los bloques 12 y 13. |

## 3. Fronteras de confianza

Los hallazgos siguientes orientan la revisión defensiva de los bloques posteriores. Registran controles observados y preguntas concretas de arquitectura.

| Entrada o frontera | Controles observados | Revisión prevista |
|---|---|---|
| Documento o suite → ejecución, depuración y pruebas | El código se analiza antes de la ejecución. El Node hijo tiene permisos del usuario. [La semántica reconoce globales JS/Node](../../src/semantic/StandardSymbols.js), el [ejecutor normal](../../src/compiler/adapters/NodeProgramRunner.js) se apoya en el entorno de proceso y [el de pruebas](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/src/testing/execution/CLRSNodeTestProcessRunner.js) construye un entorno filtrado. El manifiesto carece de una declaración explícita de `untrustedWorkspaces` y la suite del Host usa `--disable-workspace-trust`. | Bloques 3, 6 y 11. Definir la política por operación para espacios restringidos, inventariar los globales admitidos y acordar permisos, entorno, cancelación y tratamiento de archivos de traza. Confirmar esa política en VS Code real. |
| Host ↔ diagramador e informe | [CSP común](../../extension/commands/webview/WebViewContent.js), raíces locales y sesiones por panel. El planificador valida versión, rango e intención de edición. Los controladores tienen manejadores propios por tipo. La biblioteca de diagramas de esa versión admitía etiquetas HTML y su SVG se insertaba en el DOM. | Bloques 8 y 9. Comprobar datos no confiables desde el texto hasta la presentación y el SVG guardado. Definir validación y límites por mensaje, sesión y operación. |
| Ruta de origen → archivos exportados o dependencia nativa | La exportación valida identidad y lock y publica por staging. [El lock usa `--ignore-scripts`](../../src/compiler/export/NpmPackageLockAdapter.js). [El runtime GUI prepara el binding en su instalación privada](../../src/infrastructure/gui/NpmProcessAdapter.js) mediante pasos explícitos. | Bloques 3 y 7. Revisar autorizaciones de escritura, rutas derivadas, symlinks, permisos, procedencia del addon y limpieza de una transacción interrumpida. |
| Webview de BROKER.95 → Host → proveedor LLM | [Codec versionado, límites de peticiones y CSP sin conexión](../platform/security.md). El Host usa `SecretStorage` por proveedor y valida resultados antes de persistir. Las operaciones remotas reciben el contexto necesario para su tarea. | Bloques 8, 12 y 13. Verificar origen del panel, alcance de credenciales, minimización de contexto, cancelación, límites y validación de respuestas. |
| Snapshot de BROKER.95 → estado activo | [Versiones, cuarentena, revisiones y publicación posterior a persistencia](../platform/persistence.md). La configuración admite la migración documentada v4→v5. | Bloque 12. Conservar las muestras existentes, probar lecturas antiguas y mantener recuperable el estado frente a escritura fallida, datos corruptos y versiones futuras. |
| Árbol fuente → VSIX | Los bundles y recursos publicados están delimitados en [.vscodeignore](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.0.4/.vscodeignore). El corpus incluye verificación de rutas Windows/POSIX y empaquetado. | Bloque 14. Inspeccionar el archivo producido y comprobar su instalación en un perfil limpio, además de los resultados de CI por sistema. |

## 4. Reproducción

Con las dependencias raíz y del frontend ya instaladas y desde la raíz del repositorio:

```powershell
npm run release:check
node scripts/architecture/collect-baseline.mjs contracts --check docs/architecture/baselines/2.0.4.contracts.json
node scripts/architecture/collect-baseline.mjs graph
node scripts/architecture/collect-baseline.mjs metrics
```

`release:check` ejecuta `test:corpus`, que cubre integridad, Aprendizaje, suites Node, lint y build del frontend, y llega a `test:extension`, cuyo prehook construye los bundles del Host y del CLI. Ejecutarlo una vez evita duplicar los comandos agregados. El comando `contracts` imprime JSON si se omite `--check`. `graph` imprime el mapa completo y `metrics` utiliza los builds ya generados. En un clon sin copia local del VSIX, `localVsix` aparece como `null` y la lista publicable de VSCE sigue disponible.

Para repetir las muestras de activación, construir primero con el cierre anterior, apuntar `VSCODE_EXECUTABLE_PATH` al VS Code usado en la comparación si es necesario, y ejecutar en terminales de prueba consecutivas:

```powershell
npm exec --offline -- vscode-test --grep "activa la extensión desde un comando contribuido"
```

Cada sesión registra `CLRS Kit activated successfully (... ms)` desde `activate()`. Se mide la composición una vez cargado el módulo de la extensión. El tiempo de inicio de Electron y la importación inicial quedan fuera de esa medición. Las métricas del analizador separan la creación del snapshot de una versión nueva, su reutilización y el cálculo diferido de costo. Comparar métricas bajo el mismo entorno, fixtures y procedimiento, antes de convertirlas en presupuestos.

## 5. Evidencia obtenida

[Captura de resultados y métricas](baselines/2.0.4.evidence.json) para Windows x64, Node 24.16.0, npm 12.0.2 y VS Code Desktop 1.145.2. La captura incluye los conteos por comando, las dependencias entre áreas, los tamaños exactos y las huellas de referencia.

| Comprobación | Resultado |
|---|---|
| `npm run release:check` | Código 0 en 132.4 s. **1,769 ejecuciones Node aprobadas** en 20 grupos, con repetición de algunos casos entre suites, y **25 pruebas de Extension Host aprobadas**. |
| Lint y build | 0 errores y seis advertencias de lint, registradas antes de la refactorización. Build de esbuild y Vite completado. Vite advierte sobre chunks por encima de 500 kB. |
| Activación real | Cuatro sesiones enfocadas: 18.5, 17.0, 22.0 y 13.5 ms. Mediana **17.75 ms**. La sesión del cierre integral registró 22.5 ms. |
| Paquete de referencia | VSCE enumeró 200 archivos publicables. La copia local del VSIX 2.0.4 mide **10,158,822 bytes** y contiene 202 entradas ZIP, incluidos los dos archivos de metadatos. |
| Paridad del VSIX | Los bundles del Host y del CLI y los 173 archivos del frontend coinciden byte a byte con el build local. El CLI extraído ejecutó el fixture de control de flujo y produjo `3` con salida 0. |

| Documento | Líneas | Análisis de versión, p50 / p95 (ms) | Costo diferido, p50 / p95 (ms) | Caché, p50 / p95 (µs por consulta) |
|---|---:|---:|---:|---:|
| [Control de flujo CLI](../../test/fixtures/cli/export-control-flow.clrs) | 13 | 0.746 / 1.700 | 5.239 / 8.551 | 0.048 / 0.112 |
| [Callback y contención GUI](../../test/fixtures/gui/scenarios/callback-and-containment.clrs) | 14 | 0.849 / 1.839 | 1.653 / 3.666 | 0.070 / 0.254 |
| Sintético: 20 funciones y ciclos | 142 | 19.877 / 26.447 | 256.877 / 279.653 | 0.205 / 0.322 |

La medición ejecuta 20 iteraciones de calentamiento y 80 muestras por documento. En cada muestra promedia un lote de 256 lecturas de la misma versión para estimar el costo de reutilizar el snapshot. Las fuentes se normalizan a LF. En el caso sintético, el costo diferido toma alrededor de un cuarto de segundo en la mediana, una referencia para el bloque 10. Estos valores dependen del anfitrión.

| Artefacto de build | Bytes sin comprimir | Bytes gzip |
|---|---:|---:|
| Extension Host | 4,210,800 | 816,508 |
| CLI | 1,297,686 | 264,214 |
| Webviews completos (173 archivos) | 11,535,488 | — |
| Entrada web común | 193,470 | 60,756 |
| Vista de diagrama | 338,955 | 95,224 |
| Vista de complejidad | 183,924 | 63,154 |
| Vista BROKER.95 | 651,492 | 173,230 |

El primer intento del cierre se interrumpió antes de las pruebas porque el `PATH` de la sesión superaba el tamaño manejado por `cmd.exe` y los subprocesos no encontraban `npm`. La ejecución de referencia usó un `PATH` reducido en esa sesión y la instalación local indicada por `VSCODE_EXECUTABLE_PATH`. El runner de VS Code también emitió el aviso `DEP0190` durante la ejecución de pruebas. Se registra como observación del entorno de pruebas.

La evidencia de este bloque corresponde a Windows y al corpus automatizado de 2.0.4. Los ensayos opt-in de GTK, la ejecución nativa en Linux/macOS, la instalación del VSIX en un perfil limpio y las llamadas a proveedores LLM reales quedan como verificaciones específicas de los bloques posteriores. El repositorio conserva por separado la [evidencia nativa histórica](../gui/acceptance.md) y la [matriz declarada en CI](../../.github/workflows/integral-corpus.yml).
