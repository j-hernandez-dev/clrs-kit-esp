//! `clrs.lib.gui`: ventanas, componentes y sus eventos.

use crate::functions::Accepts::{
    Choice, Component, Function as FunctionName, Integer, NonEmptyText, NonEmptyTexts, Number,
    OptionalComponent, PositiveNumber, Row, Text, Texts, Value,
};
use crate::functions::{Function, Returns, function, parameter};

/// La función que une un evento con la que lo atiende.
pub const CONNECT: &str = "Conectar";
/// Elige un tema por su nombre.
pub const SET_THEME: &str = "EstablecerTema";
/// Elige entre el tema claro, el oscuro y el del sistema.
pub const SET_THEME_MODE: &str = "EstablecerModoTema";

pub(crate) const FUNCTIONS: &[Function] = &[
    function(
        "Ventana",
        &[parameter("id", Component), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "VentanaAplicacion",
        &[parameter("id", Component), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Etiqueta",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "CampoEntrada",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "CampoContrasena",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function("AreaTexto", &[parameter("id", Component)], Returns::Nothing),
    function(
        "Boton",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "Casilla",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "BotonAlternable",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "Enlace",
        &[
            parameter("id", Component),
            parameter("uri", Text),
            parameter("texto", Text),
        ],
        Returns::Nothing,
    ),
    function(
        "CampoNumerico",
        &[
            parameter("id", Component),
            parameter("minimo", Number),
            parameter("maximo", Number),
            parameter("incremento", PositiveNumber),
        ],
        Returns::Nothing,
    ),
    function(
        "Deslizador",
        &[
            parameter("id", Component),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
            parameter("minimo", Number),
            parameter("maximo", Number),
            parameter("incremento", PositiveNumber),
        ],
        Returns::Nothing,
    ),
    function(
        "BarraProgreso",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "IndicadorCarga",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "ListaDesplegable",
        &[parameter("id", Component), parameter("opciones", Texts)],
        Returns::Nothing,
    ),
    function(
        "SelectorFecha",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "Imagen",
        &[parameter("id", Component), parameter("archivo", Text)],
        Returns::Nothing,
    ),
    function(
        "Caja",
        &[
            parameter("id", Component),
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
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "ContenedorDesplazable",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "CuadroLista",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "Tabla",
        &[parameter("id", Component), parameter("columnas", Texts)],
        Returns::Nothing,
    ),
    function(
        "DialogoAlerta",
        &[parameter("id", Component), parameter("mensaje", Text)],
        Returns::Nothing,
    ),
    function(
        "DialogoArchivo",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "BotonRadio",
        &[
            parameter("id", Component),
            parameter("texto", Text),
            parameter("grupo", NonEmptyText),
        ],
        Returns::Nothing,
    ),
    function(
        "Interruptor",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "Grupo",
        &[parameter("id", Component), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Expandible",
        &[parameter("id", Component), parameter("titulo", Text)],
        Returns::Nothing,
    ),
    function(
        "Separador",
        &[
            parameter("id", Component),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
        ],
        Returns::Nothing,
    ),
    function(
        "Encabezado",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "AyudaEmergente",
        &[
            parameter("id", Component),
            parameter("destino", Component),
            parameter("texto", Text),
        ],
        Returns::Nothing,
    ),
    function(
        "Insignia",
        &[parameter("id", Component), parameter("texto", Text)],
        Returns::Nothing,
    ),
    function(
        "SelectorHora",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "CuadroCombinado",
        &[parameter("id", Component), parameter("opciones", Texts)],
        Returns::Nothing,
    ),
    function("Pestanas", &[parameter("id", Component)], Returns::Nothing),
    function("Acordeon", &[parameter("id", Component)], Returns::Nothing),
    function(
        "Dialogo",
        &[
            parameter("id", Component),
            parameter("titulo", Text),
            parameter("padre", OptionalComponent),
        ],
        Returns::Nothing,
    ),
    function(
        "Menu",
        &[
            parameter("id", Component),
            parameter("titulo", Text),
            parameter("opciones", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function("BarraMenu", &[parameter("id", Component)], Returns::Nothing),
    function(
        "MenuContextual",
        &[
            parameter("id", Component),
            parameter("destino", Component),
            parameter("opciones", NonEmptyTexts),
        ],
        Returns::Nothing,
    ),
    function(
        "MigasPan",
        &[parameter("id", Component), parameter("ruta", NonEmptyTexts)],
        Returns::Nothing,
    ),
    function(
        "BarraHerramientas",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "BarraDesplazamiento",
        &[
            parameter("id", Component),
            parameter("orientacion", Choice(&["horizontal", "vertical"])),
        ],
        Returns::Nothing,
    ),
    function(
        "ListaJerarquica",
        &[parameter("id", Component)],
        Returns::Nothing,
    ),
    function(
        "Establecer",
        &[
            parameter("componente", Component),
            parameter("propiedad", Text),
            parameter("dato", Value),
        ],
        Returns::Nothing,
    ),
    function(
        "Obtener",
        &[
            parameter("componente", Component),
            parameter("propiedad", Text),
        ],
        Returns::Unknown,
    ),
    function(
        "Conectar",
        &[
            parameter("componente", Component),
            parameter("evento", Text),
            parameter("funcion", FunctionName),
        ],
        Returns::Nothing,
    ),
    function(
        "Mostrar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Ocultar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Enfocar",
        &[parameter("componente", Component)],
        Returns::Boolean,
    ),
    function(
        "Contener",
        &[
            parameter("contenedor", Component),
            parameter("componente", Component),
        ],
        Returns::Nothing,
    ),
    function(
        "Quitar",
        &[
            parameter("contenedor", Component),
            parameter("componente", Component),
        ],
        Returns::Nothing,
    ),
    function(
        "Anexar",
        &[
            parameter("contenedor", Component),
            parameter("componente", Component),
        ],
        Returns::Nothing,
    ),
    function(
        "Preponer",
        &[
            parameter("contenedor", Component),
            parameter("componente", Component),
        ],
        Returns::Nothing,
    ),
    function(
        "Colocar",
        &[
            parameter("contenedor", Component),
            parameter("componente", Component),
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
            parameter("contenedor", Component),
            parameter("titulo", NonEmptyText),
            parameter("contenido", Component),
        ],
        Returns::Nothing,
    ),
    function(
        "Cerrar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Maximizar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Minimizar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "PantallaCompleta",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Restaurar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "PulsarProgreso",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Iniciar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "Parar",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "MarcarDia",
        &[
            parameter("componente", Component),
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
            parameter("componente", Component),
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
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "LimpiarImagen",
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "AnexarFila",
        &[parameter("componente", Component), parameter("fila", Row)],
        Returns::Nothing,
    ),
    function(
        "QuitarFila",
        &[
            parameter("componente", Component),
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
        &[parameter("componente", Component)],
        Returns::Nothing,
    ),
    function(
        "MostrarAlerta",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Nothing,
    ),
    function(
        "ElegirAlerta",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Number,
    )
    .waiting(),
    function(
        "AbrirArchivo",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "AbrirArchivos",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Array,
    )
    .waiting(),
    function(
        "GuardarArchivo",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "ElegirCarpeta",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Unknown,
    )
    .waiting(),
    function(
        "ElegirCarpetas",
        &[
            parameter("componente", Component),
            parameter("ventana", OptionalComponent),
        ],
        Returns::Array,
    )
    .waiting(),
    function(
        "EstablecerTema",
        &[parameter("nombre", NonEmptyText)],
        Returns::Nothing,
    ),
    function("ObtenerTema", &[], Returns::Text),
    function(
        "EstablecerModoTema",
        &[parameter("modo", Choice(&["sistema", "claro", "oscuro"]))],
        Returns::Nothing,
    ),
    function("ObtenerModoTema", &[], Returns::Text),
];

/// Lo que ocurre en un componente y puede atender una función del programa.
#[derive(Debug)]
pub struct Event {
    /// Su nombre en CLRS.
    pub name: &'static str,
    /// Lo que recibe la función. Hay más de una forma si depende del componente.
    pub signatures: &'static [&'static [&'static str]],
    /// Si espera la respuesta de la función en ese momento: no puede leer ni esperar nada.
    pub is_immediate: bool,
}

impl Event {
    /// El evento con ese nombre, si algún componente lo tiene.
    pub fn from_name(name: &str) -> Option<&'static Self> {
        EVENTS.iter().find(|event| event.name == name)
    }
}

const EVENTS: &[Event] = &[
    Event {
        name: "puntero_entro",
        signatures: &[&["id", "x", "y"]],
        is_immediate: false,
    },
    Event {
        name: "puntero_salio",
        signatures: &[&["id"]],
        is_immediate: false,
    },
    Event {
        name: "puntero_movido",
        signatures: &[&["id", "x", "y"]],
        is_immediate: false,
    },
    Event {
        name: "presionado",
        signatures: &[&["id", "veces", "x", "y", "boton"]],
        is_immediate: false,
    },
    Event {
        name: "liberado",
        signatures: &[&["id", "veces", "x", "y", "boton"]],
        is_immediate: false,
    },
    Event {
        name: "tecla_presionada",
        signatures: &[&["id", "tecla", "codigo", "modificadores"]],
        is_immediate: true,
    },
    Event {
        name: "tecla_liberada",
        signatures: &[&["id", "tecla", "codigo", "modificadores"]],
        is_immediate: false,
    },
    Event {
        name: "cerrar",
        signatures: &[&["id"]],
        is_immediate: true,
    },
    Event {
        name: "cambio",
        signatures: &[&["id", "texto"]],
        is_immediate: false,
    },
    Event {
        name: "activar",
        signatures: &[&["id", "texto"], &["id"], &["id", "valor"]],
        is_immediate: false,
    },
    Event {
        name: "clic",
        signatures: &[&["id"]],
        is_immediate: false,
    },
    Event {
        name: "alternado",
        signatures: &[&["id", "activo"], &["id", "expandido"]],
        is_immediate: false,
    },
    Event {
        name: "activar_enlace",
        signatures: &[&["id", "uri"]],
        is_immediate: true,
    },
    Event {
        name: "valor_cambiado",
        signatures: &[&["id", "valor"]],
        is_immediate: false,
    },
    Event {
        name: "seleccion_cambiada",
        signatures: &[
            &["id", "indice", "valor"],
            &["id", "seleccion"],
            &["id", "indice"],
            &["id", "clave"],
        ],
        is_immediate: false,
    },
    Event {
        name: "fecha_cambiada",
        signatures: &[&["id", "fecha"]],
        is_immediate: false,
    },
    Event {
        name: "borde_alcanzado",
        signatures: &[&["id", "borde"]],
        is_immediate: false,
    },
    Event {
        name: "borde_excedido",
        signatures: &[&["id", "borde"]],
        is_immediate: false,
    },
    Event {
        name: "fila_activada",
        signatures: &[&["id", "indice"], &["id", "indice", "fila"]],
        is_immediate: false,
    },
    Event {
        name: "opcion_activada",
        signatures: &[&["id", "indice", "texto"]],
        is_immediate: false,
    },
    Event {
        name: "elemento_activado",
        signatures: &[&["id", "indice", "texto"], &["id", "clave", "texto"]],
        is_immediate: false,
    },
    Event {
        name: "expansion_cambiada",
        signatures: &[&["id", "expandidos"]],
        is_immediate: false,
    },
];
