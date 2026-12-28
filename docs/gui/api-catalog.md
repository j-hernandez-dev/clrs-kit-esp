# Catálogo de API GUI

## Catálogo de API GUI de la biblioteca estándar de CLRS

**Estado:** especificación normativa de API pública  
**Fecha de referencia:** 2026-09-09  
**Documento arquitectónico superior:** `architecture.md`  
**Backend:** GTK 4 mediante `node-gtk`  
**Versión fijada de `node-gtk`:** `4.1.1`  
**Versión mínima de GTK:** `4.10`

---

> **Convención de los ejemplos.** Un programa usa estas funciones cuando incluye su biblioteca con `incluir "clrs.lib.gui"`. Los ejemplos de este documento omiten esa línea de la cabecera para mostrar sólo la llamada que explican.

## 0. Propósito y autoridad

Este documento es la **fuente de verdad de la API pública GUI de CLRS**.

Define:

- nombres de funciones visibles desde CLRS;
- firmas de creación;
- propiedades aceptadas por `Establecer` y `Obtener`;
- eventos aceptados por `Conectar`;
- acciones procedurales;
- configuración global de tema;
- tipos y dominios de los valores;
- semántica normalizada entre CLRS y GTK;
- errores que deben producirse cuando una operación no es válida.

No define:

- el provisionamiento privado de `node-gtk`;
- la generación del JavaScript temporal;
- la exportación con npm;
- detalles de rutas de instalación;
- cambios en diagramador, pruebas o complejidad.

Esos aspectos pertenecen a los demás documentos de la integración GUI.

### 0.1 Fuentes técnicas externas

Para comprobar equivalencia con GTK se debe priorizar:

1. documentación oficial de GTK 4: <https://docs.gtk.org/gtk4/>;
2. documentación de `node-gtk`: <https://www.npmjs.com/package/node-gtk>;
3. repositorio de `node-gtk`: <https://github.com/romgrk/node-gtk>;
4. documentación técnica vigente de CLRS.

Los nombres JavaScript concretos expuestos por `node-gtk` **no son parte del contrato público de CLRS**. Los mapeos de este documento se expresan preferentemente mediante clases, propiedades, métodos y señales canónicas de GTK.

---

## 1. Principios de la API pública

La API GUI debe conservar estas reglas:

1. CLRS permanece procedural.
2. No se agrega un tipo público `Widget`, `Objeto`, `GObject`, `Referencia` ni equivalente.
3. Los componentes se identifican mediante cadenas ordinarias elegidas por el programa.
4. Toda función de creación recibe el identificador como primer argumento.
5. El identificador no determina el tipo.
6. El identificador debe ser único dentro de la ejecución GUI.
7. El objeto GTK nunca se devuelve al programa.
8. `Establecer`, `Obtener` y `Conectar` validan contra este catálogo.
9. No existe reflexión libre sobre propiedades o señales GTK.
10. Los nombres públicos de propiedades y eventos se escriben en español, en minúsculas y con `_`.
11. Las funciones siguen la convención CLRS: mayúsculas y `_`.
12. Las diferencias de señales, controladores, gestos, buffers y objetos auxiliares permanecen dentro del runtime.
13. La apariencia visual general pertenece al sistema de temas de GTK, no a propiedades de estilo individuales expuestas por CLRS.
14. Si el programa no configura un tema, CLRS no interviene y GTK utiliza su configuración normal.

---

## 2. Tipos visibles usados por la GUI

La GUI reutiliza los valores existentes de CLRS.

| Nombre usado en este documento | Representación CLRS |
|---|---|
| `Cadena` | cadena normal |
| `Número` | número normal |
| `Entero` | `Número` validado como entero |
| `Lógico` | valor lógico |
| `Arreglo` | arreglo CLRS |
| `Nulo` | valor nulo |
| `IdentificadorGUI` | `Cadena` utilizada como identificador de componente |
| `FunciónCLRS` | identificador de una función CLRS válido en la posición especial de `Conectar` |

`IdentificadorGUI` no constituye un nuevo tipo del lenguaje.

Una posición sin valor de un arreglo es `Nulo`: sirve donde se admite `Nulo`, como en una celda de `Tabla`. Una función que no devuelve nada da `Nulo`.

Un texto de GTK termina en el carácter nulo. Para no perder lo que sigue, una cadena que lo contenga se rechaza.

Ejemplo:

```clrs
id = "aceptar"

Boton(
    id,
    "Aceptar"
)
```

`id` sigue siendo una cadena normal.

---

## 3. Convenciones de propiedades

Cada propiedad declara uno de estos accesos:

| Acceso | Significado |
|---|---|
| `R` | sólo lectura mediante `Obtener` |
| `W` | sólo escritura mediante `Establecer` |
| `RW` | lectura y escritura |

Ejemplo:

```text
texto : Cadena : RW
```

permite:

```clrs
Establecer(
    "titulo",
    "texto",
    "Nuevo título"
)

texto = Obtener(
    "titulo",
    "texto"
)
```

Una propiedad existente pero marcada `R` debe producir error si se intenta modificar.

Una propiedad marcada `W` debe producir error si se intenta consultar.

---

## 4. Funciones generales

### 4.1 `Establecer`

```clrs
Establecer(
    componente,
    propiedad,
    dato
)
```

**Parámetros**

```text
componente : IdentificadorGUI
propiedad  : Cadena
dato       : valor compatible con la propiedad
```

**Retorno**

```text
ninguno
```

Proceso conceptual:

```text
programKey
   ↓
componente
   ↓
registro GUI
   ↓
tipo real
   ↓
catálogo del tipo
   ↓
propiedad
   ↓
setter/adaptador GTK
```

No debe acceder a propiedades GObject arbitrarias mediante el nombre suministrado por el usuario.

---

### 4.2 `Obtener`

```clrs
valor = Obtener(
    componente,
    propiedad
)
```

**Parámetros**

```text
componente : IdentificadorGUI
propiedad  : Cadena
```

**Retorno**

El tipo declarado por la propiedad.

`Obtener` tampoco utiliza reflexión libre sobre GTK.

---

### 4.3 `Conectar`

```clrs
Conectar(
    componente,
    evento,
    funcion
)
```

Ejemplo:

```clrs
AlClic(componente)
    escribir componente

Conectar(
    "aceptar",
    "clic",
    AlClic
)
```

El tercer argumento es un **identificador de función CLRS resuelto por el compilador**.

No es:

```clrs
"AlClic"
```

y esta capacidad no obliga a convertir las funciones de CLRS en valores de primera clase para todos los contextos del lenguaje.

El compilador/semántica puede tratar la tercera posición de `Conectar` como un contrato especial de la biblioteca estándar.

### 4.4 Regla de callbacks

Todos los callbacks GUI reciben como primer argumento el identificador público del componente que originó el evento.

Ejemplo:

```clrs
CambioEntrada(componente, texto)
    escribir componente
    escribir texto
```

Nunca reciben:

```text
Gtk.Widget
Gtk.Button
GObject
punteros
objetos JavaScript
```

Los demás argumentos dependen del evento. La función puede declarar menos parámetros, si no le interesan todos, pero no más: los que sobran no tendrían ningún valor. Se avisa con `CLRS_GUI_CALLBACK_PARAMETERS`, al escribir si el nombre del evento es una cadena y ningún componente da tantos valores, y si no al conectarla.

### 4.5 Avisos de estado

Un evento que informa de un estado, como `seleccion_cambiada`, `fecha_cambiada` o `cambio`, avisa cuando el estado cambia, lo cambie el usuario o el programa y sea cual sea la operación que lo cambió. Entrega el valor final, una sola vez por operación, y no avisa si queda igual.

GTK no siempre lo dice: no avisa si la fecha pasa a otro mes con el mismo día, ni si al insertar o quitar filas cambia el índice de la elegida. Por eso el runtime repasa los estados del componente al terminar cada operación.

### 4.6 Orden de las respuestas

Las respuestas a los eventos se ejecutan de una en una y en el orden en que ocurrieron. La siguiente empieza cuando termina la anterior, o mientras esa espera a una persona con un diálogo o con `leer`. Así, ninguna encuentra a medias lo que hace otra.

Una respuesta con retorno inmediato, como la de `cerrar`, no espera su turno.

---

## 5. Valores enumerados normalizados

### 5.1 Orientación

```text
"horizontal"
"vertical"
```

Mapeo:

```text
Gtk.Orientation.HORIZONTAL
Gtk.Orientation.VERTICAL
```

---

### 5.2 Alineación de widgets

```text
"inicio"
"centro"
"fin"
"rellenar"
```

Mapeo:

```text
Gtk.Align.START
Gtk.Align.CENTER
Gtk.Align.END
Gtk.Align.FILL
```

---

### 5.3 Justificación de texto

```text
"izquierda"
"derecha"
"centro"
"rellenar"
```

Mapeo:

```text
Gtk.Justification.LEFT
Gtk.Justification.RIGHT
Gtk.Justification.CENTER
Gtk.Justification.FILL
```

---

### 5.4 Ajuste de texto

```text
"ninguno"
"caracter"
"palabra"
"palabra_caracter"
```

Para controles que usan `Pango.WrapMode`, los tres modos con ajuste se traducen a:

```text
Pango.WrapMode.CHAR
Pango.WrapMode.WORD
Pango.WrapMode.WORD_CHAR
```

`"ninguno"` desactiva el ajuste cuando el componente dispone de una propiedad separada para ello.

---

### 5.5 Elipsis

```text
"ninguno"
"inicio"
"medio"
"fin"
```

Mapeo:

```text
Pango.EllipsizeMode.NONE
Pango.EllipsizeMode.START
Pango.EllipsizeMode.MIDDLE
Pango.EllipsizeMode.END
```

---

### 5.6 Posición

```text
"izquierda"
"derecha"
"arriba"
"abajo"
```

Mapeo:

```text
Gtk.PositionType.LEFT
Gtk.PositionType.RIGHT
Gtk.PositionType.TOP
Gtk.PositionType.BOTTOM
```

---

### 5.7 Selección

```text
"ninguno"
"unica"
"explorar"
"multiple"
```

Para `ListBox`:

```text
Gtk.SelectionMode.NONE
Gtk.SelectionMode.SINGLE
Gtk.SelectionMode.BROWSE
Gtk.SelectionMode.MULTIPLE
```

Para `ColumnView`, el runtime debe obtener semántica equivalente mediante el `Gtk.SelectionModel` apropiado.

---

### 5.8 Política de desplazamiento

```text
"automatico"
"siempre"
"nunca"
```

Mapeo:

```text
Gtk.PolicyType.AUTOMATIC
Gtk.PolicyType.ALWAYS
Gtk.PolicyType.NEVER
```

La API inicial no expone `GTK_POLICY_EXTERNAL`.

---

### 5.9 Cursor

| CLRS | Nombre nativo |
|---|---|
| `"normal"` | `default` |
| `"puntero"` | `pointer` |
| `"texto"` | `text` |
| `"espera"` | `wait` |
| `"cruz"` | `crosshair` |
| `"mover"` | `move` |
| `"prohibido"` | `not-allowed` |

Es una lista cerrada. No se admiten otros nombres CSS ni imágenes.

### 5.10 Posición de la insignia

```text
"inicio"
"fin"
```

Es la esquina superior del control donde va el distintivo.

---

## 6. Propiedades comunes a `Gtk.Widget`

Los siguientes nombres están disponibles para todos los componentes de este catálogo cuya clase GTK derive de `Gtk.Widget`.

No se aplican a:

```text
AlertDialog
FileDialog
Tooltip
Menu
ContextMenu
```

| Propiedad CLRS | Tipo | Acceso | GTK |
|---|---|---:|---|
| `visible` | Lógico | RW | `GtkWidget:visible` |
| `habilitado` | Lógico | RW | `GtkWidget:sensitive` |
| `opacidad` | Número `0..1` | RW | `GtkWidget:opacity` |
| `ancho_minimo` | Entero `>= -1` | RW | `GtkWidget:width-request` |
| `alto_minimo` | Entero `>= -1` | RW | `GtkWidget:height-request` |
| `expandir_horizontal` | Lógico | RW | `GtkWidget:hexpand` |
| `expandir_vertical` | Lógico | RW | `GtkWidget:vexpand` |
| `alineacion_horizontal` | Cadena enumerada | RW | `GtkWidget:halign` |
| `alineacion_vertical` | Cadena enumerada | RW | `GtkWidget:valign` |
| `margen_superior` | Entero `0..32767` | RW | `GtkWidget:margin-top` |
| `margen_inferior` | Entero `0..32767` | RW | `GtkWidget:margin-bottom` |
| `margen_inicio` | Entero `0..32767` | RW | `GtkWidget:margin-start` |
| `margen_fin` | Entero `0..32767` | RW | `GtkWidget:margin-end` |
| `enfocable` | Lógico | RW | `GtkWidget:focusable` |
| `cursor` | Cadena enumerada o Nulo | RW | `GtkWidget.set_cursor_from_name` |

