# CLRS en un editor: `clrs lsp`

`clrs lsp` es un servidor: un editor lo abre y le pide ayuda sobre los programas que tiene abiertos. Hablan por LSP
(*Language Server Protocol*), el protocolo común para eso, por la entrada y la salida del comando. La extensión de VS Code
[lo usa](../extension/sdk.md#las-ayudas-del-editor); cualquier otro editor con LSP puede hacerlo también.

```text
clrs lsp
```

## Qué ofrece

Lo mismo que el editor de la 3.0.0:

| Ayuda | En LSP |
| --- | --- |
| Errores y avisos, también de memoria, de pruebas y de lo que no se usa | `publishDiagnostics` |
| Sugerencias: nombres, campos, tipos, funciones de las bibliotecas, palabras, rutas de `incluir` y `@etiquetas` | `completion` |
| Explicación de lo que hay en una posición | `hover` |
| Ayuda de la llamada que se escribe, y el nombre de cada parámetro junto a su argumento | `signatureHelp`, `inlayHint` |
| Ir a la declaración, buscar los usos, esquema y quién llama a quién | `definition`, `references`, `documentSymbol`, `callHierarchy` |
| Cambiar un nombre | `prepareRename`, `rename` |
| Formato | `formatting` |
| Correcciones y explicaciones | `codeAction` |
| Colores según lo que es cada nombre | `semanticTokens/full` |
| Abrir un archivo incluido | `documentLink` |

- **Responde mientras se escribe**, aunque el programa tenga errores.
- **Un archivo incluido que está abierto vale con sus cambios sin guardar.** Si cambia, los documentos que lo usan se vuelven a
  revisar. De los que no están abiertos, pide al editor que avise cuando cambien en el disco. Si uno se borra, deja de contar aunque
  el editor lo conserve abierto.
- **Los errores se publican al hacer una pausa** de 0.3 segundos, para que no aparezcan y desaparezcan con cada letra.
- Los comentarios de requisitos, la complejidad y los diagramas no están aquí: siguen siendo de la extensión.

## Lo que decide el editor

| Qué | Cómo se pide |
| --- | --- |
| Escribir una llamada con sus argumentos marcados | `snippetSupport`, como en cualquier servidor. Sin ello, se escribe sólo el nombre |
| Saber cuándo cambia un programa por uno de los archivos que incluye | `"initializationOptions": { "programChanges": true }`. Llega el aviso [`clrs/programChanged`](#lo-que-no-está-en-lsp) |
| Las explicaciones de lo que no se puede corregir solo | `"initializationOptions": { "explanations": true }`. Llegan como una acción con la orden `CLRS.explainCorrection`, y su argumento tiene `title`, `summary` y `guidance`. El editor las enseña como prefiera |
| Vigilar las carpetas de los archivos incluidos | `didChangeWatchedFiles`, con `dynamicRegistration` y, si puede ser, `relativePatternSupport` |

- Los documentos deben ser del lenguaje `clrs-es`, que es también como se marca el código en las explicaciones.
- Las posiciones cuentan unidades de UTF-16, lo habitual en LSP.
- Al cambiar el nombre de algo que otros archivos podrían usar, el servidor lo recuerda con `window/showMessage`.
- Si algo falla por dentro, esa petición termina con un error y el servidor sigue.

## Lo que no está en LSP

Peticiones propias, por la misma conexión:

| Petición | Qué da |
| --- | --- |
| `clrs/program`, con `textDocument` | Un programa entero: si no tiene errores (`isCorrect`), cuáles tiene (`problems`), sus archivos (`files`) y en qué orden se ejecutan (`order`) |
| `clrs/tree`, con `text` | El árbol de un texto (`tree`), sin mirar lo que incluye, o por qué no se puede leer (`problems`). Con `isFragment`, son unas líneas de un programa, con la sangría que tenían en él |
| `clrs/functions`, con `text` | En qué función está el código de cada línea, también con errores: `[línea, función]`, que vale hasta el siguiente. Fuera de todas es `null`, y un método lleva delante su estructura |
| `clrs/words`, con `text` | Las palabras con color: `[línea, columna, longitud, clase]`. La clase es `keyword`, `function`, `number` o `string` |
| `clrs/tests`, con `text` | Las pruebas de un archivo, en `tests`: su función, cómo se lee, sus etiquetas, si tiene casos y dónde está. Si no se puede leer, `problem`, con el mensaje y la línea |
| `clrs/catalog`, sin parámetros | Las bibliotecas, con sus funciones, y los tipos de la memoria: parámetros, lo que devuelven, qué hacen y cuánto cuestan |

- **Las que llevan `text`** no necesitan que el archivo esté abierto. `clrs/program` también lo admite: entonces contesta sobre ese
  texto, aunque el servidor todavía no sepa que cambió.
- **El primer archivo de `clrs/program` es el documento.** Con un error de sintaxis no hay ninguno. Cada uno lleva su ruta, que es
  `null` si no está guardado, su nombre desde el principal, qué archivos y bibliotecas ve, y su árbol, o `null` si no se puede leer.
- **El árbol de un archivo incluido no se envía dos veces.** Cada uno lleva una marca (`mark`), que cambia con su texto. Las que se
  envían en `known` vuelven sin árbol.
- **El árbol** tiene la forma del de la 3.0.0, que es la que usan los diagramas y la complejidad. Las líneas y las columnas empiezan
  en 1.

Si se pide, llega un aviso, `clrs/programChanged`, con el `uri` de un documento cuando cambia uno de los archivos que incluye, en el
editor o en el disco: lo que se preguntó de él ya no vale. Sólo se envía si se había preguntado algo.

## Rapidez

En un archivo de 1,000 líneas, desde que se cambia una letra hasta que llega la respuesta:

| Qué | Tiempo |
| --- | ---: |
| Explicación, ayuda de una llamada, declaración, usos | 3 ms |
| Formato y correcciones | 4 ms |
| Sugerencias, colores y esquema | 6 ms |
| El árbol del programa, ya leído por JavaScript | 10 ms |

La meta era menos de 50. El árbol preocupaba porque ocupa unas 30 veces más que su programa. Recibirlo y saber a qué se refiere
cada nombre, que es lo que necesitan los diagramas y la complejidad, tarda lo mismo o menos que en la 3.0.0:

| Programa | 3.0.0 | SDK |
| --- | ---: | ---: |
| 1,000 líneas | 21 ms | 20 ms |
| 5,000 líneas | 127 ms | 97 ms |
| 100 líneas que incluyen cinco archivos de 1,000 | 22 ms | 47 ms |

En el último, la 3.0.0 sólo volvía a leer el archivo que se escribe. De los 47 ms, 22 son en el proceso de `clrs`, así que VS Code no
espera más que antes.

## Cómo está hecho

| Pieza | Qué hace |
| --- | --- |
| [`servicio-lenguaje`](../../sdk/servicio-lenguaje/src/lib.rs) | Sabe qué contestar, sin saber de protocolos |
| [`clrs/src/editor/`](../../sdk/clrs/src/editor.rs) | Habla LSP: guarda los documentos abiertos y da a cada respuesta la forma que espera un editor |

Todo parte de un `Document`: un texto analizado con los archivos que incluye. De él hay dos lecturas:

- **La del compilador**, que da los errores y a qué se refiere cada nombre. Sirve para navegar, cambiar nombres y avisar. No
  existe si hay un error de sintaxis.
- **La de `reading`**, que mira sólo los símbolos y la sangría, y responde igual con errores. Es la de las sugerencias, las
  explicaciones y los colores. También deduce a qué estructuras puede apuntar cada variable, para ofrecer sólo sus campos.

| Archivos de `servicio-lenguaje` | Qué hacen |
| --- | --- |
| `reading`, `comments`, `header`, `tags` | Leer un texto a medio escribir, sus comentarios, su cabecera y las etiquetas de sus pruebas |
| `suggestions`, `explanations`, `include_paths`, `coloring`, `describe` | Lo que se ofrece y se explica al escribir |
| `navigation`, `outline`, `calls`, `renaming` | Lo que depende de a qué se refiere cada nombre |
| `formatting`, `corrections` | Los cambios del texto |
| `warnings` | Los avisos. `memory` sigue qué tiene cada variable en cada punto, y sólo afirma lo que ocurre por todos los caminos |

## Comparar con la 3.0.0

`scripts/sdk/compare-editor.mjs` abre los mismos programas en los dos sitios y pregunta lo mismo. La 3.0.0 responde con la propia
extensión y un VS Code simulado, así que se compara lo que de verdad veía el editor.

```powershell
node scripts/sdk/compare-editor.mjs --count 500
```

```powershell
node scripts/sdk/compare-editor.mjs --count 500 --random todas --broken
```

`--broken` quita un trozo de cada programa, para que quede como uno a medio escribir. Hay además 330 programas guardados, con más
de 10,000 preguntas, que se comprueban con las demás pruebas del SDK. Las diferencias, todas a propósito, están en
[programas de referencia](programas-de-referencia.md#el-editor).
