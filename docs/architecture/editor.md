# El editor y los errores

Quién da cada ayuda del editor, qué se guarda de cada documento y cómo se presentan los errores.

## Quién da cada ayuda

| Ayuda | Quién la da |
|---|---|
| Errores y avisos, esquema, definiciones, referencias y llamadas, sugerencias, explicaciones, firmas, indicaciones, cambio de nombre, formato, correcciones y rutas de `incluir` | [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md), con `clrs lsp`. Cómo llega a VS Code está en [CLRS SDK desde la extensión](sdk.md#las-ayudas-del-editor) |
| Colores según lo que es cada nombre | CLRS SDK, junto con los de los comentarios de requisitos |
| [Requisitos](../tools/requirements.md#editor): avisos, sugerencias, ayuda y navegación | La extensión: `CLRSRequirementDiagnosticsProvider` y `CLRSRequirementIntelligenceProvider` |
| Costo sobre cada función y en cada línea | La extensión: `CodeLensProvider` y `DecoratorProvider`, con el análisis de `DocumentAnalysisService` |

## Sesión documental compartida

`DocumentAnalysisService` conserva como máximo un snapshot por URI en una caché
LRU global de 16 entradas. Un snapshot representa exactamente una versión y su
texto. Contiene:

- código fuente;
- AST;
- modelo semántico, también con errores semánticos: sólo falta si el documento no se
  pudo leer, y `ok` dice si es correcto. Se calcula la primera vez que alguien lo pide;
- diagnósticos;
- análisis de costo perezoso.

El costo, el diagrama y el informe
reutilizan el snapshot.

`analyzeDocumentAsync(document, { signal })` permite a varios lectores esperar la misma tarea por
revisión, con cancelación independiente.

Al editar, se registra la nueva versión antes del debounce y se cancela el
trabajo anterior. Cerrar invalida la sesión; reabrir la misma URI puede empezar
con una versión menor sin que la sesión previa recupere la caché. Incluso si la
LRU expulsa un snapshot, el servicio conserva la identidad de la revisión
abierta hasta que se cierra.

La cancelación retira el análisis en cola y descarta resultados que llegan
tarde. Los adaptadores comprueban la revisión antes de publicar informes o errores.

Cuando cambia un archivo incluido, en el editor o en el disco, CLRS SDK avisa de qué documentos lo usan, y
`invalidateDocuments(claves)` descarta sus snapshots: sus costos y diagramas se actualizan sin editarlos. `VSCodeSourceResolver` lee
los archivos incluidos del editor, si están abiertos, y los demás del disco.

## Los nombres de las bibliotecas

Los nombres públicos de las bibliotecas y la función de entrada `Principal` se definen una sola vez en
`src/standard-library/LibraryNames.js`. El diagrama y el análisis de costo los obtienen de ahí; el código de la extensión los importa
mediante `src/api/shared/standard-library.js`. `test/library.names.test.js` impide volver a escribir un nombre público como literal
fuera de ese módulo, y `test/library.functions.test.js` exige que sean los de CLRS SDK. La gramática de colores es un
archivo declarativo: `test/editor.library.names.test.js` comprueba que coincida exactamente con la biblioteca.

Los fragmentos sólo escriben lo que el SDK no sugiere, como un ciclo o una prueba completos. Uno que repitiera una función saldría dos veces en
la lista, y sin incluir su biblioteca: lo impide la misma prueba.

Si un archivo declara una función con el nombre de una de biblioteca que ve, sus llamadas y las de los archivos que lo incluyen usan
la del programa. Para el costo, `src/complex/FunctionNameIsolation.js` trabaja sobre una copia del árbol en la que los nombres que
llevan a la función del programa tienen una marca invisible, de modo que el costo de la biblioteca no se aplique a la propia. El modelo
semántico decide a cuál se refiere cada uno; la marca se retira antes de presentar el informe, el CodeLens y el costo en línea.

## La ayuda de una función

La arma [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md#la-ayuda-de-una-función), y es la misma al pasar el puntero, en una sugerencia y al escribir la llamada. La extensión sólo le da color: la firma, `Función Longitud(estructura) → Número`, llega como código de CLRS, y la regla `signature` de la [gramática](../../extension/syntaxes/clrs.tmLanguage.json) distingue qué es, su nombre, sus parámetros y lo que devuelve. En la lista de sugerencias, a la derecha de un nombre sólo va la biblioteca que falta incluir.

La ayuda de una función, un tipo, una estructura, un campo o un método dice qué hace en CLRS, igual en todas las bibliotecas. No nombra otros lenguajes: `Reservar` no menciona `malloc`. Quien viene de C, Rust o Go encuentra los equivalentes en la documentación, junto a la explicación de cada concepto; los de `clrs.lib.mem` están en [su documento](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/memory.md#de-dónde-sale-cada-regla). [`library.functions`](../../test/library.functions.test.js) comprueba la ayuda de todas las funciones, y [`library.names`](../../test/library.names.test.js), los fragmentos.

## Integración declarativa

| Recurso | Ruta |
|---|---|
| Gramática TextMate | `extension/syntaxes/clrs.tmLanguage.json` |
| Configuración de lenguaje | `extension/language-config/language-configuration.json` |
| Snippets | `extension/snippets/*.code-snippets` |
| Contribuciones | `package.json` |

La gramática da a cada pieza el mismo color en cualquier sitio: salvo los comentarios de bloque y las
cadenas, ninguna regla depende de lo que la rodea. `y`, `o` y `no` van con las palabras del lenguaje,
antes que los nombres. [`syntax.colors`](../../test/syntax.colors.test.js) escribe piezas al azar y
exige que su color corresponda a lo que son, también en programas completos que lee el SDK.

## Los errores de un programa

[Los da CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md#errores), con un código que no cambia, su texto y su lugar. El editor los publica
[según llegan](sdk.md#las-ayudas-del-editor), y el diagrama y el informe muestran los mismos. Los avisos que no impiden
ejecutar un programa sólo aparecen en el editor.

`CLRS_LIBRARY_NOT_INCLUDED` está en cada uso de una función cuya biblioteca no ve el archivo. Dice cuál falta, y eso usa la corrección
rápida.

## Los errores de la extensión

La jerarquía de `src/errors/` separa fase, código, lugar y a quién le sirve cada error:

| Familia | Uso |
|---|---|
| `ApplicationError` | Lo que se pidió no se puede hacer, o falta algo para hacerlo |
| `DiagramEditingError` | Una edición del diagrama que no se puede aplicar, con lo que hay que cambiar |
| `ComplexAnalysisError`, `DiagramGenerationError`, `ASTVisitorError` | Fallos internos |

Un fallo interno muestra un mensaje en español sin detalles; lo que hace falta para corregirlo va al registro de la extensión, con sus
causas ([`ErrorFormatter.js`](../../src/errors/ErrorFormatter.js)).
