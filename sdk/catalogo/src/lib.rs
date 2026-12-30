//! Lo que el compilador y la máquina virtual saben de las bibliotecas y de los valores de CLRS.
//!
//! Las tablas de `standard`, `memory`, `testing` y `gui` dicen qué funciones hay, qué reciben y qué
//! devuelven, y `help` lo explica. `values` y `numbers` son del lenguaje: cómo se nombran y se escriben sus valores.

mod accents;
mod functions;
pub mod gui;
mod help;
pub mod memory;
mod numbers;
pub mod standard;
pub mod testing;
pub mod values;

pub use accents::{fold, without_accents};
pub use functions::{Accepts, Constant, Function, Parameter, Returns};
pub use help::{Cost, Help, help_for};
pub use numbers::{grouped_text, is_space, number_text, read_number};

use std::collections::HashMap;
use std::sync::LazyLock;

/// La función que se llama sola al ejecutar un programa, si existe.
pub const ENTRY_FUNCTION: &str = "Principal";

/// Cómo se llama, dentro de un método, la estructura con la que se le llamó.
pub const RECEIVER: &str = "este";

/// Biblioteca que se incluye por su nombre, como en `incluir "clrs.lib.std"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Library {
    /// Archivos, matemáticas, cadenas y arreglos.
    Standard,
    /// Ventanas y sus componentes.
    Gui,
    /// Pruebas.
    Testing,
    /// Memoria dinámica.
    Memory,
}

/// Si una función de biblioteca sólo calcula: usarla con el programa detenido no cambia nada de él.
pub fn is_pure(name: &str) -> bool {
    memory::PURE.contains(&name)
        || Library::Standard
            .functions()
            .iter()
            .any(|function| function.name == name)
            && !standard::WITH_EFFECTS.contains(&name)
}

impl Library {
    /// Todas, en el orden en que se presentan.
    pub const ALL: [Self; 4] = [Self::Standard, Self::Gui, Self::Testing, Self::Memory];

    /// Su nombre en `incluir`.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Standard => "clrs.lib.std",
            Self::Gui => "clrs.lib.gui",
            Self::Testing => "clrs.lib.tst",
            Self::Memory => "clrs.lib.mem",
        }
    }

    /// Sus funciones, en el orden en que se presentan.
    pub const fn functions(self) -> &'static [Function] {
        match self {
            Self::Standard => standard::FUNCTIONS,
            Self::Gui => gui::FUNCTIONS,
            Self::Testing => testing::FUNCTIONS,
            Self::Memory => memory::FUNCTIONS,
        }
    }

    /// Si lo que se incluye nombra una biblioteca, exista o no, y no un archivo. No se confunden: la
    /// ruta de un archivo siempre empieza con `./`, `../` o `/`.
    pub fn is_library(path: &str) -> bool {
        let is_file = path
            .rsplit_once('.')
            .is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("clrs"));

        !is_file
            && path.starts_with(|c: char| c.is_alphabetic() || c == '_')
            && path
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '-'))
    }

    /// La biblioteca con ese nombre, si existe.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|library| library.name() == name)
    }

    /// La biblioteca que tiene una función o un tipo con ese nombre.
    pub fn of(name: &str) -> Option<Self> {
        if memory::is_type(name) {
            Some(Self::Memory)
        } else {
            INDEX.get(name).map(|(library, _)| *library)
        }
    }
}

/// La función de alguna biblioteca con ese nombre. No hay dos que se llamen igual.
pub fn find_function(name: &str) -> Option<&'static Function> {
    INDEX.get(name).map(|(_, function)| *function)
}

static INDEX: LazyLock<HashMap<&str, (Library, &Function)>> = LazyLock::new(|| {
    Library::ALL
        .into_iter()
        .flat_map(|library| {
            library
                .functions()
                .iter()
                .map(move |function| (function.name, (library, function)))
        })
        .collect()
});

#[cfg(test)]
mod tests {
    use super::{Library, find_function};

    #[test]
    fn libraries_are_found_by_their_exact_name() {
        for library in Library::ALL {
            assert_eq!(Library::from_name(library.name()), Some(library));
        }
        assert_eq!(Library::from_name("clrs.lib.otra"), None);
        assert!(Library::is_library("clrs.lib.otra"));
        for file in ["./clrs.lib.std", "util.clrs", "a/b", ""] {
            assert!(!Library::is_library(file), "{file}");
        }
    }

    #[test]
    fn every_name_belongs_to_one_library() {
        let mut count = 0;

        for library in Library::ALL {
            for function in library.functions() {
                assert_eq!(
                    Library::of(function.name),
                    Some(library),
                    "{}",
                    function.name
                );
                assert_eq!(find_function(function.name).unwrap().name, function.name);
                assert!(function.minimum() <= function.parameters.len());
                count += 1;
            }
        }
        assert_eq!(count, 181);
        assert_eq!(Library::of("Entero32"), Some(Library::Memory));
        assert_eq!(Library::of("Nodo"), None);
    }
}
