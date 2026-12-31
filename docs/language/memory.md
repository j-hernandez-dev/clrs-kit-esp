# La memoria en la extensión

Las reglas de `clrs.lib.mem` y cómo funciona son de [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/memory-library.md), que es quien ejecuta los programas. Aquí
está lo que añade la extensión. Sus estructuras se dibujan en el [diagrama](../visualization/structures.md).

| Parte | Archivo |
| --- | --- |
| Nombres de funciones y tipos | `MemoryFunctionName` y `MemoryTypeName`, en [`LibraryNames.js`](../../src/standard-library/LibraryNames.js) |
| Qué devuelve y cuánto cuesta cada función | [`MemoryCatalog.js`](../../src/standard-library/memory/MemoryCatalog.js) |
| Cuánto cuesta una llamada, y por qué no se conoce un costo | [`MemoryCallContracts.js`](../../src/complex/memory/MemoryCallContracts.js) y [`MemoryExplanations.js`](../../src/complex/memory/MemoryExplanations.js) |
| La memoria, escrita con lo que el analizador ya conoce: variables, arreglos y funciones | [`MemoryProgram.js`](../../src/complex/memory/MemoryProgram.js) ([cómo funciona](../analysis/complexity.md#programas-con-punteros)) |
| Qué puede tener la propiedad de un bloque | [`OwnerFlow.js`](../../src/semantic/OwnerFlow.js) |
| A qué funciones puede llevar una llamada y a qué estructuras un puntero | [`CallTargets.js`](../../src/semantic/CallTargets.js) y [`PointedStructures.js`](../../src/semantic/PointedStructures.js) |

## Programas de ejemplo

Son los que se escribirían con el libro delante, cada uno completo y sin dejar memoria sin liberar. Entre todos usan las 27
funciones y los 11 tipos:

| Programa | Qué enseña |
| --- | --- |
| [`pila`](../../test/fixtures/memory/pila.clrs), [`cola`](../../test/fixtures/memory/cola.clrs) | Un bloque que crece y otro que se usa en círculo, con métodos. |
| [`lista-doble`](../../test/fixtures/memory/lista-doble.clrs), [`arbol`](../../test/fixtures/memory/arbol.clrs) | Nodos enlazados en los dos sentidos: insertar, buscar, eliminar y liberarlo todo. |
| [`tabla-hash`](../../test/fixtures/memory/tabla-hash.clrs), [`grafo`](../../test/fixtures/memory/grafo.clrs) | Un bloque de punteros y otro de estructuras, con una lista en cada posición. |
| [`monticulo`](../../test/fixtures/memory/monticulo.clrs), [`rapido`](../../test/fixtures/memory/rapido.clrs) | Ordenar con índices y con punteros. |
| [`matriz`](../../test/fixtures/memory/matriz.clrs), [`texto`](../../test/fixtures/memory/texto.clrs) | Filas y columnas en un solo bloque, y las funciones que trabajan con varios elementos. |
| [`conjuntos`](../../test/fixtures/memory/conjuntos.clrs) | Punteros que llevan a elementos del mismo bloque. |
| [`registros`](../../test/fixtures/memory/registros.clrs), [`huecos`](../../test/fixtures/memory/huecos.clrs) | Dónde queda cada campo, y qué hace el gestor con lo que se libera. |
| [`lista-propiedad`](../../test/fixtures/memory/lista-propiedad.clrs), [`arbol-propiedad`](../../test/fixtures/memory/arbol-propiedad.clrs) | Lo mismo sin llamar a `Liberar`: transferir, prestar y clonar. |
| [`carpetas`](../../test/fixtures/memory/carpetas.clrs) | Dueños compartidos, y referencias débiles hacia arriba. |
| [`inventario`](../../test/fixtures/memory/inventario/) | La estructura en su archivo, un programa que lo incluye y sus pruebas. |

[`memory.acceptance`](../../test/memory.acceptance.test.js) los pasa por la extensión: escriben lo que deben, el diagrama los
reproduce sin saltos y se sabe lo que cuesta cada función que no depende de cuántos nodos hay.
