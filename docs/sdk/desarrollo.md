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
| `catalogo` | Funciones y tipos de las bibliotecas. Por ahora, sólo los nombres que usan los mensajes de sintaxis; se completa en el bloque 5 | Nada |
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

## Cómo lee un programa clrsc

La lectura va por pasos y se detiene en el primero que falla. `read_program` y `read_fragment`, en
[`lib.rs`](../../sdk/clrsc/src/lib.rs), dan el árbol o el error.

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
- **Rapidez.** 1000 líneas se leen en unos 3 ms, y 100,000 en unos 140. La 3.0.0 tarda unos 70 ms con las primeras
  1000, y unos 24 cuando ya está en marcha.

## Convenciones

- Los nombres del código están en inglés y los comentarios y mensajes, en español, como en la extensión.
- `unsafe` está prohibido. Una pieza que lo necesite lo permite en el lugar exacto y explica por qué es seguro.
- Todo lo público lleva su documentación.
