# Desarrollo del CLRS SDK

El SDK es un proyecto de Rust independiente, en [`sdk/`](../../sdk/). No necesita Node.js ni nada de la
extensión. Su alcance y sus bloques están en el [plan](plan-4.0.md).

## Piezas

| Carpeta | Qué es | Puede usar |
| --- | --- | --- |
| `bytecode` | Formato del bytecode | Nada |
| `clrsc` | Compilador | `bytecode`, `catalogo` |
| `clrs-vm` | Máquina virtual | `bytecode`, `catalogo` |
| `ventanas` | Dibuja los componentes de `clrs.lib.gui` y [abre las ventanas](ventanas.md) | `clrs-vm` |
| `servicio-lenguaje` | [Ayudas del editor](editores.md#cómo-está-hecho), sin protocolos | `clrsc`, `catalogo` |
| `clrs` | [Comando](comando.md) para la terminal, servidores de [ayuda](editores.md) y de [depuración](depurador.md) para los editores, y bases de los ejecutables que exporta | Todas menos `pruebas` |
| `instalador` | [Instala y quita el SDK](descarga.md) en Windows y en Linux | Nada |
| `pruebas` | Compara el SDK con la 3.0.0 en miles de [programas de referencia](programas-de-referencia.md) | Todas |
| `catalogo` | Funciones y tipos de las bibliotecas, sus ayudas, y cómo se nombran y se escriben los valores | Nada |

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
cargo run --package clrs -- programa.clrs
```

Para usarlo como se publica, `cargo build --release --package clrs` deja en `target/release` los tres programas que van
juntos: `clrs`, `clrs-consola` y `clrs-ventanas`.

En Windows, las bibliotecas de C van dentro de cada programa. Lo pide [`.cargo/config.toml`](../../sdk/.cargo/config.toml): sin
eso, en un equipo recién instalado no se abriría ninguno.

GitHub hace lo mismo en Windows y en Ubuntu 22.04, con
[`sdk.yml`](../../.github/workflows/sdk.yml). Además crea los [instaladores](descarga.md), los prueba, exporta un programa y lo
ejecuta en un Windows y en un Linux recién instalados, que no tienen nada más. Se usa el Ubuntu más antiguo que ofrece porque un programa
compilado en un Linux reciente puede no abrir en uno anterior.

## Cómo analiza un programa clrsc

`analyze`, en [`lib.rs`](../../sdk/clrsc/src/lib.rs), recibe un archivo y da el programa y sus errores: lo lee, lo
une con los que incluye y busca lo que fallaría siempre. También da un `Index`, que dice a qué se refiere cada nombre: es lo que
usan los editores para navegar. Analiza 1000 líneas en unos 3.5 ms; la 3.0.0, en unos 45, y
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
  [`tree.rs`](../../sdk/clrs/src/tree.rs), en `clrs`, lo escribe con la forma de entonces, que es la que reciben los
  diagramas y la que se compara.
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
| `codegen/owners.rs` | Qué puede ser dueño de un bloque de memoria: variables, campos, posiciones y lo que devuelve cada función |
| `codegen/builder.rs` | Los registros, las constantes y las etiquetas de la función en curso |
| `codegen/expressions.rs`, `codegen/statements.rs` | Las instrucciones de cada expresión y de cada instrucción de CLRS |
| `codegen/places.rs`, `codegen/calls.rs` | Los sitios de los arreglos y de la memoria, y las llamadas |
| `codegen/endings.rs` | Lo que termina solo, con cada instrucción o con cada bloque de código |
| `codegen/following.rs` | Lo que hace falta para seguir el programa paso a paso |
| `codegen/testing.rs` | `AfirmarError`, y lo que necesita un archivo para ejecutar sus pruebas y medir la cobertura |

- **Propiedad.** `owners.rs` reúne todo lo que llega a cada sitio, sin seguir el orden en que ocurre. Lo que nunca puede ser
  dueño no necesita ninguna instrucción más: un programa sin propiedad se compila igual que si no existiera.
- **Para qué se calcula un valor.** Un bloque con propiedad no se copia sin más. Por eso cada expresión que puede dar uno se
  genera sabiendo si se guarda en una variable, en un campo, en un parámetro… Es el tipo `Purpose`.

- **Para qué se compila.** `CompileOptions` dice si es para ejecutar sus pruebas, para medir la cobertura o para seguirlo. Un
  programa normal no lleva nada de eso, y por eso no va más lento. Con pruebas no se llama a `Principal`: al terminar da las
  funciones `Probar…` y `Casos…`.

[`watch.rs`](../../sdk/clrsc/src/watch.rs) lee lo que se escribe en un punto de interrupción: su condición, en cuáles de las veces
cuenta y su mensaje. Rechaza lo que podría cambiar el programa, como llamar a una de sus funciones.

Cómo se ejecutan y se muestran los programas con ventanas está en [las ventanas del SDK](ventanas.md).

## Cómo ejecuta CLRS VM las bibliotecas

El bytecode nombra las funciones de biblioteca que usa el programa, y CLRS VM las busca al empezar. Cuántos datos recibe cada
una está en `catalogo`; lo que hace, en [`library.rs`](../../sdk/clrs-vm/src/library.rs) y su carpeta. Una función es una
entrada de esa tabla: su nombre, de qué clase debe ser su primer dato y el código. Las más sencillas llevan además un
camino corto, que da el resultado sin preparar nada cuando los datos son los normales.

- **Matemáticas.** Cada sistema puede dar otra última cifra en `Seno` o `LogaritmoN`. [`math.rs`](../../sdk/clrs-vm/src/math.rs)
  tiene los mismos cálculos que usaba Node.js, así que el resultado es igual en todos los equipos, hasta la última cifra.
- **Orden alfabético.** `Ordenar` usa siempre el del español, aunque el equipo esté en otro idioma. Los datos están en
  `collation.bin`, que se crea con `node scripts/sdk/update-unicode.mjs`. Sólo hay que repetirlo para cambiar a
  otra versión de Unicode.
- **Archivos.** Una ruta sin carpeta parte de la que indica `Environment`; si no indica ninguna, de aquella en la que se
  abrió el programa.
- **Números al azar.** Son distintos cada vez. `Environment` admite una semilla, que los repite.

Parte de esto viene de otros autores. Sus licencias están en [`AVISOS.md`](../../sdk/AVISOS.md), y las de todo lo que lleva
dentro cada programa, en sus [avisos](comando.md#los-avisos).

### La memoria

Cómo se comporta está en el [diseño de la biblioteca](../memory/library-3.0.md). En la máquina virtual,
[`memory/`](../../sdk/clrs-vm/src/memory/) es un asignador de memoria de verdad, que comprueba cada acceso:

| Archivo | Qué hace |
| --- | --- |
| `space.rs` | Reparte las direcciones: qué partes están libres |
| `bytes.rs` | Lo que hay en cada dirección, y si ya tiene valor |
| `blocks.rs` | Qué bloques hay, quién los tiene y cómo terminaron |
| `pointers.rs` | Qué es un puntero, en una variable y guardado en la memoria |
| `types.rs` | Los tipos de la biblioteca y las estructuras del programa |
| `access.rs`, `quick.rs` | Leer y escribir. `quick.rs` tiene los caminos cortos, para lo corriente |
| `lifetime.rs`, `zones.rs` | Reservar, cambiar de tamaño y liberar; copiar, rellenar, comparar y buscar |
| `ownership.rs`, `variables.rs`, `loans.rs` | La propiedad, lo que termina con cada variable y los préstamos |
| `errors.rs`, `names.rs`, `report.rs` | Los mensajes y el aviso de lo que quedó sin liberar |
| `recovery.rs` | Lo que queda a medias cuando `AfirmarError` atrapa un error |
| `inspection.rs`, `view.rs` | Cómo se describe un puntero, y toda la memoria de un programa detenido |

- **Un puntero dice de qué bloque es, no en qué dirección está.** Por eso se reconoce el que caducó aunque otro bloque ocupe ya
  el mismo sitio. La ficha de un bloque que terminó se conserva mientras algo lleve a él.
- **Casi todos los punteros van en la propia variable** y crearlos no cuesta nada. Los que recuerdan algo más, como un
  préstamo, están en el almacén.
- **Un camino corto comprueba lo mismo que la operación entera.** Si algo no es lo corriente no hace nada, y la operación
  entera decide y lo explica.

### Las pruebas

Cómo se escriben está en el [diseño de la biblioteca](../testing/library-3.0.md). En la máquina virtual están en
[`testing/`](../../sdk/clrs-vm/src/testing/):

| Archivo | Qué hace |
| --- | --- |
| `functions.rs` | Las afirmaciones y las demás funciones de `clrs.lib.tst` |
| `values.rs` | Busca la primera diferencia entre dos valores, los muestra y explica en qué se distinguen |
| `session.rs`, `watch.rs` | Ejecuta las pruebas de un archivo, y el tiempo de cada paso |

- **Cada caso empieza de cero.** `run_tests` ejecuta otra vez el código de fuera de las funciones, pide los datos y llama a la
  prueba. Todo ocurre en el mismo proceso: la 3.0.0 abría Node.js, y otra vez después de cada prueba que no terminaba.
- **El tiempo lo mira otro hilo.** Al agotarse cambia un aviso, que el programa consulta en cada función y en cada vuelta de un
  ciclo. Cancelar las pruebas es cambiar otro.
- **Un error sabe qué es.** `ErrorKind` distingue un error del programa, una afirmación que no se cumple, una prueba omitida y
  algo que se agotó. `AfirmarError` sólo atrapa los primeros.
- **Atrapar un error termina lo que quedó a medias**, igual que si cada función hubiera acabado. Las funciones de un programa
  que usa `AfirmarError` llevan apuntado en qué instrucciones tiene dueños cada bloque de código; no cuesta nada mientras no
  haya un error. Está en [`guards.rs`](../../sdk/clrs-vm/src/machine/guards.rs).

Los acentos que se ignoran al explicar una diferencia, y al leer las etiquetas de una prueba, están en el catálogo, en
`accents.bin`, que crea también `update-unicode.mjs`.

### Seguir un programa

El diagrama necesita los pasos de un programa, y el depurador, detenerlo. En los dos casos se compila con `steps` y se da a
CLRS VM un `Following`, que recibe lo que va pasando. Está en [`following/`](../../sdk/clrs-vm/src/following/) y en dos archivos
de la máquina, [`machine/following.rs`](../../sdk/clrs-vm/src/machine/following.rs) y
[`machine/evaluation.rs`](../../sdk/clrs-vm/src/machine/evaluation.rs), que calcula las condiciones.

- **Pasos.** Cada instrucción, y cada función que empieza o termina. Se anotan los primeros 100,000, y 10,000 de cada prueba;
  después el programa sigue sin ellos.
- **Paradas.** Quien depura usa un `DebugControl` desde otro hilo: pausar, seguir, avanzar, terminar o cambiar los puntos de
  interrupción. El programa lo mira en cada paso, y detenido espera sin gastar nada.
- **Lo que se ve.** `ShownState` tiene las variables que ya tienen valor, las llamadas en marcha y la memoria. De un arreglo, hasta
  100 elementos y cuatro niveles. El contenido de cada bloque va aparte y los punteros dicen cuál es el suyo: así una lista
  enlazada se abre nodo a nodo.
- **Pruebas.** `TestSettings` admite lo mismo: guardar los pasos de cada una, o depurarlas. Entonces no hay límite de tiempo.
- **Ventanas.** La parte principal y la respuesta a cada evento son *actividades* distintas, cada una con sus llamadas, aunque
  queden a medias. Avanzar en una no se detiene en otra, salvo al entrar en una función. La que contesta a algo que pidió el
  programa, como cerrar una ventana, es la excepción: sus llamadas continúan las de quien lo pidió. Mientras el programa espera
  a la persona también se puede pausar.

Cómo le llega todo eso a un editor está en [depurar desde un editor](depurador.md).

## Convenciones

- Los nombres del código están en inglés y los comentarios y mensajes, en español, como en la extensión.
- `unsafe` está prohibido. Una pieza que lo necesite lo permite en el lugar exacto y explica por qué es seguro.
- Todo lo público lleva su documentación.
