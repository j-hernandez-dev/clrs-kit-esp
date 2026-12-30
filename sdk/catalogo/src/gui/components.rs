//! Los componentes de `clrs.lib.gui`: qué propiedades tiene cada uno, de qué avisa y qué se le puede pedir.

use crate::functions::Accepts::{
    self, Boolean, Choice, Color, Date, Filters, Integer, Nodes, NonEmptyText, NonEmptyTexts,
    Number, OptionalChoice, OptionalComponent, OptionalNonEmptyText, OptionalNumber, OptionalText,
    PositiveNumber, Rows, Selection, Text, Texts, Time, Unit,
};
use Moment::{Action, Response, State};

/// Un tipo de componente.
#[derive(Debug)]
pub struct Component {
    /// Cuál es.
    pub kind: Kind,
    /// La función que lo crea.
    pub name: &'static str,
    /// Qué clase de cosa es.
    pub profile: Profile,
    /// Sus propiedades. Un componente que se ve tiene además las [comunes](COMMON_PROPERTIES).
    pub properties: &'static [Property],
    /// De qué avisa. Un componente que se ve tiene además los [avisos comunes](COMMON_EVENTS).
    pub events: &'static [Event],
    /// Las funciones que admite, además de las que admiten todos los que se ven.
    pub actions: &'static [&'static str],
    /// Los componentes que puede tener dentro.
    pub children: Option<Children>,
}

/// Cuál es un componente.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[allow(missing_docs, reason = "su nombre en CLRS está en la tabla")]
pub enum Kind {
    Window,
    ApplicationWindow,
    Label,
    Entry,
    PasswordEntry,
    TextView,
    Button,
    CheckButton,
    ToggleButton,
    LinkButton,
    SpinButton,
    Scale,
    ProgressBar,
    Spinner,
    DropDown,
    Calendar,
    Image,
    Box,
    Grid,
    ScrolledWindow,
    ListBox,
    ColumnView,
    AlertDialog,
    FileDialog,
    RadioButton,
    Switch,
    Group,
    Expander,
    Separator,
    Heading,
    Tooltip,
    Badge,
    TimePicker,
    ComboBox,
    Tabs,
    Accordion,
    Dialog,
    Menu,
    MenuBar,
    ContextMenu,
    Breadcrumbs,
    Toolbar,
    Scrollbar,
    Tree,
    ColorPicker,
    MenuButton,
    StatusBar,
    Meter,
}

/// Qué clase de cosa es un componente.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Profile {
    /// Se ve dentro de una ventana.
    Visual,
    /// Es una ventana.
    Window,
    /// No ocupa un lugar: un menú, un diálogo o una ayuda.
    Resource,
}

/// Lo que puede haber dentro de un componente.
#[derive(Debug, Clone, Copy)]
pub struct Children {
    /// Si sólo admite uno.
    pub is_single: bool,
    /// De qué clase.
    pub accepts: Child,
}

/// De qué clase es lo que hay dentro de un componente.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Child {
    /// Cualquiera que se vea y no sea una ventana.
    Visual,
    /// Un `Menu`.
    Menu,
    /// Un botón, un enlace o un separador.
    Tool,
    /// Algo que sólo informa: un texto, un avance, un nivel o un separador.
    Status,
}

/// Un dato de un componente.
#[derive(Debug)]
pub struct Property {
    /// Su nombre en CLRS.
    pub name: &'static str,
    /// Qué valores admite.
    pub accepts: Accepts,
    /// Si se puede consultar con `Obtener`.
    pub is_readable: bool,
    /// Si se puede cambiar con `Establecer`.
    pub is_writable: bool,
}

/// Lo que ocurre en un componente y puede atender una función del programa.
#[derive(Debug)]
pub struct Event {
    /// Su nombre en CLRS.
    pub name: &'static str,
    /// Lo que recibe la función después del identificador del componente.
    pub gives: &'static [&'static str],
    /// Cuándo ocurre.
    pub moment: Moment,
}