`ancho_minimo = -1` y `alto_minimo = -1` restauran el comportamiento natural de GTK.

Los márgenes tienen el máximo de GTK, que ignora en silencio un número mayor.

GTK guarda `opacidad` con menos precisión. `Obtener` devuelve el número que escribió el programa mientras GTK conserve ese valor.

`cursor` empieza en `NULO`: el componente usa su cursor propio o hereda el de su contenedor. Asignar `NULO` devuelve ese estado. GTK cambia por su cuenta el cursor de los campos de texto y de las etiquetas seleccionables; el runtime repone el que pidió el programa. En los campos también lo aplica al widget interno que recibe el puntero.

---

## 7. Acciones comunes a widgets

### 7.1 `Mostrar`

```clrs
Mostrar(componente)
```

Para un widget ordinario:

```text
GtkWidget.show()
```

Para `Window` y `ApplicationWindow` el runtime debe preferir:

```text
GtkWindow.present()
```

porque representa correctamente la presentación de una ventana de nivel superior.

---

### 7.2 `Ocultar`

```clrs
Ocultar(componente)
```

Mapeo conceptual:

```text
GtkWidget.hide()
```

---

### 7.3 `Enfocar`

```clrs
resultado = Enfocar(componente)
```

**Retorno**

```text
Lógico
```

Mapeo conceptual:

```text
GtkWidget.grab_focus()
```

---

## 8. Eventos comunes de entrada

Estos eventos son opcionales para cualquier componente derivado de `Gtk.Widget`.

El runtime crea el controlador o gesto **solamente cuando el programa conecta el evento**.

### 8.1 Eventos de puntero

| Evento CLRS | Callback | Backend GTK |
|---|---|---|
| `puntero_entro` | `funcion(id, x, y)` | `GtkEventControllerMotion::enter` |
| `puntero_salio` | `funcion(id)` | `GtkEventControllerMotion::leave` |
| `puntero_movido` | `funcion(id, x, y)` | `GtkEventControllerMotion::motion` |

`x` y `y` son números en coordenadas del widget.

### 8.2 Gestos de presión

| Evento CLRS | Callback | Backend GTK |
|---|---|---|
| `presionado` | `funcion(id, veces, x, y, boton)` | `GtkGestureClick::pressed` |
| `liberado` | `funcion(id, veces, x, y, boton)` | `GtkGestureClick::released` |

`boton` utiliza la numeración de botones de puntero de GDK.

Estos eventos no reemplazan eventos semánticos como `"clic"` de `Button`.

### 8.3 Teclado

| Evento CLRS | Callback | Backend GTK |
|---|---|---|
| `tecla_presionada` | `funcion(id, tecla, codigo, modificadores[])` | `GtkEventControllerKey::key-pressed` |
| `tecla_liberada` | `funcion(id, tecla, codigo, modificadores[])` | `GtkEventControllerKey::key-released` |

`tecla` es el nombre normalizado disponible para el keyval cuando GTK puede resolverlo.

`codigo` conserva el código físico informado por GDK.

`modificadores` es un arreglo de cadenas normalizadas, por ejemplo:

```clrs
["shift", "control"]
```

Para `tecla_presionada`, si la función devuelve `VERDAD`, el runtime considera manejado el evento cuando el backend permita detener su propagación.

---

# 9. Configuración global de tema

La configuración estética general de una aplicación CLRS se delega al sistema de temas de GTK.

La API inicial **no expone** propiedades públicas como:

```text
color_fondo
color_texto
fuente
borde
radio_borde
css
```

sobre los componentes.

El programador se concentra en:

```text
estructura
estado
eventos
funcionalidad
```

mientras GTK determina la presentación visual mediante su sistema de temas.

La configuración de tema es **global para la sesión GUI del programa** y no pertenece a un componente individual.

---

## 9.1 Comportamiento predeterminado

Si el programa no llama ninguna función de tema:

```clrs
Principal()
    VentanaAplicacion(
        "principal",
        "Aplicación"
    )

    Mostrar(
        "principal"
    )
```

CLRS no debe establecer manualmente un tema ni una paleta.

GTK utiliza la configuración normal disponible en el entorno.

---

## 9.2 `EstablecerTema`

```clrs
EstablecerTema(nombre)
```

**Parámetros**

```text
nombre : Cadena
```

Ejemplo:

```clrs
EstablecerTema(
    "Adwaita"
)
```

La función establece el nombre del tema GTK utilizado por la sesión GUI.

Mapeo conceptual:

```text
Gtk.Settings
    ↓
gtk-theme-name
```

El nombre se trata como un nombre de tema GTK, no como un enum cerrado definido por CLRS.

Por tanto no debe existir una lista fija del lenguaje como:

```text
"tema_1"
"tema_2"
"tema_3"
```

La disponibilidad real de un tema puede depender de la plataforma y del entorno GTK.

### Retorno

```text
ninguno
```

### Validación

Debe rechazarse:

```text
valor no Cadena
Cadena vacía
```

### Semántica

La función afecta a la sesión GUI completa.

No se asocia a:

```text
Window
Button
Entry
otro componente
```

El runtime debe aplicar el cambio mediante `Gtk.Settings` y permitir que GTK vuelva a calcular estilos según su mecanismo normal.

---

## 9.3 `ObtenerTema`

```clrs
tema = ObtenerTema()
```

**Retorno**

```text
Cadena
```

Devuelve el nombre de tema GTK que la sesión está utilizando en ese momento.

Mapeo conceptual:

```text
Gtk.Settings
    ↓
gtk-theme-name
```

Ejemplo:

```clrs
tema = ObtenerTema()

escribir tema
```

---

## 9.4 `EstablecerModoTema`

```clrs
EstablecerModoTema(modo)
```

La API pública normaliza tres valores:

```text
"sistema"
"claro"
"oscuro"
```

### `"sistema"`

CLRS deja de imponer una preferencia explícita de modo y permite que el entorno GTK determine la variante aplicable.

### `"claro"`

Solicita una presentación clara cuando el backend GTK y el tema seleccionado dispongan de una variante compatible.

### `"oscuro"`

Solicita una presentación oscura cuando el backend GTK y el tema seleccionado dispongan de una variante compatible.

### Retorno

```text
ninguno
```

### Importante

`EstablecerModoTema` expresa una **preferencia global de apariencia**, no sustituye al nombre del tema.

Por ejemplo:

```clrs
EstablecerTema(
    "Adwaita"
)

EstablecerModoTema(
    "oscuro"
)
```

representa:

```text
tema base = Adwaita
preferencia = oscuro
```

No debe interpretarse como un segundo nombre de tema independiente.

### Compatibilidad GTK 4.10

El catálogo mantiene GTK 4.10 como mínimo.

La implementación no debe depender obligatoriamente de propiedades de preferencia de color introducidas en versiones posteriores de GTK.

El runtime puede utilizar el mecanismo de variante/tema compatible con la versión efectiva, siempre que preserve la semántica pública:

```text
"sistema"
"claro"
"oscuro"
```

y no eleve silenciosamente el mínimo GTK.

---

## 9.5 `ObtenerModoTema`

Se incorpora también la consulta simétrica:

```clrs
modo = ObtenerModoTema()
```

**Retorno**

```text
Cadena
```

Valores normalizados:

```text
"sistema"
"claro"
"oscuro"
```

El resultado representa la preferencia que CLRS mantiene para la sesión GUI, no necesariamente una inspección perfecta de todos los detalles internos del tema GTK.

Si el programa nunca ha establecido una preferencia:

```text
"sistema"
```

es el valor inicial.

---

## 9.6 Orden de aplicación

Se recomienda configurar el tema antes de crear la interfaz:

```clrs
Principal()
    EstablecerTema(
        "Adwaita"
    )

    EstablecerModoTema(
        "oscuro"
    )

    VentanaAplicacion(
        "principal",
        "Aplicación"
    )

    Boton(
        "aceptar",
        "Aceptar"
    )

    Contener(
        "principal",
        "aceptar"
    )

    Mostrar(
        "principal"
    )
```

No obstante, las funciones deben seguir siendo válidas después de haber creado widgets.

GTK puede volver a aplicar estilos a los componentes existentes.

---

## 9.7 Tema inexistente o no cargable

La API debe distinguir entre:

```text
nombre inválido desde CLRS
```

y:

```text
tema solicitado no disponible/cargable por GTK
```

Cuando el runtime pueda detectar de forma fiable que el tema no existe o no puede cargarse, debe producir un error GUI controlado.

Cuando GTK aplique un fallback propio sin ofrecer una señal fiable de fallo, CLRS no debe inventar una garantía que GTK no proporciona.

La implementación y las pruebas deben documentar el comportamiento real de la versión GTK soportada.

---

## 9.8 Tema y JavaScript exportado

Las funciones de tema forman parte del runtime GUI canónico.

Por tanto deben comportarse igual en:

```text
ejecución administrada por CLRS
JavaScript exportado
```

El proyecto exportado no depende de VS Code para decidir el tema.

Ejemplo:

```clrs
EstablecerTema(
    "Adwaita"
)
```

queda materializado en el comportamiento de `programa.js`.

Si el programa no establece un tema, el JavaScript exportado utiliza la configuración GTK del equipo donde se ejecute.

---

## 9.9 Tema y `programKey`

La preferencia de tema pertenece conceptualmente a la sesión GUI del programa.

Debe asociarse al estado privado de la ejecución:

```text
programKey
    ↓
GuiRuntimeSession
    ├── themeName
    ├── themeMode
    ├── application
    └── components
```

No se almacena como variable global compartida entre ejecuciones independientes de CLRS.

Si GTK expone ciertas configuraciones por display o proceso, el runtime debe preservar la semántica de aislamiento hasta donde lo permita el backend.

---

## 9.10 No exponer CSS en la primera versión

La primera API no incorpora:

```text
ESTABLECER_CSS
CARGAR_CSS
CLASE_CSS
ESTILO
COLOR
FUENTE
```

Esto es deliberado.

El objetivo de la primera integración es:

> permitir que el estudiante construya estructura y comportamiento mientras GTK conserva la responsabilidad estética mediante temas.

Una futura API de estilos puede añadirse mediante una especificación independiente sin alterar esta frontera.

---

# 10. Catálogo de componentes

---

## 9.1 `Window`

### Función de creación

```clrs
Ventana(
    id,
    titulo
)
```

**Parámetros**

```text
id     : IdentificadorGUI
titulo : Cadena
```

**GTK**

```text
Gtk.Window
```

La función crea y registra una ventana general.

### Propiedades específicas

Además de las propiedades comunes de `Gtk.Widget`:

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `titulo` | Cadena | RW | `GtkWindow:title` |
| `ancho` | Entero `>= -1` | RW | tamaño predeterminado |
| `alto` | Entero `>= -1` | RW | tamaño predeterminado |
| `redimensionable` | Lógico | RW | `GtkWindow:resizable` |
| `modal` | Lógico | RW | `GtkWindow:modal` |
| `decorada` | Lógico | RW | `GtkWindow:decorated` |
| `cerrable` | Lógico | RW | `GtkWindow:deletable` |
| `ocultar_al_cerrar` | Lógico | RW | `GtkWindow:hide-on-close` |
| `maximizada` | Lógico | R | estado de ventana |
| `pantalla_completa` | Lógico | R | estado de ventana |
| `activa` | Lógico | R | `GtkWindow:is-active` |

`ancho` y `alto` corresponden al tamaño predeterminado solicitado, no al tamaño efectivo instantáneo asignado por el compositor.

### Acciones

```clrs
Contener(ventana, componente)
Quitar(ventana, componente)

Cerrar(ventana)
Maximizar(ventana)
Minimizar(ventana)
PantallaCompleta(ventana)
Restaurar(ventana)
```

Mapeos principales:

```text
Contener            → GtkWindow.set_child()
Cerrar              → GtkWindow.close()
Maximizar           → GtkWindow.maximize()
Minimizar           → GtkWindow.minimize()
PantallaCompleta   → GtkWindow.fullscreen()
Restaurar           → unfullscreen + unmaximize + unminimize según estado
```

Una ventana sólo admite un hijo principal mediante `Contener`.

`Cerrar` funciona igual si la ventana todavía no se ha mostrado: produce `cerrar` y, si nadie lo impide, la cierra. `GtkWindow.close()` no hace nada en ese caso, y el runtime emite la petición por su cuenta.

### Eventos

| Evento | Callback | GTK |
|---|---|---|
| `cerrar` | `funcion(id)` | `GtkWindow::close-request` |

Si el callback de `cerrar` devuelve:

```text
VERDAD → impedir el cierre
FALSO/Nulo → permitir el comportamiento normal
```

---

## 9.2 `ApplicationWindow`

### Función de creación

```clrs
VentanaAplicacion(
    id,
    titulo
)
```

**GTK**

```text
Gtk.ApplicationWindow
```

`Gtk.ApplicationWindow` hereda de `Gtk.Window` y se integra con `Gtk.Application`.

El runtime administra internamente la aplicación GTK de la ejecución.

### Propiedades

Hereda todo el catálogo público de `Window`.

La API inicial no expone `show-menubar`, acciones `GAction` ni modelos de menú porque dichos conceptos todavía no forman parte del catálogo.

### Acciones

Las mismas que `Window`.

### Eventos

Los mismos que `Window`.

---

## 9.3 `Label`

### Función de creación

```clrs
Etiqueta(
    id,
    texto
)
```

**GTK**

```text
Gtk.Label
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkLabel:label` / texto literal |
| `seleccionable` | Lógico | RW | `GtkLabel:selectable` |
| `ajuste_linea` | Lógico | RW | `GtkLabel:wrap` |
| `modo_ajuste` | Cadena enumerada | RW | `GtkLabel:wrap-mode` |
| `justificacion` | Cadena enumerada | RW | `GtkLabel:justify` |
| `elipsis` | Cadena enumerada | RW | `GtkLabel:ellipsize` |
| `ancho_caracteres` | Entero `>= -1` | RW | `GtkLabel:width-chars` |

La API inicial trata `texto` como texto literal. No interpreta automáticamente Pango markup.

### Eventos específicos

Ninguno en el catálogo inicial.

Los eventos genéricos de entrada continúan disponibles.

---

## 9.4 `Entry`

### Función de creación

```clrs
CampoEntrada(id)
```

**GTK**

```text
Gtk.Entry
```

### Propiedades específicas

`Gtk.Entry` implementa `Gtk.Editable`; el runtime utiliza esa interfaz para las propiedades de edición.

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkEditable:text` |
| `marcador` | Cadena o Nulo | RW | `GtkEntry:placeholder-text` |
| `editable` | Lógico | RW | `GtkEditable:editable` |
| `longitud_maxima` | Entero `0..65535` | RW | `GtkEntry:max-length` |
| `ancho_caracteres` | Entero `>= -1` | RW | `GtkEditable:width-chars` |
| `alineacion_texto` | Número `0..1` | RW | `GtkEditable:xalign` |
| `marco` | Lógico | RW | `GtkEntry:has-frame` |

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `cambio` | `funcion(id, texto)` | `GtkEditable::changed` |
| `activar` | `funcion(id, texto)` | `GtkEntry::activate` |

`activar` representa normalmente la activación mediante Enter.

`longitud_maxima` cuenta caracteres y descarta los que sobran, al escribir y también al asignar `texto`. Con `0` sólo queda el máximo de GTK, unos 65 500 caracteres. `alineacion_texto` se lee como se escribió, igual que `opacidad`.

---

## 9.5 `PasswordEntry`

### Función de creación

```clrs
CampoContrasena(id)
```

**GTK**

```text
Gtk.PasswordEntry
```

Debe utilizarse `Gtk.PasswordEntry` en lugar de simular una contraseña mediante `Gtk.Entry`, porque GTK incorpora comportamiento específico para secretos.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkEditable:text` |
| `marcador` | Cadena o Nulo | RW | `GtkPasswordEntry:placeholder-text` |
| `editable` | Lógico | RW | `GtkEditable:editable` |
| `mostrar_revelar` | Lógico | RW | `GtkPasswordEntry:show-peek-icon` |
| `activar_predeterminado` | Lógico | RW | `GtkPasswordEntry:activates-default` |

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `cambio` | `funcion(id, texto)` | `GtkEditable::changed` |
| `activar` | `funcion(id, texto)` | `GtkPasswordEntry::activate` |

El runtime no debe imprimir, registrar ni incluir automáticamente el contenido de una contraseña en diagnósticos técnicos.

---

## 9.6 `TextView`

### Función de creación

```clrs
AreaTexto(id)
```

**GTK**

```text
Gtk.TextView
```

El `Gtk.TextBuffer` asociado permanece oculto para CLRS.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkTextBuffer` |
| `editable` | Lógico | RW | `GtkTextView:editable` |
| `modo_ajuste` | Cadena enumerada | RW | `GtkTextView:wrap-mode` |
| `monoespaciado` | Lógico | RW | `GtkTextView:monospace` |
| `acepta_tabulador` | Lógico | RW | `GtkTextView:accepts-tab` |
| `cursor_visible` | Lógico | RW | `GtkTextView:cursor-visible` |
| `sobrescritura` | Lógico | RW | `GtkTextView:overwrite` |

Para `modo_ajuste`, `"ninguno"` se traduce a `Gtk.WrapMode.NONE`.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `cambio` | `funcion(id, texto)` | `GtkTextBuffer::changed` |

El evento se conecta al buffer, no a una señal ficticia de `Gtk.TextView`.

---

## 9.7 `Button`

### Función de creación

```clrs
Boton(
    id,
    texto
)
```

**GTK**

```text
Gtk.Button
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkButton:label` |
| `icono` | Cadena o Nulo | RW | `GtkButton:icon-name` |
| `marco` | Lógico | RW | `GtkButton:has-frame` |

`texto` e `icono` representan las formas simples de contenido soportadas por CLRS.

Si se cambia entre texto e icono, el runtime debe mantener un resultado determinista y no exponer el `child` GTK arbitrario. Cada uno sustituye al otro. Asignar `Nulo` a `icono` quita el icono; si no hay ninguno, no cambia nada y el texto se conserva. Lo mismo vale para `ToggleButton` y `LinkButton`.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `clic` | `funcion(id)` | `GtkButton::clicked` |
| `activar` | `funcion(id)` | `GtkButton::activate` |

`clic` es un evento semántico del botón y es distinto de los eventos genéricos `presionado` y `liberado`.

---

## 9.8 `CheckButton`

### Función de creación

```clrs
Casilla(
    id,
    texto
)
```

**GTK**

```text
Gtk.CheckButton
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkCheckButton:label` |
| `activo` | Lógico | RW | `GtkCheckButton:active` |
| `indeterminado` | Lógico | RW | `GtkCheckButton:inconsistent` |

Una casilla siempre es independiente. Las opciones excluyentes usan [`RadioButton`](#925-radiobutton).

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `alternado` | `funcion(id, activo)` | `GtkCheckButton::toggled` |
| `activar` | `funcion(id)` | `GtkCheckButton::activate` |

---

## 9.9 `ToggleButton`

### Función de creación

```clrs
BotonAlternable(
    id,
    texto
)
```

**GTK**

```text
Gtk.ToggleButton
```

### Propiedades específicas

Hereda las propiedades simples de `Button` y agrega:

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `activo` | Lógico | RW | `GtkToggleButton:active` |
| `grupo` | IdentificadorGUI o Nulo | RW | `GtkToggleButton:group` |

`grupo` sólo acepta otro `ToggleButton`.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `clic` | `funcion(id)` | heredado de `GtkButton::clicked` |
| `alternado` | `funcion(id, activo)` | `GtkToggleButton::toggled` |

---

## 9.10 `LinkButton`

### Función de creación

```clrs
Enlace(
    id,
    uri,
    texto
)
```

**Parámetros**

```text
id    : IdentificadorGUI
uri   : Cadena
texto : Cadena
```

**GTK**

```text
Gtk.LinkButton
```

### Propiedades específicas

Hereda las propiedades públicas simples de `Button` y agrega:

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `uri` | Cadena | RW | `GtkLinkButton:uri` |
| `visitado` | Lógico | RW | `GtkLinkButton:visited` |

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `clic` | `funcion(id)` | heredado de `GtkButton::clicked` |
| `activar_enlace` | `funcion(id, uri)` | `GtkLinkButton::activate-link` |

Si el callback de `activar_enlace` devuelve `VERDAD`, se considera que el programa manejó el enlace y puede impedirse la apertura predeterminada.

Si devuelve `FALSO` o Nulo, se permite el comportamiento predeterminado de GTK.

---

## 9.11 `SpinButton`

### Función de creación

```clrs
CampoNumerico(
    id,
    minimo,
    maximo,
    incremento
)
```

**Validación**

```text
minimo <= maximo
incremento > 0
```

El argumento `incremento` inicializa la propiedad `paso`. Se llama distinto porque `paso` es una palabra reservada del ciclo `para`; la propiedad conserva su nombre porque se usa como cadena.

**GTK**

```text
Gtk.SpinButton
gtk_spin_button_new_with_range()
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `valor` | Número | RW | `GtkSpinButton` |
| `minimo` | Número | RW | rango |
| `maximo` | Número | RW | rango |
| `paso` | Número `> 0` | RW | incremento |
| `decimales` | Entero `>= 0` | RW | `digits` |
| `solo_numeros` | Lógico | RW | `numeric` |
| `ajustar_saltos` | Lógico | RW | `snap-to-ticks` |
| `ciclico` | Lógico | RW | `wrap` |

Escribir un `valor` fuera del intervalo `[minimo, maximo]` produce `CLRS_GUI_INVALID_PROPERTY_VALUE` y no cambia el control. `Gtk.SpinButton` lo recortaría sin avisar, por lo que el runtime lo comprueba antes.

Modificar `minimo` o `maximo` debe conservar el otro límite y volver a configurar el rango. Si el valor actual queda fuera, se ajusta al límite más cercano.

Modificar `paso` conserva un incremento de página interno definido por el runtime.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `valor_cambiado` | `funcion(id, valor)` | `GtkSpinButton::value-changed` |
| `activar` | `funcion(id, valor)` | `GtkSpinButton::activate` |

---

## 9.12 `Scale`

### Función de creación

```clrs
Deslizador(
    id,
    orientacion,
    minimo,
    maximo,
    incremento
)
```

Como en `CampoNumerico`, el argumento `incremento` inicializa la propiedad `paso` y un `valor` fuera del intervalo se rechaza.

**GTK**

```text
Gtk.Scale
gtk_scale_new_with_range()
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | `GtkOrientable:orientation` |
| `valor` | Número | RW | `GtkRange` |
| `minimo` | Número | RW | rango |
| `maximo` | Número | RW | rango |
| `paso` | Número `> 0` | RW | incremento |
| `decimales` | Entero `>= 0` | RW | `GtkScale:digits` |
| `mostrar_valor` | Lógico | RW | `GtkScale:draw-value` |
| `posicion_valor` | Cadena enumerada | RW | `GtkScale:value-pos` |
| `mostrar_origen` | Lógico | RW | `GtkScale:has-origin` |
| `invertido` | Lógico | RW | `GtkRange:inverted` |

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `valor_cambiado` | `funcion(id, valor)` | `GtkRange::value-changed` |

---

## 9.13 `ProgressBar`

### Función de creación

```clrs
BarraProgreso(id)
```

**GTK**

```text
Gtk.ProgressBar
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | `GtkOrientable:orientation` |
| `progreso` | Número `0..1` | RW | `GtkProgressBar:fraction` |
| `texto` | Cadena o Nulo | RW | `GtkProgressBar:text` |
| `mostrar_texto` | Lógico | RW | `GtkProgressBar:show-text` |
| `invertido` | Lógico | RW | `GtkProgressBar:inverted` |
| `paso_pulso` | Número `0..1` | RW | `GtkProgressBar:pulse-step` |

### Acción específica

```clrs
PulsarProgreso(id)
```

Mapeo:

```text
GtkProgressBar.pulse()
```

Esta acción permite utilizar el modo de actividad indeterminada de la barra.

### Eventos específicos

Ninguno en el catálogo inicial.

---

## 9.14 `Spinner`

### Función de creación

```clrs
IndicadorCarga(id)
```

**GTK**

```text
Gtk.Spinner
```

La instancia se crea detenida.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `activo` | Lógico | R | `GtkSpinner:spinning` |

El estado se modifica mediante acciones y no mediante `Establecer`.

### Acciones específicas

```clrs
Iniciar(id)
Parar(id)
```

Mapeo:

```text
Iniciar → GtkSpinner.start()
Parar   → GtkSpinner.stop()
```

### Eventos específicos

Ninguno.

---

## 9.15 `DropDown`

### Función de creación

```clrs
ListaDesplegable(
    id,
    opciones[]
)
```

Cada opción debe ser una `Cadena`.

**GTK**

```text
Gtk.DropDown
gtk_drop_down_new_from_strings()
```

El runtime administra internamente el modelo de cadenas.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `opciones` | Arreglo de Cadena | RW | modelo interno |
| `seleccion` | Entero | RW | `GtkDropDown:selected` |
| `valor` | Cadena o Nulo | R | item seleccionado |
| `busqueda` | Lógico | RW | `GtkDropDown:enable-search` |
| `mostrar_flecha` | Lógico | RW | `GtkDropDown:show-arrow` |

