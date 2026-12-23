# Bloque 10 — Modelo de costos GUI

## Alcance

`src/standard-library/gui/GuiCostCatalog.js` es la autoridad del costo directo
de las funciones y las propiedades de los componentes públicos.
`GuiFunctionCatalog.js` y la ayuda del editor proyectan ese contrato. Cada
propiedad declara su perfil de costo en `GuiComponentCatalog.js`; sin perfil, el
costo se deduce de su dominio. No se
agregan funciones CLRS, capacidades de runtime ni dependencias nativas.

El análisis usa la resolución semántica existente, no coincidencias de texto:
una función de usuario homónima conserva su propio costo. El resultado se
integra en el álgebra, las funciones de costo, mejor/peor caso, recurrencias y
el informe actuales. El sidecar `report.guiCostModel` no es enumerable; el
contrato JSON histórico no cambia. El JavaScript generado no incluye el
analizador ni los metadatos de costos del catálogo.

## Unidades y supuestos

- Se analiza trabajo directo con argumentos válidos, no tiempo de reloj.
- `c` agrupa operaciones acotadas. Accesos al registro y operaciones nativas
  elementales se modelan como unitarios; anexar al modelo usa costo amortizado.
- `volumen GUI(x)` cuenta los caracteres y valores/celdas recorridos, incluyendo
  dimensiones interiores. No se sustituye el volumen de una matriz o colección
  de textos por la sola longitud de su arreglo exterior.
- Para literales: un escalar cuesta una unidad; una cadena, una unidad más sus
  caracteres decodificados; un arreglo, una unidad más los volúmenes de sus
  elementos. Los factores constantes no pretenden medir instrucciones de CPU.
- IDs y nombres de propiedades/eventos tienen tamaño acotado en este modelo,
  y también la cantidad de menús de una barra.
  Los nombres de tema no son un enum cerrado y sí tienen longitud variable.
- Se excluyen aprovisionamiento/inicialización del entorno, dibujado y
  composición nativa, latencia de E/S y espera humana. Seleccionar una ruta
  mediante un diálogo no equivale a leer/escribir el contenido del archivo.
- El despacho de eventos, sus payloads y los cuerpos de callbacks, incluidos
  los inmediatos, no se suman al costo directo de la llamada GUI que los provoca.
  Cada callback tiene su análisis por invocación. La frecuencia de los eventos
  no se deduce de `n`: el informe **no acota la sesión interactiva completa**.
- Las medidas de entrada presuponen que otros callbacks no mutan esos datos
  concurrentemente. Las escrituras, alias o escapes detectados invalidan la
  conservación de la medida; no se reutiliza ciegamente el tamaño original.

Estos supuestos se muestran en el informe de complejidad, no sólo aquí.

## Catálogo de operaciones

Las fórmulas de estado describen qué trabajo interviene; no son una afirmación
de cota ajustada cuando el tamaño del estado no está probado desde la entrada.

| Operaciones | Modelo directo |
| --- | --- |
| Ventana, VentanaAplicacion, Etiqueta, Boton, Casilla, BotonRadio, BotonAlternable, Enlace, ListaDesplegable, Tabla, DialogoAlerta, Grupo, Expandible, Encabezado, AyudaEmergente, Insignia, CuadroCombinado, Dialogo, Menu, MenuContextual, MigasPan | `c + volumen` de los textos/colecciones iniciales. |
| CampoEntrada, CampoContrasena, AreaTexto, CampoNumerico, Deslizador, BarraProgreso, IndicadorCarga, Interruptor, SelectorFecha, SelectorHora, Caja, Cuadricula, ContenedorDesplazable, CuadroLista, DialogoArchivo, Separador, Pestanas, Acordeon, BarraMenu, BarraHerramientas, BarraDesplazamiento, ListaJerarquica | Cantidad acotada de campos y operaciones. |
| Imagen | Carga/decodificación externa; la longitud de la ruta no determina los bytes ni píxeles procesados. |
| Mostrar, Ocultar, Enfocar, Quitar, Maximizar, Minimizar, PantallaCompleta, Restaurar, PulsarProgreso, Iniciar, Parar, MarcarDia, DesmarcarDia, LimpiarMarcas, LimpiarImagen | Trabajo acotado bajo el modelo; no incluye renderizado ni despacho. El calendario tiene a lo sumo 31 marcas. |
| Contener, Anexar, Preponer, Colocar | `c + h`, por comprobar los ancestros y evitar ciclos. |
| AgregarSeccion | `c + h + longitud del título`. |
| Cerrar | Desmontaje del estado alcanzado: ventanas, recursos, conexiones y operaciones pendientes. Las búsquedas/retiradas de conexiones pueden ser cuadráticas; no se presume costo constante ni lineal. |
| AnexarFila | `c + volumen(fila)`, por validación, copia y serialización; anexado amortizado, sin dibujado de celdas. |
| QuitarFila, LimpiarFilas | Actualización/liberación del modelo de filas existente; su tamaño no es el ID recibido. |
| MostrarAlerta, ElegirAlerta | Reconstrucción de la configuración existente, sin contar espera humana. |
| AbrirArchivo, AbrirArchivos, GuardarArchivo, ElegirCarpeta, ElegirCarpetas | Reconstrucción del selector y conversión de las rutas obtenidas; los plurales recorren todos los resultados. |
| EstablecerTema, ObtenerTema | Transferencia del nombre recibido o almacenado, sin recálculo de estilos/repintado. |
| EstablecerModoTema, ObtenerModoTema | Modo de dominio acotado. |
| Conectar | Registro de un número acotado de señales/controladores. `cambio` y `seleccion_cambiada` pueden leer y serializar una instantánea inicial de tamaño variable. Un evento dinámico no se presume constante. No ejecuta el callback al registrarlo. |
| Establecer, Obtener | Depende de la propiedad y del tipo demostrado; véase abajo. |

