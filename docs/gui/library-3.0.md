# Biblioteca GUI 3.0.0 — diseño acordado

Este documento fija el destino de `clrs.lib.gui` para la versión 3.0.0 y se
implementó por bloques, todos terminados. Los 44 componentes están disponibles y
cada uno tiene su ficha en [api-catalog.md](api-catalog.md). Lo comprobado y lo
pendiente está en [acceptance.md](acceptance.md).

La meta es docente: el estudiante elige el componente por su función, consulta o
modifica sus propiedades y conecta su comportamiento, sin conocer GTK.

## 1. Reglas de la API

1. Un estado que se lee o se modifica es una **propiedad** (`Obtener`, `Establecer`).
2. Un aviso es un **evento** (`Conectar`); recibe una función, nunca su nombre como texto.
3. Cambiar la jerarquía, abrir algo que responde o dar una orden puntual es una **acción**.
4. La única acción nueva es `AgregarSeccion(id, titulo, contenido)`.
5. Ningún constructor devuelve un objeto y todos tienen un número fijo de argumentos.

## 2. Inventario

44 componentes: 17 conservan su nombre, 7 lo cambian y 20 son nuevos. La clave es
el tipo interno del catálogo y no cambia con los renombres. La base GTK es un
detalle interno: dos componentes pueden usar la misma clase.

| N.º | Componente | Nombre anterior | Clave | Base GTK | Perfil | Estado |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | `Ventana` | | `Window` | Window | ventana | disponible |
| 2 | `VentanaAplicacion` | | `ApplicationWindow` | ApplicationWindow | ventana | disponible |
| 3 | `Dialogo` | nuevo | `Dialog` | Window | ventana | disponible |
| 4 | `DialogoAlerta` | | `AlertDialog` | AlertDialog | recurso | disponible |
| 5 | `DialogoArchivo` | | `FileDialog` | FileDialog | recurso | disponible |
| 6 | `Boton` | | `Button` | Button | visual | disponible |
| 7 | `Enlace` | `BotonEnlace` | `LinkButton` | LinkButton | visual | disponible |
| 8 | `BotonAlternable` | | `ToggleButton` | ToggleButton | visual | disponible |
| 9 | `CampoEntrada` | `Entrada` | `Entry` | Entry | visual | disponible |
| 10 | `CampoContrasena` | `EntradaContrasena` | `PasswordEntry` | PasswordEntry | visual | disponible |
| 11 | `AreaTexto` | | `TextView` | TextView | visual | disponible |
| 12 | `CampoNumerico` | `EntradaNumerica` | `SpinButton` | SpinButton | visual | disponible |
| 13 | `SelectorFecha` | `Calendario` | `Calendar` | Calendar | visual | disponible |
| 14 | `SelectorHora` | nuevo | `TimePicker` | Box y SpinButton | visual | disponible |
| 15 | `Casilla` | | `CheckButton` | CheckButton | visual | disponible |
| 16 | `BotonRadio` | nuevo | `RadioButton` | CheckButton | visual | disponible |
| 17 | `Interruptor` | nuevo | `Switch` | Switch | visual | disponible |
| 18 | `ListaDesplegable` | | `DropDown` | DropDown | visual | disponible |
| 19 | `CuadroCombinado` | nuevo | `ComboBox` | Entry, Popover y ListBox | visual | disponible |
| 20 | `CuadroLista` | `ListaVisual` | `ListBox` | ListBox | visual | disponible |
| 21 | `Deslizador` | | `Scale` | Scale | visual | disponible |
| 22 | `Menu` | nuevo | `Menu` | Gio.Menu | recurso | disponible |
| 23 | `BarraMenu` | nuevo | `MenuBar` | PopoverMenuBar | visual | disponible |
| 24 | `MenuContextual` | nuevo | `ContextMenu` | PopoverMenu | recurso | disponible |
| 25 | `Pestanas` | nuevo | `Tabs` | Notebook | visual | disponible |
| 26 | `MigasPan` | nuevo | `Breadcrumbs` | Box y Button | visual | disponible |
| 27 | `BarraHerramientas` | nuevo | `Toolbar` | Box | visual | disponible |
| 28 | `BarraDesplazamiento` | nuevo | `Scrollbar` | Scrollbar | visual | disponible |
| 29 | `Caja` | | `Box` | Box | visual | disponible |
| 30 | `Cuadricula` | | `Grid` | Grid | visual | disponible |
| 31 | `ContenedorDesplazable` | | `ScrolledWindow` | ScrolledWindow | visual | disponible |
| 32 | `Grupo` | nuevo | `Group` | Frame | visual | disponible |
| 33 | `Expandible` | nuevo | `Expander` | Expander | visual | disponible |
| 34 | `Acordeon` | nuevo | `Accordion` | Box y Expander | visual | disponible |
| 35 | `Separador` | nuevo | `Separator` | Separator | visual | disponible |
| 36 | `Tabla` | `VistaColumnas` | `ColumnView` | ColumnView | visual | disponible |
| 37 | `ListaJerarquica` | nuevo | `Tree` | ListView y TreeListModel | visual | disponible |
| 38 | `Etiqueta` | | `Label` | Label | visual | disponible |
| 39 | `Encabezado` | nuevo | `Heading` | Label | visual | disponible |
| 40 | `Imagen` | | `Image` | Image | visual | disponible |
| 41 | `AyudaEmergente` | nuevo | `Tooltip` | ayuda del destino | recurso | disponible |
| 42 | `BarraProgreso` | | `ProgressBar` | ProgressBar | visual | disponible |
| 43 | `IndicadorCarga` | | `Spinner` | Spinner | visual | disponible |
| 44 | `Insignia` | nuevo | `Badge` | Overlay y Label | visual | disponible |

