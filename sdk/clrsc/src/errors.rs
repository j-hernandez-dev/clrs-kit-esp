//! Los errores que se encuentran en un programa antes de ejecutarlo.

use catalogo::Library;
use catalogo::values::Kind as ValueKind;

use crate::location::{FileId, Location};
use crate::paths::PathProblem;

macro_rules! codes {
    ($($(#[$note:meta])* $name:ident = $text:literal,)*) => {
        /// Qué falló. Su texto no cambia entre versiones: lo usan los editores.
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum Code {
            $($(#[$note])* $name,)*
        }

        impl Code {
            /// Su texto.
            pub const fn text(self) -> &'static str {
                match self {
                    $(Self::$name => $text,)*
                }
            }
        }
    };
}

codes! {
    /// Un carácter o un símbolo que no existe.
    Lexical = "CLRS_LEXICAL_ERROR",
    /// La sangría de una línea.
    Indentation = "CLRS_INDENTATION_ERROR",
    /// El orden de los símbolos.
    Syntax = "CLRS_PARSER_ERROR",

    /// La ruta de un `incluir` está mal escrita.
    IncludePath = "CLRS_INCLUDE_INVALID_PATH",
    /// Una biblioteca repetida en la cabecera.
    RepeatedLibrary = "CLRS_INCLUDE_DUPLICATE",
    /// Un archivo repetido en la cabecera.
    RepeatedFile = "CLRS_INCLUDE_DUPLICATE",
    /// Un archivo que no existe.
    FileNotFound = "CLRS_INCLUDE_NOT_FOUND",
    /// Un archivo que no se puede leer.
    UnreadableFile = "CLRS_INCLUDE_UNREADABLE",
    /// Un archivo que se incluye a sí mismo, también a través de otros.
    IncludeCycle = "CLRS_INCLUDE_CYCLE",
    /// Los errores de un archivo incluido.
    IncludedFile = "CLRS_INCLUDE_FAILED",
    /// Dos archivos que no se ven declaran el mismo nombre.
    IncludeCollision = "CLRS_INCLUDE_COLLISION",

    /// Un nombre que no existe.
    UndefinedName = "CLRS_UNDEFINED_IDENTIFIER",
    /// Una variable fuera de su bloque.
    OutOfScope = "CLRS_VARIABLE_OUT_OF_SCOPE",
    /// Una variable antes de tener un valor.
    UsedBeforeAssignment = "CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT",
    /// Una posición de un arreglo que no se ha creado.
    ArrayNotCreated = "CLRS_ARRAY_NOT_INITIALIZED",
    /// Algo de una biblioteca que el archivo no incluye.
    LibraryNotIncluded = "CLRS_LIBRARY_NOT_INCLUDED",
    /// Una función con demasiados parámetros, o una posición con demasiados índices.
    TooLarge = "CLRS_PROGRAM_TOO_LARGE",
    /// `retornar` fuera de una función.
    ReturnOutsideFunction = "CLRS_RETURN_OUTSIDE_FUNCTION",
    /// Un paso que no es mayor que cero.
    StepNotPositive = "CLRS_FOR_STEP_NOT_POSITIVE",
    /// Un paso que no es un número.
    StepNotNumber = "CLRS_FOR_STEP_NOT_NUMBER",
    /// Una función declarada dos veces.
    DuplicateFunction = "CLRS_DUPLICATE_FUNCTION",
    /// Un parámetro repetido.
    DuplicateParameter = "CLRS_DUPLICATE_PARAMETER",
    /// Una llamada con argumentos de más o de menos.
    ArgumentCount = "CLRS_ARGUMENT_COUNT",
    /// Una posición de algo que no las tiene, o un índice que nunca es válido.
    Indexing = "CLRS_INVALID_INDEXING",

    /// Una estructura declarada dos veces.
    DuplicateStructure = "CLRS_DUPLICATE_STRUCTURE",
    /// Una estructura con el nombre de otra cosa, o al revés.
    StructureName = "CLRS_STRUCTURE_NAME",
    /// Una estructura que no existe.
    UndefinedStructure = "CLRS_UNDEFINED_STRUCTURE",
    /// Un campo repetido.
    DuplicateField = "CLRS_DUPLICATE_FIELD",
    /// El tipo de un campo.
    FieldType = "CLRS_FIELD_TYPE",
    /// Un campo que ninguna estructura tiene.
    UnknownField = "CLRS_UNKNOWN_FIELD",
    /// Un campo de algo que no los tiene.
    InvalidField = "CLRS_INVALID_FIELD",
    /// Una función que pide un campo.
    FieldExpected = "CLRS_FIELD_EXPECTED",
    /// Un método donde no puede estar.
    InvalidMethod = "CLRS_INVALID_METHOD",
    /// Un método declarado dos veces.
    DuplicateMethod = "CLRS_DUPLICATE_METHOD",
    /// Un método que ninguna estructura tiene.
    UnknownMethod = "CLRS_UNKNOWN_METHOD",
    /// Un método sin sus paréntesis.
    MethodNotCalled = "CLRS_METHOD_NOT_CALLED",
    /// `este` donde no puede estar.
    Receiver = "CLRS_INVALID_RECEIVER",

    /// Una función que pide un tipo.
    TypeExpected = "CLRS_TYPE_EXPECTED",
    /// Un tipo donde va un valor.
    TypeMisused = "CLRS_TYPE_MISUSED",
    /// `*` de algo que no es un puntero.
    PointerExpected = "CLRS_POINTER_EXPECTED",
    /// Una función que pide una posición.
    PlaceExpected = "CLRS_PLACE_EXPECTED",
    /// Una función que pide un bloque con dueño.
    OwnerExpected = "CLRS_OWNER_EXPECTED",

    /// Una función gráfica usada como un valor.
    GuiFunctionValue = "CLRS_GUI_FUNCTION_REFERENCE_NOT_ALLOWED",
    /// El identificador de un componente.
    GuiIdentifier = "CLRS_GUI_INVALID_ID",
    /// Un dato de una función gráfica.
    GuiArgument = "CLRS_GUI_INVALID_ARGUMENT",
    /// El nombre de un tema.
    GuiThemeName = "CLRS_GUI_INVALID_THEME_NAME",
    /// Claro, oscuro o el del sistema.
    GuiThemeMode = "CLRS_GUI_INVALID_THEME_MODE",
    /// Lo que atiende un evento no es una función.
    GuiCallback = "CLRS_GUI_INVALID_CALLBACK",
    /// La función de un evento recibe más de lo que el evento da.
    GuiCallbackParameters = "CLRS_GUI_CALLBACK_PARAMETERS",
    /// La función de un evento inmediato puede tener que esperar.
    GuiCallbackWaits = "CLRS_GUI_CALLBACK_REQUIRES_SYNC",
}

/// Un error. El programa no se puede ejecutar.
#[derive(Debug, Clone, PartialEq)]
pub struct Error {
    /// Qué falló.
    pub code: Code,
    /// La explicación para quien escribe el programa. Con varios detalles, los resume.
    pub message: String,
    /// El lugar que se señala, si hay uno.
    pub location: Option<Location>,
    /// Cada problema por separado. Vacío si no hay un lugar concreto.
    pub details: Vec<Detail>,
}

/// Uno de los problemas de un error.
#[derive(Debug, Clone, PartialEq)]
pub struct Detail {
    /// Qué ocurre y, si se puede, cómo se arregla.
    pub message: String,
    /// Dónde ocurre.
    pub location: Location,
    /// Lo que hace falta para corregirlo desde el editor.
    pub data: Option<Data>,
    /// Los errores de un archivo incluido, en su lugar.
    pub related: Vec<Related>,
}

/// Un problema que está en otro archivo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Related {
    /// Qué ocurre.
    pub message: String,
    /// Dónde ocurre, si hay un lugar concreto.
    pub location: Option<Location>,
}

/// Lo que se sabe de un problema, aparte de su mensaje.
#[derive(Debug, Clone, PartialEq)]
pub enum Data {
    /// Falta crear un arreglo.
    ArrayNotCreated {
        /// La variable.
        name: String,
    },
    /// Falla `nombre[índice]`.
    Indexing {
        /// La variable.
        name: String,
        /// Si falla el índice, y no lo que tiene la variable.
        is_index: bool,
    },
    /// Falta incluir una biblioteca.
    MissingLibrary {
        /// Lo que se usó de ella.
        name: String,
        /// Cuál es.
        library: Library,
    },
    /// Hay un nombre parecido.
    SimilarName {
        /// El que probablemente se quiso escribir.
        similar: String,
    },
    /// Una variable se usa antes de asignarle un valor.
    UsedBeforeAssignment {
        /// La variable.
        name: String,
        /// Si fuera de la función hay otra que se llama igual.
        hides_outer: bool,
    },
    /// Una variable se usa fuera de su bloque.
    OutOfScope {
        /// La variable.
        name: String,
        /// Si es la de un ciclo `para`.
        is_loop_variable: bool,
    },
    /// El paso de un ciclo es cero o negativo.
    StepNotPositive {
        /// El paso escrito.
        value: f64,
        /// Si el ciclo baja.
        is_descending: bool,
    },
    /// El paso de un ciclo no es un número.
    StepNotNumber {
        /// Lo que es.
        kind: ValueKind,
        /// Si el ciclo baja.
        is_descending: bool,
    },
    /// La ruta de un `incluir` está mal escrita.
    IncludePath {
        /// Lo que se escribió.
        path: String,
        /// Qué tiene mal.
        problem: PathProblem,
    },
    /// Una biblioteca se incluye dos veces.
    RepeatedLibrary {
        /// Cuál.
        library: Library,
        /// La línea de la primera.
        first_line: u32,
    },
    /// Un archivo se incluye dos veces.
    RepeatedFile {
        /// Lo que se escribió.
        path: String,
        /// La ruta completa.
        file: String,
        /// La línea de la primera.
        first_line: u32,
    },
    /// Un archivo no existe.
    FileNotFound {
        /// Lo que se escribió.
        path: String,
        /// La ruta completa que se buscó.
        file: String,
    },
    /// Un archivo no se puede leer.
    UnreadableFile {
        /// Lo que se escribió.
        path: String,
        /// La ruta completa.
        file: String,
    },
    /// Un archivo se incluye a sí mismo.
    IncludeCycle {
        /// Lo que se escribió.
        path: String,
        /// Los archivos por los que pasa, hasta volver al primero.
        cycle: Vec<FileId>,
    },
    /// Un archivo incluido tiene errores.
    IncludedFile {
        /// Lo que se escribió.
        path: String,
        /// El archivo, si se encontró.
        file: Option<FileId>,
        /// Los códigos de sus errores.
        codes: Vec<Code>,
    },
    /// Dos archivos declaran el mismo nombre.
    Collision {
        /// El nombre.
        name: String,
        /// Lo que se carga primero.
        earlier: Declared,
        /// Lo que choca con ello.
        later: Declared,
    },
}

/// Lo que declara un nombre en un archivo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Declared {
    /// El archivo.
    pub file: FileId,
    /// Qué es.
    pub kind: DeclaredKind,
}

/// Lo que puede llamarse con un nombre.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(missing_docs, reason = "cada uno se llama como lo que es")]
pub enum DeclaredKind {
    Variable,
    Function,
    Parameter,
    Structure,
}

impl Error {
    /// Un error con un solo problema, que tiene el mismo mensaje.
    pub(crate) fn new(code: Code, message: impl Into<String>, location: Location) -> Self {
        let message = message.into();

        Self {
            code,
            location: Some(location),
            details: vec![Detail::new(message.clone(), location)],
            message,
        }
    }

    /// Un error con uno o varios problemas, cada uno en su línea del mensaje.
    pub(crate) fn several(code: Code, details: Vec<Detail>) -> Self {
        let messages: Vec<_> = details
            .iter()
            .map(|detail| detail.message.as_str())
            .collect();

        Self {
            code,
            message: messages.join("\n"),
            location: details.first().map(|detail| detail.location),
            details,
        }
    }

    /// Un error que no está en ningún lugar concreto.
    pub(crate) fn without_place(code: Code, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            location: None,
            details: Vec::new(),
        }
    }

    /// El mismo, con datos para corregirlo.
    pub(crate) fn with_data(mut self, data: impl Into<Option<Data>>) -> Self {
        if let Some(detail) = self.details.first_mut() {
            detail.data = data.into();
        }
        self
    }
}

impl Detail {
    pub(crate) const fn new(message: String, location: Location) -> Self {
        Self {
            message,
            location,
            data: None,
            related: Vec::new(),
        }
    }
}
