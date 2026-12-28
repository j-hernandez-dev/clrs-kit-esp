# Línea base de la 3.0.0

Revisión por módulos previa a la 3.0.0: qué contratos no deben cambiar, cuánto
tardaba y cuánto tarda cada parte, y qué se encontró en cada bloque. La página anterior, de la
2.0.4, está en la [etiqueta de la 2.2.0](https://github.com/j-hernandez-dev/clrs-kit-esp/blob/v2.2.0/docs/architecture/baseline-2.0.4.md).

## Contratos públicos

[`3.0.0.contracts.json`](baselines/3.0.0.contracts.json) registra lo que ven los
usuarios y otros programas:

| Superficie | Qué se registra |
|---|---|
| Extensión | Identificador, comandos, menús, activación, snippets, lenguaje, depurador e inicio guiado. |
| Lenguaje | Palabras reservadas, literales, operadores, globales admitidos y un diagnóstico de cada fase. |
| Bibliotecas | Funciones de cada biblioteca, tipos de `clrs.lib.mem` y la versión de `node-gtk`. |
| Pruebas | Sufijo de los archivos, prefijos de las funciones, resultados, avisos y límites de tiempo. |
| Requisitos | Etiquetas y dónde se usa cada una. |
| Diagrama | Operaciones de edición y campos de cada figura. |
| Exportación | Perfiles, archivos y manifiesto de un proyecto CLI y otro GUI. |

`npm run check:release-contracts` compara el código con ese archivo y verifica que
la versión sea la misma en el manifiesto, el lockfile, el README y el CHANGELOG.
Si un contrato cambia a propósito, el cambio se anota en el CHANGELOG y se registra
con `npm run write:release-contracts`, en el mismo commit.

Frente a la 2.0.4 cambian los nombres de las funciones de la biblioteca, que ahora
se incluyen por archivo; hay 82 funciones gráficas en lugar de 61, una biblioteca
de pruebas y otra de memoria, el paso de los ciclos y los requisitos en comentarios; y desaparecen
BROKER.95 y los archivos `.clrs-tests.json`. El [CHANGELOG](../../CHANGELOG.md)
describe cada uno. No cambian el lenguaje de VS Code, sus gramáticas, el depurador,
los estados de una traza ni los proyectos JavaScript exportados.

## Mediciones

`node scripts/architecture/collect-baseline.mjs metrics` mide cada módulo con un
mismo programa de 100 algoritmos clásicos (923 líneas), sin red, navegador ni GTK. Necesita
los builds ya hechos y tarda medio minuto. Los valores dependen del equipo: sirven
para comparar un antes y un después, no como límite.

Windows x64, Intel Core Ultra 7 155H, Node 24.16.0. Es la mediana, antes y después de la
revisión ([datos completos](baselines/3.0.0.evidence.json) de la segunda):

| Módulo | Qué se mide | Antes (ms) | Después (ms) |
|---|---|---:|---:|
| Lenguaje | Leer el programa | 32,1 | 14,1 |
| Lenguaje | Análisis semántico | 6,3 | 2,8 |
| Lenguaje | Diagnósticos completos | 32,0 | 13,3 |
| Editor | Autocompletar | 4,1 | 2,1 |
| Editor | Ayuda al señalar | 1,6 | 1,2 |
| Editor | Colores semánticos | 2,1 | 2,0 |
| Editor | Cambiar un nombre | 1,4 | 1,4 |
| Editor | Formato | 1,9 | 2,0 |
| Compilador | Generar JavaScript | 8,4 | 7,0 |
| Ejecución | Programa mínimo, de principio a fin | 238,0 | 237,0 |
| GUI | Programa con todos los componentes, sin GTK | 210,6 | 116,3 |
| Complejidad | Costos de 20 funciones | 591,5 | 165,9 |
| Informe | Construir el de 20 funciones | 5,4 | 5,0 |
| Informe | Cabeceras de costo del editor | 9,7 | 11,2 |
| Diagramador | Construir el modelo | 6,4 | 7,5 |
| Diagramador | Preparar el envío a la vista | 5,8 | 6,9 |
| Pruebas | Archivo con 100 pruebas | 289,9 | 285,4 |
| Requisitos | Reunir un proyecto de tres archivos | 1,2 | 1,0 |
| Requisitos | Escribir el Markdown | 0,2 | 0,2 |

El cálculo de costos era la única parte lenta, unos 30 ms por función, y ocupaba además
el 40 % de la CPU de las pruebas unitarias: lo reduce el [bloque 7](#bloque-7). La tabla mide un
programa que se lee por primera vez. Lo que mejoró al escribir, ejecutar, depurar o abrir una
ventana está en su bloque.

| Publicado | 2.0.4 | Hoy |
|---|---:|---:|
| VSIX | 10,16 MB | 3,13 MB |
| Extension Host | 4,21 MB | 3,00 MB |
| CLI | 1,30 MB | 1,00 MB |
| Vistas | 11,54 MB | 2,30 MB |

VS Code carga la extensión en una décima de segundo y la activa en unos 25 ms. Un programa gráfico
mínimo se convierte en 491 kB de JavaScript, porque incluye la biblioteca entera.

## Revisión por módulos

Cada bloque usa el módulo de verdad y lo compara con su documentación, reproduce
cada error con una prueba antes de corregirlo, actualiza o retira sus pruebas,
ordena la arquitectura sólo donde estorba y mejora el rendimiento sólo si se nota.
No agrega funciones ni cambia el comportamiento documentado.

| Bloque | Alcance | Estado |
|---:|---|---|
| 1 | Integración continua, pruebas lentas, contratos y mediciones | Hecho |
| 2 | Lenguaje: léxico, sintaxis, semántica y mensajes | Hecho |
| 3 | Editor: autocompletado, navegación, renombrar, formato e inclusiones | Hecho |
| 4 | Compilador y ejecución: JavaScript generado, biblioteca, terminal y procesos | Hecho |
| 5 | Biblioteca GUI: componentes, eventos y preparación de GTK | Hecho |
| 6 | Complejidad: que las cotas sean correctas, y sus pruebas | Hecho |
| 7 | Complejidad: velocidad y división de sus archivos más grandes | Hecho |
| 8 | Informe, PDF y piezas que comparten las vistas | Hecho |
| 9 | Diagramador: edición y su controlador | Hecho |
| 10 | Depurador y pruebas: sesiones, trazas y panel | Hecho |
| 11 | Requisitos y exportación de proyectos | Hecho |
| 12 | Extensión: arranque, comandos, permisos, residuos y documentación | Hecho |

### Bloque 1

- La integración continua fallaba en su primer paso desde el 20 de diciembre: los
  contratos registrados eran los de la 2.0.4. Como ese paso detenía los demás, ninguna
  prueba se ejecutó en Linux ni macOS desde entonces. Ahora cada comprobación es
  independiente.
- Seis pruebas usaban rutas de Windows y habrían fallado en los otros sistemas.
- `test:unit` ejecuta todos los archivos de `test/`; antes sus 240 nombres se escribían
  a mano en varios comandos. Se retiraron 27 comandos y unas 60 comprobaciones que sólo
  comparaban el texto de esas listas.
- `node:test` vigila cada `await` de una prueba, y contar los pasos de un programa CLRS
  dentro de ella lo hacía casi cinco veces más lento. Ahora se cuentan en un hilo aparte: la
  prueba más lenta baja de 24,8 a 4,7 s.
- El estilo sólo daba avisos y no miraba `.mjs`, `.cjs` ni `.jsx`. Ahora un error detiene
  la comprobación en todos los archivos, incluido un componente de React sin importar.
- El VSIX publicaba cualquier archivo suelto de la raíz. Ahora sólo lo que enumera
  `files`, y ocupa 0,55 MB menos.

### Bloque 2

- **Resultados incorrectos.** `no a > b` negaba sólo `a`; `- -x` le restaba 1 a la variable;
  `-x ^ 2` y `F(x) ^ 2` no se podían ejecutar; y `!=` no era lo contrario de `==`. El
  [orden de las operaciones](../language/frontend.md#precedencia-de-los-operadores) se
  comprueba ahora con cientos de expresiones al azar, también en el depurador.
- **Reglas acordadas.** Una instrucción por línea, cadenas de una línea y exponentes con
  signo. El README ya no dice que asignar un arreglo lo copia.
- **Mensajes.** Reconocen las equivocaciones más comunes, señalan la línea incompleta y no la
  siguiente, y salen en el orden del archivo.
- **Ubicaciones.** Cada nodo abarca exactamente su texto. Antes terminaba en el último operador
  o llegaba hasta la instrucción siguiente.
- **Rendimiento.** Los diagnósticos del programa de referencia bajan de 32,0 a 14,4 ms, y el
  análisis semántico, de 6,3 a 1,6 ms. El parser calcula las ubicaciones mientras lee, no usa
  excepciones para distinguir una función de una llamada, y sólo se buscan elementos gráficos
  si el programa incluye esa biblioteca.
- **Limpieza.** Se retiraron tres tipos de nodo que la gramática no produce, el despacho
  repetido de instrucciones y seis pruebas repetidas o sin valor.
- **Integración continua.** Su primera ejecución completa mostró que con Node 26 los arreglos se
  escribían como `Proxy([…])`, y tres pruebas que dependían de la carpeta temporal.

### Bloque 3

- **Una sola lectura del documento.** El editor tenía dos maneras de saber qué es cada nombre:
  una exacta, que sólo servía si todo el documento era correcto, y otra con expresiones
  regulares, que era la que actuaba al escribir. Ahora hay una, basada en el lexer
  ([detalles](../editor/services.md#lectura-del-documento-mientras-se-escribe)). De ahí salían
  las sugerencias de bloques cerrados, los parámetros de otra función y las ayudas dentro de
  comentarios.
- **Errores en otra línea.** El modelo semántico se construía y se descartaba si había un error:
  se perdían el esquema, las definiciones y las referencias de todo el documento.
- **Cursor al final de un nombre.** Ahí no funcionaban las definiciones, las referencias, la
  jerarquía de llamadas ni el cambio de nombre.
- **Cambio de nombre.** En 85 000 cambios al azar, 213 alteraban el programa. Ahora ninguno.
- **Enlaces simbólicos.** Cada archivo conserva la ruta con la que está abierto en el editor.
- **Rendimiento.** Después de cada cambio, las sugerencias, la firma, las indicaciones y los
  colores tardan juntos 30 ms en vez de 1400 con 4500 líneas, y 3 en vez de 66 con 900. Con diez
  archivos incluidos, cada cambio se analiza en 24 ms en vez de 115. Formatear 6000 líneas con
  comentarios baja de 41 a 6.
- **Limpieza.** Unas 4300 líneas menos: la segunda implementación, el código repetido de ocho
  adaptadores de VS Code y cinco correcciones previstas para diagnósticos que nadie produce.
- **Integración continua.** El bloque 2 pasó completo en macOS y en Windows con Node 22 y 24.
  Mostró que en Linux un programa podía perder el final de su salida, y que agotar la pila
  del parser daba a veces un error interno.

### Bloque 4

- **Reglas acordadas.** Un arreglo se crea con `[]` o con sus valores antes de escribir en sus
  posiciones; un índice es un entero desde cero; `escribir` muestra los valores como se escriben
  en CLRS; y `Copiar` copia todos los niveles. El editor avisa de lo que fallaría siempre y el
  resto se comprueba al ejecutar ([detalles](../language/compilation.md#valores-y-arreglos)).
- **Valores de JavaScript a la vista.** Leer una posición vacía devolvía otro arreglo y hacía
  crecer el primero, `x[0] = 1` cambiaba un número por un arreglo sin decirlo, `A[-1]` guardaba un
  valor que después no aparecía, y `escribir` daba otro sentido a `%d`.
- **Una sola regla para todos.** El programa, el editor, el depurador y las pruebas usan
  `ValueRules.js`. Antes el depurador tenía su propia copia de 46 funciones de la biblioteca, que
  ya no hacían lo mismo.
- **Entrada redirigida.** El segundo `leer` de un programa no terminaba nunca. En una terminal, las
  líneas pegadas de una vez se perdían.
- **Errores en otra línea.** Después de llamar a una función, un error en la misma línea se
  atribuía al interior de esa función.
- **Análisis de costo.** Afirmaba que terminaba un ciclo que no termina, si una función alarga el
  arreglo global que lo limita. `Copiar` cuenta los elementos de todos los niveles.
- **Rendimiento.** Ordenar 2000 números por burbuja baja de 243 a 92 ms; Fibonacci(29), de 129 a 29;
  sumar 3 millones de números, de 130 a 38; y multiplicar dos matrices de 60 × 60 llenadas por
  posiciones, de 247 a 27. Las funciones que no leen ni usan archivos ya no esperan, y la ubicación
  de cada paso no crea un objeto.
- **Limpieza.** Se retiraron seis archivos que sólo usaban sus propias pruebas, y siete pruebas:
  seis de esos archivos y una que no comprobaba nada.
- **Exportación.** La validación del ejecutable de consola buscaba un texto que cambió en el
  bloque 3. Ahora una prueba lo vigila.

### Bloque 5

- **Un ensayo que no existía.** `npm run test:gui:random` aplica operaciones al azar a los 44
  componentes con GTK real. Encontró buena parte de los errores de este bloque; las pruebas no podían
  verlos, porque el doble de GTK era más permisivo que GTK. Ahora lo imita en esos puntos.
- **Un programa que no terminaba.** `Cerrar` no hacía nada con una ventana que nunca se mostró. Dieciséis
  pruebas describían lo correcto y pasaban sólo por el doble.
- **Respuestas mezcladas.** Dos respuestas a eventos que pudieran abrir un diálogo avanzaban a la vez:
  una búsqueda y la siguiente mezclaban sus filas en la tabla. Ahora van
  [de una en una](../gui/api-catalog.md#46-orden-de-las-respuestas).
- **Avisos perdidos.** GTK no avisa si la fecha cambia de mes con el mismo día, si una opción cambia de
  texto en el mismo lugar o si una fila elegida se mueve. Los estados se repasan tras cada operación.
- **Valores que se perdían.** Quitar un icono que no había borraba el texto. Los márgenes mayores que
  32767 y lo que sigue al carácter nulo desaparecían sin decirlo; ahora son errores. `opacidad` y
  `alineacion_texto` se leen como se escribieron.
- **Regla acordada.** Las celdas de `Tabla` muestran `VERDAD` y `FALSO`, como `escribir`.
- **Preparación de GTK.** Un antivirus que revisara los archivos nuevos hacía fallar la instalación en
  Windows, y los límites de tiempo no alcanzaban en un disco o una conexión lentos.
- **Rendimiento.** Un programa que abre y cierra una ventana baja de 1.92 a 1.22 s. GTK se cargaba tres
  veces: para comprobar la instalación, para repetirlo dentro del programa y para usarla. Fibonacci(29)
  dentro de un programa gráfico baja de 248 a 146 ms.
- **Arquitectura.** `GuiBaseRuntime.js` pasa de 472 a 240 líneas y sólo lleva la sesión. Todos los
  adaptadores tienen la misma forma, y cada control se describe en un solo sitio
  ([módulos](../gui/architecture.md#10-catálogo-de-capacidades)).
- **Limpieza.** Se retiraron cuatro pruebas y el archivo histórico de una función multimedia que ya no
  existe, y las huellas que obligaban a actualizar un archivo con cada cambio en los documentos.

### Bloque 6

- **Los catálogos no bastaban.** Sus 113 algoritmos no contenían ninguna conclusión falsa. Al ejecutar
  programas al azar que combinan funciones, cambian parámetros o se llaman a sí mismos con otros datos,
  la medición contradecía 55 de 603. Ahora no contradice ninguno.
- **Diez confusiones distintas**, cada una con su programa en el
  [catálogo de solidez](../../test/fixtures/complexity-soundness-catalog.js) y su
  [ejemplo antes y después](../analysis/precision-contract.md#revisión-para-la-300). Las más visibles: la
  inserción recursiva tenía mejor caso Θ(n²), y `m = n` antes de partir `n` daba Θ(n) en vez de Θ(n log n).
- **Los dos sentidos de una Θ.** Las pruebas sólo comprobaban que ninguna entrada superara el techo. Ahora
  también que alguna lo alcance, que es donde estaban casi todos los errores.
- **Más conclusiones.** El mejor caso de casi todas las recursiones se demuestra con una entrada que
  abarata todos sus niveles. Antes quedaba sin determinar.
- **Rendimiento.** El análisis tarda lo mismo; la velocidad es del bloque 7.
- **Pruebas.** Se retiraron las que sólo miraban un JSON interno que nadie lee, las que medían el avance de
  un plan terminado y dos repetidas. `npm run test:complexity` elige los archivos por lo que importan, no
  con una lista a mano a la que le faltaban varios.
- **Arquitectura.** Lo que sólo usaban las pruebas (`src/complex/coverage/`) está ahora con ellas.

### Bloque 7

- **Entre 3 y 4 veces más rápido**, midiendo las dos versiones por turnos en el mismo equipo. El programa de
  20 funciones de la tabla pasa de 1300 a 350 ms, y los doce del informe de rendimiento, de 6,8 a 1,9 s.
  El más lento, el ordenamiento por mezcla, de 1,1 a 0,3 s.
- **Casi todo era trabajo repetido.** El análisis volvía a simplificar y clasificar las mismas expresiones,
  comparaba estados convirtiéndolos en texto y recalculaba los efectos de todas las funciones aunque sólo
  cambiaran los de una. [Ahora cada cosa se calcula una vez](../analysis/complexity.md#trabajo-que-no-se-repite).
- **Ni la velocidad ni la división cambian los resultados.** 2153 programas dieron el mismo informe, árbol de
  costo y líneas del editor, byte por byte, después de cada uno de esos cambios.
- **Más conclusiones falsas, ya corregidas.** Aparecieron al comprobarlo todo con programas nuevos; las de la
  recursión ya estaban en la 2.2.0. Casi todas tenían la misma causa: lo que no cuesta nada con valores
  grandes se daba siempre por gratis. Una recursión con dos llamadas cuyo caso base recorre `m` cuesta
  Θ(n·m), y decía Θ(n + m). Si sólo lo recorre `si k == 1`, cuesta Θ(n + m), y decía Θ(n·m). Un ciclo de `i`
  a 5 que recorre `m` no contaba. Tampoco se supone ya que un valor desconocido (`A[0]`, `i % 7`) sea grande.
  La [tabla del contrato](../analysis/precision-contract.md#revisión-para-la-300) las resume.
- **Pruebas que las habrían visto.** Dos familias nuevas de programas al azar y medidas que no son
  proporcionales entre sí. En una de ellas, la ejecución contradecía a la versión anterior en 64 de 200
  programas; ahora en ninguno. El catálogo de solidez gana 30 programas pequeños, uno por cada razón.
- **Los nombres cambiaban el resultado.** Con una variable llamada `constructor`, tres ciclos anidados daban
  Θ(n) en vez de Θ(n³). El valor de una función `TAREA` se confundía con el costo de `AREA`, y una función
  propia `max`, `floor`, `ceil`, `salida` o `celdas`, con una operación del motor. Se encontró al leer el
  código más usado; ahora una prueba cambia los nombres y exige el mismo resultado.
- **Archivos.** El mayor pasa de 2557 líneas a 1046. `CostAnalysisVisitor` queda en 485 y los demás se
  reparten por tema. Hay 53 archivos más y unas 800 líneas menos: había siete tablas para negar o invertir
  una comparación y ocho funciones distintas para recorrer o cambiar una expresión.
- **Pruebas.** Una función que sólo usaban las pruebas se retiró, y ahora comprueban la que usa el análisis.
  Cinco miraban el texto de una clave o el tipo interno de un objeto: ahora miran su significado.

### Bloque 8

- **Fórmulas que decían otra cosa.** `Θ(2^(n - 1))` se dibujaba con sólo el paréntesis en el exponente,
  `min(n, m)` como el producto de tres letras y `columnas_max` como «columnas» con subíndice. `base * altura`
  se leía `alturabase`, una variable que no existe. El LaTeX salía de sustituir trozos del texto; ahora sale
  de la estructura del orden, y [el texto y la fórmula comparten sus decisiones](../analysis/complexity.md#cómo-se-escribe-un-costo).
- **La gráfica dibujaba otra curva** en 77 de los 165 órdenes distintos de 2183 programas: `Θ(n m)` era una
  recta y `Θ(n (log n)^2)`, un logaritmo. Ahora coinciden todas las que se pueden contrastar.
- **Restos del analizador a la vista**, hasta en el ordenamiento por mezcla: `salida(i@14:5, 0, 1 + q - p)`,
  `#i:iteration` o «Regla: callee-bound». Dos momentos del mismo índice se escribían igual y se sumaban
  entre sí. Una prueba recorre los catálogos y exige que no quede ninguno.
- **Informes que no se abrían.** La cadena de llamadas repetía cada una tantas veces como el análisis la
  evaluaba (doce, en quicksort) y seguía todos los caminos. Con treinta funciones en seis capas el informe
  pesaba 48 MB y tardaba 3,2 s; ahora, 1,1 MB y 0,2 s. El grafo sólo enseñaba ocho funciones, sin decirlo.
- **Lo que no se sabe.** En un tercio de los resultados sin determinar el informe sólo decía «contiene una
  cantidad desconocida». Ahora da la causa y su línea, como ya hacía el editor.
- **El código global** no contaba lo que hay dentro de un `si` o de un ciclo: dos ciclos anidados costaban
  como uno. Es un error del análisis que ya tenía la 2.2.0, y se vio al mirar las líneas del editor.
- **Archivos incluidos y varios editores.** El informe y el costo en línea no se enteraban de que cambiaba un
  archivo incluido, y ocultar el costo sólo limpiaba el editor activo. Además se analizaba en cada tecla;
  ahora, al dejar de escribir.
- **Abrir una vista tarda menos.** El informe pasa de 453 a 138 ms, medido en Edge con las dos versiones por
  turnos. La mayor parte era una espera fija de React que también tenían el diagrama y los requisitos. La
  gráfica se dibuja sin biblioteca externa y el código de la vista baja de 185 a 18 KB.
- **Arquitectura.** El constructor del informe pasa de 845 líneas a 260 y deja de llevar datos que ninguna
  vista leía. Se retiran el informe inventado para el modo de desarrollo y cuatro textos que se calculaban
  para cada instrucción y sólo miraba una prueba.
- **Pruebas.** Entran 26 y salen 7, sustituidas: dos de la gráfica, porque el clasificador que probaban ya
  no existe; dos del costo en línea y una del PDF, que usaban datos inventados y ahora usan programas; y dos
  de fórmulas, reunidas en las pruebas nuevas de escritura. El informe tiene además su
  [comprobación en un navegador](../development/testing.md#vistas-en-un-navegador), como el diagrama:
  encontró una fuente que la política de contenidos bloqueaba.

### Bloque 9

- **Una de cada diez ediciones salía mal.** Se hicieron las 77 151 que permiten 300 programas al
  azar, con comentarios y toda clase de formato. En 7979 se perdía un comentario o se separaba de su
  instrucción, se reescribía código que nadie cambió o se rechazaba el cambio sin motivo. Ahora, en ninguna.
- **Se escribe sólo lo que cambia.** Una instrucción se rehacía entera a partir de su figura: `1e3` pasaba a ser
  `1000` y un arreglo de varias líneas quedaba en una, incluso al aceptar sin cambios
  ([qué escribe cada operación](../visualization/flow-diagrams.md#cómo-cambia-el-código)).
- **Se borraba de más.** Eliminar un `sino si` que está dentro de un `sino` se llevaba el `sino` entero, aunque el
  aviso decía lo contrario. Escribir `5 /*` en un campo comentaba las instrucciones siguientes.
- **Funciones dentro de otras.** El motor nuevo no dibujaba el programa. Ahora cada una tiene su marco y se puede
  editar, y la reproducción distingue las que se llaman igual.
- **Una parte del programa.** El README ofrece el diagrama de un ciclo o de un condicional, pero dentro de una función
  no se abría si se elegían sus líneas completas o tenía un `sino`. Editar desde él podía dejar el archivo con errores.
- **Archivos cerrados.** Con la pestaña cerrada, los botones no hacían nada y una edición esperaba para siempre; si
  el archivo cambiaba en el disco, la vista no volvía a actualizarse. De 40 sesiones al azar que escriben, guardan,
  cierran, cambian y reabren archivos, sólo 8 acababan bien. Ahora, las 1650 que se probaron.
- **Rechazos con su causa.** El formulario sólo decía que el cambio no era válido, con el nombre interno del campo, y
  el foco saltaba a **Ir**. En los campos altos, Intro agregaba un salto de línea que siempre se rechazaba.
- **Arquitectura.** Dónde está cada instrucción y de qué se compone cada campo se decide en un solo sitio, que usan
  el dibujo y la edición. El controlador pasa de 1374 líneas a 510, y el adaptador de VS Code, de 770 a 175: cada
  tarea está en su archivo. La edición baja de 2289 líneas a 910.
- **Rendimiento.** Editar cuesta lo mismo que volver a analizar el programa, 33 ms con 3000 líneas, igual que antes.
  Guardar ya no envía otra vez el diagrama.
- **Pruebas.** Salen 70 y entran 56. Treinta y cuatro repetían, con 50 a 100 líneas cada una, recorridos que el
  [corpus](../../test/diagram.execution.corpus.test.js) comprueba como datos y que ahora tiene siete programas más;
  veinticuatro eran ejemplos de ediciones que cubren el
  [contraste](../../test/diagram.edit.contrast.test.js) y los [textos exactos](../../test/diagram.edit.text.test.js);
  cinco miraban que existieran otras pruebas; seis, el texto de los estilos; y una, código que nadie usaba.

### Bloque 10

- **Depurar era sesenta veces más lento de lo necesario.** El programa leía el archivo de control en cada
  instrucción. Un ciclo de 20 000 vueltas tardaba 26 s sin ningún punto de interrupción; ahora, 0,5 s.
- **Órdenes que se perdían.** El archivo sólo guardaba la última: continuar y pausar, o avanzar y cambiar un punto,
  dejaban la sesión esperando para siempre. Ahora guarda [las que faltan por leer](../tooling/debugger.md#el-canal-de-control).
- **Un `para` se detenía dos veces por vuelta**, y el conteo de impactos salía doble. Con una condición como `i == 3`,
  la primera parada daba un error, porque la variable no existía todavía.
- **Puntos que nunca detenían nada.** En un comentario, un `sino` o un encabezado se veían activos. Ahora
  [pasan a la instrucción](../tooling/debugger.md#dónde-se-detiene) donde se detendrá el programa.
- **Mensajes de registro mudos.** Si el programa se detenía en una línea por otro motivo, como en la primera, su
  mensaje no se escribía y la visita no se contaba.
- **Condiciones con la función equivocada.** Con una `Longitud` propia, la condición usaba la de la biblioteca.
- **Configuración.** «Ejecutar sin depurar» depuraba. Una ruta relativa partía de la carpeta de VS Code, y una con
  variables en un archivo de pruebas se buscaba sin sustituirlas. `launch.json` se creaba con la ruta y la
  versión del archivo abierto.
- **Las pruebas de los usuarios** no tenían errores de ejecución: se probaron casos raros, y 500 pruebas tardan un
  cuarto de segundo. Sólo cambia el mensaje de un archivo sin ninguna, que con `Probarla` decía algo falso.
- **Arquitectura.** El adaptador pasa de 812 líneas a unas 300: los puntos de interrupción y las líneas donde se
  detiene el programa tienen su propia pieza. La parte que viaja con el programa separa el control de las expresiones.
- **Pruebas.** Entran 13 y salen 3. Un [contraste](../../test/debug.stepping.contrast.test.js) da órdenes al azar a
  programas al azar: coincidieron unas 1700 sesiones. Sustituye a dos recorridos escritos a mano; la tercera repetía
  otra. La de los procesos de un programa gráfico fallaba a veces en Linux: comprobaba que habían terminado antes de
  que el sistema los retirara.

### Bloque 11

- **Los requisitos se leen bien.** Se escribieron 60 000 al azar, con toda clase de formato, y ninguno se leyó
  distinto. Tampoco se estropeó ninguno al aceptar más de 110 000 sugerencias del editor. En los comentarios dañados, nada
  desaparece sin el aviso documentado.
- **La ventana perdía la ficha que se leía.** Al vaciar la búsqueda, la lista la seguía marcando pero el documento
  volvía al principio. Lo enseñó una captura de la [nueva comprobación en un navegador](../development/testing.md#vistas-en-un-navegador).
- **Cada pausa al escribir releía todo el proyecto**, y detenía la extensión mientras tanto: 0,6 s con 1500
  archivos. Ahora sólo lee lo que cambió, sin detener nada: 0,04 s.
- **Exportar fallaba si algo usaba la carpeta un instante**, como un antivirus. Ahora
  [espera](../gui/javascript-export.md#10-transacción-cancelación-y-seguridad), y si es una terminal abierta en ella lo dice.
- **Decisiones de quien usa el kit.** Un archivo de pruebas no se exporta: creaba un proyecto que no ejecutaba ninguna. La
  copia de la exportación anterior ya no guarda `node_modules`.
- **Casos raros.** Un programa llamado `node-gtk` no se podía exportar. En el Markdown, una dirección con `!` delante
  era una imagen, y su texto no se veía.
- **Residuos.** Los mensajes de la exportación estaban repetidos en la biblioteca gráfica, sin uso, y viajaban en cada
  programa. El documento de la exportación de consola era el diario de la 2.0.3: pasa de 644 líneas a 79.
- **Pruebas.** Salen 13 y entran 8. Once buscaban frases en documentos, en guiones o en su propio JSON, y dos
  repetían otras. Las del cerrojo dejan el archivo de la biblioteca gráfica.

### Bloque 12

- **Un programa nuevo no se podía ejecutar.** Es el primer paso del inicio guiado: VS Code pedía dónde
  guardarlo, cerraba su editor y CLRS buscaba `Untitled-1`. La prueba pasaba porque su doble del editor no se portaba
  como VS Code. Ahora [imita lo que se comprobó en él](../development/testing.md#pruebas-dentro-de-vs-code).
- **Los comandos actúan sobre el programa que se ve.** Con el cursor en el panel **Salida**, donde quedan las
  instrucciones al exportar, los botones decían que no había un proyecto abierto. Con dos programas a la vista, podían abrir el
  otro. Desde el inicio guiado, el informe y las pruebas no encontraban el programa. Ahora lo decide
  [una sola pieza](extension-composition.md#el-programa-en-uso).
- **Los colores siguen al lenguaje.** `y`, `o` y `no` nunca se colorearon como operadores, y una cadena terminada en
  `\\` cambiaba el color del resto de la línea. Un [contraste](../../test/syntax.colors.test.js) escribe piezas al azar y compara el
  color con lo que lee el lexer.
- **Exportar** ya no exige una carpeta abierta, algo que el README no pedía, y sus errores dicen qué pasó. El inicio
  guiado lleva sus ilustraciones: se pedían a GitHub.
- **Arranque.** No hay nada que valga la pena quitar. La lista de activación pasa de 22 entradas a dos, porque VS Code
  deduce las demás.
- **Arquitectura.** La [composición](extension-composition.md) pasa de 1296 líneas a unas 620.
- **Residuos.** El código baja unas 2500 líneas, casi todas sin uso: cinco índices que nadie importaba, un modo de la vista
  del diagrama que analizaba el programa ella misma y varias funciones que sólo usaban las pruebas. Una
  [regla](module-boundaries.md#dirección-de-las-dependencias) impide ahora que una vista vuelva a leer el código. Las guías
  dejan de contar los bloques ya terminados.
- **Pruebas.** Salen 25 y entran 9. Doce probaban código que el producto no usaba, ocho vigilaban que no volviera lo que se
  retiró hace tiempo, cuatro buscaban reglas sueltas de los colores y una repetía otra.
