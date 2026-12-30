# Componentes nuevos de `clrs.lib.gui` en la 4.0.0

**Estado:** programados en el SDK. Son el bloque 12 del [plan](plan-4.0.md#8-bloques). Con ellos, los 44 componentes de la
3.0.0 pasan a ser **48**. Falta [lo que harán otros bloques](#5-qué-más-hay-que-hacer).

Con los [temas](apariencia-gui.md#3-temas), son las únicas excepciones al
[lenguaje congelado](plan-4.0.md#3-reglas-del-trabajo). Siguen las
[reglas de la API](../gui/library-3.0.md#1-reglas-de-la-api) actual: un estado es una propiedad, un aviso es un
evento y el constructor tiene un número fijo de argumentos.

| Componente | Para qué sirve | Elemento de la norma |
| --- | --- | --- |
| `SelectorColor(id)` | Elegir un color | Selector de color |
| `BotonMenu(id, texto, opciones)` | Un botón que abre una lista de acciones | Botón de menú |
| `BarraEstado(id)` | Contar qué pasa en la ventana, en su parte inferior | Información de estado |
| `Medidor(id, minimo, maximo)` | Mostrar una magnitud dentro de un rango | Medidor |

La norma de referencia es ISO 9241-161:2025, sobre los elementos visuales de una interfaz. Quedan fuera por
ser muy específicos el avatar, el carrusel, el mapa, la leyenda de gráfico, el designador implícito y el
tokenizador.

## 1. `SelectorColor`

Un botón con la muestra y el código del color. Al pulsarlo abre un panel con la gama, el tono, unas muestras
y un campo para escribir el código.

| Propiedad | Valor | Al crearlo |
| --- | --- | --- |
| `color` | Texto `"#RRGGBB"`. Admite minúsculas y se lee en mayúsculas | `"#000000"` |

| Evento | Recibe | Cuándo |
| --- | --- | --- |
| `color_cambiado` | `id`, `color` | Al elegir otro color, también si lo cambia el programa |

No hay transparencia. Un texto que no es un color es un error y no cambia el valor.

- Se abre con un clic, `Enter`, `Espacio` o flecha abajo. Se cierra con `Escape`, al pulsar fuera o al pasar a otro control.
- En la gama y en el tono se avanza con las flechas, y diez veces más con `Mayús`.
- Un código vale en cuanto está completo, con o sin `#`. Con `Enter`, además se cierra.
- Un blanco, un gris o un negro no tienen tono: el panel recuerda el último que se eligió.

```clrs-es
SelectorColor("fondo")
Establecer("fondo", "color", "#1F6CC9")
Conectar("fondo", "color_cambiado", CambiarFondo)
```

## 2. `BotonMenu`

Funciona como un `Menu`, pero en cualquier lugar de la ventana y no sólo en una `BarraMenu`. Siempre
muestra una flecha, para que se vea que abre algo.

| Propiedad | Valor |
| --- | --- |
| `texto`, `icono`, `marco` | Como en `Boton` |
| `opciones` | Lista de textos, como en `Menu` |

| Evento | Recibe | Cuándo |
| --- | --- | --- |
| `opcion_activada` | `id`, `indice`, `texto` | Al elegir una opción |

- Se abre con un clic, `Enter`, `Espacio` o flecha abajo, y se cierra con `Escape`.
- No recuerda la última opción: para elegir un valor está `ListaDesplegable`.
- `BarraHerramientas` también lo admite.
- Sin opciones se ve atenuado y no se abre, como un `Menu`.

## 3. `BarraEstado`

| Propiedad | Valor | Al crearla |
| --- | --- | --- |
| `texto` | El mensaje, a la izquierda | `""` |

Con `Anexar`, `Preponer` y `Quitar` se colocan a la derecha componentes que sólo informan: `Etiqueta`,
`BarraProgreso`, `IndicadorCarga`, `Medidor` y `Separador`.

- Se añade al final de la `Caja` principal, como `BarraMenu` se añade al principio. Queda en el borde de abajo aunque sobre
  sitio, sin tener que expandir nada.
- Si no cabe todo, primero se estrechan las barras y después se recorta el texto. El lector de pantalla lo lee entero.
- Un cambio de `texto` lo anuncia el lector de pantalla sin mover el foco.
- No es para errores que piden una respuesta: para eso está `DialogoAlerta`.

```clrs-es
BarraEstado("estado")
Anexar("base", "estado")
Establecer("estado", "texto", "4 alumnos")
```

## 4. `Medidor`

No es una `BarraProgreso`, aunque se parezcan:

| | `BarraProgreso` | `Medidor` |
| --- | --- | --- |
| Pregunta que responde | ¿Cuánto falta para terminar? | ¿Cuál es el nivel actual? |
| Ejemplos | Una descarga, una instalación | Batería, memoria, temperatura, espacio en disco |
| Rango | De 0 a 1 | El que diga el programa |
| Avance sin medida conocida | Sí, con `PulsarProgreso` | No: siempre hay un valor |
| Niveles de atención | No | Sí, si el programa los define |

Por dentro pueden compartir el dibujo de la barra, pero son componentes distintos, también para el lector de
pantalla.

| Propiedad | Valor | Al crearlo |
| --- | --- | --- |
| `valor` | Número dentro del rango; fuera es un error. Si al cambiar el rango queda fuera, pasa al extremo más cercano | `minimo` |
| `minimo`, `maximo` | Números; `minimo` es menor que `maximo` | Los del constructor |
| `bajo`, `alto` | Límites de las tres zonas, o `NULO` | `NULO` |
| `optimo` | Un valor de la zona buena, o `NULO` | `NULO` |
| `nivel` | `"normal"`, `"atencion"` o `"critico"`; sólo se lee | `"normal"` |
| `texto`, `mostrar_texto`, `orientacion` | Como en `BarraProgreso`. Sin `texto`, dice en qué porcentaje del rango está | |

- No tiene eventos propios: muestra un dato, no lo pide.
- Uno vertical se llena de abajo arriba, como un termómetro.
- El lector de pantalla dice el texto y, si no es normal, el nivel: «90 %, crítico».

### Cómo se calcula el nivel

`bajo` y `alto` dividen el rango en tres zonas. La zona donde está `optimo` es la buena:

| Distancia entre la zona del valor y la buena | `nivel` | Cómo se ve |
| --- | --- | --- |
| Es la misma | `normal` | Barra azul |
| Está al lado | `atencion` | Barra ámbar, con un triángulo |
| Está en el otro extremo | `critico` | Barra roja, con un círculo de aviso |

- Sin `bajo` ni `alto` el nivel siempre es `normal`.
- Sin `optimo`, la zona buena es la de en medio.
- Un valor igual a `bajo` o a `alto` está en la zona de en medio.
- `bajo` y `alto` se ven como dos marcas finas sobre la barra.
- Basta con uno de los dos límites: entonces hay dos zonas, y nunca se llega a `critico`.
- Se debe cumplir `minimo` ≤ `bajo` ≤ `alto` ≤ `maximo`, y `optimo` tiene que estar en el rango. Si no, es un error y no cambia
  nada.

El uso del procesador es bueno cuando es poco:

```clrs-es
Medidor("procesador", 0, 100)
Establecer("procesador", "bajo", 60)
Establecer("procesador", "alto", 85)
Establecer("procesador", "optimo", 0)
Establecer("procesador", "valor", 90)
```

Con 40 el nivel es `normal`; con 70, `atencion`; con 90, `critico`.

## 5. Qué más hay que hacer

| Qué | Bloque |
| --- | ---: |
| Ayuda y autocompletado en el editor, como los demás componentes | 14 |
| Colores y fragmentos del editor | 18 |
| Complejidad: el costo de crearlos, cambiarlos y atender sus eventos | 19 |
| README e instrucciones de Copilot | 22 |

Un programa de la 3.0 no tiene que cambiar nada. Si incluye `clrs.lib.gui` y tiene una función con uno de estos cuatro
nombres, la suya sigue teniendo preferencia, como con cualquier otra función de una biblioteca.
