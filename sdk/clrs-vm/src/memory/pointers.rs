//! Qué es un puntero.
//!
//! Casi todos son sólo un bloque y uno de sus elementos: van en la propia variable, y crearlos no cuesta nada. Los demás
//! recuerdan algo más —un préstamo, un campo, que son dueños de su bloque— y están en el almacén.
//!
//! Un puntero dice de qué bloque es, no en qué dirección está. Por eso se reconoce el que caducó aunque otro bloque ocupe
//! ya el mismo sitio.

use bytecode::Line;

use super::loans::LoanRef;
use crate::value::{BlockRef, Plain, PointerRef};

/// Un puntero, con todo lo que recuerda.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Pointer {
    pub block: BlockRef,
    /// En qué elemento está, contando desde el primero de aquello en lo que se mueve: su bloque o un campo. Puede no
    /// haber ninguno ahí.
    pub index: i64,
    /// Si es una referencia débil.
    pub is_weak: bool,
    /// El préstamo con el que se llega al bloque. Nada, si es del dueño o de la memoria manual.
    pub loan: Option<LoanRef>,
    /// De un dueño de un bloque compartido, quién guarda este puntero. Los demás dueños tienen el suyo.
    pub holder: Holder,
    pub detail: Detail,
    /// Cuál es, si está en el almacén.
    pub own: Option<PointerRef>,
}

/// Quién tiene un bloque.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Holder {
    Nobody,
    Variable,
    Block(BlockRef),
}

/// Lo que distingue a un puntero de uno normal, que está en un elemento de su bloque.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Detail {
    Inside,
    /// Uno de la memoria manual que no está en ningún elemento, como el que queda al terminar un recorrido.
    Outside,
    /// Uno al campo de un elemento, como el que da `Direccion(nodo.campo)`. Se usa como un bloque de un solo elemento, y
    /// caduca con el suyo.
    Field(Field),
    /// Un dueño de un bloque compartido que está guardado en la memoria: en qué dirección.
    Stored(u32),
    /// Dejó de ser dueño, aunque su bloque siga existiendo.
    Left(Ending),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Field {
    /// En qué dirección está.
    pub address: u32,
    /// Qué campo es de la estructura de su bloque.
    pub part: u16,
}

/// Cómo dejó de servir un puntero.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Ending {
    pub cause: Cause,
    /// Dónde, si lo hizo el programa.
    pub line: Option<Line>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Cause {
    /// El programa liberó su bloque.
    Released,
    /// Su bloque se quedó sin dueño.
    Ended,
    /// Su bloque cambió de tamaño.
    Resized,
    /// Pasó la propiedad.
    Moved,
    /// Dejó de ser uno de los dueños de un bloque compartido.
    Left,
}

impl Pointer {
    /// Uno a un elemento de un bloque.
    pub const fn inside(block: BlockRef, index: i64) -> Self {
        Self {
            block,
            index,
            is_weak: false,
            loan: None,
            holder: Holder::Nobody,
            detail: Detail::Inside,
            own: None,
        }
    }

    pub fn with_loan(self, loan: Option<LoanRef>) -> Self {
        Self { loan, ..self }
    }

    /// El campo al que apunta, si es uno.
    pub const fn field(&self) -> Option<Field> {
        match self.detail {
            Detail::Field(field) => Some(field),
            _ => None,
        }
    }
}

impl From<Plain> for Pointer {
    fn from(plain: Plain) -> Self {
        Self::inside(plain.block, i64::from(plain.index))
    }
}

/// Un puntero guardado en la memoria, donde ocupa ocho bytes.
///
/// Los que recuerdan algo más que su bloque, su elemento y si son débiles van aparte, y aquí está en qué posición.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Link {
    Null,
    /// `NULO`, donde había un dueño de un bloque compartido que salió con `Transferir`. Uno que se leyó antes sigue
    /// sirviendo.
    Taken(BlockRef),
    /// A un bloque de la memoria manual, o el dueño de uno que sólo tiene ése.
    Plain(Plain),
    /// Uno de los dueños de un bloque compartido.
    Shared(Plain),
    Weak(Plain),
    Apart(u32),
}

impl Link {
    const NULL: u64 = 0;
    const TAKEN: u64 = 1;
    const PLAIN: u64 = 2;
    const SHARED: u64 = 3;
    const WEAK: u64 = 4;
    const APART: u64 = 5;

    /// La clase va en los cuatro primeros bits, el bloque en los 30 siguientes y el elemento en los demás.
    pub const fn to_bits(self) -> u64 {
        const fn pack(kind: u64, block: u32, index: u32) -> u64 {
            kind | (block as u64) << 4 | (index as u64) << 34
        }

        match self {
            Self::Null => Self::NULL,
            Self::Taken(block) => pack(Self::TAKEN, block.0, 0),
            Self::Plain(plain) => pack(Self::PLAIN, plain.block.0, plain.index),
            Self::Shared(plain) => pack(Self::SHARED, plain.block.0, plain.index),
            Self::Weak(plain) => pack(Self::WEAK, plain.block.0, plain.index),
            Self::Apart(position) => pack(Self::APART, position, 0),
        }
    }

    #[inline]
    #[allow(
        clippy::cast_possible_truncation,
        reason = "cada parte cabe en 30 bits"
    )]
    pub const fn from_bits(bits: u64) -> Self {
        let block = (bits >> 4) as u32 & ((1 << 30) - 1);
        let plain = Plain {
            block: BlockRef(block),
            index: (bits >> 34) as u32,
        };

        match bits & 0xf {
            Self::PLAIN => Self::Plain(plain),
            Self::SHARED => Self::Shared(plain),
            Self::WEAK => Self::Weak(plain),
            Self::APART => Self::Apart(block),
            Self::TAKEN => Self::Taken(plain.block),
            _ => Self::Null,
        }
    }

    pub const fn is_null(self) -> bool {
        matches!(self, Self::Null | Self::Taken(_))
    }

    /// El bloque al que lleva, si no va aparte.
    pub const fn block(self) -> Option<BlockRef> {
        match self {
            Self::Plain(plain) | Self::Shared(plain) | Self::Weak(plain) => Some(plain.block),
            Self::Null | Self::Taken(_) | Self::Apart(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Link;
    use crate::value::{BlockRef, Plain};

    #[test]
    fn a_stored_pointer_is_the_same_when_it_is_read() {
        let plain = Plain {
            block: BlockRef((1 << 26) - 1),
            index: (1 << 30) - 1,
        };

        for link in [
            Link::Null,
            Link::Taken(plain.block),
            Link::Plain(plain),
            Link::Shared(plain),
            Link::Weak(plain),
            Link::Apart((1 << 30) - 1),
        ] {
            assert_eq!(Link::from_bits(link.to_bits()), link);
        }
        // Unos ceros son NULO: así funciona `ReservarEnCero`.
        assert_eq!(Link::Null.to_bits(), 0);
    }
}
