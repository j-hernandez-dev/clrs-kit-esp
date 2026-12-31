# Errores y diagnósticos

## Los de un programa

Los da [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development.md#cómo-analiza-un-programa-clrsc), con un código que no cambia, su texto y su lugar. El editor
los publica [según llegan](../extension/sdk.md#las-ayudas-del-editor), y el diagrama y el informe muestran los mismos. Los avisos que
no impiden ejecutar un programa sólo aparecen en el editor.

Además de decir qué se esperaba, los de sintaxis reconocen las equivocaciones más comunes: una palabra reservada usada como nombre,
`=` en lugar de `==`, comparaciones encadenadas, dos instrucciones en una línea, cadenas sin cerrar, letras con acento en un nombre,
símbolos de otros lenguajes y caracteres invisibles. Se señala siempre algo escrito: si falta el final de una línea, lo último que hay
en ella.

### Errores de inclusión

El lugar principal siempre está en el archivo que se analiza. Si el problema está en uno incluido, señala la línea `incluir` por la
que se llegó a él y lleva aparte el mensaje y el lugar de verdad. La terminal los presenta con `↳ Archivo x, línea N, columna M`.

| Código | Situación |
|---|---|
| `CLRS_INCLUDE_INVALID_PATH` | La forma de la ruta no se admite, o no hay una biblioteca con ese nombre |
| `CLRS_INCLUDE_NOT_FOUND` | El archivo no existe |
| `CLRS_INCLUDE_UNREADABLE` | El archivo existe, pero no se pudo leer |
| `CLRS_INCLUDE_DUPLICATE` | El archivo o la biblioteca se repite en la misma cabecera |
| `CLRS_INCLUDE_CYCLE` | La inclusión cierra un ciclo; el mensaje muestra el recorrido |
| `CLRS_INCLUDE_COLLISION` | Dos archivos que no se ven declaran el mismo nombre global |
| `CLRS_INCLUDE_FAILED` | Un archivo incluido tiene errores propios |
| `CLRS_INCLUDE_UNSAVED` | El documento del editor no se ha guardado y no tiene carpeta |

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
