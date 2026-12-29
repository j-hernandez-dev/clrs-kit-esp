# Desarrollo del CLRS SDK

El SDK es un proyecto de Rust independiente, en [`sdk/`](../../sdk/). No necesita Node.js ni nada de la
extensión. Su alcance y sus bloques están en el [plan](plan-4.0.md).

## Piezas

| Carpeta | Qué es | Puede usar |
| --- | --- | --- |
| `bytecode` | Formato del bytecode | Nada |
| `clrsc` | Compilador | `bytecode`, `catalogo` |
| `clrs-vm` | Máquina virtual | `bytecode`, `catalogo` |
| `clrs` | Comando para la terminal y los editores | Todas menos `pruebas` |
| `pruebas` | Compara el SDK con la 3.0.0 en miles de [programas de referencia](programas-de-referencia.md) | Todas menos `clrs` |
| `catalogo` | Funciones y tipos de las bibliotecas, y cómo se nombran y se escriben los valores | Nada |
| `servicio-lenguaje` | Ayudas del editor, sin protocolos. Se crea en el bloque 14 | `clrsc`, `catalogo` |

[`boundaries.rs`](../../sdk/clrs/tests/boundaries.rs) comprueba esta tabla. También falla si una pieza usa un
archivo de fuera de `sdk/` o una dependencia externa que no esté aprobada en él. Antes de aprobar una se
revisa que su licencia, y las de lo que trae, sean compatibles con MIT.

## Compilar y probar

