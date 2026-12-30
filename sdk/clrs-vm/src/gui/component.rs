//! Un componente: lo que tienen todos y lo propio de cada uno.

use catalogo::gui::{self as catalogue, Kind};

use super::choices::{Align, Cursor};
use super::content::Content;
use super::datum::{Admitted, AsDatum, Datum, choice_datum};
use super::{Problem, Written};

/// Un componente de un programa.
#[derive(Debug)]
pub struct Component {
    /// Cómo lo llama el programa.
    pub id: String,
    /// De qué tipo es.
    pub definition: &'static catalogue::Component,
    /// Si todavía existe. Con una ventana se cierra todo lo que contiene.
    pub is_alive: bool,
    /// Qué lo contiene.
    pub parent: Option<usize>,
    /// Lo que contiene, en orden.
    pub children: Vec<usize>,
    /// El componente al que acompaña, si es un menú contextual o una ayuda.
    pub target: Option<usize>,
    /// Los que lo acompañan a él.
    pub companions: Vec<usize>,
    /// La ventana de la que depende, si es un `Dialogo`.
    pub owner: Option<usize>,
    /// Dónde está, si lo contiene una cuadrícula.
    pub cell: Cell,
    /// Lo que tienen todos.
    pub look: Look,
    /// Lo propio.
    pub content: Content,
    /// Lo que atiende el programa.
    pub(super) subscriptions: Vec<Subscription>,
    /// Si se está preguntando si se cierra.
    pub(super) is_closing: bool,
}

/// Un lugar de una `Cuadricula`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cell {
    /// La columna y la fila donde empieza.
    pub start: [i32; 2],
    /// Cuántas columnas y cuántas filas ocupa.
    pub size: [i32; 2],
}

/// Lo que tienen todos los componentes que se ven.
#[derive(Debug, Clone)]
pub struct Look {
    /// Si se ve.
    pub is_visible: bool,
    /// Si responde.
    pub is_enabled: bool,
    /// De 0, transparente, a 1.
    pub opacity: f64,
    /// El ancho y el alto que necesita como mínimo. Con -1, decide él.
    pub minimum: [i32; 2],
    /// Si se queda con lo que sobra a lo ancho y a lo alto. Nada, si depende de lo que contiene.
    pub expands: [Option<bool>; 2],
    /// Dónde se coloca, a lo ancho y a lo alto.
    pub align: [Align; 2],
    /// Lo que deja libre alrededor.
    pub margin: Margin,
    /// Si puede recibir el teclado.
    pub is_focusable: bool,
    /// La forma del puntero sobre él. Nada, si decide él.
    pub cursor: Option<Cursor>,
}

/// Lo que se deja libre a cada lado.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada uno se llama como su lado")]
pub struct Margin {
    pub top: i32,
    pub bottom: i32,
    pub start: i32,
    pub end: i32,
}

/// Una función del programa que atiende un evento.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Callback {
    /// Su número, para quien ejecuta el programa.
    pub id: u32,
    /// Cuántos parámetros tiene.
    pub parameters: usize,
    /// Si puede tener que esperar a algo.
    pub can_wait: bool,
}

/// Un evento que atiende el programa.
#[derive(Debug, Clone)]
pub(super) struct Subscription {
    pub event: &'static catalogue::Event,
    pub callback: Callback,
    /// Si avisa de cómo está algo, lo último de lo que avisó.
    pub known: Option<State>,
}

/// Cómo está lo que cuenta un evento.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct State {
    pub values: Vec<Datum>,
    /// Distingue dos estados con los mismos valores.
    pub turn: u32,
}

impl Component {
    pub(super) fn new(
        id: String,
        definition: &'static catalogue::Component,
        content: Content,
    ) -> Self {
        Self {
            id,
            definition,
            is_alive: true,
            parent: None,
            children: Vec::new(),
            target: None,
            companions: Vec::new(),
            owner: None,
            cell: Cell {
                start: [0; 2],
                size: [1; 2],
            },
            look: Look::of(definition.kind),
            content,
            subscriptions: Vec::new(),
            is_closing: false,
        }
    }

    /// De qué tipo es.
    pub const fn kind(&self) -> Kind {
        self.definition.kind
    }

    /// Si el programa atiende un evento.
    pub fn listens(&self, event: &str) -> bool {
        self.subscriptions
            .iter()
            .any(|subscription| subscription.event.name == event)
    }

    /// Las funciones que atienden un evento, en el orden en que se conectaron.
    pub(super) fn callbacks(&self, event: &str) -> Vec<Callback> {
        self.subscriptions
            .iter()
            .filter(|subscription| subscription.event.name == event)
            .map(|subscription| subscription.callback)
            .collect()
    }
}

