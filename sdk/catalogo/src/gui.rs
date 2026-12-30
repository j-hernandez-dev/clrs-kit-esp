//! `clrs.lib.gui`: ventanas, componentes y sus eventos.

mod components;

pub use components::*;

use crate::functions::Accepts::{
    Choice, Component as Identifier, Function as FunctionName, Integer, NonEmptyText,
    NonEmptyTexts, Number, OptionalComponent, PositiveNumber, Row, Text, Texts, Value,
};
use crate::functions::{Function, Returns, function, parameter};

/// La función que une un evento con la que lo atiende.
pub const CONNECT: &str = "Conectar";
/// Elige los colores de las ventanas.
pub const SET_THEME: &str = "EstablecerTema";
/// Dice qué colores se eligieron.
pub const GET_THEME: &str = "ObtenerTema";
/// Crea un medidor. Su rango no puede estar vacío.
pub const METER: &str = "Medidor";
/// Consulta una propiedad.
pub const GET: &str = "Obtener";
/// Cambia una propiedad.
pub const SET: &str = "Establecer";

/// Los temas: el del sistema, o uno de los dos nuestros.
pub const THEMES: &[&str] = &["sistema", "claro", "oscuro"];

pub(crate) const FUNCTIONS: &[Function] = &[
    function(
        "Ventana",
        &[parameter("id", Identifier), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "VentanaAplicacion",
        &[parameter("id", Identifier), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Etiqueta",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "CampoEntrada",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "CampoContrasena",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "AreaTexto",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Boton",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "Casilla",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "BotonAlternable",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "Enlace",
        &[
            parameter("id", Identifier),
            parameter("uri", Text),
            parameter("texto", Text),
        ],
        Returns::Nothing,
    ),
    function(
        "CampoNumerico",
        &[
            parameter("id", Identifier),
            parameter("minimo", Number),
            parameter("maximo", Number),
            parameter("incremento", PositiveNumber),
        ],
        Returns::Nothing,
    ),
    function(
        "Deslizador",
        &[
            parameter("id", Identifier),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
            parameter("minimo", Number),
            parameter("maximo", Number),
            parameter("incremento", PositiveNumber),
        ],
        Returns::Nothing,
    ),
    function(
        "BarraProgreso",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "IndicadorCarga",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "ListaDesplegable",
        &[parameter("id", Identifier), parameter("opciones", Texts)],
        Returns::Nothing,
    ),
    function(
        "SelectorFecha",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Imagen",
        &[parameter("id", Identifier), parameter("archivo", Text)],
        Returns::Nothing,
    ),
    function(
        "Caja",
        &[
            parameter("id", Identifier),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
            parameter(
                "separacion",
                Integer {
                    minimum: 0,
                    maximum: None,
                },
            ),
        ],
        Returns::Nothing,
    ),
    function(
        "Cuadricula",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "ContenedorDesplazable",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "CuadroLista",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Tabla",
        &[parameter("id", Identifier), parameter("columnas", Texts)],
        Returns::Nothing,
    ),
    function(
        "DialogoAlerta",
        &[parameter("id", Identifier), parameter("mensaje", Text)],
        Returns::Nothing,
    ),
    function(
        "DialogoArchivo",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "BotonRadio",
        &[
            parameter("id", Identifier),
            parameter("texto", Text),
            parameter("grupo", NonEmptyText),
        ],
        Returns::Nothing,
    ),
    function(
        "Interruptor",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Grupo",
        &[parameter("id", Identifier), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Expandible",
        &[parameter("id", Identifier), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Separador",
        &[
            parameter("id", Identifier),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
        ],
        Returns::Nothing,
    ),
    function(
        "Encabezado",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "AyudaEmergente",
        &[
            parameter("id", Identifier),
            parameter("destino", Identifier),
            parameter("texto", Text),
        ],
        Returns::Nothing,
    ),
    function(
        "Insignia",
        &[parameter("id", Identifier), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "SelectorHora",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "CuadroCombinado",
        &[parameter("id", Identifier), parameter("opciones", Texts)],
        Returns::Nothing,
    ),
    function("Pestanas", &[parameter("id", Identifier)], Returns::Nothing),
    function("Acordeon", &[parameter("id", Identifier)], Returns::Nothing),
    function(
        "Dialogo",
        &[
            parameter("id", Identifier),
            parameter("titulo", Text),
            parameter("padre", OptionalComponent),
        ],
        Returns::Nothing,
    ),
    function(
        "Menu",
        &[
            parameter("id", Identifier),
            parameter("titulo", Text),
            parameter("opciones", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function(
        "BarraMenu",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "MenuContextual",
        &[
            parameter("id", Identifier),
            parameter("destino", Identifier),
            parameter("opciones", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function(
        "MigasPan",
        &[
            parameter("id", Identifier),
            parameter("ruta", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function(
        "BarraHerramientas",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "BarraDesplazamiento",
        &[
            parameter("id", Identifier),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
        ],
        Returns::Nothing,
    ),
    function(
        "ListaJerarquica",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "SelectorColor",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        "BotonMenu",
        &[
            parameter("id", Identifier),
            parameter("texto", Text),
            parameter("opciones", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function(
        "BarraEstado",
        &[parameter("id", Identifier)],
        Returns::Nothing,
    ),
    function(
        METER,
        &[
            parameter("id", Identifier),
            parameter("minimo", Number),
            parameter("maximo", Number),
        ],
        Returns::Nothing,
    ),
    function(
        "Establecer",
        &[
            parameter("componente", Identifier),
            parameter("propiedad", Text),
            parameter("dato", Value),
        ],
        Returns::Nothing,
    ),
    function(
        "Obtener",
        &[
            parameter("componente", Identifier),
            parameter("propiedad", Text),
        ],
        Returns::Unknown,
    ),
    function(
        "Conectar",
        &[
            parameter("componente", Identifier),
            parameter("evento", Text),
            parameter("funcion", FunctionName),
        ],
        Returns::Nothing,
    ),
    function(
        "Mostrar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Ocultar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Enfocar",
        &[parameter("componente", Identifier)],
        Returns::Boolean,
    ),
    function(
        "Contener",
        &[
            parameter("contenedor", Identifier),
            parameter("componente", Identifier),
        ],
        Returns::Nothing,
    ),
    function(
        "Quitar",
        &[
            parameter("contenedor", Identifier),
            parameter("componente", Identifier),
        ],
        Returns::Nothing,
    ),
    function(
        "Anexar",
        &[
            parameter("contenedor", Identifier),
            parameter("componente", Identifier),
        ],
        Returns::Nothing,
    ),
    function(
        "Preponer",
        &[
            parameter("contenedor", Identifier),
            parameter("componente", Identifier),
        ],
        Returns::Nothing,
    ),
    function(
        "Colocar",
        &[
            parameter("contenedor", Identifier),
            parameter("componente", Identifier),
            parameter(
                "columna",
                Integer {
                    minimum: 0,
                    maximum: None,
                },
            ),
            parameter(
                "fila",
                Integer {
                    minimum: 0,
                    maximum: None,
                },
            ),
            parameter(
                "ancho",
                Integer {
                    minimum: 1,
                    maximum: None,
                },
            ),
            parameter(
                "alto",
                Integer {
                    minimum: 1,
                    maximum: None,
                },
            ),
        ],
        Returns::Nothing,
    ),
    function(
        "AgregarSeccion",
        &[
            parameter("contenedor", Identifier),
            parameter("titulo", NonEmptyText),
            parameter("contenido", Identifier),
        ],
        Returns::Nothing,
    ),
    function(
        "Cerrar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Maximizar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Minimizar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "PantallaCompleta",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Restaurar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "PulsarProgreso",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Iniciar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "Parar",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "MarcarDia",
        &[
            parameter("componente", Identifier),
            parameter(
                "dia",
                Integer {
                    minimum: 1,
                    maximum: Some(31),
                },
            ),
        ],
        Returns::Nothing,
    ),
    function(
        "DesmarcarDia",
        &[
            parameter("componente", Identifier),
            parameter(
                "dia",
                Integer {
                    minimum: 1,
                    maximum: Some(31),
                },
            ),
        ],
        Returns::Nothing,
    ),
    function(
        "LimpiarMarcas",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "LimpiarImagen",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "AnexarFila",
        &[parameter("componente", Identifier), parameter("fila", Row)],
        Returns::Nothing,
    ),
    function(
        "QuitarFila",
        &[
            parameter("componente", Identifier),
            parameter(
                "indice",
                Integer {
                    minimum: 0,
                    maximum: None,
                },
            ),
        ],
        Returns::Nothing,
    ),
    function(
        "LimpiarFilas",
        &[parameter("componente", Identifier)],
        Returns::Nothing,
    ),
    function(
        "MostrarAlerta",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Nothing,
    ),
    function(
        "ElegirAlerta",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Number,
    )
    .waiting(),
    function(
        "AbrirArchivo",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "AbrirArchivos",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Array,
    )
    .waiting(),
    function(
        "GuardarArchivo",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "ElegirCarpeta",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "ElegirCarpetas",
        &[
            parameter("componente", Identifier),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Array,
    )
    .waiting(),
    function(
        "EstablecerTema",
        &[parameter("nombre", Choice(THEMES))],
        Returns::Nothing,
    ),
    function("ObtenerTema", &[], Returns::Text),
];