/// Cuándo ocurre un evento.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Moment {
    /// Cambió algo del componente, también si lo cambió el programa. No se repite si queda igual.
    State,
    /// La persona hizo algo.
    Action,
    /// La persona pidió algo, y la función decide en ese momento si se hace.
    Response,
}

impl Component {
    /// El componente que crea esa función.
    pub fn from_name(name: &str) -> Option<&'static Self> {
        COMPONENTS.iter().find(|component| component.name == name)
    }

    /// Si ocupa un lugar en la pantalla.
    pub fn is_widget(&self) -> bool {
        self.profile != Profile::Resource
    }

    /// Una de sus propiedades.
    pub fn property(&self, name: &str) -> Option<&'static Property> {
        let common = if self.is_widget() {
            COMMON_PROPERTIES
        } else {
            &[]
        };

        self.properties
            .iter()
            .chain(common)
            .find(|property| property.name == name)
    }

    /// Uno de sus avisos.
    pub fn event(&self, name: &str) -> Option<&'static Event> {
        let common = if self.is_widget() { COMMON_EVENTS } else { &[] };

        self.events
            .iter()
            .chain(common)
            .find(|event| event.name == name)
    }

    /// Si admite una función que actúa sobre un componente.
    pub fn has_action(&self, name: &str) -> bool {
        self.actions.contains(&name) || (self.is_widget() && COMMON_ACTIONS.contains(&name))
    }
}

/// Los eventos con ese nombre: qué da cada uno depende del componente. Nada, si ninguno lo tiene.
pub fn events_named(name: &str) -> Vec<&'static Event> {
    COMPONENTS
        .iter()
        .flat_map(|component| component.events)
        .chain(COMMON_EVENTS)
        .filter(|event| event.name == name)
        .collect()
}

const fn property(name: &'static str, accepts: Accepts) -> Property {
    Property {
        name,
        accepts,
        is_readable: true,
        is_writable: true,
    }
}

const fn read_only(name: &'static str, accepts: Accepts) -> Property {
    Property {
        is_writable: false,
        ..property(name, accepts)
    }
}

const fn write_only(name: &'static str, accepts: Accepts) -> Property {
    Property {
        is_readable: false,
        ..property(name, accepts)
    }
}

