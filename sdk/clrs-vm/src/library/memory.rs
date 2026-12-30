//! Las funciones de `clrs.lib.mem`.
//!
//! Aquí se comprueba qué clase de valor recibe cada una. Lo que hacen está en [`crate::memory`].

use std::cmp::Ordering;

use catalogo::memory::{
    ADDRESS, ALIGNMENT, OFFSET, RELEASE, RESERVE, RESERVE_ALIGNED, RESERVE_OWNED, RESERVE_SHARED,
    RESERVE_ZEROED, RESIZE, SIZE, TRANSFER, Type,
};

use super::{Answer, Context, Native, native};
use crate::memory::{Pointer, Request};
use crate::show::value_text;
use crate::value::{Packed, Value};

/// En qué orden de direcciones empieza un bloque, si no se pide otra cosa.
const NORMAL_ALIGNMENT: f64 = 16.0;

/// Las funciones que hay, en el orden del catálogo.
pub(super) const FUNCTIONS: [Native; 27] = [
    native(RESERVE, &[], |context, arguments| {
        reserve(context, arguments, RESERVE, Kind::Manual)
    }),
    native(RESERVE_ZEROED, &[], |context, arguments| {
        reserve(context, arguments, RESERVE_ZEROED, Kind::Zeroed)
    }),
    native(RESERVE_ALIGNED, &[], reserve_aligned),
    native(RESIZE, &[], |context, arguments| {
        let pointer = context
            .heap
            .memory
            .require_pointer(arguments[0].value(), RESIZE)?;
        let resized = context
            .heap
            .memory
            .resize(&pointer, arguments[1], context.line)?;

        Ok(context.pointer_or_null(resized))
    }),
    native(RELEASE, &[], |context, arguments| {
        let value = arguments[0].or_null().value();

        if value != Value::Null {
            let pointer = context.heap.memory.require_pointer(value, RELEASE)?;

            context.heap.memory.release(&pointer, context.line)?;
        }
        Ok(Value::Null)
    }),
    // El compilador resuelve sus llamadas: aquí sólo llega si se guarda en una variable.
    native(ADDRESS, &[], |_, _| {
        Err(format!(
            "«{ADDRESS}» necesita una posición de un bloque, como en «{ADDRESS}(datos[0])»."
        ))
    }),
    native(SIZE, &[], size),
    native(ALIGNMENT, &[], |context, arguments| {
        let kind = require_type(arguments[0], ALIGNMENT)?;

        Ok(Value::Number(f64::from(
            context.heap.memory.measure_type(kind).1,
        )))
    }),
    native(OFFSET, &[], |_, _| {
        Err(format!(
            "«{OFFSET}» necesita una estructura y uno de sus campos, como en «{OFFSET}(Nodo.clave)»."
        ))
    }),
    native(catalogo::memory::COPY, &[], |context, arguments| {
        copy(context, arguments, false)
    }),
    native(catalogo::memory::MOVE, &[], |context, arguments| {
        copy(context, arguments, true)
    }),
    native(catalogo::memory::FILL, &[], |context, arguments| {
        context
            .heap
            .fill_zone(arguments[0].value(), arguments[1], arguments[2])?;
        Ok(Value::Null)
    }),
    native(catalogo::memory::COMPARE, &[], |context, arguments| {
        let order = context.heap.memory.compare_zones(
            arguments[0].value(),
            arguments[1].value(),
            arguments[2],
        )?;

        Ok(Value::Number(match order {
            Ordering::Less => -1.0,
            Ordering::Equal => 0.0,
            Ordering::Greater => 1.0,
        }))
    }),
    native(catalogo::memory::FIND, &[], |context, arguments| {
        let found = context
            .heap
            .find_in_zone(arguments[0].value(), arguments[1], arguments[2])?;

        Ok(context.pointer_or_null(found))
    }),
    native(RESERVE_OWNED, &[], |context, arguments| {
        reserve(context, arguments, RESERVE_OWNED, Kind::Owned)
    }),
    native(TRANSFER, &[], |_, _| {
        Err(format!(
            "«{TRANSFER}» necesita la variable, el campo o la posición que tiene el bloque, \
             como en «{TRANSFER}(datos)»."
        ))
    }),
    native(catalogo::memory::CLONE, &[], |context, arguments| {
        context.with_block(arguments, |context, value| {
            context.heap.memory.clone_block(value, context.line)
        })
    }),
    native(catalogo::memory::LEND, &[], |context, arguments| {
        lend(context, arguments, false)
    }),
    native(catalogo::memory::LEND_MUTABLE, &[], |context, arguments| {
        lend(context, arguments, true)
    }),
    native(catalogo::memory::END_LOAN, &[], |context, arguments| {
        context
            .heap
            .memory
            .finish_loan(arguments[0].value(), context.line)?;
        Ok(Value::Null)
    }),
    native(RESERVE_SHARED, &[], |context, arguments| {
        reserve(context, arguments, RESERVE_SHARED, Kind::Shared)
    }),
    native(catalogo::memory::SHARE, &[], |context, arguments| {
        context.with_block(arguments, |context, value| context.heap.memory.share(value))
    }),
    native(catalogo::memory::COUNT_OWNERS, &[], |context, arguments| {
        let owners = context.heap.memory.count_owners(arguments[0].value())?;

        Ok(Value::Number(f64::from(owners)))
    }),
    native(catalogo::memory::WEAKEN, &[], |context, arguments| {
        context.with_block(arguments, |context, value| {
            context.heap.memory.weaken(value)
        })
    }),
    native(catalogo::memory::IS_ALIVE, &[], |context, arguments| {
        context
            .heap
            .memory
            .is_valid(arguments[0].value())
            .map(Value::Boolean)
    }),
    native(catalogo::memory::IN_USE, &[], |context, _| {
        Ok(Value::Number(f64::from(context.heap.memory.in_use())))
    }),
    native(catalogo::memory::PEAK, &[], |context, _| {
        Ok(Value::Number(f64::from(context.heap.memory.peak())))
    }),
];

