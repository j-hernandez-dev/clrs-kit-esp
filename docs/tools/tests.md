# Las pruebas en VS Code

Qué es una prueba, qué funciones hay y cómo se ejecutan está en [la biblioteca de pruebas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/testing.md) de CLRS SDK,
que es quien las ejecuta. Aquí está lo que hace la extensión con ellas: el panel, la cobertura y el diagrama. Cómo le llegan los
resultados lo explica [CLRS SDK desde la extensión](../architecture/sdk.md#el-panel-de-pruebas).

- **Crear prueba** escribe `orden.prueba.clrs` junto a `orden.clrs`, con una prueba de ejemplo que
  pasa, y lo abre con el explorador de pruebas al lado. Si ya existe, sólo lo abre.
- **Probar algoritmo** abre el explorador de pruebas.

## Panel de pruebas

| Función | Cómo queda |
| --- | --- |
| Lista | Archivo → prueba → casos, con la posición de cada función |
| Ejecutar | Todo, un archivo, una prueba o un caso; también desde el margen del editor |
| Depurar | Una prueba, con pausas y variables |
| Cobertura | De los archivos que se prueban, también en el diagrama |
| Filtrar | Por nombre, estado o etiqueta, con el filtro propio de VS Code: `@clrs:lenta` |

- **La lista se lee sin ejecutar nada** y sigue lo que se escribe. Un error de sintaxis pasajero no
  la vacía.
- **Cada archivo se llama por su ruta** dentro de la carpeta abierta, como `pruebas/orden.prueba.clrs`.
  La lista también sigue a las carpetas que se mueven, se renombran o se eliminan. Un archivo de
  pruebas de otro lugar aparece mientras está abierto.
- **Los casos aparecen al ejecutar su prueba**, porque los calcula una función. Se conservan hasta
  la siguiente vez que se ejecute completa.
- **Se ejecuta lo que se ve en el editor**, aunque no esté guardado, con el mismo ejecutor y la
  misma salida que la terminal.
- **Si el programa tiene errores**, falla el archivo, con cada error en su línea.
- **Depurar** usa una sola sesión para lo elegido, aunque sean varios casos. No tiene límite de
  tiempo.
  - Se detiene en los puntos de interrupción, también en los archivos incluidos y en la función que
    da los casos. Si ninguno es de estos archivos, o sólo escriben un mensaje, se detiene en la primera
    línea de cada prueba.
  - Lo que escribe la prueba aparece en la consola de depuración, y el resultado, en el panel.
  - No guarda ningún archivo. VS Code lo haría antes de empezar y, con un documento sin título
    delante, pediría dónde guardarlo.
  - F5 y **Depurar algoritmo** en un archivo de pruebas depuran todas las suyas.
- **Cobertura** mide qué código ejecutan las pruebas elegidas, por archivo:
  - Cuentan los archivos que incluye el archivo de pruebas, también los que incluyen ellos. El de
    las pruebas no cuenta. Si no incluye ninguno, se miden sus funciones, salvo las `Probar…` y las
    `Casos…`.
  - Lo que ninguna prueba ejecuta aparece con cero, también `Principal`.
  - Si varios archivos de pruebas incluyen el mismo programa, se suma lo de todos. VS Code también
    muestra lo de una sola prueba.
  - Una prueba que falla sí mide. Una que se detiene a la fuerza no, y la cobertura queda como
    parcial: en el diagrama, lo que nadie ejecutó sale como desconocido y no como sin cubrir.
  - Al cancelar no se muestra nada: a medias no dice qué falta por probar.
  - El diagrama la muestra mientras no cambie el archivo, con el mismo porcentaje que VS Code.
- **Sin pruebas**, el panel queda como si la extensión no estuviera.

## Diagrama de flujo

Al abrir el diagrama de un archivo `.prueba.clrs`, la barra de reproducción tiene una lista con sus
pruebas. En los demás archivos la barra no cambia, aunque una función se llame `Probar…`: ▶ no la
ejecutaría como prueba.

| Momento | Qué se ve |
| --- | --- |
| Antes de ejecutar | Cada prueba con «Sin ejecutar». Elegir una lleva la vista a su función |
| Al ejecutar | Cada una cambia según termina, y sus casos aparecen por separado |
| Al terminar | La primera que no pasa, en la figura donde ocurrió y con el motivo en una línea |
| Al editar el archivo | De nuevo «Sin ejecutar»: esos pasos ya no son de lo que está escrito |

- **Se reproduce una prueba**, no todas seguidas. Empieza y termina en su función: el flujo global no
  interviene, porque la llama la biblioteca. Las respuestas a los eventos de un programa gráfico
  aparecen donde ocurrieron, como en cualquier programa.
- **Si todas pasan**, sigue la que se veía, o la primera de las que se ejecutaron. Así, al corregir un
  fallo se ve cómo pasa esa misma prueba. La que elige una persona vale hasta la siguiente ejecución.
- **Da igual dónde se ejecuten:** ▶, el panel o el depurador. Ejecutar una sola conserva los resultados
  de las demás.
- **Si la prueba no llega a empezar**, porque falla cargar el archivo o dar los casos, se ven esos pasos.

## Dónde está cada parte

| Parte | Archivo |
| --- | --- |
| Nombres públicos | `TestingFunctionName`, en `src/standard-library/LibraryNames.js` |
| Qué nombre tienen los archivos y las pruebas | `src/standard-library/testing/TestConventions.js` |
| Pedir las pruebas a CLRS SDK, y depurarlas | `extension/testing/SdkTestRun.js` y `TestDebugger.js` |
| El árbol del panel y sus archivos | `extension/testing/TestTree.js` y `TestWorkspace.js` |
| Ejecutar y depurar desde el panel | `extension/testing/TestRunController.js` |
| Lo que se escribe en la salida del panel | `extension/testing/TestReport.js` |
| Recuperar los pasos de un caso | `src/testing/TestSteps.js` |
| Decidir qué código se mide y reunirlo por archivo | `src/testing/TestCoverage.js` |
| Llevar la cobertura a VS Code y al diagrama | `extension/testing/TestCoverageReporter.js` y `TestCoverageStore.js` |
| Conservar el último resultado de cada prueba, con sus pasos | `extension/testing/TestResultStore.js` |
| Decidir qué pruebas lista el diagrama y cuál se ve | `extension/controllers/DiagramTests.js` |

Las funciones no declaran costo. El análisis de complejidad deja sin determinar las que las llaman y dice por qué; las funciones que se
prueban conservan su resultado.

Los resultados se ven mientras el panel está abierto. No se guardan en ningún archivo.
