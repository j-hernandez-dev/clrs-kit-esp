# El bytecode de CLRS y su máquina virtual

El bytecode es el código intermedio que genera clrsc y ejecuta CLRS VM. Qué es y qué no es está en el
[plan](plan-4.0.md#5-el-bytecode-de-clrs); aquí se explica cómo es por dentro.

## Un ejemplo

```text
Mayor(A[], n)
    mayor = A[0]
    para i = 1 hasta n - 1
        si A[i] > mayor
            mayor = A[i]
    retornar mayor
```

```text
Mayor  (2 parámetros)
    0  leer_posicion              r2, r0, 0, «A»                              ; línea 2
    1  copiar                     r3, 1                                       ; línea 3
    2  saltar                     → 7                                         ; línea 3
    3  leer_posicion              r4, r0, r3, «A»                             ; línea 4
    4  saltar_si_no_menor         r2, r4, → 6
    5  leer_posicion              r2, r0, r3, «A»                             ; línea 5
    6  avanzar                    r3, 1                                       ; línea 3
    7  restar                     r4, r1, 1
    8  saltar_si_menor_o_igual    r3, r4, → 3
    9  retornar                   r2                                          ; línea 6
```

`r0` y `r1` son los parámetros, `r2` es `mayor`, `r3` es `i` y `r4` guarda resultados intermedios. El primer dato de
casi todas las instrucciones es donde dejan su resultado.

Mientras no exista el comando `clrs` del bloque 13, se ve así, desde la carpeta `sdk`:

```powershell
cargo run --release --package pruebas -- bytecode programa.clrs
```

```powershell
cargo run --release --package pruebas -- ejecutar programa.clrs
```

## Registros y constantes

- **Es una máquina de registros.** Una instrucción dice de dónde toma sus datos y dónde deja el resultado, así que hacen
  falta la mitad que en una de pila. Cada llamada tiene sus registros, hasta 256.
- **Un operando es un registro o una constante** de la función. `sumar r5, r4, 1` no necesita cargar antes el `1`.
- **Cada variable tiene un registro mientras dura su bloque.** Si hay más de 96, las demás van a las *casillas lejanas* de
  la función. Los resultados intermedios de una expresión muy anidada también.
- **Los argumentos se escriben donde la función los espera.** Sus registros empiezan en el primer argumento, y no hay que
  copiarlos.
- **Las variables del nivel principal se quedan en los registros del programa.** Las funciones las leen de ahí con
  `leer_exterior`.
- **Una función que usa variables de la que la contiene** se crea al ejecutar con `crear_funcion`. Esas variables van en
  *cajas*, que las dos comparten. Las demás funciones son siempre la misma y se llaman directamente.
- **Las funciones de biblioteca se llaman con `llamar_biblioteca`.** No usan registros propios: reciben los argumentos y
  dan un valor.
- **Cada instrucción sabe de qué lugar del programa sale.** Por eso un error dice su línea y su columna, sin anotar nada
  mientras se ejecuta.

Las instrucciones, con lo que hace cada una, están en
[`instruction.rs`](../../sdk/bytecode/src/instruction.rs).

## El archivo `.clrsb`

Empieza por `CLRSB` y la versión del formato. Le siguen los textos, los nombres de los archivos, los de las funciones de
biblioteca que usa y las funciones. Al leerlo se comprueba que exista todo lo que nombra: un archivo
dañado da un error, no un comportamiento extraño.

La versión cambia cada vez que cambia una instrucción. CLRS VM sólo ejecuta la suya y, si no coincide, pide volver a
compilar el programa.

## CLRS VM

| Archivo | Qué hace |
| --- | --- |
| `machine.rs` | El ciclo que ejecuta las instrucciones, las llamadas y los errores |
| `value.rs` | Los valores |
| `heap.rs`, `text.rs`, `array.rs` | El almacén: los textos, los arreglos y lo que recuerdan las funciones |
| `convert.rs`, `power.rs` | Qué hace una operación con cada clase de valor |
| `show.rs` | Cómo se escribe un valor |
| `library.rs` | Las funciones de `clrs.lib.std`. [Cómo se ejecutan](desarrollo.md#cómo-ejecuta-clrs-vm-las-bibliotecas) |
| `math.rs`, `collation.rs` | Los cálculos matemáticos y el orden alfabético |
| `console.rs` | Por dónde lee y escribe un programa. Quien usa la máquina decide si es la terminal u otra cosa |

- **Un valor ocupa ocho bytes.** Un número son sus propios bits, y lo demás usa combinaciones que ningún número tiene. Con
  dieciséis bytes la máquina tardaba el doble.
- **El almacén se limpia solo.** Cada cierto tiempo la máquina marca lo que alcanza desde sus registros y quita lo demás.
  Así desaparece también lo que se apunta entre sí, como los nodos de una lista doble.
- **Unir textos no los copia** hasta que hace falta leerlos: añadir letras en un ciclo no cuesta más cada vez.
- **No usa `unsafe`.** Los registros son siempre 256 y se nombran con un byte, así que Rust sabe que existen sin
  comprobarlo en cada instrucción.

## Límites

| Qué | Límite | En la 3.0.0 |
| --- | --- | --- |
| Llamadas a medias | 100,000 | Unas 5,000, según la pila de Node.js |
| Memoria | 4 GB | La que admitiera Node.js, que se cerraba sin explicarlo |
| Longitud de una cadena | 536,870,888 | La misma |
| Posición de un arreglo | 4,294,967,294 | La misma |
| Parámetros de una función | 100 | 65,535 |
| Índices seguidos, como `A[i][j]` | 100 | Sin límite |

Al pasar uno, el programa se detiene con un error que lo explica. Los dos últimos se avisan antes de ejecutar.

## Rapidez

Tiempo total frente a la 3.0.0, que Node.js convierte a código de máquina mientras corre. Medido en Windows; el arranque
está incluido:

| Programa | 3.0.0 | SDK |
| --- | ---: | ---: |
| `escribir "hola"` | 64 ms | 12 ms |
| Un ciclo de 30 millones de vueltas | 313 ms | 291 ms |
| Fibonacci recursivo de 32 | 158 ms | 136 ms |
| Ordenación por inserción de 3000 números | 117 ms | 131 ms |
| Ordenación rápida de 300,000 números | 262 ms | 289 ms |
| Producto de matrices de 220 × 220 | 456 ms | 280 ms |
| Criba de 3 millones | 246 ms | 163 ms |
| 300,000 uniones de textos | 83 ms | 26 ms |
| 2 millones de nodos de lista | 127 ms | 189 ms |
| Conjetura de Collatz hasta 300,000 | 541 ms | 1,254 ms |
| Crear, ordenar y resumir un arreglo de un millón de números | 488 ms | 155 ms |
| Ordenar, unir, cambiar y separar 200,000 cadenas | 734 ms | 574 ms |
| 30 millones de llamadas a `Longitud` | 374 ms | 425 ms |
| 20 millones de llamadas a `Piso`, `RaizCuadrada`, `Seno` y `Maximo` | 191 ms | 285 ms |

La memoria baja de tres a diez veces: la criba usa 38 MB en lugar de 191, y Collatz, 5 en lugar de 45.
