# Compilación y ejecución

Cómo un programa CLRS se convierte en JavaScript y se ejecuta. Un programa gráfico prepara antes
su propio GTK, como describe el [pipeline GUI](../gui/runtime-pipeline.md). El proyecto que crea
**Generar código JavaScript** se explica en la [guía de la exportación](../gui/javascript-export.md),
con el detalle de los [programas de consola](cli-executable-export.md) y de los
[gráficos](../gui/portable-executable-export.md).

## Compilación, transpilación y ejecución

[`CompilationService`](../../src/compiler/services/CompilationService.js) es la fachada principal. Extiende [`ProgramCompilationService`](../../src/compiler/services/ProgramCompilationService.js), que compila y ejecuta sin el análisis de costo y es la que usa la CLI:

```text
Consumidor                                             Componente              Respuesta
──────────────────────────────────────────────────────────────────────────────────────────────────────
compileSource(source, path)                          → LanguageFrontend      → AST validado
analyze(ast)                                         → SemanticAnalyzer      → modelo semántico
generate(ast, semanticModel, generationContext)      → JavaScriptGenerator   → JS y capacidades, sin escritura
writeArtifact(artifact)                              → FileSystemEmitter
Sólo al ejecutar:
  run(artifact)                                      → NodeProgramRunner     → salida o error localizado
  liberar archivos privados                          → FileSystemEmitter
```

### Componentes

