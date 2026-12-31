# Biblioteca GUI 3.0.0 — diseño acordado

Este documento reúne las decisiones de `clrs.lib.gui` para la versión 3.0.0. Siguen
vigentes en la 4.0.0, que añade [cuatro componentes](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/componentes-nuevos.md) y cambia los
[temas](https://github.com/j-hernandez-dev/clrs-sdk/blob/main/docs/apariencia-gui.md#3-temas). Cada componente tiene su ficha en [api-catalog.md](api-catalog.md).

La meta es docente: el estudiante elige el componente por su función, consulta o
modifica sus propiedades y conecta su comportamiento.

## 1. Reglas de la API

1. Un estado que se lee o se modifica es una **propiedad** (`Obtener`, `Establecer`).
2. Un aviso es un **evento** (`Conectar`); recibe una función, nunca su nombre como texto.
3. Cambiar la jerarquía, abrir algo que responde o dar una orden puntual es una **acción**.
4. La única acción nueva es `AgregarSeccion(id, titulo, contenido)`.
5. Ningún constructor devuelve un objeto y todos tienen un número fijo de argumentos.

## 2. Inventario

44 componentes: 17 conservan su nombre, 7 lo cambian y 20 son nuevos.

| N.º | Componente | Nombre anterior |
| ---: | --- | --- |
| 1 | `Ventana` | |
| 2 | `VentanaAplicacion` | |
| 3 | `Dialogo` | nuevo |
| 4 | `DialogoAlerta` | |
| 5 | `DialogoArchivo` | |
| 6 | `Boton` | |
| 7 | `Enlace` | `BotonEnlace` |
| 8 | `BotonAlternable` | |
| 9 | `CampoEntrada` | `Entrada` |
| 10 | `CampoContrasena` | `EntradaContrasena` |
| 11 | `AreaTexto` | |
| 12 | `CampoNumerico` | `EntradaNumerica` |
| 13 | `SelectorFecha` | `Calendario` |
| 14 | `SelectorHora` | nuevo |
| 15 | `Casilla` | |
| 16 | `BotonRadio` | nuevo |
| 17 | `Interruptor` | nuevo |
| 18 | `ListaDesplegable` | |
| 19 | `CuadroCombinado` | nuevo |
| 20 | `CuadroLista` | `ListaVisual` |
| 21 | `Deslizador` | |
| 22 | `Menu` | nuevo |
| 23 | `BarraMenu` | nuevo |
| 24 | `MenuContextual` | nuevo |
| 25 | `Pestanas` | nuevo |
| 26 | `MigasPan` | nuevo |
| 27 | `BarraHerramientas` | nuevo |
| 28 | `BarraDesplazamiento` | nuevo |
| 29 | `Caja` | |
| 30 | `Cuadricula` | |
| 31 | `ContenedorDesplazable` | |
| 32 | `Grupo` | nuevo |
| 33 | `Expandible` | nuevo |
| 34 | `Acordeon` | nuevo |
| 35 | `Separador` | nuevo |
| 36 | `Tabla` | `VistaColumnas` |
| 37 | `ListaJerarquica` | nuevo |
| 38 | `Etiqueta` | |
| 39 | `Encabezado` | nuevo |
| 40 | `Imagen` | |
| 41 | `AyudaEmergente` | nuevo |
| 42 | `BarraProgreso` | |
| 43 | `IndicadorCarga` | |
| 44 | `Insignia` | nuevo |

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

## 4. Relaciones entre componentes

| Relación | Quién la usa | Cambia el padre | Termina |
| --- | --- | --- | --- |
| Contener | contenedores y sus hijos visuales | sí | al quitar el hijo o cerrar el contenedor |
| Asociar | `BarraMenu` y sus `Menu` | sí | al quitar el menú o cerrar la barra |
| Anclar | `MenuContextual` y `AyudaEmergente` con su destino | no | al cerrar el destino |
| Depender | `Dialogo` de su ventana padre | no | al cerrar la ventana padre |
