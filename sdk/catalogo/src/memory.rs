//! `clrs.lib.mem`: memoria dinámica, propiedad y estructuras.

use crate::functions::Accepts::{Type as NamedType, TypeOrValue};
use crate::functions::{Function, Returns, any, function, parameter};
use crate::numbers::{grouped_text, number_text};
use crate::standard::FLOOR;
use crate::values::Kind;

macro_rules! names {
    ($($(#[$note:meta])* $constant:ident = $name:literal,)*) => {
        $($(#[$note])* pub const $constant: &str = $name;)*
    };
}

names! {
    /// Reserva un bloque.
    RESERVE = "Reservar",
    /// Reserva un bloque lleno de ceros.
    RESERVE_ZEROED = "ReservarEnCero",
    /// Reserva un bloque en una dirección múltiplo de un número.
    RESERVE_ALIGNED = "ReservarAlineado",
    /// Reserva un bloque con un dueño, que se libera solo.
    RESERVE_OWNED = "ReservarConPropiedad",
    /// Cambia el tamaño de un bloque.
    RESIZE = "Redimensionar",
    /// Libera un bloque.
    RELEASE = "Liberar",
    /// Los bytes de un tipo o de un bloque.
    SIZE = "Tamano",
    /// Copia elementos.
    COPY = "CopiarMemoria",
    /// Copia elementos aunque las dos zonas se pisen.
    MOVE = "MoverMemoria",
    /// Pone el mismo valor en varios elementos.
    FILL = "RellenarMemoria",
    /// Compara elementos.
    COMPARE = "CompararMemoria",
    /// Busca un valor entre unos elementos.
    FIND = "BuscarEnMemoria",
    /// Crea otro bloque con lo mismo.
    CLONE = "Clonar",
    /// Los bytes pedidos y sin liberar.
    IN_USE = "MemoriaEnUso",
    /// El máximo de bytes que se llegó a usar.
    PEAK = "PicoMemoria",
    /// Reserva un bloque que puede tener varios dueños.
    RESERVE_SHARED = "ReservarCompartido",
    /// Da la dirección de una posición.
    ADDRESS = "Direccion",
    /// De qué número debe ser múltiplo la dirección de un tipo.
    ALIGNMENT = "Alineacion",
    /// En qué byte de su estructura empieza un campo.
    OFFSET = "Desplazamiento",
    /// Pasa la propiedad de un bloque.
    TRANSFER = "Transferir",
    /// Presta un bloque para leerlo.
    LEND = "Prestar",
    /// Presta un bloque para cambiarlo.
    LEND_MUTABLE = "PrestarMutable",
    /// Termina un préstamo.
    END_LOAN = "FinalizarPrestamo",
    /// Añade un dueño a un bloque compartido.
    SHARE = "Compartir",
    /// Cuántos dueños tiene un bloque compartido.
    COUNT_OWNERS = "ContarReferencias",
    /// Apunta a un bloque compartido sin ser su dueño.
    WEAKEN = "ReferenciaDebil",
    /// Si todavía existe el bloque de una referencia débil.
    IS_ALIVE = "EstaVigente",
}

pub(crate) const FUNCTIONS: &[Function] = &[
    function(
        RESERVE,
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(
        RESERVE_ZEROED,
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(
        RESERVE_ALIGNED,
        &[
            parameter("tipo", NamedType),
            any("cantidad"),
            any("alineacion"),
        ],
        Returns::Pointer,
    ),
    function(RESIZE, &[any("bloque"), any("cantidad")], Returns::Pointer),
    function(RELEASE, &[any("bloque")], Returns::Nothing),
    function(ADDRESS, &[any("posicion")], Returns::Pointer),
    function(SIZE, &[parameter("algo", TypeOrValue)], Returns::Number),
    function(ALIGNMENT, &[parameter("tipo", NamedType)], Returns::Number),
    function(OFFSET, &[any("campo")], Returns::Number),
    function(
        COPY,
        &[any("destino"), any("origen"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        MOVE,
        &[any("destino"), any("origen"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        FILL,
        &[any("destino"), any("valor"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        COMPARE,
        &[any("a"), any("b"), any("cantidad")],
        Returns::Number,
    ),
    function(
        FIND,
        &[any("origen"), any("valor"), any("cantidad")],
        Returns::Pointer,
    ),
    function(
        RESERVE_OWNED,
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(TRANSFER, &[any("bloque")], Returns::Pointer),
    function(CLONE, &[any("bloque")], Returns::Pointer),
    function(LEND, &[any("bloque")], Returns::Pointer),
    function(LEND_MUTABLE, &[any("bloque")], Returns::Pointer),
    function(END_LOAN, &[any("prestamo")], Returns::Nothing),
    function(
        RESERVE_SHARED,
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(SHARE, &[any("bloque")], Returns::Pointer),
    function(COUNT_OWNERS, &[any("bloque")], Returns::Number),
    function(WEAKEN, &[any("bloque")], Returns::Pointer),
    function(IS_ALIVE, &[any("referencia")], Returns::Boolean),
    function(IN_USE, &[], Returns::Number),
    function(PEAK, &[], Returns::Number),
];

/// El tipo de un campo o de los elementos de un bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[allow(missing_docs, reason = "cada uno se llama como en CLRS")]
pub enum Type {
    Integer8,
    Integer16,
    Integer32,
    Natural8,
    Natural16,
    Natural32,
    Real32,
    Real64,
    Boolean,
    Character,
    Pointer,
}

impl Type {
    /// Todos, en el orden en que se presentan.
    pub const ALL: [Self; 11] = [
        Self::Integer8,
        Self::Integer16,
        Self::Integer32,
        Self::Natural8,
        Self::Natural16,
        Self::Natural32,
        Self::Real32,
        Self::Real64,
        Self::Boolean,
        Self::Character,
        Self::Pointer,
    ];

    /// Su nombre en CLRS.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Integer8 => "Entero8",
            Self::Integer16 => "Entero16",
            Self::Integer32 => "Entero32",
            Self::Natural8 => "Natural8",
            Self::Natural16 => "Natural16",
            Self::Natural32 => "Natural32",
            Self::Real32 => "Real32",
            Self::Real64 => "Real64",
            Self::Boolean => "Logico",
            Self::Character => "Caracter",
            Self::Pointer => "Puntero",
        }
    }

    /// Cuántos bytes ocupa. Su dirección es siempre un múltiplo de este número.
    pub const fn size(self) -> u32 {
        match self {
            Self::Integer8 | Self::Natural8 | Self::Boolean => 1,
            Self::Integer16 | Self::Natural16 => 2,
            Self::Integer32 | Self::Natural32 | Self::Real32 | Self::Character => 4,
            Self::Real64 | Self::Pointer => 8,
        }
    }

    /// El menor y el mayor de los enteros que guarda, si guarda enteros.
    const fn range(self) -> Option<(f64, f64)> {
        Some(match self {
            Self::Integer8 => (-128.0, 127.0),
            Self::Integer16 => (-32_768.0, 32_767.0),
            Self::Integer32 => (-2_147_483_648.0, 2_147_483_647.0),
            Self::Natural8 => (0.0, 255.0),
            Self::Natural16 => (0.0, 65_535.0),
            Self::Natural32 => (0.0, 4_294_967_295.0),
            _ => return None,
        })
    }

    /// Por qué no se puede guardar un valor en este tipo. Nada, si cabe.
    pub fn explain(self, value: Given) -> Option<String> {
        let name = self.name();

        if let Some((minimum, maximum)) = self.range() {
            return match value {
                Given::Number(number)
                    if number.fract() == 0.0 && (minimum..=maximum).contains(&number) =>
                {
                    None
                }
                _ => {
                    let hint = match value {
                        Given::Number(number) if number.is_finite() && number.fract() != 0.0 => {
                            format!(" Para quitar los decimales usa «{FLOOR}».")
                        }
                        _ => String::new(),
                    };

                    Some(format!(
                        "«{name}» guarda enteros de {} a {}, y recibió {}.{hint}",
                        grouped_text(minimum),
                        grouped_text(maximum),
                        value.describe()
                    ))
                }
            };
        }

        let expected = match (self, value) {
            (Self::Real64, Given::Number(_))
            | (Self::Boolean, Given::Boolean(_))
            | (Self::Character, Given::Text { characters: 1 })
            | (Self::Pointer, Given::Null | Given::Other(Kind::Pointer)) => return None,
            (Self::Real32, Given::Number(number)) => {
                #[allow(clippy::cast_possible_truncation, reason = "se comprueba si cabe")]
                let fits = !number.is_finite() || (number as f32).is_finite();

                return (!fits).then(|| {
                    format!(
                        "«{name}» guarda números de hasta 3.40e+38, y recibió {}. «{}» admite números mayores.",
                        value.describe(),
                        Self::Real64.name()
                    )
                });
            }
            (Self::Character, Given::Text { characters }) => {
                let received = match characters {
                    0 => "vacía".to_owned(),
                    #[allow(clippy::cast_precision_loss, reason = "ninguna es tan larga")]
                    count => format!("con {}", grouped_text(count as f64)),
                };

                return Some(format!(
                    "«{name}» guarda una sola letra o un solo símbolo, y recibió una cadena {received}."
                ));
            }
            (Self::Boolean, _) => "VERDAD o FALSO",
            (Self::Character, _) => "una letra o un símbolo",
            (Self::Pointer, _) => "un puntero o NULO",
            _ => "números",
        };

        Some(format!(
            "«{name}» guarda {expected}, y recibió {}.",
            value.describe()
        ))
    }

    /// El tipo con ese nombre, si existe.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.name() == name)
    }
}

/// Un valor que se quiere guardar en la memoria.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Given {
    /// `NULO`.
    Null,
    /// `VERDAD` o `FALSO`.
    Boolean(bool),
    /// Un número.
    Number(f64),
    /// Una cadena.
    Text {
        /// Cuántas letras o símbolos tiene.
        characters: usize,
    },
    /// Cualquier otro: de él sólo importa su clase.
    Other(Kind),
}

impl Given {
    /// El valor si dice algo, como 3.5; si no, su clase: «una cadena».
    fn describe(self) -> String {
        match self {
            Self::Null => "NULO".to_owned(),
            Self::Boolean(true) => "VERDAD".to_owned(),
            Self::Boolean(false) => "FALSO".to_owned(),
            Self::Number(number) => number_text(number),
            Self::Text { .. } => Kind::Text.describe().to_owned(),
            Self::Other(kind) => kind.describe().to_owned(),
        }
    }
}

/// Cómo se coloca una estructura en la memoria.
///
/// Sus campos van en el orden en que se escribieron. Cada uno empieza en un múltiplo de lo que mide, y la estructura ocupa
/// un múltiplo del mayor, para que en un bloque con varias todas queden bien colocadas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    /// En qué byte empieza cada campo.
    pub offsets: Vec<u32>,
    /// Cuántos bytes ocupa.
    pub size: u32,
    /// De qué número debe ser múltiplo su dirección.
    pub alignment: u32,
}

impl Layout {
    /// La de una estructura con esos campos.
    pub fn of(fields: impl IntoIterator<Item = Type>) -> Self {
        let mut offsets = Vec::new();
        let mut end = 0_u32;
        let mut alignment = 1;

        for field in fields {
            let offset = end.next_multiple_of(field.size());

            offsets.push(offset);
            end = offset + field.size();
            alignment = alignment.max(field.size());
        }
        Self {
            offsets,
            size: end.next_multiple_of(alignment),
            alignment,
        }
    }
}

/// Si un nombre es el de un tipo de la biblioteca.
pub fn is_type(name: &str) -> bool {
    Type::from_name(name).is_some()
}

#[cfg(test)]
mod tests {
    use super::{Given, Layout, Type};
    use crate::values::Kind;

    #[test]
    fn fields_are_placed_as_in_a_real_computer() {
        let layout = |fields: &[Type]| Layout::of(fields.iter().copied());

        assert_eq!(
            layout(&[Type::Integer32, Type::Pointer]),
            Layout {
                offsets: vec![0, 8],
                size: 16,
                alignment: 8
            }
        );
        assert_eq!(
            layout(&[Type::Integer8, Type::Real64, Type::Boolean, Type::Integer16]),
            Layout {
                offsets: vec![0, 8, 16, 18],
                size: 24,
                alignment: 8
            }
        );
        assert_eq!(layout(&[Type::Integer8]).size, 1);
    }

    #[test]
    fn a_value_that_does_not_fit_is_explained() {
        for (kind, value) in [
            (Type::Integer8, Given::Number(-128.0)),
            (Type::Natural32, Given::Number(4_294_967_295.0)),
            (Type::Real32, Given::Number(f64::INFINITY)),
            (Type::Real64, Given::Number(f64::NAN)),
            (Type::Boolean, Given::Boolean(false)),
            (Type::Character, Given::Text { characters: 1 }),
            (Type::Pointer, Given::Null),
            (Type::Pointer, Given::Other(Kind::Pointer)),
        ] {
            assert_eq!(kind.explain(value), None, "{kind:?} {value:?}");
        }
        for (kind, value, expected) in [
            (
                Type::Integer32,
                Given::Number(3.5),
                "«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3.5. \
                 Para quitar los decimales usa «Piso».",
            ),
            (
                Type::Natural8,
                Given::Number(f64::NAN),
                "«Natural8» guarda enteros de 0 a 255, y recibió NaN.",
            ),
            (
                Type::Real32,
                Given::Number(1e300),
                "«Real32» guarda números de hasta 3.40e+38, y recibió 1e+300. «Real64» admite números mayores.",
            ),
            (
                Type::Boolean,
                Given::Null,
                "«Logico» guarda VERDAD o FALSO, y recibió NULO.",
            ),
            (
                Type::Character,
                Given::Text { characters: 3 },
                "«Caracter» guarda una sola letra o un solo símbolo, y recibió una cadena con 3.",
            ),
            (
                Type::Character,
                Given::Boolean(true),
                "«Caracter» guarda una letra o un símbolo, y recibió VERDAD.",
            ),
            (
                Type::Pointer,
                Given::Text { characters: 1 },
                "«Puntero» guarda un puntero o NULO, y recibió una cadena.",
            ),
            (
                Type::Real64,
                Given::Other(Kind::Array),
                "«Real64» guarda números, y recibió un arreglo.",
            ),
        ] {
            assert_eq!(kind.explain(value).as_deref(), Some(expected));
        }
    }
}
