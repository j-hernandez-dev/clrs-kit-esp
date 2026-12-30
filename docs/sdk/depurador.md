# Depurar desde un editor: `clrs dap`

`clrs dap` ejecuta los programas que pide un editor y los detiene donde haga falta. Hablan por DAP (*Debug Adapter Protocol*), el
protocolo común para eso, por la entrada y la salida del comando. La extensión de VS Code
[lo usa](../extension/sdk.md) para ejecutar, depurar y probar; cualquier otro editor con DAP puede hacerlo también.

```text
clrs dap
```

## Qué ofrece

Lo mismo que el [depurador de la 3.0.0](../tooling/debugger.md):

- **Puntos de interrupción**, con una condición, en cuáles de las veces cuentan o con un mensaje en lugar de detenerse. Se pueden
  cambiar con el programa en marcha. Uno puesto donde no hay ninguna instrucción pasa a la siguiente.
- **Avanzar**: entrar en una función, pasar por encima, salir de ella, seguir, pausar y terminar.
- **Ver** las llamadas en marcha, las variables de cada una y la memoria. Un arreglo grande se pide por partes, y una lista
  enlazada se abre nodo a nodo.
- **Archivos de pruebas**, enteros o sólo unos casos.
- **Programas con ventanas.** Una pausa vale también mientras esperan a la persona. La respuesta a cada evento lleva sus propias
  llamadas, y avanzar en una no entra en las demás.

## Lo que se pide al empezar

