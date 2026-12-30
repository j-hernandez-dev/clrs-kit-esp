# Las ventanas del SDK

Cómo ejecuta y muestra el SDK los programas con `clrs.lib.gui`. Qué hace cada función está en el
[catálogo de la API](../gui/api-catalog.md), y cómo se ve cada cosa, en [apariencia](apariencia-gui.md).

## Quién hace qué

| Pieza | Qué hace |
| --- | --- |
| `catalogo` | Qué componentes hay, con sus propiedades, sus eventos y lo que se les puede pedir |
| `clrsc` | Revisa los nombres y los valores escritos, y calcula qué funciones pueden tener que esperar |
| `clrs-vm` | Guarda los componentes, decide de qué se avisa y ejecuta las respuestas. No dibuja nada |
| `ventanas` | Dibuja los componentes y cuenta lo que hace la persona. No sabe nada del programa |

CLRS VM y `ventanas` comparten un `Shared`: los componentes, y una forma de avisarse. Quien ejecuta un programa le da una
`Screen`, que tiene tres órdenes: abrir, mirar si hay algo distinto y cerrar. Hay dos:

- **`SystemScreen`** abre ventanas de verdad.
- **`Offscreen`** las dibuja en una imagen, sin tarjeta gráfica ni escritorio. La usan las pruebas.

## El programa y la ventana van en hilos distintos

Un cálculo largo no congela la ventana, y `ElegirAlerta` o `AbrirArchivo` sólo detienen al programa. Las ventanas de
todos los programas de un proceso las maneja un mismo hilo, porque el sistema no admite otro.

## En qué orden se responde

El orden es el de la 3.0.0, y se comparó con ella y con GTK:

- **Una respuesta empieza cuando termina la anterior**, o mientras ésa espera a una persona con un diálogo o con `leer`.
- **Lo que provoca el programa se atiende enseguida.** Después de cada llamada que puede provocar algo, clrsc pone la
  instrucción `atender`: si hay algo pendiente, lo que se ejecutaba queda a medias, con sus registros guardados, y sigue
  después. Un programa sin ventanas no lleva esa instrucción.
- **`cerrar`, `activar_enlace` y `tecla_presionada` se deciden en el momento**, porque la respuesta puede oponerse.
- **En una prueba**, la función sigue cuando ya se atendió todo lo que provocó.

Está en [`machine/windows.rs`](../../sdk/clrs-vm/src/machine/windows.rs).

## Cómo se dibuja

egui dibuja, pero no reparte el espacio ni decide el aspecto:

| Archivo de `ventanas/src` | Qué hace |
| --- | --- |
| `layout.rs` | El lugar de cada componente, con las reglas de GTK: mínimo, natural, expandir y alinear |
| `theme.rs`, `icons.rs` | Los colores, las medidas, la letra y los iconos |
| `view.rs` y su carpeta | El dibujo y el uso de cada componente. Da una lista de cosas que hacer, y no cambia nada |
| `pane.rs` | Lo que hay dentro de una ventana: dibuja, hace lo que pidió la persona y despierta al programa |
| `keys.rs` | Los nombres de las teclas, y quién se entera de cada una |
| `system.rs` y su carpeta | Las ventanas del sistema, el teclado, el tema y los diálogos de archivos |
| `offscreen.rs` y su carpeta | Las ventanas sin pantalla |

- **Una tecla puede esperar.** Si el programa atiende `tecla_presionada`, la ventana guarda esa tecla y las que lleguen
  después hasta saber si se opone. En un campo de una línea, las teclas con las que se escribe son sólo del campo.
- **OpenGL o wgpu.** Se prueba primero OpenGL, que ocupa menos memoria. `CLRS_SIN_OPENGL=1` obliga a usar wgpu.
- **La barra de título** la dibuja el sistema, menos en GNOME con Wayland, donde la dibuja CLRS. `CLRS_BARRA_PROPIA=1`
  obliga a dibujarla en cualquier sistema.
- **La letra** es Inter, que va dentro del programa. Los caracteres que no tiene, como los japoneses, los árabes o los emojis,
  se toman del sistema la primera vez que hacen falta.
- **Los archivos** se eligen con el diálogo del sistema: el de Windows o el del escritorio de Linux, por su portal.
- **El tema** sale del sistema. En Linux se pide al portal; si no contesta, es el oscuro.
- **Un programa sin ventanas no las paga.** Windows carga las bibliotecas gráficas sólo al abrir la primera ventana. Lo
  prepara [`enlace.rs`](../../sdk/ventanas/enlace.rs), que usa el `build.rs` de cada programa.

## Probarlas

```powershell
cargo run --package pruebas -- ejecutar programa.clrs
```

```powershell
cargo run --package pruebas -- ventanas programa.clrs guion.txt carpeta
```

El primero abre el programa con sus ventanas; con `--sin-ventanas`, sin ellas. El segundo las usa siguiendo un guion, sin
abrirlas, y deja las imágenes en una carpeta:

```text
clic Button Guardar
escribir "Ana Núñez"
tecla Enter
imagen después
ver
```

`ver` escribe lo que recibiría un lector de pantalla. Las órdenes están en
[`windows.rs`](../../sdk/pruebas/src/windows.rs).

| Prueba de `pruebas/tests` | Qué comprueba |
| --- | --- |
| `components.rs` | 24,000 operaciones y 158 programas dan lo mismo que con GTK |
| `additions.rs` | Los [cuatro componentes nuevos](componentes-nuevos.md) hacen lo que dice su diseño: la 3.0.0 no los tiene |
| `windows.rs` | Una persona usa cada componente con el ratón y el teclado, y los [programas de aceptación](../gui/acceptance.md). El inventario tiene los 48 |
| `pictures.rs` | Los componentes se ven como en sus imágenes de referencia, en claro y en oscuro |
| `system.rs` | Las ventanas se abren de verdad. Sólo se ejecuta en GitHub, o al pedirlo con `--ignored` |

Si un cambio de aspecto es a propósito, las imágenes se rehacen con la variable `ACTUALIZAR_IMAGENES=1`, y se miran antes de
guardarlas.

## Lo que falta

| Qué | Bloque |
| --- | ---: |
| El icono de las ventanas y los avisos de licencia de las bibliotecas que usa `ventanas` | 13 |
| Abrirlas desde `clrs`, con el mismo `build.rs` que `pruebas` | 13 |
| Lo que muestra el depurador mientras el programa espera eventos | 15 |
| Los pasos de los eventos en el diagrama | 19 |