impl Look {
    fn of(kind: Kind) -> Self {
        let is_window = matches!(kind, Kind::Window | Kind::ApplicationWindow | Kind::Dialog);
        // Los campos de una línea y la tabla dicen que no, aunque lo reciba una pieza suya.
        let is_focusable = matches!(
            kind,
            Kind::TextView
                | Kind::Button
                | Kind::CheckButton
                | Kind::ToggleButton
                | Kind::LinkButton
                | Kind::Scale
                | Kind::Calendar
                | Kind::ScrolledWindow
                | Kind::ListBox
                | Kind::RadioButton
                | Kind::Switch
                | Kind::Expander
                | Kind::TimePicker
                | Kind::ComboBox
                | Kind::Tabs
                | Kind::MenuBar
                | Kind::Breadcrumbs
                | Kind::Scrollbar
                | Kind::Tree
                | Kind::ColorPicker
                | Kind::MenuButton
        );

        Self {
            is_visible: !is_window,
            is_enabled: true,
            opacity: 1.0,
            minimum: [-1; 2],
            expands: [None; 2],
            // Rellenar el espacio deformaría un interruptor.
            align: if kind == Kind::Switch {
                [Align::Start, Align::Center]
            } else {
                [Align::Fill; 2]
            },
            margin: Margin::default(),
            is_focusable,
            cursor: None,
        }
    }

    /// Una de las propiedades comunes. Nada, si no lo es.
    pub(super) fn read(&self, property: &str) -> Option<Datum> {
        Some(match property {
            "visible" => self.is_visible.datum(),
            "habilitado" => self.is_enabled.datum(),
            "opacidad" => self.opacity.datum(),
            "ancho_minimo" => self.minimum[0].datum(),
            "alto_minimo" => self.minimum[1].datum(),
            "expandir_horizontal" => (self.expands[0] == Some(true)).datum(),
            "expandir_vertical" => (self.expands[1] == Some(true)).datum(),
            "alineacion_horizontal" => choice_datum(self.align[0]),
            "alineacion_vertical" => choice_datum(self.align[1]),
            "margen_superior" => self.margin.top.datum(),
            "margen_inferior" => self.margin.bottom.datum(),
            "margen_inicio" => self.margin.start.datum(),
            "margen_fin" => self.margin.end.datum(),
            "enfocable" => self.is_focusable.datum(),
            "cursor" => self.cursor.map_or(Datum::Null, choice_datum),
            _ => return None,
        })
    }

    /// Cambia una de las propiedades comunes. Dice si lo era.
    pub(super) fn write(&mut self, property: &str, value: &Datum) -> Result<bool, Problem> {
        match property {
            "visible" => self.is_visible = value.boolean(),
            "habilitado" => self.is_enabled = value.boolean(),
            "opacidad" => self.opacity = value.number(),
            "ancho_minimo" => self.minimum[0] = value.integer()?,
            "alto_minimo" => self.minimum[1] = value.integer()?,
            "expandir_horizontal" => self.expands[0] = Some(value.boolean()),
            "expandir_vertical" => self.expands[1] = Some(value.boolean()),
            "alineacion_horizontal" => self.align[0] = value.choice(),
            "alineacion_vertical" => self.align[1] = value.choice(),
            "margen_superior" => self.margin.top = value.integer()?,
            "margen_inferior" => self.margin.bottom = value.integer()?,
            "margen_inicio" => self.margin.start = value.integer()?,
            "margen_fin" => self.margin.end = value.integer()?,
            "enfocable" => self.is_focusable = value.boolean(),
            "cursor" => self.cursor = value.optional_choice(),
            _ => return Ok(false),
        }
        Ok(true)
    }
}

impl Component {
    /// Cambia una propiedad que sólo depende de él.
    pub(super) fn write(&mut self, property: &str, value: &Datum) -> Written {
        let is_common = self.definition.properties.iter().all(|own| own.name != property)
            // Un menú o una ayuda también se deshabilitan.
            || property == "habilitado";

        if is_common && self.look.write(property, value)? {
            return Ok(());
        }
        self.content.properties_mut().write(property, value)
    }

    /// Consulta una propiedad que sólo depende de él.
    pub(super) fn read(&self, property: &str) -> Datum {
        let is_common = self
            .definition
            .properties
            .iter()
            .all(|own| own.name != property)
            || property == "habilitado";

        is_common
            .then(|| self.look.read(property))
            .flatten()
            .unwrap_or_else(|| self.content.properties().read(property))
    }
}