CLRS normaliza:

```text
seleccion = -1
```

como «sin selección», aunque GTK utilice internamente `GTK_INVALID_LIST_POSITION`.

Si se reemplaza `opciones`, la selección se conserva sólo cuando el índice continúa siendo válido; en caso contrario pasa a `-1`.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `seleccion_cambiada` | `funcion(id, indice, valor)` | `notify::selected` |
| `activar` | `funcion(id)` | `GtkDropDown::activate` |

Cuando no existe selección:

```text
indice = -1
valor = Nulo
```

---

## 9.16 `Calendar`

### Función de creación

```clrs
SelectorFecha(id)
```

**GTK**

```text
Gtk.Calendar
```

### Representación de fecha

CLRS utiliza:

```clrs
[anio, mes, dia]
```

Ejemplo:

```clrs
[2026, 9, 9]
```

El mes visible para CLRS siempre utiliza:

```text
1 .. 12
```

aunque APIs históricas de GTK hayan utilizado `0 .. 11` para propiedades individuales.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `fecha` | `[Entero, Entero, Entero]` | RW | `GtkCalendar` + `GDateTime` |
| `mostrar_dias_semana` | Lógico | RW | `show-day-names` |
| `mostrar_encabezado` | Lógico | RW | `show-heading` |
| `mostrar_numeros_semana` | Lógico | RW | `show-week-numbers` |

La implementación compatible con GTK 4.10 debe preferir las operaciones de fecha disponibles en esa versión y no depender de setters agregados en GTK posteriores.

### Acciones específicas

```clrs
MarcarDia(id, dia)
DesmarcarDia(id, dia)
LimpiarMarcas(id)
```

`dia` debe estar entre `1` y `31`; GTK determina si tiene sentido dentro del mes actual.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `fecha_cambiada` | `funcion(id, fecha[])` | síntesis sobre señales de calendario |

El runtime puede sintetizar `fecha_cambiada` a partir de:

```text
day-selected
next-month
next-year
prev-month
prev-year
```

y siempre entrega la fecha normalizada `[anio, mes, dia]`.

---

## 9.17 `Image`

### Función de creación

```clrs
Imagen(
    id,
    archivo
)
```

**Parámetros**

```text
archivo : Cadena
```

**GTK**

```text
Gtk.Image
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `archivo` | Cadena | W | `GtkImage.set_from_file()` |
| `icono` | Cadena o Nulo | RW | `GtkImage:icon-name` |
| `tamano_pixel` | Entero `>= -1` | RW | `GtkImage:pixel-size` |

`archivo` e `icono` son fuentes alternativas.

Establecer una nueva fuente reemplaza la anterior. Asignar `Nulo` a `icono` sólo quita un icono: no borra la imagen de un archivo, que se retira con `LimpiarImagen`.

`tamano_pixel = -1` permite que GTK utilice el tamaño natural/configurado.

La API inicial conserva deliberadamente `Gtk.Image`; no sustituye silenciosamente el componente por `Gtk.Picture`.

### Acciones específicas

```clrs
LimpiarImagen(id)
```

Mapeo:

```text
GtkImage.clear()
```

### Eventos específicos

Ninguno.

---

## 9.18 `Box`

### Función de creación

```clrs
Caja(
    id,
    orientacion,
    separacion
)
```

**GTK**

```text
Gtk.Box
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | `GtkOrientable:orientation` |
| `separacion` | Entero `>= 0` | RW | `GtkBox:spacing` |
| `homogeneo` | Lógico | RW | `GtkBox:homogeneous` |

### Acciones específicas

```clrs
Anexar(caja, componente)
Preponer(caja, componente)
Quitar(caja, componente)
```

Mapeo:

```text
Anexar   → GtkBox.append()
Preponer → GtkBox.prepend()
Quitar   → GtkBox.remove()
```

Un componente ya contenido por otro padre debe producir un error controlado o ser retirado de forma explícita antes de anexarse; el runtime no debe reparentarlo silenciosamente.

### Eventos específicos

Ninguno.

---

## 9.19 `Grid`

### Función de creación

```clrs
Cuadricula(id)
```

**GTK**

```text
Gtk.Grid
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `separacion_filas` | Entero `0..32767` | RW | `GtkGrid:row-spacing` |
| `separacion_columnas` | Entero `0..32767` | RW | `GtkGrid:column-spacing` |
| `filas_homogeneas` | Lógico | RW | `GtkGrid:row-homogeneous` |
| `columnas_homogeneas` | Lógico | RW | `GtkGrid:column-homogeneous` |

### Acción `Colocar`

```clrs
Colocar(
    cuadricula,
    componente,
    columna,
    fila,
    ancho,
    alto
)
```

**Validación**

```text
columna : Entero >= 0
fila    : Entero >= 0
ancho   : Entero > 0
alto    : Entero > 0
```

Mapeo:

```text
GtkGrid.attach(
    child,
    columna,
    fila,
    ancho,
    alto
)
```

### Acción `Quitar`

```clrs
Quitar(
    cuadricula,
    componente
)
```

Mapeo:

```text
GtkGrid.remove()
```

### Eventos específicos

Ninguno.

---

## 9.20 `ScrolledWindow`

### Función de creación

```clrs
ContenedorDesplazable(id)
```

**GTK**

```text
Gtk.ScrolledWindow
```

GTK inserta internamente un `GtkViewport` cuando el hijo no implementa `GtkScrollable`; CLRS no debe exponer ese detalle.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `politica_horizontal` | Cadena enumerada | RW | `hscrollbar-policy` |
| `politica_vertical` | Cadena enumerada | RW | `vscrollbar-policy` |
| `desplazamiento_cinetico` | Lógico | RW | `kinetic-scrolling` |
| `desplazamiento_superpuesto` | Lógico | RW | `overlay-scrolling` |
| `marco` | Lógico | RW | `has-frame` |
| `ancho_contenido_minimo` | Entero `>= -1` | RW | `min-content-width` |
| `alto_contenido_minimo` | Entero `>= -1` | RW | `min-content-height` |
| `ancho_contenido_maximo` | Entero `>= -1` | RW | `max-content-width` |
| `alto_contenido_maximo` | Entero `>= -1` | RW | `max-content-height` |

### Acciones específicas

```clrs
Contener(
    desplazable,
    componente
)

Quitar(
    desplazable,
    componente
)
```

Sólo puede existir un hijo principal.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `borde_alcanzado` | `funcion(id, borde)` | `GtkScrolledWindow::edge-reached` |
| `borde_excedido` | `funcion(id, borde)` | `GtkScrolledWindow::edge-overshot` |

`borde` se normaliza como:

```text
"izquierda"
"derecha"
"arriba"
"abajo"
```

---

## 9.21 `ListBox`

### Función de creación

```clrs
CuadroLista(id)
```

El nombre `CuadroLista` evita confundir este componente con los arreglos de datos de CLRS.

**GTK**

```text
Gtk.ListBox
```

`Gtk.ListBox` puede recibir widgets normales mediante `append`; GTK crea internamente `GtkListBoxRow` cuando es necesario.

CLRS no expone `GtkListBoxRow` como componente separado en el catálogo inicial.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `modo_seleccion` | Cadena enumerada | RW | `selection-mode` |
| `activar_un_clic` | Lógico | RW | `activate-on-single-click` |
| `separadores` | Lógico | RW | `show-separators` |
| `seleccion` | Número o Arreglo | RW | selección normalizada |

Semántica de `seleccion`:

```text
modo "ninguno"  → Obtener devuelve Nulo
modo "unica"    → Entero o -1
modo "explorar" → Entero o -1
modo "multiple" → Arreglo de enteros
```

Para `Establecer`:

```text
"unica"/"explorar" → recibe Entero
"multiple"          → recibe Arreglo de Enteros
```

### Acciones específicas

```clrs
Anexar(lista, componente)
Preponer(lista, componente)
Quitar(lista, componente)
```

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `fila_activada` | `funcion(id, indice)` | `GtkListBox::row-activated` |
| `seleccion_cambiada` | `funcion(id, seleccion)` | `row-selected` / `selected-rows-changed` |

El runtime convierte `GtkListBoxRow` en el índice lógico visible para CLRS.

---

## 9.22 `ColumnView`

### Función de creación

```clrs
Tabla(
    id,
    columnas[]
)
```

Ejemplo:

```clrs
Tabla(
    "usuarios",
    ["Nombre", "Edad", "Activo"]
)
```

**GTK**

```text
Gtk.ColumnView
```

### 9.22.1 Abstracción deliberada

`Gtk.ColumnView` requiere:

- un `Gtk.SelectionModel`;
- un modelo de elementos;
- `Gtk.ColumnViewColumn`;
- factories de celdas.

Estos objetos no se exponen a CLRS.

El runtime debe construirlos internamente y conservar un modelo real compatible con el framework de listas de GTK.

No es válido implementar `Tabla` dibujando una tabla falsa con `Gtk.Grid` mientras el registro declare que el componente es `ColumnView`.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `columnas` | Arreglo de Cadena | RW | columnas/factories internos |
| `datos` | Arreglo bidimensional | RW | modelo interno |
| `modo_seleccion` | Cadena enumerada | RW | `Gtk.SelectionModel` |
| `seleccion` | Número o Arreglo | RW | modelo de selección |
| `reordenable` | Lógico | RW | `GtkColumnView:reorderable` |
| `separadores_filas` | Lógico | RW | `show-row-separators` |
| `separadores_columnas` | Lógico | RW | `show-column-separators` |
| `activar_un_clic` | Lógico | RW | `single-click-activate` |
| `seleccion_arrastre` | Lógico | RW | `enable-rubberband` |

### 9.22.2 Formato de `datos`

```clrs
[
    ["Ana", 24, VERDAD],
    ["Luis", 31, FALSO]
]
```

Cada fila debe tener el mismo número de celdas que `columnas`.

Las celdas iniciales admiten:

```text
Cadena
Número
Lógico
Nulo
```

El runtime presenta cada valor con el mismo texto que `escribir`: `VERDAD`, `FALSO`, `NULO`, los números y las cadenas sin comillas.

No se exponen widgets de celda individuales.

### 9.22.3 Selección

La propiedad `seleccion` sigue el mismo contrato normalizado que `ListBox`.

### Acciones específicas

```clrs
AnexarFila(
    vista,
    fila[]
)

QuitarFila(
    vista,
    indice
)

LimpiarFilas(vista)
```

Las acciones modifican el modelo interno conservando `Gtk.ColumnView` y sus factories.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `fila_activada` | `funcion(id, indice, fila[])` | `GtkColumnView::activate` |
| `seleccion_cambiada` | `funcion(id, seleccion)` | `Gtk.SelectionModel::selection-changed` |

---

## 9.23 `AlertDialog`

### Función de creación

```clrs
DialogoAlerta(
    id,
    mensaje
)
```

**GTK**

```text
Gtk.AlertDialog
```

Disponible desde GTK 4.10.

No deriva de `Gtk.Widget`.

Por ello no admite:

```text
visible
márgenes
alineación
Mostrar(widget)
Ocultar(widget)
eventos genéricos de puntero
eventos genéricos de teclado
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `mensaje` | Cadena | RW | `message` |
| `detalle` | Cadena o Nulo | RW | `detail` |
| `botones` | Arreglo de Cadena | RW | `buttons` |
| `boton_cancelar` | Entero | RW | `cancel-button` |
| `boton_predeterminado` | Entero | RW | `default-button` |
| `modal` | Lógico | RW | `modal` |

`boton_cancelar` y `boton_predeterminado` utilizan índices base cero.

`-1` significa que no se define dicho botón.

Un índice distinto de `-1` debe estar dentro de `botones`.

### Acción `MostrarAlerta`

```clrs
MostrarAlerta(
    dialogo,
    ventana
)
```

`ventana` acepta:

```text
IdentificadorGUI de Window
IdentificadorGUI de ApplicationWindow
Nulo
```

Mapeo:

```text
GtkAlertDialog.show()
```

No espera una respuesta.

### Acción `ElegirAlerta`

```clrs
respuesta = ElegirAlerta(
    dialogo,
    ventana
)
```

**Retorno**

```text
Entero
```

Mapeo:

```text
GtkAlertDialog.choose()
GtkAlertDialog.choose_finish()
```

El resultado es el índice del botón elegido.

Si el diálogo se cancela y no existe `boton_cancelar`, el resultado normalizado es:

```text
-1
```

Esto coincide con el comportamiento documentado de `gtk_alert_dialog_choose_finish()`.

### Eventos específicos

Ninguno.

La respuesta se obtiene mediante la acción asincrónica `ElegirAlerta`.