const fn event(name: &'static str, gives: &'static [&'static str], moment: Moment) -> Event {
    Event {
        name,
        gives,
        moment,
    }
}

const NATURAL: Accepts = Integer {
    minimum: 0,
    maximum: None,
};
/// Con -1, el componente decide.
const NATURAL_OR_UNSET: Accepts = Integer {
    minimum: -1,
    maximum: None,
};
const SPACING: Accepts = Integer {
    minimum: 0,
    maximum: Some(32_767),
};
const TEXT_LENGTH: Accepts = Integer {
    minimum: 0,
    maximum: Some(65_535),
};
const HEADING_LEVEL: Accepts = Integer {
    minimum: 1,
    maximum: Some(3),
};

/// Hacia dónde se extiende algo.
pub const ORIENTATION: &[&str] = &["horizontal", "vertical"];
/// Dónde se coloca un componente si le sobra espacio.
pub const ALIGNMENT: &[&str] = &["inicio", "centro", "fin", "rellenar"];
/// Cómo se alinean las líneas de un texto.
pub const JUSTIFICATION: &[&str] = &["izquierda", "derecha", "centro", "rellenar"];
/// Por dónde salta de línea un texto.
pub const WRAP: &[&str] = &["ninguno", "caracter", "palabra", "palabra_caracter"];
/// Por dónde se recorta un texto que no cabe.
pub const ELLIPSIS: &[&str] = &["ninguno", "inicio", "medio", "fin"];
/// Un lado.
pub const SIDE: &[&str] = &["izquierda", "derecha", "arriba", "abajo"];
/// Cuántas filas se pueden elegir. `explorar` es como `unica`, pero la persona no puede dejarla vacía.
pub const SELECTION_MODE: &[&str] = &["ninguno", "unica", "explorar", "multiple"];
/// Cuándo se ve una barra de desplazamiento.
pub const SCROLL_POLICY: &[&str] = &["automatico", "siempre", "nunca"];
/// En qué esquina va una insignia.
pub const BADGE_PLACE: &[&str] = &["inicio", "fin"];
/// Cómo está el valor de un medidor.
pub const LEVEL: &[&str] = &["normal", "atencion", "critico"];
/// La forma del puntero.
pub const CURSOR: &[&str] = &[
    "normal",
    "puntero",
    "texto",
    "espera",
    "cruz",
    "mover",
    "prohibido",
];

/// Las propiedades de todos los componentes que se ven.
pub const COMMON_PROPERTIES: &[Property] = &[
    property("visible", Boolean),
    property("habilitado", Boolean),
    property("opacidad", Unit),
    property("ancho_minimo", NATURAL_OR_UNSET),
    property("alto_minimo", NATURAL_OR_UNSET),
    property("expandir_horizontal", Boolean),
    property("expandir_vertical", Boolean),
    property("alineacion_horizontal", Choice(ALIGNMENT)),
    property("alineacion_vertical", Choice(ALIGNMENT)),
    property("margen_superior", SPACING),
    property("margen_inferior", SPACING),
    property("margen_inicio", SPACING),
    property("margen_fin", SPACING),
    property("enfocable", Boolean),
    property("cursor", OptionalChoice(CURSOR)),
];

/// De qué avisan todos los componentes que se ven.
pub const COMMON_EVENTS: &[Event] = &[
    event("puntero_entro", &["x", "y"], Action),
    event("puntero_salio", &[], Action),
    event("puntero_movido", &["x", "y"], Action),
    event("presionado", &["veces", "x", "y", "boton"], Action),
    event("liberado", &["veces", "x", "y", "boton"], Action),
    event(
        "tecla_presionada",
        &["tecla", "codigo", "modificadores"],
        Response,
    ),
    event(
        "tecla_liberada",
        &["tecla", "codigo", "modificadores"],
        Action,
    ),
];

/// Lo que se puede pedir a todos los componentes que se ven.
pub const COMMON_ACTIONS: &[&str] = &["Mostrar", "Ocultar", "Enfocar"];

/// Todos los componentes, en el orden en que se presentan.
pub const COMPONENTS: &[Component] = &[
    Component {
        kind: Kind::Window,
        name: "Ventana",
        profile: Profile::Window,
        properties: &[
            property("titulo", Text),
            property("ancho", NATURAL_OR_UNSET),
            property("alto", NATURAL_OR_UNSET),
            property("redimensionable", Boolean),
            property("modal", Boolean),
            property("decorada", Boolean),
            property("cerrable", Boolean),
            property("ocultar_al_cerrar", Boolean),
            read_only("maximizada", Boolean),
            read_only("pantalla_completa", Boolean),
            read_only("activa", Boolean),
        ],
        events: &[event("cerrar", &[], Response)],
        actions: &[
            "Contener",
            "Quitar",
            "Cerrar",
            "Maximizar",
            "Minimizar",
            "PantallaCompleta",
            "Restaurar",
        ],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::ApplicationWindow,
        name: "VentanaAplicacion",
        profile: Profile::Window,
        properties: &[
            property("titulo", Text),
            property("ancho", NATURAL_OR_UNSET),
            property("alto", NATURAL_OR_UNSET),
            property("redimensionable", Boolean),
            property("modal", Boolean),
            property("decorada", Boolean),
            property("cerrable", Boolean),
            property("ocultar_al_cerrar", Boolean),
            read_only("maximizada", Boolean),
            read_only("pantalla_completa", Boolean),
            read_only("activa", Boolean),
        ],
        events: &[event("cerrar", &[], Response)],
        actions: &[
            "Contener",
            "Quitar",
            "Cerrar",
            "Maximizar",
            "Minimizar",
            "PantallaCompleta",
            "Restaurar",
        ],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Label,
        name: "Etiqueta",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("seleccionable", Boolean),
            property("ajuste_linea", Boolean),
            property("modo_ajuste", Choice(WRAP)),
            property("justificacion", Choice(JUSTIFICATION)),
            property("elipsis", Choice(ELLIPSIS)),
            property("ancho_caracteres", NATURAL_OR_UNSET),
        ],
        events: &[],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Entry,
        name: "CampoEntrada",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("editable", Boolean),
            property("marcador", OptionalText),
            property("longitud_maxima", TEXT_LENGTH),
            property("ancho_caracteres", NATURAL_OR_UNSET),
            property("alineacion_texto", Unit),
            property("marco", Boolean),
        ],
        events: &[
            event("cambio", &["texto"], State),
            event("activar", &["texto"], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::PasswordEntry,
        name: "CampoContrasena",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("editable", Boolean),
            property("marcador", OptionalText),
            property("mostrar_revelar", Boolean),
            property("activar_predeterminado", Boolean),
        ],
        events: &[
            event("cambio", &["texto"], State),
            event("activar", &["texto"], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::TextView,
        name: "AreaTexto",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("editable", Boolean),
            property("modo_ajuste", Choice(WRAP)),
            property("monoespaciado", Boolean),
            property("acepta_tabulador", Boolean),
            property("cursor_visible", Boolean),
            property("sobrescritura", Boolean),
        ],
        events: &[event("cambio", &["texto"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Button,
        name: "Boton",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("icono", OptionalText),
            property("marco", Boolean),
        ],
        events: &[event("clic", &[], Action), event("activar", &[], Action)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::CheckButton,
        name: "Casilla",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("activo", Boolean),
            property("indeterminado", Boolean),
        ],
        events: &[
            event("alternado", &["activo"], State),
            event("activar", &[], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::ToggleButton,
        name: "BotonAlternable",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("icono", OptionalText),
            property("marco", Boolean),
            property("activo", Boolean),
            property("grupo", OptionalComponent),
        ],
        events: &[
            event("clic", &[], Action),
            event("alternado", &["activo"], State),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::LinkButton,
        name: "Enlace",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("icono", OptionalText),
            property("marco", Boolean),
            property("uri", Text),
            property("visitado", Boolean),
        ],
        events: &[
            event("clic", &[], Action),
            event("activar_enlace", &["uri"], Response),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::SpinButton,
        name: "CampoNumerico",
        profile: Profile::Visual,
        properties: &[
            property("valor", Number),
            property("minimo", Number),
            property("maximo", Number),
            property("paso", PositiveNumber),
            property("decimales", NATURAL),
            property("solo_numeros", Boolean),
            property("ajustar_saltos", Boolean),
            property("ciclico", Boolean),
        ],
        events: &[
            event("valor_cambiado", &["valor"], State),
            event("activar", &["valor"], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Scale,
        name: "Deslizador",
        profile: Profile::Visual,
        properties: &[
            property("valor", Number),
            property("minimo", Number),
            property("maximo", Number),
            property("paso", PositiveNumber),
            property("decimales", NATURAL),
            property("orientacion", Choice(ORIENTATION)),
            property("mostrar_valor", Boolean),
            property("posicion_valor", Choice(SIDE)),
            property("mostrar_origen", Boolean),
            property("invertido", Boolean),
        ],
        events: &[event("valor_cambiado", &["valor"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::ProgressBar,
        name: "BarraProgreso",
        profile: Profile::Visual,
        properties: &[
            property("orientacion", Choice(ORIENTATION)),
            property("progreso", Unit),
            property("texto", OptionalText),
            property("mostrar_texto", Boolean),
            property("invertido", Boolean),
            property("paso_pulso", Unit),
        ],
        events: &[],
        actions: &["PulsarProgreso"],
        children: None,
    },
    Component {
        kind: Kind::Spinner,
        name: "IndicadorCarga",
        profile: Profile::Visual,
        properties: &[read_only("activo", Boolean)],
        events: &[],
        actions: &["Iniciar", "Parar"],
        children: None,
    },
    Component {
        kind: Kind::DropDown,
        name: "ListaDesplegable",
        profile: Profile::Visual,
        properties: &[
            property("opciones", Texts),
            property("seleccion", NATURAL_OR_UNSET),
            read_only("valor", OptionalText),
            property("busqueda", Boolean),
            property("mostrar_flecha", Boolean),
        ],
        events: &[
            event("seleccion_cambiada", &["indice", "valor"], State),
            event("activar", &[], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Calendar,
        name: "SelectorFecha",
        profile: Profile::Visual,
        properties: &[
            property("fecha", Date),
            property("mostrar_dias_semana", Boolean),
            property("mostrar_encabezado", Boolean),
            property("mostrar_numeros_semana", Boolean),
        ],
        events: &[event("fecha_cambiada", &["fecha"], State)],
        actions: &["MarcarDia", "DesmarcarDia", "LimpiarMarcas"],
        children: None,
    },
    Component {
        kind: Kind::Image,
        name: "Imagen",
        profile: Profile::Visual,
        properties: &[
            write_only("archivo", Text),
            property("icono", OptionalText),
            property("tamano_pixel", NATURAL_OR_UNSET),
        ],
        events: &[],
        actions: &["LimpiarImagen"],
        children: None,
    },
    Component {
        kind: Kind::Box,
        name: "Caja",
        profile: Profile::Visual,
        properties: &[
            property("orientacion", Choice(ORIENTATION)),
            property("separacion", NATURAL),
            property("homogeneo", Boolean),
        ],
        events: &[],
        actions: &["Anexar", "Preponer", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Grid,
        name: "Cuadricula",
        profile: Profile::Visual,
        properties: &[
            property("separacion_filas", SPACING),
            property("separacion_columnas", SPACING),
            property("filas_homogeneas", Boolean),
            property("columnas_homogeneas", Boolean),
        ],
        events: &[],
        actions: &["Colocar", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::ScrolledWindow,
        name: "ContenedorDesplazable",
        profile: Profile::Visual,
        properties: &[
            property("politica_horizontal", Choice(SCROLL_POLICY)),
            property("politica_vertical", Choice(SCROLL_POLICY)),
            property("desplazamiento_cinetico", Boolean),
            property("desplazamiento_superpuesto", Boolean),
            property("marco", Boolean),
            property("ancho_contenido_minimo", NATURAL_OR_UNSET),
            property("alto_contenido_minimo", NATURAL_OR_UNSET),
            property("ancho_contenido_maximo", NATURAL_OR_UNSET),
            property("alto_contenido_maximo", NATURAL_OR_UNSET),
        ],
        events: &[
            event("borde_alcanzado", &["borde"], Action),
            event("borde_excedido", &["borde"], Action),
        ],
        actions: &["Contener", "Quitar"],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::ListBox,
        name: "CuadroLista",
        profile: Profile::Visual,
        properties: &[
            property("modo_seleccion", Choice(SELECTION_MODE)),
            property("activar_un_clic", Boolean),
            property("separadores", Boolean),
            property("seleccion", Selection),
        ],
        events: &[
            event("fila_activada", &["indice"], Action),
            event("seleccion_cambiada", &["seleccion"], State),
        ],
        actions: &["Anexar", "Preponer", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::ColumnView,
        name: "Tabla",
        profile: Profile::Visual,
        properties: &[
            property("columnas", Texts),
            property("datos", Rows),
            property("modo_seleccion", Choice(SELECTION_MODE)),
            property("seleccion", Selection),
            property("reordenable", Boolean),
            property("separadores_filas", Boolean),
            property("separadores_columnas", Boolean),
            property("activar_un_clic", Boolean),
            property("seleccion_arrastre", Boolean),
        ],
        events: &[
            event("fila_activada", &["indice", "fila"], Action),
            event("seleccion_cambiada", &["seleccion"], State),
        ],
        actions: &["AnexarFila", "QuitarFila", "LimpiarFilas"],
        children: None,
    },
    Component {
        kind: Kind::AlertDialog,
        name: "DialogoAlerta",
        profile: Profile::Resource,
        properties: &[
            property("mensaje", Text),
            property("detalle", OptionalText),
            property("botones", Texts),
            property("boton_cancelar", NATURAL_OR_UNSET),
            property("boton_predeterminado", NATURAL_OR_UNSET),
            property("modal", Boolean),
        ],
        events: &[],
        actions: &["MostrarAlerta", "ElegirAlerta"],
        children: None,
    },
    Component {
        kind: Kind::FileDialog,
        name: "DialogoArchivo",
        profile: Profile::Resource,
        properties: &[
            property("titulo", OptionalText),
            property("etiqueta_aceptar", OptionalText),
            property("modal", Boolean),
            property("archivo_inicial", OptionalText),
            property("carpeta_inicial", OptionalText),
            property("nombre_inicial", OptionalText),
            property("filtros", Filters),
            property("filtro_predeterminado", NATURAL_OR_UNSET),
        ],
        events: &[],
        actions: &[
            "AbrirArchivo",
            "AbrirArchivos",
            "GuardarArchivo",
            "ElegirCarpeta",
            "ElegirCarpetas",
        ],
        children: None,
    },
    Component {
        kind: Kind::RadioButton,
        name: "BotonRadio",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("activo", Boolean),
            read_only("grupo", NonEmptyText),
        ],
        events: &[event("alternado", &["activo"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Switch,
        name: "Interruptor",
        profile: Profile::Visual,
        properties: &[property("activo", Boolean)],
        events: &[event("alternado", &["activo"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Group,
        name: "Grupo",
        profile: Profile::Visual,
        properties: &[property("titulo", Text)],
        events: &[],
        actions: &["Contener", "Quitar"],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Expander,
        name: "Expandible",
        profile: Profile::Visual,
        properties: &[property("titulo", Text), property("expandido", Boolean)],
        events: &[event("alternado", &["expandido"], State)],
        actions: &["Contener", "Quitar"],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Separator,
        name: "Separador",
        profile: Profile::Visual,
        properties: &[property("orientacion", Choice(ORIENTATION))],
        events: &[],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Heading,
        name: "Encabezado",
        profile: Profile::Visual,
        properties: &[property("texto", Text), property("nivel", HEADING_LEVEL)],
        events: &[],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Tooltip,
        name: "AyudaEmergente",
        profile: Profile::Resource,
        properties: &[
            read_only("destino", Accepts::Component),
            property("texto", Text),
            property("habilitado", Boolean),
        ],
        events: &[],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Badge,
        name: "Insignia",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("posicion", Choice(BADGE_PLACE)),
        ],
        events: &[],
        actions: &["Contener", "Quitar"],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::TimePicker,
        name: "SelectorHora",
        profile: Profile::Visual,
        properties: &[property("valor", Time)],
        events: &[event("valor_cambiado", &["valor"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::ComboBox,
        name: "CuadroCombinado",
        profile: Profile::Visual,
        properties: &[
            property("opciones", Texts),
            property("texto", Text),
            property("marcador", OptionalText),
            property("seleccion", NATURAL_OR_UNSET),
        ],
        events: &[
            event("cambio", &["texto"], State),
            event("seleccion_cambiada", &["indice", "valor"], State),
            event("activar", &["texto"], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Tabs,
        name: "Pestanas",
        profile: Profile::Visual,
        properties: &[
            read_only("cantidad", NATURAL),
            property("seleccion", NATURAL_OR_UNSET),
        ],
        events: &[event("seleccion_cambiada", &["indice"], State)],
        actions: &["AgregarSeccion", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Accordion,
        name: "Acordeon",
        profile: Profile::Visual,
        properties: &[
            read_only("cantidad", NATURAL),
            property("seleccion", NATURAL_OR_UNSET),
        ],
        events: &[event("seleccion_cambiada", &["indice"], State)],
        actions: &["AgregarSeccion", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Dialog,
        name: "Dialogo",
        profile: Profile::Window,
        properties: &[
            property("titulo", Text),
            property("ancho", NATURAL_OR_UNSET),
            property("alto", NATURAL_OR_UNSET),
            property("redimensionable", Boolean),
            property("modal", Boolean),
            read_only("padre", OptionalComponent),
        ],
        events: &[event("cerrar", &[], Response)],
        actions: &["Contener", "Quitar", "Cerrar"],
        children: Some(Children {
            is_single: true,
            accepts: Child::Visual,
        }),
    },
    Component {
        kind: Kind::Menu,
        name: "Menu",
        profile: Profile::Resource,
        properties: &[
            property("titulo", Text),
            property("opciones", NonEmptyTexts),
            property("habilitado", Boolean),
        ],
        events: &[event("opcion_activada", &["indice", "texto"], Action)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::MenuBar,
        name: "BarraMenu",
        profile: Profile::Visual,
        properties: &[read_only("cantidad", NATURAL)],
        events: &[],
        actions: &["Anexar", "Preponer", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Menu,
        }),
    },
    Component {
        kind: Kind::ContextMenu,
        name: "MenuContextual",
        profile: Profile::Resource,
        properties: &[
            read_only("destino", Accepts::Component),
            property("opciones", NonEmptyTexts),
            property("habilitado", Boolean),
        ],
        events: &[event("opcion_activada", &["indice", "texto"], Action)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Breadcrumbs,
        name: "MigasPan",
        profile: Profile::Visual,
        properties: &[
            property("ruta", NonEmptyTexts),
            read_only("actual", OptionalText),
        ],
        events: &[event("elemento_activado", &["indice", "texto"], Action)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Toolbar,
        name: "BarraHerramientas",
        profile: Profile::Visual,
        properties: &[
            property("orientacion", Choice(ORIENTATION)),
            property("separacion", NATURAL),
        ],
        events: &[],
        actions: &["Anexar", "Preponer", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Tool,
        }),
    },
    Component {
        kind: Kind::Scrollbar,
        name: "BarraDesplazamiento",
        profile: Profile::Visual,
        properties: &[
            property("orientacion", Choice(ORIENTATION)),
            property("minimo", Number),
            property("maximo", Number),
            property("valor", Number),
            property("paso", PositiveNumber),
            property("pagina", PositiveNumber),
        ],
        events: &[event("valor_cambiado", &["valor"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::Tree,
        name: "ListaJerarquica",
        profile: Profile::Visual,
        properties: &[
            property("datos", Nodes),
            property("seleccion", OptionalNonEmptyText),
            property("expandidos", NonEmptyTexts),
        ],
        events: &[
            event("expansion_cambiada", &["expandidos"], State),
            event("seleccion_cambiada", &["clave"], State),
            event("elemento_activado", &["clave", "texto"], Action),
        ],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::ColorPicker,
        name: "SelectorColor",
        profile: Profile::Visual,
        properties: &[property("color", Color)],
        events: &[event("color_cambiado", &["color"], State)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::MenuButton,
        name: "BotonMenu",
        profile: Profile::Visual,
        properties: &[
            property("texto", Text),
            property("icono", OptionalText),
            property("marco", Boolean),
            property("opciones", NonEmptyTexts),
        ],
        events: &[event("opcion_activada", &["indice", "texto"], Action)],
        actions: &[],
        children: None,
    },
    Component {
        kind: Kind::StatusBar,
        name: "BarraEstado",
        profile: Profile::Visual,
        properties: &[property("texto", Text)],
        events: &[],
        actions: &["Anexar", "Preponer", "Quitar"],
        children: Some(Children {
            is_single: false,
            accepts: Child::Status,
        }),
    },
    Component {
        kind: Kind::Meter,
        name: "Medidor",
        profile: Profile::Visual,
        properties: &[
            property("valor", Number),
            property("minimo", Number),
            property("maximo", Number),
            property("bajo", OptionalNumber),
            property("alto", OptionalNumber),
            property("optimo", OptionalNumber),
            read_only("nivel", Choice(LEVEL)),
            property("texto", OptionalText),
            property("mostrar_texto", Boolean),
            property("orientacion", Choice(ORIENTATION)),
        ],
        events: &[],
        actions: &[],
        children: None,
    },
];
