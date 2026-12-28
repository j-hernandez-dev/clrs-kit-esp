# Errores y diagnósticos

## Errores y diagnósticos

La jerarquía de `src/errors/` separa fase, código, ubicación, audiencia y mensaje público.

| Familia | Uso |
|---|---|
| `FrontendErrors` / `SyntaxError` | Lexer, parser y construcción del AST. |
| `IncludeError` | Enlace de los archivos de un programa (fase `link`). |
| `SemanticError` | Bindings, referencias y reglas semánticas. |
| `TranspilerError` | Generación JavaScript. |
| `RuntimeExecutionError` | Ejecución e instrumentación. |
| `ComplexAnalysisError` | Costo y clasificación asintótica. |
| `DiagramGenerationError` | Modelo o render del diagrama. |
| `ApplicationError` | Configuración, puertos y orquestación. |

Los proveedores `SpanishLexerErrorMessageProvider` y `SpanishParserErrorMessageProvider` traducen errores causados por código del usuario. Además de decir qué se esperaba, reconocen las equivocaciones más comunes: una palabra reservada usada como nombre, `=` en lugar de `==`, comparaciones encadenadas, dos instrucciones en una línea, cadenas sin cerrar, letras con acento en un nombre, símbolos y declaraciones de otros lenguajes, y caracteres invisibles. Se señala siempre algo escrito: si falta el final de una línea, lo último que hay en ella. Los fallos internos se registran con información técnica sin exponer detalles sensibles en la UI.

### Errores de inclusión

La ubicación principal de un error de `incluir` siempre está en el archivo que se analiza. Si el problema está en un archivo incluido, el error señala la línea `incluir` por la que se llegó a él y `related` lleva el mensaje y la ubicación reales.

| Código | Situación |
|---|---|
| `CLRS_INCLUDE_INVALID_PATH` | La forma de la ruta no se admite; `data.reason` dice por qué (`empty`, `backslash`, `drive`, `network`, `prefix`, `extension` o `library`, si no hay una biblioteca con ese nombre). |
| `CLRS_INCLUDE_NOT_FOUND` | El archivo no existe. |
| `CLRS_INCLUDE_UNREADABLE` | El archivo existe, pero no se pudo leer. |
| `CLRS_INCLUDE_DUPLICATE` | El archivo o la biblioteca se repite en la misma cabecera. |
| `CLRS_INCLUDE_CYCLE` | La inclusión cierra un ciclo; el mensaje muestra el recorrido. |
| `CLRS_INCLUDE_COLLISION` | Dos archivos que no se ven declaran el mismo nombre global. |
| `CLRS_INCLUDE_FAILED` | Un archivo incluido tiene errores propios. |
| `CLRS_INCLUDE_UNSAVED` | El documento del editor no se ha guardado y no tiene carpeta. |
| `CLRS_INCLUDE_UNAVAILABLE` | El entorno no puede leer otros archivos. |
| `CLRS_INCLUDE_ERRORS` | Reúne varios errores de enlace. |

`CLRS_LIBRARY_NOT_INCLUDED` no es un error de enlace: es un `SemanticError` en cada uso de una función cuya biblioteca no ve el archivo. `data` lleva `identifier` y `library`, que usa la corrección rápida.

La consola presenta las ubicaciones relacionadas con `↳ Archivo x, línea N, columna M`, con nombres relativos al archivo ejecutado. El editor las publica como `DiagnosticRelatedInformation`, así que se puede ir a ellas.

La presentación de consola utiliza `TerminalUI` a través de `ErrorFormatter`
y `ConsolePresenter`; mensajes, códigos y ubicaciones mantienen su autoridad
en los errores originales. La política de color y tiempo se describe en
[compilación y ejecución](compilation.md#presentación-de-terminal-y-tiempo-de-ejecución).
Un fallo anterior al lanzamiento conserva el estado `No ejecutado` y no
muestra tiempo. Los fallos del proceso generado muestran `Error` y el tiempo
transcurrido, sin duplicar el diagnóstico que ya presentó el runner.

La cancelación de `LEER` mediante Ctrl+C reconoce el `AbortError` específico
de readline y libera la interfaz de entrada en `finally`. Se presenta como
`Cancelado` y conserva los códigos de salida anteriores. Otros errores de
entrada y señales fatales conservan su clasificación de error.

`StaticDiagnosticsProvider` combina los errores autoritativos del snapshot con diagnósticos derivados que implementan el puerto neutral `diagnose(snapshot)`. La combinación ocurre únicamente en el adaptador del editor, por lo que compilación, runtime y diagramas siguen dependiendo sólo de la validez sintáctica y semántica del documento.

---