---

## 9.24 `FileDialog`

### Función de creación

```clrs
DialogoArchivo(id)
```

**GTK**

```text
Gtk.FileDialog
```

Disponible desde GTK 4.10.

Es un objeto GObject asincrónico y no un widget.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `titulo` | Cadena o Nulo | RW | `title` |
| `etiqueta_aceptar` | Cadena o Nulo | RW | `accept-label` |
| `modal` | Lógico | RW | `modal` |
| `archivo_inicial` | Cadena o Nulo | RW | `initial-file` |
| `carpeta_inicial` | Cadena o Nulo | RW | `initial-folder` |
| `nombre_inicial` | Cadena o Nulo | RW | `initial-name` |
| `filtros` | Arreglo | RW | `GtkFileFilter` + lista interna |
| `filtro_predeterminado` | Entero | RW | `default-filter` normalizado |

### 9.24.1 Formato de filtros

CLRS utiliza:

```clrs
[
    [
        "Imágenes",
        ["*.png", "*.jpg", "*.jpeg"]
    ],
    [
        "Texto",
        ["*.txt", "*.md"]
    ]
]
```

Cada filtro se representa como:

```text
[nombre, patrones[]]
```

El runtime crea los `Gtk.FileFilter` correspondientes.

`filtro_predeterminado` utiliza un índice base cero.

`-1` significa «sin filtro predeterminado explícito».

Los filtros sólo se usan al elegir archivos: Windows no los admite al elegir carpetas.

### 9.24.2 Rutas locales

La API pública de archivos de CLRS trabaja con rutas.

Por ello, `FileDialog` devuelve cadenas de rutas locales y no objetos `Gio.File`.

Si GTK devuelve un recurso que no puede representarse como ruta local, el runtime debe producir un error controlado de recurso no local en lugar de exponer el objeto GIO.

### Acciones

#### `AbrirArchivo`

```clrs
ruta = AbrirArchivo(
    dialogo,
    ventana
)
```

**Retorno**

```text
Cadena o Nulo
```

`Nulo` significa cancelación normal del usuario.

La función **no lee el archivo**; únicamente selecciona una ruta.

---

#### `AbrirArchivos`

```clrs
rutas = AbrirArchivos(
    dialogo,
    ventana
)
```

**Retorno**

```text
Arreglo de Cadena
```

Cancelación:

```clrs
[]
```

---

#### `GuardarArchivo`

```clrs
ruta = GuardarArchivo(
    dialogo,
    ventana
)
```

**Retorno**

```text
Cadena o Nulo
```

La función selecciona un destino.

No crea ni escribe el archivo por sí misma.

---

#### `ElegirCarpeta`

```clrs
ruta = ElegirCarpeta(
    dialogo,
    ventana
)
```

**Retorno**

```text
Cadena o Nulo
```

---

#### `ElegirCarpetas`

```clrs
rutas = ElegirCarpetas(
    dialogo,
    ventana
)
```

**Retorno**

```text
Arreglo de Cadena
```

Cancelación:

```clrs
[]
```

### Eventos específicos

Ninguno.

Las operaciones se expresan mediante las acciones asincrónicas del diálogo.

---

## 9.25 `RadioButton`

### Función de creación

```clrs
BotonRadio(
    id,
    texto,
    grupo
)
```

`grupo` es una cadena no vacía que comparten las opciones excluyentes. No es el identificador de un componente y sólo vale dentro de la ejecución.

**GTK**

```text
Gtk.CheckButton
```

GTK dibuja como casilla un `Gtk.CheckButton` sin grupo. El runtime conserva por cada grupo un botón interno, que no se muestra ni se registra, y une a él todas las opciones. Así una opción sola también se dibuja como radio y ninguna depende de cuál se creó primero.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkCheckButton:label` |
| `activo` | Lógico | RW | `GtkCheckButton:active` |
| `grupo` | Cadena no vacía | R | grupo interno |

`activo` empieza en `FALSO`. Activar una opción desactiva la anterior de su grupo. Asignar `FALSO` a la opción activa deja el grupo sin selección; pulsarla otra vez no.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `alternado` | `funcion(id, activo)` | `GtkCheckButton::toggled` |

Al cambiar de opción se avisa una vez a cada control que cambió: primero al que se desactiva y después al que se activa. Cuando se ejecuta el primer callback, el grupo ya tiene su estado final.

---

## 9.26 `Switch`

### Función de creación

```clrs
Interruptor(id)
```

**GTK**

```text
Gtk.Switch
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `activo` | Lógico | RW | `GtkSwitch:active` |

`activo` empieza en `FALSO`. El estado de transición de `Gtk.Switch` no se expone.

Un interruptor tiene un tamaño fijo y rellenar el espacio lo deforma. Por eso empieza con `alineacion_horizontal` en `"inicio"` y `alineacion_vertical` en `"centro"`, no en `"rellenar"` como los demás componentes.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `alternado` | `funcion(id, activo)` | `notify::active` |

---

## 9.27 `Group`

### Función de creación

```clrs
Grupo(
    id,
    titulo
)
```

**GTK**

```text
Gtk.Frame
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `titulo` | Cadena | RW | `GtkFrame:label` |

Un `titulo` vacío quita la leyenda y conserva el marco; se lee como `""`.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo. Un grupo delimita controles y no crea exclusión entre ellos: eso lo decide el `grupo` de `BotonRadio`.

### Eventos específicos

Ninguno.

---

## 9.28 `Expander`

### Función de creación

```clrs
Expandible(
    id,
    titulo
)
```

**GTK**

```text
Gtk.Expander
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `titulo` | Cadena | RW | `GtkExpander:label` |
| `expandido` | Lógico | RW | `GtkExpander:expanded` |

`expandido` empieza en `FALSO`. Cerrar la sección conserva el hijo y su estado. Mientras está cerrada, GTK retira el hijo del árbol visible y `Enfocar` sobre él devuelve `FALSO`; para CLRS sigue siendo hijo del `Expandible`.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo, esté abierta o cerrada la sección.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `alternado` | `funcion(id, expandido)` | `notify::expanded` |

---

## 9.29 `Separator`

### Función de creación

```clrs
Separador(
    id,
    orientacion
)
```

**GTK**

```text
Gtk.Separator
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | `GtkOrientable:orientation` |

`orientacion` es la de la línea visible: dentro de una `Caja` vertical se usa `"horizontal"`. No recibe el foco ni cambia el tamaño de lo que separa.

### Eventos específicos

Ninguno.

---

## 9.30 `Heading`

### Función de creación

```clrs
Encabezado(
    id,
    texto
)
```

**GTK**

```text
Gtk.Label
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkLabel:label` |
| `nivel` | Entero `1..3` | RW | estilo interno y `GtkAccessible:level` |

`nivel` empieza en `1`, el más grande. El tamaño lo define un estilo interno, así que la jerarquía es la misma con cualquier tema. El componente se anuncia como encabezado de ese nivel a las tecnologías de apoyo. El texto es literal, sin marcas, y se parte en varias líneas si no cabe.

### Eventos específicos

Ninguno.

---

## 9.31 `Tooltip`

### Función de creación

```clrs
AyudaEmergente(
    id,
    destino,
    texto
)
```

No es un widget: usa la ayuda del propio destino. No admite propiedades ni eventos comunes, `Mostrar` ni `Anexar`.

`destino` es cualquier componente visual o una ventana. Un diálogo u otra ayuda produce `CLRS_GUI_WRONG_COMPONENT_TYPE`, y una segunda ayuda para el mismo destino, `CLRS_GUI_TARGET_CONFLICT`.

**GTK**

```text
Gtk.Widget
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `destino` | Cadena, ID de un componente | R | relación interna |
| `texto` | Cadena | RW | `GtkWidget:tooltip-text` |
| `habilitado` | Lógico | RW | `GtkWidget:has-tooltip` |

`habilitado` empieza en `VERDAD`. Un texto vacío o `habilitado` en `FALSO` suspenden la ayuda, y el destino no muestra ninguna; en un `Enlace` tampoco la que GTK pone por defecto con su dirección. GTK decide cuándo aparece y cuándo desaparece. El texto es literal, sin marcas.

La ayuda dura lo mismo que su destino: no hay una acción para retirarla, y al cerrarse el destino su identificador deja de existir.

### Eventos específicos

Ninguno.

---

## 9.32 `Badge`

### Función de creación

```clrs
Insignia(
    id,
    texto
)
```

**GTK**

```text
Gtk.Overlay
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `texto` | Cadena | RW | `GtkLabel:label` de la pieza interna |
| `posicion` | Cadena enumerada | RW | `GtkWidget:halign` de la pieza interna |

Sin hijo, el distintivo va centrado como una etiqueta y `posicion` no tiene efecto. Con un hijo se superpone a su esquina superior. El componente reserva un margen de ese lado para no tapar el contenido, y lo conserva cuando `texto` queda vacío, de modo que el hijo no se mueve.

El distintivo no recibe el puntero ni el foco: los clics llegan al hijo. Conecta los eventos en el hijo. Su significado debe poder leerse, por ejemplo con una `AyudaEmergente`; el color no basta.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo. En el contenedor exterior se anexa la insignia, no el hijo.

### Eventos específicos

Ninguno.

---

## 9.33 `TimePicker`

### Función de creación

```clrs
SelectorHora(id)
```

**GTK**

```text
Gtk.Box
```

Contiene un campo numérico interno por cada parte de la hora, con dos cifras y valores cíclicos. Ninguno se registra ni avisa por su cuenta.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `valor` | `[Entero, Entero]` o `[Entero, Entero, Entero]` | RW | `GtkSpinButton:value` de las piezas internas |

`valor` es `[hora, minuto]` o `[hora, minuto, segundo]`, con la hora entre `0` y `23` y los demás entre `0` y `59`. Empieza en `[0, 0]`. La longitud escrita decide si se muestran los segundos, y la lectura conserva esa forma. Un valor fuera del dominio se rechaza completo.

`Enfocar` lleva el foco a la hora. `enfocable` se aplica a todas las piezas.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `valor_cambiado` | `funcion(id, valor[])` | piezas internas |

Entrega la hora completa. Una asignación que cambia varias partes es un solo evento, y añadir o quitar los segundos también es un cambio.

---

## 9.34 `ComboBox`

### Función de creación

```clrs
CuadroCombinado(
    id,
    opciones[]
)
```

Cada opción debe ser una `Cadena`. `opciones` puede estar vacío y tener textos repetidos.

**GTK**

```text
Gtk.Box
```

Contiene un `Gtk.Entry`, un botón y una lista en un `Gtk.Popover`. No usa `Gtk.ComboBoxText`, obsoleto desde GTK 4.10.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `opciones` | Arreglo de Cadena | RW | modelo interno |
| `texto` | Cadena | RW | `GtkEditable:text` |
| `marcador` | Cadena o Nulo | RW | `GtkEntry:placeholder-text` |
| `seleccion` | Entero | RW | modelo interno |

`texto` empieza en `""` y `seleccion`, en `-1`. Las dos se mantienen de acuerdo:

- Asignar un índice copia el texto de esa opción. Asignar `-1` quita la selección y conserva el texto. Un índice fuera de `opciones` produce un error.
- Un texto igual al de una opción la selecciona; con textos repetidos, la primera. Si la opción ya elegida tiene ese texto, conserva su índice.
- Reemplazar `opciones` conserva el texto y repite la búsqueda.

El índice es siempre la posición en `opciones`, no en la lista filtrada.

### Lista de sugerencias

Escribir muestra las opciones que contienen el texto, sin distinguir mayúsculas; el botón y la flecha abajo las muestran todas. El foco permanece en el campo. Las flechas recorren la lista, `Entrar` acepta la opción señalada y `Escape` cierra la lista sin aceptar. También la cierra pulsar fuera, pasar a otro componente o cambiar de ventana. Los textos son literales, sin marcas.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `cambio` | `funcion(id, texto)` | campo interno |
| `seleccion_cambiada` | `funcion(id, indice, valor)` | modelo interno |
| `activar` | `funcion(id, texto)` | `GtkEntry::activate` o elegir una opción |

Ocurren en ese orden, sin importar cuál se conectó primero. Los dos primeros sólo avisan si el texto o el índice cambiaron; `valor` es `Nulo` con `indice = -1`. Una asignación nunca produce `activar`.

---

## 9.35 `Tabs`

### Función de creación

```clrs
Pestanas(id)
```

**GTK**

```text
Gtk.Notebook
```

Cada página va dentro de una pieza interna, para que ocultar el contenido no oculte su pestaña.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `cantidad` | Entero | R | número de páginas |
| `seleccion` | Entero | RW | `GtkNotebook:page` |

Con páginas siempre hay una elegida; `seleccion` es `-1` sólo cuando no hay ninguna. Asignar `-1` con páginas, o un índice fuera de ellas, produce `CLRS_GUI_INVALID_PROPERTY_VALUE`. Si los títulos no caben, las pestañas se desplazan.

### Acciones específicas

`AgregarSeccion(id, titulo, contenido)` agrega una página al final. La primera queda elegida y las demás no cambian la elección. `titulo` es una `Cadena` no vacía y literal, sin marcas; `contenido`, un componente visual sin padre.

`Quitar(id, contenido)` retira la página de ese contenido. Si era la elegida, pasa a serlo la siguiente, o la anterior si era la última. Si estaba antes, el índice se ajusta.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `seleccion_cambiada` | `funcion(id, indice)` | cambio de índice o de página |

También avisa si otra página ocupa el lugar de la elegida con el mismo índice.

---

## 9.36 `Accordion`

### Función de creación

```clrs
Acordeon(id)
```

**GTK**

```text
Gtk.Box
```

Contiene un `Gtk.Expander` interno por sección. El propio componente cierra la sección anterior al abrir otra.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `cantidad` | Entero | R | número de secciones |
| `seleccion` | Entero | RW | modelo interno |

`seleccion` es el índice de la única sección abierta, o `-1` si todas están cerradas. Empieza en `-1`. Un índice fuera de las secciones produce `CLRS_GUI_INVALID_PROPERTY_VALUE`.

### Acciones específicas

`AgregarSeccion(id, titulo, contenido)` agrega una sección cerrada al final, con las mismas reglas que en `Pestanas`. `Quitar(id, contenido)` la retira: si era la abierta, `seleccion` queda en `-1`; si estaba antes, el índice se ajusta.

Si el foco está dentro de la sección que se cierra, pasa a la cabecera de la que se abre, o a la suya si no se abre otra.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `seleccion_cambiada` | `funcion(id, indice)` | modelo interno |

Cambiar de sección es un solo evento, y cerrar la abierta entrega `-1`.

---

## 9.37 `Dialog`

### Función de creación

```clrs
Dialogo(
    id,
    titulo,
    padre
)
```

`padre` es una `Ventana`, una `VentanaAplicacion`, otro `Dialogo` o `NULO`. No cambia después de crearlo.

**GTK**

```text
Gtk.Window
```

No usa `Gtk.Dialog`, obsoleto desde GTK 4.10.

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `titulo` | Cadena | RW | `GtkWindow:title` |
| `ancho` | Entero | RW | `GtkWindow:default-width` |
| `alto` | Entero | RW | `GtkWindow:default-height` |
| `redimensionable` | Lógico | RW | `GtkWindow:resizable` |
| `modal` | Lógico | RW | `GtkWindow:modal` |
| `padre` | Cadena, ID de una ventana, o Nulo | R | `GtkWindow:transient-for` |

`modal` empieza en `VERDAD`. Las demás propiedades de ventana no existen en un diálogo.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo, y `Cerrar`. No admite `Maximizar`, `Minimizar`, `PantallaCompleta` ni `Restaurar`.

### Ciclo de vida

- Empieza oculto y `Mostrar` no espera una respuesta.
- `Cerrar`, el botón de cierre y `Escape` producen `cerrar` y después lo ocultan. Conserva su contenido, sus propiedades y sus conexiones. `Cerrar` sobre un diálogo oculto no hace nada.
- `Ocultar` y ocultar su padre lo ocultan sin `cerrar`.
- Termina cuando se cierra su padre, y su identificador deja de existir. Sin padre, dura lo mismo que la sesión.
- Oculto no mantiene vivo el programa; visible, sí.

### Eventos específicos

| Evento | Callback | GTK |
|---|---|---|
| `cerrar` | `funcion(id)` | `GtkWindow::close-request` |

Requiere respuesta inmediata: `VERDAD` lo deja abierto.

---

## 9.38 `Menu`

### Función de creación

```clrs
Menu(
    id,
    titulo,
    opciones
)
```

No es un widget: no admite propiedades ni eventos comunes, `Mostrar` ni un lugar en `Caja`. Sólo se ve dentro de una `BarraMenu`.

**GTK**

```text
Gio.Menu
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `titulo` | Cadena | RW | rótulo del submenú |
| `opciones` | Arreglo de cadenas no vacías | RW | `GMenu` |
| `habilitado` | Lógico | RW | `GSimpleAction:enabled` |

