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
| `catalogo` | Funciones y tipos de las bibliotecas. Se crea en el bloque 5 | Nada |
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

## Convenciones

- Los nombres del código están en inglés y los comentarios y mensajes, en español, como en la extensión.
- `unsafe` está prohibido. Una pieza que lo necesite lo permite en el lugar exacto y explica por qué es seguro.
- Todo lo público lleva su documentación.
