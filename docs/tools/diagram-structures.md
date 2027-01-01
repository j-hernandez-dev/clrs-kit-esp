# Las estructuras en el diagrama

Una estructura es una figura más del diagrama, que se crea, se cambia y se elimina desde él. Asignar con un puntero o a un campo,
como `*p = 5` o `x.clave = 10`, es la figura de proceso de cualquier asignación.

## Botón

Está en la barra del diagrama, justo a la derecha de «Crear un subproceso / función», con su icono en el banco
común. No está en el menú que se abre al pulsar una flecha: una estructura, como una función, es una declaración.

| Situación | Botón |
| --- | --- |
| El programa no incluye `clrs.lib.mem` | Deshabilitado; al pasar el cursor explica que hace falta incluirla |
| Se añade `incluir "clrs.lib.mem"` | Se habilita en ese momento, con el nombre «Crear un tipo de dato / estructura» |
| La biblioteca llega a través de otro archivo incluido | También se habilita, porque en ese archivo ya se pueden declarar estructuras |
| Se quita la inclusión | Vuelve a deshabilitarse |
| El diagrama es sólo de una parte del programa | Deshabilitado, igual que el de crear un subproceso |

## Formulario

Es el mismo al crear y al editar la figura, con el título «Tipo de dato · estructura»:

| Campo | Qué se escribe | Ejemplo de ayuda |
| --- | --- | --- |
| Estructura | Su nombre, en una línea, como «Variable» en un proceso | `Nodo` |
| Campos | Uno por línea, en un cuadro de varias líneas como «Expresión» en un proceso. Su tipo puede ser otra estructura: `nacimiento: Fecha` | `clave: Entero32` y, debajo, `siguiente: Puntero` |
| Métodos | Opcional. Una lista desplegable por método, para elegir una función del archivo | Ninguno: empieza sin listas |

«Estructura» y «Campos» son obligatorios. Los ejemplos sólo orientan: esos dos empiezan vacíos. En el código se escribe el
nombre y, debajo con sangría, cada campo. En «Campos», `Entrar` pasa a la línea siguiente y `Ctrl+Entrar` acepta; las líneas vacías no
cuentan. Al cambiarla sólo se escriben los campos distintos: los demás conservan su línea y su comentario. Una estructura nueva va después de las inclusiones y de las estructuras que ya haya, antes de la primera
instrucción o función: así es lo primero del flujo global.

## Enlazar métodos

«Métodos» empieza sin ninguna lista, sólo con un botón **+** en el centro. Quien quiera enlazar funciones
añade las listas que necesite. Cada una tiene a su derecha una papelera, y el botón **+** queda debajo de la última. Los dos botones
son iguales a los del panel de inclusiones. Así se ve con dos listas añadidas:

```text
Métodos
┌──────────────────────────┬───┐
│ EsUltimo               ▾ │ 🗑 │
└──────────────────────────┴───┘
┌──────────────────────────┬───┐
│ Ninguno                ▾ │ 🗑 │
└──────────────────────────┴───┘
               +
```

- **+** (`Agregar método`) añade una lista al final, en «Ninguno». Se pueden añadir todas las que se quiera. Elegir una función no
  añade ninguna.
- **La papelera** (`Quitar método`) quita su lista y desaparece con ella. Al quitar la única que haya queda sólo el
  botón **+**. No borra la función del código.
- **Al guardar**, las listas en «Ninguno» no cuentan. Al volver a abrir el formulario sólo están las que tenían una función, seguidas
  y en el orden en que los métodos aparecen en el archivo, igual que en la figura. Si no hay ningún método, sólo está el
  botón **+**.
- **Al abrir una lista** se ven «Ninguno» y las funciones del archivo que no son de ninguna estructura, sin las que ya se eligieron en
  otra lista. Una función que se suelta, con la papelera o con «Ninguno», se vuelve a ofrecer en las demás.
- **Hasta que se acepta el formulario** no cambia nada en el código. Al cancelar, todo queda como estaba.
- No se ofrecen las funciones de las bibliotecas, las de otros archivos, las que están dentro de otra ni `Principal`. Si no
  queda ninguna, sólo está «Ninguno».

Al aceptar, cada función elegida pasa a ser un método sin moverse de su sitio: cambia su firma. Si era un método y se
quita su lista, se deja en «Ninguno» o se elimina la figura, vuelve a ser una función normal.

| Función | Método | De vuelta |
| --- | --- | --- |
| `Saludar()` | `Persona.Saludar()` | `Saludar()` |
| `CumplirAnios(persona)` | `Persona.CumplirAnios()` | `CumplirAnios(persona)` |
| `Sumar(persona, n)` | `Persona.Sumar(n)` | `Sumar(persona, n)` |

Al volver a ser función desaparecen el prefijo y `este`. Si el método lo usaba, su lugar lo toma un parámetro con el nombre de
la estructura y su primera letra en minúscula, también dentro: `este.edad` pasa a ser `persona.edad`, y de `ListaEnlazada` sale
`listaEnlazada`. Si ese nombre ya se usa en la función, es de otra estructura o es una palabra del lenguaje, se le añade un número. Quitar `este` sin poner nada dejaría instrucciones que no se pueden ejecutar.

Al enlazar ocurre lo contrario: si el primer parámetro se llama así, pasa a ser `este`. Con otro nombre, la función sólo gana
el prefijo. El formulario enseña debajo de cada lista cómo queda la firma.

