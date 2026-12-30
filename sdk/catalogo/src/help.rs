//! Las ayudas de las bibliotecas: qué hace cada función, qué recibe, qué da y cuánto cuesta.
//!
//! Van aparte de las tablas porque sólo las usa el editor: así un ejecutable no las lleva dentro.

mod gui;
mod memory;
mod standard;
mod testing;

use std::collections::HashMap;
use std::fmt::Write;
use std::sync::LazyLock;

use crate::gui::{COMMON_EVENTS, COMMON_PROPERTIES, Component, Moment};
use crate::memory::Type;
use crate::{Accepts, Library, Returns, find_function};

/// La ayuda de una función. Los textos son Markdown.
#[derive(Debug)]
pub struct Help {
    /// Cómo se llama a la función, con sus parámetros.
    pub signature: String,
    /// Qué hace.
    pub documentation: String,
    /// Qué es cada parámetro. Vacío, si basta con sus nombres.
    pub parameters: Vec<String>,
    /// Lo que devuelve.
    pub returns: &'static str,
    /// Cuánto cuesta. Nada, si no es parte del algoritmo o no se ha medido.
    pub cost: Option<Cost>,
}

/// Lo que cuesta una función.
#[derive(Debug, Clone, Copy)]
pub enum Cost {
    /// Con la notación O.
    Order(&'static str),
    /// El trabajo de una función gráfica: su fórmula y lo que cuenta.
    Work(&'static str, &'static str),
}

/// Una fila de las tablas de ayudas.
struct Entry {
    name: &'static str,
    documentation: &'static str,
    parameters: &'static [&'static str],
    /// Vacío, si basta con la clase de valor que da.
    returns: &'static str,
    cost: Option<Cost>,
}

const fn entry(name: &'static str, documentation: &'static str) -> Entry {
    Entry {
        name,
        documentation,
        parameters: &[],
        returns: "",
        cost: None,
    }
}

impl Entry {
    const fn receiving(mut self, parameters: &'static [&'static str]) -> Self {
        self.parameters = parameters;
        self
    }

    const fn returning(mut self, returns: &'static str) -> Self {
        self.returns = returns;
        self
    }

    const fn costing(mut self, order: &'static str) -> Self {
        self.cost = Some(Cost::Order(order));
        self
    }

    const fn working(mut self, formula: &'static str, detail: &'static str) -> Self {
        self.cost = Some(Cost::Work(formula, detail));
        self
    }
}

static HELP: LazyLock<HashMap<&str, Help>> = LazyLock::new(|| {
    [
        (Library::Standard, standard::ENTRIES),
        (Library::Gui, gui::ENTRIES),
        (Library::Testing, testing::ENTRIES),
        (Library::Memory, memory::ENTRIES),
    ]
    .into_iter()
    .flat_map(|(library, entries)| {
        entries
            .iter()
            .filter_map(move |entry| Some((entry.name, describe(library, entry)?)))
    })
    .collect()
});

/// La ayuda de una función de biblioteca.
pub fn help_for(name: &str) -> Option<&'static Help> {
    HELP.get(name)
}

fn describe(library: Library, entry: &Entry) -> Option<Help> {
    let function = find_function(entry.name)?;
    let names: Vec<_> = function
        .parameters
        .iter()
        .map(|parameter| parameter.name)
        .collect();
    let mut documentation = entry.documentation.to_owned();
    let mut parameters: Vec<_> = entry
        .parameters
        .iter()
        .map(|&text| text.to_owned())
        .collect();

    if library == Library::Gui {
        if let Some(component) = Component::from_name(entry.name) {
            describe_component(&mut documentation, component);
        }
        for (text, parameter) in parameters.iter_mut().zip(function.parameters) {
            *text = format!("{}. {text}", describe_values(parameter.accepts));
        }
    }

    Some(Help {
        signature: format!("{}({})", entry.name, names.join(", ")),
        documentation,
        parameters,
        returns: if entry.returns.is_empty() {
            describe_returns(function.returns)
        } else {
            entry.returns
        },
        cost: entry
            .cost
            .or((library == Library::Standard).then_some(Cost::Order("O(1)"))),
    })
}

const fn describe_returns(returns: Returns) -> &'static str {
    match returns {
        Returns::Nothing => "sin valor",
        Returns::Never => "no retorna",
        Returns::Number => "Número",
        Returns::Text => "Cadena",
        Returns::Boolean => "Lógico",
        Returns::Array => "Arreglo",
        Returns::Pointer => "Puntero",
        Returns::Unknown => "desconocido",
    }
}

/// Las propiedades y los eventos de un componente.
fn describe_component(text: &mut String, component: &Component) {
    let is_widget = component.is_widget();
    let common_properties = if is_widget { COMMON_PROPERTIES } else { &[] };
    let common_events = if is_widget { COMMON_EVENTS } else { &[] };
    let mut add = |line: String| write!(text, "{line}").expect("un texto siempre admite más");

    add("\n\nIdentificador de cadena único dentro de esta ejecución.".to_owned());

    let mut title = "\n\nPropiedades (R: lectura; W: escritura):";

    for property in common_properties.iter().chain(component.properties) {
        let access = match (property.is_readable, property.is_writable) {
            (true, true) => "RW",
            (true, false) => "R",
            _ => "W",
        };

        add(format!(
            "{title}\n- **{}**: {} ({access}).",
            property.name,
            describe_values(property.accepts)
        ));
        title = "";
    }
    title = "\n\nEventos (el primer argumento es el identificador del componente):";
    for event in common_events.iter().chain(component.events) {
        let gives: String = event.gives.iter().map(|name| format!(", {name}")).collect();
        let waits = if event.moment == Moment::Response {
            "respuesta inmediata: Lógico o NULO; no admite espera asincrónica."
        } else {
            "admite espera asincrónica."
        };

        add(format!("{title}\n- **{}(id{gives})**: {waits}", event.name));
        title = "";
    }
}

