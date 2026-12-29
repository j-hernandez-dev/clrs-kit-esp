//! `clrs.lib.mem`: memoria dinámica, propiedad y estructuras.

use crate::functions::Accepts::{Type as NamedType, TypeOrValue};
use crate::functions::{Function, Returns, any, function, parameter};

macro_rules! names {
    ($($(#[$note:meta])* $constant:ident = $name:literal,)*) => {
        $($(#[$note])* pub const $constant: &str = $name;)*
    };
}

names! {
    /// Reserva un bloque.
    RESERVE = "Reservar",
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
        "Reservar",
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(
        "ReservarEnCero",
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function(
        "ReservarAlineado",
        &[
            parameter("tipo", NamedType),
            any("cantidad"),
            any("alineacion"),
        ],
        Returns::Pointer,
    ),
    function(
        "Redimensionar",
        &[any("bloque"), any("cantidad")],
        Returns::Pointer,
    ),
    function("Liberar", &[any("bloque")], Returns::Nothing),
    function("Direccion", &[any("posicion")], Returns::Pointer),
    function("Tamano", &[parameter("algo", TypeOrValue)], Returns::Number),
    function(
        "Alineacion",
        &[parameter("tipo", NamedType)],
        Returns::Number,
    ),
    function("Desplazamiento", &[any("campo")], Returns::Number),
    function(
        "CopiarMemoria",
        &[any("destino"), any("origen"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        "MoverMemoria",
        &[any("destino"), any("origen"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        "RellenarMemoria",
        &[any("destino"), any("valor"), any("cantidad")],
        Returns::Nothing,
    ),
    function(
        "CompararMemoria",
        &[any("a"), any("b"), any("cantidad")],
        Returns::Number,
    ),
    function(
        "BuscarEnMemoria",
        &[any("origen"), any("valor"), any("cantidad")],
        Returns::Pointer,
    ),
    function(
        "ReservarConPropiedad",
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function("Transferir", &[any("bloque")], Returns::Pointer),
    function("Clonar", &[any("bloque")], Returns::Pointer),
    function("Prestar", &[any("bloque")], Returns::Pointer),
    function("PrestarMutable", &[any("bloque")], Returns::Pointer),
    function("FinalizarPrestamo", &[any("prestamo")], Returns::Nothing),
    function(
        "ReservarCompartido",
        &[parameter("tipo", NamedType), any("cantidad")],
        Returns::Pointer,
    )
    .with_optional(1),
    function("Compartir", &[any("bloque")], Returns::Pointer),
    function("ContarReferencias", &[any("bloque")], Returns::Number),
    function("ReferenciaDebil", &[any("bloque")], Returns::Pointer),
    function("EstaVigente", &[any("referencia")], Returns::Boolean),
    function("MemoriaEnUso", &[], Returns::Number),
    function("PicoMemoria", &[], Returns::Number),
];

/// El tipo de un campo o de los elementos de un bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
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

    /// El tipo con ese nombre, si existe.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.name() == name)
    }
}

/// Si un nombre es el de un tipo de la biblioteca.
pub fn is_type(name: &str) -> bool {
    Type::from_name(name).is_some()
}