| Archivo | Responsabilidad |
|---|---|
| `CompilationArtifact.js` | Une AST, origen, JavaScript generado y destino. |
| `JavaScriptGenerator.js` y `GenerationContext.js` | Emisión sin IO; el contexto inmutable nombra los helpers de cada artefacto. |
| `JavaScriptIdentifierResolver.js` | Proyecta bindings CLRS a identificadores JavaScript internos y libres de colisiones. |
| `ArtifactMaterialization.js` y `FileSystemEmitter.js` | Persistencia posterior a la generación. La ejecución posee su directorio temporal. |
| `NodeProgramRunner.js` | Lanza el hijo Node.js con argumentos separados y adapta el resultado a la terminal. |
| `RuntimeLocationInstrumentation.js` | Mapea errores JavaScript a ubicaciones CLRS. |
| `RuntimeStateInstrumentation.js` | Captura estado para trazas y DAP. |
| `RuntimeSourceTable.js` | Índice de cada archivo incluido; lo comparten las instrumentaciones de ubicación, estado y cobertura. |
| `ProgramRuntimeSource.js` | Ensambla código autónomo: [reglas de los valores](#valores-y-arreglos), entrada, salida, estado, traza, depuración y las funciones de la biblioteca estándar que usa el programa, con las que ellas llaman (`StandardFunctionsSource.js`). El uso proviene de `SemanticModel.usedFunctions`. Sin esa lista, el runtime lleva la biblioteca completa. |

Las exportaciones permanentes solicitadas por **Generar código JavaScript** se
ubican bajo `app/<nombre-del-programa>/`. El nombre de carpeta y el archivo de
entrada comparten un identificador legible y portable derivado del nombre del
documento. La misma identidad canónica resuelve la raíz `app`, el directorio del
proyecto, el archivo de entrada y su ruta final para las ramas GUI y no GUI, sin
la clave interna de la ejecución. Las exportaciones usan una clave léxica
estable dentro del entry para que repetir la generación no cambie el código.
En cambio, cada ejecución temporal tiene una identidad propia y un
`program.mjs` de creación exclusiva dentro de un directorio creado por
`mkdtemp`. No se escribe ese archivo en el proyecto ni se cambia el
directorio de trabajo del programa interactivo.

El [adaptador temporal](../../src/infrastructure/process/TemporaryRunFiles.js)
valida que el directorio y sus archivos pertenezcan al lanzamiento.
`runSource` libera el directorio en éxito, error o cancelación. Quien llama a
`compileSource` con `temporary: true` para inspeccionar un artefacto sin
ejecutarlo debe liberarlo con `releaseTemporaryFiles()`.

Si VS Code o la terminal se cierran de golpe, una carpeta puede quedar sin
borrar. Al cerrarse, la extensión borra sin espera las de ejecuciones
terminadas. `removeAbandonedRunFiles`, diez segundos después de abrir VS Code,
retira las `clrs-run-`, `clrs-terminal-` y `clrs-pruebas-` que llevan un día sin
cambios y cuyo proceso, que va en su nombre, ya no existe.

`JavaScriptExpressionVisitor` transpila recursivamente cada `ArrayExpression` a un literal JavaScript equivalente. Esto permite usar arreglos vacíos, valores anidados y expresiones en asignaciones, argumentos, retornos y llamadas de biblioteca sin introducir una ruta de ejecución especial. Cada evaluación materializa las colecciones internas como arreglos independientes y conserva la instrumentación de ubicación, estado y cobertura del código CLRS original.

El Webview consume el modelo de diagrama del Host; no necesita una fachada propia de parsing. Las nuevas capacidades deben usar `LanguageFrontend` y `CompilationService`.

### Programas de varios archivos

`prepareSource(sourceCode, sourcePath)` analiza el archivo solo si no tiene cabecera. Si [incluye otros](frontend.md#inclusión-de-archivos), los enlaza con el `sourceResolver` del servicio y devuelve el AST combinado, su modelo semántico y la tabla de archivos (`LinkedProgram.runtimeSources`). La ruta del archivo es obligatoria en ese caso, porque las inclusiones parten de su carpeta.

El resultado es un solo JavaScript, también en **Generar código JavaScript**. El código de cada archivo aparece en orden de ejecución. `Principal` se ejecuta en el lugar de su declaración, como en un programa de un solo archivo, y termina antes de que comience el archivo siguiente.

Las ubicaciones de los archivos incluidos llevan `sourceIndex`, su posición en la tabla; las del archivo principal no lo llevan. La tabla sólo contiene nombres relativos al archivo principal, nunca rutas absolutas, porque el JavaScript puede distribuirse. El código generado para un programa de un solo archivo no cambia.

Un error de ejecución en un archivo incluido se presenta como «Archivo lib/util.clrs, línea 3, columna 29». El programa generado no mide su cobertura; sólo lo hace al [ejecutar sus pruebas](../testing/library-3.0.md#panel-de-pruebas-de-vs-code), en los archivos que se prueban.

### Presentación de terminal y tiempo de ejecución

La terminal integrada inicia el mismo CLI con una orden fija de Node y pasa
las rutas como datos; no interpola el nombre del archivo en el comando del
shell. Así conserva `leer` y deja visible el resultado al terminar. DAP
inicia Node directamente como proceso raíz de una terminal, con argumentos
separados. La capa
`src/application/presenters/TerminalUI.js` centraliza símbolos, separadores,
colores y controles de línea. `ConsolePresenter` presenta errores anteriores
al lanzamiento; `NodeProgramRunner` presenta el encabezado y resultado del
proceso generado. Los errores que el runner ya presentó no se repiten.

```text
● CLRS Runtime
────────────────────────────────────────────────────────────
▶ programa.clrs

Hola, CLRS

────────────────────────────────────────────────────────────
✓ Estado: Correcto
⌛︎Tiempo: 180 ms
```

`escribir` conserva su contenido, sin prefijos ni colores añadidos. `leer`
utiliza la entrada estándar existente. Los símbolos de resultado son `✓`
para éxito, `✕` para error y `■` para cancelación; `!` representa advertencias.
Los colores sólo se aplican a mensajes de CLRS en TTY. `NO_COLOR` elimina el
color, conservando actualizaciones de línea si la salida sigue siendo TTY.
Una salida redirigida contiene texto sin ANSI ni frames de animación.

El tiempo usa `process.hrtime.bigint()` entre los eventos `spawn` y `close`
del hijo y se redondea a milisegundos. Incluye la vida del proceso Node,
incluyendo inicialización, entrada humana y ventanas GUI abiertas. Excluye
lexer, parser, semántica, transpilación, preparación del runtime privado y
limpieza posterior. Se presenta en éxito, error de runtime o cancelación
cuando el proceso comenzó; los errores previos o de arranque no tienen tiempo.

### Procesos, entorno y cancelación

Los lanzadores Node no invocan un shell para el programa generado. Cada
lanzamiento recibe una copia de su entorno. El CLI y los probes retiran
`NODE_OPTIONS`, `NODE_PATH` y `ELECTRON_RUN_AS_NODE`; el modo interactivo
conserva el resto del entorno de usuario. Las [pruebas](../testing/library-3.0.md)
reciben una lista reducida de variables y siempre la misma semilla, y no leen
de la consola. Sólo las pruebas GUI conservan además las variables necesarias
de la sesión gráfica. Una prueba depurada añade los archivos de su traza y de
su control; no vuelve al entorno general de la consola.

El CLI pasa la traza y el control al hijo sin modificar `process.env`.
VS Code y Testing API asignan rutas privadas a cada lanzamiento. La vista
del diagrama sigue mostrando la sesión activa; esto no cambia el formato de
eventos ni convierte al proceso hijo en una sandbox. Si se invoca el CLI
directamente con `--trace-file`, el llamador debe elegir una ruta distinta
por ejecución. Un programa escribe ahí un evento por paso; un archivo de
pruebas, uno por cada resultado, con sus pasos.

Detener un lanzamiento cancela su propio hijo. El recorrido interactivo
envía una señal de terminación y escala si no cierra; las pruebas mantienen
sus límites de tiempo y salida. Los procesos no interactivos que pueden
crear probes gestionan el grupo de procesos en POSIX o el árbol en Windows.
Los límites de captura no recortan la salida que el usuario ve en una
terminal interactiva.

`GuiRuntimeProgressPresenter` y `TerminalSpinner` presentan la preparación
anterior al proceso, según el [contrato GUI](../gui/runtime-pipeline.md#61-experiencia-de-primera-ejecución).
La exportación JavaScript autónoma no incorpora esta interfaz del CLI.

### Identificadores higiénicos

CLRS y JavaScript no comparten el mismo espacio válido de identificadores. Nombres legítimos en CLRS como `var`, `function`, `class` o `await` no pueden emitirse literalmente como bindings JavaScript. Además, un identificador de usuario como `console` o `process` podría colisionar con el runtime aun sin ser una palabra reservada.

La compilación resuelve este límite mediante `JavaScriptIdentifierResolver`:

1. `SemanticAnalyzer` produce el símbolo y ámbito de cada identificador.
2. Cada binding definido por el usuario recibe un nombre interno determinista en un espacio que no puede escribirse desde la gramática CLRS.
3. Los visitantes JavaScript usan ese nombre en declaraciones, parámetros, accesos, ciclos y llamadas.
4. Los símbolos externos y las funciones de la biblioteca estándar conservan su nombre de runtime.
5. `RuntimeStateInstrumentation` publica las claves CLRS originales aunque lea el binding interno.

Por ejemplo, la fuente:

```clrs
function(var)
    class = var + 1
    retornar class
```

se emite conceptualmente como:

```js
function $clrs$0$f$66756e6374696f6e(
    $clrs$1$p$766172 = null
) {
    let $clrs$1$v$636c617373 =
        add_clrs($clrs$1$p$766172, 1);
    return $clrs$1$v$636c617373;
}
```

La asignación que declara una variable emite `let` y las siguientes la reasignan sin volver a declararla (`declaresJavaScriptBinding`). La variable de control de un `para` se declara en la cabecera (`for (let i = …)`) salvo que ya existiera; entonces el ciclo la reutiliza. Escribir en una posición no declara nada. El nombre interno depende de la función que contiene al símbolo, no de su bloque: dos bloques hermanos pueden reutilizar un nombre sin conflicto. Si una función lee una global que todavía no se asignó, el error de JavaScript se presenta como «La variable «g» se usó antes de asignarle un valor.». Sólo el uso del generador sin modelo semántico conserva `var`, porque entonces no hay ámbitos que decidan la declaración.

El incremento de un `para` suma (`hasta`) o resta (`bajahasta`) su paso (`forStepValue`). Sin cláusula es el 1 implícito; un paso literal mayor que cero se emite tal cual; un paso calculado se envuelve en `checkForStep_<clave>(…)` ([`RuntimeLoopSource.js`](../../src/compiler/runtime/source/RuntimeLoopSource.js)), que se evalúa en cada vuelta y detiene el programa con «El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta valió 0.» si el valor no es válido. La ubicación del error es la expresión del paso. Todo paso que no sea un número ni esté entre paréntesis se agrupa, para que `bajahasta … paso a - b` reste `(a - b)` completo.

### Valores y arreglos

[`createValueRules`](../../src/language/ValueRules.js) dice qué se puede hacer con cada valor y cómo se escribe: qué es un índice válido, qué tiene posiciones, cómo se suma o se une, cómo se copia y qué mensaje explica cada error. Su fuente se incluye en el JavaScript generado, y el editor, el depurador y la biblioteca de pruebas usan la misma función. Por eso un programa, una prueba, una condición de breakpoint y un proyecto exportado se comportan igual.

- `A[i]` se emite como `readItem(A, i, "A")` y `M[i][j]` como `readCell(M, [i, j], "M")`; al escribir, `writeItem` y `writeCell`. Una posición sin valor da `null`, que es `NULO`.
- `a + b` se emite tal cual si `ValueTypes` demuestra que JavaScript da el mismo resultado, y como `add(a, b)` si alguno puede ser un valor que CLRS escribe distinto, como `VERDAD`.
- `escribir` convierte sus valores con `toText` y entrega una sola cadena a la consola. No usa el formato de Node, que daba otro sentido a `%d` y recortaba los arreglos largos.
- Una función sin `retornar` da `null`.
- Una llamada da siempre un argumento por parámetro: [lo comprueba el análisis](frontend.md#argumentos). `f(1)`, si `f` es una variable, se emite como `called(f, 1, "f")(1)`, que compara los argumentos con los parámetros de la función que contiene; una función de biblioteca usada como un valor pasa por `asValue`, que recuerda cuántos admite. `callMethod` hace lo mismo con los métodos.

Un programa que usa `clrs.lib.mem` empieza además con `"use strict"`: [al construir el ejecutable](cli-executable-export.md#cómo-se-comprueba) deja de ser un módulo.

Las funciones de la biblioteca comprueban su primer argumento y explican qué necesitan. El depurador evalúa esas mismas funciones, no una copia: lleva las que no cambian nada (`PURE_STANDARD_FUNCTIONS` y, con memoria, `PURE_MEMORY_FUNCTIONS`).

### Liberación automática

Un bloque de memoria con [propiedad](../memory/library-3.0.md#6-propiedad) se libera cuando termina la variable que lo tiene. [`OwnershipInstrumentation`](../../src/compiler/runtime/OwnershipInstrumentation.js) lo emite sólo donde [`OwnerFlow`](../../src/semantic/OwnerFlow.js) dice que puede haber uno:

```js
const $clrs$owners1 = openOwners_clrs();
try {
    let $clrs$1$v$61 = $clrs$owners1.set("a", ReservarConPropiedad.call(…));
    …
} catch ($clrs$error) {
    throw $clrs$owners1.abandon($clrs$error);
} finally {
    $clrs$owners1.close();
}
```

- Cada bloque de código con variables que pueden ser dueñas abre su ámbito. Los nombres son distintos porque un bloque interior puede cambiar una variable de otro que lo contiene. Las variables del nivel principal usan `globalOwners`, que termina con el programa.
- `b = a` se emite como `set("b", unowned(a, "a"))`: `unowned` detiene el programa si `a` tiene la propiedad de su bloque. Una llamada no lo necesita, porque lo que devuelve no tiene dueño todavía.
- Lo que da una llamada y no se guarda, como en `Crear().clave`, se anota con `keep` y se libera con `settle` al terminar la instrucción.
- Un bloque compartido se emite igual. Que un dueño termine no siempre lo libera: eso lo decide el gestor, que cuenta cuántos quedan.
- Un préstamo ocupa una variable igual que un bloque, y termina con ella. `F(p)` se emite como `F(passed(p, "p"))`, que lo presta a su vez.
- `close` puede detener el programa, si termina un dueño que sigue prestado. Si el bloque de código ya terminaba por un error, `abandon` lo libera todo sin tapar ese error. Para que la ubicación sea la de la función, y no la de quien llamó, una función así vuelve a la ubicación anterior en su propio `finally`, y no en cada `retornar`.

Un programa sin propiedad, y las funciones que no pueden tenerla, se emiten como siempre.

### Métodos

La estructura se define con sus métodos, y cada uno es una función más que recibe primero `este`:

```js
const $clrs$0$s$… = defineStructure_clrs("Cuenta", [["saldo", Entero32]], { "Depositar": $clrs$0$f$… });
callMethod_clrs($clrs$2$v$…, "Depositar", "ahorro", {"startLine":14, …}, 50);
```

`callMethod` busca el método en la estructura a la que apunta el puntero, cuando ya se calcularon los argumentos, y le entrega `este`. Si el bloque tiene propiedad, `este` es un uso del bloque que termina con el ámbito de la función, como un préstamo. Una llamada lleva `await` si alguno de los métodos con ese nombre puede esperar.

### Funciones que esperan

`leer`, los archivos y los diálogos suspenden el programa; lo demás no. [`findSynchronousFunctions`](../../src/semantic/SynchronousFunctions.js) reúne las funciones que nunca esperan, también a través de las que llaman, y sólo las demás se emiten con `async` y `await`. Una llamada a algo que se desconoce, como un parámetro, espera por si acaso. Los programas gráficos conservan las esperas, salvo en las respuestas que GTK exige en el acto.

### Ubicación de cada paso

`setRuntimeLocation` guarda la línea y la columna en números, y el objeto que las describe sólo se crea si alguien lo pide: un error, la traza o el depurador. Al volver de una función, `returnTo` recupera la ubicación de quien la llamó, así que un error posterior en la misma línea se atribuye a esa línea y no al final de la función. Las lecturas de variables para depurar se preparan sólo si alguien sigue la ejecución (`runtimeIsObserved`).

### Entrada

Con la entrada redirigida, todos los `leer` comparten una sola lectura. En una terminal, cada `leer` abre la suya y la cierra al terminar, para que Ctrl+C detenga el programa mientras calcula; las líneas que sobran al pegar varias quedan para los siguientes. Si la entrada se acaba, el programa termina con un error en la línea del `leer`.

### Qué cambia en el código fuente

Este lowering no reescribe el código fuente ni modifica el AST. Diagnósticos, navegación, Inlay Hints, diagramas, complejidad, marcos DAP y variables depuradas continúan mostrando `function`, `var` y `class`. Sólo el artefacto JavaScript usa los nombres internos. Los consumidores que ya poseen un `SemanticModel` deben entregarlo al generador para evitar repetir el análisis.

---

