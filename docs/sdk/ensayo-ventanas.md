# Ensayo de ventanas con egui

**Estado:** terminado, en Windows y en Linux. Es el bloque 3 del [plan](plan-4.0.md#8-bloques).

**Conclusión: egui sirve.** Lo difícil funciona en los dos sistemas, el aspecto es el
[aprobado](apariencia-gui.md) y las ventanas son más rápidas y ligeras que con GTK. No hace falta probar Iced.

El ensayo fue un programa aparte, con egui 0.38.1, que no forma parte del SDK. Tenía una ventana de trabajo y
un formulario con lo más complicado de la biblioteca, y un segundo hilo que hacía de programa CLRS.

## 1. Qué se comprobó

| Qué | Resultado |
| --- | --- |
| Apariencia en claro y oscuro | Igual que la maqueta, con las mismas medidas y colores |
| Lista jerárquica, tabla, pestañas, menús, fecha, hora y medidor | Se componen con las piezas de egui y se manejan con ratón y teclado |
| Tabla con 100,000 filas | Dibujar la ventana cuesta 0.17 ms, lo mismo que con 4 |
| Reparto del espacio | Las cajas y cuadrículas siguen las reglas de GTK con un [cálculo propio](#reparto-del-espacio) |
| Lector de pantalla | Windows recibe cada control con su nombre, su estado y su nivel; sólo falla la [segunda ventana de eframe](#ventanas-independientes) |
| Alerta que espera una respuesta | El programa se detiene en su línea y la ventana sigue viva |
| Un cálculo largo | La ventana sigue respondiendo. En la 3.0.0 deja de contestar hasta que termina |
| Un Windows sin tarjeta gráfica | Abre con wgpu, no con OpenGL: hay que [llevar los dos](#opengl-con-wgpu-de-reserva) |
| Licencias | Las 187 dependencias en Windows son permisivas |

El lector de pantalla se comprobó con la interfaz de accesibilidad de Windows, que es de donde leen Narrador y
NVDA. No se escuchó con ninguno de los dos.

## 2. Medidas

En el mismo equipo, con la ventana de trabajo:

| | GTK, en la 3.0.0 | egui con OpenGL | egui con wgpu |
| --- | ---: | ---: | ---: |
| Hasta ver la ventana | 1,400 a 2,600 ms | 240 a 360 ms | 430 a 580 ms |
| Memoria | 205 MB | 49 MB | 305 MB |
| Procesador en reposo | | 0 % | Casi 0 % |
| Tamaño | 109 MB | 7.8 MB | 13.5 MB |

## 3. Decisiones para el bloque 11

### El programa y la ventana van en hilos distintos

CLRS VM ejecuta el programa en su hilo y guarda los componentes con sus propiedades. El hilo de la ventana los
dibuja y le manda los eventos. Así un cálculo largo no congela la ventana, y `MostrarAlerta` o `AbrirArchivo`
sólo detienen al programa. Los eventos se atienden de uno en uno y en orden, como en la 3.0.0.

### Ventanas independientes

eframe, la parte de egui que abre ventanas, supone una principal y otras que dependen de ella, y a esas otras
no las expone al lector de pantalla. En CLRS puede haber varias `Ventana` y cerrar cualquiera.

CLRS VM manejará sus ventanas directamente, con las piezas que ya usa eframe. Cada una tiene su propio
contexto. Con eso, en el ensayo la segunda ventana se leyó completa y recibió el foco.

### Reparto del espacio

egui coloca las cosas según las dibuja, y no conoce `expandir_horizontal`, las alineaciones ni las celdas que
ocupan varias columnas. Se calcula antes el lugar de cada componente y egui sólo lo dibuja ahí:

1. Cada componente dice su ancho mínimo y su ancho natural.
2. Cada uno recibe el mínimo, luego crece hasta el natural, y lo que sobra se reparte entre los que expanden.
3. Con el ancho decidido se calculan los altos, que pueden depender de él si un texto salta de línea.

El cálculo no depende de egui y se prueba sin abrir ventanas. El tamaño mínimo de una ventana sale de él.

### OpenGL, con wgpu de reserva

OpenGL es más ligero que wgpu en todo, pero no siempre está: en un Windows de GitHub, sin tarjeta gráfica, la
ventana no abrió («egui_glow requires opengl 2.0+»). Con wgpu sí, en 670 ms y con el mismo aspecto.

CLRS VM probará primero OpenGL y, si no puede, usará wgpu. Llevar los dos suma unos 6 MB. Así abre también en
máquinas virtuales y escritorios remotos.

### Letra

La de fábrica de egui, Ubuntu, tiene una licencia propia. No se incluye: irá la nuestra, con licencia OFL.

## 4. Qué hay que resolver al programarla

| Detalle | Qué se hace |
| --- | --- |
| egui anuncia «marcado» lo que está «elegido» | Se indica el estado correcto en listas, árbol, pestañas y tabla |
| Una fila elegida no se anuncia, porque AccessKit aún no describe tablas en Windows | Se expone cada celda |
| Al elegir en un menú, el foco se pierde | Vuelve al botón que lo abrió |
| Las flechas mueven el foco entre controles cercanos | Se desactiva: en un formulario, para eso está el tabulador |
| El calendario obliga a pasar por cada día con el tabulador | Un solo paso, y flechas dentro |
| `CuadroCombinado` sin elegir con flechas | egui trae una ayuda para completar texto que ya lo hace |
| El diálogo de archivos no permite cambiar el texto del botón | `etiqueta_aceptar` se pide directamente al sistema |
| `tecla` y `codigo` usan los nombres de GTK | Una tabla de equivalencias |
| `icono` usa los nombres de los iconos de GTK | Se conservan los comunes, [con dibujos propios](apariencia-gui.md#6-iconos) |

## 5. Linux

Se probó en Ubuntu 22.04, en GitHub, con una pantalla virtual y sin tarjeta gráfica:

| Qué | Resultado |
| --- | --- |
| X11 | Se ve la ventana en 65 ms, con la barra de título del escritorio |
| Wayland | Se ve en 36 ms, con el mismo aspecto |
| Lector de pantalla | Orca recibiría lo mismo que en Windows, también en la segunda ventana, y se pueden pulsar los botones |
| Compatibilidad | Lo compilado ahí pide glibc 2.35: Ubuntu 22.04, Debian 12 o posteriores |
| Lo que hay que instalar | Nada más que lo que trae un escritorio: el programa sólo enlaza con la biblioteca de C |

Quedan estos detalles para el bloque 11, que se probarán en Linux en cada envío:

- **Al cerrar la segunda ventana, el ensayo se detuvo.** Soltaba la ventana antes que su superficie de dibujo.
  En Windows no pasa nada; en X11 es un error. Hay que soltarlas en el otro orden.
- **La ventana no dice su nombre** al lector de pantalla ([egui 9328](https://github.com/emilk/egui/issues/9328)).
  Se le pone al crearla.
- **No llegó si una rama del árbol está abierta.** En Windows sí.
- **La barra de título en Wayland** no se pudo ver, porque la pantalla virtual no permitió capturarla. Donde el
  escritorio no la dibuja, como en GNOME, la pondrá [CLRS con su tema](apariencia-gui.md#1-qué-es-del-sistema-y-qué-es-nuestro).
