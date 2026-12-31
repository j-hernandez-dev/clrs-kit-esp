# El lenguaje

Las reglas de CLRS que hay que conservar al cambiar algo, y qué archivos las aplican. Quien lee, comprueba y ejecuta los programas es
[CLRS SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/development.md#cómo-analiza-un-programa-clrsc); la extensión [recibe sus árboles](../extension/sdk.md#los-diagramas-los-informes-y-los-requisitos).

## Sintaxis

```clrs
resultado = SUMA(10, 20)   // asignación
frutas = ["manzana", "pera", "uva"]
matriz = [[1, 2], [3, 4]]

si resultado == 30         // comparación de igualdad
    escribir resultado
```

- **La sangría hace los bloques.** Una instrucción termina con su línea y sólo continúa en la siguiente dentro de `()` o `[]`. Una
  cadena también termina en su línea.
- **Los literales de arreglo** separan sus elementos con comas. Admiten `[]`, valores de distinta clase y otros arreglos dentro; no
  admiten huecos ni una coma final. `matriz[fila][columna]` es un acceso sobre un nombre, y `[1, 2][0]` no es válido.
- **`<-` es sintaxis antigua** y no debe volver.
- **Una función sin instrucciones** se escribe con el comentario `// Subproceso sin instrucciones` debajo de su encabezado, más
  adentro. Es la marca que pone el [diagramador](../visualization/flow-diagrams.md#cómo-cambia-el-código).

### Precedencia de los operadores

De mayor a menor: los índices y los campos (`x.datos[0].clave`), `*` delante de un puntero, `^` (asocia por la derecha y admite un
exponente con signo), los signos `-` y `+`, `*` `/` `%`, `+` `-`, las comparaciones (no se encadenan), `no`, `y`, `o`. El árbol la
refleja con su forma, y quien escribe código a partir de él debe conservarla.

`==` y `!=` son opuestos y estrictos. Una posición sin valor y una función sin retorno dan `NULO`.

### Ciclo `para`

La regla es `para id = expr (hasta | bajahasta) expr [paso expr]`. Las cuatro formas siguen a CLRS: `hasta` (*to*), `bajahasta`
(*downto*) y la cláusula opcional `paso` (*by*), siempre al final del encabezado. `paso` y `bajahasta` son palabras reservadas.

En el árbol que recibe la extensión, el ciclo son tres operaciones: `initializer` (`i = inicio`), `condition` (`i <= límite` o
`i >= límite`) e `increment` (`i = i + paso` o `i = i - paso`, con el literal 1 si no hay cláusula). `explicitStep` indica si se
escribió `paso`. La expresión del paso está sólo en `increment.right.right`; se obtiene con `forLoopStep(nodo)`, e
`isDescendingForLoop` da la dirección ([`ForLoops.js`](../../src/ast/statements/ForLoops.js)).

Un paso literal que no es un número mayor que cero es un error al analizar; uno calculado se comprueba en cada vuelta.

### Estructuras y campos

Son de `clrs.lib.mem`; sus reglas están en [su diseño](../memory/library-3.0.md#estructuras). La gramática las lee siempre, y el
análisis avisa con `CLRS_LIBRARY_NOT_INCLUDED` si el archivo no ve la biblioteca. En el árbol:

- **Una estructura** está en `structures`, fuera de `statements`, igual que las inclusiones: quien recorre lo que se ejecuta no la
  encuentra.
- **Un acceso** guarda lo que va antes del punto (`object`), el campo y los índices que lo siguen: `pila.datos[0]` es un solo nodo.
- **Un método** es una función cuyo nombre es el completo, `Persona.CumplirAnios`. Su `method` guarda la estructura, el nombre solo y
  `este`; `receivedParameters` da todos los parámetros. A cuál se llama en `p.CumplirAnios()` se decide al ejecutar.
- **`y` y `o`** son operadores, salvo con un punto delante o con `:` detrás: entonces son el nombre de un campo.

## Inclusión de archivos

La cabecera de un programa sólo admite inclusiones: `incluir "ruta"`. En otro lugar es un error. Las rutas parten de la carpeta del
archivo que las escribe, y `/` de la raíz de su unidad.

- **Identidad:** dos escrituras de una ruta que llegan al mismo archivo son el mismo archivo. Repetirlo en una cabecera es un error;
  llegar a él por dos caminos, no.
- **Orden:** cada archivo se ejecuta una vez, después de los que incluye. Su `Principal` termina antes de que empiece el siguiente.
- **Visibilidad:** un archivo ve lo que incluye, de forma transitiva, y nunca al que lo incluye.
- **Choques:** si dos archivos que no se ven declaran el mismo nombre global, el error está en el `incluir` que los reúne.
- **Errores:** los de un archivo incluido señalan la línea `incluir` por la que se llegó a él, y llevan su lugar de verdad.

Cada lugar del árbol conserva su línea original. En los archivos incluidos lleva además `sourceId`, su ruta. Con varios archivos,
[`LinkedProgram`](../../src/language/linking/LinkedProgram.js) da un árbol que los reúne en orden de ejecución y dice qué ve cada uno.

La extensión lee la cabecera por su cuenta ([`IncludeHeader.js`](../../src/language/linking/IncludeHeader.js)) para el panel
**Inclusiones** y para saber qué archivos forman un [proyecto de requisitos](requirements.md#proyecto).

`test/fixtures/include-corpus.v1.json` describe programas de varios archivos con su salida o sus errores, y
`test/include.corpus.test.js` los ejecuta y los lee.

### Inclusión de bibliotecas

`incluir "clrs.lib.std"` usa la misma instrucción. Un nombre sin carpetas ni extensión `.clrs` es el de una biblioteca.

- **Sin archivos:** una biblioteca no se lee del disco. Un programa que sólo incluye bibliotecas funciona sin guardar.
- **Visibilidad:** cada función pertenece a una biblioteca, y un archivo la ve si la incluye él o uno de los que incluye.
- **Nombres libres:** declarar una función con el nombre de una de biblioteca la oculta sólo en los archivos que ven esa versión. Los
  demás siguen usando la de la biblioteca.

## Variables

El programa y cada función son regiones. Los cuerpos de `si`, `sino si`, `sino`, `mientras` y `para`, y el propio `para` para su
variable, abren bloques.

- **Asignar un nombre que ya se ve** en la misma región lo cambia; uno nuevo se declara en el bloque donde está.
- **Leer** una variable antes de su primera asignación, o fuera de su bloque, es un error.
- **Una función** lee las variables de fuera, pero un nombre que ella asigna es suyo en toda la función.
- **Las funciones** se pueden llamar antes de declararse, y no se pueden declarar dos veces.

## Valores y arreglos

Una variable puede cambiar de clase con una asignación, pero nada se convierte en arreglo por usarlo como si lo fuera.

- **Un arreglo se crea** con `[]` o con sus valores antes de escribir en sus posiciones. Escribir en una posición lee la variable: no
  la declara, y dentro de una función cambia el arreglo de fuera.
- **Un índice** es un entero desde cero. Leer donde no hay valor da `NULO`.
- **`escribir`** muestra los valores como se escriben en CLRS.
- **Lo que fallaría siempre** se dice al analizar; lo que depende de un parámetro, de otro archivo o de un cálculo, al ejecutar, y con
  las mismas palabras.

## Argumentos

Una llamada da un argumento por parámetro, también a un método y a una función de biblioteca. Si no, el error es
`CLRS_ARGUMENT_COUNT` y señala los que sobran o, si faltan, la llamada. Sólo se puede omitir la `cantidad` de `Reservar` y de las que
reservan como ella. `Principal` se llama sola, así que no puede tener parámetros.

El formulario de llamadas del diagrama lo explica con las mismas palabras
([`CallArguments.js`](../../src/standard-library/CallArguments.js)).

## Qué hace la extensión con un árbol

| Pieza | Función |
| --- | --- |
| [`ASTVisitor`](../../src/ast/visitors/ASTVisitor.js), `walkAST` | Recorrerlo |
| [`createSemanticModel`](../../src/semantic/createSemanticModel.js) | A qué se refiere cada nombre. El costo lo necesita también de los programas que él mismo transforma, y el SDK no los conoce |
| [`ValueTypes`](../../src/semantic/ValueTypes.js) | Qué clases de valor puede tener cada expresión |
| [`OwnerFlow`](../../src/semantic/OwnerFlow.js) | Qué variables, campos y funciones pueden tener la [propiedad](../memory/library-3.0.md#6-propiedad) de un bloque de memoria |
| [`CallTargets`](../../src/semantic/CallTargets.js), [`PointedStructures`](../../src/semantic/PointedStructures.js) | A qué funciones puede llevar cada llamada, y a qué estructuras cada puntero. Los usa el [análisis de costo](../analysis/complexity.md#programas-con-punteros) |

Ninguna busca errores: un programa que los tiene no llega hasta ahí, salvo para dibujar su diagrama.
