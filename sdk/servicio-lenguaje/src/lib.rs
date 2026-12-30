//! Lo que un editor necesita de CLRS, sin saber qué editor es ni cómo se habla con él.
//!
//! Todo parte de un [`Document`]: un texto analizado con los archivos que incluye. Las ayudas mientras se escribe salen de una
//! lectura que responde igual con errores (`reading`); la navegación y los avisos, del análisis del compilador.

mod calls;
mod coloring;
mod comments;
mod corrections;
mod describe;
mod document;
mod explanations;
mod formatting;
mod header;
mod include_paths;
mod navigation;
mod outline;
mod problems;
mod reading;
mod renaming;
mod suggestions;
mod tags;
mod test_list;
mod text;
mod walk;
mod warnings;

pub use calls::{Caller, Calls, caller_at, incoming_calls, outgoing_calls};
pub use coloring::{ColorKind, ColorTrait, ColoredName, WordKind, color_names, color_words};
pub use corrections::{Correction, Guidance, correct};
pub use document::Document;
pub use explanations::{
    CallHelp, Explanation, ParameterHint, explain, explain_call, parameter_hints,
};
pub use formatting::{FormatOptions, format};
pub use include_paths::{FolderEntry, IncludeLink, include_links, suggest_paths};
pub use navigation::{definitions, references};
pub use outline::{OutlineItem, OutlineKind, outline};
pub use problems::{Problem, Severity};
pub use renaming::{Renaming, prepare_renaming, rename};
pub use suggestions::{Suggestion, SuggestionKind, suggest};
pub use tags::{TagSuggestion, suggest_tags};
pub use test_list::{TestFunction, find_tests};
pub use text::{Edit, Position, Text};

/// En qué función está el código de cada línea de un texto, que puede tener errores. Sólo las líneas en las que cambia: vale hasta la
/// siguiente.
pub fn functions_by_line(source: &str) -> Vec<(u32, Option<String>)> {
    reading::Reading::new(source, Vec::new()).functions_by_line()
}
