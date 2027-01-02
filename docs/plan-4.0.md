# Plan de la versión 4.0.0: CLRS SDK

**Estado:** terminado. Los 36 bloques están hechos. La 4.0.0 del SDK y de la extensión se publicó el 2 de enero de 2027: el SDK se
descarga de [clrs-lang.org](https://clrs-lang.org/descargar/) y la extensión se instala desde el Marketplace.

Es el registro de qué se decidió y por qué. Cómo es cada cosa hoy lo dicen los documentos del [SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/README.md) y de la
[extensión](README.md).

La 4.0.0 separa el lenguaje del editor. El compilador y la ejecución pasan a ser un programa propio,
hecho en Rust, que no necesita Node.js ni GTK. CLRS Kit Español, la extensión de VS Code, lo usa como lo haría
cualquier otro editor.

## 1. Las piezas

| Pieza | Qué es | Qué no hace |
| --- | --- | --- |
| **clrsc** | El compilador: lee el programa, une los archivos incluidos, encuentra los errores y genera el [bytecode de CLRS](#5-el-bytecode-de-clrs) | No ejecuta ni conoce ningún editor |
| **CLRS VM** | La máquina virtual de registros: ejecuta el bytecode | No lee código CLRS |
| **`clrs`** | El comando: une las dos piezas y atiende a la terminal y a los editores | No contiene reglas del lenguaje |
| **CLRS SDK** | Lo que se descarga: `clrs`, sus bibliotecas y sus licencias | |
| **CLRS Kit Español** | La extensión: diagramas, complejidad, requisitos, paneles y ayudas de VS Code | No analiza ni ejecuta por su cuenta |

```text
clrsc ──┐
        ├── clrs ──┬── terminal
CLRS VM ┘          ├── LSP: errores, autocompletado, ayudas, navegación, cambios de nombre
                   ├── DAP: depuración, pasos y pruebas
                   └── datos propios: árbol del programa y catálogo
```

LSP y DAP son los protocolos comunes con los que un editor habla con un lenguaje y con un depurador.
Los datos propios viajan por la misma conexión que LSP. Son para lo que LSP no cubre, como los diagramas. Cada uno tiene su
documento: [CLRS en un editor](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md) y [depurar desde un editor](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/debugger.md).

## 2. Decisiones

| N.º | Decisión |
| ---: | --- |
| 1 | Cuatro repositorios: [`clrs-sdk`](https://github.com/j-hernandez-dev/clrs-sdk); el de la extensión, donde `main` es la 4.0; [`clrs-website`](https://github.com/j-hernandez-dev/clrs-website), el sitio web, y [`clrs-website-api`](https://github.com/j-hernandez-dev/clrs-website-api), su servidor, todavía sin empezar. Hasta el bloque 21 el SDK estuvo en la carpeta `sdk/` de la extensión. |
| 2 | El SDK no usa nada de la extensión. Una comprobación lo asegura. |
| 3 | clrsc y CLRS VM sólo comparten el bytecode y el catálogo de las bibliotecas. |
| 4 | Primero se termina el SDK; después se adapta la extensión. |
| 5 | Windows y Linux, de 64 bits (x64). La 4.0 deja de admitir macOS. |
| 6 | El VSIX no incluye el SDK: cada persona lo instala, como una dependencia. Hay un solo VSIX para los dos sistemas. |
| 7 | La extensión declara qué versiones del SDK admite, porque cada parte se actualiza por separado. Sólo comparten el primer número, que es el del lenguaje. |
| 8 | Licencia MIT desde la 4.0. Las versiones anteriores siguen siendo GPL. |
| 9 | Los programas que alguien exporta llevan dentro CLRS VM y salen sin firma. |
| 10 | La firma de SignPath Foundation se pide después de la 4.0.0. Sólo firma programas con una reputación que pueda comprobar, y el SDK todavía no tiene publicaciones ni descargas. |
| 11 | Sólo se da soporte a VS Code, pero nada del SDK depende de él. |
| 12 | No hay soporte para la 3.0 ni guía para pasar de ella: la 4.0 es el punto de partida del lenguaje. Éste queda congelado en la 3.0.0 (etiqueta `v3.0.0`), con sus cuatro bibliotecas. El SDK lo iguala en Rust: no quita ni cambia nada, con cuatro excepciones: los cuatro componentes de la decisión 15, los temas de la 16, las estructuras como tipo de un campo ([bloque 23](#el-bloque-23-estructuras-como-tipo-de-un-campo)) y la biblioteca estándar de la 18. |
| 13 | Desaparece **Generar código JavaScript**. clrsc genera sólo bytecode, y para entregar un programa se exporta un ejecutable. |
| 14 | Las ventanas se hacen con egui, que superó un [ensayo](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/windowing.md#por-qué-egui) ([sección 6](#6-ventanas-egui)). |
| 15 | `clrs.lib.gui` gana cuatro componentes: `SelectorColor`, `BotonMenu`, `BarraEstado` y `Medidor` ([cómo son](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/gui-reference.md)). Se añaden después de igualar los 44 actuales. |
| 16 | Un solo diseño con dos juegos de colores. `EstablecerTema` admite `"sistema"`, `"claro"` y `"oscuro"`, y `ObtenerTema` da el que se eligió. |
| 17 | El sitio propio, `clrs-lang.org`, tiene la descarga del SDK y de la extensión, la guía del lenguaje, las bibliotecas y la arquitectura. La descarga tiene que existir antes de publicar la extensión 4.0.0. |
| 18 | `clrs.lib.std` tiene 106 funciones ([bloques 24 a 34](#los-bloques-24-a-34-la-biblioteca-estándar)). Se hace antes de publicar la 4.0.0, porque quitar o renombrar una función después rompería los programas de quien ya la usa. |

## 3. Reglas del trabajo

1. **El lenguaje está congelado.** Sintaxis, reglas, bibliotecas y mensajes son los de la 3.0.0. Las únicas
   excepciones son las cuatro de la [decisión 12](#2-decisiones), y cada una va en sus propios bloques. Las demás
   novedades, incluido el simulador, esperan a que la 4.0.0 esté publicada.
2. **La 3.0.0 es la referencia.** El SDK debe dar la misma salida, los mismos errores en la misma línea
   y columna, y los mismos resultados. Una diferencia es un fallo del SDK. Si lo que está mal es la
   3.0.0, se anota y se decide aparte; no se corrige de paso.
   Sólo cambian los mensajes que hablan de Node.js o GTK, porque dejan de existir.
3. **La extensión actual sigue funcionando** hasta la etapa 4. No hay un periodo con todo a medias.
4. **Ningún mecanismo se pierde por rapidez**, tampoco los de memoria.
5. **Cada bloque termina con sus pruebas.** El siguiente no empieza con algo pendiente del anterior.

## 4. Qué se rehace

Tamaño aproximado de lo que hoy está en JavaScript. En Rust no tiene por qué ser igual:

| Parte | Líneas hoy | Destino |
| --- | ---: | --- |
| Lectura del código y árbol | 8,100 | clrsc |
| Nombres, tipos y reglas | 5,700 | clrsc |
| Archivos incluidos | 1,300 | clrsc |
| Errores y sus explicaciones | 3,900 | clrsc |
| Catálogo de las bibliotecas | 3,000 | Compartido |
| Generación y ejecución | 7,600 | clrsc, CLRS VM y `clrs` |
| Memoria, ventanas, pruebas y registro de pasos | 8,300 | CLRS VM |
| Autocompletado, ayudas, formato, correcciones y nombres | 4,100 | `clrs`, por LSP |
| Complejidad | 63,800 | **Se queda en JavaScript** |
| Diagramas y requisitos | 8,400 | **Se quedan en JavaScript** |

## 5. El bytecode de CLRS

Lo que genera clrsc se llama **bytecode de CLRS**, y se guarda en archivos `.clrsb`. Es una clase de
**código intermedio**: está entre el programa que escribe una persona y lo que hace el procesador.

| Nombre | Qué es | Ejemplo | ¿Es el nuestro? |
| --- | --- | --- | --- |
| Código fuente | Lo que escribe una persona | `programa.clrs` | No |
| Código intermedio | Cualquier forma entre el código fuente y el código de máquina | El árbol del programa, el bytecode | Sí, en sentido amplio |
| **Bytecode** | Código intermedio con instrucciones para una máquina virtual | `.class` de Java, `.clrsb` | **Sí, es el nombre exacto** |
| Código objeto | Código de máquina de una parte del programa, antes de enlazarla | `.obj`, `.o` | No |
| Código de máquina | Las instrucciones del procesador | `.exe` | No |

En los documentos se usa «bytecode», y la primera vez se aclara: «bytecode, el código intermedio que
ejecuta CLRS VM». No se llama código objeto: ningún procesador lo ejecuta directamente.

Cómo es por dentro está en [el bytecode y su máquina virtual](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/bytecode.md).

- Es el mismo en Windows y en Linux.
- Es interno y lleva su número de versión. Si CLRS VM no admite el de un archivo `.clrsb`, pide volver a
  compilarlo. Así el formato se puede mejorar sin quedar atados a él.
- Un ejecutable [exportado](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/command.md#exportar-un-ejecutable) es una copia de CLRS VM con el bytecode del programa dentro.

## 6. Ventanas: egui

Los programas que ya usan `clrs.lib.gui` se escriben igual, menos los [temas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/gui-appearance.md#3-temas). Cambia lo que
dibuja las ventanas. Cómo funciona por dentro está en [las ventanas del SDK](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/windowing.md).

| Opción | Accesibilidad | Licencia | Lo que decide |
| --- | --- | --- | --- |
| **egui** | Lector de pantalla activado por omisión | MIT o Apache 2.0 | Trae casillas, listas desplegables, menús, diálogos, calendario, tabla y secciones plegables |
| Iced | En borrador: sólo botones y textos | MIT | No trae calendario ni menús |
| Slint | Sí | GPL, gratuita con condiciones o de pago | La gratuita prohíbe distribuir un programa que exponga sus funciones; la GPL no encaja con MIT |
| GTK para Rust | Sí | MIT; GTK es LGPL | Hay que seguir instalando o repartiendo GTK |

Además, egui vuelve a dibujar la ventana a partir de los datos, y eso encaja con CLRS VM: ella guarda los
componentes y sus propiedades, y egui sólo los muestra.

El [ensayo](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/internals/windowing.md#por-qué-egui) lo confirma en Windows y en Linux, con mejores tiempos y menos memoria que
GTK. De él salen cuatro decisiones:

- **El programa y la ventana van en hilos distintos.** Un cálculo largo ya no congela la ventana.
- **CLRS VM maneja sus ventanas** en lugar de usar eframe. Así son independientes y el lector de pantalla las
  lee todas.
- **El lugar de cada componente se calcula aparte**, con las reglas actuales, y egui sólo lo dibuja. Quien
  empieza no tiene que aprender nada nuevo: agrega componentes a una caja y se acomodan solos.
- **Se dibuja con OpenGL y, si el equipo no lo tiene, con wgpu.** Pasa en máquinas virtuales y escritorios
  remotos.

### Apariencia

- **La ventana es del sistema:** barra de título y botones de cerrar, maximizar y minimizar. Donde el sistema no
  los dibuja, los pone CLRS. La propiedad `decorada` sigue decidiendo si se muestran. El diálogo para elegir
  archivos también es el del sistema.
- **El contenido es nuestro:** un solo diseño para los 48 componentes, igual en Windows y Linux.
- **Hay un tema claro y uno oscuro.** Se usa el que tenga el sistema, o el que pida `EstablecerTema`.
- **El estilo es minimalista** y ya está aprobado. Colores, medidas y estados: [apariencia de la biblioteca](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/gui-appearance.md).

## 7. Cómo se organiza el SDK

```text
clrs-sdk/
├── bytecode/            formato del bytecode, con su número de versión
├── catalog/             funciones y tipos de std, gui, mem y tst
├── clrsc/               compilador
├── clrs-vm/             máquina virtual
├── windowing/           dibuja los componentes de clrs.lib.gui y abre las ventanas
├── language-service/    autocompletado, ayudas, formato y nombres, sin saber de protocolos
├── clrs/                comando, bases de los ejecutables, LSP y DAP
├── installer/           instalar y quitar el SDK
├── release/             texto de cada publicación
├── testkit/             programas de referencia, sus resultados y la comparación
├── scripts/             empaquetar, publicar y rehacer las tablas de datos
└── docs/                su documentación
```

## 8. Bloques

### Etapa 1: preparación

| N.º | Bloque | Termina cuando |
| ---: | --- | --- |
| 1 | **Base.** La carpeta del SDK, licencia MIT, comprobación de límites, compilación y pruebas en Windows y Linux | GitHub compila un `clrs --version` en los dos sistemas |
| 2 | **Programas de referencia.** Se guardan los resultados de la 3.0.0: árbol, errores, salida y código de salida. Se reutilizan los programas `.clrs` de las pruebas y los generadores al azar | Un comando compara cualquier programa entre la 3.0.0 y el SDK |
| 3 | **Ensayo de ventanas.** Una prueba con egui de lo más difícil: lista jerárquica, tabla, menús, diálogos, reparto del espacio y lector de pantalla, en Windows y Linux | Se sabe qué da egui y qué hay que componer. **Aquí se confirma o se cambia** |

### Etapa 2: clrsc y CLRS VM

| N.º | Bloque | Termina cuando |
| ---: | --- | --- |
| 4 | **Lectura.** Léxico, sangría, sintaxis, árbol y sus mensajes de error | El árbol y los errores coinciden en todos los programas de referencia |
| 5 | **Significado.** `incluir`, nombres, ámbitos, tipos y reglas de cada biblioteca | Los errores coinciden en código, texto y posición |
| 6 | **Primer programa completo.** Bytecode y ejecución del lenguaje básico: valores, arreglos, funciones, ciclos, `leer` y `escribir`. Incluye una forma de leer el bytecode como texto | Los programas sin biblioteca dan la misma salida |
| 7 | **`clrs.lib.std`** y los errores al ejecutar | Coinciden los resultados, los mensajes y las líneas |
| 8 | **`clrs.lib.mem`.** Memoria manual, propiedad, préstamos y métodos | Coinciden los programas de memoria, incluidos los generados al azar y los avisos de fugas |
| 9 | **`clrs.lib.tst`** y la cobertura | Coinciden los resultados de cada prueba |
| 10 | **Registro de pasos y pausas.** Lo que usan el depurador y el diagrama | Coinciden los pasos y las paradas, con el mismo límite de pasos |
| 11 | **`clrs.lib.gui`.** Los 44 componentes, sus eventos y sus diálogos | Pasan los programas de aceptación de la biblioteca gráfica en los dos sistemas |
| 12 | **Componentes nuevos.** `SelectorColor`, `BotonMenu`, `BarraEstado` y `Medidor`, según su [diseño](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/gui-reference.md) | Pasan sus pruebas y la ventana con los 48 componentes |

### Etapa 3: el SDK

| N.º | Bloque | Termina cuando |
| ---: | --- | --- |
| 13 | **Comando `clrs`.** Ejecutar, compilar, probar y exportar un ejecutable con los avisos de licencia | Un ejecutable funciona en un equipo sin nada instalado |
| 14 | **LSP.** Errores, autocompletado, ayudas, navegación, nombres, formato y correcciones; además, el árbol y el catálogo | Un cliente de prueba obtiene lo mismo que hoy da la extensión |
| 15 | **DAP.** Puntos de interrupción, avance, variables y condiciones | Un cliente de prueba repite los ensayos actuales del depurador |
| 16 | **Descarga.** Instalador y desinstalador, sumas SHA-256, página de descarga y **SDK 4.0.0-beta.1** | Se instala, se usa y se quita en Windows y Linux |

### Etapa 4: la extensión

| N.º | Bloque | Termina cuando |
| ---: | --- | --- |
| 17 | **Conexión.** Localizar el SDK instalado, comprobar su versión y ejecutar con él | Se ejecuta un programa con el SDK instalado |
| 18 | **Editor, depurador y pruebas** por LSP y DAP | Pasan las pruebas de VS Code |
| 19 | **Diagramas, requisitos y complejidad** con el árbol que entrega `clrs` | Dan los mismos resultados y no son más lentos de forma apreciable |
| 20 | **Retirada** del compilador en JavaScript, de **Generar código JavaScript**, de Node.js y GTK para ejecutar, y de macOS | No queda código sin uso. La 3.0.0 sigue en la rama `3.x` |
| 21 | **Primer uso.** Qué ve quien aún no tiene el SDK o tiene uno que no sirve, y la guía de inicio | Desde VS Code recién instalado se llega a ejecutar un programa sin leer el README |

### Etapa 5: publicación

| N.º | Bloque | Termina cuando |
| ---: | --- | --- |
| 22 | **Documentos.** Un README breve, que presenta la extensión y pide instalar el SDK; documentación técnica y página de descarga. El manual completo irá en el sitio web | Todo describe la 4.0, sin hablar de versiones anteriores |
| 23 | **Estructuras como tipo de un campo.** Un campo puede ser de otra estructura, también de la de un archivo incluido ([reglas](#el-bloque-23-estructuras-como-tipo-de-un-campo)) | Lo admiten el compilador, la memoria, el editor, el depurador, los diagramas y la complejidad |
| 24 | **Reglas de la biblioteca estándar.** Qué recibe, qué devuelve y cuánto cuesta cada función nueva, y qué hace en los casos límite | El autor aprueba [el documento](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/standard.md) |
| 25 | **Las que ya están.** Las 55 funciones de la lista que ya existen, y `ElegirArchivo` y `ElegirArchivos` en la biblioteca de ventanas | Los programas, las pruebas y los documentos usan esta lista |
| 26 | **Matemáticas y tipos.** 20 funciones | El analizador de complejidad entiende `Techo` y `Truncar` en ciclos y recurrencias |
| 27 | **Cadenas.** 9 funciones | `Comparar` ordena igual que `Ordenar`, y `Lineas` entiende los archivos de Windows |
| 28 | **Archivos.** 6 funciones | Dan lo mismo en Windows y Linux, con errores que dicen qué pasó |
| 29 | **Arreglos sencillos.** `Rellenar`, `Ultimo`, `ExtraerUltimo`, `UltimoIndiceDe` y `BuscarBinario` | El analizador da Θ(log n) a `BuscarBinario` y sabe que `ExtraerUltimo` acorta el arreglo |
| 30 | **Arreglos que reciben una función.** `Mapear`, `Filtrar`, `Reducir`, `Alguno`, `Todos` e `IndiceSi` | Se entra en esa función al depurar, y sus errores señalan su línea |
| 31 | **Complejidad de las funciones recibidas**, también las que recibe una función del programa | `Mapear(A, Doble)` cuesta Θ(n), y con una función lineal, lo que corresponda |
| 32 | **Errores.** `Intentar`, `ObtenerError`, `Asegurar`, `TerminarPrograma` y `EscribirError` | Un programa sigue después de un fallo sin perder memoria, también con ventanas, en las pruebas y exportado |
| 33 | **Complejidad de los errores** | El analizador sabe que lo que va después de `LanzarError` o `TerminarPrograma` no se ejecuta, y cuenta lo que llama `Intentar` |
| 34 | **Cierre de la biblioteca.** Costo declarado contra trabajo medido, programas al azar, rapidez y documentos | Las 106 funciones pasan todas las comprobaciones |
| 35 | **El sitio web y la primera beta.** Inicio y descarga en `clrs-lang.org`, con el dominio y el servidor configurados, y la 4.0.0-beta.1 publicada | Desde el sitio se descarga e instala la beta, en Windows y en Linux |
| 36 | **4.0.0**, con el manual en el sitio: guía del lenguaje, bibliotecas y arquitectura, organizado como dice el [estándar de diseño](https://github.com/j-hernandez-dev/clrs-website/blob/main/docs/design-system.md) | La versión está publicada |

### El bloque 23: estructuras como tipo de un campo

Lo pidió el autor el 31 de diciembre de 2026. Es el único cambio de la sintaxis y de las reglas del
lenguaje en la 4.0 ([decisión 12](#2-decisiones)).

```clrs
Fecha
    dia: Entero8
    mes: Entero8

Persona
    edad: Entero32
    nacimiento: Fecha

p = Reservar(Persona)
p.nacimiento.dia = 5
```

1. La estructura va **dentro**, no es un puntero: reservar una `Persona` ya reserva su `Fecha`.
2. Ninguna puede llevarse dentro a sí misma, ni a través de otra. Las listas y los árboles siguen usando
   `Puntero`.
3. `f = p.nacimiento` da un puntero a esa parte de `p`, no una copia.
4. `p.nacimiento = q` es un error que propone `CopiarMemoria`, como ya ocurre con una estructura entera.
5. Liberar `p` libera todo, también lo que posea la estructura de dentro.
6. Los métodos se llaman igual: `p.nacimiento.Mostrar()`.

Un campo que sea un arreglo queda fuera.

### Los bloques 24 a 34: la biblioteca estándar

Los aprobó el autor el 31 de diciembre de 2026. La lista salió de comparar `clrs.lib.std` con las bibliotecas
de otros lenguajes y quitar lo que en CLRS ya se hace de otra forma. Las reglas de cada función están en
[su documento](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/libraries/standard.md).

#### Las funciones

| Grupo | Funciones | Nuevas |
| --- | ---: | --- |
| Arreglos | 21 | `Rellenar`, `Ultimo`, `ExtraerUltimo`, `UltimoIndiceDe`, `BuscarBinario`, `Mapear`, `Filtrar`, `Reducir`, `Alguno`, `Todos`, `IndiceSi` |
| Matemáticas | 31 | `Techo`, `Truncar`, `Arcotangente`, `Arcotangente2`, `SenoHiperbolico`, `CosenoHiperbolico`, `TangenteHiperbolica`, `ArcosenoHiperbolico`, `ArcocosenoHiperbolico`, `ArcotangenteHiperbolica` |
| Archivos | 12 | `SobrescribirArchivo`, `MoverArchivo`, `CopiarArchivo`, `UltimaModificacion`, `LeerBytes`, `EscribirBytes` |
| Cadenas | 19 | `Comparar`, `RecortarInicio`, `RecortarFin`, `ReemplazarPrimero`, `RellenarInicio`, `RellenarFin`, `Repetir`, `Lineas`, `Formatear` |
| Tipos | 17 | `TipoDe`, `EsArreglo`, `EsEntero`, `EsFinito`, `CaracterDeCodigo`, `CodigoDeCaracter`, `ACadenaEnBase`, `LeerEnteroEnBase`, `CodificarUTF8`, `DecodificarUTF8` |
| Errores | 6 | `Intentar`, `ObtenerError`, `Asegurar`, `TerminarPrograma`, `EscribirError` |

Las otras 55 ya están: `AnexarTexto`, por ejemplo, añade al final de un archivo. En `clrs.lib.gui`,
`ElegirArchivo` y `ElegirArchivos` devuelven una ruta y no abren nada, como `ElegirCarpeta`.

#### Cómo se trabaja

1. **El SDK y la extensión avanzan juntos.** Una prueba compara las firmas de los dos, así que cada bloque
   lleva una función completa: compilador, ejecución, ayuda, sugerencias, colores, diagramas, instrucciones de
   Copilot, costo y pruebas.
2. **El costo se comprueba.** Cada función cuenta lo que trabaja al ejecutarse, y se compara con lo que declara
   el analizador.
3. **Lo más difícil es lo que llama a otra función.** Las que reciben una (bloques 30 y 32) las escribe el
   compilador en cada programa, y el analizador las sigue en un bloque aparte (31 y 33).

#### Lo que quedó fuera

| Funciones | Por qué |
| --- | --- |
| `Potencia`, `Concatenar`, `EsNulo`, `Obtener`, `Primero` | Son `^`, `+`, `== NULO`, `A[i]` y `A[0]` |
| `Iterador`, `ParaCada`, `CopiarEn` | Las cubre un ciclo `para` |
| `Subarreglo` | `Subcadena` ya admite arreglos |
| `BuscarSi`, `BuscarUltimoSi`, `UltimoIndiceSi` | Son variantes de `IndiceSi` |
| Abrir, cerrar y recorrer un archivo por partes | CLRS trabaja con la ruta, y abre y cierra el archivo él solo |
| Tipos de número distintos | CLRS sólo tiene uno |
| Tipos de error, su causa y `finally` | No hay clases; la causa se escribe en el mensaje, y después de `Intentar` el programa sigue |

## 9. La extensión y el SDK instalado

Cómo funciona está en [CLRS SDK desde la extensión](architecture/sdk.md).

1. **Dónde lo busca:** en la carpeta indicada en un ajuste; si no hay, [donde lo deja el
   instalador](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/installation.md#dónde-queda) y, por último, en el `PATH`.
2. **Si no está**, la extensión lo dice y ofrece un botón que abre la página de descarga. No descarga ni
   instala nada por su cuenta. Mientras tanto hay colores y fragmentos, pero no errores, ejecución,
   diagramas ni complejidad.
3. **Si su versión no sirve**, dice cuál tiene y cuál necesita. VS Code actualiza la extensión sola y el
   SDK no, así que una versión nueva de la extensión debe seguir aceptando los SDK de la misma serie 4.x
   siempre que se pueda.
4. **Al instalarlo**, la extensión lo reconoce sin reiniciar VS Code.
5. **El ajuste es del equipo**, no del proyecto. Un proyecto ajeno no puede señalar qué programa se ejecuta.

## 10. Metas de rendimiento

El [prototipo](#de-dónde-salen) abrió un programa mínimo en 10 ms; con Node.js tardó 55. En un ciclo
de 30 millones de vueltas fue algo más lento: 349 ms contra 293.

| Qué | Meta |
| --- | --- |
| Abrir y ejecutar un programa mínimo | Menos de 20 ms |
| Los ocho programas medidos | Ninguno más de un 25 % más lento que en la 3.0.0 |
| Responder en el editor mientras se escribe | Menos de 50 ms en un archivo de 1,000 líneas |

### De dónde salen

Son objetivos a partir de un prototipo que sólo cubría una parte del lenguaje, no resultados del SDK.
Se vuelven a medir en los bloques 6, 8 y 14.

## 11. Riesgos

| Riesgo | Qué se hace |
| --- | --- |
| egui cambia a menudo, y una versión nueva puede romper algo | Se fija la versión exacta, y se actualiza sólo entre bloques y con las pruebas pasando |
| Diferencias pequeñas con la 3.0.0, como la forma de escribir un número | Comparación automática en cada bloque |
| El editor cuenta las columnas de otra forma que Rust cuando hay acentos o emojis | Se prueba desde el bloque 4 |
| Un `clrs` compilado en un Linux reciente no abre en uno anterior | Se compila en el más antiguo que se admita y se prueba en otro |
| La complejidad tarda más por recibir el árbol de otro proceso | Medido en el bloque 14: recibirlo tarda [menos](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/tools/editors.md#rapidez) que leer el programa en JavaScript |
| Windows avisa al abrir el instalador, porque no lleva firma | La página de descarga explica el aviso y cómo comprobar el archivo con su suma SHA-256. Más adelante se pide la firma ([decisión 10](#2-decisiones)) |
| Alguien instala la extensión y no entiende que falta el SDK | El primer uso es un bloque propio (21) y se prueba en un equipo limpio |

## 12. Decisiones pendientes

| Pregunta | Propuesta | Antes del bloque |
| --- | --- | ---: |
| ¿Se publica la 4.0 sólo para Windows y Linux? | Sí. El Marketplace admite un paquete por sistema, aunque los tres (Windows, Windows para ARM y Linux) tengan lo mismo dentro. Así no se ofrece en macOS, donde no puede funcionar. El [aviso](architecture/sdk.md#qué-se-dice-cuando-no-se-puede-usar) del bloque 21 queda para quien la instale a mano. La 4.0.0 salió con un solo VSIX para todos, así que queda para otra versión | |
