# Errores y diagnósticos

## Los de un programa

Los da CLRS SDK, con un código que no cambia, su texto y su lugar: [los de sintaxis](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md#errores-de-sintaxis) y
[los de inclusión](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md#errores-de-inclusión). El editor los publica
[según llegan](../extension/sdk.md#las-ayudas-del-editor), y el diagrama y el informe muestran los mismos. Los avisos que no impiden
ejecutar un programa sólo aparecen en el editor.

`CLRS_LIBRARY_NOT_INCLUDED` está en cada uso de una función cuya biblioteca no ve el archivo. Dice cuál falta, y eso usa la corrección
rápida.

## Los de la extensión

La jerarquía de `src/errors/` separa fase, código, lugar y a quién le sirve cada error:

| Familia | Uso |
|---|---|
| `ApplicationError` | Lo que se pidió no se puede hacer, o falta algo para hacerlo |
| `DiagramEditingError` | Una edición del diagrama que no se puede aplicar, con lo que hay que cambiar |
| `ComplexAnalysisError`, `DiagramGenerationError`, `ASTVisitorError` | Fallos internos |

Un fallo interno muestra un mensaje en español sin detalles; lo que hace falta para corregirlo va al registro de la extensión, con sus
causas ([`ErrorFormatter.js`](../../src/errors/ErrorFormatter.js)).
