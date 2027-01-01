# El árbol de un programa

Quien lee y comprueba los programas es CLRS SDK, con [las reglas del lenguaje](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md). La extensión
[recibe sus árboles](sdk.md#los-diagramas-los-informes-y-los-requisitos), y con ellos hace el diagrama, el costo y el
informe.

## Qué forma tiene

- **Los operadores.** El árbol refleja la [precedencia](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/language.md#operadores) con su forma. Quien escribe
  código a partir de él debe conservarla.
- **Un ciclo `para`** son tres operaciones: `initializer` (`i = inicio`), `condition` (`i <= límite` o `i >= límite`) e `increment`
  (`i = i + paso` o `i = i - paso`, con el literal 1 si no hay cláusula). `explicitStep` indica si se escribió `paso`. La expresión del
  paso está sólo en `increment.right.right`; se obtiene con `forLoopStep(nodo)`, e `isDescendingForLoop` da la dirección
  ([`ForLoops.js`](../../src/ast/statements/ForLoops.js)).
- **Una estructura** está en `structures`, fuera de `statements`, igual que las inclusiones: quien recorre lo que se ejecuta no la
  encuentra.
- **Un acceso** guarda lo que va antes del punto (`object`), el campo y los índices que lo siguen: `pila.datos[0]` es un solo nodo.
- **Un método** es una función cuyo nombre es el completo, `Persona.CumplirAnios`. Su `method` guarda la estructura, el nombre solo y
  `este`; `receivedParameters` da todos los parámetros. A cuál se llama en `p.CumplirAnios()` se decide al ejecutar.
- **Los lugares** conservan su línea original. En los archivos incluidos llevan además `sourceId`, su ruta.

## Varios archivos

Con varios archivos, [`LinkedProgram`](../../src/language/linking/LinkedProgram.js) da un árbol que los reúne en orden de ejecución y
dice qué ve cada uno.

La cabecera la lee también la extensión por su cuenta ([`IncludeHeader.js`](../../src/language/linking/IncludeHeader.js)), para el panel
**Inclusiones** y para saber qué archivos forman un [proyecto de requisitos](../tools/requirements.md#proyecto).

`test/fixtures/include-corpus.v1.json` describe programas de varios archivos con su salida o sus errores, y
`test/include.corpus.test.js` los ejecuta y los lee.

## Qué hace la extensión con un árbol

| Pieza | Función |
| --- | --- |
| [`ASTVisitor`](../../src/ast/visitors/ASTVisitor.js), `walkAST` | Recorrerlo |
| [`createSemanticModel`](../../src/semantic/createSemanticModel.js) | A qué se refiere cada nombre. El costo lo necesita también de los programas que él mismo transforma, y el SDK no los conoce |
| [`ValueTypes`](../../src/semantic/ValueTypes.js) | Qué clases de valor puede tener cada expresión |
| [`OwnerFlow`](../../src/semantic/OwnerFlow.js) | Qué variables, campos y funciones pueden tener la [propiedad](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/memory.md#6-propiedad) de un bloque de memoria |
| [`CallTargets`](../../src/semantic/CallTargets.js), [`PointedStructures`](../../src/semantic/PointedStructures.js) | A qué funciones puede llevar cada llamada, y a qué estructuras cada puntero. Los usa el [análisis de costo](../tools/complexity.md#programas-con-punteros) |

Cuántos argumentos pide una llamada lo dice [`CallArguments.js`](../../src/standard-library/CallArguments.js), para el formulario del
diagrama, con las mismas palabras que el SDK.

Ninguna busca errores: un programa que los tiene no llega hasta ahí, salvo para dibujar su diagrama.

## La memoria

Las reglas de `clrs.lib.mem` son de [CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/memory.md), que es quien ejecuta los programas. Aquí está lo que
añade la extensión; sus estructuras se dibujan en el [diagrama](../tools/diagram-structures.md).

| Parte | Archivo |
| --- | --- |
| Nombres de funciones y tipos | `MemoryFunctionName` y `MemoryTypeName`, en [`LibraryNames.js`](../../src/standard-library/LibraryNames.js) |
| Qué devuelve y cuánto cuesta cada función | [`MemoryCatalog.js`](../../src/standard-library/memory/MemoryCatalog.js) |
| Cuánto cuesta una llamada, y por qué no se conoce un costo | [`MemoryCallContracts.js`](../../src/complex/memory/MemoryCallContracts.js) y [`MemoryExplanations.js`](../../src/complex/memory/MemoryExplanations.js) |
| La memoria, escrita con lo que el analizador ya conoce: variables, arreglos y funciones | [`MemoryProgram.js`](../../src/complex/memory/MemoryProgram.js) ([cómo funciona](../tools/complexity.md#programas-con-punteros)) |
| Qué puede tener la propiedad de un bloque | [`OwnerFlow.js`](../../src/semantic/OwnerFlow.js) |
| A qué funciones puede llevar una llamada y a qué estructuras un puntero | [`CallTargets.js`](../../src/semantic/CallTargets.js) y [`PointedStructures.js`](../../src/semantic/PointedStructures.js) |