### Propiedades

- Escalares/enums, fecha y hora de hasta tres números: trabajo acotado.
- Texto: el setter valida/transfiere el dato; el getter depende de la longitud
  almacenada. Los setters de imagen dependen del recurso, no sólo de su nombre.
- `datos`, `opciones`, `columnas`: recorridos, validación, copia o serialización.
  Reemplazar columnas también valida filas existentes y reconstruye conexiones.
- `seleccion`: DropDown conserva el índice escalar; listas/tablas pueden recorrer
  filas o selecciones y ordenar índices. Cambiar `modo_seleccion` puede reconstruir
  estado; consultar su enum es acotado. `grupo` puede recorrer miembros existentes, igual que
  escribir `activo` en un `BotonRadio`.
- `CuadroCombinado`: asignar `opciones` prepara un índice de sus textos, así que
  escribir `texto` depende sólo del texto recibido. Escribir `seleccion` copia el
  texto de la opción guardada; leerla es acotado.
- `Pestanas` y `Acordeon`: leer `cantidad` o `seleccion` es acotado. Escribir la
  `seleccion` de un `Acordeon` busca la sección entre las que tiene.
- `Menu` y `MenuContextual`: asignar `opciones` recorre las anteriores y las nuevas.
  Cambiar `titulo` o `habilitado` busca el menú entre los de su barra, igual que
  `Quitar`.
- `MigasPan`: asignar `ruta` retira los elementos anteriores y crea los nuevos.
- `ListaJerarquica`: asignar `datos` valida y reemplaza los elementos; leerlos los
  copia. Asignar `seleccion` o `expandidos` recorre las ramas que se abren o se
  pliegan y sus elementos. Leer `seleccion` es acotado; leer `expandidos`, no.
- Alertas y selectores: cualquier setter reconstruye la configuración, incluidos los botones
  o filtros ya guardados. No se atribuye O(1) sólo porque el nuevo dato sea booleano.

El tipo se obtiene de una factory dominante en un tramo lineal de la misma
función, nunca del prefijo del ID. Sin ese hecho se consideran los tipos públicos
compatibles: sólo se usa un modelo determinado cuando coinciden sus categorías.
Ramas, llamadas desconocidas, cierres, conexiones y suspensiones invalidan esos
hechos locales. Nombres dinámicos/prototipos no se convierten en propiedades.

## Composición y límites de precisión

Los literales locales dominantes sin alias/escrituras/escapes conservan su
volumen. Los parámetros no mutados se representan con medidas simbólicas y
reciben alias `n`, `m`, etc. en la notación asintótica, sin perder su expresión
original. Por ejemplo, repetir una transferencia de texto `n` veces produce
`O(n m)`, donde `m` es el volumen del texto, no su valor numérico.

La anotación algebraica `dato GUI(v, l)` preserva el volumen de arreglos y cadenas
al sustituir parámetros entre funciones. No es una función del lenguaje ni
convierte un arreglo en un número. El segundo argumento es opcional: sólo guarda
la longitud exterior cuando se conoce. `volumen GUI` se reduce a `v` y `Longitud` a
`l`; nunca se usa el volumen profundo como longitud exterior. Una medida de
volumen desconocido no recibe un alias de tamaño conocido.
Las recurrencias reutilizan los mecanismos existentes de composición y tamaños.

No se reconstruye el heap GTK ni el historial completo de modelos, callbacks,
jerarquías, archivos o selecciones del usuario. Cuando ese estado es necesario
pero no se puede demostrar su tamaño, se conserva **O(?)** con la operación,
el modelo y la causa en español. Se reutiliza `CLRS_ASYMPTOTIC_UNKNOWN_COST`;
no se presenta como una función estándar faltante ni como un error de GTK.
Las mutaciones/alias se tratan conservadoramente, por función, sin prometer un
análisis general de alias o una cota de eventos. Esto puede perder precisión
incluso en casos que una persona podría resolver manualmente.

## Verificación

`npm run test:gui:cost` ejecuta 16 pruebas enfocadas, incluidas también en
`npm run test:unit`. Cubren todos los descriptores, factories y
propiedades; constantes/volúmenes; modelos dinámicos; nombres homónimos y
prototipos; ramas, ciclos, recurrencias, reenvíos y mutaciones; instantáneas de
eventos; callbacks separados; ayuda y ausencia del analizador en JS generado.

Son pruebas del análisis estático: **no requieren GTK y no son mediciones de
rendimiento nativo**. Se reutiliza además el corpus de regresión de lenguaje,
generación, DAP, diagramador, runtime y exportación. Las validaciones nativas de
bloques anteriores conservan su evidencia y límites; no se certifican nuevas
plataformas ni se modifica el aprovisionamiento. No se cambia versión ni se
genera VSIX en este bloque.
