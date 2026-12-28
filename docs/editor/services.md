# Servicios del editor

La inteligencia GUI consume los mismos contratos de la biblioteca para firmas,
descripciones y propiedades/eventos. La gramática y
`extension/snippets/clrs-gui.code-snippets` cubren sus funciones y `NULO`.
El formateador conserva llamadas y callbacks como sintaxis ordinaria.
Referencia: [catálogo GUI](../gui/api-catalog.md).

## Servicios del editor

La extensión registra proveedores nativos de VS Code; actualmente no existe un proceso Language Server separado.

| Capacidad | Servicio de dominio | Adaptador VS Code |
|---|---|---|
| Diagnósticos | `LanguageDiagnosticsService` | `StaticDiagnosticsProvider` |
| Outline/Breadcrumbs | `SemanticNavigationIndex` | `SymbolNavigationProvider` |
| Definiciones y referencias | `SemanticNavigationIndex` | `SymbolNavigationProvider` |
| Jerarquía de llamadas | `SemanticCallGraph` | `CallHierarchyProvider` |
| Completion, hover y firmas | `LanguageIntelligenceService` | `LanguageIntelligenceProvider` |
| Inlay Hints (`CLRS.toggleInlayHints` los muestra u oculta) | `LanguageIntelligenceService` | `LanguageIntelligenceProvider` |
| Tokens semánticos | `SemanticTokenService` | `SemanticTokensProvider` |
| [Pruebas](../testing/library-3.0.md#8-ayuda-del-editor): avisos, colores, sugerencias y ayuda de `@etiquetas` | `TestDiagnosticsService`, `getTestTagTokens`, `getTestTagCompletions`, `getTestTagHover` | `CLRSStaticDiagnosticsProvider`, `SemanticTokensProvider`, `CLRSTestTagProvider` |
| [Requisitos](../language/requirements.md#editor): avisos, colores, sugerencias, ayuda y navegación | `RequirementProjectService`, `getRequirementTokens`, `RequirementIntelligenceService` | `CLRSRequirementDiagnosticsProvider`, `SemanticTokensProvider`, `CLRSRequirementIntelligenceProvider` |
| Rename | `RenameService` | `RenameProvider` |
| Formato documental | `CLRSFormatter` | `CLRSDocumentFormattingProvider` |
| CodeLens de complejidad | análisis documental | `CodeLensProvider` |
| Costos inline | análisis de costo | `DecoratorProvider` |
| Rutas y bibliotecas de `incluir` | `ProgramLinker` | `CLRSIncludePathProvider` |

### Formateador documental

`src/language/formatting/CLRSFormatter.js` implementa el formato como una transformación pura y neutral respecto de VS Code. Recibe el texto, el `Program` ya construido y las opciones de sangría; utiliza la estructura del AST para determinar la profundidad de bloques y los tokens del frontend para normalizar espacios sin reinterpretar el programa.

El adaptador `extension/providers/FormattingProvider.js` consume el snapshot exacto de `DocumentAnalysisService` y publica una única edición documental mediante la API nativa de VS Code. `extension/commands/LanguageFormatting.js` registra el proveedor y el comando público `CLRS.formatDocument` durante la composición de la extensión. El manifiesto expone **Formatear documento CLRS** tanto en la paleta de comandos como en el menú contextual de un editor `clrs-es`, sin duplicar la transformación: el comando delega en `editor.action.formatDocument` y vuelve al mismo proveedor. Si el documento no posee un AST sintácticamente completo, el proveedor no propone cambios: el formateador nunca intenta corregir una estructura ambigua mediante heurísticas destructivas.

El contrato del formateador conserva cadenas, secuencias de escape, comentarios, líneas vacías, salto final y estilo `LF` o `CRLF`. Los comentarios los localiza `src/language/SourceComments.js` con las mismas reglas que el lexer. Un comentario de bloque entre tokens lleva un espacio a cada lado, y uno al final del código lleva dos espacios antes, igual que `//`. Las líneas interiores de un comentario de varias líneas se desplazan lo mismo que la línea que lo abre, así que conservan su alineación (por ejemplo, la columna de ` * `). El texto de los comentarios no cambia. Respeta `tabSize` e `insertSpaces`, distingue la continuación de expresiones entre paréntesis o corchetes de los bloques estructurales y es idempotente. En arreglos multilínea registra la profundidad exacta de cada corchete y descuenta los cierres iniciales para alinear correctamente filas, dimensiones anidadas y el `]` exterior. La contribución `[clrs-es].editor.defaultFormatter` de `package.json` selecciona `j-hernandez-dev.clrs-kit-esp`, por lo que **Formato del documento** y el formato al guardar utilizan este mismo pipeline.

### Sesión documental compartida

`DocumentAnalysisService` conserva como máximo un snapshot por URI en una caché
LRU global de 16 entradas. Un snapshot representa exactamente una versión y su
texto. Contiene:

- código fuente;
- resultado del frontend;
- AST;
- modelo semántico, también con errores semánticos: sólo falta si el documento no se
  pudo leer, y `ok` dice si es correcto;
- diagnósticos;
- análisis de costo perezoso.

Los diagnósticos, la navegación, la inteligencia, CodeLens y el informe
reutilizan el snapshot. La caché tiene dos formas de lectura:

- **Documento abierto:** `analyzeDocument(document)` atiende consultas
  inmediatas. `analyzeDocumentAsync(document, { signal })` permite a los
  diagnósticos y al informe esperar la misma tarea por revisión, con
  cancelación independiente por lector.
- **Captura de código:** `analyze({ key, version, sourceCode })` analiza ese
  texto, aunque el editor haya avanzado. Sólo reutiliza un snapshot que
  coincida con la clave, versión y texto; nunca desplaza la revisión de un
  documento abierto. Las capturas de disco no heredan versiones del editor.

Al editar, se registra la nueva versión antes del debounce y se cancela el
trabajo anterior. Cerrar invalida la sesión; reabrir la misma URI puede empezar
con una versión menor sin que la sesión previa recupere la caché. Incluso si la
LRU expulsa un snapshot, el servicio conserva la identidad de la revisión
abierta hasta que se cierra.

La cancelación retira el análisis en cola y descarta resultados que llegan
tarde. No interrumpe una llamada síncrona de Chevrotain o del analizador
semántico que ya está ejecutándose. Los adaptadores comprueban la revisión
antes de publicar diagnósticos, informes o errores.

`RuntimePerformanceMonitor` registra únicamente tiempos agregados y acotados para activación, análisis documental, costo y preparación de Webviews. No recibe código, rutas ni contenido del usuario; sus métricas se liberan junto con la aplicación.

### Grafo semántico de llamadas

`src/call-graph/DirectedCallGraph.js` aporta la topología dirigida neutral, componentes fuertemente conexos, orden de evaluación y detección de ciclos. `src/semantic/SemanticCallGraph.js` la proyecta sobre las funciones y referencias ya resueltas por `SemanticModel`, conserva los rangos CLRS y almacena exactamente una instancia por snapshot documental.

`extension/providers/CallHierarchyProvider.js` adapta esa proyección a la Call Hierarchy API para consultas entrantes y salientes. `SemanticCallDiagnosticsService` consume el mismo grafo para detectar funciones inalcanzables desde el flujo global o `Principal`. Estos diagnósticos se publican como sugerencias; la recursión, directa o indirecta, no genera avisos. No se agregan a `DocumentAnalysisSnapshot.diagnostics`, no invalidan el programa y no fuerzan el análisis de costo perezoso.

### Nombres de la biblioteca y funciones propias homónimas

Los nombres públicos de las bibliotecas estándar, GUI y de pruebas, junto con la función de entrada `Principal`, se definen una sola vez en `src/standard-library/LibraryNames.js` (`StandardFunctionName`, `GuiFunctionName`, `TestingFunctionName` y `ENTRY_FUNCTION_NAME`). Los catálogos, el runtime, el diagrama y el analizador de complejidad los obtienen de ahí; el código de la extensión los importa mediante `src/api/shared/standard-library.js`. `test/library.names.test.js` impide volver a escribir un nombre público como literal fuera de ese módulo. La gramática TextMate y los snippets estándar son archivos declarativos: `test/editor.library.names.test.js` comprueba que coincidan exactamente con la biblioteca.

Cada función pertenece a una biblioteca (`libraryModuleOf`): `clrs.lib.std`, `clrs.lib.gui`, `clrs.lib.tst` o `clrs.lib.mem`. Un archivo la ve si incluye esa biblioteca, de forma directa o a través de otro archivo. Sin ella, cada uso es un error `CLRS_LIBRARY_NOT_INCLUDED` con `data.kind = "missing-library"`, el nombre y la biblioteca que falta, y el nombre queda libre para una función o variable del programa.

Si un archivo declara una función con el nombre de una función de una biblioteca que ve, sus llamadas y las de los archivos que lo incluyen usan la función del usuario; los demás archivos siguen usando la de la biblioteca. `SemanticCallDiagnosticsService` publica la advertencia `CLRS_LIBRARY_FUNCTION_SHADOWED` sobre la declaración o, si la función llega de un archivo incluido, sobre la línea `incluir` que lo trae. Sus datos son `data.kind = "library-shadowing"`, el nombre y la biblioteca. Para el análisis de costo, `src/complex/LibraryShadowing.js` trabaja sobre una copia del AST en la que los identificadores que nombran la función del usuario llevan una marca invisible, de modo que el modelo de costo de la biblioteca no se aplique a la función propia. El modelo semántico decide a cuál se refiere cada identificador, así que en un programa de varios archivos cada uno usa el costo de la versión que ve; `analyzeCostAST(ast, semanticModel)` lo recibe, y el costo de la GUI usa además el programa enlazado. Sin modelo semántico decide el nombre: si el programa declara la función, todas sus llamadas son a ella. `ShadowedNameMark.js` retira la marca antes de presentar el informe, el CodeLens y el costo en línea.

### Lectura del documento mientras se escribe

`SourceReading` (`src/language/intelligence/SourceReading.js`) lee el documento por sus símbolos: qué nombres declara, desde dónde se ven y qué llamadas contiene. Responde igual con errores que sin ellos, y de ella salen el autocompletado, el hover, las firmas, las indicaciones, los colores semánticos y la orientación de los errores. Usa el lexer del lenguaje, así que una palabra dentro de un comentario o de una cadena nunca es un nombre.

- `visibleAt(posición)` da los nombres que se pueden usar: dentro de la función donde está el cursor, sus parámetros, sus funciones y las variables ya declaradas cuyo bloque sigue abierto; fuera de ella, lo declarado en los ámbitos que la contienen, salvo lo que la función también asigna, que en ella es local. La sangría decide hasta dónde llega un bloque, también en una línea en blanco.
- `find(símbolo)` da la declaración a la que se refiere un nombre, y `callAt(posición)`, la llamada que se está escribiendo.
- Un paréntesis sin cerrar termina en su línea: no oculta el resto del documento.

`DocumentReader` agrega los nombres y las bibliotecas de los archivos incluidos, y lee cada revisión una sola vez. `test/source.reading.test.js` compara la lectura con el análisis semántico en programas al azar: los nombres apuntan a la misma declaración, y uno se ofrece justo donde el lenguaje permite leerlo.

El esquema, las definiciones, las referencias, la jerarquía de llamadas y el cambio de nombre usan el modelo semántico (`SemanticNavigationIndex`). Todos menos el cambio de nombre responden también con errores semánticos. El cursor puede estar justo después del nombre, que es donde queda al escribirlo. El esquema presenta las variables de los bloques junto a su función.

`RenameService` rechaza un nombre que ya se vea donde se usa el símbolo, que exista en un bloque interno de la misma función o que asigne otra función que lo usa: en todos esos casos cambiaría a qué se refiere algún nombre. Emite una sola edición por ubicación, porque el inicializador y el incremento sintético de un `para` comparten el mismo token.

### Correcciones y orientaciones

`CLRSCorrectionPlanner` propone ediciones sólo si no hay que adivinar la intención: `=` por `==` en la condición del error, el paso negativo de un `para`, la biblioteca que falta y el arreglo sin crear. Para este último, `arrayCreationEdit` escribe `A = []` fuera de los ciclos que recorren sus posiciones, donde no se vacía en cada vuelta, pero dentro del ciclo que crea cada fila de una matriz. `CLRSCorrectionExplanationPlanner` explica sin editar los errores que dependen de una decisión: un nombre sin definir, una lectura antes de asignar y una variable usada fuera de su bloque.

### Ciclo `para` con paso

`paso` y `bajahasta` figuran en las palabras del lenguaje (autocompletado y hover), en las palabras reservadas de rename, en la gramática TextMate y en el formateador, que trata `paso` como contexto de prefijo para conservar un signo unario. Hay un fragmento por cada forma (`para`, `bajahasta`, `parapaso`, `bajahastapaso`). En los fragmentos GUI, el argumento de `CampoNumerico` y `Deslizador` se llama `incremento`, para no insertar la palabra reservada.

Para `CLRS_FOR_STEP_NOT_POSITIVE` con un paso literal negativo hay dos correcciones: `use-descending-step` cambia `hasta … paso -k` por `bajahasta … paso k` y `use-positive-step` quita el signo con `bajahasta`. Se basan en los datos del diagnóstico, conservan los comentarios de la línea y sólo se ofrecen si el encabezado corregido es válido. Con `paso 0` o un paso que no es número no hay corrección automática.

### Programas de varios archivos

Un documento con [`incluir`](../language/frontend.md#inclusión-de-archivos) se analiza como programa enlazado. `VSCodeSourceResolver` lee cada archivo incluido del buffer abierto, aunque tenga cambios sin guardar, y los demás del disco. El snapshot conserva el enlace en `linked` y la lista de archivos de los que depende en `dependencies`, que incluye los que todavía no existen.

La identidad de cada archivo es la ruta con la que lo muestra el editor. Si el proyecto se abrió por un enlace simbólico, una unidad de `subst` o un nombre corto de Windows, `VSCodeSourceResolver` traduce la ruta real a la de la carpeta abierta: así las definiciones, los cambios sin guardar y los breakpoints son los del mismo documento. `ParsedSources` conserva el análisis de cada archivo incluido mientras su texto no cambie.

`IncludeDependencyMonitor` vigila esas dependencias en los buffers abiertos y en el disco, también fuera del workspace. Cuando una cambia, `DocumentAnalysisService.invalidateSource(ruta)` descarta los snapshots que la usaban, y sus diagnósticos, costos y diagramas se actualizan sin editar el documento.

| Servicio | Comportamiento con archivos incluidos |
|---|---|
| Diagnósticos | Los problemas de un archivo incluido aparecen en su línea `incluir`, con la ubicación real relacionada. |
| Esquema, tokens semánticos y costo en línea | Sólo el archivo abierto. |
| Definición, referencias y jerarquía de llamadas | Todo el programa; cada resultado abre su archivo. |
| Autocompletado, hover, firmas e indicaciones | Ofrecen los nombres visibles e indican de qué archivo provienen. Con un error de sintaxis, siguen las cabeceras (`scanVisibleSources`). |
| Rename | Sólo símbolos declarados en el archivo abierto, y sólo edita ese archivo. Un símbolo ajeno se rechaza con `CLRS_RENAME_FOREIGN_SYMBOL`. Si el símbolo es global, un aviso recuerda actualizar los archivos que lo usan. |
| Funciones sin uso | Sólo se revisan si el archivo abierto tiene `Principal` o una llamada global a una función propia o incluida. Sin eso se supone que otros archivos lo incluyen y no hay avisos. |
| Rutas | `CLRSIncludePathProvider` enlaza cada ruta con su archivo y sugiere carpetas y archivos `.clrs` mientras se escribe. Lee sólo la cabecera, así que funciona aunque el resto tenga errores. |

### Bibliotecas

Las funciones de cada biblioteca, y los tipos de `clrs.lib.mem`, se pueden usar en los archivos que ven su biblioteca. El editor ayuda a incluirla, también en un documento sin guardar:

| Servicio | Comportamiento |
|---|---|
| Corrección rápida | `include-library` agrega la biblioteca que falta para `CLRS_LIBRARY_NOT_INCLUDED`. |
| Autocompletado de funciones | Las de una biblioteca que el archivo no ve se ofrecen al final, con el nombre de la biblioteca. Al aceptarlas también se agrega su línea `incluir`. |
| Autocompletado de rutas | `CLRSIncludePathProvider` sugiere las bibliotecas que la cabecera todavía no incluye. |
| Hover | Indica la biblioteca de cada función y si falta incluirla. Sobre la línea `incluir`, explica qué contiene. |
| Rename | El nombre de una función de biblioteca está libre si el archivo no ve esa biblioteca. |
| Snippets | `incluirbiblioteca` escribe la línea de la cabecera. Los de cada función sólo insertan la llamada. |
| Funciones como argumento | El último argumento de `Conectar` y el primero de `AfirmarError` sólo ofrecen funciones del programa, y las escriben sin paréntesis. |
| Biblioteca sin uso | `CLRS_UNUSED_LIBRARY` atenúa la línea `incluir` si el archivo no usa ninguna función de esa biblioteca. No se revisan los archivos que sólo declaran funciones y variables, porque otros pueden usar la biblioteca a través de ellos. |

Las [estructuras de `clrs.lib.mem`](../memory/library-3.0.md#estructuras) y sus campos salen de la misma lectura del documento (`SourceReading`), también con errores y desde los archivos incluidos. Tras un punto se ofrecen sólo campos y métodos. `StructureReading` averigua de qué estructuras: sigue lo que se guarda en cada variable, campo y parámetro, y lo que devuelve cada función, sin mirar el orden en que ocurre. Si algo no se sabe, como un parámetro con el que nadie llama, los de las demás estructuras van después; si no se sabe nada, se ofrecen todos. El nombre de una estructura se ofrece sólo donde cabe un tipo. Un campo tiene su color y su ayuda aunque haya una variable que se llame igual, y en el esquema del documento aparece dentro de su estructura. Un método aparece con su nombre completo, y «Ir a la definición» de un campo o de una llamada lleva a todos los que se llaman así.

Al renombrar un campo o un método (`MemberRename`) se cambian sólo los usos de su estructura. Si otra tiene uno que se llama igual y en alguna línea no se sabe a cuál se refiere, no se cambia nada y el mensaje dice qué línea es.

`MemoryDiagnosticsService` avisa de lo que [siempre fallará](../memory/library-3.0.md#9-qué-avisa-el-editor) al llegar a una línea. Los avisos salen de `src/semantic/MemoryFlow.js`, que recorre cada función con lo que se sabe de cada variable en cada punto (`MemoryFacts.js`): al unirse dos caminos queda lo que vale en los dos, y un ciclo se recorre hasta que nada cambia. Como los de `SemanticCallDiagnosticsService`, no impiden ejecutar el programa. `CLRSCodeActionProvider` los recibe aparte para ofrecer sus correcciones.

`includeAdditionEdit` (`src/language/linking/IncludeHeaderEdits.js`) decide dónde va la línea para la corrección, el autocompletado y el diagramador. Mientras el documento tiene errores de sintaxis, `includedLibraries` obtiene las bibliotecas visibles de las cabeceras, sin analizar el resto.

### La ayuda de las bibliotecas

La ayuda de una función, un tipo, una estructura, un campo o un método dice qué hace en CLRS, igual en todas las bibliotecas. No nombra otros lenguajes: `Reservar` no menciona `malloc`. Quien viene de C, Rust o Go encuentra los equivalentes en la documentación, junto a la explicación de cada concepto; los de `clrs.lib.mem` están en [su guía](../memory/library-3.0.md#de-dónde-sale-cada-regla) y en el README. [`library.names`](../../test/library.names.test.js) comprueba la ayuda de todas las funciones y los fragmentos.

### Integración declarativa

| Recurso | Ruta |
|---|---|
| Gramática TextMate | `extension/syntaxes/clrs.tmLanguage.json` |
| Configuración de lenguaje | `extension/language-config/language-configuration.json` |
| Snippets | `extension/snippets/*.code-snippets` |
| Contribuciones | `package.json` |

La gramática da a cada pieza el mismo color en cualquier sitio: salvo los comentarios de bloque y las
cadenas, ninguna regla depende de lo que la rodea. `y`, `o` y `no` van con las palabras del lenguaje,
antes que los nombres. [`syntax.colors`](../../test/syntax.colors.test.js) escribe piezas al azar y
exige que su color corresponda a lo que lee el lexer.

---

