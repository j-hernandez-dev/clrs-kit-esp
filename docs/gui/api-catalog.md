# Catálogo de API GUI

Las funciones de `clrs.lib.gui` y lo que admite cada componente: cómo se crea, sus propiedades, sus acciones y sus eventos. Faltan
aquí los [cuatro componentes](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/componentes-nuevos.md) que añade la 4.0.0.

Un programa usa estas funciones cuando incluye su biblioteca con `incluir "clrs.lib.gui"`. Los ejemplos omiten esa línea para mostrar
sólo la llamada que explican.

---

## 1. Principios de la API pública

La API GUI debe conservar estas reglas:

1. CLRS permanece procedural.
2. Un componente no es un valor: no hay un tipo para guardarlo.
3. Los componentes se identifican mediante cadenas ordinarias elegidas por el programa.
4. Toda función de creación recibe el identificador como primer argumento.
5. El identificador no determina el tipo.
6. El identificador debe ser único dentro de la ejecución GUI.
7. Ninguna función devuelve un componente.
8. `Establecer`, `Obtener` y `Conectar` validan contra este catálogo.
9. Una propiedad o un evento que no está en este catálogo es un error.
10. Los nombres públicos de propiedades y eventos se escriben en español, en minúsculas y con `_`.
11. Las funciones se escriben en español y en PascalCase, como `CampoEntrada`.
12. Cómo está hecho cada componente por dentro no se ve desde CLRS.
13. La apariencia la da el [tema](#9-temas), y no cada componente.
14. Si el programa no elige un tema, se usa el del sistema.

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

Una cadena que contiene el carácter nulo se rechaza.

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
componentes
punteros
```

Los demás argumentos dependen del evento. La función puede declarar menos parámetros, si no le interesan todos, pero no más: los que sobran no tendrían ningún valor. Se avisa con `CLRS_GUI_CALLBACK_PARAMETERS`, al escribir si el nombre del evento es una cadena y ningún componente da tantos valores, y si no al conectarla.

### 4.5 Avisos de estado

Un evento que informa de un estado, como `seleccion_cambiada`, `fecha_cambiada` o `cambio`, avisa cuando el estado cambia, lo cambie el usuario o el programa y sea cual sea la operación que lo cambió. Entrega el valor final, una sola vez por operación, y no avisa si queda igual.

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

---

### 5.2 Alineación

```text
"inicio"
"centro"
"fin"
"rellenar"
```

---

### 5.3 Justificación de texto

```text
"izquierda"
"derecha"
"centro"
"rellenar"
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

---

### 5.7 Selección

```text
"ninguno"
"unica"
"explorar"
"multiple"
```

---

### 5.8 Política de desplazamiento

```text
"automatico"
"siempre"
"nunca"
```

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

## 6. Propiedades comunes

Las tienen todos los componentes, menos los que no se ven dentro de una ventana.

No se aplican a:

```text
DialogoAlerta
DialogoArchivo
AyudaEmergente
Menu
MenuContextual
```

| Propiedad CLRS | Tipo | Acceso |
|---|---|---:|
| `visible` | Lógico | RW |
| `habilitado` | Lógico | RW |
| `opacidad` | Número `0..1` | RW |
| `ancho_minimo` | Entero `>= -1` | RW |
| `alto_minimo` | Entero `>= -1` | RW |
| `expandir_horizontal` | Lógico | RW |
| `expandir_vertical` | Lógico | RW |
| `alineacion_horizontal` | Cadena enumerada | RW |
| `alineacion_vertical` | Cadena enumerada | RW |
| `margen_superior` | Entero `0..32767` | RW |
| `margen_inferior` | Entero `0..32767` | RW |
| `margen_inicio` | Entero `0..32767` | RW |
| `margen_fin` | Entero `0..32767` | RW |
| `enfocable` | Lógico | RW |
| `cursor` | Cadena enumerada o Nulo | RW |

`ancho_minimo = -1` y `alto_minimo = -1` devuelven al componente su tamaño natural.

`cursor` empieza en `NULO`: el componente usa su cursor propio o hereda el de su contenedor. Asignar `NULO` devuelve ese estado.

---

## 7. Acciones comunes

### 7.1 `Mostrar`

```clrs
Mostrar(componente)
```

Una ventana que ya se veía pasa delante de las demás.

---

### 7.2 `Ocultar`

```clrs
Ocultar(componente)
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

---

## 8. Eventos comunes de entrada

Los tienen todos los componentes que se ven.

### 8.1 Eventos de puntero

| Evento CLRS | Callback |
|---|---|
| `puntero_entro` | `funcion(id, x, y)` |
| `puntero_salio` | `funcion(id)` |
| `puntero_movido` | `funcion(id, x, y)` |

`x` y `y` son números medidos desde la esquina del componente.

### 8.2 Gestos de presión

| Evento CLRS | Callback |
|---|---|
| `presionado` | `funcion(id, veces, x, y, boton)` |
| `liberado` | `funcion(id, veces, x, y, boton)` |

`boton` utiliza la numeración de botones de puntero de GDK.

Estos eventos no reemplazan eventos semánticos como `"clic"` de `Boton`.

### 8.3 Teclado

| Evento CLRS | Callback |
|---|---|
| `tecla_presionada` | `funcion(id, tecla, codigo, modificadores[])` |
| `tecla_liberada` | `funcion(id, tecla, codigo, modificadores[])` |

`tecla` es el nombre normalizado disponible de la tecla, si tiene uno.

`codigo` conserva el código físico informado por GDK.

`modificadores` es un arreglo de cadenas normalizadas, por ejemplo:

```clrs
["shift", "control"]
```

Para `tecla_presionada`, si la función devuelve `VERDAD`, la tecla no llega a nadie más.

---

# 9. Temas

Un tema vale para todas las ventanas del programa. Los componentes no tienen propiedades de color, letra ni borde.

```clrs
EstablecerTema("oscuro")
escribir ObtenerTema()
```

| Función | Qué hace |
|---|---|
| `EstablecerTema(nombre)` | Elige `"sistema"`, `"claro"` u `"oscuro"`. Se puede llamar en cualquier momento |
| `ObtenerTema()` | Da el que se eligió. Al empezar, `"sistema"`, que sigue al del equipo |

Cómo se ve cada uno está en la [apariencia](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/apariencia-gui.md#3-temas).

---

# 10. Catálogo de componentes

---

## 10.1 `Ventana`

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

La función crea y registra una ventana general.

### Propiedades específicas

Además de las propiedades comunes:

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena | RW |
| `ancho` | Entero `>= -1` | RW |
| `alto` | Entero `>= -1` | RW |
| `redimensionable` | Lógico | RW |
| `modal` | Lógico | RW |
| `decorada` | Lógico | RW |
| `cerrable` | Lógico | RW |
| `ocultar_al_cerrar` | Lógico | RW |
| `maximizada` | Lógico | R |
| `pantalla_completa` | Lógico | R |
| `activa` | Lógico | R |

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

Una ventana sólo admite un hijo principal mediante `Contener`.

`Cerrar` funciona igual si la ventana todavía no se ha mostrado: produce `cerrar` y, si nadie lo impide, la cierra.

### Eventos

| Evento | Callback |
|---|---|
| `cerrar` | `funcion(id)` |

Si el callback de `cerrar` devuelve:

```text
VERDAD → impedir el cierre
FALSO/Nulo → permitir el comportamiento normal
```

---

## 10.2 `VentanaAplicacion`

### Función de creación

```clrs
VentanaAplicacion(
    id,
    titulo
)
```

### Propiedades

Hereda todo el catálogo público de `Ventana`.

La API inicial no expone `show-menubar`, acciones `GAction` ni modelos de menú porque dichos conceptos todavía no forman parte del catálogo.

### Acciones

Las mismas que `Ventana`.

### Eventos

Los mismos que `Ventana`.

---

## 10.3 `Etiqueta`

### Función de creación

```clrs
Etiqueta(
    id,
    texto
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `seleccionable` | Lógico | RW |
| `ajuste_linea` | Lógico | RW |
| `modo_ajuste` | Cadena enumerada | RW |
| `justificacion` | Cadena enumerada | RW |
| `elipsis` | Cadena enumerada | RW |
| `ancho_caracteres` | Entero `>= -1` | RW |

La API inicial trata `texto` como texto literal. No interpreta automáticamente Pango markup.

### Eventos específicos

Ninguno en el catálogo inicial.

Los eventos genéricos de entrada continúan disponibles.

---

## 10.4 `CampoEntrada`

### Función de creación

```clrs
CampoEntrada(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `marcador` | Cadena o Nulo | RW |
| `editable` | Lógico | RW |
| `longitud_maxima` | Entero `0..65535` | RW |
| `ancho_caracteres` | Entero `>= -1` | RW |
| `alineacion_texto` | Número `0..1` | RW |
| `marco` | Lógico | RW |

### Eventos específicos

| Evento | Callback |
|---|---|
| `cambio` | `funcion(id, texto)` |
| `activar` | `funcion(id, texto)` |

`activar` representa normalmente la activación mediante Enter.

`longitud_maxima` cuenta caracteres y descarta los que sobran, al escribir y también al asignar `texto`. Con `0` no hay límite. `alineacion_texto` se lee como se escribió.

---

## 10.5 `CampoContrasena`

### Función de creación

```clrs
CampoContrasena(id)
```

Lo que se escribe no se ve, y no se puede copiar.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `marcador` | Cadena o Nulo | RW |
| `editable` | Lógico | RW |
| `mostrar_revelar` | Lógico | RW |
| `activar_predeterminado` | Lógico | RW |

### Eventos específicos

| Evento | Callback |
|---|---|
| `cambio` | `funcion(id, texto)` |
| `activar` | `funcion(id, texto)` |

El contenido de una contraseña no aparece en ningún mensaje de error.

---

## 10.6 `AreaTexto`

### Función de creación

```clrs
AreaTexto(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `editable` | Lógico | RW |
| `modo_ajuste` | Cadena enumerada | RW |
| `monoespaciado` | Lógico | RW |
| `acepta_tabulador` | Lógico | RW |
| `cursor_visible` | Lógico | RW |
| `sobrescritura` | Lógico | RW |

### Eventos específicos

| Evento | Callback |
|---|---|
| `cambio` | `funcion(id, texto)` |

---

## 10.7 `Boton`

### Función de creación

```clrs
Boton(
    id,
    texto
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `icono` | Cadena o Nulo | RW |
| `marco` | Lógico | RW |

`texto` e `icono` representan las formas simples de contenido soportadas por CLRS.

El texto y el icono se sustituyen el uno al otro. Asignar `Nulo` a `icono` quita el icono; si no hay ninguno, no cambia nada y el texto se conserva. Lo mismo vale para `BotonAlternable` y `Enlace`.

### Eventos específicos

| Evento | Callback |
|---|---|
| `clic` | `funcion(id)` |
| `activar` | `funcion(id)` |

`clic` es un evento semántico del botón y es distinto de los eventos genéricos `presionado` y `liberado`.

---

## 10.8 `Casilla`

### Función de creación

```clrs
Casilla(
    id,
    texto
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `activo` | Lógico | RW |
| `indeterminado` | Lógico | RW |

Una casilla siempre es independiente. Las opciones excluyentes usan [`BotonRadio`](#1025-botonradio).

### Eventos específicos

| Evento | Callback |
|---|---|
| `alternado` | `funcion(id, activo)` |
| `activar` | `funcion(id)` |

---

## 10.9 `BotonAlternable`

### Función de creación

```clrs
BotonAlternable(
    id,
    texto
)
```

### Propiedades específicas

Hereda las propiedades simples de `Boton` y agrega:

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `activo` | Lógico | RW |
| `grupo` | IdentificadorGUI o Nulo | RW |

`grupo` sólo acepta otro `BotonAlternable`.

### Eventos específicos

| Evento | Callback |
|---|---|
| `clic` | `funcion(id)` |
| `alternado` | `funcion(id, activo)` |

---

## 10.10 `Enlace`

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

### Propiedades específicas

Hereda las propiedades públicas simples de `Boton` y agrega:

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `uri` | Cadena | RW |
| `visitado` | Lógico | RW |

### Eventos específicos

| Evento | Callback |
|---|---|
| `clic` | `funcion(id)` |
| `activar_enlace` | `funcion(id, uri)` |

Si el callback de `activar_enlace` devuelve `VERDAD`, se considera que el programa manejó el enlace y puede impedirse la apertura predeterminada.

Si devuelve `FALSO` o Nulo, se abre la dirección.

---

## 10.11 `CampoNumerico`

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

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `valor` | Número | RW |
| `minimo` | Número | RW |
| `maximo` | Número | RW |
| `paso` | Número `> 0` | RW |
| `decimales` | Entero `>= 0` | RW |
| `solo_numeros` | Lógico | RW |
| `ajustar_saltos` | Lógico | RW |
| `ciclico` | Lógico | RW |

Escribir un `valor` fuera del intervalo `[minimo, maximo]` produce `CLRS_GUI_INVALID_PROPERTY_VALUE` y no cambia el control.

Modificar `minimo` o `maximo` debe conservar el otro límite y volver a configurar el rango. Si el valor actual queda fuera, se ajusta al límite más cercano.

`paso` es lo que cambia el valor con cada flecha.

### Eventos específicos

| Evento | Callback |
|---|---|
| `valor_cambiado` | `funcion(id, valor)` |
| `activar` | `funcion(id, valor)` |

---

## 10.12 `Deslizador`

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

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `orientacion` | Cadena enumerada | RW |
| `valor` | Número | RW |
| `minimo` | Número | RW |
| `maximo` | Número | RW |
| `paso` | Número `> 0` | RW |
| `decimales` | Entero `>= 0` | RW |
| `mostrar_valor` | Lógico | RW |
| `posicion_valor` | Cadena enumerada | RW |
| `mostrar_origen` | Lógico | RW |
| `invertido` | Lógico | RW |

### Eventos específicos

| Evento | Callback |
|---|---|
| `valor_cambiado` | `funcion(id, valor)` |

---

## 10.13 `BarraProgreso`

### Función de creación

```clrs
BarraProgreso(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `orientacion` | Cadena enumerada | RW |
| `progreso` | Número `0..1` | RW |
| `texto` | Cadena o Nulo | RW |
| `mostrar_texto` | Lógico | RW |
| `invertido` | Lógico | RW |
| `paso_pulso` | Número `0..1` | RW |

### Acción específica

```clrs
PulsarProgreso(id)
```

Esta acción permite utilizar el modo de actividad indeterminada de la barra.

### Eventos específicos

Ninguno en el catálogo inicial.

---

## 10.14 `IndicadorCarga`

### Función de creación

```clrs
IndicadorCarga(id)
```

La instancia se crea detenida.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `activo` | Lógico | R |

El estado se modifica mediante acciones y no mediante `Establecer`.

### Acciones específicas

```clrs
Iniciar(id)
Parar(id)
```

### Eventos específicos

Ninguno.

---

## 10.15 `ListaDesplegable`

### Función de creación

```clrs
ListaDesplegable(
    id,
    opciones[]
)
```

Cada opción debe ser una `Cadena`.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `opciones` | Arreglo de Cadena | RW |
| `seleccion` | Entero | RW |
| `valor` | Cadena o Nulo | R |
| `busqueda` | Lógico | RW |
| `mostrar_flecha` | Lógico | RW |

CLRS normaliza:

```text
seleccion = -1
```

como «sin selección».

Si se reemplaza `opciones`, la selección se conserva sólo cuando el índice continúa siendo válido; en caso contrario pasa a `-1`.

### Eventos específicos

| Evento | Callback |
|---|---|
| `seleccion_cambiada` | `funcion(id, indice, valor)` |
| `activar` | `funcion(id)` |

Cuando no existe selección:

```text
indice = -1
valor = Nulo
```

---

## 10.16 `SelectorFecha`

### Función de creación

```clrs
SelectorFecha(id)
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

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `fecha` | `[Entero, Entero, Entero]` | RW |
| `mostrar_dias_semana` | Lógico | RW |
| `mostrar_encabezado` | Lógico | RW |
| `mostrar_numeros_semana` | Lógico | RW |

### Acciones específicas

```clrs
MarcarDia(id, dia)
DesmarcarDia(id, dia)
LimpiarMarcas(id)
```

`dia` debe estar entre `1` y `31`.

### Eventos específicos

| Evento | Callback |
|---|---|
| `fecha_cambiada` | `funcion(id, fecha[])` |

y siempre entrega la fecha normalizada `[anio, mes, dia]`.

---

## 10.17 `Imagen`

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

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `archivo` | Cadena | W |
| `icono` | Cadena o Nulo | RW |
| `tamano_pixel` | Entero `>= -1` | RW |

`archivo` e `icono` son fuentes alternativas.

Establecer una nueva fuente reemplaza la anterior. Asignar `Nulo` a `icono` sólo quita un icono: no borra la imagen de un archivo, que se retira con `LimpiarImagen`.

`tamano_pixel = -1` deja la imagen con su tamaño.

### Acciones específicas

```clrs
LimpiarImagen(id)
```

### Eventos específicos

Ninguno.

---

## 10.18 `Caja`

### Función de creación

```clrs
Caja(
    id,
    orientacion,
    separacion
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `orientacion` | Cadena enumerada | RW |
| `separacion` | Entero `>= 0` | RW |
| `homogeneo` | Lógico | RW |

### Acciones específicas

```clrs
Anexar(caja, componente)
Preponer(caja, componente)
Quitar(caja, componente)
```

Un componente ya contenido por otro padre tiene que retirarse antes de anexarse a otro: si no, es un error.

### Eventos específicos

Ninguno.

---

## 10.19 `Cuadricula`

### Función de creación

```clrs
Cuadricula(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `separacion_filas` | Entero `0..32767` | RW |
| `separacion_columnas` | Entero `0..32767` | RW |
| `filas_homogeneas` | Lógico | RW |
| `columnas_homogeneas` | Lógico | RW |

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

### Acción `Quitar`

```clrs
Quitar(
    cuadricula,
    componente
)
```

### Eventos específicos

Ninguno.

---

## 10.20 `ContenedorDesplazable`

### Función de creación

```clrs
ContenedorDesplazable(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `politica_horizontal` | Cadena enumerada | RW |
| `politica_vertical` | Cadena enumerada | RW |
| `desplazamiento_cinetico` | Lógico | RW |
| `desplazamiento_superpuesto` | Lógico | RW |
| `marco` | Lógico | RW |
| `ancho_contenido_minimo` | Entero `>= -1` | RW |
| `alto_contenido_minimo` | Entero `>= -1` | RW |
| `ancho_contenido_maximo` | Entero `>= -1` | RW |
| `alto_contenido_maximo` | Entero `>= -1` | RW |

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

| Evento | Callback |
|---|---|
| `borde_alcanzado` | `funcion(id, borde)` |
| `borde_excedido` | `funcion(id, borde)` |

`borde` se normaliza como:

```text
"izquierda"
"derecha"
"arriba"
"abajo"
```

---

## 10.21 `CuadroLista`

### Función de creación

```clrs
CuadroLista(id)
```

El nombre `CuadroLista` evita confundir este componente con los arreglos de datos de CLRS.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `modo_seleccion` | Cadena enumerada | RW |
| `activar_un_clic` | Lógico | RW |
| `separadores` | Lógico | RW |
| `seleccion` | Número o Arreglo | RW |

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

| Evento | Callback |
|---|---|
| `fila_activada` | `funcion(id, indice)` |
| `seleccion_cambiada` | `funcion(id, seleccion)` |

---

## 10.22 `Tabla`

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

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `columnas` | Arreglo de Cadena | RW |
| `datos` | Arreglo bidimensional | RW |
| `modo_seleccion` | Cadena enumerada | RW |
| `seleccion` | Número o Arreglo | RW |
| `reordenable` | Lógico | RW |
| `separadores_filas` | Lógico | RW |
| `separadores_columnas` | Lógico | RW |
| `activar_un_clic` | Lógico | RW |
| `seleccion_arrastre` | Lógico | RW |

### 10.22.2 Formato de `datos`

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

Cada valor se presenta con el mismo texto que `escribir`: `VERDAD`, `FALSO`, `NULO`, los números y las cadenas sin comillas.

Las celdas no son componentes.

### 10.22.3 Selección

La propiedad `seleccion` sigue el mismo contrato normalizado que `CuadroLista`.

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

### Eventos específicos

| Evento | Callback |
|---|---|
| `fila_activada` | `funcion(id, indice, fila[])` |
| `seleccion_cambiada` | `funcion(id, seleccion)` |

---

## 10.23 `DialogoAlerta`

### Función de creación

```clrs
DialogoAlerta(
    id,
    mensaje
)
```

No es una parte de una ventana.

Por ello no admite:

```text
visible
márgenes
alineación
Mostrar(componente)
Ocultar(componente)
eventos genéricos de puntero
eventos genéricos de teclado
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `mensaje` | Cadena | RW |
| `detalle` | Cadena o Nulo | RW |
| `botones` | Arreglo de Cadena | RW |
| `boton_cancelar` | Entero | RW |
| `boton_predeterminado` | Entero | RW |
| `modal` | Lógico | RW |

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
IdentificadorGUI de Ventana
IdentificadorGUI de VentanaAplicacion
Nulo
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

## 10.24 `DialogoArchivo`

### Función de creación

```clrs
DialogoArchivo(id)
```

No es una parte de una ventana, y el programa espera su respuesta.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena o Nulo | RW |
| `etiqueta_aceptar` | Cadena o Nulo | RW |
| `modal` | Lógico | RW |
| `archivo_inicial` | Cadena o Nulo | RW |
| `carpeta_inicial` | Cadena o Nulo | RW |
| `nombre_inicial` | Cadena o Nulo | RW |
| `filtros` | Arreglo | RW |
| `filtro_predeterminado` | Entero | RW |

### 10.24.1 Formato de filtros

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

`filtro_predeterminado` utiliza un índice base cero.

`-1` significa «sin filtro predeterminado explícito».

Los filtros sólo se usan al elegir archivos: Windows no los admite al elegir carpetas.

### 10.24.2 Rutas locales

La API pública de archivos de CLRS trabaja con rutas.

Por ello, `DialogoArchivo` devuelve cadenas.

Un lugar que no es una carpeta del equipo, como una cámara, da el error `CLRS_GUI_FILE_NOT_LOCAL`.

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

## 10.25 `BotonRadio`

### Función de creación

```clrs
BotonRadio(
    id,
    texto,
    grupo
)
```

`grupo` es una cadena no vacía que comparten las opciones excluyentes. No es el identificador de un componente y sólo vale dentro de la ejecución.

Cada grupo es del programa: una opción sola también se dibuja como radio, y ninguna depende de cuál se creó primero.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `activo` | Lógico | RW |
| `grupo` | Cadena no vacía | R |

`activo` empieza en `FALSO`. Activar una opción desactiva la anterior de su grupo. Asignar `FALSO` a la opción activa deja el grupo sin selección; pulsarla otra vez no.

### Eventos específicos

| Evento | Callback |
|---|---|
| `alternado` | `funcion(id, activo)` |

Al cambiar de opción se avisa una vez a cada control que cambió: primero al que se desactiva y después al que se activa. Cuando se ejecuta el primer callback, el grupo ya tiene su estado final.

---

## 10.26 `Interruptor`

### Función de creación

```clrs
Interruptor(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `activo` | Lógico | RW |

`activo` empieza en `FALSO`.

Un interruptor tiene un tamaño fijo y rellenar el espacio lo deforma. Por eso empieza con `alineacion_horizontal` en `"inicio"` y `alineacion_vertical` en `"centro"`, no en `"rellenar"` como los demás componentes.

### Eventos específicos

| Evento | Callback |
|---|---|
| `alternado` | `funcion(id, activo)` |

---

## 10.27 `Grupo`

### Función de creación

```clrs
Grupo(
    id,
    titulo
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena | RW |

Un `titulo` vacío quita la leyenda y conserva el marco; se lee como `""`.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo. Un grupo delimita controles y no crea exclusión entre ellos: eso lo decide el `grupo` de `BotonRadio`.

### Eventos específicos

Ninguno.

---

## 10.28 `Expandible`

### Función de creación

```clrs
Expandible(
    id,
    titulo
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena | RW |
| `expandido` | Lógico | RW |

`expandido` empieza en `FALSO`. Cerrar la sección conserva el hijo y su estado. Mientras está cerrada, `Enfocar` sobre él devuelve `FALSO`; para CLRS sigue siendo hijo del `Expandible`.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo, esté abierta o cerrada la sección.

### Eventos específicos

| Evento | Callback |
|---|---|
| `alternado` | `funcion(id, expandido)` |

---

## 10.29 `Separador`

### Función de creación

```clrs
Separador(
    id,
    orientacion
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `orientacion` | Cadena enumerada | RW |

`orientacion` es la de la línea visible: dentro de una `Caja` vertical se usa `"horizontal"`. No recibe el foco ni cambia el tamaño de lo que separa.

### Eventos específicos

Ninguno.

---

## 10.30 `Encabezado`

### Función de creación

```clrs
Encabezado(
    id,
    texto
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `nivel` | Entero `1..3` | RW |

`nivel` empieza en `1`, el más grande. El tamaño lo define un estilo interno, así que la jerarquía es la misma con cualquier tema. El componente se anuncia como encabezado de ese nivel a las tecnologías de apoyo. El texto es literal, sin marcas, y se parte en varias líneas si no cabe.

### Eventos específicos

Ninguno.

---

## 10.31 `AyudaEmergente`

### Función de creación

```clrs
AyudaEmergente(
    id,
    destino,
    texto
)
```

No es un componente visual: usa la ayuda del propio destino. No admite propiedades ni eventos comunes, `Mostrar` ni `Anexar`.

`destino` es cualquier componente visual o una ventana. Un diálogo u otra ayuda produce `CLRS_GUI_WRONG_COMPONENT_TYPE`, y una segunda ayuda para el mismo destino, `CLRS_GUI_TARGET_CONFLICT`.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `destino` | Cadena, ID de un componente | R |
| `texto` | Cadena | RW |
| `habilitado` | Lógico | RW |

`habilitado` empieza en `VERDAD`. Un texto vacío o `habilitado` en `FALSO` suspenden la ayuda, y el destino no muestra ninguna. El texto es literal, sin marcas.

La ayuda dura lo mismo que su destino: no hay una acción para retirarla, y al cerrarse el destino su identificador deja de existir.

### Eventos específicos

Ninguno.

---

## 10.32 `Insignia`

### Función de creación

```clrs
Insignia(
    id,
    texto
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `texto` | Cadena | RW |
| `posicion` | Cadena enumerada | RW |

Sin hijo, el distintivo va centrado como una etiqueta y `posicion` no tiene efecto. Con un hijo se superpone a su esquina superior. El componente reserva un margen de ese lado para no tapar el contenido, y lo conserva cuando `texto` queda vacío, de modo que el hijo no se mueve.

El distintivo no recibe el puntero ni el foco: los clics llegan al hijo. Conecta los eventos en el hijo. Su significado debe poder leerse, por ejemplo con una `AyudaEmergente`; el color no basta.

### Acciones específicas

`Contener` y `Quitar`, con un solo hijo. En el contenedor exterior se anexa la insignia, no el hijo.

### Eventos específicos

Ninguno.

---

## 10.33 `SelectorHora`

### Función de creación

```clrs
SelectorHora(id)
```

Contiene un campo numérico interno por cada parte de la hora, con dos cifras y valores cíclicos. Ninguno se registra ni avisa por su cuenta.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `valor` | `[Entero, Entero]` o `[Entero, Entero, Entero]` | RW |

`valor` es `[hora, minuto]` o `[hora, minuto, segundo]`, con la hora entre `0` y `23` y los demás entre `0` y `59`. Empieza en `[0, 0]`. La longitud escrita decide si se muestran los segundos, y la lectura conserva esa forma. Un valor fuera del dominio se rechaza completo.

`Enfocar` lleva el foco a la hora. `enfocable` se aplica a todas las piezas.

### Eventos específicos

| Evento | Callback |
|---|---|
| `valor_cambiado` | `funcion(id, valor[])` |

Entrega la hora completa. Una asignación que cambia varias partes es un solo evento, y añadir o quitar los segundos también es un cambio.

---

## 10.34 `CuadroCombinado`

### Función de creación

```clrs
CuadroCombinado(
    id,
    opciones[]
)
```

Cada opción debe ser una `Cadena`. `opciones` puede estar vacío y tener textos repetidos.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `opciones` | Arreglo de Cadena | RW |
| `texto` | Cadena | RW |
| `marcador` | Cadena o Nulo | RW |
| `seleccion` | Entero | RW |

`texto` empieza en `""` y `seleccion`, en `-1`. Las dos se mantienen de acuerdo:

- Asignar un índice copia el texto de esa opción. Asignar `-1` quita la selección y conserva el texto. Un índice fuera de `opciones` produce un error.
- Un texto igual al de una opción la selecciona; con textos repetidos, la primera. Si la opción ya elegida tiene ese texto, conserva su índice.
- Reemplazar `opciones` conserva el texto y repite la búsqueda.

El índice es siempre la posición en `opciones`, no en la lista filtrada.

### Lista de sugerencias

Escribir muestra las opciones que contienen el texto, sin distinguir mayúsculas; el botón y la flecha abajo las muestran todas. El foco permanece en el campo. Las flechas recorren la lista, `Entrar` acepta la opción señalada y `Escape` cierra la lista sin aceptar. También la cierra pulsar fuera, pasar a otro componente o cambiar de ventana. Los textos son literales, sin marcas.

### Eventos específicos

| Evento | Callback |
|---|---|
| `cambio` | `funcion(id, texto)` |
| `seleccion_cambiada` | `funcion(id, indice, valor)` |
| `activar` | `funcion(id, texto)` |

Ocurren en ese orden, sin importar cuál se conectó primero. Los dos primeros sólo avisan si el texto o el índice cambiaron; `valor` es `Nulo` con `indice = -1`. Una asignación nunca produce `activar`.

---

## 10.35 `Pestanas`

### Función de creación

```clrs
Pestanas(id)
```

Cada página va dentro de una pieza interna, para que ocultar el contenido no oculte su pestaña.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `cantidad` | Entero | R |
| `seleccion` | Entero | RW |

Con páginas siempre hay una elegida; `seleccion` es `-1` sólo cuando no hay ninguna. Asignar `-1` con páginas, o un índice fuera de ellas, produce `CLRS_GUI_INVALID_PROPERTY_VALUE`. Si los títulos no caben, las pestañas se desplazan.

### Acciones específicas

`AgregarSeccion(id, titulo, contenido)` agrega una página al final. La primera queda elegida y las demás no cambian la elección. `titulo` es una `Cadena` no vacía y literal, sin marcas; `contenido`, un componente visual sin padre.

`Quitar(id, contenido)` retira la página de ese contenido. Si era la elegida, pasa a serlo la siguiente, o la anterior si era la última. Si estaba antes, el índice se ajusta.

### Eventos específicos

| Evento | Callback |
|---|---|
| `seleccion_cambiada` | `funcion(id, indice)` |

También avisa si otra página ocupa el lugar de la elegida con el mismo índice.

---

## 10.36 `Acordeon`

### Función de creación

```clrs
Acordeon(id)
```

Al abrir una sección se cierra la anterior.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `cantidad` | Entero | R |
| `seleccion` | Entero | RW |

`seleccion` es el índice de la única sección abierta, o `-1` si todas están cerradas. Empieza en `-1`. Un índice fuera de las secciones produce `CLRS_GUI_INVALID_PROPERTY_VALUE`.

### Acciones específicas

`AgregarSeccion(id, titulo, contenido)` agrega una sección cerrada al final, con las mismas reglas que en `Pestanas`. `Quitar(id, contenido)` la retira: si era la abierta, `seleccion` queda en `-1`; si estaba antes, el índice se ajusta.

Si el foco está dentro de la sección que se cierra, pasa a la cabecera de la que se abre, o a la suya si no se abre otra.

### Eventos específicos

| Evento | Callback |
|---|---|
| `seleccion_cambiada` | `funcion(id, indice)` |

Cambiar de sección es un solo evento, y cerrar la abierta entrega `-1`.

---

## 10.37 `Dialogo`

### Función de creación

```clrs
Dialogo(
    id,
    titulo,
    padre
)
```

`padre` es una `Ventana`, una `VentanaAplicacion`, otro `Dialogo` o `NULO`. No cambia después de crearlo.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena | RW |
| `ancho` | Entero | RW |
| `alto` | Entero | RW |
| `redimensionable` | Lógico | RW |
| `modal` | Lógico | RW |
| `padre` | Cadena, ID de una ventana, o Nulo | R |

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

| Evento | Callback |
|---|---|
| `cerrar` | `funcion(id)` |

Requiere respuesta inmediata: `VERDAD` lo deja abierto.

---

## 10.38 `Menu`

### Función de creación

```clrs
Menu(
    id,
    titulo,
    opciones
)
```

No es un componente visual: no admite propiedades ni eventos comunes, `Mostrar` ni un lugar en `Caja`. Sólo se ve dentro de una `BarraMenu`.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `titulo` | Cadena | RW |
| `opciones` | Arreglo de cadenas no vacías | RW |
| `habilitado` | Lógico | RW |

`habilitado` empieza en `VERDAD`. Con `habilitado` en `FALSO` o sin opciones, el título aparece atenuado y no se puede elegir nada. Es un menú plano: no hay submenús, separadores ni atajos. Los textos son literales, sin marcas, y un guion bajo se muestra tal cual.

Asignar `opciones` sustituye las anteriores, aunque el menú esté abierto, y no produce eventos.

### Eventos específicos

| Evento | Callback |
|---|---|
| `opcion_activada` | `funcion(id, indice, texto)` |

Ocurre una vez por cada opción que elige el usuario, con el puntero o el teclado. `indice` distingue opciones con el mismo texto. Cerrar el menú sin elegir no lo produce.

---

## 10.39 `BarraMenu`

### Función de creación

```clrs
BarraMenu(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `cantidad` | Entero | R |

`Enfocar` lleva el foco al primer título que se puede abrir. `enfocable` en `FALSO` lo impide para todos los títulos.

### Acciones específicas

`Anexar`, `Preponer` y `Quitar`, sólo con componentes `Menu`; cualquier otro produce `CLRS_GUI_WRONG_COMPONENT_TYPE`. Un menú que ya está en una barra produce `CLRS_GUI_PARENT_CONFLICT`. `Quitar` lo deja libre, con sus propiedades y conexiones. Los menús que contiene una barra se cierran con ella.

### Eventos específicos

Ninguno. `opcion_activada` se conecta a cada menú.

---

## 10.40 `MenuContextual`

### Función de creación

```clrs
MenuContextual(
    id,
    destino,
    opciones
)
```

No es un componente visual. `destino` es cualquier componente visual o una ventana, con las mismas reglas que en `AyudaEmergente`: un solo menú contextual por destino, y dura lo mismo que él.

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `destino` | Cadena, ID de un componente | R |
| `opciones` | Arreglo de cadenas no vacías | RW |
| `habilitado` | Lógico | RW |

`opciones` y `habilitado` tienen las mismas reglas que en `Menu`. Sin opciones o con `habilitado` en `FALSO`, no se abre.

### Apertura

- Con el botón derecho, junto al puntero. En una pantalla táctil, con una pulsación larga, salvo en los campos de texto y las etiquetas.
- Con la tecla Menú o con `Shift` + `F10`, si el foco está en el destino o en algo que contiene.
- Si un componente y su contenedor tienen menú, se abre el del componente.
- `CampoEntrada`, `CampoContrasena`, `AreaTexto`, `CampoNumerico`, `CuadroCombinado`, `SelectorHora` y una `Etiqueta` seleccionable conservan su menú de edición, y las opciones se agregan al final. En un `Enlace`, este menú sustituye al que copia su dirección.
- El destino recibe `presionado` como siempre, pero no `liberado`, porque el menú ya está abierto.

### Eventos específicos

| Evento | Callback |
|---|---|
| `opcion_activada` | `funcion(id, indice, texto)` |

`id` es el del menú contextual, no el de su destino.

---

## 10.41 `MigasPan`

### Función de creación

```clrs
MigasPan(
    id,
    ruta
)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `ruta` | Arreglo de cadenas no vacías | RW |
| `actual` | Cadena o Nulo | R |

`ruta` va de la raíz al lugar actual y puede estar vacía; entonces `actual` es `NULO`. Los textos son literales. Es una ruta lógica: no se relaciona con archivos. Asignarla no produce eventos. Si el foco estaba en un elemento, se conserva en la ruta nueva mientras quede alguno que se pueda elegir.

`Enfocar` lleva el foco al primer elemento que se puede elegir y devuelve `FALSO` si no hay ninguno. `enfocable` en `FALSO` lo impide para todos.

### Eventos específicos

| Evento | Callback |
|---|---|
| `elemento_activado` | `funcion(id, indice, texto)` |

Ocurre al elegir cualquier elemento anterior al último, que es informativo. `indice` distingue elementos con el mismo texto. El componente no cambia `ruta` por su cuenta.

---

## 10.42 `BarraHerramientas`

### Función de creación

```clrs
BarraHerramientas(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso |
|---|---|---:|
| `orientacion` | Cadena enumerada | RW |
| `separacion` | Entero `>= 0` | RW |

Empieza `horizontal` y con una separación de `4`. Cambiar `orientacion` no cambia la de los separadores que contiene.

### Acciones específicas

`Anexar`, `Preponer` y `Quitar`, sólo con `Boton`, `BotonAlternable`, `Enlace` y `Separador`; cualquier otro produce `CLRS_GUI_WRONG_COMPONENT_TYPE`. El orden de los hijos es también el del tabulador.

### Eventos específicos

Ninguno. Los eventos se conectan a cada hijo.

---

## 10.43 `BarraDesplazamiento`

### Función de creación

```clrs
BarraDesplazamiento(
    id,
    orientacion
)
```

Es un control autónomo que maneja un número. Para desplazar un componente se usa `ContenedorDesplazable`.

### Propiedades específicas

| Propiedad | Tipo | Acceso | Valor inicial |
|---|---|---:|---|
| `orientacion` | Cadena enumerada | RW | argumento |
| `minimo` | Número | RW | `0` |
| `maximo` | Número | RW | `100` |
| `valor` | Número | RW | `0` |
| `paso` | Número `> 0` | RW | `1` |
| `pagina` | Número `> 0` | RW | `10` |

`maximo` es el último valor alcanzable. Un `minimo` mayor que `maximo` y un `valor` fuera del intervalo se rechazan sin cambiar nada. Un cambio de límites válido lleva `valor` al límite más cercano si quedó fuera. Arrastrar y usar la rueda puede dar valores con decimales.

Se puede enfocar desde el principio. Las flechas avanzan un `paso`; `RePág` y `AvPág`, una `pagina`; `Inicio` y `Fin` van a los límites.

### Eventos específicos

| Evento | Callback |
|---|---|
| `valor_cambiado` | `funcion(id, valor)` |

Ocurre sólo si cambió el valor, también cuando lo ajusta un cambio de límites.

---

## 10.44 `ListaJerarquica`

### Función de creación

```clrs
ListaJerarquica(id)
```

### Propiedades específicas

| Propiedad | Tipo | Acceso | Valor inicial |
|---|---|---:|---|
| `datos` | Arreglo de `[clave, padre, texto]` | RW | `[]` |
| `seleccion` | Cadena no vacía o Nulo | RW | `NULO` |
| `expandidos` | Arreglo de cadenas no vacías | RW | `[]` |

En `datos`, `clave` es una cadena no vacía y única; `padre`, `NULO` o la clave de un elemento anterior, lo que impide los ciclos; `texto`, una cadena literal que puede repetirse. Puede haber varias raíces. Los elementos con el mismo padre conservan su orden.

`expandidos` contiene claves de ramas, es decir, de elementos con hijos, sin repetir. Se lee en el orden de `datos` e incluye las ramas abiertas que están dentro de otra plegada.

Un valor inválido se rechaza completo con `CLRS_GUI_INVALID_PROPERTY_VALUE` y no cambia nada: una clave vacía, repetida o inexistente, un padre posterior o una clave de `expandidos` que no es de una rama.

El elemento elegido nunca queda dentro de una rama plegada:

- asignar `seleccion` abre sus antecesores y lo pone a la vista;
- plegar una rama que lo contiene, el usuario o el programa, elige la rama plegada más externa;
- asignar `datos` conserva la selección y las ramas abiertas cuyas claves siguen siendo válidas, y abre los antecesores nuevos del elemento elegido. Si su clave ya no existe, `seleccion` es `NULO`.

### Teclado y foco

Las flechas de arriba y abajo recorren las filas visibles. La derecha abre una rama o va a su primer hijo; la izquierda la pliega o va a la rama que contiene el elemento. `Entrar` activa el elemento. `Ctrl` + clic sobre el elegido quita la selección. El tabulador sale de la lista.

`Enfocar` lleva el foco al elemento elegido o, si no hay ninguno, al primero. Si la fila con el foco desaparece, el foco pasa a la rama que la oculta, a la selección o al primer elemento, por ese orden.

### Eventos específicos

| Evento | Callback |
|---|---|
| `expansion_cambiada` | `funcion(id, expandidos)` |
| `seleccion_cambiada` | `funcion(id, clave)` |
| `elemento_activado` | `funcion(id, clave, texto)` |

Los dos primeros ocurren sólo si cambió su valor, una vez por cambio y con el estado ya definitivo; si cambian ambos, primero `expansion_cambiada`. `clave` es `NULO` si se quitó la selección. `elemento_activado` sólo lo produce el usuario, en ramas y en elementos sin hijos.

---

# 11. Tabla resumida de componentes

| Función |
|---|
| `Ventana(id, titulo)` |
| `VentanaAplicacion(id, titulo)` |
| `Etiqueta(id, texto)` |
| `CampoEntrada(id)` |
| `CampoContrasena(id)` |
| `AreaTexto(id)` |
| `Boton(id, texto)` |
| `Casilla(id, texto)` |
| `BotonAlternable(id, texto)` |
| `Enlace(id, uri, texto)` |
| `CampoNumerico(id, minimo, maximo, incremento)` |
| `Deslizador(id, orientacion, minimo, maximo, incremento)` |
| `BarraProgreso(id)` |
| `IndicadorCarga(id)` |
| `ListaDesplegable(id, opciones[])` |
| `SelectorFecha(id)` |
| `Imagen(id, archivo)` |
| `Caja(id, orientacion, separacion)` |
| `Cuadricula(id)` |
| `ContenedorDesplazable(id)` |
| `CuadroLista(id)` |
| `Tabla(id, columnas[])` |
| `DialogoAlerta(id, mensaje)` |
| `DialogoArchivo(id)` |
| `BotonRadio(id, texto, grupo)` |
| `Interruptor(id)` |
| `Grupo(id, titulo)` |
| `Expandible(id, titulo)` |
| `Separador(id, orientacion)` |
| `Encabezado(id, texto)` |
| `AyudaEmergente(id, destino, texto)` |
| `Insignia(id, texto)` |
| `SelectorHora(id)` |
| `CuadroCombinado(id, opciones[])` |
| `Pestanas(id)` |
| `Acordeon(id)` |
| `Dialogo(id, titulo, padre)` |
| `Menu(id, titulo, opciones[])` |
| `BarraMenu(id)` |
| `MenuContextual(id, destino, opciones[])` |
| `MigasPan(id, ruta[])` |
| `BarraHerramientas(id)` |
| `BarraDesplazamiento(id, orientacion)` |
| `ListaJerarquica(id)` |

---

# 12. Tabla resumida de acciones

| Acción | Componentes principales |
|---|---|
| `Mostrar` | todos los componentes visuales |
| `Ocultar` | todos los componentes visuales |
| `Enfocar` | todos los componentes visuales |
| `Contener` | Ventana, VentanaAplicacion, Dialogo, ContenedorDesplazable, Grupo, Expandible, Insignia |
| `Quitar` | Ventana, VentanaAplicacion, Dialogo, Caja, Cuadricula, ContenedorDesplazable, CuadroLista, Grupo, Expandible, Insignia, Pestanas, Acordeon, BarraMenu, BarraHerramientas |
| `Anexar` | Caja, CuadroLista, BarraMenu, BarraHerramientas |
| `Preponer` | Caja, CuadroLista, BarraMenu, BarraHerramientas |
| `Colocar` | Cuadricula |
| `AgregarSeccion` | Pestanas, Acordeon |
| `Cerrar` | Ventana, VentanaAplicacion, Dialogo |
| `Maximizar` | Ventana, VentanaAplicacion |
| `Minimizar` | Ventana, VentanaAplicacion |
| `PantallaCompleta` | Ventana, VentanaAplicacion |
| `Restaurar` | Ventana, VentanaAplicacion |
| `PulsarProgreso` | BarraProgreso |
| `Iniciar` | IndicadorCarga |
| `Parar` | IndicadorCarga |
| `MarcarDia` | SelectorFecha |
| `DesmarcarDia` | SelectorFecha |
| `LimpiarMarcas` | SelectorFecha |
| `LimpiarImagen` | Imagen |
| `AnexarFila` | Tabla |
| `QuitarFila` | Tabla |
| `LimpiarFilas` | Tabla |
| `MostrarAlerta` | DialogoAlerta |
| `ElegirAlerta` | DialogoAlerta |
| `AbrirArchivo` | DialogoArchivo |
| `AbrirArchivos` | DialogoArchivo |
| `GuardarArchivo` | DialogoArchivo |
| `ElegirCarpeta` | DialogoArchivo |
| `ElegirCarpetas` | DialogoArchivo |

Las funciones globales de tema quedan fuera de esta tabla porque no operan sobre un componente:

| Función global | Propósito |
|---|---|
| `EstablecerTema(nombre)` | Elegir `"sistema"`, `"claro"` u `"oscuro"` |
| `ObtenerTema()` | Consultar cuál se eligió |

---

# 13. Reglas de contención

Lo que no se cumple es un error, y nada cambia.

### 13.1 Un solo padre

Un componente no puede pertenecer simultáneamente a dos padres.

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

### 13.2 Contenedores de un hijo

```text
Ventana
VentanaAplicacion
Dialogo
ContenedorDesplazable
Grupo
Expandible
Insignia
```

admiten un único hijo mediante `Contener`.

Si ya existe un hijo, otro `Contener` debe fallar hasta que se retire explícitamente con `Quitar`.

### 13.3 Contenedores múltiples

```text
Caja
Cuadricula
CuadroLista
Pestanas
Acordeon
BarraMenu
BarraHerramientas
```

admiten múltiples hijos según las reglas de sus acciones. `BarraMenu` sólo admite `Menu`, y `BarraHerramientas`, sólo `Boton`, `BotonAlternable`, `Enlace` y `Separador`.

### 13.4 Componentes no contenibles

```text
DialogoAlerta
DialogoArchivo
AyudaEmergente
Menu
MenuContextual
```

no son componentes visuales y no pueden utilizarse como hijos, salvo un `Menu` en una `BarraMenu`. Tampoco las ventanas, incluido `Dialogo`.

---

# 14. Reglas de identidad y referencias entre componentes

Cuando una propiedad o una acción recibe otro identificador, ese componente tiene que existir, ser del tipo que se espera y no haberse cerrado.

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

debe fallar porque `"b"` no es `BotonAlternable`.

---

# 15. Identificadores

Un identificador es una cadena que no está vacía y que no usa otro componente.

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

# 16. Errores

En el SDK están en [`problem.rs`](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/clrs-vm/src/gui/problem.rs).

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
| `CLRS_GUI_PARENT_CONFLICT` | componente ya contenido por otro padre |
| `CLRS_GUI_TARGET_CONFLICT` | el destino ya tiene un componente de ese tipo, por ejemplo una ayuda o un menú contextual |
| `CLRS_GUI_CHILD_NOT_FOUND` | intento de retirar un hijo que no pertenece al contenedor |
| `CLRS_GUI_INVALID_CALLBACK` | tercer argumento de `Conectar` no es función válida |
| `CLRS_GUI_FILE_NOT_LOCAL` | lugar que no es una carpeta del equipo |
| `CLRS_GUI_INVALID_THEME` | tema distinto de `"sistema"`, `"claro"` u `"oscuro"` |

---

# 17. Ejemplo mínimo completo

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

---

# 18. Ejemplo de diálogo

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