/// Qué valores admite algo.
fn describe_values(accepts: Accepts) -> String {
    let texts = |texts: &[&str]| {
        texts
            .iter()
            .map(|text| format!("\"{text}\""))
            .collect::<Vec<_>>()
            .join(", ")
    };

    match accepts {
        Accepts::Choice(options) => texts(options),
        Accepts::OptionalChoice(options) => format!("{} o NULO", texts(options)),
        Accepts::Text | Accepts::NonEmptyText | Accepts::Color | Accepts::Component => {
            "Cadena".to_owned()
        }
        Accepts::OptionalText | Accepts::OptionalNonEmptyText | Accepts::OptionalComponent => {
            "Cadena o NULO".to_owned()
        }
        Accepts::Boolean => "Lógico".to_owned(),
        Accepts::Number | Accepts::PositiveNumber | Accepts::Unit | Accepts::Integer { .. } => {
            "Número".to_owned()
        }
        Accepts::OptionalNumber => "Número o NULO".to_owned(),
        Accepts::Texts | Accepts::NonEmptyTexts => "Arreglo de Cadena".to_owned(),
        Accepts::Row => "Arreglo de Cadena o Número o Lógico o NULO".to_owned(),
        Accepts::Rows => "Arreglo de Arreglo de Cadena o Número o Lógico o NULO".to_owned(),
        Accepts::Date | Accepts::Time => "Arreglo".to_owned(),
        Accepts::Selection => "Número o Arreglo de Número".to_owned(),
        Accepts::Filters | Accepts::Nodes => "Arreglo de Arreglo".to_owned(),
        Accepts::Function => "identificador de función CLRS".to_owned(),
        Accepts::Any | Accepts::Type | Accepts::TypeOrValue | Accepts::Value => {
            "valor CLRS".to_owned()
        }
    }
}

impl Library {
    /// Qué contiene.
    pub const fn help(self) -> &'static str {
        match self {
            Self::Standard => {
                "Biblioteca estándar: funciones de matemáticas, estadística, cadenas, arreglos, \
                 tipos y archivos."
            }
            Self::Gui => {
                "Biblioteca de interfaz gráfica: ventanas, controles, eventos, diálogos y temas."
            }
            Self::Testing => {
                "Biblioteca de pruebas: afirmaciones sobre resultados y errores, y entrada y \
                 salida preparadas para probar un programa completo."
            }
            Self::Memory => {
                "Biblioteca de memoria: reservar, usar y liberar bloques de memoria, con errores \
                 que explican qué pasó."
            }
        }
    }
}

impl Type {
    /// Qué guarda y cuánto ocupa.
    pub fn help(self) -> String {
        let holds = match self {
            Self::Integer8 => "Un entero de -128 a 127.",
            Self::Integer16 => "Un entero de -32 768 a 32 767.",
            Self::Integer32 => "Un entero de -2 147 483 648 a 2 147 483 647.",
            Self::Natural8 => "Un entero de 0 a 255.",
            Self::Natural16 => "Un entero de 0 a 65 535.",
            Self::Natural32 => "Un entero de 0 a 4 294 967 295.",
            Self::Real32 => {
                "Un número con decimales y unas 7 cifras exactas: `0.1` se lee como \
                 `0.10000000149011612`."
            }
            Self::Real64 => "Un número con decimales, como los de CLRS.",
            Self::Boolean => "`VERDAD` o `FALSO`.",
            Self::Character => "Una letra o un símbolo, también `ñ` o `😀`.",
            Self::Pointer => "Un puntero a cualquier bloque, o `NULO`.",
        };
        let size = match self.size() {
            1 => "1 byte".to_owned(),
            bytes => format!("{bytes} bytes"),
        };

        format!("{holds}\n\nOcupa {size}.")
    }
}

#[cfg(test)]
mod tests {
    use super::help_for;
    use crate::Library;

    #[test]
    fn every_function_has_its_help() {
        for library in Library::ALL {
            for function in library.functions() {
                let help = help_for(function.name)
                    .unwrap_or_else(|| panic!("falta la ayuda de {}", function.name));

                assert!(!help.documentation.is_empty(), "{}", function.name);
                assert!(
                    help.parameters.is_empty()
                        || help.parameters.len() == function.parameters.len(),
                    "{}",
                    function.name
                );
                for word in ["GTK", "Gtk", "Node"] {
                    assert!(!help.documentation.contains(word), "{}", function.name);
                }
            }
        }
    }

    #[test]
    fn a_component_lists_its_properties_and_events() {
        let help = help_for("Medidor").unwrap();

        assert_eq!(help.signature, "Medidor(id, minimo, maximo)");
        assert_eq!(help.returns, "sin valor");
        assert_eq!(help.parameters[1], "Número. Límite inferior.");
        assert!(help.documentation.contains("- **nivel**: "));
        assert!(
            help.documentation
                .contains("- **puntero_entro(id, x, y)**: ")
        );
    }
}