/// De qué clase es un bloque.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Manual,
    Zeroed,
    Owned,
    Shared,
}

impl Context<'_, '_> {
    fn pointer_or_null(&mut self, pointer: Option<Pointer>) -> Value {
        pointer.map_or(Value::Null, |pointer| {
            self.heap.memory.pointer_value(pointer)
        })
    }

    /// Lo que hace una función con un bloque. Con NULO no hace nada, y lo devuelve.
    fn with_block(
        &mut self,
        arguments: &[Packed],
        run: impl FnOnce(&mut Self, Value) -> Result<Pointer, String>,
    ) -> Answer {
        match arguments[0].or_null().value() {
            Value::Null => Ok(Value::Null),
            value => {
                let pointer = run(self, value)?;

                Ok(self.heap.memory.pointer_value(pointer))
            }
        }
    }
}

/// El número de un tipo.
fn require_type(value: Packed, name: &str) -> Result<u16, String> {
    match value.value() {
        Value::Type(kind) => Ok(kind),
        other => Err(format!(
            "«{name}» necesita un tipo, como {}, y recibió {}.",
            Type::Integer32.name(),
            other.kind().describe()
        )),
    }
}

/// La cantidad puede faltar, y es uno; pero no puede ser NULO.
fn reserve(context: &mut Context<'_, '_>, arguments: &[Packed], name: &str, kind: Kind) -> Answer {
    let number = require_type(arguments[0], name)?;
    let count = arguments.get(1).copied().unwrap_or(Packed::number(1.0));
    let count = context.heap.memory.require_count(count, name)?;
    let pointer = context.heap.memory.reserve(&Request {
        kind: number,
        count,
        is_zeroed: kind == Kind::Zeroed,
        alignment: NORMAL_ALIGNMENT,
        is_owned: matches!(kind, Kind::Owned | Kind::Shared),
        is_shared: kind == Kind::Shared,
        name,
        line: context.line,
    })?;

    Ok(context.pointer_or_null(pointer))
}

fn reserve_aligned(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let kind = require_type(arguments[0], RESERVE_ALIGNED)?;
    let count = context
        .heap
        .memory
        .require_count(arguments[1], RESERVE_ALIGNED)?;
    let Some(alignment) = arguments[2]
        .as_number()
        .filter(|&number| number >= 1.0 && is_power_of_two(number))
    else {
        return Err(format!(
            "La alineación debe ser una potencia de dos, como 16 o 64, y es {}.",
            value_text(context.heap, context.program, arguments[2].value())
        ));
    };
    let pointer = context.heap.memory.reserve(&Request {
        kind,
        count,
        is_zeroed: false,
        alignment,
        is_owned: false,
        is_shared: false,
        name: RESERVE_ALIGNED,
        line: context.line,
    })?;

    Ok(context.pointer_or_null(pointer))
}

/// Un número es una potencia de dos si todas sus cifras binarias, menos la primera, son cero.
fn is_power_of_two(number: f64) -> bool {
    number.is_finite() && number.to_bits() << 12 == 0
}

fn size(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let value = arguments[0].value();
    let size = match value {
        Value::Type(kind) => context.heap.memory.measure_type(kind).0,
        _ => match context.heap.memory.view(value) {
            Some(pointer) => context.heap.memory.size_of(&pointer, SIZE)?,
            None => {
                return Err(format!(
                    "«{SIZE}» necesita un tipo o un puntero, y recibió {}.",
                    value.kind().describe()
                ));
            }
        },
    };

    Ok(Value::Number(f64::from(size)))
}

fn copy(context: &mut Context<'_, '_>, arguments: &[Packed], allows_overlap: bool) -> Answer {
    context.heap.memory.copy_zone(
        arguments[0].value(),
        arguments[1].value(),
        arguments[2],
        allows_overlap,
    )?;
    Ok(Value::Null)
}

fn lend(context: &mut Context<'_, '_>, arguments: &[Packed], is_mutable: bool) -> Answer {
    let value = arguments[0].or_null().value();

    if value == Value::Null {
        return Ok(Value::Null);
    }

    let name = if is_mutable {
        catalogo::memory::LEND_MUTABLE
    } else {
        catalogo::memory::LEND
    };
    let pointer = context.heap.memory.require_pointer(value, name)?;

    context.heap.memory.lend(&pointer, is_mutable, context.line)
}

#[cfg(test)]
mod tests {
    use catalogo::Library;

    use super::{FUNCTIONS, is_power_of_two};

    #[test]
    fn every_function_of_the_catalogue_exists() {
        let names: Vec<_> = Library::Memory
            .functions()
            .iter()
            .map(|function| function.name)
            .collect();

        assert_eq!(FUNCTIONS.each_ref().map(|function| function.name), *names);
    }

    #[test]
    fn only_some_numbers_are_powers_of_two() {
        for number in [1.0, 2.0, 16.0, 1024.0, 4_503_599_627_370_496.0] {
            assert!(is_power_of_two(number), "{number}");
        }
        for number in [3.0, 48.0, 1.5, f64::NAN, f64::INFINITY] {
            assert!(!is_power_of_two(number), "{number}");
        }
    }
}
