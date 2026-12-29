//! Un valor de CLRS mientras se ejecuta un programa.

use std::fmt::{self, Debug};

use catalogo::values::Kind;

/// Un valor. Los textos, los arreglos y las funciones creadas al ejecutar están en el almacén: aquí sólo va su número,
/// así que copiar un valor no cuesta nada.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Value {
    /// Una variable que todavía no tiene valor, o una posición de un arreglo a la que no se le dio ninguno.
    Unset,
    /// `NULO`.
    Null,
    /// `VERDAD` o `FALSO`.
    Boolean(bool),
    /// Un número.
    Number(f64),
    /// Una cadena.
    Text(TextRef),
    /// Un arreglo.
    Array(ArrayRef),
    /// Una función del programa.
    Function(u32),
    /// Una función de biblioteca.
    Library(u32),
    /// Una función del programa con las variables que toma de la que la contiene.
    Closure(ClosureRef),
    /// La caja de una variable que comparten varias funciones. El programa nunca la ve.
    Cell(CellRef),
}

macro_rules! references {
    ($($(#[$note:meta])* $name:ident,)*) => {
        $($(#[$note])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        pub struct $name(pub(crate) u32);)*
    };
}

references! {
    /// Un texto del almacén.
    TextRef,
    /// Un arreglo del almacén.
    ArrayRef,
    /// Una función del almacén.
    ClosureRef,
    /// Una caja del almacén.
    CellRef,
}

impl Value {
    /// Su clase, como se nombra en un mensaje.
    pub(crate) const fn kind(self) -> Kind {
        match self {
            Self::Unset | Self::Null | Self::Cell(_) => Kind::Null,
            Self::Boolean(_) => Kind::Boolean,
            Self::Number(_) => Kind::Number,
            Self::Text(_) => Kind::Text,
            Self::Array(_) => Kind::Array,
            Self::Function(_) | Self::Library(_) | Self::Closure(_) => Kind::Function,
        }
    }

    /// Si está en el almacén.
    pub(crate) const fn is_stored(self) -> bool {
        matches!(
            self,
            Self::Text(_) | Self::Array(_) | Self::Closure(_) | Self::Cell(_)
        )
    }

    /// Lo que lee un programa: una posición sin valor es NULO.
    pub(crate) const fn or_null(self) -> Self {
        match self {
            Self::Unset => Self::Null,
            value => value,
        }
    }
}

/// Un valor en ocho bytes, como está en los registros y en los arreglos.
///
/// Un número son sus propios bits. Lo demás usa los que ningún número tiene: dieciséis bits con la clase y, en los
/// otros, cuál es. Así se copia de una vez y se sabe si es un número con una sola comparación.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Packed(u64);

impl Debug for Packed {
    fn fmt(&self, text: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.value().fmt(text)
    }
}

impl Packed {
    /// Desde aquí no es un número. El que sale de una operación imposible, como `0 / 0`, queda por debajo.
    const FIRST_TAG: u64 = 0xfff9;

    const SPECIAL: u64 = Self::FIRST_TAG;
    const TEXT: u64 = 0xfffa;
    const ARRAY: u64 = 0xfffb;
    const FUNCTION: u64 = 0xfffc;
    const CLOSURE: u64 = 0xfffd;
    const CELL: u64 = 0xfffe;
    const LIBRARY: u64 = 0xffff;

    pub const UNSET: Self = Self::tagged(Self::SPECIAL, 0);
    pub const NULL: Self = Self::tagged(Self::SPECIAL, 1);
    pub const FALSE: Self = Self::tagged(Self::SPECIAL, 2);
    pub const TRUE: Self = Self::tagged(Self::SPECIAL, 3);

    const fn tagged(tag: u64, content: u32) -> Self {
        Self(tag << 48 | content as u64)
    }

    #[inline]
    pub const fn number(number: f64) -> Self {
        Self(number.to_bits())
    }

    #[inline]
    pub const fn boolean(value: bool) -> Self {
        if value { Self::TRUE } else { Self::FALSE }
    }

    /// El número, si lo es.
    #[inline]
    pub const fn as_number(self) -> Option<f64> {
        if self.0 < Self::FIRST_TAG << 48 {
            Some(f64::from_bits(self.0))
        } else {
            None
        }
    }

    /// El arreglo, si lo es.
    #[inline]
    pub const fn as_array(self) -> Option<ArrayRef> {
        if self.0 >> 48 == Self::ARRAY {
            Some(ArrayRef(self.content()))
        } else {
            None
        }
    }

    /// Lo que lee un programa: una posición sin valor es NULO.
    #[inline]
    pub const fn or_null(self) -> Self {
        if self.0 == Self::UNSET.0 {
            Self::NULL
        } else {
            self
        }
    }

    #[allow(clippy::cast_possible_truncation, reason = "son los últimos 32 bits")]
    const fn content(self) -> u32 {
        self.0 as u32
    }

    pub const fn value(self) -> Value {
        match self.0 >> 48 {
            Self::SPECIAL => match self.content() {
                0 => Value::Unset,
                1 => Value::Null,
                2 => Value::Boolean(false),
                _ => Value::Boolean(true),
            },
            Self::TEXT => Value::Text(TextRef(self.content())),
            Self::ARRAY => Value::Array(ArrayRef(self.content())),
            Self::FUNCTION => Value::Function(self.content()),
            Self::LIBRARY => Value::Library(self.content()),
            Self::CLOSURE => Value::Closure(ClosureRef(self.content())),
            Self::CELL => Value::Cell(CellRef(self.content())),
            _ => Value::Number(f64::from_bits(self.0)),
        }
    }
}

impl From<f64> for Packed {
    #[inline]
    fn from(number: f64) -> Self {
        Self::number(number)
    }
}

impl From<Value> for Packed {
    #[inline]
    fn from(value: Value) -> Self {
        match value {
            Value::Unset => Self::UNSET,
            Value::Null => Self::NULL,
            Value::Boolean(value) => Self::boolean(value),
            Value::Number(number) => Self::number(number),
            Value::Text(TextRef(id)) => Self::tagged(Self::TEXT, id),
            Value::Array(ArrayRef(id)) => Self::tagged(Self::ARRAY, id),
            Value::Function(id) => Self::tagged(Self::FUNCTION, id),
            Value::Library(id) => Self::tagged(Self::LIBRARY, id),
            Value::Closure(ClosureRef(id)) => Self::tagged(Self::CLOSURE, id),
            Value::Cell(CellRef(id)) => Self::tagged(Self::CELL, id),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ArrayRef, CellRef, ClosureRef, Packed, TextRef, Value};

    #[test]
    fn a_value_is_the_same_after_packing_it() {
        for value in [
            Value::Unset,
            Value::Null,
            Value::Boolean(false),
            Value::Boolean(true),
            Value::Number(0.0),
            Value::Number(-1.5),
            Value::Number(f64::MAX),
            Value::Number(f64::INFINITY),
            Value::Number(f64::NEG_INFINITY),
            Value::Text(TextRef(u32::MAX)),
            Value::Array(ArrayRef(7)),
            Value::Function(0),
            Value::Library(58),
            Value::Closure(ClosureRef(1)),
            Value::Cell(CellRef(2)),
        ] {
            let packed = Packed::from(value);

            assert_eq!(packed.value(), value);
            assert_eq!(
                packed.as_number().is_some(),
                matches!(value, Value::Number(_))
            );
        }
    }

    #[test]
    fn an_impossible_operation_is_still_a_number() {
        let zero = std::hint::black_box(0.0);

        for number in [
            zero / zero,
            -(zero / zero),
            f64::NAN,
            -f64::NAN,
            f64::INFINITY - f64::INFINITY,
        ] {
            assert!(Packed::number(number).as_number().is_some_and(f64::is_nan));
        }
    }
}