## 3. Decisiones confirmadas

1. Los siete renombres no dejan alias. Los nombres anteriores quedan libres para
   funciones del programa.
2. `Casilla` pierde `grupo` cuando existe `BotonRadio` (bloque 3), y la propiedad
   común `ayuda` se retira cuando existe `AyudaEmergente` (bloque 4).
3. Los controles numéricos rechazan un `valor` fuera de su intervalo. Antes lo
   recortaban sin avisar.
4. `Colocar` rechaza columnas y filas negativas.
5. Un `Dialogo` oculto no mantiene vivo el programa, se cierra con su padre y puede
   ser padre de alertas y selectores de archivo.
6. `ListaJerarquica` recuerda las ramas internas abiertas al plegar la superior.
7. `MenuContextual` y `AyudaEmergente` duran lo mismo que su destino. No se
   retiran: sólo se deshabilitan con `habilitado`.
8. Revisar en el editor nombres de propiedades y eventos queda fuera de estos bloques.

## 4. Contrato interno

El catálogo declara por componente lo que antes el runtime deducía del nombre de
la propiedad o del evento. El detalle está en
[architecture.md](architecture.md#10-catálogo-de-capacidades).

| Relación | Quién la usa | Cambia el padre | Termina |
| --- | --- | --- | --- |
| Contener | contenedores y sus hijos visuales | sí | al quitar el hijo o cerrar el contenedor |
| Asociar | `BarraMenu` y sus `Menu` | sí | al quitar el menú o cerrar la barra |
| Anclar | `MenuContextual` y `AyudaEmergente` con su destino | no | al cerrar el destino |
| Depender | `Dialogo` de su ventana padre | no | al cerrar la ventana padre |

### 4.1 Comportamiento de GTK que hay que resolver

Comprobado con node-gtk 4.1.1 y GTK 4.22.4 en Windows. Lo que depende del puntero,
del foco o de la ventana activa se comprobó en ventanas reales:

| Hecho | Consecuencia |
| --- | --- |
| Los campos de texto y las etiquetas seleccionables cambian solos su cursor. | Se repone el que pidió el programa y se recuerda el de GTK para `NULO`. |
| Un `CheckButton` sin grupo se dibuja como casilla. | Cada grupo de radios tiene un botón oculto interno. |
| Los rótulos de `Gio.Menu` toman `_` como atajo. | Se escribe `__` para mostrar un guion bajo. |
| Al quitar la página activa, la nueva puede tener el mismo índice. | El aviso compara también la página, no sólo el índice. |
| Una ventana oculta sigue en `getWindows()`, y `destroy-with-parent` no la retiró. | El runtime decide la vida del diálogo y lo cierra con su padre. |
| Ocultar una ventana no oculta las que dependen de ella. | El runtime oculta también sus diálogos. |
| `close` sobre una ventana ya oculta vuelve a emitir `close-request`. | `Cerrar` un diálogo oculto no hace nada. |
| `Gtk.Window` no se cierra con `Escape`. | `Dialogo` añade ese atajo; una lista abierta dentro la recibe antes. |
| Una ventana modal recibe las pulsaciones hechas en las que bloquea y, si caen fuera de ella, las trata como un arrastre de su borde. | Cada ventana descarta las pulsaciones que ocurrieron en otra. |
| En Windows, si un diálogo abrió otro, al cerrarlo puede quedar activa otra aplicación. | El runtime presenta la ventana padre si el diálogo estaba activo. |
| `Notebook` cambia de índice sin avisar si se quita una página anterior. | El componente avisa por su cuenta tras agregar y quitar. |
| Ocultar el contenido de una página oculta también su pestaña. | Cada contenido va dentro de una pieza interna siempre visible. |
| Al cerrar un `Expander` con el foco dentro, las flechas y el tabulador saltan después su cabecera. | `Acordeon` lleva el foco a una cabecera antes de cerrar la sección. |
| Plegar una rama de `TreeListModel` olvida las ramas internas abiertas. | La expansión se guarda en el modelo propio. |
| `Entry`, `PasswordEntry`, `TextView` y `Label` tienen `setExtraMenu`; `SpinButton` no, pero sí el `Text` que contiene. | El menú contextual se suma al de edición en todos los campos. |
| `Entry` no admite retirar ese menú adicional. | Se le da uno fijo, que se llena o se vacía. |
| `PopoverMenuBar` no tiene un estado para cada menú, y crea otro título si cambia su rótulo. | La barra atenúa el título que corresponde y devuelve el foco al nuevo. |
| Un `LinkButton` abre su propio menú contextual, encima del que añade el programa. | Mientras el destino tiene `MenuContextual`, el gesto del enlace queda suspendido. |
| Un `Popover` avisa de su cierre antes que de la opción elegida. | La lista se retira después de ambos avisos. |
| Al retirar el botón que tiene el foco, GTK lo pasa a otro control. | `MigasPan` crea la ruta nueva y le da el foco antes de retirar la anterior. |
| El último valor de un ajuste es su límite superior menos la página, con el redondeo de esa resta. | `BarraDesplazamiento` guarda `maximo` aparte y lo respeta al leer `valor`. |
| Una `Scrollbar` no recibe el foco, no responde al teclado ni muestra el foco. | El componente añade las tres cosas a su control interno. |
| `TreeListModel` avisa de una rama que cambió con la posición siguiente a su fila, y al plegar, `SingleSelection` pierde la selección sin avisar. | `ListaJerarquica` guarda la selección y la repone en ese aviso. |
| Si desaparece la fila con el foco, GTK lo deja un momento en ella, ya fuera de la ventana, y después lo pasa a otra. | El componente lo lleva a la rama que la oculta o a la selección. |
| Una `ListView` con el foco, pero sin una fila anterior, no muestra dónde está. | `Enfocar` lo lleva siempre a una fila, y el estilo interno la señala. |
| Una lista desplaza con medidas estimadas, y no puede hacerlo antes de mostrarse. | El desplazamiento se repite en el segundo cuadro o al aparecer. |
| Al volver a una lista con el tabulador, GTK no desplaza hasta la fila con el foco. | El componente la pone a la vista al entrar. |
| `scrollTo` y `setTabBehavior` de `ListView` son posteriores a GTK 4.10. | Se usan si existen; si no, la acción `list.scroll-to-item`, y el tabulador recorre las filas. |
| En una `TreeExpander`, abrir y plegar con el teclado pide `Mayús` y una flecha. | El componente añade las flechas solas. |
| Un `Switch` que rellena el espacio se deforma. | `Interruptor` empieza alineado al inicio y al centro. |
| Un `Expander` cerrado retira a su hijo del árbol de GTK. | La relación entre padre e hijo se lee del registro, no de GTK. |
| Un `LinkButton` muestra su dirección como ayuda. | `AyudaEmergente` la sustituye, también cuando está suspendida. |
| El selector de carpetas de Windows puede fallar si se cancela al abrirse y el programa queda ocupado. | Es ajeno a la biblioteca; las medidas están en [acceptance.md](acceptance.md#límite-conocido-en-windows). |
| El constructor de `Frame` no acepta un título nulo. | Un título vacío crea el marco sin leyenda. |
| `loadFromString` de `CssProvider` es posterior a GTK 4.10. | El estilo interno usa `loadFromData`. |
| Un `SpinButton` escribe `9`, no `09`. | `SelectorHora` escribe el texto de cada campo. |
| Sustituir el texto de un `Entry` avisa dos veces, la primera con el campo vacío. | El componente avisa una sola vez, con el texto final. |
| Un `Popover` que captura la entrada quita el foco al campo. | La lista de `CuadroCombinado` no la captura y se cierra vigilando la ventana. |
| En Windows, la rueda sobre un `Popover` así llega a su ventana, y también un toque sin mover antes el puntero. | El componente los recibe en la ventana y los aplica a la lista. |
| GTK descarta un desplazamiento pedido mientras calcula medidas. | La opción elegida se pone a la vista justo después. |

## 5. Bloques

| Bloque | Entrega | Componentes |
| ---: | --- | ---: |
| 1 | Preparación interna, sin cambios públicos | 24 |
| 2 | Siete renombres, intervalos y posiciones | 24 |
| 3 | Cursor, radio e interruptor | 26 |
| 4 | Grupo, expandible, separador, encabezado, ayuda e insignia | 32 |
| 5 | Selector de hora y cuadro combinado | 34 |
| 6 | Pestañas, acordeón y diálogo | 37 |
| 7 | Menú, barra de menú y menú contextual | 40 |
| 8 | Migas de pan, barra de herramientas y barra de desplazamiento | 43 |
| 9 | Lista jerárquica | 44 |
| 10 | Validación integral | 44 |

Cada bloque entrega contrato, runtime, editor, costos, ejemplos, documentación,
CHANGELOG y pruebas positivas y negativas.

### 5.1 Validación por bloque

| Nivel | Qué demuestra | Dónde |
| --- | --- | --- |
| Contrato y dobles | Firmas, dominios, eventos, errores y limpieza | `test/gui.*.test.js` |
| GTK real | Métodos y señales del binding | `scripts/gui/validate-*.mjs` |
| Ventana real | Teclado, foco, menús y cierre, desde el bloque 3 | Windows, con programas `.clrs` |
| Distribución | Mismo comportamiento al ejecutar, depurar y exportar | `library-inventory.clrs` en los ensayos de [aceptación](acceptance.md) |

El bloque 10 añadió cuatro programas de aceptación, la matriz mínima y el
inventario exportado y ejecutable. Linux, macOS y GTK 4.10 quedan **pendientes**: el
entorno de desarrollo sólo permite comprobar Windows con GTK 4.22.
