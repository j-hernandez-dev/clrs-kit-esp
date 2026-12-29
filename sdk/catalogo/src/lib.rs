//! Catálogo de las bibliotecas de CLRS, que comparten el compilador y la máquina virtual.
//!
//! Por ahora sólo tiene los nombres que necesitan los mensajes de error de sintaxis.

/// Biblioteca que se incluye por su nombre, como en `incluir "clrs.lib.std"`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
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
}

/// Nombres de la biblioteca de memoria.
pub mod memory {
    /// El tipo de un entero de 32 bits.
    pub const INTEGER_32: &str = "Entero32";
    /// El tipo de un puntero.
    pub const POINTER: &str = "Puntero";
    /// La función que da la dirección de una posición.
    pub const ADDRESS: &str = "Direccion";

    /// Los tipos de un campo o de un bloque.
    pub const TYPES: [&str; 11] = [
        "Entero8",
        "Entero16",
        INTEGER_32,
        "Natural8",
        "Natural16",
        "Natural32",
        "Real32",
        "Real64",
        "Logico",
        "Caracter",
        POINTER,
    ];

    /// Si un nombre es el de un tipo de la biblioteca.
    pub fn is_type(name: &str) -> bool {
        TYPES.contains(&name)
    }
}

#[cfg(test)]
mod tests {
    use super::{Library, memory};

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
    fn a_structure_is_not_a_type_of_the_library() {
        assert!(memory::is_type("Entero32") && memory::is_type("Puntero"));
        assert!(!memory::is_type("Nodo") && !memory::is_type("entero32"));
    }
}
