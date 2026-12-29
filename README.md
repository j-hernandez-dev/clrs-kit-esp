# **CLRS Kit Español**

**clrs-kit-esp** es una extensión para Visual Studio Code orientada al soporte de un lenguaje de programación tipo pseudocódigo, fuertemente inspirado en la sintaxis utilizada en el libro *Introducción a Algoritmos (CLRS) 4.ª edición*.

<a id="inicio-rapido"></a>

# **💻 Inicio rápido**

| Extensión de archivo | Descripción |
|----------------------|-------------|
| `.clrs` | Recomendada para habilitar las herramientas integradas en VS Code. Puedes ejecutar archivos con otras extensiones de archivo, pero no contarán con el soporte de la extensión. |

## **Requisito**

Es necesario tener Node.js instalado en el sistema. CLRS Kit Español lo utiliza como entorno de ejecución (Runtime) para correr el código JavaScript generado durante el proceso de transpilación.

[![Runtime - Node.js](https://img.shields.io/badge/runtime-Node.js-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/es/)

## **Comenzar a programar**

Si es tu primera vez con CLRS Kit Español, abre la guía interactiva para conocer las herramientas principales paso a paso:

* **Paleta de comandos → `Abrir inicio guiado CLRS`**

Si ya comenzaste y quieres saber cuál es el siguiente paso recomendado según tu archivo o proyecto actual:

* **Paleta de comandos → `Abrir inicio contextual de CLRS`**

<a id="actualizar-programas"></a>

## **Si tienes programas de la versión 2.x**

La versión 3.0.0 cambia partes del lenguaje, así que casi todos los programas anteriores necesitan ajustes. El editor marca la mayoría en el panel **Problemas**, y algunos, como crear un arreglo o agregar una biblioteca, se corrigen con una acción rápida.

Este programa de la 2.x:

```text
PRINCIPAL()
    A[0] = 3
    A[1] = 1
    para i = 1 bajando 0
        escribir A[i]
    escribir LONG(A)
```

Se escribe así en la 3.0.0:

```clrs-es
incluir "clrs.lib.std"

Principal()
    A = []
    A[0] = 3
    A[1] = 1
    para i = 1 bajahasta 0
        escribir A[i]
    escribir Longitud(A)
```

| Qué cambia | Antes | Ahora |
|------------|-------|-------|
| Función principal | `PRINCIPAL()` | `Principal()`, sin parámetros |
| Bibliotecas | Siempre disponibles | Se agregan al inicio: `incluir "clrs.lib.std"` o `incluir "clrs.lib.gui"` |
| Nombres de sus funciones | `LONG`, `A_CAD` | `Longitud`, `ACadena` |
| Ciclo descendente | `bajando` | `bajahasta`; el paso se escribe con `paso` |
| Arreglos | `A[0] = 1` creaba el arreglo | Primero se crea: `A = []` |
| Posiciones de un arreglo | Se aceptaba cualquier valor | Números enteros desde cero |
| Variables | Visibles en toda la función | Visibles en el [bloque](#ambito-variables) donde se asignan por primera vez |
| Llamadas | Se podían omitir argumentos o dar de más | Uno por cada parámetro |
| Instrucciones | Varias en una línea | Una por línea |
| Pruebas | Archivos de datos aparte | Se escriben en CLRS, en un archivo [`.prueba.clrs`](#biblioteca-pruebas) |

Hay cuatro cambios que **no dan error**, pero modifican el resultado:

* Una función llamada `PRINCIPAL` ya no se ejecuta sola: el programa termina sin hacer nada.
* Dentro de una función, `A[0] = 9` cambia el arreglo del programa. Antes creaba uno local.
* `escribir` muestra `VERDAD`, `FALSO` y `NULO`, en vez de `true`, `false` y `null`.
* `Copiar` copia también los arreglos que hay dentro, como las filas de una matriz.

**Nombres de la biblioteca estándar:**

| Antes | Ahora | Antes | Ahora | Antes | Ahora |
|-------|-------|-------|-------|-------|-------|
| `LEER_ARCHIVO` | `LeerArchivo` | `TAN` | `Tangente` | `ES_VAC` | `EsVacia` |
| `EXISTE_ARCHIVO` | `ExisteArchivo` | `ARC` | `Arcoseno` | `EMP_CON` | `EmpiezaCon` |
| `PESO_ARCHIVO` | `PesoArchivo` | `ARCOCOS` | `Arcocoseno` | `TERM_CON` | `TerminaCon` |
| `CREAR_ARCHIVO` | `CrearArchivo` | `RAD` | `ARadianes` | `AGREGA` | `Agregar` |
| `ESCRIBIR_ARCHIVO` | `EscribirArchivo` | `GRAD` | `AGrados` | `ELIM` | `Eliminar` |
| `ELIMINAR_ARCHIVO` | `EliminarArchivo` | `ALEAT` | `Aleatorio` | `INSER` | `Insertar` |
| `ABS` | `Absoluto` | `PROM` | `Promedio` | `INDICE` | `IndiceDe` |
| `MIN` | `Minimo` | `SUM` | `Suma` | `CONT` | `Contiene` |
| `MAX` | `Maximo` | `MED` | `Mediana` | `ORDENA` | `Ordenar` |
| `REDONDEA` | `Redondear` | `VAR` | `Varianza` | `INVER` | `Invertir` |
| `PISO` | `Piso` | `LONG` | `Longitud` | `COPIA` | `Copiar` |
| `RAIZ` | `RaizCuadrada` | `CAR_EN` | `CaracterEn` | `UNE` | `Unir` |
| `RAIZCUB` | `RaizCubica` | `SUBCAD` | `Subcadena` | `ES_NUM` | `EsNumero` |
| `EXP` | `Exponencial` | `MAYUS` | `AMayusculas` | `ES_CAD` | `EsCadena` |
| `LOGN` | `LogaritmoN` | `MINUS` | `AMinusculas` | `ES_LOG` | `EsLogico` |
| `LOG10` | `Logaritmo10` | `RECORTA` | `Recortar` | `A_NUM` | `ANumero` |
| `LOG2` | `Logaritmo2` | `REEMP` | `Reemplazar` | `A_CAD` | `ACadena` |
| `SEN` | `Seno` | `DIV` | `Dividir` | `A_LOG` | `ALogico` |
| `COS` | `Coseno` | `ES_CAD_NUM` | `EsCadenaNumerica` | `LANZAR_ERROR` | `LanzarError` |

`PI` y `E` conservan su nombre.

**Nombres de la biblioteca de interfaces gráficas:** se quita el guion bajo y cada palabra empieza con mayúscula: `VENTANA_APLICACION` es `VentanaAplicacion`, y `ESTABLECER`, `Establecer`. Siete componentes tienen además un nombre nuevo:

| Antes | Ahora |
|-------|-------|
| `ENTRADA` | `CampoEntrada` |
| `ENTRADA_CONTRASENA` | `CampoContrasena` |
| `ENTRADA_NUMERICA` | `CampoNumerico` |
| `BOTON_ENLACE` | `Enlace` |
| `CALENDARIO` | `SelectorFecha` |
| `LISTA_VISUAL` | `CuadroLista` |
| `VISTA_COLUMNAS` | `Tabla` |

La propiedad `ayuda` se sustituye por el componente `AyudaEmergente`, y el `grupo` de `Casilla`, por `BotonRadio`. El [historial de cambios](CHANGELOG.md) describe cada uno con detalle.

## **Si jugaste BROKER.95 en una versión anterior**

A partir de la versión 3.0.0, el videojuego BROKER.95 ya no forma parte de CLRS Kit Español: se distribuirá como una extensión independiente. Si instalaste la versión 2.2.0 o una anterior y jugaste BROKER.95, VS Code conserva los datos que guardó el juego. CLRS Kit 3.0.0 no los lee ni los modifica, así que se recomienda eliminarlos manualmente:

1. **Revoca las claves de API** que hayas configurado en el juego desde el sitio de cada proveedor (por ejemplo, Groq, Gemini, DeepSeek, OpenAI u OpenRouter). Borrar la copia local no invalida una clave.
2. **Cierra VS Code** y haz una copia de seguridad de su base de estado:

   | Sistema | Ubicación |
   |---------|-----------|
   | Windows | `%APPDATA%\Code\User\globalStorage\state.vscdb` |
   | macOS | `~/Library/Application Support/Code/User/globalStorage/state.vscdb` |
   | Linux | `~/.config/Code/User/globalStorage/state.vscdb` |

   En VS Code Insiders, la carpeta `Code` se llama `Code - Insiders`.
3. **Abre la base con un editor de SQLite** y, en la tabla `ItemTable`, elimina:
   * la fila con la clave `j-hernandez-dev.clrs-kit-esp`, que guarda la partida, la configuración y la conversación con CIPHER (`broker95.gameState`, `broker95.settings`, `broker95.conversation` y sus copias `.corrupt`);
   * las filas cuya clave comienza con `secret://{"extensionId":"j-hernandez-dev.clrs-kit-esp"` y contiene `broker95.llm.credentials`, que guardan cifradas las claves de API.

## **Licencia (MIT)**

CLRS Kit Español es de código abierto y se distribuye bajo la [licencia MIT](LICENSE) a partir de la versión 4.0.0, que está en desarrollo en la rama `main`. Las versiones 3.x y anteriores conservan la Licencia Pública General de GNU, versión 3 (`GPL-3.0-only`).

Tus programas son tuyos: puedes distribuir lo que el kit genera a partir de ellos con la licencia que prefieras. Las partes de CLRS que lleven dentro conservan su aviso de licencia.

## **Recomendado**

Recursos opcionales que podrían mejorar tu experiencia con esta extensión.

[![Extension - One Dark Pro](https://img.shields.io/badge/extension-One_Dark_Pro-2979ff?style=flat-square&logo=react&logoColor=white)](https://marketplace.visualstudio.com/items?itemName=zhuangtongfa.Material-theme)
[![Font - JetBrains Mono](https://img.shields.io/badge/font-JetBrains_Mono-f42f7d?style=flat-square&logo=jetbrains&logoColor=white)](https://www.jetbrains.com/es-es/lp/mono/)

---

# **📑 Índice**

1. [Inicio rápido](#inicio-rapido)
2. [Comandos para VS Code](#comandos-vscode)
3. [Estado actual](#estado-actual)
4. [Filosofía del proyecto](#filosofia-proyecto)
5. [Características del lenguaje](#caracteristicas-lenguaje)
6. [Biblioteca estándar](#biblioteca-estandar)
7. [Biblioteca de interfaces gráficas](#biblioteca-gui)
8. [Biblioteca de pruebas](#biblioteca-pruebas)
9. [Biblioteca de memoria](#biblioteca-memoria)
10. [Análisis algorítmico](#analisis-algoritmico)
11. [Análisis de costo](#analisis-costo)
12. [Análisis de complejidad](#analisis-complejidad)
13. [Generador de diagramas de flujo](#diagramas-flujo)
14. [Especificación de requisitos](#especificacion-requisitos)

---

<a id="comandos-vscode"></a>

# **⌨️ Comandos para VS Code**

| Paleta de comandos | Descripción |
|--------------------|-------------|
| Ejecutar código CLRS | Transpila el código a JavaScript y lo ejecuta inmediatamente. |
| Detener ejecución de código CLRS | Detiene el programa en ejecución. |
| Mostrar/ocultar costo algorítmico | Muestra u oculta los costos algorítmicos del código activo. Están ocultos al abrir VS Code. |
| Mostrar/ocultar indicaciones (Inlay Hints) | Muestra u oculta los nombres de los parámetros junto a los argumentos de cada llamada. Están visibles al abrir VS Code. |
| Mostrar complejidad algorítmica | Abre informe de complejidad algorítmica del código activo. |
| Mostrar especificación de requisitos | Abre los requisitos escritos en los comentarios del proyecto, con sus tablas y enlaces al código. |
| Mostrar diagrama de flujo | Abre visualizador de diagrama de flujo del código activo. |
| Depurar código CLRS | Inicia la sesión DAP del código activo. |
| Generar código JavaScript | Genera un proyecto JavaScript ejecutable y compilable, con perfil CLI o GUI según el programa. |
| Formatear documento CLRS | Normaliza la indentación y los espacios del documento activo. |
| Abrir inicio guiado CLRS | Abre el recorrido nativo por las herramientas principales. |
| Abrir inicio contextual de CLRS | Sugiere las siguientes acciones según los archivos y el editor actual. |
| Crear programa CLRS | Abre una plantilla inicial sin guardarla. Al ejecutarla, VS Code pide dónde. |
| Crear archivo de pruebas CLRS | Crea un archivo `.prueba.clrs` junto al programa, o lo abre si ya existe. |
| Crear proyecto CLRS de CLI | Genera un programa de CLI y sus pruebas. |
| Crear proyecto CLRS de GUI | Genera un programa de GUI y sus pruebas. |
| Instalar soporte para Copilot CLI | Instala las instrucciones personales de CLRS para Copilot CLI, limitadas a archivos `.clrs`. |

## **Botones del editor**

Con un archivo `.clrs` abierto, la barra superior del editor muestra las acciones más usadas, en este orden:

| Botón | Acciones |
|-------|----------|
| **Crear** | Proyecto CLRS de CLI, proyecto CLRS de GUI, programa CLRS y archivo de pruebas CLRS. |
| **Ejecutar** | Ejecutar o detener el código. |
| **Depurar** | Inicia la depuración del archivo. |
| **Diagrama de flujo** | Abre el diagrama. |
| **Complejidad algorítmica** | Abre el informe de complejidad. |
| **Requisitos** | Abre la especificación de requisitos del proyecto. |
| **Generar código JavaScript** | Genera el proyecto JavaScript. |

Los demás comandos se usan desde la paleta. El inicio guiado también aparece en los tutoriales de VS Code.

---

<a id="estado-actual"></a>

# **⚙️ Estado actual (versión 3.0.0)**

## **Lenguaje de programación**
- Analizador lexicográfico, analizador sintáctico y analizador semántico.
- Transpilador de CLRS a JavaScript.
- Generación de proyecto transpilado a JavaScript.
- Proyectos generados preparados para construir ejecutables distribuibles.
- Programas de varios archivos y bibliotecas mediante `incluir`.
- Lanzador de programas CLRS mediante Node.js integrado con VS Code.
- Reporte de errores de sintaxis, semántica y ejecución.
- Biblioteca estándar para manejo de operaciones matemáticas, cadenas, arreglos y archivos.
- Biblioteca de interfaces gráficas con 44 componentes, propiedades, eventos y configuración de tema.
- [Biblioteca de memoria](#biblioteca-memoria) con bloques, punteros, estructuras con métodos, propiedad y préstamos.
- Corpus de pruebas de todo el lenguaje.
## **Herramientas de edición integradas a VS Code**
- Configuración del lenguaje con indentación automática y plegado de código.
- Fragmentos (Snippets) predefinidos para la sintaxis.
- Resaltado de sintaxis gramatical (TextMate) y resaltado semántico (Semantic Tokens).
- Analizador estático (Static Analysis) en línea, con subrayado y mensajes en español.
- Autocompletado inteligente (IntelliSense) para variables visibles, parámetros, funciones, biblioteca estándar y palabras reservadas del lenguaje.
- Vista de esquema (Outline), migas de pan (Breadcrumbs), navegación a definiciones (Code Navigation), búsqueda de referencias (Symbol Resolution) y renombrado seguro (Rename Symbol).
- Información de cursor (Hover Information) y ayuda de parámetros (Inlay Hints).
- [Biblioteca de pruebas](#biblioteca-pruebas) integrada al panel nativo **Pruebas**: ejecuta y depura una prueba o un solo caso, y explica cada diferencia.
- Explicación de cada fallo con el valor esperado, el obtenido y la primera diferencia, y una pista cuando la causa es habitual.
- Recorrido paso a paso de cada prueba en el diagrama de flujo, hasta la figura donde falló.
- Acciones rápidas para corregir errores inequívocos o consultar una orientación contextual.
- Cobertura visual de cada prueba y del conjunto completo en el panel nativo y el diagrama de flujo.
- Jerarquía nativa de llamadas con navegación entre funciones y sugerencias sobre funciones sin uso.
- Inicio guiado nativo, creación de proyectos e inicio contextual para descubrir las herramientas según el estado del proyecto.
- Soporte de integración con Copilot CLI y Copilot chat.
## **Herramientas de aprendizaje integradas a VS Code**
- Visualizador en línea y en tiempo real de costo algorítmico, con los órdenes de mejor y peor caso de cada función y estructura de control y su explicación al pasar el cursor.
- Informe interactivo de complejidad algorítmica, clasificación asintótica, mejor y peor caso con su entrada testigo y su regla, navegación al código, cadena de llamadas y alcance explícito de cada conclusión.
- Visualizador en tiempo real de diagrama de flujo, con minimapa interactivo, temas visuales, sincronización bidireccional y reproducción paso a paso de ejecución.
- Edición visual del código desde el diagrama mediante figuras y flechas seleccionables.
- Panel de inclusiones en el diagrama, para agregar y quitar bibliotecas y archivos, y abrir los archivos del programa.
- Exportación de diagramas de flujo en formato SVG.
- Exportación del informe de complejidad de cada función en formato PDF.
- Especificación de requisitos escrita en los comentarios del código, con enlaces a las funciones, ventana en tiempo real y exportación a PDF y Markdown.
- Depurador DAP integrado con pausa y continuación (Continue), entrar (Step Into), pasar por encima (Step Over), salir (Step Out) y cancelación (Stop) controlada sobre la ejecución real.
- Puntos de interrupción (Breakpoints) básicos, condicionales, por conteo de impactos, disparados y punto de registro (Logpoints) con expresiones CLRS.
- Estado de depuración con pila de llamadas, parámetros, variables locales, variables globales y valores expandibles.

---

<a id="filosofia-proyecto"></a>

# **📖 Filosofía del proyecto**

El proyecto está diseñado bajo los siguientes principios:

- Implementación de lenguaje tipo pseudocódigo (CLRS) en español.
- Baja fricción para principiantes y alto rigor para avanzados.
- Entorno de observación del código mediante diagramas y análisis.
- Entorno de diseño de algoritmos y prototipado algorítmico.
- Inteligencia artificial (LLM) como tutor de aprendizaje y enseñanza.
- Aprendizaje autodidacta orientado en la progresión y fundamentos.
- Construcción elemental del pensamiento y criterio computacional.

En una época donde la construcción de código se delega cada vez más a la inteligencia artificial, el trabajo del humano evoluciona hacia la orquestación estratégica de la toma de decisiones guiada por el criterio y el ingenio.

CLRS Kit Español busca hacer accesible, ejecutable y observable el razonamiento computacional, para que el estudiante no sólo escriba una solución, sino que pueda comprenderla, comprobarla, analizarla y justificarla.

---

<a id="caracteristicas-lenguaje"></a>

# **🧮 Características del lenguaje**

## **Instrucciones**

Cada instrucción ocupa su propia línea y no lleva punto y coma. Una expresión larga puede seguir en las líneas siguientes si está entre paréntesis o corchetes:

```clrs-es
total = (10 + 20 +
    30 + 40)
```

Los bloques de código se delimitan mediante **sangría**: las instrucciones de un `si`, un ciclo o una función van con más sangría que su encabezado, y todas con la misma.

## **Comentarios**

CLRS admite comentarios de una sola línea mediante `//` y comentarios de bloque entre `/*` y `*/`, que pueden ocupar una o varias líneas.

```clrs-es
// Este es un comentario
escribir "Hola"

/*
Un comentario de bloque
puede ocupar varias líneas.
*/
total = 10 /* también dentro de una línea */ + 5
```

- Un comentario de bloque termina en el primer `*/`: los comentarios no se anidan.
- Las líneas interiores de un comentario no afectan la sangría de los bloques, sin importar su columna.
- Después del `*/` que cierra un comentario de varias líneas no puede escribirse código en la misma línea; continúa en la línea siguiente.
- Un `/*` sin cerrar o un `*/` sin apertura se informan como errores.
- `Shift+Alt+A` alterna un comentario de bloque sobre la selección. Al pulsar `Enter` dentro de uno, la nueva línea conserva la sangría.

## **Variables y tipos de datos**

Las variables en CLRS son **dinámicas, débilmente tipadas y mutables**.

No existe una declaración separada de variables ni soporte para constantes. La primera asignación mediante `=` crea la variable y le asigna su valor inicial.

```clrs-es
edad = 20
nombre = "Ana"
activo = VERDAD
```

Las variables no pueden declararse sin un valor inicial.

Los nombres de variables y funciones empiezan con una letra o `_` y pueden seguir con letras, dígitos y `_`. Las letras van sin acento ni `ñ`, y se distinguen mayúsculas de minúsculas: `total` y `Total` son nombres distintos. Las palabras del lenguaje no pueden usarse como nombres: `si`, `sino`, `mientras`, `para`, `hasta`, `bajahasta`, `paso`, `retornar`, `leer`, `escribir`, `incluir`, `y`, `o`, `no`, `VERDAD`, `FALSO` y `NULO`.

CLRS admite cuatro tipos básicos de valores:

| Tipo     | Ejemplo            |
| -------- | ------------------ |
| Numérico | `25`, `3.14`, `-8` |
| Cadena   | `"Hola"`           |
| Lógico   | `VERDAD`, `FALSO`  |
| Sin valor | `NULO`             |

Una variable puede cambiar el tipo de valor que almacena durante la ejecución.

```clrs-es
dato = 10
dato = "texto"
```

<a id="ambito-variables"></a>

## **Ámbito de las variables**

Cada variable existe en el **bloque** donde se asigna por primera vez: el programa, el cuerpo de una función o el cuerpo de un `si`, `sino si`, `sino`, `mientras` o `para`. Es visible desde esa asignación hasta el final de su bloque, incluidos los bloques que contiene.

```clrs-es
total = 0

si total == 0
    extra = 5
    total = total + extra

escribir total
```

* `total` existe en el programa: dentro del `si`, `total = total + extra` **reasigna** la misma variable.
* `extra` existe sólo dentro del `si`. Después del bloque ya no es visible.

Para usar una variable después de un bloque, asígnale un valor antes de él. Esto también aplica cuando todas las ramas de un `si` la asignan.

```clrs-es
mensaje = ""

si total > 10
    mensaje = "grande"
sino
    mensaje = "pequeño"

escribir mensaje
```

Usar una variable antes de su primera asignación o fuera de su bloque se informa como error en el editor, antes de ejecutar el programa.

La variable de control de un `para` pertenece al ciclo y no es visible después de él. Si la variable ya existía antes del ciclo, el `para` la reutiliza y conserva su último valor:

```clrs-es
i = 0

para i = 1 hasta 3
    escribir i

escribir i
```

Bloques hermanos pueden usar el mismo nombre para variables distintas, como dos ciclos con `i`.

Las funciones leen las variables del programa, aunque se asignen después de la declaración de la función. Si una función asigna un nombre, ese nombre es una **variable local** en toda la función y no modifica la variable exterior del mismo nombre; leerla antes de asignarla en la función es un error. Escribir en una posición no asigna el nombre: dentro de una función, `A[0] = 9` cambia el arreglo `A` del programa. Si una función lee una variable del programa que todavía no tiene valor al ejecutarse, el programa se detiene con un error en español.

## **Salida**

La instrucción `escribir` permite mostrar información en la consola.

Puede utilizarse con:

* valores individuales;
* varias expresiones separadas por comas;
* concatenaciones;
* arreglos completos.

```clrs-es
nombre = "Ana"
edad = 20

escribir nombre
escribir "Edad:", edad
escribir "Hola " + nombre
```

Los valores se muestran como se escriben en CLRS, también al unirlos con un texto:

```clrs-es
datos = [1, "dos", FALSO]

escribir datos, NULO
escribir "¿Terminó? " + VERDAD
```

El programa muestra:

```text
[1, "dos", FALSO] NULO
¿Terminó? VERDAD
```

Un arreglo se muestra completo. Si es una matriz que no cabe en una línea, cada fila ocupa la suya.

## **Entrada**

La instrucción `leer` permite obtener valores desde la consola.

Puede leer una o varias variables en una misma instrucción y determina automáticamente el tipo del valor introducido.

```clrs-es
edad = 0
leer edad
```

También es posible leer varios valores:

```clrs-es
a = 0
b = 0

leer a, b
```

Cada dato ocupa una línea. Funciona igual si los escribes uno por uno, si pegas varias líneas a la vez o si la entrada viene de un archivo.

La instrucción `leer` asigna valores, pero **no declara variables**. Por ello, las variables deben existir previamente.

## **Secuencias de escape**

Las cadenas admiten las siguientes secuencias de escape:

| Secuencia | Significado      |
| --------- | ---------------- |
| `\n`      | Nueva línea      |
| `\t`      | Tabulación       |
| `\r`      | Retorno de carro |
| `\b`      | Retroceso        |
| `\"`      | Comillas dobles  |

Una cadena termina en la misma línea donde empieza. Para escribir un salto de línea dentro del texto se usa `\n`.

Por ejemplo:

```clrs-es
escribir "Hola\nMundo"
```

## **Arreglos**

Los arreglos en CLRS son **dinámicos**: crecen al escribir en posiciones nuevas. La primera posición es la `0`.

Antes de usar un arreglo hay que crearlo, con sus valores o vacío:

```clrs-es
numeros = [10, 20, 30]
cuadrados = []

para i = 0 hasta 4
    cuadrados[i] = i * i
```

Una posición a la que no se le ha dado valor es `NULO`. Por ejemplo, `numeros[9] == NULO` es verdadero.

CLRS también admite arreglos multidimensionales mediante arreglos anidados:

```clrs-es
matriz = [
    [10, 20],
    [30, 40]
]
```

Para llenar una matriz por posiciones, cada fila se crea también, porque es un arreglo:

```clrs-es
tabla = []

para i = 0 hasta 2
    tabla[i] = []

    para j = 0 hasta 2
        tabla[i][j] = i + j
```

Con corchetes también se lee un carácter de una cadena: si `palabra` es `"hola"`, `palabra[0]` es `"h"`.

Estos usos son errores. El editor los señala cuando fallarían siempre; los demás detienen el programa en su línea. El mensaje dice qué ocurrió y cómo corregirlo:

| Ejemplo | Por qué es un error |
| ------- | ------------------- |
| `A[0] = 1`, si `A` no existe | Escribir en una posición no crea el arreglo. Antes hace falta `A = []`; el editor puede agregarlo por ti. |
| `x[0] = 1`, si `x` es un número, un valor lógico o `NULO` | Sólo un arreglo guarda valores por posición. Si `x` debe ser un arreglo, créalo con `x = []`. |
| `A[-1]`, `A[1.5]` o `A["0"]` | Un índice es un número entero, desde cero. Para usar el resultado de una división: `A[Piso(n / 2)]`. |
| `palabra[0] = "H"` | Los caracteres de una cadena se leen, pero no se cambian. |

Al asignar un arreglo a otra variable **no se copia**: las dos variables usan el mismo arreglo, como en el libro *Introducción a los algoritmos*. Lo mismo ocurre al pasarlo a una función.

```clrs-es
A = [10, 20]
B = A
B[0] = 99

escribir A[0]
```

El resultado es `99`. Para obtener un arreglo independiente se usa la función `Copiar` de la [biblioteca estándar](#biblioteca-estandar): `B = Copiar(A)`. También copia los arreglos que contiene, como las filas de una matriz.

## **Estructuras selectivas**

CLRS dispone de una única estructura principal de selección: `si`.

Puede combinarse con `sino si` y `sino`.

```clrs-es
edad = 20

si edad >= 18
    escribir "Mayor de edad"
sino
    escribir "Menor de edad"
```

También pueden encadenarse varias condiciones:

```clrs-es
calificacion = 85

si calificacion >= 90
    escribir "Excelente"
sino si calificacion >= 70
    escribir "Aprobado"
sino
    escribir "No aprobado"
```

## **Operadores**

CLRS incluye operadores similares a los utilizados en otros lenguajes de programación.

### **Aritméticos**

```clrs-es
+  -  *  /  %  ^
```

### **Relacionales**

```clrs-es
==  !=  <  >  <=  >=
```

`==` y `!=` son siempre opuestos y distinguen el tipo: `"1" == 1` es falso y `"1" != 1`, verdadero. Una posición de un arreglo a la que no se le ha dado valor es igual a `NULO`.

Las comparaciones no se encadenan: en lugar de `0 < x < 10` se escribe `0 < x y x < 10`.

### **Lógicos**

```clrs-es
y  o  no
```

Por ejemplo:

```clrs-es
si edad >= 18 y activo
    escribir "Acceso permitido"
```

### **Orden de las operaciones**

De la que se calcula primero a la que se calcula al final:

| Operadores | Ejemplo | Equivale a |
| ---------- | ------- | ---------- |
| `^` | `2 ^ 3 ^ 2` | `2 ^ (3 ^ 2)` |
| `-` y `+` como signo | `-2 ^ 2` | `-(2 ^ 2)` |
| `*`, `/` y `%` | `8 / 4 * 2` | `(8 / 4) * 2` |
| `+` y `-` | `8 - 4 + 2` | `(8 - 4) + 2` |
| `==`, `!=`, `<`, `>`, `<=` y `>=` | `a + 1 > b` | `(a + 1) > b` |
| `no` | `no a > b` | `no (a > b)` |
| `y` | `no a y b` | `(no a) y b` |
| `o` | `a o b y c` | `a o (b y c)` |

El exponente puede llevar signo: `2 ^ -1` es `0.5`.

## **Estructura iterativa ascendente**

La variante `hasta` incrementa automáticamente la variable de iteración, de 1 en 1, hasta alcanzar el valor final.

```clrs-es
para i = 1 hasta 5
    escribir i
```

Resultado:

```clrs-es
1
2
3
4
5
```

## **Estructura iterativa descendente**

La variante `bajahasta` realiza el recorrido en sentido descendente, de 1 en 1.

```clrs-es
para i = 5 bajahasta 1
    escribir i
```

Resultado:

```clrs-es
5
4
3
2
1
```

## **Estructura iterativa con paso**

La cláusula `paso` indica de cuánto en cuánto avanza la variable de iteración. Va al final del encabezado y se usa tanto con `hasta` como con `bajahasta`:

```clrs-es
para i = 1 hasta 10 paso 3
    escribir i
```

Resultado:

```clrs-es
1
4
7
10
```

```clrs-es
para i = 10 bajahasta 1 paso 4
    escribir i
```

Resultado:

```clrs-es
10
6
2
```

Así, el ciclo `para` tiene las cuatro formas del pseudocódigo de CLRS:

| CLRS Kit Español | CLRS | Recorrido |
|------------------|------|-----------|
| `para i = a hasta b` | `for i = a to b` | Ascendente, de 1 en 1 |
| `para i = a bajahasta b` | `for i = a downto b` | Descendente, de 1 en 1 |
| `para i = a hasta b paso k` | `for i = a to b by k` | Ascendente, de `k` en `k` |
| `para i = a bajahasta b paso k` | `for i = a downto b by k` | Descendente, de `k` en `k` |

Reglas del paso:

- **Es un número mayor que cero**, y admite decimales (`paso 0.5`). Como en CLRS, el paso indica la magnitud del avance y la dirección la dan `hasta` o `bajahasta`. Un paso escrito como `0`, `-2` o `"a"` es un error que el editor señala; para `paso -2`, la acción rápida propone `bajahasta … paso 2`.
- **Los límites son inclusivos**, pero el límite sólo se visita si el paso lo alcanza: `para i = 1 hasta 10 paso 4` visita 1, 5 y 9.
- **El paso se evalúa en cada vuelta**, igual que el límite. Si un paso calculado deja de ser un número mayor que cero, el programa se detiene con un error de ejecución.
- **`paso` es una palabra reservada** y no puede usarse como nombre de variable.

Si el avance no es constante o el límite puede saltarse de forma delicada, CLRS recomienda escribir el ciclo con `mientras`, que deja explícita la condición de parada.

## **Estructura iterativa condicional**

La estructura `mientras` ejecuta repetidamente un bloque mientras su condición sea verdadera.

```clrs-es
i = 1

mientras i <= 5
    escribir i
    i = i + 1
```

## **Funciones**

Las funciones se definen mediante:

* un identificador;
* una lista de parámetros;
* un bloque de instrucciones.

Se recomienda escribir los nombres de las funciones en **PascalCase**: palabras completas, cada una con inicial mayúscula y sin `_` entre ellas, como `Sumar`, `CalcularTotal` o `BuscarBinaria`. Es la misma convención que sigue toda la biblioteca de CLRS. Se trata de una recomendación: el lenguaje acepta cualquier identificador válido como nombre de función.

Si una función propia tiene el mismo nombre que una función de una [biblioteca incluida](#inclusion-bibliotecas), las llamadas del programa usan la función propia, tanto al ejecutar como en el análisis de complejidad, y el editor lo advierte para evitar confusiones. Si el archivo no incluye esa biblioteca, el nombre está libre y no hay advertencia.

```clrs-es
Sumar(a, b)
    retornar a + b
```

Las funciones pueden recibir cualquier cantidad de parámetros.

```clrs-es
Promediar(a, b, c)
    retornar (a + b + c) / 3
```

La instrucción `retornar` permite devolver un valor.

### **Llamadas a funciones**

Una función se invoca utilizando su nombre y sus argumentos:

```clrs-es
resultado = Sumar(10, 20)
```

Las llamadas también pueden utilizarse directamente dentro de expresiones:

```clrs-es
total = Sumar(10, 20) * 2
```

Una llamada da un argumento por cada parámetro de la función, ni más ni menos. Si faltan o sobran, el editor marca un error que dice cuáles, y el programa no se ejecuta:

```text
Sumar(10)          «Sumar(a, b)» recibe 2 argumentos, y aquí hay 1. Falta «b».
Sumar(10, 20, 30)  «Sumar(a, b)» recibe 2 argumentos, y aquí hay 3. Sobra el último.
```

La regla vale también para los métodos y para las funciones de las bibliotecas. Sólo se puede omitir la `cantidad` de `Reservar` y de las que reservan como ella, que entonces es uno. Si la función está guardada en una variable o llega como parámetro, se comprueba al llamarla.

`Principal` se llama sola, sin argumentos, así que no tiene parámetros.

Después de una llamada no debe agregarse un bloque indentado, ya que este podría interpretarse como la definición de una función.

### **Arreglos como parámetros**

Las funciones pueden recibir arreglos.

Para indicar que un parámetro es un arreglo se especifica su número de dimensiones:

```clrs-es
incluir "clrs.lib.std"

MostrarDatos(datos[])
    para i = 0 hasta Longitud(datos) - 1
        escribir datos[i]
```

Para arreglos de dos dimensiones:

```clrs-es
Procesar(matriz[][])
```

Al realizar la llamada, únicamente se utiliza el identificador del arreglo:

```clrs-es
MostrarDatos(numeros)
```

### **Función principal**

Una función llamada `Principal` puede utilizarse como punto de entrada del programa.

```clrs-es
Principal()
    escribir "Inicio del programa"
```

No es necesario invocarla explícitamente.

```clrs-es
Principal()
```

se ejecuta automáticamente como punto de inicio del programa.

<a id="inclusion-bibliotecas"></a>

## **Inclusión de bibliotecas**

Las funciones integradas de CLRS están en cuatro bibliotecas. Para usarlas, el programa incluye las que necesita:

| Biblioteca | Contenido |
| ---------- | --------- |
| `"clrs.lib.std"` | [Biblioteca estándar](#biblioteca-estandar): matemáticas, cadenas, arreglos, archivos y tipos. |
| `"clrs.lib.gui"` | [Biblioteca de interfaces gráficas](#biblioteca-gui): ventanas, controles y cuadros de diálogo. |
| `"clrs.lib.tst"` | [Biblioteca de pruebas](#biblioteca-pruebas): afirmaciones, y entrada y salida preparadas. |
| `"clrs.lib.mem"` | [Biblioteca de memoria](#biblioteca-memoria): reservar, usar y liberar memoria como en C, con punteros y estructuras, o con un dueño que la libera solo, como en Rust. |

```clrs-es
incluir "clrs.lib.std"

Principal()
    datos = [4, 8, 15]
    escribir "Elementos:", Longitud(datos)
    escribir "Suma:", Suma(datos)
```

* La línea va en la **cabecera** del archivo, antes de cualquier otra instrucción. Un programa que usa varias bibliotecas escribe una línea para cada una.
* Todas las funciones integradas necesitan su biblioteca, también `Longitud`. `leer` y `escribir` son parte del lenguaje y no necesitan ninguna.
* Funciona igual en un documento sin guardar.
* El código JavaScript generado contiene sólo las funciones que el programa usa.
* Un programa que incluye `"clrs.lib.gui"` es un programa gráfico, aunque no llame a ninguna de sus funciones: al ejecutarlo se prepara GTK.

Si falta la biblioteca de una función, el editor lo indica:

```text
La función «Longitud» es de «clrs.lib.std». Para usarla, agrega «incluir "clrs.lib.std"» al inicio del archivo.
```

La acción rápida **Agregar «incluir "clrs.lib.std"»** escribe la línea en su lugar. El autocompletado también ofrece las funciones de las bibliotecas que faltan y, al aceptar una, agrega su línea. Si el archivo no usa nada de una biblioteca incluida, el editor muestra esa línea atenuada.

### **Programas de versiones anteriores**

Hasta la versión 2.x estas funciones estaban siempre disponibles y tenían otros nombres, como `LONG` en lugar de `Longitud`. Para usar un programa anterior, cambia esos nombres por los actuales y agrega a cada archivo las bibliotecas que utiliza; la acción rápida escribe la línea por ti.

<a id="inclusion-archivos"></a>

## **Inclusión de archivos**

Un programa puede repartirse en varios archivos `.clrs`. La instrucción `incluir` permite usar en un archivo las funciones y las variables globales de otro.

```clrs-es
// figuras.clrs
escribir "figuras.clrs está listo"

AreaRectangulo(base, altura)
    retornar base * altura
```

```clrs-es
// programa.clrs
incluir "./figuras.clrs"

Principal()
    escribir "Área:", AreaRectangulo(4, 3)
```

Al ejecutar `programa.clrs`, la salida es:

```text
figuras.clrs está listo
Área: 12
```

Los `incluir` van en la **cabecera** del archivo, uno por línea y antes de cualquier otra instrucción. Sólo pueden acompañarlos comentarios y líneas vacías. Los de archivos y los de [bibliotecas](#inclusion-bibliotecas) pueden ir en cualquier orden.

### **Rutas**

| La ruta empieza con | Se busca desde | Ejemplo |
| ------------------- | -------------- | ------- |
| `./`  | La carpeta del archivo que incluye. | `"./lib/util.clrs"` |
| `../` | La carpeta superior. Puede repetirse y salir de la carpeta abierta en VS Code. | `"../comun/util.clrs"` |
| `/`   | La raíz de la unidad donde está el archivo que incluye. | `"/algoritmos/util.clrs"` |

* La ruta debe terminar en `.clrs` y sus carpetas se separan con `/`, también en Windows.
* No se admiten letras de unidad (`D:/…`) ni rutas de red (`//…`).
* Conviene respetar mayúsculas y minúsculas en los nombres: Windows no las distingue, pero Linux sí.
* Un archivo nuevo debe guardarse antes de incluir otros archivos, porque las rutas parten de su carpeta.

El editor sugiere carpetas y archivos mientras escribes la ruta. `Ctrl` + clic sobre ella abre el archivo.

### **Orden de ejecución**

Los archivos incluidos se ejecutan primero, en el orden de la cabecera. Cada uno se ejecuta completo: sus instrucciones globales y su función `Principal`, si la tiene. Después comienza el archivo que los incluye.

Cada archivo se carga **una sola vez** por programa, aunque lo incluyan varios archivos.

### **Qué puede usar cada archivo**

* Un archivo usa sus propios nombres y los de los archivos que incluye, directa o indirectamente. Si `a.clrs` incluye `b.clrs` y éste incluye `c.clrs`, entonces `a.clrs` también puede usar las funciones de `c.clrs`.
* Las bibliotecas siguen la misma regla: si `util.clrs` incluye `"clrs.lib.std"`, el archivo que incluye `util.clrs` también puede usar sus funciones.
* Un archivo incluido no puede usar los nombres ni las bibliotecas del archivo que lo incluye, ni los de otros archivos que él no incluya.
* Una variable global de un archivo incluido puede leerse y reasignarse, y el valor nuevo también lo leen las funciones de ese archivo. Dentro de una función se aplica la regla de siempre: [asignar un nombre crea una variable local](#ambito-variables).

### **Errores al incluir**

| Situación | Resultado |
| --------- | --------- |
| El archivo no existe o su ruta no es válida. | Error en ese `incluir`. |
| La biblioteca no existe. | Error en ese `incluir`, con los nombres disponibles. |
| La misma cabecera incluye dos veces una biblioteca o un archivo, aunque la ruta esté escrita de otra forma. | Error en el segundo `incluir`. |
| Los archivos se incluyen en círculo. | Error que muestra el recorrido: `Inclusión circular: a.clrs → b.clrs → a.clrs.` |
| Dos archivos que no se incluyen entre sí declaran la misma función o variable global. | Error en el segundo `incluir`: `La variable global «x» de c.clrs choca con la de b.clrs.` |
| Un archivo declara una función que ya existe en uno que incluye. | Error en esa declaración. |
| Hay más de una función `Principal` en el programa. | Error, como con cualquier otra función repetida. |
| Un archivo incluido tiene sus propios errores. | Error en el `incluir` que lleva a él, con el archivo y la línea donde está el problema. |

Si un error ocurre al ejecutar un archivo incluido, el mensaje indica cuál:

```text
✕ Error de ejecución

  El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta valió 0.
  Archivo lib/util.clrs, línea 3, columna 29
```

### **Trabajar con varios archivos**

* **Ir a la definición**, las referencias y la jerarquía de llamadas pasan de un archivo a otro.
* **Cambiar el nombre** de una función o variable sólo se permite desde el archivo donde se declaró, y sólo modifica ese archivo. Después hay que actualizar los archivos que la usan.
* El depurador entra en las funciones de los archivos incluidos y se detiene en los puntos de interrupción que tengan.
* **Generar código JavaScript** reúne todo el programa en un solo archivo JavaScript.
* Si un archivo no tiene `Principal` ni llamadas globales a funciones propias, el editor supone que otros archivos lo incluyen y no avisa que sus funciones no se usan.

Para el costo y la complejidad, consulta [Llamadas entre funciones](#llamadas-entre-funciones) e [Informe de complejidad](#informe-complejidad). Para el diagrama, [Inclusiones en el diagrama](#diagrama-inclusiones).

## **Ejemplo funcional de código**

Algoritmo clásico de ordenamiento burbuja.

```clrs-es
incluir "clrs.lib.std"

Burbuja(A)
    n = Longitud(A)

    para i = 0 hasta n - 2
        para j = 0 hasta n - i - 2
            si A[j] > A[j + 1]
                intercambio = A[j]
                A[j] = A[j + 1]
                A[j + 1] = intercambio

    retornar A

Principal()
    A = [5, 2, 9, 1, 6]

    escribir "Sin ordenar:"
    escribir A

    escribir "Ordenado:"
    A = Burbuja(A)
    escribir A
```

## **Diagnósticos**

Los errores causados por el código CLRS se muestran en español y conservan la ubicación obtenida del código fuente.

```text
● CLRS Runtime
────────────────────────────────────────────────────────────
▶ programa.clrs

✕ Error de sintaxis

  «y» es una palabra reservada de CLRS y no puede usarse como nombre.
  Línea 2, columna 1

────────────────────────────────────────────────────────────
✕ Estado: No ejecutado
```

---

<a id="biblioteca-estandar"></a>

# **📚 Biblioteca estándar de CLRS**

La biblioteca estándar de CLRS proporciona funciones integradas para el manejo de operaciones matemáticas, cadenas, arreglos y archivos. Para usarlas, [incluye la biblioteca](#inclusion-bibliotecas) al inicio del archivo:

```clrs-es
incluir "clrs.lib.std"
```

Todas las funciones de la biblioteca, tanto la estándar como la de interfaces gráficas, se escriben en PascalCase con palabras completas, por ejemplo `Longitud`, `LogaritmoN` o `EsNumero`. Las únicas excepciones son las constantes `PI()` y `E()`, que conservan su notación matemática.

## **Archivos**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `LeerArchivo(ruta)` | Lee el contenido de un archivo de texto. | Cadena |
| `ExisteArchivo(ruta)` | Verifica si un archivo existe. | Lógico |
| `PesoArchivo(ruta)` | Obtiene el tamaño del archivo en bytes. | Número |
| `CrearArchivo(ruta)` | Crea un archivo vacío. | - |
| `EscribirArchivo(ruta, contenido)` | Escribe contenido al final del archivo. | - |
| `EliminarArchivo(ruta)` | Elimina un archivo si existe. | - |

Una ruta relativa, como `"datos.txt"`, parte de la carpeta de la terminal: normalmente, la que está abierta en VS Code, aunque el programa esté en una subcarpeta.

## **Matemáticas**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `Absoluto(x)` | Valor absoluto de un número. | Número |
| `Minimo(a, b)` | Devuelve el menor de dos valores. | Número |
| `Maximo(a, b)` | Devuelve el mayor de dos valores. | Número |
| `Redondear(x)` | Redondea al entero más cercano. | Número |
| `Piso(x)` | Redondea hacia abajo. | Número |
| `RaizCuadrada(x)` | Raíz cuadrada. | Número |
| `RaizCubica(x)` | Raíz cúbica. | Número |
| `Exponencial(x)` | e elevado a x. | Número |
| `LogaritmoN(x)` | Logaritmo natural. | Número |
| `Logaritmo10(x)` | Logaritmo base 10. | Número |
| `Logaritmo2(x)` | Logaritmo base 2. | Número |
| `Seno(x)` | Seno de un ángulo. | Número |
| `Coseno(x)` | Coseno de un ángulo. | Número |
| `Tangente(x)` | Tangente de un ángulo. | Número |
| `Arcoseno(x)` | Arcoseno. | Número |
| `Arcocoseno(x)` | Arcocoseno. | Número |
| `ARadianes(x)` | Convierte grados a radianes. | Número |
| `AGrados(x)` | Convierte radianes a grados. | Número |
| `PI()` | Constante π. | Número |
| `E()` | Constante e. | Número |
| `Aleatorio(min, max)` | Número aleatorio. | Número |
| `Promedio(x)` | Promedio de un arreglo. | Número |
| `Suma(x)` | Suma total de un arreglo. | Número |
| `Mediana(x)` | Mediana de un conjunto. | Número |
| `Varianza(x)` | Varianza de un conjunto. | Número |

## **Cadenas**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `Longitud(x)` | Longitud de una cadena o estructura. | Número |
| `CaracterEn(cadena, posición)` | Obtiene un carácter en una posición. | Cadena |
| `Subcadena(cadena, inicio, fin)` | Extrae una subcadena. | Cadena |
| `AMayusculas(cadena)` | Convierte a mayúsculas. | Cadena |
| `AMinusculas(cadena)` | Convierte a minúsculas. | Cadena |
| `Recortar(cadena)` | Elimina espacios en blanco. | Cadena |
| `Reemplazar(cadena, viejo, nuevo)` | Reemplaza texto. | Cadena |
| `Dividir(cadena, separador)` | Divide en arreglo. | Arreglo |
| `EsCadenaNumerica(cadena)` | Verifica si es número. | Lógico |
| `EsVacia(cadena)` | Verifica si está vacía. | Lógico |
| `EmpiezaCon(cadena, texto)` | Verifica prefijo. | Lógico |
| `TerminaCon(cadena, texto)` | Verifica sufijo. | Lógico |

## **Arreglos**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `Agregar(arreglo, valor)` | Agrega un elemento al final. | Arreglo |
| `Eliminar(arreglo, índice)` | Elimina un elemento. | Arreglo |
| `Insertar(arreglo, índice, valor)` | Inserta en posición. | Arreglo |
| `IndiceDe(arreglo, valor)` | Índice de un elemento. | Número |
| `Contiene(arreglo, valor)` | Verifica existencia. | Lógico |
| `Ordenar(arreglo)` | Ordena el arreglo. | Arreglo |
| `Invertir(arreglo)` | Invierte el arreglo. | Arreglo |
| `Copiar(arreglo)` | Copia el arreglo y todos los que contiene. | Arreglo |
| `Unir(arreglo, separador)` | Une elementos en cadena. | Cadena |

## **Tipos**

| Función CLRS      | Descripción                                        | Retorno |
| ----------------- | -------------------------------------------------- | ------- |
| `EsNumero(valor)` | Verifica si un valor es de tipo numérico.          | Lógico  |
| `EsCadena(valor)` | Verifica si un valor es de tipo cadena.            | Lógico  |
| `EsLogico(valor)` | Verifica si un valor es de tipo lógico (booleano). | Lógico  |
| `ACadena(valor)` | Convierte un valor al texto que mostraría `escribir`. | Cadena  |
| `ANumero(valor)` | Convierte un valor a un número.                    | Número  |
| `ALogico(valor)` | Convierte un valor a un valor lógico.              | Lógico  |

## **Errores**

| Función CLRS | Descripción | Retorno |
| ---- | ---- | ---- |
| `LanzarError(mensaje)` | Genera un error con un mensaje personalizado e interrumpe la ejecución. | - |

---

<a id="biblioteca-gui"></a>

# **🎨 Biblioteca de interfaces gráficas CLRS**

La biblioteca gráfica permite crear ventanas, controles y cuadros de diálogo desde un programa CLRS y conserva la sintaxis habitual del lenguaje. Para usarla, [incluye la biblioteca](#inclusion-bibliotecas) al inicio del archivo:

```clrs-es
incluir "clrs.lib.gui"
```

Si el programa también usa funciones de la biblioteca estándar, incluye además `"clrs.lib.std"`.

Cada componente se identifica mediante una cadena única dentro del programa. Ese identificador permite modificar sus propiedades, consultar su estado y conectar funciones a sus eventos.

## **Operaciones fundamentales**

| Operación | Significado |
|----|----|
| Creación | Registra un componente con ese ID |
| Propiedad | Modifica el componente registrado |
| Evento | Conecta comportamiento al componente |

## **Creación**

Cada componente se crea mediante una función de la biblioteca y se registra con un **identificador** único de tipo **Cadena** proporcionado por el programa. El identificador funciona como el nombre mediante el cual CLRS localiza y administra internamente el componente.

```clrs-es
incluir "clrs.lib.gui"

boton = "guardar"

Boton(boton, "Guardar")
```

`Boton` crea el componente y lo registra con el identificador `"guardar"`. A partir de ese momento, el mismo identificador se utiliza para modificar sus propiedades, consultar su estado, conectarlo a eventos o ejecutar acciones.

```clrs-es
Establecer(boton, "texto", "Aceptar")
Conectar(boton, "clic", Guardar)
Ocultar(boton)
```

Las funciones de creación **no retornan el componente ni su identificador.** El ID ya se proporciona como argumento y debe ser único entre todos los componentes registrados durante la ejecución. Intentar crear otro componente con un identificador existente produce un error.

### **Creación de ventanas y contenedores**

| Función CLRS | Descripción |
|--------------|-------------|
| `Ventana(id, titulo)` | Crea una ventana. |
| `VentanaAplicacion(id, titulo)` | Crea una ventana asociada a la aplicación. |
| `Caja(id, orientacion, separacion)` | Organiza componentes en horizontal o vertical. |
| `Cuadricula(id)` | Organiza componentes en filas y columnas. |
| `ContenedorDesplazable(id)` | Contiene un componente con desplazamiento. |
| `Grupo(id, titulo)` | Rodea con un marco y un título un conjunto de controles relacionados. |
| `Expandible(id, titulo)` | Contiene un componente que se muestra o se oculta al pulsar el título. |
| `Pestanas(id)` | Reúne varias páginas y muestra una a la vez. |
| `Acordeon(id)` | Reúne varias secciones con título y mantiene abierta una como máximo. |

### **Creación de controles**

| Función CLRS | Descripción |
|--------------|-------------|
| `Etiqueta(id, texto)` | Muestra texto. |
| `Encabezado(id, texto)` | Muestra el título de una parte del contenido. |
| `CampoEntrada(id)` | Permite escribir una línea de texto. |
| `CampoContrasena(id)` | Permite introducir texto protegido visualmente. |
| `AreaTexto(id)` | Permite editar varias líneas. |
| `Boton(id, texto)` | Crea un botón. |
| `Casilla(id, texto)` | Crea una casilla de selección. |
| `BotonRadio(id, texto, grupo)` | Crea una opción de la que sólo puede haber una activa en su grupo. |
| `Interruptor(id)` | Permite activar o desactivar una opción. |
| `BotonAlternable(id, texto)` | Crea un botón con estado activo o inactivo. |
| `Enlace(id, uri, texto)` | Crea un enlace que abre una dirección. |
| `CampoNumerico(id, minimo, maximo, incremento)` | Permite introducir un número dentro de un rango. |
| `Deslizador(id, orientacion, minimo, maximo, incremento)` | Permite elegir un número desplazando un control. |
| `BarraProgreso(id)` | Representa el progreso de una operación. |
| `IndicadorCarga(id)` | Muestra actividad de duración indeterminada. |
| `ListaDesplegable(id, opciones)` | Permite elegir entre cadenas de un arreglo. |
| `CuadroCombinado(id, opciones)` | Permite escribir un texto libre o elegirlo entre las opciones que sugiere. |
| `SelectorFecha(id)` | Permite seleccionar una fecha. |
| `SelectorHora(id)` | Permite seleccionar una hora, con o sin segundos. |
| `Imagen(id, archivo)` | Muestra una imagen desde una ruta. |
| `CuadroLista(id)` | Organiza componentes en filas seleccionables. |
| `Tabla(id, columnas)` | Presenta filas de datos con encabezados. |
| `ListaJerarquica(id)` | Presenta elementos dentro de otros, en ramas que se abren y se pliegan. |
| `Separador(id, orientacion)` | Dibuja una línea entre dos partes de la interfaz. |
| `Insignia(id, texto)` | Muestra un distintivo corto, solo o en la esquina de un control. |
| `AyudaEmergente(id, destino, texto)` | Muestra un texto al dejar el puntero sobre el componente `destino`. |

Las funciones de creación no retornan nada. El argumento `id` registra el componente bajo una cadena única que posteriormente se utiliza con `Establecer`, `Obtener`, `Conectar` y las respectivas acciones compatibles.

### **Creación de menús y navegación**

| Función CLRS | Descripción |
|--------------|-------------|
| `Menu(id, titulo, opciones)` | Crea un menú con un título y una lista de opciones. Se muestra en una `BarraMenu`. |
| `BarraMenu(id)` | Reúne los títulos de varios menús, normalmente en la parte superior de una ventana. |
| `MenuContextual(id, destino, opciones)` | Crea el menú que se abre con el botón derecho sobre el componente `destino`. |
| `MigasPan(id, ruta)` | Muestra el lugar actual y los anteriores, y permite volver a cualquiera de ellos. |
| `BarraHerramientas(id)` | Reúne botones, enlaces y separadores en una fila o una columna. |
| `BarraDesplazamiento(id, orientacion)` | Permite elegir una posición entre dos límites. No desplaza otro componente. |

### **Creación de cuadros de diálogo**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `Dialogo(id, titulo, padre)` | Crea una ventana de diálogo con el contenido que elijas. `padre` es la ventana de la que depende o `NULO`. | - |
| `DialogoAlerta(id, mensaje)` | Crea y registra una alerta configurable. | - |
| `DialogoArchivo(id)` | Crea y registra un selector de archivos o carpetas. | - |

## **Propiedades**

Las propiedades se consultan y modifican mediante:

| Función | Descripción | Retorno |
|---------|-------------|---------|
| `Establecer(id, propiedad, valor)` | Modifica una propiedad escribible admitida por el componente. | - |
| `Obtener(id, propiedad)` | Consulta una propiedad legible admitida por el componente. | El valor indicado para la propiedad |

En las tablas siguientes:

- **RW**: puede utilizarse con `Establecer` y `Obtener`.
- **R**: sólo puede utilizarse con `Obtener`.
- **W**: sólo puede utilizarse con `Establecer`.
- La columna **Valor admitido** indica qué recibe `Establecer` y, cuando la propiedad es legible, qué tipo de valor devuelve `Obtener`.

### **Valores enumerados utilizados por las propiedades**

Algunas propiedades aceptan un conjunto cerrado de cadenas. Deben utilizarse exactamente los valores indicados.

| Dominio | Valores admitidos |
|---------|-------------------|
| Orientación | `"horizontal"`, `"vertical"` |
| Alineación | `"inicio"`, `"centro"`, `"fin"`, `"rellenar"` |
| Justificación | `"izquierda"`, `"derecha"`, `"centro"`, `"rellenar"` |
| Ajuste de texto | `"ninguno"`, `"caracter"`, `"palabra"`, `"palabra_caracter"` |
| Elipsis | `"ninguno"`, `"inicio"`, `"medio"`, `"fin"` |
| Posición | `"izquierda"`, `"derecha"`, `"arriba"`, `"abajo"` |
| Modo de selección | `"ninguno"`, `"unica"`, `"explorar"`, `"multiple"` |
| Política de desplazamiento | `"automatico"`, `"siempre"`, `"nunca"` |
| Cursor | `"normal"`, `"puntero"`, `"texto"`, `"espera"`, `"cruz"`, `"mover"`, `"prohibido"` |
| Posición de la insignia | `"inicio"`, `"fin"` |

### **Propiedades comunes de componentes visuales**

Todos los componentes visuales admiten las siguientes propiedades. No se aplican a `DialogoAlerta`, `DialogoArchivo`, `AyudaEmergente`, `Menu` ni `MenuContextual`, porque no son componentes visuales insertables en la interfaz.

| Propiedad | Valor admitido | Acceso |
|-----------|----------------|--------|
| `"visible"` | Lógico | RW |
| `"habilitado"` | Lógico | RW |
| `"opacidad"` | Número entre `0` y `1` | RW |
| `"ancho_minimo"` | Entero `>= -1`; `-1` restaura el tamaño natural | RW |
| `"alto_minimo"` | Entero `>= -1`; `-1` restaura el tamaño natural | RW |
| `"expandir_horizontal"` | Lógico | RW |
| `"expandir_vertical"` | Lógico | RW |
| `"alineacion_horizontal"` | `"inicio"`, `"centro"`, `"fin"` o `"rellenar"` | RW |
| `"alineacion_vertical"` | `"inicio"`, `"centro"`, `"fin"` o `"rellenar"` | RW |
| `"margen_superior"` | Entero entre `0` y `32767` | RW |
| `"margen_inferior"` | Entero entre `0` y `32767` | RW |
| `"margen_inicio"` | Entero entre `0` y `32767` | RW |
| `"margen_fin"` | Entero entre `0` y `32767` | RW |
| `"enfocable"` | Lógico | RW |
| `"cursor"` | `"normal"`, `"puntero"`, `"texto"`, `"espera"`, `"cruz"`, `"mover"` o `"prohibido"`; `NULO` vuelve al cursor propio del componente | RW |

`"cursor"` cambia la forma del puntero del ratón mientras está sobre el componente. Si lo cambias en una ventana o en un contenedor, también lo usan los componentes que contiene, salvo los que tienen un cursor propio, como los campos de texto. Es distinto de `"cursor_visible"` de `AreaTexto`, que muestra u oculta el punto donde se escribe.

Los componentes empiezan con las dos alineaciones en `"rellenar"`. La excepción es `Interruptor`, que tiene un tamaño fijo y empieza con `"inicio"` en horizontal y `"centro"` en vertical.

### **Propiedades específicas por componente**

Las siguientes propiedades se agregan a las propiedades comunes anteriores.

#### **Ventanas**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `Ventana`, `VentanaAplicacion`, `Dialogo` | `"titulo"` | Cadena | RW |
| `Ventana`, `VentanaAplicacion`, `Dialogo` | `"ancho"` | Entero `>= -1` | RW |
| `Ventana`, `VentanaAplicacion`, `Dialogo` | `"alto"` | Entero `>= -1` | RW |
| `Ventana`, `VentanaAplicacion`, `Dialogo` | `"redimensionable"` | Lógico | RW |
| `Ventana`, `VentanaAplicacion`, `Dialogo` | `"modal"` | Lógico; en `Dialogo` empieza en `VERDAD` | RW |
| `Dialogo` | `"padre"` | ID de la ventana o del diálogo del que depende, o `NULO` | R |
| `Ventana`, `VentanaAplicacion` | `"decorada"` | Lógico | RW |
| `Ventana`, `VentanaAplicacion` | `"cerrable"` | Lógico | RW |
| `Ventana`, `VentanaAplicacion` | `"ocultar_al_cerrar"` | Lógico | RW |
| `Ventana`, `VentanaAplicacion` | `"maximizada"` | Lógico | R |
| `Ventana`, `VentanaAplicacion` | `"pantalla_completa"` | Lógico | R |
| `Ventana`, `VentanaAplicacion` | `"activa"` | Lógico | R |

`"ancho"` y `"alto"` representan el tamaño solicitado para la ventana, no necesariamente el tamaño efectivo instantáneo asignado por el sistema de ventanas.

Usa `Dialogo` cuando el usuario deba llenar o revisar algo aparte, y `DialogoAlerta` cuando baste un mensaje con botones. Mostrar un `Dialogo` no detiene el programa: la respuesta llega por los eventos de sus componentes.

```clrs-es
incluir "clrs.lib.gui"

Abrir(id)
    Mostrar("datos")

Guardar(id)
    Establecer("saludo", "texto", "Hola, " + Obtener("nombre", "texto"))
    Cerrar("datos")

Principal()
    Ventana("ventana", "Alumnos")
    Caja("contenido", "vertical", 8)
    Contener("ventana", "contenido")
    Etiqueta("saludo", "Sin nombre")
    Boton("abrir", "Cambiar nombre")
    Anexar("contenido", "saludo")
    Anexar("contenido", "abrir")

    Dialogo("datos", "Datos del alumno", "ventana")
    Caja("campos", "vertical", 8)
    Contener("datos", "campos")
    CampoEntrada("nombre")
    Boton("guardar", "Guardar")
    Anexar("campos", "nombre")
    Anexar("campos", "guardar")

    Conectar("abrir", "clic", Abrir)
    Conectar("guardar", "clic", Guardar)
    Mostrar("ventana")
```

- Un `Dialogo` empieza oculto. Mientras se ve y `"modal"` es `VERDAD`, su ventana `padre` no responde.
- `Cerrar`, la X y la tecla `Escape` avisan con `"cerrar"` y ocultan el diálogo; devolver `VERDAD` en ese evento lo deja abierto. Su contenido se conserva y `Mostrar` lo presenta de nuevo.
- `Ocultar` lo quita de la vista sin avisar. También se oculta, sin avisar, cuando se oculta su `padre`, y termina cuando éste se cierra.
- El programa termina al cerrarse sus ventanas aunque quede un diálogo oculto.
- Un `Dialogo` puede ser el `padre` de otro, y también la ventana de una alerta o de un selector de archivos.

#### **Texto y entradas**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `Etiqueta` | `"texto"` | Cadena | RW |
| `Etiqueta` | `"seleccionable"` | Lógico | RW |
| `Etiqueta` | `"ajuste_linea"` | Lógico | RW |
| `Etiqueta` | `"modo_ajuste"` | `"ninguno"`, `"caracter"`, `"palabra"` o `"palabra_caracter"` | RW |
| `Etiqueta` | `"justificacion"` | `"izquierda"`, `"derecha"`, `"centro"` o `"rellenar"` | RW |
| `Etiqueta` | `"elipsis"` | `"ninguno"`, `"inicio"`, `"medio"` o `"fin"` | RW |
| `Etiqueta` | `"ancho_caracteres"` | Entero `>= -1` | RW |
| `Encabezado` | `"texto"` | Cadena | RW |
| `Encabezado` | `"nivel"` | `1`, `2` o `3`; empieza en `1`, el más grande | RW |
| `CampoEntrada` | `"texto"` | Cadena | RW |
| `CampoEntrada` | `"marcador"` | Cadena o `NULO` | RW |
| `CampoEntrada` | `"editable"` | Lógico | RW |
| `CampoEntrada` | `"longitud_maxima"` | Entero entre `0` y `65535`; `0` no pone límite | RW |
| `CampoEntrada` | `"ancho_caracteres"` | Entero `>= -1` | RW |
| `CampoEntrada` | `"alineacion_texto"` | Número entre `0` y `1` | RW |
| `CampoEntrada` | `"marco"` | Lógico | RW |
| `CampoContrasena` | `"texto"` | Cadena | RW |
| `CampoContrasena` | `"marcador"` | Cadena o `NULO` | RW |
| `CampoContrasena` | `"editable"` | Lógico | RW |
| `CampoContrasena` | `"mostrar_revelar"` | Lógico | RW |
| `CampoContrasena` | `"activar_predeterminado"` | Lógico | RW |
| `AreaTexto` | `"texto"` | Cadena | RW |
| `AreaTexto` | `"editable"` | Lógico | RW |
| `AreaTexto` | `"modo_ajuste"` | `"ninguno"`, `"caracter"`, `"palabra"` o `"palabra_caracter"` | RW |
| `AreaTexto` | `"monoespaciado"` | Lógico | RW |
| `AreaTexto` | `"acepta_tabulador"` | Lógico | RW |
| `AreaTexto` | `"cursor_visible"` | Lógico | RW |
| `AreaTexto` | `"sobrescritura"` | Lógico | RW |

`"longitud_maxima"` descarta los caracteres que sobran, al escribir en el campo y también al asignar `"texto"`.

#### **Botones**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `Boton` | `"texto"` | Cadena | RW |
| `Boton` | `"icono"` | Cadena o `NULO` | RW |
| `Boton` | `"marco"` | Lógico | RW |
| `Casilla` | `"texto"` | Cadena | RW |
| `Casilla` | `"activo"` | Lógico | RW |
| `Casilla` | `"indeterminado"` | Lógico | RW |
| `BotonRadio` | `"texto"` | Cadena | RW |
| `BotonRadio` | `"activo"` | Lógico | RW |
| `BotonRadio` | `"grupo"` | Cadena no vacía, la que recibió al crearse | R |
| `Interruptor` | `"activo"` | Lógico | RW |
| `BotonAlternable` | `"texto"` | Cadena | RW |
| `BotonAlternable` | `"icono"` | Cadena o `NULO` | RW |
| `BotonAlternable` | `"marco"` | Lógico | RW |
| `BotonAlternable` | `"activo"` | Lógico | RW |
| `BotonAlternable` | `"grupo"` | ID de otro `BotonAlternable` o `NULO` | RW |
| `Enlace` | `"texto"` | Cadena | RW |
| `Enlace` | `"icono"` | Cadena o `NULO` | RW |
| `Enlace` | `"marco"` | Lógico | RW |
| `Enlace` | `"uri"` | Cadena | RW |
| `Enlace` | `"visitado"` | Lógico | RW |

En un botón, el texto y el icono se sustituyen entre sí. Asignar `NULO` a `"icono"` quita el icono; si no hay ninguno, el texto se conserva.

Los `BotonRadio` que reciben el mismo `grupo` son excluyentes: al activar uno se desactiva el que estaba activo. El grupo es un nombre que eliges, no un componente, y no importa en qué orden se crean. Al empezar ninguno está activo.

```clrs-es
incluir "clrs.lib.gui"

Elegir(id, activo)
    si activo
        escribir Obtener(id, "texto")

BotonRadio("sala", "Presencial", "modalidad")
BotonRadio("remoto", "En línea", "modalidad")
Establecer("sala", "activo", VERDAD)
Conectar("sala", "alternado", Elegir)
Conectar("remoto", "alternado", Elegir)
```

Cada cambio avisa a los dos botones: primero al que se desactiva y después al que se activa. Pulsar el que ya está activo no hace nada. Para dejar el grupo sin selección, asigna `FALSO` a `"activo"`.

#### **Controles numéricos y progreso**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `CampoNumerico` | `"valor"` | Número dentro del rango configurado | RW |
| `CampoNumerico` | `"minimo"` | Número; debe conservar `minimo <= maximo` | RW |
| `CampoNumerico` | `"maximo"` | Número; debe conservar `minimo <= maximo` | RW |
| `CampoNumerico` | `"paso"` | Número `> 0` | RW |
| `CampoNumerico` | `"decimales"` | Entero `>= 0` | RW |
| `CampoNumerico` | `"solo_numeros"` | Lógico | RW |
| `CampoNumerico` | `"ajustar_saltos"` | Lógico | RW |
| `CampoNumerico` | `"ciclico"` | Lógico | RW |
| `Deslizador` | `"orientacion"` | `"horizontal"` o `"vertical"` | RW |
| `Deslizador` | `"valor"` | Número dentro del rango configurado | RW |
| `Deslizador` | `"minimo"` | Número; debe conservar `minimo <= maximo` | RW |
| `Deslizador` | `"maximo"` | Número; debe conservar `minimo <= maximo` | RW |
| `Deslizador` | `"paso"` | Número `> 0` | RW |
| `Deslizador` | `"decimales"` | Entero `>= 0` | RW |
| `Deslizador` | `"mostrar_valor"` | Lógico | RW |
| `Deslizador` | `"posicion_valor"` | `"izquierda"`, `"derecha"`, `"arriba"` o `"abajo"` | RW |
| `Deslizador` | `"mostrar_origen"` | Lógico | RW |
| `Deslizador` | `"invertido"` | Lógico | RW |
| `BarraProgreso` | `"orientacion"` | `"horizontal"` o `"vertical"` | RW |
| `BarraProgreso` | `"progreso"` | Número entre `0` y `1` | RW |
| `BarraProgreso` | `"texto"` | Cadena o `NULO` | RW |
| `BarraProgreso` | `"mostrar_texto"` | Lógico | RW |
| `BarraProgreso` | `"invertido"` | Lógico | RW |
| `BarraProgreso` | `"paso_pulso"` | Número entre `0` y `1` | RW |
| `IndicadorCarga` | `"activo"` | Lógico | R |

Asignar a `"valor"` un número menor que `"minimo"` o mayor que `"maximo"` es un error y el control conserva el valor que tenía. Para evitarlo, compara antes el número con `Obtener(id, "minimo")` y `Obtener(id, "maximo")`. En cambio, si cambias un límite y el valor actual queda fuera, el control lo ajusta al límite más cercano.

#### **Selección, fecha, hora e imagen**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `ListaDesplegable` | `"opciones"` | Arreglo de cadenas | RW |
| `ListaDesplegable` | `"seleccion"` | Entero base cero; `-1` significa sin selección | RW |
| `ListaDesplegable` | `"valor"` | Cadena o `NULO`; corresponde a la opción seleccionada | R |
| `ListaDesplegable` | `"busqueda"` | Lógico | RW |
| `ListaDesplegable` | `"mostrar_flecha"` | Lógico | RW |
| `CuadroCombinado` | `"opciones"` | Arreglo de cadenas; puede estar vacío | RW |
| `CuadroCombinado` | `"texto"` | Cadena | RW |
| `CuadroCombinado` | `"marcador"` | Cadena o `NULO` | RW |
| `CuadroCombinado` | `"seleccion"` | Entero base cero; `-1` significa que el texto no es una opción | RW |
| `SelectorFecha` | `"fecha"` | `[anio, mes, dia]`; mes `1..12` y fecha válida | RW |
| `SelectorFecha` | `"mostrar_dias_semana"` | Lógico | RW |
| `SelectorFecha` | `"mostrar_encabezado"` | Lógico | RW |
| `SelectorFecha` | `"mostrar_numeros_semana"` | Lógico | RW |
| `SelectorHora` | `"valor"` | `[hora, minuto]` o `[hora, minuto, segundo]`; hora `0..23`, minuto y segundo `0..59` | RW |
| `Imagen` | `"archivo"` | Cadena con una ruta de archivo local | W |
| `Imagen` | `"icono"` | Cadena o `NULO` | RW |
| `Imagen` | `"tamano_pixel"` | Entero `>= -1`; `-1` permite el tamaño natural/configurado | RW |

`"archivo"` e `"icono"` son fuentes alternativas para `Imagen`; establecer una nueva fuente reemplaza la anterior.

Usa `ListaDesplegable` cuando sólo valen las opciones de la lista y `CuadroCombinado` cuando también se admite otro texto. Al escribir en un `CuadroCombinado` aparecen las opciones que contienen ese texto, sin distinguir mayúsculas. Se eligen con el ratón, o con las flechas y `Entrar`; `Escape` cierra la lista sin elegir.

```clrs-es
incluir "clrs.lib.gui"

Confirmar(id, texto)
    si Obtener(id, "seleccion") == -1
        escribir texto, " no está en la lista"
    sino
        escribir "Elegiste ", texto

CambiarHora(id, valor)
    escribir "Hora: ", valor[0], ":", valor[1]

CuadroCombinado("pais", ["Cuba", "México", "Nicaragua"])
Establecer("pais", "marcador", "Escribe o elige un país")
Conectar("pais", "activar", Confirmar)

SelectorHora("inicio")
Establecer("inicio", "valor", [14, 30])
Conectar("inicio", "valor_cambiado", CambiarHora)
```

- Elegir una opción copia su texto en el campo. Escribir exactamente el texto de una opción también la selecciona, distinguiendo mayúsculas. Si hay textos repetidos se selecciona el primero, salvo que ya esté elegida otra copia.
- `"seleccion"` es siempre la posición en `"opciones"`, no en la lista filtrada. Asignarle `-1` no borra el texto.
- Reemplazar `"opciones"` conserva el texto y vuelve a buscar cuál le corresponde.
- El `SelectorHora` empieza en `[0, 0]`. Muestra los segundos sólo si asignas tres números, y `Obtener` devuelve la misma cantidad que asignaste. Cambiar varias partes con un solo `Establecer` produce un solo aviso.

#### **Contenedores**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `Caja` | `"orientacion"` | `"horizontal"` o `"vertical"` | RW |
| `Caja` | `"separacion"` | Entero `>= 0` | RW |
| `Caja` | `"homogeneo"` | Lógico | RW |
| `Cuadricula` | `"separacion_filas"` | Entero entre `0` y `32767` | RW |
| `Cuadricula` | `"separacion_columnas"` | Entero entre `0` y `32767` | RW |
| `Cuadricula` | `"filas_homogeneas"` | Lógico | RW |
| `Cuadricula` | `"columnas_homogeneas"` | Lógico | RW |
| `ContenedorDesplazable` | `"politica_horizontal"` | `"automatico"`, `"siempre"` o `"nunca"` | RW |
| `ContenedorDesplazable` | `"politica_vertical"` | `"automatico"`, `"siempre"` o `"nunca"` | RW |
| `ContenedorDesplazable` | `"desplazamiento_cinetico"` | Lógico | RW |
| `ContenedorDesplazable` | `"desplazamiento_superpuesto"` | Lógico | RW |
| `ContenedorDesplazable` | `"marco"` | Lógico | RW |
| `ContenedorDesplazable` | `"ancho_contenido_minimo"` | Entero `>= -1` | RW |
| `ContenedorDesplazable` | `"alto_contenido_minimo"` | Entero `>= -1` | RW |
| `ContenedorDesplazable` | `"ancho_contenido_maximo"` | Entero `>= -1` | RW |
| `ContenedorDesplazable` | `"alto_contenido_maximo"` | Entero `>= -1` | RW |
| `Grupo` | `"titulo"` | Cadena; vacía quita el título y deja el marco | RW |
| `Expandible` | `"titulo"` | Cadena | RW |
| `Expandible` | `"expandido"` | Lógico; empieza en `FALSO` | RW |
| `Pestanas` | `"cantidad"` | Entero; número de páginas | R |
| `Pestanas` | `"seleccion"` | Entero base cero de la página que se ve; sólo vale `-1` si no hay páginas | RW |
| `Acordeon` | `"cantidad"` | Entero; número de secciones | R |
| `Acordeon` | `"seleccion"` | Entero base cero de la sección abierta; `-1` cierra todas y es el valor inicial | RW |
| `Insignia` | `"texto"` | Cadena; vacía oculta el distintivo, no el control | RW |
| `Insignia` | `"posicion"` | `"inicio"` o `"fin"`; empieza en `"fin"` | RW |
| `Separador` | `"orientacion"` | `"horizontal"` o `"vertical"`, la de la línea | RW |

`Grupo`, `Expandible` e `Insignia` contienen un solo componente. Para reunir varios controles, coloca dentro una `Caja` o una `Cuadricula`. Un `Grupo` sólo delimita: no hace excluyentes las opciones que contiene. Cerrar un `Expandible` no borra lo que hay dentro ni cambia sus datos.

`Pestanas` y `Acordeon` se llenan con `AgregarSeccion(contenedor, titulo, contenido)`. El título no puede estar vacío y el contenido es un solo componente, así que para reunir varios se usa también una `Caja` o una `Cuadricula`:

```clrs-es
incluir "clrs.lib.gui"

CambiarPagina(id, indice)
    escribir "Página ", indice

Principal()
    Ventana("ventana", "Curso")
    Pestanas("paginas")
    Contener("ventana", "paginas")

    Acordeon("temas")
    Etiqueta("listas", "Pilas, colas y listas enlazadas")
    Etiqueta("arboles", "Árboles binarios de búsqueda")
    AgregarSeccion("temas", "Estructuras lineales", "listas")
    AgregarSeccion("temas", "Árboles", "arboles")
    Establecer("temas", "seleccion", 0)

    Etiqueta("notas", "Aún no hay notas")
    AgregarSeccion("paginas", "Temario", "temas")
    AgregarSeccion("paginas", "Notas", "notas")
    Conectar("paginas", "seleccion_cambiada", CambiarPagina)
    Mostrar("ventana")
```

- La primera página agregada queda elegida; las demás se agregan al final sin cambiar la elección. En un `Acordeon`, agregar una sección tampoco abre ni cierra ninguna.
- `Quitar(contenedor, contenido)` retira la sección completa y deja libre su contenido. Si era la página elegida, pasa a verse la siguiente, o la anterior si era la última. Si era la sección abierta del `Acordeon`, no queda ninguna abierta.
- Ocultar el contenido con `Ocultar` no quita la sección: su título permanece.

`Insignia` sirve sola, como una etiqueta corta, o sobre un control. En el segundo caso contiene el control, y es la insignia la que se agrega a la interfaz:

```clrs-es
incluir "clrs.lib.gui"

Principal()
    Ventana("ventana", "Correo")
    Grupo("bandeja", "Bandeja")
    Contener("ventana", "bandeja")
    Boton("mensajes", "Mensajes")
    Insignia("pendientes", "3")
    Contener("pendientes", "mensajes")
    Contener("bandeja", "pendientes")
    AyudaEmergente("pista", "mensajes", "Tienes 3 mensajes sin leer")
    Mostrar("ventana")
```

#### **Ayuda emergente**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `AyudaEmergente` | `"texto"` | Cadena; vacía suspende la ayuda | RW |
| `AyudaEmergente` | `"habilitado"` | Lógico; empieza en `VERDAD` | RW |
| `AyudaEmergente` | `"destino"` | Cadena con el ID del componente que acompaña | R |

El destino puede ser cualquier componente visual o una ventana, y admite una sola ayuda: crear otra para el mismo destino es un error. No se agrega a ningún contenedor. Dura lo mismo que su destino; para dejar de mostrarla, asigna `FALSO` a `"habilitado"`. No pongas en ella la única explicación de una operación importante, porque no se ve hasta dejar quieto el puntero.

#### **Menús**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `Menu` | `"titulo"` | Cadena | RW |
| `Menu`, `MenuContextual` | `"opciones"` | Arreglo de cadenas no vacías; puede estar vacío | RW |
| `Menu`, `MenuContextual` | `"habilitado"` | Lógico; empieza en `VERDAD` | RW |
| `MenuContextual` | `"destino"` | Cadena con el ID del componente que acompaña | R |
| `BarraMenu` | `"cantidad"` | Entero; número de menús | R |

Un `Menu` se agrega a una `BarraMenu`, y la barra, a la interfaz. Un `MenuContextual` no se agrega a nada: acompaña a su destino. En los dos casos, al elegir una opción ocurre `"opcion_activada"`, con el índice y el texto de la opción:

```clrs-es
incluir "clrs.lib.gui"

ElegirVista(id, indice, texto)
    Establecer("paginas", "seleccion", indice)

ElegirTarea(id, indice, texto)
    si indice == 0
        Establecer("notas", "texto", "")
    sino
        Establecer("notas", "editable", FALSO)

Principal()
    Ventana("ventana", "Curso")
    Caja("contenido", "vertical", 6)
    Contener("ventana", "contenido")

    Menu("ver", "Ver", ["Temario", "Notas"])
    BarraMenu("barra")
    Anexar("barra", "ver")
    Anexar("contenido", "barra")

    Pestanas("paginas")
    Etiqueta("temario", "Pilas, colas y árboles")
    AreaTexto("notas")
    AgregarSeccion("paginas", "Temario", "temario")
    AgregarSeccion("paginas", "Notas", "notas")
    Anexar("contenido", "paginas")

    MenuContextual("tareas", "notas", ["Borrar todo", "Terminar"])
    Conectar("ver", "opcion_activada", ElegirVista)
    Conectar("tareas", "opcion_activada", ElegirTarea)
    Mostrar("ventana")
```

- Usa el índice para saber qué opción se eligió: dos opciones pueden tener el mismo texto. Cerrar un menú sin elegir no produce ningún evento, y cambiar `"opciones"`, tampoco.
- Un menú sin opciones o con `"habilitado"` en `FALSO` aparece atenuado en la barra. Un `MenuContextual` en ese estado no se abre.
- Un menú está en una sola barra. `Quitar(barra, menu)` lo deja libre para otra, sin perder sus opciones ni sus eventos.
- El destino de un `MenuContextual` puede ser cualquier componente visual o una ventana, y admite uno solo. El menú también se abre con la tecla Menú o con `Mayús` + `F10` cuando el destino, o algo que contiene, tiene el foco. Dura lo mismo que su destino.
- En los campos de texto y en las etiquetas seleccionables, las opciones se agregan al final del menú de edición, después de cortar, copiar y pegar.

#### **Navegación**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `MigasPan` | `"ruta"` | Arreglo de cadenas no vacías, desde la raíz; puede estar vacío | RW |
| `MigasPan` | `"actual"` | Última cadena de la ruta, o `NULO` si está vacía | R |
| `BarraHerramientas` | `"orientacion"` | `"horizontal"` o `"vertical"`; empieza en `"horizontal"` | RW |
| `BarraHerramientas` | `"separacion"` | Entero `>= 0`; empieza en `4` | RW |
| `BarraDesplazamiento` | `"orientacion"` | `"horizontal"` o `"vertical"` | RW |
| `BarraDesplazamiento` | `"minimo"` | Número; debe conservar `minimo <= maximo`; empieza en `0` | RW |
| `BarraDesplazamiento` | `"maximo"` | Número; debe conservar `minimo <= maximo`; empieza en `100` | RW |
| `BarraDesplazamiento` | `"valor"` | Número entre `minimo` y `maximo`; empieza en `0` | RW |
| `BarraDesplazamiento` | `"paso"` | Número `> 0`; empieza en `1` | RW |
| `BarraDesplazamiento` | `"pagina"` | Número `> 0`; empieza en `10` | RW |

Elegir un elemento de `MigasPan` no cambia su ruta: el programa decide qué hacer en `"elemento_activado"`. Lo habitual es dejar la ruta hasta ese elemento:

```clrs-es
incluir "clrs.lib.std"
incluir "clrs.lib.gui"

Volver(id, indice, texto)
    ruta = Obtener("lugar", "ruta")
    nueva = []
    para i = 0 hasta indice
        Agregar(nueva, ruta[i])
    Establecer("lugar", "ruta", nueva)

Entrar(id)
    ruta = Obtener("lugar", "ruta")
    Agregar(ruta, "Tema " + Longitud(ruta))
    Establecer("lugar", "ruta", ruta)

VerPagina(id, valor)
    Establecer("pagina", "texto", "Página " + Redondear(valor))

Principal()
    Ventana("ventana", "Apuntes")
    Caja("contenido", "vertical", 6)
    Contener("ventana", "contenido")

    BarraHerramientas("herramientas")
    Boton("entrar", "Entrar en un tema")
    Separador("division", "vertical")
    BotonAlternable("favorito", "Favorito")
    Anexar("herramientas", "entrar")
    Anexar("herramientas", "division")
    Anexar("herramientas", "favorito")
    Anexar("contenido", "herramientas")

    MigasPan("lugar", ["Inicio"])
    Anexar("contenido", "lugar")
    Etiqueta("pagina", "Página 1")
    Anexar("contenido", "pagina")
    BarraDesplazamiento("paginas", "horizontal")
    Establecer("paginas", "minimo", 1)
    Establecer("paginas", "maximo", 20)
    Anexar("contenido", "paginas")

    Conectar("lugar", "elemento_activado", Volver)
    Conectar("entrar", "clic", Entrar)
    Conectar("paginas", "valor_cambiado", VerPagina)
    Mostrar("ventana")
```

- El último elemento de `MigasPan` es el lugar actual y no se puede elegir. Usa el índice para saber cuál se eligió: dos elementos pueden tener el mismo texto. La ruta es sólo texto, no la de una carpeta del equipo, y asignar `"ruta"` no produce ningún evento.
- `BarraHerramientas` sólo admite `Boton`, `BotonAlternable`, `Enlace` y `Separador`. Los eventos se conectan a cada uno, no a la barra. En una barra horizontal, usa separadores verticales, y al revés.
- `BarraDesplazamiento` avisa del valor que elige el usuario, y el programa decide qué mostrar. Para desplazar un contenido más grande que la ventana, usa `ContenedorDesplazable`, que ya tiene sus barras.
- `"maximo"` es el último valor que se puede alcanzar. `"paso"` es lo que avanza con las flechas, y `"pagina"`, con `RePág` y `AvPág`; esta también decide el largo de la parte que se arrastra. Al arrastrarla o usar la rueda, `"valor"` puede tener decimales: redondéalo si necesitas un entero.
- Asignar a `"valor"` un número fuera de los límites es un error. Si cambias un límite y el valor queda fuera, se ajusta al más cercano y ocurre `"valor_cambiado"`.

#### **Listas y tablas**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `CuadroLista` | `"modo_seleccion"` | `"ninguno"`, `"unica"`, `"explorar"` o `"multiple"` | RW |
| `CuadroLista` | `"activar_un_clic"` | Lógico | RW |
| `CuadroLista` | `"separadores"` | Lógico | RW |
| `CuadroLista` | `"seleccion"` | Según `"modo_seleccion"`: `NULO`; entero o `-1`; o arreglo de enteros base cero | RW |
| `Tabla` | `"columnas"` | Arreglo de cadenas | RW |
| `Tabla` | `"datos"` | Arreglo bidimensional; cada fila debe tener el mismo número de celdas que `"columnas"` | RW |
| `Tabla` | `"modo_seleccion"` | `"ninguno"`, `"unica"`, `"explorar"` o `"multiple"` | RW |
| `Tabla` | `"seleccion"` | Según `"modo_seleccion"`: `NULO`; entero o `-1`; o arreglo de enteros base cero | RW |
| `Tabla` | `"reordenable"` | Lógico | RW |
| `Tabla` | `"separadores_filas"` | Lógico | RW |
| `Tabla` | `"separadores_columnas"` | Lógico | RW |
| `Tabla` | `"activar_un_clic"` | Lógico | RW |
| `Tabla` | `"seleccion_arrastre"` | Lógico | RW |

Las celdas de `"datos"` admiten `Cadena`, `Número`, `Lógico` o `NULO`, y se ven con el mismo texto que muestra `escribir`: por ejemplo, `VERDAD`.

Para `"seleccion"`:

- con `"ninguno"`, `Obtener` devuelve `NULO`;
- con `"unica"` o `"explorar"`, se utiliza un entero base cero y `-1` representa ausencia de selección;
- con `"multiple"`, se utiliza un arreglo de enteros base cero.

#### **Lista jerárquica**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `ListaJerarquica` | `"datos"` | Arreglo de elementos con formato `[clave, padre, texto]`; empieza vacío | RW |
| `ListaJerarquica` | `"seleccion"` | Clave del elemento elegido o `NULO`; empieza en `NULO` | RW |
| `ListaJerarquica` | `"expandidos"` | Arreglo con las claves de las ramas abiertas, sin repetir; empieza vacío | RW |

Cada elemento tiene una clave, que es una cadena no vacía y única en la lista. `padre` es la clave de un elemento que ya apareció antes en el arreglo, o `NULO` si está en el primer nivel. Los textos se pueden repetir; las claves no.

```clrs-es
incluir "clrs.lib.std"
incluir "clrs.lib.gui"

VerElegido(id, clave)
    si clave == NULO
        Establecer("detalle", "texto", "Elige un elemento")
    sino
        Establecer("detalle", "texto", "Elegido: " + clave)

AbrirElemento(id, clave, texto)
    Establecer("detalle", "texto", "Abriste " + texto)

AgregarTema(id)
    datos = Obtener("temario", "datos")
    clave = "nuevo" + Longitud(datos)
    Agregar(datos, [clave, "grafos", "Tema nuevo"])
    Establecer("temario", "datos", datos)
    Establecer("temario", "seleccion", clave)

Principal()
    Ventana("ventana", "Temario")
    Establecer("ventana", "ancho", 320)
    Establecer("ventana", "alto", 360)
    Caja("contenido", "vertical", 6)
    Contener("ventana", "contenido")

    ListaJerarquica("temario")
    Establecer("temario", "datos", [
        ["orden", NULO, "Ordenamiento"],
        ["insercion", "orden", "Por inserción"],
        ["mezcla", "orden", "Por mezcla"],
        ["grafos", NULO, "Grafos"],
        ["recorridos", "grafos", "Recorridos"],
        ["anchura", "recorridos", "En anchura"],
        ["profundidad", "recorridos", "En profundidad"]
    ])
    Establecer("temario", "expandidos", ["orden"])

    ContenedorDesplazable("zona")
    Establecer("zona", "expandir_vertical", VERDAD)
    Contener("zona", "temario")
    Anexar("contenido", "zona")
    Etiqueta("detalle", "Elige un elemento")
    Anexar("contenido", "detalle")
    Boton("agregar", "Agregar tema")
    Anexar("contenido", "agregar")

    Conectar("temario", "seleccion_cambiada", VerElegido)
    Conectar("temario", "elemento_activado", AbrirElemento)
    Conectar("agregar", "clic", AgregarTema)
    Mostrar("ventana")
```

- Una rama es un elemento que contiene otros. Se abre y se pliega con su flecha o con las teclas de izquierda y derecha. Un doble clic o `Entrar` producen `"elemento_activado"`, en una rama o en cualquier otro elemento.
- Al plegar una rama y volver a abrirla, las ramas que contiene siguen como estaban. Por eso `"expandidos"` puede incluir ramas que no se ven en ese momento.
- El elemento elegido siempre está a la vista en la jerarquía. Asignar `"seleccion"` abre las ramas que lo contienen, y plegar una rama que contiene el elemento elegido elige la rama.
- El usuario puede quitar la selección con `Ctrl` + clic. Entonces `clave` es `NULO` en `"seleccion_cambiada"`.
- Para agregar, quitar o renombrar elementos, asigna `"datos"` de nuevo. Se conservan el elemento elegido y las ramas abiertas cuya clave siga en la lista. Si algún elemento es incorrecto, no cambia nada y ocurre un error.
- Si un mismo cambio afecta las ramas abiertas y la selección, `"expansion_cambiada"` ocurre antes que `"seleccion_cambiada"`.
- Colócala dentro de un `ContenedorDesplazable` cuando pueda tener más elementos de los que caben.

### **Propiedades de cuadros de diálogo**

Los cuadros de diálogo no heredan las propiedades comunes de los componentes visuales.

#### **Cuadros de diálogo**

| Componente | Propiedad | Valor admitido | Acceso |
|------------|-----------|----------------|--------|
| `DialogoAlerta` | `"mensaje"` | Cadena | RW |
| `DialogoAlerta` | `"detalle"` | Cadena o `NULO` | RW |
| `DialogoAlerta` | `"botones"` | Arreglo de cadenas | RW |
| `DialogoAlerta` | `"boton_cancelar"` | Entero base cero dentro de `"botones"` o `-1` para ninguno | RW |
| `DialogoAlerta` | `"boton_predeterminado"` | Entero base cero dentro de `"botones"` o `-1` para ninguno | RW |
| `DialogoAlerta` | `"modal"` | Lógico | RW |
| `DialogoArchivo` | `"titulo"` | Cadena o `NULO` | RW |
| `DialogoArchivo` | `"etiqueta_aceptar"` | Cadena o `NULO` | RW |
| `DialogoArchivo` | `"modal"` | Lógico | RW |
| `DialogoArchivo` | `"archivo_inicial"` | Cadena con ruta local o `NULO` | RW |
| `DialogoArchivo` | `"carpeta_inicial"` | Cadena con ruta local o `NULO` | RW |
| `DialogoArchivo` | `"nombre_inicial"` | Cadena o `NULO` | RW |
| `DialogoArchivo` | `"filtros"` | Arreglo de filtros con formato `[nombre, patrones[]]` | RW |
| `DialogoArchivo` | `"filtro_predeterminado"` | Entero base cero dentro de `"filtros"` o `-1` para ninguno | RW |

Ejemplo de `"filtros"`:

```clrs-es
[
    ["Imágenes", ["*.png", "*.jpg", "*.jpeg"]],
    ["Texto", ["*.txt", "*.md"]]
]
```

Los índices de opciones, filas, columnas, botones y filtros comienzan en cero.

## **Acciones específicas por componente**

| Función CLRS | Componentes admitidos | Retorno |
|--------------|-----------------------|---------|
| `Mostrar(id)` | Todos los componentes visuales | - |
| `Ocultar(id)` | Todos los componentes visuales | - |
| `Enfocar(id)` | Todos los componentes | Lógico |
| `Contener(contenedor, componente)` | `Ventana`, `VentanaAplicacion`, `Dialogo`, `ContenedorDesplazable`, `Grupo`, `Expandible`, `Insignia` | - |
| `Anexar(contenedor, componente)` | `Caja`, `CuadroLista`; `BarraMenu`, sólo con un `Menu`; `BarraHerramientas`, sólo con botones, enlaces y separadores | - |
| `Preponer(contenedor, componente)` | Los mismos que `Anexar` | - |
| `Quitar(contenedor, componente)` | `Ventana`, `VentanaAplicacion`, `Dialogo`, `Caja`, `Cuadricula`, `ContenedorDesplazable`, `CuadroLista`, `Grupo`, `Expandible`, `Insignia`, `Pestanas`, `Acordeon`, `BarraMenu`, `BarraHerramientas` | - |
| `Colocar(cuadricula, componente, columna, fila, ancho, alto)` | `Cuadricula` | - |
| `AgregarSeccion(contenedor, titulo, contenido)` | `Pestanas`, `Acordeon` | - |
| `Cerrar(id)` | `Ventana`, `VentanaAplicacion`, `Dialogo` | - |
| `Maximizar(id)` | `Ventana`, `VentanaAplicacion` | - |
| `Minimizar(id)` | `Ventana`, `VentanaAplicacion` | - |
| `PantallaCompleta(id)` | `Ventana`, `VentanaAplicacion` | - |
| `Restaurar(id)` | `Ventana`, `VentanaAplicacion` | - |
| `PulsarProgreso(id)` | `BarraProgreso` | - |
| `Iniciar(id)` | `IndicadorCarga` | - |
| `Parar(id)` | `IndicadorCarga` | - |
| `MarcarDia(id, dia)` | `SelectorFecha` | - |
| `DesmarcarDia(id, dia)` | `SelectorFecha` | - |
| `LimpiarMarcas(id)` | `SelectorFecha` | - |
| `LimpiarImagen(id)` | `Imagen` | - |
| `AnexarFila(id, fila)` | `Tabla` | - |
| `QuitarFila(id, indice)` | `Tabla` | - |
| `LimpiarFilas(id)` | `Tabla` | - |

En `Colocar`, `columna` y `fila` son enteros que empiezan en `0`; `ancho` y `alto` son las columnas y filas que ocupa el componente y deben ser al menos `1`. Una posición negativa es un error.

## **Acciones de cuadros de diálogo**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `MostrarAlerta(id, ventana)` | Muestra una alerta sin esperar su respuesta. | - |
| `ElegirAlerta(id, ventana)` | Espera la elección de un botón. | Número; `-1` al cancelar sin botón de cancelación |
| `AbrirArchivo(id, ventana)` | Selecciona un archivo. | Cadena o `NULO` |
| `AbrirArchivos(id, ventana)` | Selecciona varios archivos. | Arreglo de cadenas |
| `GuardarArchivo(id, ventana)` | Selecciona una ruta de destino. | Cadena o `NULO` |
| `ElegirCarpeta(id, ventana)` | Selecciona una carpeta. | Cadena o `NULO` |
| `ElegirCarpetas(id, ventana)` | Selecciona varias carpetas. | Arreglo de cadenas |

## **Eventos**

Los eventos permiten asociar una función CLRS a una acción o cambio que ocurre sobre un componente. La conexión se realiza mediante `Conectar`, utilizando el identificador del componente, el nombre del evento y la función que debe ejecutarse.

```clrs-es
incluir "clrs.lib.gui"

Saludar(id)
    escribir "Se pulsó: " + id

Boton("saludar", "Saludar")
Conectar("saludar", "clic", Saludar)
```

Cuando ocurre el evento `"clic"` sobre el botón `"saludar"`, CLRS ejecuta la función `Saludar`.

La función conectada recibe siempre primero el **identificador del componente** que originó el evento y, según el tipo de evento, puede recibir después información adicional como texto, valores, índices, coordenadas o teclas. Puede declarar menos parámetros, si no le interesa todo lo que da el evento, pero no más.

```clrs-es
incluir "clrs.lib.gui"

Cambiar(id, texto)
    escribir texto

CampoEntrada("nombre")
Conectar("nombre", "cambio", Cambiar)
```

### **Eventos comunes de componentes visuales**

Los siguientes eventos pueden conectarse a cualquier componente visual. No se aplican a `DialogoAlerta`, `DialogoArchivo`, `AyudaEmergente`, `Menu` ni `MenuContextual`.

| Evento | Callback |
|--------|----------|
| `"puntero_entro"` | `Funcion(id, x, y)` |
| `"puntero_movido"` | `Funcion(id, x, y)` |
| `"puntero_salio"` | `Funcion(id)` |
| `"presionado"` | `Funcion(id, veces, x, y, boton)` |
| `"liberado"` | `Funcion(id, veces, x, y, boton)` |
| `"tecla_presionada"` | `Funcion(id, tecla, codigo, modificadores)` |
| `"tecla_liberada"` | `Funcion(id, tecla, codigo, modificadores)` |

### **Eventos específicos por componente**

| Evento | Componentes admitidos | Callback |
|--------|-----------------------|----------|
| `"cerrar"` | `Ventana`, `VentanaAplicacion`, `Dialogo` | `Funcion(id)` |
| `"cambio"` | `CampoEntrada`, `CampoContrasena`, `AreaTexto`, `CuadroCombinado` | `Funcion(id, texto)` |
| `"clic"` | `Boton`, `BotonAlternable`, `Enlace` | `Funcion(id)` |
| `"activar"` | `CampoEntrada`, `CampoContrasena`, `CuadroCombinado` | `Funcion(id, texto)` |
| `"activar"` | `Boton`, `Casilla`, `ListaDesplegable` | `Funcion(id)` |
| `"activar"` | `CampoNumerico` | `Funcion(id, valor)` |
| `"alternado"` | `Casilla`, `BotonAlternable`, `BotonRadio`, `Interruptor` | `Funcion(id, activo)` |
| `"alternado"` | `Expandible` | `Funcion(id, expandido)` |
| `"activar_enlace"` | `Enlace` | `Funcion(id, uri)` |
| `"valor_cambiado"` | `CampoNumerico`, `Deslizador`, `BarraDesplazamiento`, `SelectorHora` | `Funcion(id, valor)` |
| `"seleccion_cambiada"` | `ListaDesplegable`, `CuadroCombinado` | `Funcion(id, indice, valor)` |
| `"seleccion_cambiada"` | `CuadroLista`, `Tabla` | `Funcion(id, seleccion)` |
| `"seleccion_cambiada"` | `Pestanas`, `Acordeon` | `Funcion(id, indice)` |
| `"seleccion_cambiada"` | `ListaJerarquica` | `Funcion(id, clave)` |
| `"expansion_cambiada"` | `ListaJerarquica` | `Funcion(id, expandidos)` |
| `"opcion_activada"` | `Menu`, `MenuContextual` | `Funcion(id, indice, texto)` |
| `"elemento_activado"` | `MigasPan` | `Funcion(id, indice, texto)` |
| `"elemento_activado"` | `ListaJerarquica` | `Funcion(id, clave, texto)` |
| `"fila_activada"` | `CuadroLista` | `Funcion(id, indice)` |
| `"fila_activada"` | `Tabla` | `Funcion(id, indice, fila)` |
| `"fecha_cambiada"` | `SelectorFecha` | `Funcion(id, fecha)` |
| `"borde_alcanzado"` | `ContenedorDesplazable` | `Funcion(id, borde)` |
| `"borde_excedido"` | `ContenedorDesplazable` | `Funcion(id, borde)` |

Al elegir una opción, `CuadroCombinado` avisa en este orden: `"cambio"`, `"seleccion_cambiada"` y `"activar"`. Los dos primeros sólo ocurren si cambió el texto o la selección, y `valor` es `NULO` cuando el índice es `-1`. `"activar"` ocurre al confirmar con `Entrar` o al elegir una opción, nunca por usar `Establecer`.

Los eventos que informan de un cambio ocurren aunque lo haga el programa, con `Establecer` o con otra acción. Por ejemplo, si quitas una fila anterior a la elegida, `"seleccion_cambiada"` entrega el índice nuevo. Avisan una vez por operación, y sólo si el valor cambió.

Las respuestas se ejecutan de una en una, en el orden de los eventos. La siguiente empieza cuando termina la anterior o mientras esa espera a una persona, con un diálogo o con `leer`.

En `Pestanas`, `"seleccion_cambiada"` ocurre cuando cambia la página que se ve, aunque su índice sea el mismo porque otra ocupó su lugar. En `Acordeon`, cambiar de una sección a otra produce un solo aviso, y cerrar la que estaba abierta entrega `-1`.

Los eventos `"cerrar"`, `"activar_enlace"` y `"tecla_presionada"` requieren una respuesta inmediata. Sus callbacks no pueden realizar operaciones que suspendan la ejecución.

Devolver `VERDAD` detiene la acción predeterminada; `FALSO` o `NULO` permiten continuar.

## **Tema y apariencia**

| Función CLRS | Descripción | Retorno |
|--------------|-------------|---------|
| `EstablecerTema(nombre)` | Selecciona un tema GTK disponible. | - |
| `ObtenerTema()` | Consulta el nombre del tema vigente. | Cadena |
| `EstablecerModoTema(modo)` | Selecciona `"sistema"`, `"claro"` u `"oscuro"`. | - |
| `ObtenerModoTema()` | Consulta el modo de apariencia vigente. | Cadena |

Si el programa no configura un tema, se conserva la apariencia normal de GTK. La biblioteca no expone CSS ni estilos arbitrarios.

### **Tema incluido en Windows**

La distribución GTK utilizada por CLRS en Windows incluye **Adwaita** como tema base.

| Tema | Modo claro | Modo oscuro |
|------|------------|-------------|
| `Adwaita` | `EstablecerModoTema("claro")` | `EstablecerModoTema("oscuro")` |

GTK también puede utilizar otros temas instalados en el sistema. Esto se aplica tanto a Windows como a otros sistemas operativos. La disponibilidad de cada tema y de sus variantes clara u oscura depende del propio tema y del entorno donde se ejecute el programa.

## **Ejemplo funcional de código**

Interfaz gráfica de usuario para cambiar el mensaje en una etiqueta.

```clrs-es
incluir "clrs.lib.gui"

principalVentana = "principalVentana"
saludoCaja = "saludoCaja"
saludoEtiqueta = "saludoEtiqueta"
saludarBoton = "saludarBoton"
sistemaTema = "sistema"

Saludar()
    Establecer(saludoEtiqueta, "texto", "¡Hola mundo desde GUI!")
    escribir "¡Hola mundo desde CLI!"

Principal()
    EstablecerTema(sistemaTema)

    Ventana(principalVentana, "Mi primera interfaz")
    Caja(saludoCaja, "vertical", 8)
    Etiqueta(saludoEtiqueta, "Pulsa el botón")
    Boton(saludarBoton, "Saludar")

    Contener(principalVentana, saludoCaja)
    Anexar(saludoCaja, saludoEtiqueta)
    Anexar(saludoCaja, saludarBoton)
    Conectar(saludarBoton, "clic", Saludar)

    Mostrar(principalVentana)
```

## **Ejecución y exportación**

La GUI requiere Node.js 22, 24 o 26 y GTK 4.10 o superior. Al ejecutar por primera vez un programa gráfico, CLRS prepara automáticamente una instalación privada de `node-gtk@4.1.1`.

En Windows, la distribución compatible de `node-gtk` incluye los recursos de GTK. En Linux y macOS, GTK debe estar disponible en el sistema; CLRS comprueba su disponibilidad, pero no instala paquetes del sistema. Los programas que no incluyen `"clrs.lib.gui"` no utilizan GTK.

**En macOS con Apple Silicon** las interfaces gráficas pueden no abrirse: en nuestras pruebas, `node-gtk` 4.1.1 no se pudo cargar. Los programas de consola y todas las herramientas de la extensión sí funcionan.

**Generar código JavaScript** crea el proyecto en `app/<nombre-del-programa>/`, junto al programa, que debe estar guardado. Los proyectos CLI incluyen `<programa>.js`, `package.json` y `package-lock.json`; los proyectos GUI añaden `prepare-packable.cjs` y `bootstrap.cjs`. Los nombres se normalizan automáticamente.

Para preparar y ejecutar el proyecto:

```powershell
npm ci
npm start
```

Para construir un ejecutable:

```text
Windows:      npm run build:win
Linux/macOS:  npm run build:unix
```

Si vuelves a generar el código, el proyecto anterior se conserva en `app/`, en una carpeta que empieza por `.<programa>.backup-`, sin `node_modules`. Cierra antes las terminales abiertas en el proyecto. Los archivos `.prueba.clrs` no se exportan.

La distribución se genera en `dist/`. Los proyectos exportados funcionan sin VS Code ni la extensión, y los ejecutables CLI ya construidos no requieren Node.js. Los recursos externos, como imágenes, deben distribuirse junto con el programa cuando éste los utilice.

La validación nativa se realizó en Windows x64 con Node 24 y GTK 4.22.4. Las demás configuraciones cuentan con pruebas automatizadas de compatibilidad y regresión, pero no están certificadas nativamente.

---

<a id="biblioteca-pruebas"></a>

# **✅ Biblioteca de pruebas CLRS**

La biblioteca de pruebas comprueba que una función hace lo que se espera de ella. Para usarla, [incluye la biblioteca](#inclusion-bibliotecas) al inicio del archivo:

```clrs-es
incluir "clrs.lib.tst"
```

Una **afirmación** compara lo que se espera con lo que se obtuvo. Lo esperado siempre va primero:

```clrs-es
incluir "clrs.lib.tst"

Doble(n)
    retornar n * 2

ProbarDoble()
    AfirmarIgual(6, Doble(3))
```

Una afirmación que se cumple no muestra nada. Si no se cumple, el programa se detiene y el mensaje dice en qué se diferencian los valores. Por ejemplo, `AfirmarIgual([1, 2, 3], Ordenar([3, 1, 2]))` con un orden equivocado:

```text
✕ Falló AfirmarIgual

  Se esperaba  [1, 2, 3]
  Se obtuvo    [1, 3, 2]
  Primera diferencia: posición 1, se esperaba 2 y se obtuvo 3.
  Línea 7, columna 5
```

## **Escribir y ejecutar pruebas**

1. Con el programa abierto, usa **Crear → Crear archivo de pruebas CLRS**. Para `orden.clrs` crea `orden.prueba.clrs` en la misma carpeta, que ya incluye la biblioteca y el programa. También puedes crearlo a mano, en cualquier carpeta: basta con que su nombre termine en `.prueba.clrs`.
2. Escribe cada prueba como una función cuyo nombre empiece con `Probar`.
3. Pulsa **Ejecutar código CLRS**. En ese archivo se ejecutan las pruebas, no `Principal`.

```clrs-es
incluir "clrs.lib.tst"
incluir "./orden.clrs"

ProbarConRepetidos()
    AfirmarIgual([1, 3, 3], OrdenarPorInsercion([3, 1, 3]))

ProbarOrdenar(caso, entrada, esperado)
    AfirmarIgual(esperado, OrdenarPorInsercion(entrada))

CasosOrdenar()
    retornar [
        ["vacío", [], []],
        ["invertido", [3, 2, 1], [1, 2, 3]]
    ]
```

Una prueba con parámetros recibe sus datos de la función con el mismo nombre que empieza con `Casos`. Cada fila es un caso independiente y su primer valor lo nombra. La terminal muestra un resumen:

```text
● Pruebas CLRS
────────────────────────────────────────────────────────────
▶ orden.prueba.clrs

✓ Con repetidos
✓ Ordenar · vacío
✕ Ordenar · invertido
    Se esperaba  [1, 2, 3]
    Se obtuvo    [1, 3, 2]
    Primera diferencia: posición 1, se esperaba 2 y se obtuvo 3.
    Línea 8, columna 5

────────────────────────────────────────────────────────────
✕ 1 falló y 2 pasaron
```

Ten en cuenta que:

* Cada caso empieza de cero, con las variables del programa recién creadas.
* Un caso que no termina en 5 segundos se detiene, y se continúa con el siguiente.
* El código de salida es distinto de cero si alguna prueba no pasa, para usarlo en una integración continua.

Tres fragmentos ahorran escribir la estructura: `prueba`, `pruebacasos` para una prueba con sus casos, y `archivopruebas` para el inicio del archivo.

## **Probar un programa que lee y escribe**

También se puede probar un programa completo, sin separarlo en funciones. Por ejemplo, `suma.clrs`:

```clrs-es
Principal()
    a = 0
    b = 0

    leer a
    leer b

    escribir a + b
```

`PrepararEntrada` da los datos que recibirá cada `leer`, y `ObtenerSalida` devuelve las líneas que escribió el programa:

```clrs-es
incluir "clrs.lib.tst"
incluir "./suma.clrs"

ProbarSuma(caso, entrada, esperado)
    PrepararEntrada(entrada)
    Principal()
    AfirmarIgual([esperado], ObtenerSalida())

CasosSuma()
    retornar [
        ["positivos", ["5", "8"], "13"],
        ["ceros", ["0", "0"], "0"],
        ["signos distintos", ["-3", "7"], "4"]
    ]
```

El código escrito fuera de las funciones se ejecuta al incluir el programa, antes de preparar la entrada. Si ahí usas `leer`, muévelo a `Principal`.

## **Panel de pruebas**

El panel **Pruebas** de VS Code, con el icono del matraz:

* Lista cada archivo con sus pruebas. Los casos aparecen debajo de su prueba la primera vez que se ejecuta.
* Ejecuta todo, un archivo, una prueba o un solo caso. El botón junto al número de línea ejecuta esa prueba desde el editor.
* Señala cada fallo en su línea, con la misma explicación que la terminal.
* Depura una prueba o un caso, desde el panel o con clic derecho en el botón de la línea. Se detiene en tus puntos de interrupción, también en los archivos que incluye; sin ninguno, al empezar la prueba. Lo que escribe aparece en la consola de depuración, y mientras depuras no hay límite de tiempo. **Depurar código CLRS** en un archivo de pruebas depura todas.
* Mide la cobertura, con el botón que está junto a los de ejecutar y depurar: colorea las líneas de los archivos que incluyes según las haya ejecutado alguna prueba, y muestra el porcentaje de cada archivo. El [diagrama de flujo](#diagramas-flujo) de esos archivos marca lo mismo en cada figura. Si las funciones están en el mismo archivo que las pruebas, mide esas funciones.
* Filtra por nombre, por resultado o por etiqueta: `@clrs:lenta` muestra las que tienen la etiqueta `lenta`.

## **Ver una prueba paso a paso**

Abre el [diagrama de flujo](#diagramas-flujo) de un archivo de pruebas. La barra inferior muestra una lista con las suyas:

* **Antes de ejecutar**, elegir una lleva la vista a su función.
* **Al ejecutar**, cada una se marca con su resultado y los casos aparecen por separado. Se abre la primera que no pasa, en la figura donde ocurrió y con el motivo debajo. Si todas pasan, sigue la que estabas viendo.
* **Los controles de reproducción** recorren los pasos de la prueba elegida, desde que entra en su función.

Funciona igual con **Ejecutar código CLRS**, desde el panel **Pruebas** y al terminar de depurar. Si editas el archivo, los resultados se borran, porque ya no corresponden a lo que está escrito.

## **Elegir casos útiles**

Unas buenas pruebas suelen empezar con tres tipos de casos:

1. **Caso normal:** una entrada representativa del uso esperado.
2. **Caso límite:** cero, un arreglo vacío, un único elemento o el límite de una condición.
3. **Camino alternativo:** una entrada que obligue a tomar otra rama de una decisión o a no entrar en un ciclo.

Por ejemplo, para la condición `si edad >= 18` conviene comprobar un valor mayor, uno menor y el límite exacto, `18`. Las pruebas deben basarse en lo que el programa promete hacer, no en cómo lo hace por dentro.

La cobertura ayuda a descubrir lo que ninguna prueba ejecuta, pero una cobertura alta no demuestra por sí sola que el programa sea correcto.

## **Etiquetas**

Para agrupar pruebas, escribe un comentario con `@etiquetas` justo antes de la función:

```clrs-es
incluir "clrs.lib.tst"
incluir "./orden.clrs"

/* @etiquetas unitaria, examen */
ProbarConUnElemento()
    AfirmarIgual([7], OrdenarPorInsercion([7]))
```

Las etiquetas son palabras libres: usa las que te sirvan, como el tipo de prueba, el tema o la entrega. El editor sugiere las que ya aparecen en el archivo.

## **Si una prueba no aparece**

Comprueba que:

- el nombre del archivo termine exactamente en `.prueba.clrs`;
- el nombre de la función empiece con `Probar`, con mayúscula inicial y otra palabra después, como `ProbarSuma`;
- la función no tenga sangría: si la tiene, queda dentro de la anterior, y el editor lo avisa;
- el archivo no tenga errores de sintaxis: el panel los muestra junto a su nombre.

## **Afirmaciones**

| Función CLRS | Descripción | Retorno |
| ---- | ---- | ---- |
| `AfirmarIgual(esperado, obtenido)` | Los dos valores son iguales. En los arreglos compara todo el contenido, también el de los anidados. | - |
| `AfirmarDistinto(noEsperado, obtenido)` | Los dos valores son distintos. | - |
| `AfirmarVerdadero(condicion)` | La condición es `VERDAD`. Otros valores, como `1`, no la cumplen. | - |
| `AfirmarFalso(condicion)` | La condición es `FALSO`. | - |
| `AfirmarAproximado(esperado, obtenido, tolerancia)` | La diferencia entre dos números no supera la tolerancia. Es para números con decimales. | - |
| `AfirmarContiene(elemento, coleccion)` | El arreglo tiene el elemento, o la cadena tiene el texto. | - |
| `AfirmarError(funcion, argumentos)` | Al llamar a la función se produce un error. La función se escribe sin paréntesis y sus argumentos, todos, en un arreglo: `AfirmarError(Retirar, [100, 500])`. | Mensaje del error |

## **Control de la prueba**

| Función CLRS | Descripción | Retorno |
| ---- | ---- | ---- |
| `FallarPrueba(mensaje)` | Hace fallar la prueba con ese mensaje. | - |
| `OmitirPrueba(motivo)` | Termina la prueba sin aprobarla ni fallarla. | - |

## **Entrada y salida**

| Función CLRS | Descripción | Retorno |
| ---- | ---- | ---- |
| `PrepararEntrada(lineas)` | Prepara lo que recibirán los siguientes `leer`, con un elemento por dato: `PrepararEntrada(["Ana", 30])`. Sustituye a la preparación anterior, y pedir más datos es un error. | - |
| `ObtenerSalida()` | Las líneas escritas con `escribir` hasta ese momento. | Arreglo |

El análisis de costo no mide estas funciones, porque no son parte del algoritmo.

## **Pasar de `.clrs-tests.json` a `.prueba.clrs`**

Hasta la versión 2.2.0, los casos se escribían como datos en archivos `.clrs-tests.json`. Desde la 3.0.0 ya no se usan. Un caso como este:

```json
{ "name": "Suma dos positivos", "input": ["5", "8"], "expectedOutput": ["13"] }
```

se escribe así:

```clrs-es
incluir "clrs.lib.tst"
incluir "./suma.clrs"

ProbarSumaDosPositivos()
    PrepararEntrada(["5", "8"])
    Principal()
    AfirmarIgual(["13"], ObtenerSalida())
```

| Antes | Ahora |
| ---- | ---- |
| `input` | `PrepararEntrada` |
| `expectedOutput` | `AfirmarIgual(…, ObtenerSalida())` |
| Varios casos del mismo programa | Una prueba con su función `Casos…` |
| `contains` | `AfirmarContiene` |
| `number-tolerance` | `AfirmarAproximado`, con el valor que retorna la función |
| `json`, `array-ordered` | `AfirmarIgual`, que compara arreglos completos |
| `timeoutMs` | 5 segundos por caso, sin configuración |

Los demás comparadores no tienen un equivalente directo: compara el valor que retorna la función en vez del texto que escribe. Si el programa no tiene `Principal`, mueve ahí su código.

---

<a id="biblioteca-memoria"></a>

# **🧠 Biblioteca de memoria CLRS**

La biblioteca de memoria permite reservar, usar y liberar memoria como en C, o dejar que se libere sola con las reglas de [propiedad](#memoria-propiedad) de Rust. La diferencia con C es que un error no pasa inadvertido: el programa se detiene y explica qué ocurrió y en qué líneas. Para usarla, [incluye la biblioteca](#inclusion-bibliotecas) al inicio del archivo:

```clrs-es
incluir "clrs.lib.mem"
```

`Reservar` recibe un tipo y una cantidad, y devuelve un **puntero** al bloque. El bloque se usa como un arreglo y se libera cuando ya no se necesita:

```clrs-es
incluir "clrs.lib.mem"

Principal()
    datos = Reservar(Entero32, 3)
    datos[0] = 150
    datos[1] = 200
    escribir datos[0] + datos[1]
    escribir "Bytes en uso:", MemoriaEnUso()
    Liberar(datos)
    escribir "Bytes en uso:", MemoriaEnUso()
```

```text
350
Bytes en uso: 12
Bytes en uso: 0
```

Las variables y los arreglos normales no cambian: CLRS sigue gestionando su memoria por ti.

## **Tipos de la memoria**

Un bloque guarda elementos de un solo tipo, que decide cuántos bytes ocupa cada uno:

| Tipo | Bytes | Admite | En C | En Rust |
| ---- | ----- | ------ | ---- | ------- |
| `Entero8`, `Entero16`, `Entero32` | 1, 2 y 4 | Enteros con signo. | `int8_t`, `int16_t`, `int32_t` | `i8`, `i16`, `i32` |
| `Natural8`, `Natural16`, `Natural32` | 1, 2 y 4 | Enteros desde cero. | `uint8_t`, `uint16_t`, `uint32_t` | `u8`, `u16`, `u32` |
| `Real32`, `Real64` | 4 y 8 | Números con decimales. `Real32` conserva unas 7 cifras. | `float`, `double` | `f32`, `f64` |
| `Logico` | 1 | `VERDAD` o `FALSO`. | `bool` | `bool` |
| `Caracter` | 4 | Una letra o un símbolo. | `char32_t` | `char` |
| `Puntero` | 8 | Un puntero a otro bloque, o `NULO`. | `void *` | `*mut` |

Un tipo sólo se escribe donde una función lo pide o en el campo de una estructura. Un valor que no cabe en su tipo es un error:

```text
«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3.5. Para quitar los decimales usa «Piso».
```

## **Funciones de memoria**

| Función | Descripción | En C |
| ------- | ----------- | ---- |
| `Reservar(tipo, cantidad)` | Reserva un bloque. Sin `cantidad`, de un elemento. Devuelve `NULO` si no hay memoria. | `malloc` |
| `ReservarEnCero(tipo, cantidad)` | Lo mismo, con todos sus elementos en cero, `FALSO` o `NULO`. | `calloc` |
| `ReservarAlineado(tipo, cantidad, alineacion)` | Lo mismo, en una dirección múltiplo de `alineacion`. | `aligned_alloc` |
| `Redimensionar(bloque, cantidad)` | Cambia el tamaño y devuelve otro puntero. Los anteriores dejan de servir. | `realloc` |
| `Liberar(bloque)` | Libera el bloque. | `free` |
| `Direccion(posicion)` | Devuelve un puntero a una posición, como `datos[2]`, o a un campo, como `x.clave`. | `&` |
| `Tamano(algo)` | Bytes de un tipo, de una estructura o de un bloque. | `sizeof` |
| `Alineacion(tipo)` | De qué número debe ser múltiplo su dirección. | `alignof` |
| `Desplazamiento(Nodo.campo)` | En qué byte de la estructura empieza un campo. | `offsetof` |
| `CopiarMemoria(destino, origen, cantidad)` | Copia elementos entre dos zonas que no se pisan. | `memcpy` |
| `MoverMemoria(destino, origen, cantidad)` | Copia elementos aunque las zonas se pisen. | `memmove` |
| `RellenarMemoria(destino, valor, cantidad)` | Guarda el mismo valor en varios elementos. | `memset` |
| `CompararMemoria(a, b, cantidad)` | `0` si son iguales; si no, `-1` o `1` según cuál es menor en la primera diferencia. | `memcmp` |
| `BuscarEnMemoria(origen, valor, cantidad)` | Devuelve un puntero al primer elemento con ese valor, o `NULO`. | `memchr` |
| `MemoriaEnUso()` | Bytes reservados y sin liberar. | - |
| `PicoMemoria()` | Máximo de bytes sin liberar a la vez. | - |

Las cantidades son de elementos, no de bytes. La memoria crece según la necesita el programa, hasta 1 GiB.

## **Punteros**

Un puntero indica dónde está un elemento. Con `*` delante se lee o se cambia ese elemento, y `Direccion` da el puntero a una posición:

```clrs-es
incluir "clrs.lib.mem"

Intercambiar(a, b)
    temporal = *a
    *a = *b
    *b = temporal

Principal()
    datos = Reservar(Entero32, 3)

    para p = datos hasta datos + 2
        *p = (p - datos + 1) * 10

    Intercambiar(datos, Direccion(datos[2]))
    escribir datos[0], datos[1], datos[2]
    Liberar(datos)
```

```text
30 20 10
```

| Escritura | Significado |
| --------- | ----------- |
| `*p`, `*p = 5` | Lee o cambia el elemento al que apunta `p`. |
| `*(p + 1)` | El elemento siguiente, igual que `p[1]`. |
| `*p + 1` | El valor más uno. |
| `*p ^ 2` | El valor al cuadrado. |
| `**q` | El elemento al que apunta el puntero guardado donde apunta `q`. |
| `p + n`, `p - n` | Un puntero `n` elementos más adelante o más atrás. |
| `p - q` | Cuántos elementos hay entre dos punteros del mismo bloque. |
| `p == q`, `p < q` | Si apuntan al mismo elemento, o cuál va antes en el mismo bloque. |

Un puntero puede quedar justo después del último elemento, por ejemplo para saber dónde termina un recorrido, pero ahí no se puede leer. `*` sólo existe con esta biblioteca, y las variables no tienen dirección: sólo los elementos de un bloque.

## **Estructuras**

Una estructura reúne varios datos en un mismo bloque. Se declara con su nombre solo en una línea y, debajo con sangría, sus campos con su tipo. Con ellas se construyen listas enlazadas, árboles y grafos:

```clrs-es
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Anteponer(cabeza, clave)
    x = Reservar(Nodo)
    x.clave = clave
    x.siguiente = cabeza
    retornar x

Principal()
    lista = NULO

    para i = 1 hasta 3
        lista = Anteponer(lista, i * 10)

    mientras lista != NULO
        escribir lista.clave
        siguiente = lista.siguiente
        Liberar(lista)
        lista = siguiente
```

```text
30
20
10
```

| Escritura | Significado |
| --------- | ----------- |
| `x.clave`, `x.clave = 5` | Lee o cambia un campo de la estructura a la que apunta `x`. En C es `x->clave`. |
| `x.siguiente.clave` | El campo de la estructura a la que lleva otro campo. |
| `nodos[2].clave` | El campo de un elemento, si se reservaron varios con `Reservar(Nodo, 10)`. |
| `pila.datos[0]` | Una posición del bloque al que apunta un campo. |
| `(*p).clave` | El campo, cuando `p` apunta a un puntero, como `Direccion(x.siguiente)`. |

* Una estructura se declara en el nivel principal del archivo. Se puede usar antes de su declaración y desde los archivos que lo incluyen, y nada más puede llamarse como ella.
* Un campo es de uno de los tipos de la memoria. Para enlazar estructuras se guarda un `Puntero`.
* Una estructura se usa campo a campo. Para copiarla entera está `CopiarMemoria`.

En C, este `Nodo` se declara con `struct Nodo`. Los campos se colocan en el orden en que se escriben, igual que allí. Cada uno empieza en un múltiplo de su tamaño, así que puede quedar espacio sin usar entre ellos: un `Nodo` ocupa 16 bytes, no 12. `Tamano(Nodo)` y `Desplazamiento(Nodo.siguiente)` lo muestran.

<a id="memoria-metodos"></a>

## **Métodos**

Una estructura puede tener sus propias funciones, como en Go. Un **método** se declara con el nombre de la estructura delante y se llama con un puntero a una. Dentro de él, `este` es la estructura con la que se llamó:

```clrs-es
incluir "clrs.lib.mem"

Cuenta
    saldo: Entero32

Cuenta.Depositar(monto)
    este.saldo = este.saldo + monto

Cuenta.PuedeRetirar(monto)
    retornar este.saldo >= monto

Principal()
    ahorro = Reservar(Cuenta)
    ahorro.saldo = 100
    ahorro.Depositar(50)
    escribir ahorro.saldo, ahorro.PuedeRetirar(200)
    Liberar(ahorro)
```

```text
150 FALSO
```

* En Go, el segundo método empezaría con `func (este *Cuenta) PuedeRetirar(monto int32) bool`. Aquí `este` no se declara: siempre se llama así.
* `ahorro.Depositar(50)` hace lo mismo que una función `Depositar(ahorro, 50)`. Así se ve a qué pertenece cada función, y dos estructuras pueden tener un método con el mismo nombre: se usa el de la estructura a la que apunta el puntero.
* Se llama con cualquier cosa que lleve a una estructura, como `nodos[2].Mostrar()`, `x.siguiente.Mostrar()` o `Crear().Mostrar()`.
* Un método va en el nivel principal del mismo archivo que su estructura, y no puede llamarse como uno de sus campos. Se puede usar desde los archivos que lo incluyen.
* `este` no se escribe entre los parámetros ni recibe otro valor. Fuera de un método es un nombre cualquiera.
* Un método sólo se llama: `ahorro.Depositar` sin paréntesis no se guarda en una variable ni se pasa a otra función.
* Con [propiedad](#memoria-propiedad), llamar a un método no entrega el bloque. Puede cambiarlo si puede quien lo llama, y hasta que termina nadie lo puede liberar ni transferir. `retornar este` lo presta.

<a id="memoria-propiedad"></a>

## **Propiedad**

`Liberar` es fácil de olvidar y de repetir. Un bloque con **propiedad**, como en Rust, se libera solo: tiene un único dueño y termina con él. El dueño es el sitio donde se guarda, que puede ser una variable, o un campo o una posición de otro bloque con propiedad:

```clrs-es
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Anteponer(lista, clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.siguiente = Transferir(lista)
    retornar x

Probar()
    lista = NULO

    para i = 1 hasta 3
        lista = Anteponer(Transferir(lista), i * 10)

    copia = Clonar(lista)
    lista = Transferir(lista.siguiente)
    escribir lista.clave, copia.clave
    escribir "Bytes en uso:", MemoriaEnUso()

Principal()
    Probar()
    escribir "Bytes en uso:", MemoriaEnUso()
```

```text
20 30
Bytes en uso: 80
Bytes en uso: 0
```

| Función | Descripción | En Rust |
| ------- | ----------- | ------- |
| `ReservarConPropiedad(tipo, cantidad)` | Reserva un bloque que se libera solo. Si no hay memoria, el programa se detiene. | `Box` |
| `Transferir(bloque)` | Pasa la propiedad. La variable ya no se puede usar hasta que recibe otro valor; un campo o una posición queda en `NULO`. | Movimiento |
| `Clonar(bloque)` | Crea otro bloque igual, también con todo lo que posee. | `clone` |

* El bloque se libera al terminar el bloque de código donde se creó su variable, aunque sea con `retornar` o con un error. También cuando la variable o el campo recibe otro valor, o antes, con `Liberar`.
* Con `b = a` o `Guardar(a)` el bloque tendría dos dueños, así que es un error. Se elige entre `Transferir(a)`, `Clonar(a)` y [prestarlo](#memoria-prestamos). Si hacen falta varios dueños, está la [propiedad compartida](#memoria-compartida).
* `retornar a` entrega el bloque a quien llamó, sin escribir `Transferir`.
* Un bloque libera con él todo lo que posee. En el ejemplo, cada nodo es dueño del siguiente: soltar el primero libera la lista entera.
* Lo que devuelve una función y nadie guarda se libera al terminar la instrucción.
* Se usa con índices y campos, como `a[0]` y `x.clave`. `Direccion` y `p + 1` son de la memoria manual, porque ese puntero podría usarse después de que el bloque se libere.
* Un arreglo normal y un bloque de la memoria manual no pueden ser dueños de otro bloque, porque nada asegura cuándo terminan. Al revés sí se puede: un bloque con propiedad puede guardar un puntero a uno manual, que se sigue liberando con `Liberar`.

Un programa puede usar los dos tipos de memoria a la vez, pero cada bloque es siempre de uno solo.

<a id="memoria-prestamos"></a>

## **Préstamos**

Un **préstamo** deja usar un bloque sin quitárselo a su dueño. Sirve para pasarlo a una función o para recorrer una lista:

```clrs-es
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

AgregarNodo(lista, clave)
    actual = PrestarMutable(lista)

    mientras actual.siguiente != NULO
        actual = PrestarMutable(actual.siguiente)

    actual.siguiente = ReservarConPropiedad(Nodo)
    actual.siguiente.clave = clave
    actual.siguiente.siguiente = NULO

MostrarLista(lista)
    mientras lista != NULO
        escribir lista.clave
        lista = Prestar(lista.siguiente)

Principal()
    lista = ReservarConPropiedad(Nodo)
    lista.clave = 10
    lista.siguiente = NULO
    AgregarNodo(PrestarMutable(lista), 20)
    AgregarNodo(PrestarMutable(lista), 30)
    MostrarLista(Prestar(lista))
    lista.clave = 5
```

```text
10
20
30
```

| Función | Descripción | En Rust |
| ------- | ----------- | ------- |
| `Prestar(bloque)` | Un préstamo para leer. Puede haber varios a la vez. | `&` |
| `PrestarMutable(bloque)` | Un préstamo para leer y cambiar. Es el único mientras dura. | `&mut` |
| `FinalizarPrestamo(prestamo)` | Termina un préstamo antes que su variable. | Termina solo |

* Mientras un bloque está prestado para leer, nadie lo puede cambiar. Mientras está prestado para escribir, nadie más lo puede usar, tampoco su dueño. Con él se presta todo lo que posee.
* Un préstamo termina con su variable, cuando ella recibe otro valor o con `FinalizarPrestamo`.
* El dueño no puede terminar, transferirse ni recibir otro valor mientras algo suyo siga prestado. Por eso una función no puede devolver un préstamo de una variable suya, pero sí uno de lo que recibió prestado.
* Un préstamo sólo se guarda en una variable, no en un campo ni en un arreglo.
* `q = p` crea otro préstamo de lectura. Uno de escritura no se copia: `PrestarMutable(p)` lo presta a su vez, y mientras tanto `p` espera.

<a id="memoria-compartida"></a>

## **Propiedad compartida**

Un bloque **compartido** puede tener varios dueños, y se libera con el último. Una **referencia débil** apunta a él sin ser su dueña. Juntos permiten que dos bloques se señalen, como un padre y su hijo:

```clrs-es
incluir "clrs.lib.mem"

Persona
    edad: Entero32
    padre: Puntero
    hijo: Puntero

NuevaPersona(edad)
    p = ReservarCompartido(Persona)
    p.edad = edad
    p.padre = NULO
    p.hijo = NULO
    retornar p

Principal()
    padre = NuevaPersona(50)
    hijo = NuevaPersona(20)
    padre.hijo = Compartir(hijo)
    hijo.padre = ReferenciaDebil(padre)
    escribir hijo.padre.edad, padre.hijo.edad
    escribir "Dueños del hijo:", ContarReferencias(hijo)
    padre = NULO
    escribir "Dueños del hijo:", ContarReferencias(hijo)
    escribir "¿Existe su padre?", EstaVigente(hijo.padre)
```

```text
50 20
Dueños del hijo: 2
Dueños del hijo: 1
¿Existe su padre? FALSO
```

| Función | Descripción | En Rust |
| ------- | ----------- | ------- |
| `ReservarCompartido(tipo, cantidad)` | Reserva un bloque que puede tener varios dueños. Si no hay memoria, el programa se detiene. | `Rc` con `RefCell` |
| `Compartir(bloque)` | Añade un dueño. | `Rc::clone` |
| `ContarReferencias(bloque)` | Cuántos dueños tiene. Las referencias débiles no cuentan. | `Rc::strong_count` |
| `ReferenciaDebil(bloque)` | Apunta al bloque sin ser su dueña. | `Weak` |
| `EstaVigente(referencia)` | `VERDAD` si el bloque de una referencia débil todavía existe. | `upgrade` |

* Un dueño termina con su variable, cuando ella recibe otro valor o con `Liberar`, igual que el de un bloque con un solo dueño. También se guarda en los mismos sitios.
* Todos los dueños pueden leer y cambiar el bloque.
* `b = a` sigue siendo un error, para que cada dueño nuevo se vea: se elige entre `Compartir(a)`, `Transferir(a)` y `Prestar(a)`.
* Cada bloque compartido lleva sus propios préstamos. Prestar un nodo no impide cambiar el siguiente si es compartido, porque puede tener otros dueños.
* Una referencia débil se usa como un puntero, se copia con `=` y se guarda en cualquier sitio. Usarla cuando el bloque ya no existe es un error, y `EstaVigente` lo dice antes. `Compartir` también la acepta, y da otro dueño.
* Dos bloques que se poseen entre sí nunca se quedan sin dueños, y no se liberan. El programa lo avisa al terminar. En el ejemplo no ocurre porque el hijo no es dueño de su padre.
* `Clonar` crea otro bloque con un solo dueño, y añade uno a los compartidos que contiene. `Redimensionar` no los admite.

## **Qué memoria elegir**

| Si… | Usa | Se libera |
| --- | --- | --------- |
| Quieres decidir tú cuándo termina, o recorrerlo con punteros. | `Reservar` | Con `Liberar`. |
| Lo tiene un solo sitio, como cada nodo de una lista o de un árbol. | `ReservarConPropiedad` | Solo, cuando termina su dueño. |
| Lo necesitan varios sitios, como un nodo al que llegan dos listas. | `ReservarCompartido` | Solo, cuando termina el último. |
| Basta con señalar uno compartido sin retenerlo, como un hijo a su padre. | `ReferenciaDebil` | No depende de ella. |

Con propiedad no hace falta recordar `Liberar`; a cambio, el programa comprueba quién puede usar cada bloque.

## **Errores de memoria**

En C, estos errores pueden parecer que funcionan o hacer fallar el programa en otro sitio. Aquí se detienen donde ocurren:

* **Usar un bloque liberado**, aunque otro bloque ocupe ya su lugar.
* **Liberarlo dos veces.**
* **Salirse del bloque.**
* **Leer un elemento sin valor.** `Reservar` no pone ninguno; `ReservarEnCero`, sí.
* **Usar `NULO`** como si fuera un bloque o una estructura.
* **Usar un campo que la estructura no tiene.**
* **Usar `*` con algo que no es un puntero**, o medir y ordenar punteros de bloques distintos.
* **Dejar un bloque con dos dueños**, o usar una variable que ya transfirió el suyo.
* **Cambiar un bloque mientras está prestado**, o que su dueño termine antes que el préstamo.
* **Usar una referencia débil** a un bloque que ya no existe.

```text
«datos» apunta a un bloque que se liberó en la línea 7. Se había reservado en la línea 4.
```

El editor avisa de los que siempre ocurrirían, antes de ejecutar: usar un bloque después de liberarlo o transferirlo, copiar uno que tiene dueño, un índice fijo fuera del bloque, un valor que no cabe o una reserva que nadie guarda. Son avisos, no errores: el programa se puede ejecutar para ver qué pasa. Cuando hay una corrección, la bombilla del editor la escribe; por ejemplo, para `b = a` ofrece `Transferir(a)`, `Prestar(a)` y `Clonar(a)`.

Tras un punto, el editor sugiere los campos y los métodos de la estructura a la que apunta esa variable, y **Cambiar nombre** (<kbd>F2</kbd>) los renombra en todo el archivo. Los fragmentos `estructura`, `metodo`, `listaenlazada`, `listapropiedad`, `recorrerlista` y `recorrerprestada` escriben lo más habitual.

Al depurar, cada puntero dice a qué apunta, como `0x1010 → Nodo`, y se puede desplegar para ver lo que hay ahí y seguir por una lista nodo a nodo. Si ya no sirve, dice por qué: `0x1010 (liberado en la línea 7)`. También se ve quién es el dueño y qué está prestado. El apartado **Memoria** enseña los bytes en uso, el máximo y la lista de bloques, con la línea donde se reservó cada uno. Las condiciones de los puntos de interrupción admiten `p.clave == 5`, `*p > 3` o `MemoriaEnUso() > 100`.

En las [pruebas](#biblioteca-pruebas), cada caso empieza con la memoria vacía, y `AfirmarIgual` considera iguales dos punteros que apuntan al mismo sitio. `AfirmarIgual(0, MemoriaEnUso())` comprueba que no quedó nada sin liberar, también después de un error que atrapa `AfirmarError`.

Si el programa termina bien y quedan bloques sin liberar, lo avisa con la línea donde se reservó cada uno. No cambia el resultado del programa, y ocurre igual al exportarlo:

```text
⚠ Quedó memoria sin liberar: 1 bloque, 12 bytes.
  Línea 4: 1 bloque, 12 bytes
  «Liberar» libera un bloque cuando ya no se necesita.
```

<a id="memoria-costo"></a>

## **Cuánto cuesta**

El [análisis de costo](#analisis-costo) entiende los punteros, los campos y los métodos. Leer o escribir con un puntero cuesta lo mismo que hacerlo en un arreglo, y cada función cuesta según los elementos con los que trabaja:

| Función | Costo |
| ------- | ----- |
| `ReservarEnCero`, `CopiarMemoria`, `MoverMemoria`, `RellenarMemoria` | Θ(cantidad) |
| `CompararMemoria` | O(cantidad): termina en la primera diferencia. |
| `BuscarEnMemoria` | Θ(1) │ Θ(cantidad), según dónde esté el valor. |
| `Redimensionar` | O(cantidad): si el bloque crece donde está, no hay que copiarlo. |
| `Clonar` | Lo que mide el bloque, más lo que miden los que posee. |
| `Liberar` | Θ(1), más los bloques que posee. |
| Las demás | Θ(1) |

Un campo es una medida, como un parámetro, mientras nadie más pueda cambiarlo. Con esta lista, `Anteponer` es Θ(1) e `Imprimir`, Θ(este.cantidad):

```clrs-es
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Lista
    cabeza: Puntero
    cantidad: Entero32

Lista.Anteponer(clave)
    x = Reservar(Nodo)
    x.clave = clave
    x.siguiente = este.cabeza
    este.cabeza = x
    este.cantidad = este.cantidad + 1

Lista.Imprimir()
    x = este.cabeza

    para i = 1 hasta este.cantidad
        escribir x.clave
        x = x.siguiente

Lista.Buscar(clave)
    x = este.cabeza

    mientras x != NULO y x.clave != clave
        x = x.siguiente

    retornar x
```

`Buscar` queda **No determinado**, porque nada en el programa relaciona los nodos con `cantidad`. El informe lo dice en la línea del ciclo:

```text
El ciclo pasa de un nodo a otro con «x.siguiente», y el programa no dice cuántos hay.
```

* Si algo pudo cambiar un campo por otro camino, como un segundo puntero, `Direccion(v.cantidad)` o una función, el analizador ya no afirma nada de él, y dice de cuál depende el costo.
* Escribir con un puntero también cambia lo que se lee con los demás nombres del bloque. Después de `q = datos` y de llenar `q`, el analizador no supone que en `datos` siga lo que había.
* `p.Imprimir()` cuenta todos los métodos `Imprimir` que se pueden elegir. Si el programa dice a qué estructura lleva `p`, sólo el suyo.
* Liberar lo que reservó la propia función no añade nada: ya se contó al reservarlo. De un bloque que recibe y que posee otros no se sabe cuántos son, así que `lista.cabeza = NULO` queda **No determinado** si con ella se libera una lista entera.

<a id="memoria-ocupa"></a>

## **Cómo funciona por dentro**

La biblioteca es un **asignador de memoria dinámica con comprobación en tiempo de ejecución**, como `malloc` y `free` de C, pero hecho en JavaScript sobre `ArrayBuffer` y revisando cada acceso:

* **Al reservar**, busca el primer hueco donde cabe el bloque y apunta en una ficha dónde está, cuánto mide y quién es su dueño.
* **Al leer o escribir**, comprueba que el bloque siga existiendo, que el elemento esté dentro y que el valor sirva.
* **Al liberar**, el espacio vuelve a ser un hueco, se une a los de al lado y queda listo para otra reserva.

No es la memoria virtual del sistema operativo, ni un recolector de basura: nada se libera sin `Liberar` o sin que termine su dueño. Sus partes se explican en [Qué es y cómo funciona](docs/memory/library-3.0.md#qué-es-y-cómo-funciona).

## **Cuánta memoria ocupa**

En un arreglo normal cada número gasta 8 bytes, y cada fila o cada nodo es otro arreglo. Con esta biblioteca cada elemento ocupa lo que mide su tipo, y `Liberar` devuelve la memoria al sistema en ese momento. Estos programas hacen lo mismo de las dos formas:

| Programa | Con arreglos | Con la biblioteca | Después de liberar |
| -------- | -----------: | ----------------: | -----------------: |
| 5 000 000 de números pequeños, en `Natural8` | 261 MB | 57 MB | 54 MB |
| 1 000 000 de registros con tres campos | 196 MB | 61 MB | 54 MB |
| Ocho fases, cada una con 3 000 000 de números | 306 MB | 63 MB | 55 MB |
| Una lista enlazada de 1 000 000 de nodos | 172 MB | 96 MB | 55 MB |
| Un árbol de búsqueda con 200 000 claves | 92 MB | 66 MB | 58 MB |

Es lo que ocupa el programa entero, y uno que no hace nada ya necesita 44 MB. Para aprovecharlo:

* **Elige el tipo más pequeño que sirva.** Un `Natural8` ocupa 1 byte. Un `Real64` ocupa 8, igual que en un arreglo normal.
* **Libera en cuanto no lo necesites.** La siguiente reserva usa el mismo sitio: por eso las ocho fases ocupan lo que una.
* **Mejor un bloque con mil elementos que mil bloques con uno.** Cada bloque ocupa un múltiplo de 16 y gasta otros 24 bytes, que permiten explicar cualquier error.
* **Guarda muchos punteros en un bloque de `Puntero`,** donde cada uno ocupa 8 bytes. En un arreglo normal gasta unos 90.

Cada acceso se comprueba, así que un programa que usa mucho la memoria puede tardar más que con arreglos. Con pocos datos no se nota ninguna de las dos cosas.

## **Ejemplo funcional de código**

Una pila que duplica su capacidad cuando se llena. Reúne una estructura con sus métodos, un bloque que crece y la memoria que se devuelve al terminar.

```clrs-es
incluir "clrs.lib.mem"

// Una pila que duplica su capacidad cuando se llena.
Pila
    datos: Puntero
    cantidad: Entero32
    capacidad: Entero32

CrearPila(capacidad)
    pila = Reservar(Pila)
    pila.datos = Reservar(Entero32, capacidad)
    pila.cantidad = 0
    pila.capacidad = capacidad
    retornar pila

Pila.EstaVacia()
    retornar este.cantidad == 0

Pila.Apilar(valor)
    si este.cantidad == este.capacidad
        este.capacidad = este.capacidad * 2
        este.datos = Redimensionar(este.datos, este.capacidad)

    este.datos[este.cantidad] = valor
    este.cantidad = este.cantidad + 1

Pila.Desapilar()
    este.cantidad = este.cantidad - 1
    retornar este.datos[este.cantidad]

Pila.Destruir()
    Liberar(este.datos)
    Liberar(este)

Principal()
    pila = CrearPila(2)

    para i = 1 hasta 5
        pila.Apilar(i * 10)

    escribir "Capacidad:", pila.capacidad

    mientras no pila.EstaVacia()
        escribir pila.Desapilar()

    pila.Destruir()
    escribir "Bytes en uso:", MemoriaEnUso()
```

```text
Capacidad: 8
50
40
30
20
10
Bytes en uso: 0
```

---

<a id="analisis-algoritmico"></a>

# **📊 Análisis algorítmico**

CLRS Kit Español incluye herramientas para estudiar el comportamiento teórico de un algoritmo directamente desde el código fuente.

El análisis se divide en dos partes:

1. **Análisis de costo:** muestra cómo se construye la función de costo a partir de las instrucciones.
2. **Análisis de complejidad:** simplifica ese costo y determina, cuando es posible, su orden de crecimiento asintótico.

---

<a id="analisis-costo"></a>

# **🧮 Análisis de costo**

El análisis de costo permite observar cuánto trabajo aporta cada parte de un algoritmo.

Las expresiones se generan automáticamente a partir del Árbol de Sintaxis Abstracta (AST).

| Funcionalidad              | Descripción                                                       |
| -------------------------- | ----------------------------------------------------------------- |
| **Costo por instrucción**  | Muestra la expresión de costo asociada a una línea de código.     |
| **Costo de ciclos**        | Calcula el número de iteraciones cuando puede determinarse.       |
| **Costo de condicionales** | Representa el trabajo producido por las diferentes ramas.         |
| **Costo entre funciones**  | Propaga el costo de funciones llamadas desde otras funciones.     |
| **Mejor │ peor**           | Si el costo de una línea depende de la entrada, muestra ambos.    |
| **Explicación al pasar**   | Al pasar el cursor sobre un costo se explica su origen.           |
| **Mostrar/Ocultar**        | Permite activar o esconder las expresiones de costo en el editor. |

Por ejemplo:

```clrs-es
incluir "clrs.lib.std"

Sumar(A[])
    total = 0

    para i = 0 hasta Longitud(A) - 1
        total = total + A[i]

    retornar total
```

El analizador puede reconocer que el cuerpo del ciclo se ejecuta aproximadamente `n` veces y construir una función de costo a partir de sus instrucciones.

## **Lectura del costo en línea**

El costo en línea está oculto al abrir VS Code. Para verlo, usa **Paleta de comandos → `Mostrar/ocultar costo algorítmico`**.

Junto a cada línea aparece su costo:

- **Funciones y estructuras de control** (`si`, `sino si`, `sino`, `para`, `mientras`): el orden de crecimiento de su mejor y su peor ejecución, `mejor │ peor`, o uno solo si coinciden.
- **Instrucciones simples:** su costo operacional (`c`, `2c`).
- **Llamadas a funciones:** su expresión de costo.

```text
Insercion(A[])                          ⟶ Θ(n) │ Θ(n^2)
    para j = 1 hasta Longitud(A) - 1        ⟶ Θ(n) │ Θ(n^2)
        clave = A[j]                    ⟶ c
        i = j - 1                       ⟶ c
        mientras i >= 0 y A[i] > clave  ⟶ Θ(1) │ Θ(j)
            A[i + 1] = A[i]             ⟶ c
            i = i - 1                   ⟶ c
        A[i + 1] = clave                ⟶ c
    retornar A                          ⟶ c

Fib(n)                                  ⟶ Θ(1.618034^n)
    si n <= 1                           ⟶ Θ(1)
        retornar n                      ⟶ c
    retornar Fib(n - 1) + Fib(n - 2)    ⟶ c + TFib(n - 1) + TFib(n - 2)
```

- `Ω` u `O` en lugar de `Θ` indican que sólo se demostró un piso o un techo.
- Las condiciones de un resultado condicionado aparecen entre corchetes: `Θ(log k) [k > 1]`.
- `?` seguido de un código breve indica un costo que no pudo determinarse (por ejemplo, `? ITERATION_BOUND_MUTATED`).
- `⟨Particion⟩` es el valor que devolvió una llamada a `Particion`, y `⟨i⟩`, el de la variable `i` al salir de un ciclo. Si en la fórmula hay más de uno, cada uno lleva su línea: `⟨Aleatorio⟩_4` y `⟨Aleatorio⟩_5` no tienen por qué ser el mismo número.
- `i'` numera las vueltas del ciclo de `i`, desde 0, cuando el índice no avanza de uno en uno.
- `⌊x⌋` y `⌈x⌉` redondean `x` hacia abajo y hacia arriba.
- En una función recursiva, el `n` del orden es la medida de la recursión: lo que falta del arreglo (`Longitud(A) - i`), el tamaño del intervalo (`r - p + 1`) o el parámetro que disminuye. El hover lo indica.

Al pasar el cursor sobre un costo se explica de dónde sale:

- la función de costo completa;
- las entradas testigo que realizan el mejor y el peor caso;
- en un ciclo que depende de los datos, su costo con `t_j`, el número de vueltas en cada iteración del ciclo `para j` que lo contiene, como en CLRS;
- la regla que decidió la cota;
- los órdenes de las funciones llamadas;
- las condiciones;
- el motivo de lo que no se pudo determinar.

## **Iteraciones**

El analizador intenta determinar cuántas veces se ejecuta cada ciclo.

### **Ciclos `para`**

Reconoce recorridos ascendentes y descendentes, con o sin paso:

```clrs-es
para i = 0 hasta n - 1
    escribir i
```

```clrs-es
para i = n bajahasta 1
    escribir i
```

Con `paso k`, el ciclo da ⌊(b − a)/k⌋ + 1 vueltas, o ninguna si el rango está vacío. El lenguaje garantiza que el paso es mayor que cero, así que el analizador lo usa aunque `k` sea un parámetro:

| Ciclo | Orden |
|-------|-------|
| `para i = 1 hasta n paso 2` | Θ(n) |
| `para i = 1 hasta n paso k` | Θ(n k^-1 + 1), es decir, Θ(n/k + 1) |
| `para i = 1 hasta n paso i` | Θ(log n): el índice se duplica |
| `para j = 1 hasta n paso i`, dentro de `para i = 1 hasta n` | Θ(n log n): suma armónica |

El informe explica que el índice avanza de `k` en `k`. Si el cuerpo cambia el paso, el analizador no lo trata como constante.

### **Ciclos `mientras`**

También reconoce progresiones sencillas.

#### **Crecimiento aditivo**

```clrs-es
i = 0

mientras i < n
    i = i + 1
```

El número de iteraciones crece linealmente con `n`.

#### **Reducción multiplicativa**

```clrs-es
i = n

mientras i > 1
    i = i / 2
```

El número de iteraciones crece logarítmicamente.

#### **Varias condiciones o caminos**

También reconoce ciclos cuya guarda combina condiciones (`mientras i < n y A[i] != x`) o cuyos caminos actualizan variables distintas, siempre que cada vuelta acerque una medida a su límite: búsquedas binarias, dos punteros, la mezcla de dos arreglos ordenados o el hundimiento en un montículo.

En una búsqueda en anchura, el final de la cola crece dentro del ciclo, pero sólo al marcar un vértice como visitado por primera vez. Por eso cada vértice entra a la cola una sola vez y el ciclo da a lo sumo `n + 1` vueltas.

#### **Redondeos**

También se reconocen algunas transformaciones equivalentes:

```clrs-es
incluir "clrs.lib.std"

Reducir(i)
    mientras i > 0
        i = Piso(i / 2)
```

```clrs-es
incluir "clrs.lib.std"

Reducir(i)
    mientras i > 0
        i = Redondear(i / 2)
```

`Piso` y `Redondear` producen números enteros, y el analizador lo tiene en cuenta. Con `Piso` la variable llega exactamente a 0, así que este ciclo termina en un número logarítmico de pasos:

```clrs-es
incluir "clrs.lib.std"

Digitos(n)
    mientras n > 0
        n = Piso(n / 10)
```

En cambio, `Redondear(1 / 2)` vale 1: con la guarda `i > 0` y la actualización `i = Redondear(i / 2)`, la variable se queda en 1 y el ciclo no termina. El analizador lo detecta e indica el valor en el que se queda. Sin redondeo, `i = i / 2` nunca alcanza 0, por lo que un ciclo `mientras i > 0` queda como **No determinado**. Si quieres trabajar con enteros, usa `Piso`.

## **Cuando el costo no puede determinarse**

El analizador utiliza un criterio conservador.

Si no puede demostrar cuántas veces se ejecuta una estructura, la cantidad se conserva como desconocida:

```text
?
```

Esto puede ocurrir, por ejemplo, cuando:

* el límite cambia dentro del ciclo;
* la actualización depende de una condición;
* el paso no puede determinarse;
* no puede demostrarse la terminación;
* se recorre una lista o un árbol con [punteros](#memoria-costo) y el programa no dice cuántos nodos tiene;
* intervienen funciones cuyo efecto no puede analizarse.

El analizador evita asumir automáticamente que un ciclo realiza `n` iteraciones cuando no existe evidencia suficiente.

<a id="llamadas-entre-funciones"></a>

## **Llamadas entre funciones**

El costo puede propagarse entre funciones propias del programa.

```clrs-es
Procesar(A[])
    OrdenarRapido(A)
    retornar A
```

El análisis conserva:

* la función llamada;
* los parámetros utilizados;
* los argumentos reales;
* el costo transferido entre funciones.

Los parámetros que no participan en la complejidad no afectan innecesariamente el resultado.

Si el mejor o el peor caso de la función llamada sólo tiene una cota (O u Ω), quien la llama la hereda, salvo que su propio trabajo decida el orden.

Los casos extremos de una función se trasladan a quien la llama si recibe sus datos sin cambios. Si antes los modificó, puede que ese caso ya no se dé. Por ejemplo, después de `A[0] = x`, una búsqueda de `x` en `A` termina enseguida: el analizador muestra O(n) en lugar de Θ(n). También cuentan los cambios hechos con otro nombre del mismo arreglo, como después de `B = A` o de `fila = M[0]`.

Las funciones de los [archivos incluidos](#inclusion-archivos) también se analizan, así que una llamada a una de ellas tiene su costo real. El costo en línea sólo aparece junto al código del archivo abierto.

---

<a id="analisis-complejidad"></a>

# **📈 Análisis de complejidad**

El análisis de complejidad utiliza las expresiones de costo para estudiar cómo crece el trabajo del algoritmo conforme aumenta el tamaño de la entrada.

El informe puede analizar cada función de manera independiente.

| Funcionalidad           | Descripción                                                      |
| ----------------------- | ---------------------------------------------------------------- |
| **Informe por función** | Muestra el costo, su simplificación y la conclusión asintótica.  |
| **Mejor caso**          | Analiza el escenario de menor trabajo cuando puede determinarse. |
| **Peor caso**           | Analiza el escenario de mayor trabajo cuando puede determinarse. |
| **CodeLens**            | Muestra `Ver análisis de complejidad` sobre las funciones.       |
| **Ir**                  | Permite regresar directamente a la declaración analizada.        |
| **PDF**                 | Exporta el informe de la función como documento PDF.             |
| **Verificación**        | Explica qué evidencia respalda la conclusión obtenida.           |
| **Entrada testigo**     | Nombra la entrada que realiza cada caso, si existe una concreta. |
| **Regla**               | Indica qué razonamiento decidió la cota (teorema maestro, etc.). |
| **Cota disponible**     | Sin Θ, muestra entre qué Ω y qué O queda el escenario.           |

## **Interpretación de los resultados**

El informe distingue diferentes tipos de conclusiones.

| Resultado                         | Significado                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| **Θ(f(n))**                       | Se determinó una cota ajustada para el crecimiento.                                   |
| **O(f(n))**                       | Se determinó una cota superior.                                                       |
| **Ω(f(n))**                       | Se determinó una cota inferior.                                                       |
| **Bajo condiciones**              | El resultado depende de ciertas hipótesis sobre la entrada o el algoritmo.            |
| **Cota estructural conservadora** | La conclusión se obtiene únicamente a partir de la estructura demostrable del código. |
| **No determinado**                | No existe evidencia suficiente para justificar una complejidad.                       |

Cuando el resultado no puede justificarse, la interfaz muestra:

```text
No determinado
```

## **Simplificación asintótica**

El clasificador puede:

* eliminar constantes;
* ignorar coeficientes constantes;
* combinar productos;
* reconocer ciclos anidados;
* seleccionar términos dominantes;
* conservar diferentes variables cuando existen varias medidas de entrada.

Por ejemplo:

```text
3n² + 5n + 8
```

se clasifica como:

```text
O(n²)
```

## **Complejidad multivariable**

Cuando un algoritmo depende de varias entradas independientes, el análisis puede conservar diferentes variables.

Por ejemplo:

```clrs-es
Procesar(A[], B[])
```

puede producir una clasificación como:

```text
O(n + m)
```

donde `n` representa el tamaño de `A` y `m` el tamaño de `B`.

## **Complejidades reconocidas**

El analizador se mide con un catálogo de 83 algoritmos de CLRS y de los cursos. Obtiene Θ correcto en el mejor y el peor caso en 77 de ellos y no hace ninguna afirmación falsa; los demás reciben la mejor cota que puede demostrar.

| Familia | Ejemplos | Mejor caso │ peor caso |
| ------- | -------- | ---------------------- |
| **Recorridos** | suma, máximo, sumas de prefijos, Horner, Kadane, dos punteros | Θ(n) |
| **Búsquedas** | lineal, con centinela, en escalera | Θ(1) │ Θ(n) |
| | binaria, iterativa o recursiva | Θ(1) │ Θ(log n) |
| **Ordenamientos cuadráticos** | inserción | Θ(n) │ Θ(n²) |
| | inserción recursiva | Θ(n) │ O(n²) |
| | selección, burbuja | Θ(n²) |
| **Divide y vencerás** | ordenamiento por mezcla | Θ(n log n) |
| | Karatsuba, Strassen | Θ(n^1.58), Θ(n^2.81) |
| | quicksort | Ω(n log n) │ O(n²) |
| **Montículos** | hundimiento iterativo o recursivo | Θ(1) │ O(log n) |
| | ordenamiento por montículo | Θ(n) │ O(n log n) |
| **Ciclos anidados** | triangulares, tríos ordenados, matrices, Floyd–Warshall | Θ(n²), Θ(n³) |
| **Programación dinámica** | subsecuencia común más larga | Θ(n·m) |
| **Logarítmicos** | mitades, duplicaciones, dígitos, potencia rápida | Θ(log n) |
| | cuadrados repetidos, raíz recursiva | Θ(log log n) |
| | raíz entera | Θ(√n) |
| **Sumatorias** | serie armónica | Θ(n log n) |
| | criba de Eratóstenes | Θ(n log log n) |
| **Recursión** | factorial, suma recursiva por índice | Θ(n) |
| | búsqueda y palíndromo recursivos por índice | Θ(1) │ Θ(n) |
| | Hanói, subconjuntos, Fibonacci | Θ(2ⁿ), Θ(φⁿ) |
| | Euclides, iterativo o recursivo | Θ(1) │ Θ(log b) |
| | `n` llamadas por nivel | Θ(n!) |
| | permutaciones | Θ(n·n!) |
| **Grafos** | búsqueda en anchura sobre matriz de adyacencia | Θ(n) │ Θ(n²) |

Quedan sin determinar el peor caso de la burbuja con bandera (acotar las pasadas es un argumento de corrección) y el de la mochila 0/1 (el programa no exige pesos no negativos; con uno negativo se detiene, pero el analizador todavía no usa esa garantía). La documentación técnica lista los casos abiertos con su motivo.

## **Sumatorias y ciclos dependientes**

El analizador también puede reconocer algunas sumatorias cuyo número de iteraciones depende del índice.

Por ejemplo:

```clrs-es
para i = 1 hasta n
    para j = 1 hasta n / i
        escribir j
```

La suma:

```text
n/1 + n/2 + n/3 + ... + n/n
```

puede clasificarse como:

```text
O(n log n)
```

Cuando la forma de la sumatoria no puede demostrarse de manera segura, el resultado permanece como **No determinado**.

## **Funciones recursivas**

Las funciones recursivas se estudian mediante sus relaciones de recurrencia.

El analizador puede reconocer reducciones como:

```text
T(n - 1)
T(n / 2)
2T(n / 2)
T(√n)
```

y algunas estructuras más complejas.

Para demostrar que una recursión termina, busca una medida que disminuya en cada llamada:

* un parámetro (`n - 1`, `Piso(n / 2)`);
* el tamaño de un intervalo (`r - p + 1` en la búsqueda binaria recursiva);
* lo que falta de un arreglo (`Longitud(A) - i` en `F(A, i + 1)`);
* un índice que al menos se duplica hasta una cota (el hundimiento recursivo en un montículo).

Con el rango del valor que devuelve `Particion` también demuestra que quicksort termina.

El mejor y el peor caso de una recursión se demuestran con una entrada que lo sea en todos sus niveles. Si cada nivel recibe un dato distinto, como en `F(n - 1, FALSO)`, el analizador muestra la cota que vale para todos.

Según el caso, puede utilizar métodos como:

| Método                     | Uso principal                                           |
| -------------------------- | ------------------------------------------------------- |
| **Sustitución**            | Reducciones aditivas sencillas                          |
| **Teorema Maestro**        | Subproblemas del mismo tamaño                           |
| **Akra–Bazzi**             | Algunas particiones desiguales                          |
| **Raíces características** | Algunas recurrencias ramificadas                        |
| **Productos factoriales**  | Recurrencias donde el número de llamadas depende de `n` |
| **Pivote libre**           | Particiones que dependen de los datos, como quicksort   |
| **Teorema de Lamé**        | El algoritmo de Euclides                                |

Ejemplos que pueden reconocerse:

```text
T(n) = T(n - 1) + O(1)
```

```text
T(n) = 2T(n / 2) + O(n)
```

```text
T(n) = T(√n) + O(1)
```

En el último caso puede obtenerse:

```text
O(log log n)
```

cuando las condiciones necesarias pueden demostrarse.

### **Recursión mutua**

El analizador también estudia grupos de funciones que se llaman entre sí.

```clrs-es
A(n)
    B(n - 1)

B(n)
    A(n - 1)
```

Estas relaciones se analizan mediante el grafo de llamadas.

Si el sistema no puede demostrar una reducción válida, un caso base o una familia de recurrencia soportada, el resultado permanece como:

```text
No determinado
```

<a id="informe-complejidad"></a>

## **Informe de complejidad**

El botón **Complejidad algorítmica** de la barra superior del editor abre una vista dedicada al análisis de las funciones del documento.

A la izquierda están las funciones; **Buscar función** encuentra una por su nombre, sus parámetros o su archivo. A la derecha se muestra la que elijas. Si el programa todavía no tiene funciones, la vista explica cómo empezar.

Cada función puede mostrar:

1. **Función de costo**
2. **Simplificación algebraica**
3. **Conclusión asintótica**
4. **Verificación del resultado**

Las expresiones matemáticas se muestran mediante KaTeX.

Cada caso lleva una gráfica de su orden de crecimiento. Si el orden tiene varias medidas, todas crecen a la vez: `Θ(n m)` se dibuja como `n²`.

Cuando intervienen varias funciones, el informe puede mostrar también la cadena de llamadas utilizada para obtener el resultado.

```text
Principal
   ↓
OrdenarRapido
   ↓
Particionar
```

Desde el informe es posible regresar a la declaración correspondiente mediante **Ir**.

Si el programa incluye otros archivos, el informe también presenta sus funciones e indica en qué archivo está cada una. **Ir** abre ese archivo.

### **Exportar el informe en PDF**

El botón **PDF**, junto a **Ir**, guarda el informe de la función elegida como documento PDF. Selecciona la ubicación y el nombre del archivo en el diálogo.

El documento tiene un formato propio de CLRS Kit Español, en tamaño A4:

* encabezado en cada página, con el icono y el nombre de la extensión y el nombre del archivo;
* datos del informe: programa, función, líneas, estado y fecha;
* notación asintótica del mejor y del peor caso, cada una con su gráfica de crecimiento;
* código de la función, con números de línea y colores;
* cada escenario desglosado: verificación del resultado, recurrencia, simplificación y propagación entre funciones;
* supuestos, evidencia y grafo de llamadas.

El texto del PDF se puede seleccionar y buscar. En un espacio de trabajo restringido, la exportación requiere confianza.

## **Mejor y peor caso**

Cuando la estructura del algoritmo permite distinguir diferentes comportamientos, el informe presenta por separado:

```text
Mejor caso
```

y

```text
Peor caso
```

Cada resultado indica además si se trata de:

* una cota ajustada;
* una cota superior o inferior;
* un resultado condicionado;
* una cota conservadora;
* un resultado no determinado.

El analizador presenta una cota ajustada (Θ) en estas situaciones:

* **Ramas del mismo orden:** las ramas de un `si` tienen el mismo orden de crecimiento y ninguna sale con `retornar`. Por ejemplo, en el ordenamiento por selección cada comparación cuesta lo mismo tome la rama que tome, así que el algoritmo es Θ(n²) en ambos casos.
* **Ciclos con número de iteraciones exacto:** un ciclo que puede terminar antes con `retornar` sólo admite una cota superior, porque podría hacer menos vueltas.
* **El mejor caso encierra al peor:** el peor caso nunca es menor que el mejor. Si el mejor caso es Θ(f) y el peor es O(f), el peor también es Θ(f). Así se demuestra, por ejemplo, que las torres de Hanói son Θ(2ⁿ): para entradas grandes la recursión es inevitable.
* **Entradas testigo:** el analizador prueba entradas concretas, como un arreglo con todos sus elementos iguales y un valor buscado igual o distinto a ellos, y calcula cuánto cuestan. Por ejemplo, en la búsqueda lineal, si el valor buscado está en la primera posición el algoritmo termina enseguida (mejor caso Θ(1)), y si no está recorre todo el arreglo (peor caso Θ(n)). En el ordenamiento por inserción, con un arreglo de elementos iguales el ciclo interno no se ejecuta, lo que da el mejor caso Θ(n).

Cuando no puede demostrar Θ, el informe muestra entre qué Ω y qué O queda el escenario. Por ejemplo, el mejor caso de quicksort queda entre Ω(n log n) y O(n²).

El mejor caso sólo elige una rama del `si` cuando alguna entrada puede tomarla. Si la condición depende de valores que calcula el propio algoritmo, el mejor caso se presenta como una cota inferior (Ω).

## **Alcance del análisis**

El análisis es deliberadamente conservador.

Una complejidad sólo se presenta cuando existe evidencia suficiente para justificarla. Algunos algoritmos, ciclos o recurrencias pueden permanecer como **No determinado** si su comportamiento no puede demostrarse automáticamente.

El análisis automático no sustituye el razonamiento manual. Su objetivo es proporcionar una referencia visual y ayudar a comprender cómo el código se relaciona con su función de costo y su crecimiento asintótico.

---

<a id="diagramas-flujo"></a>

# **🗺️ Generador de diagramas de flujo**

El generador de diagramas de flujo convierte automáticamente el código CLRS en una representación visual del flujo del programa.

El diagrama se abre dentro de Visual Studio Code y permanece sincronizado con el archivo mientras trabajas.

## **Abrir el diagrama**

Puedes abrirlo desde:

* el botón **Diagrama de flujo** de la barra superior del editor;
* **Paleta de comandos → `Mostrar diagrama de flujo`**

El diagrama aparecerá en un panel junto al editor.

## **Sincronización con el código**

El diagrama se actualiza automáticamente cuando modificas el archivo.

También se sincroniza con la posición del cursor:

* La instrucción actual se resalta en el diagrama.
* Al seleccionar un nodo, el editor puede llevarte a su línea correspondiente.
* No es necesario regenerar manualmente el diagrama después de cada cambio.

Esto permite utilizar el diagrama como una representación visual del código mientras programas.

## **Editar el código desde el diagrama**

Las figuras y algunas flechas del diagrama pueden seleccionarse para modificar el código de una forma visual.

Al seleccionar una figura puedes:

* cambiar sus valores o expresiones, sin tocar el resto de la línea ni sus comentarios;
* utilizar **Ir** para abrir su línea en el editor;
* eliminar la instrucción o el bloque que representa.

Al seleccionar una flecha compatible puedes insertar una nueva asignación, entrada, salida, decisión, ciclo, retorno o llamada a función en ese punto del flujo. Al editar una llamada, el diagrama sugiere las funciones que el archivo puede usar: las propias, las de los archivos incluidos y las de las bibliotecas incluidas.

Una decisión o un ciclo nuevos llevan ya una instrucción provisional, como `escribir "Pendiente"`, que puedes cambiar, o eliminar cuando agregues la tuya.

Si el archivo usa la [biblioteca de memoria](#biblioteca-memoria), cada estructura es una figura con su nombre, sus campos y sus métodos. El botón **Crear un tipo de dato / estructura** agrega una. En su formulario también eliges qué funciones son métodos suyos: `CumplirAnios(persona)` pasa a ser `Persona.CumplirAnios()`, y sus llamadas cambian con ella. Antes de aceptar se ve cómo quedará cada firma y qué llamadas habrá que cambiar a mano.

El botón **Crear subproceso** permite agregar una función nueva al documento completo. Antes de aplicar cada cambio se comprueba que el código resultante continúe siendo válido, y las ediciones pueden deshacerse normalmente desde Visual Studio Code.

<a id="diagrama-inclusiones"></a>

## **Inclusiones en el diagrama**

Si el programa [incluye otros archivos](#inclusion-archivos), el diagrama muestra sólo el archivo abierto. Las llamadas a funciones de otros archivos aparecen como cualquier llamada y pueden editarse, pero esas funciones no se dibujan.

El panel **Inclusiones**, a la izquierda, lista las bibliotecas y los archivos de la cabecera. Desde él puedes:

* agregar una biblioteca o un archivo con **`+`**; la línea se escribe automáticamente en la cabecera, con la ruta relativa si es un archivo;
* quitar una biblioteca o un archivo de la cabecera, sin borrar el archivo del disco;
* ver el diagrama de un archivo incluido al seleccionar su nombre.

Al abrir un archivo incluido aparece arriba la ruta recorrida, por ejemplo `programa.clrs › figuras.clrs`. Selecciona un nombre anterior para volver a él.

El panel señala las bibliotecas y los archivos que no existen, y los archivos con errores. Puede ocultarse con el botón de flechas (**«**) y, si sólo hay bibliotecas, empieza oculto.

## **Diagramar sólo una parte del código**

Si seleccionas un fragmento antes de abrir el generador, se crea un diagrama únicamente para esa selección.

Esto resulta útil para estudiar:

* una función;
* un ciclo;
* un condicional;
* una sección concreta de un programa grande.

El contenido seleccionado permanece como ámbito del diagrama durante esa sesión.

También puedes editar el código desde este diagrama. Para insertar o eliminar, selecciona líneas completas; basta con empezar en su primera letra.

## **Elementos compatibles**

El generador reconoce las principales estructuras de CLRS.

| Elemento             | Soporte |
| -------------------- | :-----: |
| `Principal`          |    ✅    |
| Funciones            |    ✅    |
| Llamadas a funciones |    ✅    |
| Asignaciones         |    ✅    |
| `leer`               |    ✅    |
| `escribir`           |    ✅    |
| `si`                 |    ✅    |
| `sino si`            |    ✅    |
| `sino`               |    ✅    |
| `mientras`           |    ✅    |
| `para`               |    ✅    |
| `retornar`           |    ✅    |

Las funciones se muestran como **subgrafos independientes**, facilitando la lectura de programas con varias funciones.

## **Apariencia**

El diagrama puede adaptarse visualmente desde su barra de herramientas.

El tema predeterminado es **VS Code**, por lo que utiliza los colores del tema activo del editor.

Esto permite que el diagrama se adapte automáticamente a:

* temas claros;
* temas oscuros;
* temas de alto contraste.

También están disponibles otros estilos:

| Tema    |
| ------- |
| VS Code |
| Clásico |
| Moderno |
| Pastel  |
| Sobrio  |
| Oscuro  |

Los cambios se aplican inmediatamente.

### **Dirección del flujo**

Puedes cambiar la orientación del diagrama.

| Dirección      | Descripción                  |
| -------------- | ---------------------------- |
| **Vertical**   | Flujo de arriba hacia abajo  |
| **Horizontal** | Flujo de izquierda a derecha |

La orientación se aplica tanto al flujo principal como a las funciones.

## **Navegación**

El diagrama puede explorarse de forma interactiva.

Entre las acciones disponibles se encuentran:

* acercar y alejar con zoom;
* desplazar el diagrama;
* ajustar todo el contenido al panel;
* centrar el nodo actual;
* abrir una instrucción directamente en el editor;
* navegar entre nodos mediante teclado;
* consultar la línea y columna de una instrucción.

Esto facilita trabajar con diagramas grandes sin perder la referencia del código original.

### **Buscar nodos**

El campo **Buscar nodo…** permite localizar contenido dentro del diagrama.

La búsqueda puede encontrar:

* texto de instrucciones;
* identificadores;
* tipos de nodo;
* referencias.

No distingue entre mayúsculas, minúsculas o tildes.

Controles disponibles:

| Acción              | Control               |
| ------------------- | --------------------- |
| Siguiente resultado | `Enter` o `↓`         |
| Resultado anterior  | `Mayús + Enter` o `↑` |

Las coincidencias se resaltan y la coincidencia activa se centra automáticamente.

### **Mostrar sólo una parte del flujo**

La opción **Flujo visible** permite seleccionar qué parte del programa quieres visualizar.

Puedes mostrar:

* todo el programa;
* flujo principal;
* flujo global;
* una función concreta.

Cuando una función se muestra de forma aislada, la sincronización con el código sigue funcionando.

Si exportas el diagrama en ese momento, sólo se exportará el flujo visible.

### **Minimapa**

El minimapa muestra una vista general del diagrama.

Permite:

* conocer qué parte del diagrama estás observando;
* seguir el zoom y desplazamiento;
* moverte rápidamente haciendo clic en otra zona.

Puede mostrarse u ocultarse desde la barra de herramientas.

## **Visualización de la ejecución**

El diagrama también puede mostrar el recorrido real de un programa mientras se ejecuta.

Con el diagrama abierto, utiliza:

* **`Ejecutar código CLRS`**

La ejecución continúa realizándose normalmente en la terminal integrada.

Por lo tanto, características como:

* `leer`;
* `escribir`;
* errores de ejecución;

mantienen su comportamiento habitual.

### **Durante la ejecución**

El diagrama muestra visualmente el recorrido realizado por el programa.

| Estado                 | Comportamiento                          |
| ---------------------- | --------------------------------------- |
| **Nodo actual**        | Se resalta y se centra automáticamente  |
| **Nodos visitados**    | Permanecen señalados                    |
| **Ejecución correcta** | Se muestra como finalización correcta   |
| **Error**              | Se identifica el último nodo alcanzado  |
| **Interrupción**       | La ejecución se marca como interrumpida |

Esto permite observar el algoritmo como una secuencia de pasos reales.

### **Revisar la traza**

Después o durante la ejecución puedes revisar el recorrido mediante los controles inferiores. A la izquierda se ejecuta o se detiene el programa y se ve su estado; en el centro se recorren sus pasos, y a la derecha están el paso actual y la velocidad.

Entre las acciones disponibles se encuentran:

* ir al primer paso;
* paso anterior;
* reproducir;
* pausar;
* paso siguiente;
* regresar al paso más reciente.

La reproducción admite diferentes velocidades:

```text
0.1×
0.5×
1×
2×
```

Debajo de los controles, un mensaje indica qué hace el programa en cada paso, por ejemplo **Asignando total = 0**, **Evaluando si total > 5** o **Llamando a Doble(2)**.

Cuando estás situado en el paso más reciente, los nuevos eventos pueden seguirse en vivo.

En un archivo de pruebas, la barra tiene además una lista para [ver cada prueba por separado](#biblioteca-pruebas).

Mientras se ejecuta una función de un archivo incluido, sus pasos también se cuentan. La llamada permanece resaltada y la barra indica el archivo, por ejemplo **Ejecutando figuras.clrs**.

### **La traza corresponde al código ejecutado**

La traza pertenece exactamente a la versión del archivo que fue ejecutada.

Si modificas el código después de la ejecución, la traza anterior se descarta para evitar mostrar pasos que ya no corresponden con el nuevo programa.

El diagrama y el depurador funcionan de manera independiente: al depurar un programa, el diagrama no muestra sus pasos.

### **Límite de la traza**

Por seguridad, el panel conserva como máximo:

```text
100 000 pasos
```

Si el programa supera esta cantidad, la ejecución continúa normalmente, y debajo de los controles un aviso dice cómo siguió: **Se muestran los primeros 100,000 pasos; el programa siguió hasta terminar.**

Cada prueba de un archivo `.prueba.clrs` conserva hasta 10 000 pasos, porque un archivo puede tener muchas.

## **Exportar el diagrama**

Los diagramas pueden exportarse como archivos **SVG**.

Utiliza el botón **Exportar diagrama de flujo** de la barra del diagramador, junto al de guardar.

Después selecciona la ubicación y el nombre del archivo.

El formato SVG puede ampliarse sin perder calidad.

Las figuras y los campos de edición usan la fuente, el tamaño y el grosor que tengas configurados para el código en VS Code (`editor.fontFamily`, `editor.fontSize` y `editor.fontWeight`). Si los cambias, el diagrama vuelve a dibujarse con el tamaño que necesita cada texto.

Es especialmente útil para:

* documentación;
* reportes;
* presentaciones;
* tareas;
* proyectos académicos.

### **Exportación de vistas parciales**

Si estás visualizando únicamente una función o un flujo específico, la exportación genera solamente esa parte del diagrama.

Esto permite crear diagramas individuales de funciones sin tener que modificar el código fuente.

## **Consideraciones**

* Los diagramas se generan a partir del **Árbol de Sintaxis Abstracta (AST)** del programa.
* El código debe ser sintácticamente válido para poder generar el diagrama.
* Las funciones se organizan automáticamente como subgrafos.
* La vista se mantiene sincronizada con el documento mientras trabajas.
* El diagrama de ejecución normal y el depurador funcionan de forma independiente.
* Si el código cambia, las trazas antiguas se descartan para evitar mostrar información incorrecta.

## **Uso práctico**

El generador puede utilizarse principalmente para tres tareas:

| Uso            | Para qué sirve                                     |
| -------------- | -------------------------------------------------- |
| **Comprender** | Visualizar cómo se organiza el flujo del algoritmo |
| **Revisar**    | Seguir condiciones, ciclos, funciones y llamadas   |
| **Documentar** | Exportar diagramas para reportes o proyectos       |

El objetivo del generador no es sustituir la lectura del código, sino **hacer visible su estructura y su ejecución** de una forma más fácil de seguir.

---

<a id="especificacion-requisitos"></a>

# **📋 Especificación de requisitos**

Puedes escribir qué debe cumplir tu programa en los comentarios del propio código y consultarlo en una ventana de VS Code, con tablas y enlaces a las funciones que cumplen cada requisito. La especificación se exporta a PDF y a Markdown.

Los comentarios son la única fuente: al cambiar uno, cambian la ventana y las exportaciones. No afectan al programa, que se ejecuta igual.

## **Declarar un requisito**

Un requisito es un comentario de bloque con tres etiquetas obligatorias:

```clrs-es
/*
#id RF-001
#requisito Ordenar una secuencia
#descripcion
    El programa debe ordenar los enteros del arreglo
    de menor a mayor, conservando sus repeticiones.
*/
```

El identificador es único y su comienzo indica el tipo. Siempre lleva tres dígitos:

| Formato | Tipo |
| ------- | ---- |
| `RF-001` | Requisito funcional |
| `RNF-001` | Requisito no funcional |

Escribe cada requisito en su propio comentario. Puede estar en cualquier archivo del proyecto.

## **Agregar tablas**

Las demás etiquetas son filas de una tabla. Con `#titulo` se empieza una tabla con el nombre que quieras, y con `#cabecera`, justo debajo, se cambian los nombres de sus dos columnas:

```clrs-es
/*
#id RF-001
#requisito Ordenar una secuencia
#descripcion Ordena los enteros del arreglo de menor a mayor.

#titulo Gestión
    #version 1.0
    #prioridad Alta

#titulo Pruebas de aceptación
#cabecera Criterio:Resultado esperado
    #criterio Para [3, 1, 2] se obtiene [1, 2, 3].
    #criterio Para [] se obtiene [].

#titulo Material de apoyo
    #extra Ejercicios:
        - Ordenar en orden inverso.
        - Repetir con valores negativos.
*/
```

| Etiqueta | Uso |
| -------- | --- |
| `#titulo Nombre` | Empieza una tabla. El nombre es libre. |
| `#cabecera Uno:Dos` | Los nombres de las dos columnas. Es opcional: sin ella son `Atributo` y `Valor`. |
| `#estado Aprobado` | Una fila, con más sangría que el título. |
| `#extra Costo:Bajo` | Una fila con un atributo propio. Un valor largo o una lista van debajo de `#extra Nombre:`. |
| `- elemento` | Un elemento de una lista. |

Los dos puntos separan siempre dos partes, y los espacios a su alrededor son opcionales. También puedes escribir filas sin ningún título: forman una sola tabla.

### **La sangría**

La sangría indica dónde empieza y termina cada parte, como en el código. Un título abarca las líneas con más sangría que él, y una etiqueta, las líneas de su valor. No hay símbolos de cierre.

### **Etiquetas disponibles**

Se escriben en minúsculas y sin acentos; la ficha muestra su nombre completo.

| Etiqueta | Se muestra como | Contenido |
| -------- | --------------- | --------- |
| `#version` | Versión | Versión del requisito. |
| `#estado` | Estado | Por ejemplo, Propuesto, En desarrollo o Verificado. |
| `#responsable` | Responsable | Persona o equipo a cargo. |
| `#prioridad` | Prioridad | Por ejemplo, Alta, Media o Baja. |
| `#riesgo` | Riesgo | Por ejemplo, Alto, Medio o Bajo. |
| `#dificultad` | Dificultad | Por ejemplo, Alta, Media o Baja. |
| `#justificacion` | Justificación | Por qué hace falta. |
| `#precondiciones` | Precondiciones | Lo que debe cumplirse antes. |
| `#entradas` | Entradas | Los datos que recibe. |
| `#salidas` | Salidas | Los resultados que produce. |
| `#postcondiciones` | Postcondiciones | Lo que debe cumplirse al terminar. |
| `#fuente` | Fuente | De dónde sale el requisito. |
| `#dependencias` | Dependencias | Identificadores de otros requisitos. |
| `#metodo` | Método de verificación | Por ejemplo, Prueba unitaria o Prueba de integración. |
| `#criterio` | CA-01, CA-02… | Un criterio de aceptación. Se puede repetir y se numera solo. |

Todas son opcionales y sólo `#criterio` y `#extra` se repiten. Una fila sin valor no se muestra.

## **Definir el proyecto**

`#proyecto` da un título a la especificación y convierte en raíz la carpeta de ese archivo:

```clrs-es
/* #proyecto Ordenamiento de secuencias */
```

Desde cualquier archivo se reúnen entonces los requisitos de todos los `.clrs` de esa carpeta y de sus subcarpetas, aunque el programa no los incluya. Así también cuentan las pruebas, que suelen estar aparte.

* Escribe un solo `#proyecto` por carpeta, normalmente en el archivo de la función `Principal`. Con dos, el editor marca un error y la ventana no muestra los requisitos.
* Una subcarpeta con su propio `#proyecto` es otro proyecto, y puede repetir los identificadores.
* Sin `#proyecto` se usan el archivo abierto y los que incluye.

## **Enlazar el código**

Escribe `#implementa` antes de la función que cumple un requisito, y `#verifica` antes de la que lo comprueba. Se usa una etiqueta por cada identificador:

```clrs-es
/*
Ordena A en su lugar.
#implementa RF-001
#implementa RNF-001
*/
OrdenarPorInsercion(A)
    retornar A

/* #verifica RF-001:Aprobada */
ProbarOrdenados()
    escribir OrdenarPorInsercion([1, 2])
```

En `#verifica` puedes escribir, después de dos puntos, el resultado de la prueba. El editor sugiere `Aprobada` y `Fallida`, que se muestran en verde y en rojo, pero se admite cualquier texto. La ventana y los archivos exportados lo muestran junto a la función. Lo decides tú: el kit no ejecuta la prueba ni cambia lo que escribiste. Sin resultado, sólo se registra la relación.

## **Ayuda del editor**

* **Colores:** las etiquetas, los títulos, los símbolos y los identificadores se colorean con tu tema. Una etiqueta mal escrita se queda sin color.
* **Sugerencias:** al escribir `#` dentro del comentario aparece lo que puedes agregar. También se sugieren valores habituales, el siguiente identificador libre y los requisitos del proyecto.
* **Fragmentos:** `requisito`, `requisitocompleto`, `proyecto`, `implementa` y `verifica` escriben el comentario entero desde el código.
* **Avisos:** el panel Problemas señala las etiquetas que no existen, la sangría incorrecta, los identificadores repetidos y los enlaces sin destino. No impiden ejecutar el programa.
* **Navegación:** al pasar el cursor sobre un identificador se resume su requisito, y `Ctrl` + clic abre su declaración.

## **Ventana de requisitos**

Ábrela con el botón **Requisitos** de la barra superior del editor o con el comando **Mostrar especificación de requisitos**.

* A la izquierda están el buscador y todos los requisitos con su archivo; primero los funcionales y después los no funcionales. Un botón oculta el panel.
* A la derecha está el documento completo. **Ir** abre la línea donde se declaró cada requisito, y la tabla **Código relacionado**, las funciones enlazadas.
* **Buscar requisito** encuentra las palabras que escribas en el identificador, el nombre o la descripción.
* **Filtros**, debajo del buscador, muestra sólo los requisitos que te interesan: elige por tipo, cobertura (sin implementar o sin verificar), estado, prioridad y archivo. **Limpiar** los quita todos.
* Se actualiza mientras escribes, sin guardar, y cuando creas, mueves o borras archivos del proyecto.

## **Exportar la especificación**

| Botón | Archivo |
| ----- | ------- |
| **PDF** | Documento con el formato del informe de complejidad: los datos del proyecto, un recuadro por requisito, sus secciones numeradas y sus tablas. Los identificadores de las dependencias llevan a su requisito. |
| **MD** | Markdown sencillo, sólo con títulos, descripciones y tablas, para editarlo, convertirlo o entregarlo a un agente. |

Se exporta lo que ves: con una búsqueda o con filtros, el archivo contiene sólo esos requisitos, indica cuántos son del total y su nombre termina en `-requisitos-filtrados`.

Las exportaciones indican la función y el archivo de cada enlace, sin la línea, que cambia al editar. En un espacio de trabajo restringido requieren confianza.
