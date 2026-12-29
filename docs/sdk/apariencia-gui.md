# Apariencia de `clrs.lib.gui` en la 4.0.0

**Estado:** estilo aprobado con una maqueta. Se programa en el bloque 11 del [plan](plan-4.0.md#8-bloques),
después del ensayo del bloque 3.

El diseño es uno solo para los 48 componentes, igual en Windows y en Linux: los 44 de la
[biblioteca 3.0](../gui/library-3.0.md), que se escriben igual, y los
[cuatro nuevos](componentes-nuevos.md).

## 1. Qué es del sistema y qué es nuestro

| Parte | Quién la dibuja |
| --- | --- |
| Barra de título y botones de cerrar, maximizar y minimizar | El sistema |
| Diálogo para elegir archivos (`DialogoArchivo`) | El sistema |
| Contenido de la ventana, menús, diálogos y ayudas emergentes | CLRS VM |

- La propiedad `decorada` sigue decidiendo si se ve la barra de título.
- Un diálogo sólo muestra el botón de cerrar.
- Donde el sistema no dibuja la barra, como en algunos escritorios de Linux, la dibuja CLRS con el tema de la
  ventana: el título y los botones de minimizar, maximizar y cerrar. Se puede arrastrar, y el doble clic
  maximiza, como en cualquier otra ventana.

## 2. Principios

1. **Minimalista.** Grises neutros y un solo color, el azul. El azul significa elegido, con foco, enlace o
   predeterminado; nunca es un adorno. Sólo `Medidor` usa otros dos, ámbar y rojo, para avisar de un nivel.
2. **La referencia es VS Code** en colores, listas, árbol, tabla, pestañas y menús. **De Iced** se toma el
   espacio: controles más altos y más separación. Es inspiración: los iconos son del banco propio.
3. **Líneas, no sombras.** Sólo tiene sombra lo que flota: menús, listas abiertas, ayudas y diálogos.
4. **No se promete lo que la biblioteca no tiene.** Un botón lleva texto o icono, no los dos. Un `Boton` no
   puede marcarse como principal, así que todos se ven igual. Sólo es azul el `boton_predeterminado` de un `DialogoAlerta`.

## 3. Temas

Hay un tema claro y uno oscuro. Por omisión se usa el del sistema, también si cambia con la ventana
abierta. Un programa puede elegir con una función que ya existe: `EstablecerModoTema("claro")`,
`"oscuro"` o `"sistema"`.

`EstablecerTema(nombre)` elige hoy un tema de GTK por su nombre, y en la 4.0.0 no habrá temas de GTK. Qué
hace entonces es una [decisión pendiente](plan-4.0.md#12-decisiones-pendientes).

| Color | Dónde se usa | Claro | Oscuro |
| --- | --- | --- | --- |
| `fondo` | Fondo de la ventana | `#FAFAFA` | `#1F1F1F` |
| `superficie` | Botones, campos, listas y menús | `#FFFFFF` | `#292929` |
| `texto` | Texto | `#24272C` | `#DEDFE1` |
| `suave` | Texto secundario, marcadores e iconos de apoyo | `#5C626B` | `#A6A8AC` |
| `linea` | Separaciones y marcos de grupos | `#E2E4E8` | `#3A3A3B` |
| `borde` | Bordes de los controles | `#81868F` | `#7F8185` |
| `senalado` | Control señalado con el puntero | `#EFF0F2` | `#333334` |
| `pulsado` | Control pulsado y fondo de una barra de progreso | `#E3E5E8` | `#3F3F41` |
| `elegido` | Fila, opción o botón alternable elegido | `#DBE9FB` | `#1D3B5E` |
| `acento` | Casilla, radio e interruptor activos, día elegido, progreso, insignia y botón predeterminado | `#0B62C4` | `#1F6CC9` |
| `acento-senalado` | Botón predeterminado señalado | `#0A55AA` | `#2672D0` |
| `acento-texto` | Foco, enlaces y pestaña activa | `#0B5CB8` | `#6CB0F7` |
| `sobre-acento` | Texto e iconos sobre el azul | `#FFFFFF` | `#FFFFFF` |
| `atencion` | Nivel de atención de un `Medidor` | `#B06A00` | `#E0A23A` |
| `critico` | Nivel crítico de un `Medidor` | `#B3261E` | `#F2928B` |

Ningún control lleva un color escrito aparte: todos salen de esta tabla. El velo que cubre la ventana detrás
de un diálogo es negro al 28 % en claro y al 50 % en oscuro.

El texto tiene un contraste de al menos 4.5 a 1 con su fondo, y el borde de los controles, de 3 a 1. Lo
deshabilitado se ve al 45 % y queda fuera de esa regla.

## 4. Medidas

| Qué | Medida, en píxeles |
| --- | ---: |
| Texto | 14 |
| Texto pequeño: insignias y días de la semana | 12 |
| `Encabezado` de nivel 1, 2 y 3 | 22, 18 y 15, en seminegrita |
| Alto de botones, campos y listas desplegables | 32 |
| Alto de una fila de lista, árbol o menú | 28 |
| Alto de una `BarraEstado` | 28 |
| Grosor de `BarraProgreso` y de `Medidor` | 6 y 10 |
| Alto de una fila de tabla | 30, y 32 el encabezado |
| Casilla y radio | 17 |
| Interruptor | 38 × 20 |
| Icono | 16, con trazo de 1.25 |
| Margen interior de una ventana | 16 |
| Sangría de cada nivel del árbol | 20 |
| Borde | 1 |
| Esquinas de controles | 4 |
| Esquinas de grupos, listas y menús | 6 |

Son los valores cuando el programa no indica otros. `separacion`, `ancho_minimo` y las demás propiedades
mandan sobre ellos. Todo crece con la escala de pantalla del sistema.

La letra será la misma en los dos sistemas e irá dentro de CLRS VM. Se elige en el bloque 3, con una
licencia que permita repartirla.

## 5. Estados

| Estado | Cómo se ve |
| --- | --- |
| Señalado | Fondo `senalado` |
| Pulsado | Fondo `pulsado` |
| Con foco | Línea `acento-texto` de 2 píxeles alrededor, igual en todos los controles |
| Elegido | Fondo `elegido`; en un `BotonAlternable`, también el borde azul |
| Deshabilitado | Al 45 %, sin responder |

Nada se distingue sólo por el color: una casilla lleva su marca, una pestaña activa su línea y su texto en
seminegrita, una rama del árbol su flecha y un `Medidor` un icono cuando pide atención.

## 6. Iconos

La propiedad `icono` admite los nombres comunes que ya usa la 3.0.0, como `document-save` o `edit-delete`. Los
dibujos son del banco propio, así que se ven igual en los dos sistemas y siguen el color del tema. Con un
nombre que no está, el programa avisa y se ve una figura neutra. La lista se cierra en el bloque 11.

## 7. Movimiento

Las animaciones son breves y sólo acompañan un cambio, como abrir una sección. Si el sistema pide menos
movimiento, no se hacen. `IndicadorCarga` sigue girando, más despacio, porque el giro es su información.

## 8. Cómo se comprueba

- Los colores, con una prueba que calcula el contraste de cada pareja en los dos temas.
- Cada componente, con una imagen de referencia en claro y en oscuro.
- El teclado y el lector de pantalla, con los programas de [aceptación](../gui/acceptance.md).
