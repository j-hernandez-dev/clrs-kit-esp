//! Los símbolos del lenguaje.

use crate::location::Location;

/// Un símbolo del programa, o uno que se añade para marcar su estructura.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Token {
    /// Qué es.
    pub kind: Kind,
    /// Dónde empieza en el texto, en bytes.
    pub start: usize,
    /// Dónde termina, sin incluirlo.
    pub end: usize,
    /// Lo mismo, en líneas y columnas.
    pub location: Location,
}

impl Token {
    /// Su texto.
    pub fn text<'a>(&self, source: &'a str) -> &'a str {
        &source[self.start..self.end]
    }
}

macro_rules! kinds {
    ($($(#[$note:meta])* $name:ident = $label:literal,)*) => {
        /// La clase de un símbolo.
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        #[allow(missing_docs, reason = "cada una se llama como su símbolo")]
        pub enum Kind {
            $($(#[$note])* $name,)*
        }

        impl Kind {
            /// Cómo se nombra en un mensaje.
            pub const fn label(self) -> &'static str {
                match self {
                    $(Self::$name => $label,)*
                }
            }
        }
    };
}

kinds! {
    If = "si",
    Else = "sino",
    While = "mientras",
    For = "para",
    To = "hasta",
    Downto = "bajahasta",
    By = "paso",
    Include = "incluir",
    Return = "retornar",
    Write = "escribir",
    Read = "leer",
    And = "y",
    Or = "o",
    Not = "no",

    /// Un número con exponente, como `1.5e3`.
    Scientific = "numeroCientifico",
    Number = "numero",
    Text = "cadena",
    True = "VERDAD",
    False = "FALSO",
    Null = "NULO",
    Identifier = "identificador",

    Plus = "+",
    Minus = "-",
    Multiply = "*",
    Divide = "/",
    Power = "^",
    Mod = "%",
    LessOrEqual = "<=",
    GreaterOrEqual = ">=",
    NotEqual = "!=",
    Equal = "==",
    LessThan = "<",
    GreaterThan = ">",
    Assignment = "=",

    LParen = "(",
    RParen = ")",
    LBracket = "[",
    RBracket = "]",
    Comma = ",",
    Colon = ":",
    Semicolon = ";",
    Dot = ".",

    BlockComment = "bloqueComentario",
    /// Un comentario sin su `*/`. Como los dos que siguen, sólo está en la lectura de un texto con errores.
    UnclosedComment = "comentario sin cerrar",
    /// Un `*/` que no cierra nada.
    StrayCommentEnd = "cierre de comentario",
    /// Una cadena sin sus comillas de cierre.
    UnclosedText = "cadena sin cerrar",

    /// Empieza un bloque.
    Indent = "indentación",
    /// Termina un bloque.
    Dedent = "desindentación",
    /// Termina una instrucción o el encabezado de un bloque.
    EndOfLine = "final de línea",
    EndOfFile = "EOF",
}

impl Kind {
    /// La palabra del lenguaje que tiene este texto.
    pub fn keyword(text: &str) -> Option<Self> {
        Some(match text {
            "si" => Self::If,
            "sino" => Self::Else,
            "mientras" => Self::While,
            "para" => Self::For,
            "hasta" => Self::To,
            "bajahasta" => Self::Downto,
            "paso" => Self::By,
            "incluir" => Self::Include,
            "retornar" => Self::Return,
            "escribir" => Self::Write,
            "leer" => Self::Read,
            "y" => Self::And,
            "o" => Self::Or,
            "no" => Self::Not,
            "VERDAD" => Self::True,
            "FALSO" => Self::False,
            "NULO" => Self::Null,
            _ => return None,
        })
    }

    /// Si es una palabra del lenguaje, que no puede usarse como nombre.
    pub const fn is_reserved(self) -> bool {
        matches!(
            self,
            Self::If
                | Self::Else
                | Self::While
                | Self::For
                | Self::To
                | Self::Downto
                | Self::By
                | Self::Include
                | Self::Return
                | Self::Write
                | Self::Read
                | Self::And
                | Self::Or
                | Self::Not
                | Self::True
                | Self::False
                | Self::Null
        )
    }

    /// Si está en el texto del programa y no lo añadió el compilador.
    pub const fn is_written(self) -> bool {
        !self.is_structure() && !matches!(self, Self::EndOfFile)
    }

    /// Si marca dónde termina una línea o cambia la sangría.
    pub const fn is_structure(self) -> bool {
        matches!(self, Self::Indent | Self::Dedent | Self::EndOfLine)
    }

    /// Si compara dos valores.
    pub const fn is_comparison(self) -> bool {
        matches!(
            self,
            Self::Equal
                | Self::NotEqual
                | Self::LessThan
                | Self::GreaterThan
                | Self::LessOrEqual
                | Self::GreaterOrEqual
        )
    }

    /// Si abre un grupo: `(` o `[`.
    pub const fn opens_group(self) -> bool {
        matches!(self, Self::LParen | Self::LBracket)
    }

    /// Si lo cierra.
    pub const fn closes_group(self) -> bool {
        matches!(self, Self::RParen | Self::RBracket)
    }
}