Las llamadas cambian con la firma, en la misma edición: `CumplirAnios(p)` pasa a ser `p.CumplirAnios()`, y al revés. El
formulario dice cuántas llamadas tiene la función elegida. Algunas no se pueden traducir, y antes de aceptar dice cuáles son y
en qué líneas:

- `Saludar()`, si la función no recibe la estructura: como método necesita una delante.
- `p.Mostrar()` al desenlazar, si otra estructura tiene un `Mostrar`: no se sabe de cuál es. Con `este.Mostrar()` sí.
- `v[i].Mostrar()` al desenlazar, si no se sabe qué hay en `v`. En un arreglo o en un bloque de punteros es `Mostrar(v[i])`; en un
  bloque de estructuras, `Mostrar(Direccion(v[i]))`.
- `Crear().Saludar()` al desenlazar un método que no usa `este`: quitar `Crear()` cambiaría lo que hace el programa.
- Una llamada con un comentario en la parte que cambiaría.

Esas llamadas se quedan como están, y el editor las señala después. Hay funciones que no se pueden enlazar, y el formulario explica
el motivo:

- Se usa sin llamarla, como en `Conectar("b", "clic", Saludar)`.
- Da otro valor al parámetro que pasaría a ser `este`, o ya usa el nombre `este`.
- Se llama como un campo de la estructura o como otro de sus métodos.

Tampoco se puede desenlazar un método si ya hay algo que se llama como él. Un método sigue sus propias
[reglas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/memory.md#métodos): con propiedad no recibe el bloque, así que una función que lo libera o lo transfiere deja de poder hacerlo.

Al eliminar la figura, lo que use la estructura, como `Reservar(Persona)` o un campo de otra que sea una `Persona`, queda señalado como error en el código, igual que
al eliminar una función que se llama desde otra. Lo mismo al cambiarle el nombre: **Cambiar nombre** (`F2`) en el editor sí
cambia todos sus usos.

## Dibujo

Es el símbolo de clase de UML, con compartimentos separados por una línea:

```text
┌────────────────────┐
│        Nodo        │
├────────────────────┤
│ clave: Entero32    │
│ siguiente: Puntero │
├────────────────────┤
│ EsUltimo()         │
│ Enlazar(nodo)      │
└────────────────────┘
```

- Arriba, únicamente el nombre de la estructura, centrado.
- En medio, los campos alineados a la izquierda, uno por línea, en el orden en que se declaran y con el formato
  `nombre: Tipo`.
- Abajo, los métodos, igual de alineados y en su orden, con sus parámetros: `Enlazar(nodo)`. Sin ninguno, este
  compartimento no se dibuja.
- Sin modificadores de acceso (`+`, `-`, `#`, `/`), sin viñetas y sin ningún otro adorno.

Cada método tiene además su propio diagrama, como cualquier función, con su nombre completo en el inicio:
`Nodo.EsUltimo()`. Llamarlo es la figura de subproceso.

## Lugar y recorrido

La figura forma parte del flujo global, en el lugar donde está declarada y unida por flechas a
lo que tiene antes y después. El recorrido paso a paso pasa por ella como por cualquier otra figura de ese flujo: es un
paso y queda marcada como visitada. Nunca está dentro de una función, un `si` o un ciclo, porque una estructura sólo se
declara en el nivel principal.

## Dónde está cada parte

| Parte | Archivo |
| --- | --- |
| Su lugar entre las instrucciones: en el árbol van aparte, en `ProgramNode.structures` | `getProgramStatements`, en [`ProgramPaths.js`](../../src/diagram/model/ProgramPaths.js) |
| La figura y los valores del formulario | [`DiagramDeclarationVisitor.js`](../../src/diagram/model/DiagramDeclarationVisitor.js) y [`EditableFields.js`](../../src/diagram/model/EditableFields.js) |
| Firmas, `este` y llamadas al enlazar o soltar | [`MethodLinking.js`](../../src/language/refactoring/MethodLinking.js) |
| Qué ocurrirá al aceptar y qué lo impide | [`MethodLinkPreview.js`](../../src/diagram/model/MethodLinkPreview.js) |
| La declaración, y todo lo que cambia a la vez | [`StructureDeclarationEdits.js`](../../src/diagram/editing/StructureDeclarationEdits.js) y [`StructurePlan.js`](../../src/diagram/editing/StructurePlan.js) |
| Las listas de los métodos | [`DiagramMethodLinks.jsx`](../../frontend/src/preview/DiagramMethodLinks.jsx) |

- **El formulario y el Host usan los mismos datos.** El Host manda qué funciones se pueden enlazar, con sus llamadas y sus
  problemas; la vista los enseña con `describeMethodLinks`, y el Host vuelve a comprobarlos con la misma función.
- **Todo es una sola edición.** El plan lleva un cambio por cada sitio, separados, y VS Code los aplica y los deshace juntos.
- **Declarar una estructura no ejecuta nada:** su paso lo da el modelo, como el de `Fin`.

[`diagram.structures`](../../test/diagram.structures.test.js) enlaza y suelta las funciones de programas al azar, con llamadas de
todas las formas, y los ejecuta: deben escribir lo mismo que antes. `CLRS_METHOD_SEED` y `CLRS_METHOD_COUNT` eligen otros.
