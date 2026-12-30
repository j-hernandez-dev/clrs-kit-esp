# Programas de referencia

El SDK debe hacer lo mismo que la 3.0.0. Para comprobarlo hay miles de programas guardados con lo que la
3.0.0 hace con ellos, y un comando que compara cualquier otro.

## Qué se compara

| Resultado | Clave | Qué es |
| --- | --- | --- |
| Árbol | `tree` | El árbol del programa, o `null` si tiene un error de sintaxis |
| Errores | `errors` | Los que se encuentran antes de ejecutarlo, en orden, con su código, su texto y su posición |
| Ejecución | `run` | Lo que escribe, el error con el que se detiene y su código de salida |
| Pasos | `steps` | Por dónde pasa: cada instrucción, y cada función que empieza o termina |
| Paradas | `stops` | Dónde se detiene al depurarlo, por qué, y todo lo que se ve entonces |
| Pruebas | `tests` | Cómo termina cada una de sus pruebas, qué escribe y por dónde pasa |

Son JSON, y se comparan como texto: un número escrito de otra forma o dos claves en otro orden son
una diferencia. `run` falta en los programas que no se ejecutan, porque tienen errores o abren ventanas. `stops` sólo está en los que
llevan una sesión de depuración, y `tests`, en los archivos `.prueba.clrs`.

- El árbol y los errores son los que da `JSON.stringify` con los objetos de la 3.0.0. De los errores se
  guarda lo que recibe quien usa el lenguaje: código, texto, lugar, datos para corregirlo y los de un archivo incluido.
- El programa se ejecuta con `CLRS_TEST_MODE=1` y la semilla 1, así que `Aleatorio` da siempre los mismos
  números. No lleva el encabezado ni el tiempo que muestra la terminal.
- Las pruebas se ejecutan todas y midiendo la cobertura. `points` son los puntos que se miden, por archivo y en el orden de su
  texto: qué son, su nombre si son una función, y su archivo, sus líneas y sus columnas. La `coverage` de una prueba son
  ternas: la posición de un punto, las veces que se pasó por él y, si es una condición, las que no se cumplió. Cada paso
  tiene 2.5 segundos en lugar de 5, para no esperar a los que no terminan.
- Una sesión de depuración, `debug`, dice si se detiene al empezar, qué puntos de interrupción tiene y qué orden recibe cada vez
  que se detiene: `stepIn`, `stepOver`, `stepOut`, `continue` o `terminate`. Cuando se acaban, sigue hasta el final. De cada
  parada se comparan todas las variables, todas las llamadas y toda la memoria.
- Las ventanas se comparan aparte, con los programas de [aceptación](../gui/acceptance.md).

## Los casos guardados

Están en [`sdk/pruebas/casos/`](../../sdk/pruebas/casos/), con un archivo por grupo y un programa por línea:

| Grupo | Programas | Contenido |
| --- | ---: | --- |
| `sintaxis` | 1,400 | Programas con un error de sintaxis |
| `lenguaje` | 1,813 | Sin bibliotecas |
| `std`, `mem`, `tst`, `gui` | 974, 1,194, 361 y 444 | Los que usan cada biblioteca |
| `incluir` | 400 | De varios archivos |

```json
{"id":"std/5f0c…","files":{"/p/programa.clrs":"…"},"input":"7\n3\n","tree":"85944171f73967e8","errors":[],"run":{"status":0,"output":"10\n","error":""}}
```

El primer archivo de `files` es el que se ejecuta. `fragment` marca unas líneas sueltas, como las que se
eligen para ver su diagrama. Del árbol, de los pasos y de las paradas sólo se guarda la huella, FNV-1a de 64 bits, porque ocupan
mucho más que su programa.

Se eligieron entre los más de 23,000 programas distintos que usan las pruebas del kit, grabándolos mientras se
ejecutaban. A ellos se añadieron cientos escritos al azar. Hay al menos un ejemplo de cada
mensaje de error que apareció: más de 470 distintos.

