# Biblioteca de pruebas `clrs.lib.tst` — diseño para 3.0.0

> **Estado:** decisiones tomadas el 24 de diciembre de 2026. Hechos los bloques 1 a 5: las
> pruebas de un archivo `.prueba.clrs` se escriben con ayuda del editor y se ejecutan con ▶ o desde
> la terminal. Falta el panel de VS Code.

La meta es que una prueba sea **una función normal de CLRS**: se escribe con lo que
el estudiante ya sabe, se ejecuta como cualquier programa y también desde el panel
de pruebas de VS Code. Sustituye al marco actual de archivos `.clrs-tests.json`,
que se retira al final.

```clrs-es
incluir "clrs.lib.tst"
incluir "./orden.clrs"

ProbarConRepetidos()
    AfirmarIgual([1, 3, 3], OrdenarPorInsercion([3, 1, 3]))
```

La biblioteca se limita a los conceptos que comparten JUnit, xUnit.net, pytest y
Vitest. **No conoce los demás módulos:** ni los requisitos, ni el análisis de
complejidad.

## 1. Decisiones

| N.º | Decisión |
| ---: | --- |
| 1 | Las comprobaciones se llaman `Afirmar…`, la traducción de *assert*, y reciben **primero lo esperado**, como en JUnit y xUnit.net. |
| 2 | Las pruebas van en archivos `nombre.prueba.clrs`, y cada una es una función `Probar…` ([sección 4](#4-qué-es-una-prueba)). |
| 3 | Los datos de una prueba parametrizada salen de una función `Casos…` ([sección 5](#5-pruebas-parametrizadas)). |
| 4 | Las etiquetas van en el comentario, con `@` ([sección 7](#7-etiquetas)). Los requisitos usan `#`, para no mezclarse. |
| 5 | Una prueba sin afirmaciones pasa, como en las cuatro bibliotecas. El editor lo avisa. |
| 6 | Se pueden probar programas que usan `leer` y `escribir` desde la primera versión. |
| 7 | El resultado de una prueba no se guarda ni se escribe en ningún archivo. En los requisitos lo declara el usuario con `#verifica RF-001:Aprobada`, que ya existe y es independiente. |

## 2. Terminología

| En CLRS | JUnit | xUnit.net | pytest | Vitest |
| --- | --- | --- | --- | --- |
| Prueba | `@Test` | `[Fact]` | función `test_` | `test` |
| Afirmación | `Assertions` | `Assert` | `assert` | `expect` |
| Prueba parametrizada | `@ParameterizedTest` | `[Theory]` | `parametrize` | `test.each` |
| Casos | `@MethodSource` | `[MemberData]` | argumentos de `parametrize` | filas de `test.each` |
| Etiqueta | `@Tag` | `[Trait]` | `@pytest.mark` | `tags` (desde la 4.1) |
| Omitir | `@Disabled` | `Skip` | `pytest.skip` | `test.skip` |
| Conjunto | clase | clase | archivo | archivo o `describe` |

Una prueba sigue tres pasos: **preparar** los datos, **actuar** llamando al código y
**afirmar** el resultado.

## 3. Funciones

Once funciones, con un número fijo de argumentos y sin acentos, como las de
`clrs.lib.std`.

| Función | Afirma o hace |
| --- | --- |
| `AfirmarIgual(esperado, obtenido)` | Son iguales. En arreglos compara todo el contenido, también anidado. |
| `AfirmarDistinto(noEsperado, obtenido)` | No son iguales. |
| `AfirmarVerdadero(condicion)` | La condición es `VERDAD`. |
| `AfirmarFalso(condicion)` | La condición es `FALSO`. |
| `AfirmarAproximado(esperado, obtenido, tolerancia)` | La diferencia entre dos números no supera la tolerancia. |
| `AfirmarContiene(elemento, coleccion)` | El arreglo tiene el elemento, o la cadena, el texto. |
| `AfirmarError(funcion, argumentos)` | Al llamar a la función se produce un error. Devuelve su mensaje. |
| `FallarPrueba(mensaje)` | Falla siempre, con ese mensaje. |
| `OmitirPrueba(motivo)` | Termina la prueba sin aprobarla ni fallarla. |
| `PrepararEntrada(lineas)` | Lo que recibirán los siguientes `leer`. |
| `ObtenerSalida()` | Las líneas escritas con `escribir` hasta ese momento, en un arreglo. |

**Por qué hace falta `AfirmarIgual`.** En CLRS, `[1, 2] == [1, 2]` es `FALSO`, porque
compara si son el mismo arreglo, y `0.1 + 0.2 == 0.3` también lo es. La biblioteca
compara el contenido y, si la diferencia es de decimales, sugiere `AfirmarAproximado`.
`5` y `"5"` son distintos, y el mensaje lo explica.

**Qué cuenta como fallo.** Una afirmación que no se cumple es un fallo. Usar mal la biblioteca,
como dar una tolerancia negativa, es un error de quien escribe la prueba y se informa como tal.
`AfirmarVerdadero(1)` falla: sólo `VERDAD` es `VERDAD`.

**Errores.** La función se pasa por su nombre, que CLRS ya admite, y sus argumentos
en un arreglo:

```clrs-es
ProbarSaldoInsuficiente()
    mensaje = AfirmarError(Retirar, [100, 500])
    AfirmarContiene("Saldo", mensaje)
```

Sólo detecta lo que CLRS considera un error, como `LanzarError` u operar con `NULO`.
Leer una posición que no existe **no** da error hoy: devuelve un valor indefinido.
Cambiar eso sería una decisión del lenguaje, aparte de esta biblioteca.

**Entrada y salida.** Permiten probar un programa completo:

```clrs-es
ProbarSaludo()
    PrepararEntrada(["Ana"])
    Principal()
    AfirmarIgual(["Hola, Ana"], ObtenerSalida())
```

Cada `PrepararEntrada` sustituye a la anterior. Un `leer` sin datos preparados falla con un
mensaje claro, en vez de quedarse esperando. En un programa que no llamó a `PrepararEntrada`,
`leer` pide el dato en la terminal, como siempre.

## 4. Qué es una prueba

Una función es una prueba si cumple las dos condiciones:

1. está en un archivo que termina en `.prueba.clrs`;
2. su nombre es `Probar` seguido de una mayúscula o un número.

El sufijo es la convención de Vitest (`orden.test.ts`) y permite encontrar las pruebas
sin leer todos los archivos. El archivo incluye `clrs.lib.tst`, como cualquier otra
biblioteca, y puede estar junto al código o en su propia carpeta.

En el panel, `ProbarConRepetidos` se lee «Con repetidos». Las demás funciones del
archivo son auxiliares. `Probarla` tampoco es una prueba: después de `Probar` empieza
otra palabra. Las funciones `Probar…` de un archivo incluido son de ese archivo.

**Cada prueba empieza de cero.** El archivo se carga de nuevo en cada una, con sus
variables globales recién creadas. Por eso no hacen falta funciones de preparación
y limpieza: basta con declarar los datos comunes arriba.

```clrs-es
incluir "clrs.lib.tst"
datos = [3, 1, 2]

ProbarPrimero()
    datos[0] = 9
    AfirmarIgual(9, datos[0])

ProbarSegundo()
    AfirmarIgual(3, datos[0])
```

**`Principal` no se ejecuta solo al probar.** Hoy, incluir un archivo con `Principal`
lo ejecuta. Durante las pruebas no ocurrirá, así que se pueden probar las funciones
de `principal.clrs` sin mover nada. El código escrito fuera de las funciones sí se
ejecuta al cargar el archivo, pero no cuenta en `ObtenerSalida`.

## 5. Pruebas parametrizadas

Si la prueba tiene parámetros, sus datos salen de la función con el mismo nombre que
empieza con `Casos`, igual que `@MethodSource` en JUnit. Cada fila es un caso
independiente y su primer valor lo nombra:

```clrs-es
CasosOrdenar()
    retornar [
        ["vacío", [], []],
        ["un elemento", [5], [5]],
        ["invertido", [3, 2, 1], [1, 2, 3]],
        ["con repetidos", [2, 1, 2], [1, 2, 2]]
    ]

ProbarOrdenar(caso, entrada, esperado)
    AfirmarIgual(esperado, OrdenarPorInsercion(entrada))
```

Si falla «invertido», los otros tres se ejecutan igual. Con un ciclo dentro de una
prueba normal, el primer fallo ocultaría el resto.

- `CasosOrdenar` se llama de nuevo en cada caso: si una prueba cambia sus datos, el siguiente
  no lo nota.
- Dos filas con el mismo nombre se distinguen con un número: «igual» e «igual (2)». Sin nombre,
  se muestra su posición.
- Si una fila no tiene tantos valores como parámetros tiene la prueba, sólo ese caso da error.
  Si la función falla, no retorna un arreglo o no tiene filas, lo da la prueba completa.

## 6. Dónde se ejecutan

Un solo ejecutor para los dos lugares: el resultado no puede ser distinto.

### ▶ Ejecutar y la terminal

En un archivo `.prueba.clrs` se ejecutan sus pruebas y se muestra un resumen:

```text
● Pruebas CLRS
────────────────────────────────────────────────────────────
▶ orden.prueba.clrs

✓ Con repetidos
✕ Ordenar · invertido
    Se esperaba  [1, 2, 3]
    Se obtuvo    [1, 3, 2]
    Primera diferencia: posición 1, se esperaba 2 y se obtuvo 3.
    Línea 14
○ Con negativos — omitida: falta decidir el orden

✕ 1 falló, 4 pasaron y 1 omitida
```

El comando termina con un código distinto de cero si algo falla, para poder usarlo
en una integración continua. Un archivo sin pruebas también lo hace.

De las que no pasan se muestra además lo que escribieron. Si todas fallan por lo mismo, como un
error al cargar el archivo, la causa se explica una sola vez. Las rutas relativas parten de la
carpeta de la terminal, igual que en un programa.

### Panel de pruebas de VS Code

| Función | Cómo queda |
| --- | --- |
| Lista | Archivo → prueba → casos, con la posición de cada función |
| Ejecutar | Todo, un archivo, una prueba o un caso; también desde el margen del editor |
| Depurar | Una prueba, con pausas y variables |
| Cobertura | De los archivos que se prueban, también en el diagrama |
| Filtrar | Por nombre, estado o etiqueta, con el filtro propio de VS Code |

### Resultados

| Estado | Cuándo |
| --- | --- |
| Pasó | Se cumplieron todas las afirmaciones |
| Falló | No se cumplió una |
| Error | El programa se detuvo por otro motivo |
| Tiempo agotado | Superó 5 segundos, por ejemplo por un ciclo infinito; las demás continúan |
| Omitida | Llamó a `OmitirPrueba` |

Los resultados se ven en la terminal y en el panel mientras está abierto. No se
guardan en ningún archivo.

## 7. Etiquetas

Una etiqueta es una palabra que agrupa pruebas para ejecutar sólo esas. Va en el
comentario, porque describe la prueba y no se ejecuta. Así el panel puede filtrar sin
haber corrido nada:

```clrs-es
/* @etiquetas humo, integracion */
ProbarProgramaCompleto()
    PrepararEntrada(["3"])
    Principal()
    AfirmarContiene("Listo", ObtenerSalida())
```

**Son palabras libres.** La biblioteca no conoce tipos de prueba: sólo hay funciones `Probar…`,
y todas se ejecutan igual. Los nombres habituales responden a preguntas distintas y se solapan,
así que una prueba puede llevar varios:

| Pregunta | Nombres |
| --- | --- |
| ¿Cuánto código abarca? | Unitaria, de componente, de integración, de sistema, de extremo a extremo |
| ¿Para qué o cuándo se ejecuta? | De humo, de regresión, de cordura, de aceptación |
| ¿Qué comprueba? | Funcional, no funcional |

Es el modelo de JUnit y xUnit.net: se escribe la palabra y ya está. pytest y Vitest piden
declararlas en un archivo de configuración, para detectar errores al escribirlas. Aquí no hay
otro archivo que mantener; a cambio, el editor sugiere las que ya usa el archivo.

- Cada una es una sola palabra, con letras, números, `-` o `_`, y varias se separan con comas.
- «Integración» e «integracion» son la misma: no cuentan las mayúsculas ni los acentos.
- Van en un comentario de bloque, justo antes de la prueba. El mismo comentario puede llevar
  una descripción y los `#verifica` de los requisitos.

## 8. Ayuda del editor

- Autocompletado, documentación al pasar el cursor y corrección rápida que añade el
  `incluir`, como en las otras bibliotecas.
- Fragmentos `prueba`, `pruebacasos` y `archivopruebas`.
- Avisos en Problemas, que no impiden ejecutar:

| Aviso | Ejemplo |
| --- | --- |
| Prueba sin afirmaciones | `ProbarAlgo` no comprueba nada, ni por sí misma ni a través de otras funciones |
| Faltan los datos | `ProbarOrdenar(caso, a)` sin `CasosOrdenar` |
| Datos sin prueba | `CasosOrdenar` sin `ProbarOrdenar`, o que esta no tenga parámetros |
| Archivo sin pruebas | Un `.prueba.clrs` sin ninguna función `Probar…` |
| Prueba fuera de su archivo | Una función `Probar…` o `Principal` usa `Afirmar…` en un archivo que no termina en `.prueba.clrs` |
| Etiquetas | `@etiqueta` en singular, vacías, con espacios, en un comentario `//` o sin una prueba después |

Un archivo que sólo declara funciones auxiliares con afirmaciones no se avisa, porque lo
incluyen los de pruebas. Los avisos aparecen cuando el programa no tiene errores.

## 9. Cómo se ejecuta por dentro

- **Un proceso por archivo.** El programa se genera como una función, `loadTestProgram`, que se
  llama en cada caso y da variables nuevas. Mil casos sencillos tardan unos 0.2 segundos; con un
  proceso para cada uno, como hace el marco actual, sería cerca de un minuto.
- **Un ciclo infinito** sólo pierde su caso: el proceso se detiene y otro nuevo continúa con el
  siguiente. El límite de 5 segundos es para cada paso: cargar el archivo, pedir los datos o
  ejecutar un caso. Abrir el proceso tiene su propio límite, más largo.
- **Lo mismo si el proceso se cae**, por ejemplo por agotar la memoria. Si lo que falla es cargar
  el archivo, no se insiste: todas sus pruebas dan ese error.
- **Los avisos del proceso** llegan por un canal propio, antes de cada paso y de forma inmediata.
  Así se sabe en qué caso quedó atrapado.
- **Los archivos con interfaz gráfica** conservan un proceso por caso, para no compartir el estado
  de GTK. Cada operación espera a los eventos que provocó, así que la línea siguiente ya ve sus
  efectos y el fallo de una respuesta es de su prueba. La prueba termina con su función, aunque
  deje ventanas abiertas.
- **`Aleatorio` se repite:** cada caso recibe siempre la misma semilla.
- **Límites:** un millón de caracteres escritos por caso y 5 minutos por archivo. Se conserva la
  confianza del espacio de trabajo.

### Dónde está cada parte

| Parte | Archivo |
| --- | --- |
| Nombres públicos | `TestingFunctionName`, en `src/standard-library/LibraryNames.js` |
| Firmas y ayuda | `src/standard-library/testing/TestingFunctionCatalog.js` |
| Comparar y mostrar valores | `src/runtime/testing/TestingValues.js` |
| Las once funciones | `src/runtime/testing/TestingRuntime.js` |
| Qué nombre tienen los archivos, las pruebas y los casos | `src/standard-library/testing/TestConventions.js` |
| Leer las pruebas y las etiquetas de un archivo | `src/testing/program/TestProgramReader.js` y `TestTags.js` |
| Avisos en Problemas | `src/testing/program/TestDiagnosticsService.js` |
| Colores y sugerencias de `@etiquetas` | `src/testing/program/TestTagIntelligence.js` |
| Generar el programa para probarlo | `JavaScriptGenerator.generateTestProgram` |
| Decidir qué se ejecuta y reunir los resultados | `src/testing/program/TestExecutor.js` |
| Abrir el proceso y detenerlo a tiempo | `src/testing/program/TestSessionProcess.js` |
| Ejecutar los casos dentro del proceso | `src/runtime/testing/TestSession.js` |
| Unir la CLI con el ejecutor | `src/application/usecases/RunTestsUseCase.js` |
| Mostrar los resultados en la terminal | `src/application/presenters/TestResultsPresenter.js` |
| Su inclusión en el JavaScript | `src/compiler/runtime/source/TestingFunctionsSource.js` |

`src/testing/program` es lo nuevo; las demás carpetas de `src/testing` son del marco anterior.

Las funciones de `src/runtime/testing` son autocontenidas: su fuente se copia en el
JavaScript del programa, y sólo si usa la biblioteca. Los demás programas generan el mismo
código que antes.

Una afirmación que no se cumple lanza un error con `clrsTest: { status, heading }`, donde
`status` es `failed` o `skipped`. El ejecutor distingue así un fallo de un error.

El emisor llama a estas funciones con `.call(ubicación, …)`. Sin eso, `AfirmarIgual(6, Doble(3))`
señalaría la última línea ejecutada, que está dentro de `Doble`.

Las funciones no declaran costo. El análisis de complejidad deja sin determinar las que las
llaman y dice por qué; las funciones que se prueban conservan su resultado.

## 10. Qué pasa con el marco actual

Como con Mermaid: se construye el nuevo, se cambia y al final se borra el anterior.

| Parte | Destino |
| --- | --- |
| Archivos `.clrs-tests.json`, su lector, su descubrimiento y su esquema | Se eliminan |
| Comparadores de texto, explicación de diferencias y divergencias | Se eliminan: compara la biblioteca |
| Fuentes externas de casos | Se eliminan: nadie las usa |
| Comando **Crear suite de pruebas CLRS** | Pasa a crear un archivo `.prueba.clrs` |
| Plantillas de proyecto, primeros pasos y README | Se reescriben |
| Panel, depuración, cobertura y presentación de resultados | Se adaptan |
| Proceso aislado, semilla y límites | Se adaptan |

La cobertura necesita un cambio de fondo: hoy sólo mide el archivo principal y excluye
los incluidos. Con las pruebas en su propio archivo, mediría `orden.prueba.clrs` y no
`orden.clrs`, que es lo que interesa.

Los `.clrs-tests.json` existentes dejan de funcionar en 3.0.0. El `CHANGELOG` y el
README mostrarían cómo pasar un caso:

```json
{ "name": "Suma dos positivos", "input": ["5", "8"], "expectedOutput": ["13"] }
```

```clrs-es
incluir "clrs.lib.tst"
incluir "./suma.clrs"

ProbarSumaDosPositivos()
    PrepararEntrada(["5", "8"])
    Principal()
    AfirmarIgual(["13"], ObtenerSalida())
```

Un programa sin `Principal`, con todo su código fuera de funciones, tendría que
pasarlo antes a `Principal`. Es el único caso que exige tocar el programa.

## 11. Bloques

| N.º | Bloque | Resultado |
| ---: | --- | --- |
| 1 | La biblioteca en el lenguaje | `clrs.lib.tst` se reconoce, se autocompleta y se documenta |
| 2 | Las once funciones | Comparan, explican la diferencia y capturan entrada, salida y errores |
| 3 | Reconocer las pruebas | Archivos, nombres, casos, etiquetas y avisos en Problemas |
| 4 | El ejecutor | Un proceso por archivo, casos aislados y ciclos infinitos controlados |
| 5 | ▶ y terminal | Resumen y código de salida |
| 6 | Panel de pruebas | Árbol, ejecución y resultados en el editor |
| 7 | Depurar una prueba | Pausas y variables en un caso |
| 8 | Cobertura | Archivos incluidos, y su reflejo en el diagrama |
| 9 | El cambio | Plantillas, comando, fragmentos, guía, Copilot y ejemplos |
| 10 | Retirar el marco anterior | Sin rastros, con una prueba que impide que vuelvan |
| 11 | Cierre | Recorrido completo en VS Code real y todas las comprobaciones |

El marco actual sigue funcionando hasta el bloque 9. Los más delicados son el 4 y el 8,
porque cambian la ejecución y la instrumentación.

## 12. Fuera del alcance

- Afirmaciones sobre la complejidad y cualquier otra unión con los demás módulos.
- Simulaciones de funciones y comparación con copias guardadas.
- Límite de tiempo distinto para cada prueba y ejecución en paralelo.
- Ejecutar una carpeta entera o una etiqueta desde la terminal.
- Convertir automáticamente los `.clrs-tests.json`.
