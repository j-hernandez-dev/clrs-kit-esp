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
| Las explicaciones de lo que no se puede corregir solo | `"initializationOptions": { "explanations": true }`. Llegan como una acción con la orden `CLRS.explainCorrection`, y su argumento tiene `title`, `summary` y `guidance`. El editor las enseña como prefiera |
| Vigilar las carpetas de los archivos incluidos | `didChangeWatchedFiles`, con `dynamicRegistration` y, si puede ser, `relativePatternSupport` |

- Los documentos deben ser del lenguaje `clrs-es`, que es también como se marca el código en las explicaciones.
- Las posiciones cuentan unidades de UTF-16, lo habitual en LSP.
- Al cambiar el nombre de algo que otros archivos podrían usar, el servidor lo recuerda con `window/showMessage`.
- Si algo falla por dentro, esa petición termina con un error y el servidor sigue.

## Lo que no está en LSP

Tres peticiones propias, por la misma conexión:

| Petición | Qué da |
| --- | --- |
| `clrs/program`, con `textDocument` | Los archivos del programa (`files`), en qué orden se ejecutan (`order`) y si no tiene errores (`isCorrect`). Cada archivo lleva su ruta, su nombre desde el principal y su árbol, o `null` si tiene un error de sintaxis. El primero es el documento |
| `clrs/tests`, con `text` | Las pruebas de un archivo, en `tests`: su función, cómo se lee, sus etiquetas, si tiene casos y dónde está. Si no se puede leer, `problem`, con el mensaje y la línea. No hace falta que esté abierto |
| `clrs/catalog`, sin parámetros | Las bibliotecas, con sus funciones, y los tipos de la memoria: parámetros, lo que devuelven, qué hacen y cuánto cuestan |

El árbol tiene la forma del de la 3.0.0, que es la que usan los diagramas, los requisitos y la complejidad.

## Rapidez

En un archivo de 1,000 líneas, desde que se cambia una letra hasta que llega la respuesta:

| Qué | Tiempo |
| --- | ---: |
| Explicación, ayuda de una llamada, declaración, usos | 3 ms |
| Formato y correcciones | 4 ms |
| Sugerencias, colores y esquema | 6 ms |
| El árbol del programa, ya leído por JavaScript | 10 ms |

La meta era menos de 50. El árbol preocupaba porque ocupa unas 25 veces más que su programa, pero recibirlo tarda menos que
los 16 ms que necesita la 3.0.0 para leer ese programa. Con 5,000 líneas son 53 ms contra 63.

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