Quedaron fuera los que usan nombres de JavaScript, los que no terminan, los de más de 6,000 caracteres, los que
tienen cientos de niveles, uno dentro de otro, y los que se llaman a sí mismos sin fin. Cuántos niveles o llamadas caben depende de la pila de
Node, y el SDK tendrá su propio límite, con sus propias pruebas.

## Comparar con el SDK

```powershell
cd sdk
cargo run --package pruebas
```

Compara todos los casos y dice cuántos son iguales, distintos o están pendientes. `cargo test` hace lo mismo, y
falla si algo es distinto o si falta algo que ya se dio por terminado.

Coinciden el árbol y los errores de todos los grupos y, en todos los programas que no abren ventanas, la ejecución, los
pasos, las paradas y los resultados de sus pruebas.

## Los programas con ventanas

Sus resultados necesitan GTK, así que se guardan aparte, en [`sdk/pruebas/ventanas`](../../sdk/pruebas/ventanas/). Se
grabaron con la 3.0.0 y GTK 4.22 en Windows, sin que nadie usara las ventanas:

| Archivo | Qué guarda |
| --- | --- |
| `operaciones.jsonl` | 16 sesiones con operaciones al azar sobre los 44 componentes. De cada una, lo que da y de qué avisa |
| `programas.jsonl` | 158 programas, con lo que escriben y cómo terminan: la [matriz mínima](../gui/acceptance.md#2-matriz-mínima) y 120 con eventos al azar |

Son una selección. Para el bloque 11 se compararon 270,000 operaciones y 380 programas, y sólo quedan estas diferencias, a
propósito:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| `EstablecerModoTema` y `ObtenerModoTema` | Elegían el modo claro u oscuro | No existen. Lo hacen [`EstablecerTema` y `ObtenerTema`](apariencia-gui.md#3-temas) |
| La respuesta a `cerrar` da algo que no es un valor lógico, y fue el programa quien cerró la ventana | Se detiene un poco después: aún ejecuta lo que sigue a `Cerrar` | Se detiene en ese momento |
| Un cálculo largo con una ventana abierta | La ventana no responde hasta que termina | Sigue respondiendo |

Cada bloque del plan añade su parte a `evaluate`, en [`lib.rs`](../../sdk/pruebas/src/lib.rs), y anota en
`FINISHED` los resultados y grupos que termina.

## Comparar cualquier programa

Desde la carpeta del repositorio, con Node.js y Rust:

```powershell
node scripts/sdk/compare.mjs programa.clrs
```

```powershell
node scripts/sdk/compare.mjs --random todas --count 200 --seed 1
```

El primero compara un programa y los archivos que incluye; `--input` indica un archivo con lo que lee. El
segundo usa programas al azar, de nueve familias: `formato`, `bloques`, `biblioteca`, `memoria`, `propiedad`,
`metodos`, `punteros`, `pruebas` y `errores`. La última rompe programas de las demás para comparar los mensajes.

Si algo cambia, muestra el resultado, el lugar exacto dentro de él y la línea del programa.

Además de esas familias, los bloques 4 y 5 se comprobaron con cerca de un millón de programas: los 23,000 recogidos,
tal cual y con cambios al azar en sus símbolos, sus caracteres, su sangría, sus nombres y sus líneas, y todas las
funciones gráficas con datos de cualquier clase. Sólo quedan estas diferencias, a propósito:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Un número que no cabe en 64 bits, como `1e999` | Avisa de un error interno | «El número es demasiado grande», en su lugar |
| Cientos de niveles, uno dentro de otro | Desde unos 160 paréntesis ya no los admite | Hasta 5000 |
| La pista «Los nombres sólo llevan letras sin acento» con signos de escrituras poco comunes, como `Ⅷ` | No la da | La da |
| Nombres de JavaScript, como `parseInt`, `Math` o `process` | Funcionaban por ejecutarse en Node.js, aunque no son de CLRS | No existen, como cualquier nombre sin definir |
| `CampoNumerico("a", "z", "b", 1)` | Además de avisar de los dos textos, dice que el mínimo supera al máximo | Sólo avisa de los textos |

La ejecución se comparó además con miles de programas al azar: operaciones con toda clase de valores, funciones dentro de
otras, ciclos y posiciones. Estas diferencias también son a propósito:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Comparar una función con `<` o `>` | Comparaba el texto de su código JavaScript | Nunca es menor ni mayor |
| La última cifra de una potencia larga, en 1 de cada 500 | La de Node.js, a veces mal redondeada: `31 ^ 31` da `1.7069174130723237e+46` | Con un exponente entero, siempre la más cercana: `1.7069174130723236e+46` |
| Los [límites](bytecode.md#límites) de llamadas, memoria, parámetros e índices | Los de Node.js | Los del SDK, con un error que lo explica |

Con `clrs.lib.std` se compararon más de 4,000 programas, con unas 150,000 llamadas de todas sus funciones, y aparte
cuatro millones de resultados de las matemáticas. Las diferencias son éstas:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| `Ordenar` en un equipo que no está en español | El orden de ese idioma: en inglés, `ñandú` va antes que `nube` | Siempre el del español |
| `Ordenar` 64 elementos o más, con números y cadenas mezclados | Un orden que puede contradecirse: `10 < "5"`, `"5" < 9` | Otro, que también puede. Con menos elementos es el mismo |
| `f[0]`, si `f` guarda una función de biblioteca | `NULO` | El error de cualquier otra función: no tiene posiciones |
| Sumar o unir una función como si fuera un texto, por ejemplo con `Suma` | Añadía su código JavaScript | Añade `función` |
| `EliminarArchivo` con una carpeta, en Windows | «No hay permiso para usar…» | «… es una carpeta, no un archivo», como en Linux |
| Un problema poco común con un archivo | Termina con un código de Node.js, como `EMFILE` | Termina con el código del sistema |
| `AMayusculas` con cuatro letras fonéticas, como `ɷ` | No cambian | Tienen mayúscula desde la última versión de Unicode |

Con `clrs.lib.mem` se compararon más de 13,000 programas: los de las familias `memoria`, `propiedad`, `metodos` y
`punteros`, y variaciones de los guardados. Una versión de la máquina que limpia el almacén en cada ocasión da lo mismo, y
ninguno de 250,000 programas con el bytecode dañado al azar la rompe. Las diferencias son éstas:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| `A[p]`, si `p` es un puntero y sólo se sabe al ejecutar | El índice «es un objeto de JavaScript» | «es un puntero» |
| Escribir sin llamarlas ocho funciones, como `ContarReferencias` | `[función countOwners]`, o `[función]` | `[función ContarReferencias]`, como las demás |
| `para … bajahasta` que empieza en una cadena, si sólo se sabe al ejecutar | En un programa con memoria las unía: `"5"` y `-1` daban `5-1` | Las resta, como en cualquier otro programa |

Con `clrs.lib.tst` se compararon unas 10,000 pruebas de la familia `pruebas` y de variaciones de las guardadas, la cobertura
de 1,577 programas y 1,410 programas de memoria que siguen después de cada error. Las diferencias son éstas:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Una función `Casos…` que devuelve un puntero, o lo pone en el lugar de una fila | Es «un objeto de JavaScript» | Es «un puntero» |
| Una afirmación que falla al llamarla con `AfirmarError(AfirmarIgual, [1, 2])`, dentro de otra instrucción | Señala toda la instrucción | Señala la llamada a `AfirmarError` |

Los pasos y las paradas se compararon además en unos 1,500 programas, cada uno con su sesión al azar: avances, puntos en cualquier
línea, cuentas, mensajes, y condiciones con toda clase de operaciones. No hay ninguna diferencia nueva.

## El editor

Lo que contesta [`clrs lsp`](editores.md) se compara con lo que veía el editor de la 3.0.0: los proveedores de la propia
extensión, con un VS Code simulado. Están en [`test/reference`](../../test/reference/README.md). [`preguntas.jsonl`](../../sdk/pruebas/editor/) guarda 330 programas y más de 10,000
preguntas, con la huella de cada respuesta. Entre los programas de referencia y otros al azar, enteros y a medio escribir, se
compararon además más de un millón de respuestas. Sólo quedan estas diferencias, a propósito:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Las ayudas y los avisos que hablaban de GTK | «Al ejecutarlo se prepara GTK de todos modos» | No lo dicen |
| Dos funciones con el mismo nombre en bloques distintos | Fallaba por dentro, y el editor se quedaba sin ningún aviso | Los da |
| Un aviso de memoria, si el programa es de un solo archivo | No enseñaba dónde se liberó, se transfirió o se prestó | Lo enseña, como con varios archivos |
| «Programa CLRS» en la jerarquía de llamadas | No decía a quién llama | Lo dice |
| Las sugerencias dentro de un método que todavía no tiene instrucciones | `este` era «de undefined» | Dice su estructura |
| Un emoji en un comentario anterior a unas `@etiquetas` | Podía avisar de que no eran de ninguna prueba | No se confunde |
| Nombres de JavaScript, como `console` | Se explicaban, tenían color y no dejaban llamar igual a otra cosa | Son como cualquier otro nombre |

Las guarda `scripts/sdk/update-editor.mjs`, y `test/sdk.editor.test.js` comprueba que la 3.0.0 sigue respondiendo lo mismo.

## Los diagramas y los informes

La extensión los hace con el árbol que da `clrs lsp`. Se comparan con los que hace si el programa lo lee el compilador en JavaScript:
los errores, el diagrama, las inclusiones, el informe de complejidad, el costo de cada línea, las funciones de los requisitos y los
colores del código.

```powershell
node scripts/sdk/compare-views.mjs --count 1000
```

```powershell
node scripts/sdk/compare-views.mjs --count 1000 --random todas
```

Se compararon más de 14,000 programas, entre los de referencia y otros al azar, y no hay ninguna diferencia. También dice cuánto tarda
cada uno en leerlos. Unos pocos de cada grupo se comprueban con las demás pruebas, en `test/sdk.programs.test.js`.

## El depurador

De [`clrs dap`](depurador.md) se compara toda la conversación con el editor: dónde queda cada punto de interrupción, cada parada
con sus llamadas y sus variables, los mensajes y cómo termina. La 3.0.0 contesta con el adaptador de la propia extensión. En
unas 3,600 sesiones al azar, con más de 10,000 paradas, no hay más diferencias que las de arriba.

Un programa con ventanas no se puede comparar así. Sus ensayos se repiten aparte, y hay dos diferencias, a propósito:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Pasar por encima de una instrucción de fuera de las funciones, en un programa con ventanas | Seguía hasta la primera función que se ejecutara | Se detiene en la siguiente instrucción |
| Avanzar en la última instrucción, si el programa no dejó ninguna ventana | Se detenía «esperando eventos» que no podían llegar | Termina |

Hay además tres en lo que se lee en la consola de depuración:

| Caso | 3.0.0 | SDK |
| --- | --- | --- |
| Lo que escribe una prueba | Llevaba un enlace a la primera línea del archivo | No lo lleva |
| El resultado de cada prueba | Sólo se veía en el panel | Se ve también ahí |
| Un editor que no abre terminales | No se podía | El programa escribe y lee en la consola |

## Volver a calcular los resultados

La 3.0.0 está congelada, así que no deberían cambiar. Sólo hace falta al guardar un resultado nuevo:

```powershell
node scripts/sdk/update-references.mjs --check
```

Con `--check` dice cuáles cambiarían, sin escribir nada. `test/sdk.references.test.js` repite una parte en cada
ejecución de las pruebas del kit.