| Dato de `launch` | Qué es |
| --- | --- |
| `program` | El archivo. Una ruta relativa parte de `cwd` |
| `cwd` | La carpeta de la que parten los archivos que usa el programa. Si falta, la de `clrs dap` |
| `stopOnEntry` | Si se detiene al empezar. Sí, si no se dice. Una prueba lo hace sólo cuando ningún punto la detendría |
| `noDebug` | Ejecutar sin detenerse en ningún sitio |
| `console` | `integratedTerminal`, que es lo normal, o `internalConsole` |
| `tests` | En un archivo de pruebas, cuáles: `[{ "name": "ProbarDoble", "cases": [0, 2] }]`. Sin `cases`, todos sus casos |
| `unsaved` | Lo que hay escrito y no está guardado: `[{ "path": "…", "text": "…" }]`. Vale en lugar del archivo |
| `reports` | Lo que se quiere saber [además](#lo-que-no-está-en-dap): `results`, `coverage` y `steps` |

## Dónde se ejecuta el programa

- **En una terminal del editor**, si sabe abrirla (`supportsRunInTerminalRequest`). Se ve lo mismo que con `clrs programa.clrs`, y
  se escribe en ella lo que pida `leer`.
- **En la consola de depuración**, si no sabe o se pide `internalConsole`. Cuando el programa espera un dato, se escribe ahí mismo.

`Ctrl` + `C` en la terminal, o cerrarla, termina el programa. Cerrar el editor, también.

## Lo que no está en DAP

El panel de pruebas y los diagramas necesitan más que un depurador. Sólo se envía si se pide en `reports`, en avisos propios:

| Aviso | Cuándo | Qué lleva |
| --- | --- | --- |
| `clrs/started` | Al empezar | `files`, la ruta de cada archivo del programa. Con `coverage`, `points`: qué se mide, `[clase, nombre, lugar]` |
| `clrs/steps` | Mientras se ejecuta un programa, con `steps` | Los pasos, por partes |
| `clrs/testStarted` | Empieza una prueba | `name` y `case` |
| `clrs/testFinished` | Termina una | `status`, `message`, `place`, `output` y `duration`. Con `coverage`, `[punto, veces, veces que no]`. Con `steps`, los suyos |
| `clrs/notRun` | El archivo de pruebas tiene errores | `problems`, con su mensaje y su lugar |
| `clrs/finished` | Justo antes de `terminated` | `status`: `correct`, `error` o `cancelled`. Si falta, el programa se detuvo a medias |

- **Un lugar** es `[archivo, línea, columna, última línea, última columna]`. El archivo es su posición en `files`.
- **Unos pasos** llevan `places`, los lugares que todavía no se habían enviado, y `steps`. Cada paso es la posición de su lugar,
  porque un ciclo repite los mismos miles de veces. `isTruncated` dice si ya no se anotan más.

Los demás pasos son listas. Empiezan por su lugar, lo que ocurre y de qué parte del programa es: la principal es la 0, y cada
respuesta a un evento de una ventana, otra.

| Paso | Qué ocurre |
| --- | --- |
| `[lugar, "enter" o "return", parte, función, llamada, llamada que la hizo]` | Empieza o termina una función |
| `[lugar, "statement", parte]` | Una instrucción de otra parte que la anterior. Las que siguen son de ésa |
| `[lugar, "wait", parte, función]` | Espera a que la persona conteste al diálogo que abrió esa función |
| `[null, "idle", 0]` | Espera a que la persona use sus ventanas |

Lo que espera se dice sólo cuando no queda nada más que ejecutar. Si hay varios diálogos abiertos, es el de la parte principal o, si
no, el último.

## Rapidez

| Qué | Sin terminal | En una terminal |
| --- | ---: | ---: |
| Abrir un programa pequeño y llegar a su primera parada | 9 ms | 28 ms |
| Avanzar, y recibir la pila y las variables | 0.3 ms | 0.9 ms |
| 300,000 vueltas de un ciclo, con un punto cuya condición nunca se cumple | 130 ms | 130 ms |

## Cómo está hecho

```text
editor ── clrs dap                          sin terminal

editor ── clrs dap ── clrs dap --conectar   el segundo, en la terminal
```

Sólo el editor puede abrir una terminal, y el programa tiene que ejecutarse dentro. Por eso hay dos procesos. El primero pide la
terminal y espera a que el segundo se conecte a él, por la red del propio equipo y con una clave que sólo conocen ellos. Desde
entonces sólo pasa los mensajes de un lado a otro: quien depura es siempre el proceso que ejecuta el programa.

La 3.0.0 usaba dos archivos, uno para las órdenes y otro para lo que ocurría, y los miraba cada pocos milisegundos. Ahora un
programa detenido espera sin gastar nada, y las órdenes le llegan en el momento.

| Archivo de `sdk/clrs/src/debugger` | Qué hace |
| --- | --- |
| `client.rs` | Los mensajes |
| `launch.rs`, `sources.rs` | Lo que se pide ejecutar, los archivos del programa y dónde se puede detener cada uno |
| `session.rs` | Contesta al editor, y le cuenta lo que ocurre |
| `running.rs` | El programa, en otro hilo, y la consola de depuración |
| `breakpoints.rs`, `view.rs` | Los puntos de interrupción, y lo que se ve de un programa detenido |
| `relay.rs` | Abre la terminal y pasa los mensajes |
| `reports.rs` | Los avisos propios |

Detener el programa, calcular las condiciones y saber qué variables se ven es cosa de CLRS VM:
[seguir un programa](desarrollo.md#seguir-un-programa).

- **Pedir que termine** es una orden más. Si en 0.3 segundos no lo ha hecho, porque espera una línea o está dentro de una
  operación larga, se deja a medias.
- **Un programa que escribe mucho** no llena la memoria del editor: espera a que se atienda lo anterior.

## Comprobarlo

[`debugger.rs`](../../sdk/clrs/tests/debugger.rs) repite los ensayos del depurador de la 3.0.0 con un editor simulado, que abre
la terminal o no sabe hacerlo. Los de programas con ventanas están en
[`debugging_windows.rs`](../../sdk/pruebas/tests/debugging_windows.rs), con una persona simulada.

`compare-debugger.mjs` mantiene la misma conversación con la extensión de la 3.0.0 y con `clrs dap`, y dice en qué se distinguen:

```powershell
node scripts/sdk/compare-debugger.mjs --count 500
```

```powershell
node scripts/sdk/compare-debugger.mjs --count 500 --random todas
```

Las diferencias, todas a propósito, están en [programas de referencia](programas-de-referencia.md#el-depurador).
