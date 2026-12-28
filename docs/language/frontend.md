# Frontend del lenguaje

La biblioteca GUI se resuelve desde los símbolos estándar mediante
`GuiUsageDetector` y `GuiSemanticAnalysis`. No introduce sentencias ni cambia
la forma de declarar funciones. `Conectar` valida referencias de función y
retorno inmediato cuando el evento lo exige. El literal `NULO` conserva el
valor nulo en AST, ejecución y herramientas.

El contrato especializado está en [runtime GUI](../gui/runtime-pipeline.md)
y [catálogo GUI](../gui/api-catalog.md); sus reglas se mantienen allí.

## Frontend del lenguaje CLRS

### Flujo léxico y sintáctico

```text
Código fuente → Lexer Chevrotain → Indent / Dedent → EndOfLine → Parser → CST
                                                                          │
                                 ProgramNode ◄─ ASTValidator ◄─ ASTBuilder ◄┘
```

| Fase | Entrada principal | Resultado |
|---|---|---|
| Tokenización | `src/lexer/Lexer.js` | Tokens Chevrotain. |
| Indentación | `src/lexer/Indentation.js` | Tokens estructurales de bloque. Un encabezado `F(a)` con `// Subproceso sin instrucciones` debajo, más adentro, declara una función vacía: es la marca que escribe el [diagramador](../visualization/flow-diagrams.md#cómo-cambia-el-código). |
| Finales de línea | `src/lexer/LineEnds.js` | Un `EndOfLine` tras cada instrucción o encabezado. Lo agrega el parser a su propia copia: los demás consumidores reciben sólo los tokens del texto y de la sangría. |
| Parseo | `src/parser/Parser.js` | CST o errores sintácticos localizados; el parser no guarda los tokens de una revisión ya analizada. |
| Construcción | `src/ast/builders/ASTBuilder.js` | Árbol de nodos tipados. |
| Validación | `src/ast/validation/ASTValidator.js` | AST estructuralmente válido. |
| API compartida | `src/api/shared/language.js` → `src/language/LanguageFrontend.js` | `{ sourceCode, tokens, cst, ast }` o errores del frontend. |

Una instrucción termina con su línea y sólo continúa en la siguiente dentro de `()` o `[]`, igual que la sangría. Una cadena también termina en su línea; `STRING_LITERAL_PATTERN` (`src/language/StringLiteralSemantics.js`) es la única definición de su forma. Un token como `UnterminatedString` o `UnterminatedBlockComment` nunca llega al parser: existe para describir el error y señalar dónde empezó.

La gramática se distribuye por dominio dentro de `src/parser/`: cabecera de inclusiones, declaraciones, expresiones, control, entrada/salida, llamadas y sentencias. Los tokens siguen la misma separación en `src/lexer/tokens/`.

### Invariante de sintaxis vigente

La sintaxis actual sigue CLRS moderno:

```clrs
resultado = SUMA(10, 20)   // asignación
frutas = ["manzana", "pera", "uva"]
matriz = [[1, 2], [3, 4]]

si resultado == 30         // comparación de igualdad
    escribir resultado
```

Los literales de arreglo utilizan corchetes y separan sus elementos mediante comas. Admiten `[]`, expresiones heterogéneas y anidamiento arbitrario; no admiten elementos ausentes ni una coma final. `matriz[fila][columna]` continúa siendo un acceso sobre un identificador, mientras `[[1, 2], [3, 4]]` es un valor literal: formas como `[1, 2] [3]` o `[[1], [2]][0]` son inválidas y deben expresar sus dimensiones interiores con comas. `<-` es sintaxis histórica y no debe reintroducirse. Un cambio de operador requiere revisar lexer, parser, TextMate, snippets, ejemplos curriculares, pruebas y consumidores visuales.

### Precedencia de los operadores

De mayor a menor: los índices y los campos (`x.datos[0].clave`), `*` delante de un puntero, `^` (asocia por la derecha y admite un exponente con signo), los signos `-` y `+`, `*` `/` `%`, `+` `-`, las comparaciones (no se encadenan), `no`, `y`, `o`. El AST la refleja con su forma, y quien escribe código a partir de él debe conservarla: `JavaScriptExpressionVisitor` pone entre paréntesis lo que JavaScript leería de otra manera, como `no a == b`, `- -a`, `-a ^ 2` y `F(a) ^ 2`.

`==` y `!=` son opuestos y estrictos. Frente al literal `NULO` incluyen `undefined`, que es lo que da una posición sin valor o una función sin retorno. `test/expression.semantics.test.js` compara cientos de expresiones al azar con un evaluador independiente, en el programa y en las condiciones del depurador.

### Ciclo `para`

La regla es `para id = expr (hasta | bajahasta) expr [paso expr]`. Las cuatro formas siguen a CLRS: `hasta` (`To`, *to*), `bajahasta` (`Downto`, *downto*) y la cláusula opcional `paso` (`By`, *by*), siempre al final del encabezado. `paso` y `bajahasta` son palabras reservadas; `bajando` ya no existe y produce el error de sintaxis normal.

`ForNode` guarda el ciclo desazucarado: `initializer` (`i = inicio`), `condition` (`i <= límite` o `i >= límite`) e `increment` (`i = i + paso` o `i = i - paso`, con el literal 1 si no hay cláusula). `explicitStep` indica si el usuario escribió `paso`. La expresión del paso vive sólo en `increment.right.right`, para que los recorridos genéricos del AST no la visiten dos veces; se obtiene con `forLoopStep(nodo)` (`src/ast/statements/ForNode.js`), que también funciona con copias planas del AST. `isDescendingForLoop` indica la dirección y `evaluateLiteralStep` evalúa un paso escrito como literal, con signos y paréntesis.

### Estructuras y campos

Son de `clrs.lib.mem`; sus reglas están en [su diseño](../memory/library-3.0.md#estructuras). La gramática las lee siempre, y el análisis semántico avisa con `CLRS_LIBRARY_NOT_INCLUDED` si el archivo no ve la biblioteca.

- **Declaración.** Un nombre solo en su línea con algo debajo empieza una estructura (`startsStructure`); no lleva palabra reservada porque ninguna instrucción empieza así. `StructureDeclarationNode` vive en `ProgramNode.structures`, fuera de `statements`, igual que las inclusiones: quien recorre lo que se ejecuta no la encuentra.
- **Uso.** `FieldAccessNode` guarda lo que va antes del punto (`object`), el campo y los índices que lo siguen: `pila.datos[0]` es un solo nodo. El nombre del campo es un `FieldNameNode` y no un `IdentifierNode`, para que nadie lo confunda con una variable.
- **Métodos.** `Persona.CumplirAnios()` es un `FunctionDeclarationNode` cuyo nombre es el completo, `Persona.CumplirAnios`, que ninguna otra cosa puede tener: por eso el diagrama, la cobertura o el depurador lo tratan como a cualquier función. Su `method` (`MethodHeaderNode`) guarda la estructura, el nombre solo y `este` (`receiver`), que no está en `parameters` porque no se escribe; `receivedParameters` da todos. La llamada es un `MethodCallNode`, y no un `FunctionCallNode`, porque su nombre no dice qué función es: el análisis semántico la refiere a todos los métodos que se llaman así (`methodsNamed`), y cuál es se decide al ejecutar.
- **`y` y `o`.** Son operadores, salvo con un punto delante o con `:` detrás. El lexer los entrega entonces como identificadores, así que el resto del proyecto no los distingue de otro nombre.

### Inclusión de archivos

Esta sección trata los archivos; las bibliotecas comparten la cabecera y se describen [al final](#inclusión-de-bibliotecas).

La regla del programa es `program ::= { incluir "ruta" } { estructura | sentencia }`: la cabecera sólo admite inclusiones. Un `incluir` en otro lugar es un error de sintaxis con un mensaje propio. `incluir` es una palabra reservada.

`IncludeNode` guarda la ruta como literal de cadena en `path`. Vive en `ProgramNode.includes`, fuera de `statements`, así que los visitantes de sentencias no lo ven; un programa sin cabecera tiene `includes = []`. `includePathProblem` (`src/ast/core/IncludeNode.js`) decide si la forma de la ruta es válida sin consultar el disco, y el análisis semántico produce `CLRS_INCLUDE_INVALID_PATH` si no lo es.

El frontend analiza un archivo a la vez. `src/language/linking/` reúne los archivos de un programa:

| Pieza | Responsabilidad |
|---|---|
| `SourcePaths` | Rutas normalizadas: barras `/`, unidad en mayúscula y destino de cada ruta escrita. |
| `SourceResolver` | Puerto con `canonicalize(ruta)` y `read(sourceId)`; `listDirectory(carpeta)` sólo lo usa el [proyecto de requisitos](requirements.md#proyecto). `NodeSourceResolver` lee el disco, `VSCodeSourceResolver` prefiere el buffer abierto y `MemorySourceResolver` sirve a las pruebas. |
| `ProgramLinker` | `linkProgram` carga cada archivo una vez, con sus dependencias antes que él, y detecta duplicados, ciclos y archivos ausentes. |
| `LinkedSemantics` | `analyzeLinkedSemantics` analiza el programa completo y lleva los errores de cada archivo incluido a la línea `incluir` del archivo analizado. |
| `IncludeHeader` | Lee la cabecera aunque el resto del archivo tenga errores y calcula la ruta relativa de una inclusión nueva. |

Los archivos se enlazan por su AST, no por su texto. Cada ubicación conserva su línea original y lleva `sourceId`, la ruta canónica de su archivo (`src/language/SourceIdentity.js`). Un análisis sin `sourceId` produce las mismas ubicaciones que antes.

`LinkedProgram` contiene las unidades en orden de ejecución y un AST combinado. Sus reglas son:

- **Identidad:** dos escrituras de una ruta que llegan al mismo archivo son el mismo archivo. Repetirlo en una cabecera es un error; llegar a él por dos caminos, no.
- **Visibilidad:** `visibleFrom(sourceId)` contiene el archivo y todo lo que incluye, de forma transitiva. `SemanticBinder` filtra con ella los nombres globales, así que un archivo nunca ve al que lo incluye.
- **Choques:** si dos archivos que no se ven declaran la misma función, estructura o variable global, `CLRS_INCLUDE_COLLISION` se ubica en el `incluir` que los reúne. Redeclarar una función visible es `CLRS_DUPLICATE_FUNCTION`; asignar una variable visible la reasigna.
- **Errores de enlace:** si el enlace falla, no se informan los errores semánticos, que podrían ser su consecuencia. El modelo se construye de todos modos para que el editor pueda navegar.

`test/fixtures/include-corpus.v1.json` describe programas de varios archivos con su salida o sus diagnósticos. `test/include.corpus.test.js` comprueba que la compilación, la ejecución y el editor coincidan en cada uno.

### Inclusión de bibliotecas

Las bibliotecas, como en `incluir "clrs.lib.std"`, usan la misma instrucción y el mismo `IncludeNode`. `isLibraryPath` reconoce un nombre sin carpetas ni extensión `.clrs`; `isLibraryModule` (`src/standard-library/LibraryNames.js`) decide si ese nombre existe. `ast` no importa la biblioteca estándar, así que las dos comprobaciones se reúnen en `includeProblem` (`src/semantic/IncludeValidation.js`).

- **Sin archivos:** una biblioteca no se lee del disco ni es una unidad de `LinkedProgram`. Un programa que sólo incluye bibliotecas no se enlaza y funciona sin guardar.
- **Visibilidad:** cada función integrada pertenece a una biblioteca (`libraryModuleOf`). Sus símbolos viven en `environmentScope`, el ámbito exterior al global, y un archivo los ve si la biblioteca está en `librariesFrom(sourceId)`: las de su cabecera y las de los archivos que incluye, de forma transitiva. Usar una función que el archivo no ve es `CLRS_LIBRARY_NOT_INCLUDED`.
- **Nombres libres:** declarar una función con el nombre de una integrada la oculta sólo en los archivos que ven esa versión. Los demás siguen usando la de la biblioteca.
- **Emisión:** `SemanticModel.usedFunctions(biblioteca)` decide qué funciones estándar lleva el JavaScript. La capacidad gráfica depende de la inclusión, no de las llamadas.

### AST

Los nodos concretos viven en:

- `src/ast/declarations/`;
- `src/ast/expressions/`;
- `src/ast/statements/`.

`ASTVisitor` ofrece el recorrido base. Los analizadores y generadores deben extender esa abstracción o delegar en visitantes específicos, evitando volver a interpretar el CST. `ArrayExpressionNode` conserva una lista ordenada de expresiones en `elements`; cada elemento puede ser otro `ArrayExpression`, una llamada, un acceso, un literal o cualquier otra expresión válida. La ubicación de un nodo abarca exactamente su texto, del primer al último símbolo escrito (`LocationHelper`): un `si`, un ciclo o una función terminan con la última instrucción de su cuerpo, sin las líneas vacías ni los comentarios que siguen.

`ASTBuilder` sólo recibe el CST completo; no consulta ni modifica el estado del parser.

### Semántica

El análisis semántico recorre el programa una sola vez. Los cuerpos de las funciones se resuelven al final, pero los errores se entregan en el orden del archivo:

| Componente | Función |
|---|---|
| `SemanticBinder` | Recorrido único en orden de evaluación: declara o reasigna variables, abre los ámbitos de bloque y resuelve usos, llamadas y referencias. |
| `ValueTypes` e `IndexingRules` | Las clases de valor que puede tener cada expresión, y los usos de `nombre[índice]` que fallarían siempre. |
| `CallRules` | Las llamadas que no dan un [argumento por parámetro](#argumentos). |
| `LibraryTypeRules`, `PointerRules` y `FieldRules` | Los usos de tipos, punteros y campos de la [biblioteca de memoria](../memory/library-3.0.md) que fallarían siempre. |
| `OwnerFlow` | Qué variables, campos y funciones pueden tener la [propiedad](../memory/library-3.0.md#6-propiedad) de un bloque de memoria. Lo usan el compilador y el análisis de costo, no el editor. |
| `CallTargets`, `PointedStructures` | A qué funciones del programa puede llevar cada llamada, y a qué estructuras cada puntero. Sólo los usa el [análisis de costo](../analysis/complexity.md#programas-con-punteros). |
| `SemanticAnalyzer` | Construye el contexto con `bindSemanticContext`, agrega la semántica GUI y produce `SemanticModel`. |
| `SemanticNavigationIndex` | Índice para símbolos, definiciones, referencias y rename. |

Las variables tienen ámbito de bloque. El programa y cada función son regiones; los cuerpos de `si`, `sino si`, `sino`, `mientras` y `para`, y el propio ciclo `para` para su variable de control, abren ámbitos de bloque (`SemanticScopeType.BLOCK`). Asignar un nombre visible en la misma región lo reasigna; un nombre nuevo se declara en el bloque actual. Leer una variable antes de su primera asignación produce `CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT` y leerla fuera de su bloque, `CLRS_VARIABLE_OUT_OF_SCOPE`; ambos llevan en `data` la variante (`shadowsOuter`, `loopVariable`). Los cuerpos de función se recorren al cerrar su región exterior, de modo que leen el ámbito exterior completo como un cierre; un nombre que una función asigna es local en toda ella. Las funciones no pueden redeclararse con el mismo identificador. El paso de un `para` es una magnitud mayor que cero: un paso literal `0` o negativo produce `CLRS_FOR_STEP_NOT_POSITIVE` y uno que no es número (cadena, lógico, nulo, arreglo), `CLRS_FOR_STEP_NOT_NUMBER`; ambos llevan en `data` el motivo, el valor o literal y la dirección (`descending`). Un paso calculado se comprueba al ejecutar. El recorrido semántico desciende por todos los elementos de un literal de arreglo: las referencias, llamadas, diagnósticos de identificador indefinido, definiciones, rename, tokens semánticos, hover y firmas utilizan el mismo `SemanticModel`, incluso en dimensiones anidadas. El analizador no pretende ser un sistema de tipos estático completo.

Una variable puede cambiar de tipo con una asignación, pero nada se convierte en arreglo por usarlo como si lo fuera. Escribir en una posición (`A[i] = v`, `leer A[i]`) **lee** la variable: no la declara, y dentro de una función cambia el arreglo exterior. Si el arreglo no existe produce `CLRS_ARRAY_NOT_INITIALIZED`, una sola vez por nombre. `ValueTypes` reúne todas las asignaciones de cada nombre, sin seguir el orden en que ocurren, y `checkIndexing` avisa con `CLRS_INVALID_INDEXING` si lo indexado nunca es un arreglo (o una cadena, al leer), o si el índice nunca es un entero desde cero. Lo que depende de un parámetro, de otro archivo o de un cálculo se comprueba al ejecutar. Los mensajes son los mismos en los dos casos, porque salen de [`ValueRules.js`](../../src/language/ValueRules.js). Un objeto de JavaScript, como `process`, conserva sus propias reglas y admite el nombre de una propiedad.

### Argumentos

Una llamada da un argumento por parámetro. [`checkCalls`](../../src/semantic/CallRules.js) revisa las llamadas a funciones propias, incluidas o de biblioteca, y las de `AfirmarError`, cuyos argumentos van en un arreglo; `checkFields` hace lo mismo con los métodos. El error es `CLRS_ARGUMENT_COUNT` y señala los argumentos que sobran o, si faltan, la llamada. `Principal` se llama sola, así que declarar en ella un parámetro es el mismo error.

- El texto sale de [`explainArguments`](../../src/standard-library/CallArguments.js), que usan también el formulario de llamadas del diagrama y las condiciones del depurador.
- Los parámetros de una función de biblioteca son los de su firma. Uno que se puede omitir lo dice su contrato, con `isOptional`: sólo la `cantidad` de `Reservar` y de las que reservan como ella.
- Lo que no se sabe al analizar se comprueba al ejecutar, con el mismo mensaje sin los nombres de los parámetros: la función que contiene una variable y, si varias estructuras tienen un método con el mismo nombre, a cuál se llama.
- Las funciones de JavaScript, como `Number`, no se revisan.

### Análisis, diagnóstico y catálogo

`LanguageAnalysis` ofrece dos operaciones independientes de la ejecución:
`parse(sourceCode)` devuelve el frontend y `analyzeAST(ast)` construye el
modelo semántico. La compilación conserva las excepciones originales; el
editor las proyecta con `LanguageDiagnosticsService` y `LanguageDiagnostic`
a registros de código, fase, severidad y ubicación. Ninguna de esas fases
genera JavaScript, prepara GTK o inicia procesos.

`src/api/shared/standard-library.js` expone los contratos, firmas, ayuda y
metadatos de las funciones estándar y GUI. Consultar un contrato no implica
que el runtime de la función esté disponible. El catálogo declarativo vive en
`src/standard-library/`; sus consumidores del núcleo importan los módulos
de esa área directamente. La implementación permanece en el runtime que
ensambla el compilador. El control de arquitectura impide que el lenguaje o
el catálogo lleguen, incluso indirectamente, a esas implementaciones.

El diagramador construye su modelo en el Host. De un documento completo usa el
AST y los diagnósticos de la [sesión documental](../editor/services.md#sesión-documental-compartida);
una parte elegida se analiza aparte con `isFragment`, que admite sangría en su
primera instrucción y la toma como el nivel de todas. La vista recibe el modelo,
nunca el AST ni el modelo semántico.

---

