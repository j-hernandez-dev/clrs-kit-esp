//! Las ayudas de `clrs.lib.gui`. Las propiedades y los eventos de cada componente salen de su tabla.

use super::{Entry, entry};

const ID: &str = "Identificador único del componente dentro de la ejecución.";

/// El costo de crear un componente que recibe textos o datos.
const CONTENT: (&str, &str) = (
    "c + volumen de los argumentos indicados",
    "Valida y transfiere el contenido inicial; las colecciones se recorren y copian.",
);
/// El de crear cualquier otro.
const FIXED: (&str, &str) = (
    "c",
    "Crea un componente con una cantidad acotada de campos.",
);

pub(super) const ENTRIES: &[Entry] = &[
    entry("Ventana", "Crea una ventana general.")
        .receiving(&[ID, "Título de la ventana."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "VentanaAplicacion",
        "Crea una ventana integrada con la aplicación de la ejecución.",
    )
    .receiving(&[ID, "Título de la ventana."])
    .working(CONTENT.0, CONTENT.1),
    entry("Etiqueta", "Crea una etiqueta de texto literal.")
        .receiving(&[ID, "Texto literal del componente."])
        .working(CONTENT.0, CONTENT.1),
    entry("CampoEntrada", "Crea un campo de texto de una línea.")
        .receiving(&[ID])
        .working(FIXED.0, FIXED.1),
    entry(
        "CampoContrasena",
        "Crea un campo especializado para contraseñas.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry("AreaTexto", "Crea un área de texto de varias líneas.")
        .receiving(&[ID])
        .working(FIXED.0, FIXED.1),
    entry("Boton", "Crea un botón de acción.")
        .receiving(&[ID, "Texto literal del componente."])
        .working(CONTENT.0, CONTENT.1),
    entry("Casilla", "Crea una casilla de selección.")
        .receiving(&[ID, "Texto literal del componente."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "BotonAlternable",
        "Crea un botón con estado activado o desactivado.",
    )
    .receiving(&[ID, "Texto literal del componente."])
    .working(CONTENT.0, CONTENT.1),
    entry("Enlace", "Crea un enlace que abre una dirección.")
        .receiving(&[ID, "Dirección del enlace.", "Texto literal del componente."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "CampoNumerico",
        "Crea un campo numérico con rango e incremento.",
    )
    .receiving(&[
        ID,
        "Límite inferior.",
        "Límite superior.",
        "Incremento positivo; inicializa la propiedad paso.",
    ])
    .working(FIXED.0, FIXED.1),
    entry(
        "Deslizador",
        "Crea un deslizador numérico con orientación y rango.",
    )
    .receiving(&[
        ID,
        "Orientación del deslizador.",
        "Límite inferior.",
        "Límite superior.",
        "Incremento positivo; inicializa la propiedad paso.",
    ])
    .working(FIXED.0, FIXED.1),
    entry("BarraProgreso", "Crea una barra de progreso.")
        .receiving(&[ID])
        .working(FIXED.0, FIXED.1),
    entry(
        "IndicadorCarga",
        "Crea un indicador de carga inicialmente detenido.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry("ListaDesplegable", "Crea una lista desplegable de cadenas.")
        .receiving(&[ID, "Opciones de texto."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "SelectorFecha",
        "Crea un selector de fecha con valores [año, mes, día].",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry("Imagen", "Crea una imagen desde un archivo.")
        .receiving(&[ID, "Ruta del archivo de imagen."])
        .working(
            "c + carga y decodificación de la imagen",
            "La longitud de la ruta no mide los bytes ni los píxeles decodificados; no se \
         conoce ese costo desde el AST.",
        ),
    entry(
        "Caja",
        "Crea un contenedor que organiza sus hijos en una fila o columna.",
    )
    .receiving(&[ID, "Orientación de los hijos.", "Separación entre hijos."])
    .working(FIXED.0, FIXED.1),
    entry("Cuadricula", "Crea un contenedor de filas y columnas.")
        .receiving(&[ID])
        .working(FIXED.0, FIXED.1),
    entry(
        "ContenedorDesplazable",
        "Crea un contenedor desplazable con un solo hijo principal.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "CuadroLista",
        "Crea un cuadro de lista con componentes seleccionables.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry("Tabla", "Crea una tabla de datos con encabezados.")
        .receiving(&[ID, "Títulos de las columnas."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "DialogoAlerta",
        "Crea un diálogo de alerta; no es un widget.",
    )
    .receiving(&[ID, "Mensaje principal del diálogo."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "DialogoArchivo",
        "Crea un selector de rutas locales; no es un widget.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "BotonRadio",
        "Crea una opción de la que sólo puede haber una activa en su grupo.",
    )
    .receiving(&[
        ID,
        "Texto literal del componente.",
        "Nombre que comparten las opciones excluyentes; no es un componente.",
    ])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Interruptor",
        "Crea un interruptor para activar o desactivar una opción.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "Grupo",
        "Crea un marco con título para reunir controles relacionados.",
    )
    .receiving(&[ID, "Título del componente."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Expandible",
        "Crea una sección con título que se abre y se cierra.",
    )
    .receiving(&[ID, "Título del componente."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Separador",
        "Crea una línea que separa partes de la interfaz.",
    )
    .receiving(&[ID, "Orientación de la línea."])
    .working(FIXED.0, FIXED.1),
    entry("Encabezado", "Crea un título para una parte del contenido.")
        .receiving(&[ID, "Texto literal del componente."])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "AyudaEmergente",
        "Crea la ayuda que aparece al dejar el puntero sobre un componente.",
    )
    .receiving(&[
        ID,
        "Componente visual o ventana al que acompaña.",
        "Texto literal de la ayuda.",
    ])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Insignia",
        "Crea un distintivo corto, solo o en la esquina de un control.",
    )
    .receiving(&[ID, "Texto literal del componente."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "SelectorHora",
        "Crea un selector de hora con valores [hora, minuto] o [hora, minuto, \
         segundo].",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "CuadroCombinado",
        "Crea un campo de texto que además sugiere opciones de una lista.",
    )
    .receiving(&[ID, "Textos que se sugieren."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Pestanas",
        "Crea un contenedor de páginas con pestañas; se ve una página a la vez.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "Acordeon",
        "Crea una pila de secciones con título; como máximo hay una abierta.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "Dialogo",
        "Crea una ventana de diálogo con contenido propio; no espera una respuesta.",
    )
    .receiving(&[
        ID,
        "Título de la ventana.",
        "Ventana de la que depende o NULO.",
    ])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "Menu",
        "Crea un menú con una lista de opciones, que se muestra en una barra de menú.",
    )
    .receiving(&[
        ID,
        "Título del componente.",
        "Textos no vacíos de las opciones, en orden.",
    ])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "BarraMenu",
        "Crea una barra con los títulos de varios menús.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "MenuContextual",
        "Crea el menú que se abre con el botón derecho o con el teclado sobre un \
         componente.",
    )
    .receiving(&[
        ID,
        "Componente visual o ventana al que acompaña.",
        "Textos no vacíos de las opciones, en orden.",
    ])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "MigasPan",
        "Crea una ruta de navegación; se puede volver a cualquier elemento anterior \
         al último.",
    )
    .receiving(&[ID, "Textos no vacíos, desde la raíz hasta el lugar actual."])
    .working(CONTENT.0, CONTENT.1),
    entry(
        "BarraHerramientas",
        "Crea una barra con botones, enlaces y separadores.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "BarraDesplazamiento",
        "Crea una barra de desplazamiento que sólo maneja un número; no desplaza otro \
         componente.",
    )
    .receiving(&[ID, "Orientación de la barra."])
    .working(FIXED.0, FIXED.1),
    entry(
        "ListaJerarquica",
        "Crea una lista de elementos con ramas que se abren y se pliegan.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "SelectorColor",
        "Crea un selector de color, con valores como \"#1F6CC9\".",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry("BotonMenu", "Crea un botón que abre una lista de acciones.")
        .receiving(&[
            ID,
            "Texto literal del componente.",
            "Textos no vacíos de las opciones, en orden.",
        ])
        .working(CONTENT.0, CONTENT.1),
    entry(
        "BarraEstado",
        "Crea una barra para la parte inferior de una ventana, con un mensaje y \
         componentes que sólo informan.",
    )
    .receiving(&[ID])
    .working(FIXED.0, FIXED.1),
    entry(
        "Medidor",
        "Crea un medidor, que muestra una magnitud dentro de un rango.",
    )
    .receiving(&[ID, "Límite inferior.", "Límite superior."])
    .working(FIXED.0, FIXED.1),
    entry(
        "Establecer",
        "Modifica una propiedad pública del componente.",
    )
    .receiving(&[
        "Identificador de un componente de esta ejecución.",
        "Nombre público de una propiedad catalogada.",
        "Valor compatible con la propiedad.",
    ])
    .working(
        "según propiedad y estado del componente",
        "Las propiedades escalares no equivalen a las de texto, selección, datos o \
         filtros. Una propiedad dinámica no recibe costo constante por defecto.",
    ),
    entry(
        "Obtener",
        "Consulta una propiedad pública; devuelve el tipo declarado por esa \
         propiedad.",
    )
    .receiving(&[
        "Identificador de un componente de esta ejecución.",
        "Nombre público de una propiedad catalogada.",
    ])
    .returning("tipo de la propiedad")
    .working(
        "según propiedad y estado del componente",
        "Las propiedades escalares no equivalen a las de texto, selección, datos o \
         filtros. Una propiedad dinámica no recibe costo constante por defecto.",
    ),
    entry(
        "Conectar",
        "Conecta una función CLRS a un evento. El callback recibe primero el \
         identificador del componente.",
    )
    .receiving(&[
        "Identificador de un componente de esta ejecución.",
        "Nombre público de un evento catalogado.",
        "Identificador de función CLRS resuelto; no una cadena.",
    ])
    .working(
        "c + instantánea inicial del evento, si corresponde",
        "Registra señales/controladores; los eventos de cambio pueden copiar y \
         serializar el estado inicial para evitar duplicados. No suma el cuerpo del \
         callback.",
    ),
    entry(
        "Mostrar",
        "Muestra un widget; presenta las ventanas de nivel superior.",
    )
    .receiving(&["Componente que admite esta acción."])
    .working(
        "c",
        "Una solicitud de presentación; no incluye el renderizado nativo ni el \
         despacho de eventos.",
    ),
    entry("Ocultar", "Oculta un widget.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Una solicitud de ocultación."),
    entry("Enfocar", "Intenta enfocar el widget. Devuelve Lógico.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Una solicitud de foco."),
    entry(
        "Contener",
        "Establece el único hijo principal de un contenedor vacío.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Hijo widget de la misma sesión.",
    ])
    .working(
        "c + h",
        "Recorre h ancestros para comprobar ciclos de contención.",
    ),
    entry(
        "Quitar",
        "Retira un hijo que pertenece al contenedor indicado.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Hijo de la misma sesión: un widget, o un menú si el contenedor es una barra \
         de menú. Una barra de herramientas sólo admite botones, enlaces y \
         separadores, y una de estado, componentes que sólo informan.",
    ])
    .working(
        "c",
        "Retira un hijo y actualiza el registro, sin destruir su subárbol.",
    ),
    entry("Anexar", "Agrega un componente al final del contenedor.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Hijo de la misma sesión: un widget, o un menú si el contenedor es una barra \
         de menú. Una barra de herramientas sólo admite botones, enlaces y \
         separadores, y una de estado, componentes que sólo informan.",
        ])
        .working("c + h", "Recorre h ancestros antes de anexar el hijo."),
    entry(
        "Preponer",
        "Agrega un componente al principio del contenedor.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Hijo de la misma sesión: un widget, o un menú si el contenedor es una barra \
         de menú. Una barra de herramientas sólo admite botones, enlaces y \
         separadores, y una de estado, componentes que sólo informan.",
    ])
    .working("c + h", "Recorre h ancestros antes de anteponer el hijo."),
    entry("Colocar", "Coloca un componente en una cuadrícula.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Hijo widget de la misma sesión.",
            "Columna de inicio, desde 0.",
            "Fila de inicio, desde 0.",
            "Cantidad de columnas ocupadas.",
            "Cantidad de filas ocupadas.",
        ])
        .working(
            "c + h",
            "Recorre h ancestros y valida una cantidad fija de coordenadas.",
        ),
    entry(
        "AgregarSeccion",
        "Agrega al final una sección con su título y su contenido.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Título no vacío de la sección.",
        "Componente visual sin padre que se muestra en la sección.",
    ])
    .working(
        "c + h + longitud del título",
        "Recorre h ancestros antes de agregar la sección y transfiere su título.",
    ),
    entry(
        "Cerrar",
        "Solicita el cierre de una ventana respetando su evento cerrar.",
    )
    .receiving(&["Componente que admite esta acción."])
    .working(
        "costo de desmontar el estado alcanzado",
        "El cierre recorre ventanas y puede liberar subárboles, handlers y diálogos. \
         La búsqueda y retirada de conexiones puede ser cuadrática en su cantidad; no \
         se presume un cierre constante o lineal.",
    ),
    entry("Maximizar", "Maximiza una ventana.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Una solicitud de estado de ventana."),
    entry("Minimizar", "Minimiza una ventana.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Una solicitud de estado de ventana."),
    entry(
        "PantallaCompleta",
        "Solicita pantalla completa para una ventana.",
    )
    .receiving(&["Componente que admite esta acción."])
    .working("c", "Una solicitud de estado de ventana."),
    entry("Restaurar", "Restaura una ventana según su estado actual.")
        .receiving(&["Componente que admite esta acción."])
        .working(
            "c",
            "Una cantidad fija de solicitudes de estado de ventana.",
        ),
    entry(
        "PulsarProgreso",
        "Avanza el pulso de una barra de progreso indeterminada.",
    )
    .receiving(&["Componente que admite esta acción."])
    .working("c", "Un pulso; no incluye el dibujado posterior."),
    entry("Iniciar", "Inicia el indicador de carga.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Activa el indicador."),
    entry("Parar", "Detiene el indicador de carga.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "Desactiva el indicador."),
    entry("MarcarDia", "Marca un día del calendario.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Día entre 1 y 31 del mes actual.",
        ])
        .working("c", "Una marca en un calendario de tamaño acotado."),
    entry("DesmarcarDia", "Retira la marca de un día del calendario.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Día entre 1 y 31 del mes actual.",
        ])
        .working("c", "Una marca en un calendario de tamaño acotado."),
    entry("LimpiarMarcas", "Retira todas las marcas del calendario.")
        .receiving(&["Componente que admite esta acción."])
        .working("c", "El calendario tiene como máximo 31 marcas."),
    entry("LimpiarImagen", "Limpia la fuente de una imagen.")
        .receiving(&["Componente que admite esta acción."])
        .working(
            "c",
            "Retira la referencia a la imagen; no decodifica un recurso.",
        ),
    entry("AnexarFila", "Agrega una fila a la tabla.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Una celda por columna.",
        ])
        .working(
            "c + volumen de los argumentos indicados",
            "Valida, copia y serializa todas las celdas de la fila; costo amortizado de \
         anexado al modelo, sin dibujado de celdas.",
        ),
    entry("QuitarFila", "Retira una fila de la tabla.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Índice de una fila existente.",
        ])
        .working(
            "c + filas",
            "La retirada depende del tamaño y actualización del modelo de filas.",
        ),
    entry("LimpiarFilas", "Retira todas las filas de la tabla.")
        .receiving(&["Componente que admite esta acción."])
        .working(
            "c + volumen de las filas almacenadas",
            "La limpieza depende del modelo almacenado, no sólo del identificador \
         recibido.",
        ),
    entry("MostrarAlerta", "Muestra una alerta sin esperar respuesta.")
        .receiving(&[
            "Componente que admite esta acción.",
            "Ventana padre de la sesión o NULO.",
        ])
        .working(
            "c + volumen de la configuración",
            "Reconstruye una instantánea de la alerta sin esperar su respuesta.",
        ),
    entry(
        "ElegirAlerta",
        "Espera la elección de un botón de alerta. Devuelve su índice o -1 al \
         cancelar sin botón de cancelación.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .working(
        "c + volumen de la configuración",
        "Reconstruye la alerta; la espera del usuario no es trabajo computacional.",
    ),
    entry(
        "AbrirArchivo",
        "Selecciona una ruta local sin leer el archivo. Devuelve Cadena o NULO al \
         cancelar.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .returning("Cadena o NULO")
    .working(
        "c + volumen de la configuración + longitud de la ruta",
        "Reconstruye el selector y convierte su resultado; no lee el archivo ni \
         cuenta la espera humana.",
    ),
    entry(
        "AbrirArchivos",
        "Selecciona rutas locales sin leer archivos. Devuelve un arreglo de cadenas; \
         vacío al cancelar.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .returning("Arreglo de Cadena")
    .working(
        "c + volumen de la configuración + volumen de las rutas",
        "Recorre todos los resultados seleccionados; no lee los archivos ni cuenta la \
         espera humana.",
    ),
    entry(
        "GuardarArchivo",
        "Selecciona un destino sin crear ni escribir el archivo. Devuelve Cadena o \
         NULO al cancelar.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .returning("Cadena o NULO")
    .working(
        "c + volumen de la configuración + longitud de la ruta",
        "Selecciona una ruta; no escribe el archivo ni cuenta la espera humana.",
    ),
    entry(
        "ElegirCarpeta",
        "Selecciona una carpeta local. Devuelve Cadena o NULO al cancelar.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .returning("Cadena o NULO")
    .working(
        "c + volumen de la configuración + longitud de la ruta",
        "Convierte una ruta seleccionada; no recorre su contenido ni cuenta la espera \
         humana.",
    ),
    entry(
        "ElegirCarpetas",
        "Selecciona carpetas locales. Devuelve un arreglo de cadenas; vacío al \
         cancelar.",
    )
    .receiving(&[
        "Componente que admite esta acción.",
        "Ventana padre de la sesión o NULO.",
    ])
    .returning("Arreglo de Cadena")
    .working(
        "c + volumen de la configuración + volumen de las rutas",
        "Recorre las rutas seleccionadas, no sus contenidos ni la espera humana.",
    ),
    entry(
        "EstablecerTema",
        "Elige los colores de las ventanas: los del sistema, los claros o los \
         oscuros.",
    )
    .receiving(&["Vale para todas las ventanas del programa."])
    .working(
        "c",
        "Solicita un tema; no incluye volver a dibujar las ventanas.",
    ),
    entry(
        "ObtenerTema",
        "Consulta el tema que se eligió; inicialmente sistema.",
    )
    .returning("\"sistema\", \"claro\", \"oscuro\"")
    .working("c", "Consulta un nombre."),
];