Con [Rust](https://www.rust-lang.org/tools/install) instalado, `rustup` toma de `sdk/rust-toolchain.toml` la
versión exacta. En Windows hacen falta además las herramientas de C++ de Visual Studio.

```powershell
cd sdk
cargo test --workspace
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo run --package clrs -- --version
```

GitHub hace lo mismo en Windows y en Ubuntu 22.04, con
[`sdk.yml`](../../.github/workflows/sdk.yml). Se usa el Ubuntu más antiguo que ofrece porque un programa
compilado en un Linux reciente puede no abrir en uno anterior.

## Cómo analiza un programa clrsc

`analyze`, en [`lib.rs`](../../sdk/clrsc/src/lib.rs), recibe un archivo y da el programa y sus errores: lo lee, lo
une con los que incluye y busca lo que fallaría siempre. Analiza 1000 líneas en unos 3.5 ms; la 3.0.0, en unos 45, y
90 la primera vez.

### Lectura

Va por pasos y se detiene en el primero que falla.

| Archivo | Qué hace |
| --- | --- |
| `lexer.rs` | Separa los símbolos. Es el único paso que reúne varios errores |
| `structure.rs` | Convierte la sangría en principios y finales de bloque, y marca dónde termina cada instrucción |
| `parser.rs`, `parser/expressions.rs` | La gramática, escrita al principio de cada archivo, y la construcción del árbol |
| `ast.rs` | El árbol |
| `lexer_messages.rs`, `syntax_messages.rs` | Los mensajes de error |

- **Gramática.** Está escrita a mano, sin generadores. Un error dice qué símbolo falló, qué cabía en su lugar y en
  qué regla; `syntax_messages` busca con eso los errores más comunes y, si no es ninguno, resume lo que se
  esperaba. Algunas decisiones miran hasta tres símbolos antes de empezar: así el error señala el mismo lugar que
  en la 3.0.0.
- **Árbol.** Es más simple que el de la 3.0.0, que guardaba un `para` como tres operaciones.
  [`tree.rs`](../../sdk/pruebas/src/tree.rs), en `pruebas`, lo escribe con la forma de entonces para compararlo.
- **Niveles.** Un programa admite 5000, uno dentro de otro; también cuentan las operaciones seguidas, como
  `a + b + c`. Al pasar el límite da un error claro. Quien usa clrsc envuelve su trabajo en `with_deep_stack`,
  porque la pila normal de un programa no alcanza para tantos.

### Unión y significado

| Archivo | Qué hace |
| --- | --- |
| `paths.rs` | Las rutas: su forma normalizada y la de un archivo que se incluye desde otro |
| `program.rs` | Reúne los archivos, decide en qué orden se ejecutan y qué nombres ve cada uno |
| `semantics/binder.rs` | Da un símbolo a cada nombre, con sus ámbitos |
| `semantics/usages.rs` | Reúne en un recorrido todo lo que revisan las reglas |
| `semantics/values.rs` | Qué clases de valor puede tener cada expresión |
| `semantics/rules/` | Una clase de error por archivo: tipos, llamadas, índices, punteros, campos y ventanas |

- **Archivos.** clrsc no toca el disco: pide los archivos a quien lo usa por medio de `Sources`. Así el editor da el
  texto que está sin guardar.
- **Lugares.** Cada lugar del programa dice en qué archivo está. A qué se refiere un nombre se apunta por su
  lugar, sin cambiar el árbol.
- **Valores.** `values.rs` reúne todo lo que se asigna a cada nombre, sin seguir el orden en que ocurre. Si a una
  variable nunca llega un arreglo, `x[0]` es un error; si no se puede saber, se comprueba al ejecutar.
- **Errores.** Cada uno lleva un código que no cambia, la explicación, su lugar y, si se puede corregir desde el
  editor, los datos para hacerlo. El mensaje está junto a la regla que lo da.
- **Catálogo.** Qué funciones hay, qué reciben y qué devuelven está en las tablas de `catalogo`. clrsc y la máquina
  virtual usan las mismas, y también los mismos textos cuando algo falla con un valor.

### Generación

`compile` hace lo mismo que `analyze` y, si no hay errores, da el [bytecode](bytecode.md).

| Archivo | Qué hace |
| --- | --- |
| `codegen/captures.rs` | Qué variables comparte una función con las que declara dentro |
| `codegen/builder.rs` | Los registros, las constantes y las etiquetas de la función en curso |
| `codegen/expressions.rs`, `codegen/statements.rs` | Las instrucciones de cada expresión y de cada instrucción de CLRS |

Lo que todavía no sabe ejecutar, como la memoria o las ventanas, da `CompileFailure::NotYet`. Desaparece en el bloque 11.

## Cómo ejecuta CLRS VM las bibliotecas

El bytecode nombra las funciones de biblioteca que usa el programa, y CLRS VM las busca al empezar. Cuántos datos recibe cada
una está en `catalogo`; lo que hace, en [`library.rs`](../../sdk/clrs-vm/src/library.rs) y su carpeta. Una función es una
entrada de esa tabla: su nombre, de qué clase debe ser su primer dato y el código. Las más sencillas llevan además un
camino corto, que da el resultado sin preparar nada cuando los datos son los normales.

- **Matemáticas.** Cada sistema puede dar otra última cifra en `Seno` o `LogaritmoN`. [`math.rs`](../../sdk/clrs-vm/src/math.rs)
  tiene los mismos cálculos que usaba Node.js, así que el resultado es igual en todos los equipos, hasta la última cifra.
- **Orden alfabético.** `Ordenar` usa siempre el del español, aunque el equipo esté en otro idioma. Los datos están en
  `collation.bin`, que se crea con `node scripts/sdk/update-collation.mjs`. Sólo hay que repetirlo para cambiar a
  otra versión de Unicode.
- **Archivos.** Una ruta sin carpeta parte de la que indica `Environment`; si no indica ninguna, de aquella en la que se
  abrió el programa.
- **Números al azar.** Son distintos cada vez. `Environment` admite una semilla, que los repite.

Parte de esto viene de otros autores. Sus licencias están en [`AVISOS.md`](../../sdk/AVISOS.md), que debe acompañar al SDK
cuando se distribuya.

## Convenciones

- Los nombres del código están en inglés y los comentarios y mensajes, en español, como en la extensión.
- `unsafe` está prohibido. Una pieza que lo necesite lo permite en el lugar exacto y explica por qué es seguro.
- Todo lo público lleva su documentación.
