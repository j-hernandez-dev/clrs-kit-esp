//! Las opciones de las propiedades que sólo admiten unas cuantas.

/// Una opción, por el nombre que tiene en CLRS.
pub(super) trait Choice: Sized {
    fn from_name(name: &str) -> Option<Self>;
    fn name(self) -> &'static str;
}

/// Declara unas opciones con el nombre que tienen en CLRS.
macro_rules! choices {
    ($($(#[$note:meta])* $kind:ident { $($(#[$inner:meta])* $option:ident = $name:literal,)* })*) => {
        $(
            $(#[$note])*
            #[derive(Debug, Clone, Copy, PartialEq, Eq)]
            #[allow(missing_docs, reason = "cada una se llama como en CLRS")]
            pub enum $kind {
                $($(#[$inner])* $option,)*
            }

            impl Choice for $kind {
                fn from_name(name: &str) -> Option<Self> {
                    match name {
                        $($name => Some(Self::$option),)*
                        _ => None,
                    }
                }

                fn name(self) -> &'static str {
                    match self {
                        $(Self::$option => $name,)*
                    }
                }
            }
        )*
    };
}

choices! {
    /// Hacia dónde se extiende algo.
    Orientation {
        Horizontal = "horizontal",
        Vertical = "vertical",
    }

    /// Dónde se coloca un componente si le sobra espacio.
    Align {
        Start = "inicio",
        Center = "centro",
        End = "fin",
        Fill = "rellenar",
    }

    /// Cómo se alinean las líneas de un texto.
    Justification {
        Left = "izquierda",
        Right = "derecha",
        Center = "centro",
        Fill = "rellenar",
    }

    /// Por dónde salta de línea un texto.
    Wrap {
        None = "ninguno",
        Character = "caracter",
        Word = "palabra",
        WordOrCharacter = "palabra_caracter",
    }

    /// Por dónde se recorta un texto que no cabe.
    Ellipsis {
        None = "ninguno",
        Start = "inicio",
        Middle = "medio",
        End = "fin",
    }

    /// Un lado.
    Side {
        Left = "izquierda",
        Right = "derecha",
        Top = "arriba",
        Bottom = "abajo",
    }

    /// Cuántas filas se pueden elegir.
    SelectionMode {
        None = "ninguno",
        Single = "unica",
        /// Como `unica`, pero la persona no puede dejarla vacía.
        Browse = "explorar",
        Multiple = "multiple",
    }

    /// Cuándo se ve una barra de desplazamiento.
    ScrollPolicy {
        Automatic = "automatico",
        Always = "siempre",
        Never = "nunca",
    }

    /// En qué esquina va una insignia.
    BadgePlace {
        Start = "inicio",
        End = "fin",
    }

    /// Cómo está el valor de un medidor.
    Level {
        Normal = "normal",
        Attention = "atencion",
        Critical = "critico",
    }

    /// La forma del puntero.
    Cursor {
        Normal = "normal",
        Pointer = "puntero",
        Text = "texto",
        Wait = "espera",
        Cross = "cruz",
        Move = "mover",
        Forbidden = "prohibido",
    }

    /// Los colores de las ventanas.
    Theme {
        /// Los que tenga el sistema.
        System = "sistema",
        Light = "claro",
        Dark = "oscuro",
    }
}

#[cfg(test)]
mod tests {
    use catalogo::gui;

    use super::*;

    #[test]
    fn every_option_of_the_catalogue_exists() {
        macro_rules! check {
            ($($kind:ident: $names:expr;)*) => {
                $(for name in $names {
                    assert_eq!($kind::from_name(name).map($kind::name), Some(*name));
                })*
            };
        }
        check! {
            Orientation: gui::ORIENTATION;
            Align: gui::ALIGNMENT;
            Justification: gui::JUSTIFICATION;
            Wrap: gui::WRAP;
            Ellipsis: gui::ELLIPSIS;
            Side: gui::SIDE;
            SelectionMode: gui::SELECTION_MODE;
            ScrollPolicy: gui::SCROLL_POLICY;
            BadgePlace: gui::BADGE_PLACE;
            Level: gui::LEVEL;
            Cursor: gui::CURSOR;
            Theme: gui::THEMES;
        }
    }
}
