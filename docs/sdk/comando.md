# El comando `clrs`

`clrs` une el compilador y la máquina virtual. Es lo que usan la terminal y los editores.

```text
clrs programa.clrs
```

## Órdenes

| Orden | Qué hace |
| --- | --- |
| `ejecutar` | Ejecuta un programa o, si es un archivo `.prueba.clrs`, sus pruebas. Es lo que se hace si no se indica ninguna |
| `probar` | Ejecuta las pruebas de un archivo `.prueba.clrs` |
| `compilar` | Crea un archivo `.clrsb`: se ejecuta igual y no necesita el código |
| `exportar` | Crea un ejecutable, que funciona en un equipo sin CLRS SDK |
| `bytecode` | Muestra las [instrucciones](bytecode.md) en las que se compila un programa |
| `lsp` | Atiende a un [editor](editores.md). La ejecuta él |
| `dap` | [Depura](depurador.md) los programas que pide un editor. También la ejecuta él |

- Todas reciben un archivo, menos `lsp` y `dap`. `compilar` y `exportar` lo dejan junto al programa, o donde diga `--salida`.
- Un `.clrsb` se puede ejecutar, exportar y mostrar como texto.
- `--ayuda` explica las órdenes, `--version` dice la versión y `--licencias` muestra las de todo lo que lleva dentro.
- `compilar` y `exportar` no admiten un archivo de pruebas, ni sustituyen un `.clrs`: un descuido con el nombre no se lleva
  un programa.

| Código de salida | Cuándo |
| ---: | --- |
| 0 | Todo fue bien |
| 1 | El programa tiene errores, se detuvo por uno, se interrumpió o alguna prueba no pasó |
| 2 | La orden no se entiende |

## Lo que se ve al ejecutar

Es lo mismo que en la 3.0.0, letra por letra: el encabezado, los errores, el resumen de las pruebas y el estado al final.
[`terminal.txt`](../../sdk/clrs/tests/terminal.txt) tiene 22 casos con lo que escribía ella, y además se compararon más de 2,000
de los [programas de referencia](programas-de-referencia.md).

- Los errores van a la salida de errores; lo demás, a la normal.
- Hay colores si es una terminal. La variable `NO_COLOR` los quita.
- Lo que escribe un programa se ve enseguida, aunque después calcule durante un rato.
- `Ctrl` + `C` lo detiene y se ve «Cancelado». En unas pruebas, se ve además el resumen de las que terminaron.
- Las pruebas de un programa con ventanas no las muestran: así no aparecen y desaparecen. Un diálogo que espera a una persona
  agota su tiempo.

## Exportar un ejecutable

```text
clrs exportar programa.clrs
```

El ejecutable es una copia de CLRS VM con el bytecode del programa detrás. No lleva el código, ni dice en qué carpeta estaba.
Hay dos bases, que van junto a `clrs`:

| Base | Para | Ocupa |
| --- | --- | ---: |
| `clrs-consola` | Programas sin ventanas | 1.8 MB |
| `clrs-ventanas` | Los que usan `clrs.lib.gui` | 17 MB |

- **Funciona sin instalar nada.** En Windows sólo usa bibliotecas del propio Windows; las de C van dentro. En Linux, sólo la de
  C, desde la versión 2.35.
- **Es para el sistema donde se exporta.** El de Windows se crea en Windows, y el de Linux, en Linux.
- **Sólo escribe lo que escribe el programa**, sin encabezado ni estado. Si se detiene por un error, su código de salida es 70.
- **En Windows, uno con ventanas no abre una consola**, salvo que use `leer`. Lo que muestra con `escribir` se ve si se inicia
  desde una terminal. Si falla sin tener una, el error sale en una ventana.
- **Los archivos que use el programa**, como las imágenes, hay que entregarlos con él. Sus rutas parten de la carpeta desde la
  que se abre.
- **No lleva firma.** Windows puede avisar la primera vez de que no conoce a quien lo hizo.

### Licencias

CLRS VM y lo que usa son de licencias libres que piden acompañar el programa con sus avisos. Van dentro del ejecutable, así que
no hay que añadir nada: se ven con `programa --licencias`. El programa es de quien lo escribió, que puede distribuirlo como
quiera.

## Por dentro

| Archivo de `sdk/clrs/src` | Qué hace |
| --- | --- |
| `arguments.rs`, `help.rs` | La orden que se pide, y la ayuda |
| `orders/` | Cada orden |
| `files.rs`, `disk.rs` | El programa que se pide, y los archivos del disco con su nombre de verdad |
| `style.rs`, `faults.rs`, `results.rs` | Los símbolos y colores, los errores y los resultados de las pruebas |
| `stage.rs` | Ejecutar un programa en la terminal, con su encabezado y cómo terminó. Lo comparten `ejecutar` y `dap` |
| `terminal.rs` | La consola de un programa. La comparten `clrs` y los ejecutables |
| `editor/`, `debugger/` | Los servidores para editores: [`lsp`](editores.md#cómo-está-hecho) y [`dap`](depurador.md#cómo-está-hecho) |
| `package.rs`, `exported.rs` | Poner un programa dentro de un ejecutable, y lo que hace éste al abrirlo |
| `system.rs` | Lo que se pide a cada sistema: los colores, la interrupción y la consola |
| `bin/` | Las dos bases |

- **El programa va al final del ejecutable**, con su longitud y una marca. El sistema no lo mira, y al abrirlo es lo primero que
  se busca.
- **Que Windows abra o no una consola** es un número de su cabecera. `clrs-ventanas` no la abre, y `exportar` lo cambia si el
  programa lee datos.
- **El icono** está en [`icono/`](../../sdk/clrs/icono/). [`build.rs`](../../sdk/clrs/build.rs) lo pone en los ejecutables de
  Windows sin necesitar el compilador de recursos de Microsoft.

### Los avisos

Están en [`avisos/`](../../sdk/clrs/avisos/): los de cualquier ejecutable y los que añaden las ventanas. Los reúne un guion,
que recorre lo que se enlaza en los dos sistemas:

```powershell
node scripts/sdk/update-notices.mjs
```

Hay que repetirlo al cambiar una dependencia o la versión de Rust. Si se olvida, GitHub avisa.
