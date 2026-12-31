//! Las funciones que calculan un número a partir de otros.

use std::cmp::Ordering;

use super::order::sort;
use super::{Answer, Context, list};
use crate::value::{ArrayRef, Packed, Value};

/// Al entero más cercano. Uno que está justo en medio sube.
pub(super) fn round(x: f64) -> f64 {
    let floor = x.floor();
    let result = if x - floor >= 0.5 { floor + 1.0 } else { floor };

    // `-0.2` se redondea a `-0`, y dividir entre él da `-Infinity`.
    if result == 0.0 {
        result.copysign(x)
    } else {
        result
    }
}

pub(super) fn to_radians(x: f64) -> f64 {
    x * (std::f64::consts::PI / 180.0)
}

pub(super) fn to_degrees(x: f64) -> f64 {
    x * (180.0 / std::f64::consts::PI)
}

pub(super) fn minimum(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let (left, right) = (context.number(arguments[0])?, context.number(arguments[1])?);

    Ok(Value::Number(least(left, right)))
}

pub(super) fn maximum(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let (left, right) = (context.number(arguments[0])?, context.number(arguments[1])?);

    Ok(Value::Number(greatest(left, right)))
}

/// Los dos argumentos, si son números.
pub(super) fn both(arguments: &[Packed]) -> Option<(f64, f64)> {
    Some((arguments[0].as_number()?, arguments[1].as_number()?))
}

/// El mayor. Si alguno no es un número, el resultado tampoco.
pub(super) fn greatest(left: f64, right: f64) -> f64 {
    -least(-left, -right)
}

/// El menor. Si alguno no es un número, el resultado tampoco.
pub(super) fn least(left: f64, right: f64) -> f64 {
    if left.is_nan() || right.is_nan() {
        f64::NAN
    } else if left < right || (left == right && left.is_sign_negative()) {
        left
    } else {
        right
    }
}

/// `Aleatorio(minimo, maximo)`. Si falta un límite, desde cero hasta uno.
pub(super) fn random(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let number = context.outside.random.next();
    let [minimum, maximum] = [arguments[0], arguments[1]].map(|limit| limit.or_null().value());

    if minimum == Value::Null || maximum == Value::Null {
        return Ok(Value::Number(number));
    }

    let size = context.number(maximum.into())? - context.number(minimum.into())?;

    context.add(Value::Number(number * size), minimum)
}

pub(super) fn sum(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    total(context, list(arguments))
}

/// La suma de los elementos. Una posición sin valor no cuenta.
fn total(context: &mut Context<'_, '_>, array: ArrayRef) -> Answer {
    let mut total = 0.0;
    let mut others = Vec::new();

    context.count_work(context.heap.array(array).len());

    for item in context.heap.array(array).values() {
        match item.as_number() {
            Some(number) if others.is_empty() => total += number,
            _ if item == Packed::UNSET => {}
            // Desde el primero que no es un número, cada suma puede unir textos.
            _ => others.push(item),
        }
    }

    let mut total = Value::Number(total);

    for item in others {
        total = context.add(total, item.value())?;
    }
    Ok(total)
}

pub(super) fn mean(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let array = list(arguments);
    let total = total(context, array)?;

    Ok(Value::Number(average(
        context.number(total.into())?,
        context.heap.array(array).len(),
    )))
}

fn average(total: f64, count: usize) -> f64 {
    #[allow(clippy::cast_precision_loss, reason = "ninguno es tan largo")]
    let count = count as f64;

    total / count
}

pub(super) fn median(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let items = context.items(list(arguments))?;
    let mut work = items.len();

    // Con uno solo no hay nada que comparar.
    if let [item] = items.as_slice() {
        context.count_work(work);
        return Ok(item.or_null().value());
    }

    let mut items = items
        .into_iter()
        .map(|item| Ok((context.number(item)?, item.or_null())))
        .collect::<Result<Vec<_>, String>>()?;

    // Lo que no es un número no va antes ni después de nada.
    if items.iter().any(|(number, _)| number.is_nan()) {
        sort(&mut items, |left, right| {
            work += 1;
            left.0.partial_cmp(&right.0).unwrap_or(Ordering::Equal)
        });
    } else {
        items.sort_by(|left, right| {
            work += 1;
            left.0.partial_cmp(&right.0).unwrap_or(Ordering::Equal)
        });
    }
    context.count_work(work);

    let middle = items.len() / 2;

    if items.is_empty() {
        return Ok(Value::Number(f64::NAN));
    }
    if items.len() % 2 == 1 {
        return Ok(items[middle].1.value());
    }

    let both = context.add(items[middle - 1].1.value(), items[middle].1.value())?;

    Ok(Value::Number(context.number(both.into())? / 2.0))
}

pub(super) fn variance(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let Value::Number(mean) = mean(context, arguments)? else {
        unreachable!("un promedio es un número")
    };
    let items = context.items(list(arguments))?;
    let count = items.len();
    let mut total = 0.0;

    context.count_work(count);

    for item in items {
        let distance = context.number(item)? - mean;

        total += distance * distance;
    }
    Ok(Value::Number(average(total, count)))
}

#[cfg(test)]
mod tests {
    use super::{least, round};

    #[test]
    fn a_half_is_rounded_up() {
        for (number, expected) in [
            (0.5, 1.0),
            (1.5, 2.0),
            (2.5, 3.0),
            (-2.5, -2.0),
            (0.499_999_999_999_999_94, 0.0),
            (4_503_599_627_370_497.0, 4_503_599_627_370_497.0),
            (f64::INFINITY, f64::INFINITY),
        ] {
            assert_eq!(round(number), expected, "{number}");
        }
        assert!(round(-0.2).is_sign_negative() && round(f64::NAN).is_nan());
    }

    #[test]
    fn the_least_of_something_that_is_not_a_number_is_not_one() {
        assert_eq!(least(1.0, -1.0), -1.0);
        assert!(least(0.0, -0.0).is_sign_negative() && least(-0.0, 0.0).is_sign_negative());
        assert!(least(f64::NAN, 1.0).is_nan() && least(1.0, f64::NAN).is_nan());
    }
}