`habilitado` empieza en `VERDAD`. Con `habilitado` en `FALSO` o sin opciones, el título aparece atenuado y no se puede elegir nada. Es un menú plano: no hay submenús, separadores ni atajos. Los textos son literales, sin marcas, y un guion bajo se muestra tal cual.

Asignar `opciones` sustituye las anteriores, aunque el menú esté abierto, y no produce eventos.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `opcion_activada` | `funcion(id, indice, texto)` | acción interna |

Ocurre una vez por cada opción que elige el usuario, con el puntero o el teclado. `indice` distingue opciones con el mismo texto. Cerrar el menú sin elegir no lo produce.

---

## 9.39 `MenuBar`

### Función de creación

```clrs
BarraMenu(id)
```

**GTK**

```text
Gtk.PopoverMenuBar
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `cantidad` | Entero | R | número de menús |

`Enfocar` lleva el foco al primer título que se puede abrir. `enfocable` en `FALSO` lo impide para todos los títulos.

### Acciones específicas

`Anexar`, `Preponer` y `Quitar`, sólo con componentes `Menu`; cualquier otro produce `CLRS_GUI_WRONG_COMPONENT_TYPE`. Un menú que ya está en una barra produce `CLRS_GUI_PARENT_CONFLICT`. `Quitar` lo deja libre, con sus propiedades y conexiones. Los menús que contiene una barra se cierran con ella.

### Eventos específicos

Ninguno. `opcion_activada` se conecta a cada menú.

---

## 9.40 `ContextMenu`

### Función de creación

```clrs
MenuContextual(
    id,
    destino,
    opciones
)
```

No es un widget. `destino` es cualquier componente visual o una ventana, con las mismas reglas que en `AyudaEmergente`: un solo menú contextual por destino, y dura lo mismo que él.

**GTK**

```text
Gtk.PopoverMenu
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `destino` | Cadena, ID de un componente | R | relación interna |
| `opciones` | Arreglo de cadenas no vacías | RW | `GMenu` |
| `habilitado` | Lógico | RW | `GSimpleAction:enabled` |

`opciones` y `habilitado` tienen las mismas reglas que en `Menu`. Sin opciones o con `habilitado` en `FALSO`, no se abre.

### Apertura

- Con el botón derecho, junto al puntero. En una pantalla táctil, con una pulsación larga, salvo en los campos de texto y las etiquetas.
- Con la tecla Menú o con `Shift` + `F10`, si el foco está en el destino o en algo que contiene.
- Si un componente y su contenedor tienen menú, se abre el del componente.
- `CampoEntrada`, `CampoContrasena`, `AreaTexto`, `CampoNumerico`, `CuadroCombinado`, `SelectorHora` y una `Etiqueta` seleccionable conservan su menú de edición, y las opciones se agregan al final. En un `Enlace`, este menú sustituye al que copia su dirección.
- El destino recibe `presionado` como siempre, pero no `liberado`, porque el menú ya está abierto.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `opcion_activada` | `funcion(id, indice, texto)` | acción interna |

`id` es el del menú contextual, no el de su destino.

---

## 9.41 `Breadcrumbs`

### Función de creación

```clrs
MigasPan(
    id,
    ruta
)
```

**GTK**

```text
Gtk.Box
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Backend |
|---|---|---:|---|
| `ruta` | Arreglo de cadenas no vacías | RW | botones y etiqueta internos |
| `actual` | Cadena o Nulo | R | último elemento de `ruta` |

`ruta` va de la raíz al lugar actual y puede estar vacía; entonces `actual` es `NULO`. Los textos son literales. Es una ruta lógica: el runtime no la relaciona con archivos. Asignarla no produce eventos. Si el foco estaba en un elemento, se conserva en la ruta nueva mientras quede alguno que se pueda elegir.

`Enfocar` lleva el foco al primer elemento que se puede elegir y devuelve `FALSO` si no hay ninguno. `enfocable` en `FALSO` lo impide para todos.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `elemento_activado` | `funcion(id, indice, texto)` | botones internos |

Ocurre al elegir cualquier elemento anterior al último, que es informativo. `indice` distingue elementos con el mismo texto. El componente no cambia `ruta` por su cuenta.

---

## 9.42 `Toolbar`

### Función de creación

```clrs
BarraHerramientas(id)
```

**GTK**

```text
Gtk.Box
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | GTK |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | `GtkOrientable:orientation` |
| `separacion` | Entero `>= 0` | RW | `GtkBox:spacing` |

Empieza `horizontal` y con una separación de `4`. Cambiar `orientacion` no cambia la de los separadores que contiene.

### Acciones específicas

`Anexar`, `Preponer` y `Quitar`, sólo con `Button`, `ToggleButton`, `LinkButton` y `Separator`; cualquier otro produce `CLRS_GUI_WRONG_COMPONENT_TYPE`. El orden de los hijos es también el del tabulador.

### Eventos específicos

Ninguno. Los eventos se conectan a cada hijo.

---

## 9.43 `Scrollbar`

### Función de creación

```clrs
BarraDesplazamiento(
    id,
    orientacion
)
```

Es un control autónomo que maneja un número. Para desplazar un componente se usa `ContenedorDesplazable`.

**GTK**

```text
Gtk.Scrollbar
Gtk.Adjustment
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Valor inicial | GTK |
|---|---|---:|---|---|
| `orientacion` | Cadena enumerada | RW | argumento | `GtkOrientable:orientation` |
| `minimo` | Número | RW | `0` | `GtkAdjustment:lower` |
| `maximo` | Número | RW | `100` | `GtkAdjustment:upper` menos la página |
| `valor` | Número | RW | `0` | `GtkAdjustment:value` |
| `paso` | Número `> 0` | RW | `1` | `GtkAdjustment:step-increment` |
| `pagina` | Número `> 0` | RW | `10` | `GtkAdjustment:page-size` y `page-increment` |

`maximo` es el último valor alcanzable. Un `minimo` mayor que `maximo` y un `valor` fuera del intervalo se rechazan sin cambiar nada. Un cambio de límites válido lleva `valor` al límite más cercano si quedó fuera. Arrastrar y usar la rueda puede dar valores con decimales.

Se puede enfocar desde el principio. Las flechas avanzan un `paso`; `RePág` y `AvPág`, una `pagina`; `Inicio` y `Fin` van a los límites.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `valor_cambiado` | `funcion(id, valor)` | `GtkAdjustment::value-changed` |

Ocurre sólo si cambió el valor, también cuando lo ajusta un cambio de límites.

---

## 9.44 `Tree`

### Función de creación

```clrs
ListaJerarquica(id)
```

**GTK**

```text
Gtk.ListView
Gtk.TreeListModel
Gtk.SingleSelection
Gtk.TreeExpander
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Valor inicial | Backend |
|---|---|---:|---|---|
| `datos` | Arreglo de `[clave, padre, texto]` | RW | `[]` | modelo propio y `GtkTreeListModel` |
| `seleccion` | Cadena no vacía o Nulo | RW | `NULO` | `GtkSingleSelection:selected` |
| `expandidos` | Arreglo de cadenas no vacías | RW | `[]` | `GtkTreeListRow:expanded` |

En `datos`, `clave` es una cadena no vacía y única; `padre`, `NULO` o la clave de un elemento anterior, lo que impide los ciclos; `texto`, una cadena literal que puede repetirse. Puede haber varias raíces. Los elementos con el mismo padre conservan su orden.

`expandidos` contiene claves de ramas, es decir, de elementos con hijos, sin repetir. Se lee en el orden de `datos` e incluye las ramas abiertas que están dentro de otra plegada: GTK las olvida y el modelo propio las recuerda.

Un valor inválido se rechaza completo con `CLRS_GUI_INVALID_PROPERTY_VALUE` y no cambia nada: una clave vacía, repetida o inexistente, un padre posterior o una clave de `expandidos` que no es de una rama.

El elemento elegido nunca queda dentro de una rama plegada:

- asignar `seleccion` abre sus antecesores y lo pone a la vista;
- plegar una rama que lo contiene, el usuario o el programa, elige la rama plegada más externa;
- asignar `datos` conserva la selección y las ramas abiertas cuyas claves siguen siendo válidas, y abre los antecesores nuevos del elemento elegido. Si su clave ya no existe, `seleccion` es `NULO`.

### Teclado y foco

Las flechas de arriba y abajo recorren las filas visibles. La derecha abre una rama o va a su primer hijo; la izquierda la pliega o va a la rama que contiene el elemento. `Entrar` activa el elemento. `Ctrl` + clic sobre el elegido quita la selección. El tabulador sale de la lista en GTK 4.12 o posterior; en GTK 4.10 recorre sus filas.

`Enfocar` lleva el foco al elemento elegido o, si no hay ninguno, al primero. Si la fila con el foco desaparece, el foco pasa a la rama que la oculta, a la selección o al primer elemento, por ese orden.

### Eventos específicos

| Evento | Callback | Backend |
|---|---|---|
| `expansion_cambiada` | `funcion(id, expandidos)` | `GtkTreeListModel::items-changed` y modelo propio |
| `seleccion_cambiada` | `funcion(id, clave)` | `GtkSingleSelection::selection-changed` y modelo propio |
| `elemento_activado` | `funcion(id, clave, texto)` | `GtkListView::activate` |

Los dos primeros ocurren sólo si cambió su valor, una vez por cambio y con el estado ya definitivo; si cambian ambos, primero `expansion_cambiada`. `clave` es `NULO` si se quitó la selección. `elemento_activado` sólo lo produce el usuario, en ramas y en elementos sin hijos.

---

# 11. Tabla resumida de factories

| CLRS | Componente | GTK |
|---|---|---|
| `Ventana(id, titulo)` | Window | `Gtk.Window` |
| `VentanaAplicacion(id, titulo)` | ApplicationWindow | `Gtk.ApplicationWindow` |
| `Etiqueta(id, texto)` | Label | `Gtk.Label` |
| `CampoEntrada(id)` | Entry | `Gtk.Entry` |
| `CampoContrasena(id)` | PasswordEntry | `Gtk.PasswordEntry` |
| `AreaTexto(id)` | TextView | `Gtk.TextView` |
| `Boton(id, texto)` | Button | `Gtk.Button` |
| `Casilla(id, texto)` | CheckButton | `Gtk.CheckButton` |
| `BotonAlternable(id, texto)` | ToggleButton | `Gtk.ToggleButton` |
| `Enlace(id, uri, texto)` | LinkButton | `Gtk.LinkButton` |
| `CampoNumerico(id, minimo, maximo, incremento)` | SpinButton | `Gtk.SpinButton` |
| `Deslizador(id, orientacion, minimo, maximo, incremento)` | Scale | `Gtk.Scale` |
| `BarraProgreso(id)` | ProgressBar | `Gtk.ProgressBar` |
| `IndicadorCarga(id)` | Spinner | `Gtk.Spinner` |
| `ListaDesplegable(id, opciones[])` | DropDown | `Gtk.DropDown` |
| `SelectorFecha(id)` | Calendar | `Gtk.Calendar` |
| `Imagen(id, archivo)` | Image | `Gtk.Image` |
| `Caja(id, orientacion, separacion)` | Box | `Gtk.Box` |
| `Cuadricula(id)` | Grid | `Gtk.Grid` |
| `ContenedorDesplazable(id)` | ScrolledWindow | `Gtk.ScrolledWindow` |
| `CuadroLista(id)` | ListBox | `Gtk.ListBox` |
| `Tabla(id, columnas[])` | ColumnView | `Gtk.ColumnView` |
| `DialogoAlerta(id, mensaje)` | AlertDialog | `Gtk.AlertDialog` |
| `DialogoArchivo(id)` | FileDialog | `Gtk.FileDialog` |
| `BotonRadio(id, texto, grupo)` | RadioButton | `Gtk.CheckButton` |
| `Interruptor(id)` | Switch | `Gtk.Switch` |
| `Grupo(id, titulo)` | Group | `Gtk.Frame` |
| `Expandible(id, titulo)` | Expander | `Gtk.Expander` |
| `Separador(id, orientacion)` | Separator | `Gtk.Separator` |
| `Encabezado(id, texto)` | Heading | `Gtk.Label` |
| `AyudaEmergente(id, destino, texto)` | Tooltip | `Gtk.Widget` |
| `Insignia(id, texto)` | Badge | `Gtk.Overlay` |
| `SelectorHora(id)` | TimePicker | `Gtk.Box` |
| `CuadroCombinado(id, opciones[])` | ComboBox | `Gtk.Box` |
| `Pestanas(id)` | Tabs | `Gtk.Notebook` |
| `Acordeon(id)` | Accordion | `Gtk.Box` |
| `Dialogo(id, titulo, padre)` | Dialog | `Gtk.Window` |
| `Menu(id, titulo, opciones[])` | Menu | `Gio.Menu` |
| `BarraMenu(id)` | MenuBar | `Gtk.PopoverMenuBar` |
| `MenuContextual(id, destino, opciones[])` | ContextMenu | `Gtk.PopoverMenu` |
| `MigasPan(id, ruta[])` | Breadcrumbs | `Gtk.Box` |
| `BarraHerramientas(id)` | Toolbar | `Gtk.Box` |
| `BarraDesplazamiento(id, orientacion)` | Scrollbar | `Gtk.Scrollbar` |
| `ListaJerarquica(id)` | Tree | `Gtk.ListView` |

---

# 12. Tabla resumida de acciones

| Acción | Componentes principales |
|---|---|
| `Mostrar` | todos los widgets |
| `Ocultar` | todos los widgets |
| `Enfocar` | todos los widgets |
| `Contener` | Window, ApplicationWindow, Dialog, ScrolledWindow, Group, Expander, Badge |
| `Quitar` | Window, ApplicationWindow, Dialog, Box, Grid, ScrolledWindow, ListBox, Group, Expander, Badge, Tabs, Accordion, MenuBar, Toolbar |
| `Anexar` | Box, ListBox, MenuBar, Toolbar |
| `Preponer` | Box, ListBox, MenuBar, Toolbar |
| `Colocar` | Grid |
| `AgregarSeccion` | Tabs, Accordion |
| `Cerrar` | Window, ApplicationWindow, Dialog |
| `Maximizar` | Window, ApplicationWindow |
| `Minimizar` | Window, ApplicationWindow |
| `PantallaCompleta` | Window, ApplicationWindow |
| `Restaurar` | Window, ApplicationWindow |
| `PulsarProgreso` | ProgressBar |
| `Iniciar` | Spinner |
| `Parar` | Spinner |
| `MarcarDia` | Calendar |
| `DesmarcarDia` | Calendar |
| `LimpiarMarcas` | Calendar |
| `LimpiarImagen` | Image |
| `AnexarFila` | ColumnView |
| `QuitarFila` | ColumnView |
| `LimpiarFilas` | ColumnView |
| `MostrarAlerta` | AlertDialog |
| `ElegirAlerta` | AlertDialog |
| `AbrirArchivo` | FileDialog |
| `AbrirArchivos` | FileDialog |
| `GuardarArchivo` | FileDialog |
| `ElegirCarpeta` | FileDialog |
| `ElegirCarpetas` | FileDialog |

La coincidencia de un nombre como `Parar` en más de un tipo no implica reflexión. El runtime resuelve primero el tipo registrado y después consulta el catálogo de acciones permitido para ese tipo.

Las funciones globales de tema quedan fuera de esta tabla porque no operan sobre un componente:

| Función global | Propósito |
|---|---|
| `EstablecerTema(nombre)` | Seleccionar el nombre del tema GTK de la sesión |
| `ObtenerTema()` | Consultar el nombre de tema vigente |
| `EstablecerModoTema(modo)` | Establecer `"sistema"`, `"claro"` u `"oscuro"` |
| `ObtenerModoTema()` | Consultar la preferencia normalizada de modo |

---

# 13. Reglas de contención

La API debe validar la jerarquía de widgets.

### 12.1 Un solo padre GTK

Un widget no puede pertenecer simultáneamente a dos padres.

Esto debe rechazarse:

```clrs
Caja(
    "a",
    "vertical",
    5
)

Caja(
    "b",
    "vertical",
    5
)

Boton(
    "x",
    "Aceptar"
)

Anexar("a", "x")
Anexar("b", "x")
```

La segunda operación no debe reparentar silenciosamente `x`.

### 12.2 Contenedores de un hijo

```text
Window
ApplicationWindow
Dialog
ScrolledWindow
Group
Expander
Badge
```

admiten un único hijo mediante `Contener`.

Si ya existe un hijo, otro `Contener` debe fallar hasta que se retire explícitamente con `Quitar`.

### 12.3 Contenedores múltiples

```text
Box
Grid
ListBox
Tabs
Accordion
MenuBar
Toolbar
```

admiten múltiples hijos según las reglas de sus acciones. `MenuBar` sólo admite `Menu`, y `Toolbar`, sólo `Button`, `ToggleButton`, `LinkButton` y `Separator`.

### 12.4 Componentes no contenibles

```text
AlertDialog
FileDialog
Tooltip
Menu
ContextMenu
```

no son widgets y no pueden utilizarse como hijos, salvo un `Menu` en una `MenuBar`. Tampoco las ventanas, incluido `Dialog`.

---

# 14. Reglas de identidad y referencias entre componentes

Cuando una propiedad o acción recibe otro `IdentificadorGUI`, el runtime debe validar:

1. existencia;
2. pertenencia a la misma `programKey`;
3. tipo esperado;
4. estado válido del componente.

Ejemplo:

```clrs
BotonAlternable(
    "a",
    "A"
)

Boton(
    "b",
    "B"
)

Establecer(
    "a",
    "grupo",
    "b"
)
```

debe fallar porque `"b"` no es `ToggleButton`.

---

# 15. Propiedades sintéticas

Algunas propiedades CLRS no corresponden a una única propiedad GObject.

Ejemplos:

```text
SpinButton.minimo
SpinButton.maximo
SpinButton.paso

Scale.minimo
Scale.maximo
Scale.paso

Calendar.fecha

ListBox.seleccion
ColumnView.datos
ColumnView.seleccion

Tree.datos
Tree.seleccion
Tree.expandidos
```

Estas propiedades son igualmente parte oficial de la API.

El catálogo puede implementar una propiedad mediante:

- uno o varios métodos;
- un objeto auxiliar;
- un modelo;
- un buffer;
- metadatos privados del runtime.

El usuario no debe poder distinguir estas diferencias mediante la API pública.

---

# 16. Eventos sintéticos

También son válidos eventos CLRS que normalizan varios mecanismos GTK.

Ejemplos:

```text
Calendar.fecha_cambiada
DropDown.seleccion_cambiada
TextView.cambio
ColumnView.seleccion_cambiada
```

El catálogo interno debe declarar el mecanismo real, por ejemplo:

```js
{
    evento: "cambio",
    backend: "buffer-signal",
    signal: "changed"
}
```

o:

```js
{
    evento: "tecla_presionada",
    backend: "event-controller-key"
}
```

No debe asumirse que todo evento se implementa mediante:

```js
widget.on("nombre", ...)
```

---

# 17. Catálogo interno recomendado

La estructura exacta es interna, pero debe permitir expresar capacidades compartidas y específicas.

Ejemplo conceptual:

```js
const propiedadesWidget = {
    visible: {
        read: true,
        write: true,
        // ...
    },

    habilitado: {
        read: true,
        write: true,
        // ...
    }
};

const catalogo = {
    Button: {
        widget: true,

        propiedades: {
            ...propiedadesWidget,

            texto: {
                read: true,
                write: true
            },

            marco: {
                read: true,
                write: true
            }
        },

        eventos: {
            clic: {
                backend: "signal",
                signal: "clicked"
            }
        },

        acciones: [
            "Mostrar",
            "Ocultar",
            "Enfocar"
        ]
    }
};
```

El catálogo canónico no debe duplicarse entre:

```text
semántica
hover
runtime
documentación
```

Cuando sea posible, estas superficies deben derivarse de los mismos descriptores fuente o de proyecciones generadas.

---

# 18. Validación de identificadores

Toda factory debe validar:

```text
tipo = Cadena
identificador no vacío
identificador no registrado previamente
```

No se exige ninguna nomenclatura.

Son válidos:

```clrs
Boton(
    "aceptar",
    "Aceptar"
)

Boton(
    "boton principal",
    "Continuar"
)

Boton(
    "x",
    "X"
)
```

La API no interpreta prefijos como:

```text
btn-
comp-
window-
```

---

# 19. Errores normativos

Se recomienda utilizar códigos estables bajo el prefijo:

```text
CLRS_GUI_
```

Como mínimo deben existir equivalentes a:

| Código | Situación |
|---|---|
| `CLRS_GUI_INVALID_ID` | identificador no válido |
| `CLRS_GUI_DUPLICATE_ID` | identificador ya registrado |
| `CLRS_GUI_COMPONENT_NOT_FOUND` | componente inexistente |
| `CLRS_GUI_WRONG_COMPONENT_TYPE` | componente existente pero de tipo incompatible |
| `CLRS_GUI_PROPERTY_NOT_FOUND` | propiedad no catalogada |
| `CLRS_GUI_PROPERTY_READ_ONLY` | escritura sobre propiedad R |
| `CLRS_GUI_PROPERTY_WRITE_ONLY` | lectura sobre propiedad W |
| `CLRS_GUI_INVALID_PROPERTY_VALUE` | dato fuera del dominio permitido |
| `CLRS_GUI_EVENT_NOT_FOUND` | evento no catalogado |
| `CLRS_GUI_ACTION_NOT_SUPPORTED` | acción incompatible |
| `CLRS_GUI_PARENT_CONFLICT` | widget ya contenido por otro padre |
| `CLRS_GUI_TARGET_CONFLICT` | el destino ya tiene un componente de ese tipo, por ejemplo una ayuda o un menú contextual |
| `CLRS_GUI_CHILD_NOT_FOUND` | intento de retirar un hijo que no pertenece al contenedor |
| `CLRS_GUI_INVALID_CALLBACK` | tercer argumento de `Conectar` no es función válida |
| `CLRS_GUI_FILE_NOT_LOCAL` | `Gio.File` sin ruta local representable |
| `CLRS_GUI_DIALOG_RESOURCES_UNAVAILABLE` | faltan los recursos de configuración GTK necesarios para abrir el selector de archivos |
| `CLRS_GUI_INVALID_THEME_NAME` | nombre de tema no válido |
| `CLRS_GUI_THEME_UNAVAILABLE` | tema solicitado no disponible/cargable cuando el backend puede detectarlo |
| `CLRS_GUI_INVALID_THEME_MODE` | modo distinto de `"sistema"`, `"claro"` u `"oscuro"` |

Los mensajes públicos deben estar en español.

Ejemplo:

```text
La propiedad "progreso" no está disponible para Button.
```

No:

```text
TypeError: widget.setFraction is not a function
```

---

# 20. Ejemplo mínimo completo

```clrs
AlPresionar(componente)
    nombre = Obtener(
        "nombre",
        "texto"
    )

    Establecer(
        "resultado",
        "texto",
        "Hola, " + nombre
    )


Principal()
    EstablecerTema(
        "Adwaita"
    )

    EstablecerModoTema(
        "oscuro"
    )

    VentanaAplicacion(
        "principal",
        "Ejemplo"
    )

    Establecer(
        "principal",
        "ancho",
        420
    )

    Establecer(
        "principal",
        "alto",
        220
    )

    Caja(
        "contenido",
        "vertical",
        10
    )

    Establecer(
        "contenido",
        "margen_superior",
        20
    )

    Establecer(
        "contenido",
        "margen_inferior",
        20
    )

    Establecer(
        "contenido",
        "margen_inicio",
        20
    )

    Establecer(
        "contenido",
        "margen_fin",
        20
    )

    Etiqueta(
        "titulo",
        "Escribe tu nombre"
    )

    CampoEntrada(
        "nombre"
    )

    Establecer(
        "nombre",
        "marcador",
        "Nombre"
    )

    Boton(
        "aceptar",
        "Aceptar"
    )

    Etiqueta(
        "resultado",
        ""
    )

    Anexar(
        "contenido",
        "titulo"
    )

    Anexar(
        "contenido",
        "nombre"
    )

    Anexar(
        "contenido",
        "aceptar"
    )

    Anexar(
        "contenido",
        "resultado"
    )

    Contener(
        "principal",
        "contenido"
    )

    Conectar(
        "aceptar",
        "clic",
        AlPresionar
    )

    Mostrar(
        "principal"
    )
```

El programa no manipula ningún objeto GTK.

---

# 21. Ejemplo de diálogo

```clrs
Principal()
    VentanaAplicacion(
        "principal",
        "Archivos"
    )

    DialogoArchivo(
        "selector"
    )

    Establecer(
        "selector",
        "titulo",
        "Seleccionar imagen"
    )

    Establecer(
        "selector",
        "filtros",
        [
            [
                "Imágenes",
                ["*.png", "*.jpg", "*.jpeg"]
            ]
        ]
    )

    ruta = AbrirArchivo(
        "selector",
        "principal"
    )

    si ruta != nulo
        escribir ruta

    Mostrar(
        "principal"
    )
```

`AbrirArchivo` devuelve una ruta; no un `Gio.File`.

---

# 22. Compatibilidad mínima con GTK 4.10

La API pública inicial debe poder implementarse sobre GTK 4.10.

Por esta razón:

- no se deben convertir APIs agregadas después de GTK 4.10 en requisitos involuntarios;
- `AlertDialog` y `FileDialog` establecen el mínimo 4.10;
- cuando GTK haya agregado métodos más modernos posteriormente, el runtime puede utilizarlos condicionalmente, pero debe conservar una ruta compatible con el mínimo declarado;
- una futura elevación del mínimo GTK debe actualizar explícitamente `architecture.md` y este catálogo.

Un ejemplo relevante es `Calendar`: el contrato CLRS usa una propiedad sintética `fecha`, de modo que el runtime puede utilizar la API disponible en la versión efectiva sin filtrar diferencias históricas de mes, `GDateTime` o setters agregados posteriormente.

---

# 23. Funciones que no deben existir como escape a GTK

La primera implementación no debe agregar funciones públicas como:

```text
GTK_SET
GTK_GET
GTK_SIGNAL
GTK_CALL
OBTENER_OBJETO
OBJETO_GTK
EJECUTAR_METODO
ESTABLECER_CSS
CARGAR_CSS
```

Tampoco debe aceptar:

```clrs
Establecer(
    "boton",
    "has-frame",
    VERDAD
)
```

si el catálogo público declara:

```text
"marco"
```

La finalidad del catálogo es mantener una frontera semántica propia de CLRS.

---

# 24. Cambios futuros del catálogo

Una nueva propiedad, evento, acción o componente debe cumplir:

```text
1. tener utilidad clara para el modelo procedural de CLRS;
2. disponer de mapeo estable a GTK;
3. declarar tipos y errores;
4. no exponer objetos GTK;
5. indicar si exige elevar la versión mínima de GTK;
6. incorporarse al catálogo canónico utilizado por runtime e inteligencia del lenguaje;
7. contar con pruebas positivas y negativas.
```

No se debe agregar automáticamente cada miembro que aparezca en una nueva versión de GTK.

El catálogo es deliberadamente **curado**, no un mirror completo de GObject Introspection.

---

# 25. Invariantes de este catálogo

La implementación debe conservar:

1. `Establecer`, `Obtener` y `Conectar` sólo aceptan nombres declarados.
2. El componente real se resuelve antes que la propiedad/evento/acción.
3. Un identificador GUI nunca implica un tipo.
4. Las propiedades comunes sólo se heredan por recursos que sean `Gtk.Widget`.
5. `AlertDialog` y `FileDialog` no reciben capacidades de `Widget`.
6. `TextView.texto` se implementa mediante su buffer.
7. `DropDown.seleccion_cambiada` no se finge como una señal inexistente.
8. Los eventos genéricos de entrada utilizan controladores/gestos de GTK 4.
9. `ColumnView` utiliza internamente el framework de modelos/factories de GTK.
11. Las fechas de `Calendar` se normalizan a `[anio, mes, dia]` con mes `1..12`.
12. Los índices visibles para CLRS son base cero salvo los conceptos naturalmente humanos como día y mes.
13. La cancelación normal de `FileDialog` no se presenta como error.
14. Ninguna función de selección de `FileDialog` lee o escribe archivos automáticamente.
15. Los callbacks reciben identificadores CLRS, nunca instancias GTK.
16. Si el programa no configura tema, CLRS no impone uno.
17. El tema es configuración global de la sesión GUI, no propiedad de un widget.
18. La primera API no expone CSS ni propiedades estéticas arbitrarias.
19. La implementación de `"claro"`/`"oscuro"` debe conservar compatibilidad con GTK 4.10.

---

# 26. Criterios mínimos de pruebas

El catálogo debe contar con pruebas que demuestren como mínimo:

```text
Factory:
- crea el tipo correcto
- rechaza ID duplicado
- rechaza ID no cadena

Propiedad:
- Establecer válido modifica estado
- Obtener válido recupera estado
- propiedad inexistente falla
- propiedad de otro tipo falla
- lectura/escritura inválida falla
- enum inválido falla

Evento:
- Conectar ejecuta callback CLRS
- callback recibe ID original
- datos se normalizan
- evento inexistente falla

Contención:
- Anexar válido funciona
- segundo padre falla
- Quitar valida pertenencia

Diálogos:
- cancelación se normaliza
- elección devuelve índice/ruta
- no se filtran GObject/Gio.File

ColumnView:
- utiliza modelo real
- datos y columnas permanecen sincronizados
- selección se normaliza

Calendar:
- mes CLRS 1..12
- fecha se conserva sobre GTK mínimo soportado

Tema:
- sin funciones de tema → GTK conserva configuración normal
- EstablecerTema actualiza configuración global
- ObtenerTema devuelve el valor vigente
- modo inválido falla
- "sistema"/"claro"/"oscuro" se normalizan
- widgets ya creados reaccionan al cambio cuando GTK lo soporte
- ejecución administrada y exportada conservan la misma semántica
```

---

# 27. Referencias oficiales GTK

Documentación general:

- <https://docs.gtk.org/gtk4/class.Widget.html>
- <https://docs.gtk.org/gtk4/iface.Editable.html>
- <https://docs.gtk.org/gtk4/class.EventControllerKey.html>
- <https://docs.gtk.org/gtk4/class.EventControllerMotion.html>
- <https://docs.gtk.org/gtk4/class.GestureClick.html>
- Gtk.Settings: <https://docs.gtk.org/gtk4/class.Settings.html>
- `gtk-theme-name`: <https://docs.gtk.org/gtk4/property.Settings.gtk-theme-name.html>

Componentes:

- Window: <https://docs.gtk.org/gtk4/class.Window.html>
- ApplicationWindow: <https://docs.gtk.org/gtk4/class.ApplicationWindow.html>
- Label: <https://docs.gtk.org/gtk4/class.Label.html>
- Entry: <https://docs.gtk.org/gtk4/class.Entry.html>
- PasswordEntry: <https://docs.gtk.org/gtk4/class.PasswordEntry.html>
- TextView: <https://docs.gtk.org/gtk4/class.TextView.html>
- TextBuffer: <https://docs.gtk.org/gtk4/class.TextBuffer.html>
- Button: <https://docs.gtk.org/gtk4/class.Button.html>
- CheckButton: <https://docs.gtk.org/gtk4/class.CheckButton.html>
- ToggleButton: <https://docs.gtk.org/gtk4/class.ToggleButton.html>
- LinkButton: <https://docs.gtk.org/gtk4/class.LinkButton.html>
- SpinButton: <https://docs.gtk.org/gtk4/class.SpinButton.html>
- Scale: <https://docs.gtk.org/gtk4/class.Scale.html>
- Range: <https://docs.gtk.org/gtk4/class.Range.html>
- ProgressBar: <https://docs.gtk.org/gtk4/class.ProgressBar.html>
- Spinner: <https://docs.gtk.org/gtk4/class.Spinner.html>
- DropDown: <https://docs.gtk.org/gtk4/class.DropDown.html>
- Calendar: <https://docs.gtk.org/gtk4/class.Calendar.html>
- Image: <https://docs.gtk.org/gtk4/class.Image.html>
- Box: <https://docs.gtk.org/gtk4/class.Box.html>
- Grid: <https://docs.gtk.org/gtk4/class.Grid.html>
- ScrolledWindow: <https://docs.gtk.org/gtk4/class.ScrolledWindow.html>
- ListBox: <https://docs.gtk.org/gtk4/class.ListBox.html>
- ColumnView: <https://docs.gtk.org/gtk4/class.ColumnView.html>
- AlertDialog: <https://docs.gtk.org/gtk4/class.AlertDialog.html>
- FileDialog: <https://docs.gtk.org/gtk4/class.FileDialog.html>

---

# 28. Resumen normativo

La API pública queda organizada así:

```text
CREAR
    ↓
factory específica
    ↓
registro por identificador

CONFIGURAR
    ↓
Establecer / Obtener
    ↓
catálogo tipado

REACCIONAR
    ↓
Conectar
    ↓
señal / buffer / controller / gesture / notify

COMPONER
    ↓
Anexar / Contener / Colocar / Quitar

ACTUAR
    ↓
Mostrar / Cerrar / Iniciar / etc.

CONFIGURAR APARIENCIA GLOBAL
    ↓
EstablecerTema / EstablecerModoTema
    ↓
sistema de temas GTK
```

La regla central de este documento es:

> **Toda capacidad GUI visible en CLRS debe estar declarada explícitamente en el catálogo y traducirse a GTK sin exponer el modelo de objetos GTK al programa; la apariencia general se delega al sistema de temas GTK y sólo se controla mediante configuración global explícita.**
