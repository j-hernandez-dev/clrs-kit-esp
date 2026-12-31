//! Las funciones que trabajan con cadenas. Una posición es una unidad de UTF-16.

use catalogo::{is_space, read_number};

use super::{Answer, Context, TOO_LONG, position, text};
use crate::heap::Heap;
use crate::text::{MAXIMUM_LENGTH, TextBuilder, Units};
use crate::value::{Packed, TextRef, Value};

/// `CaracterEn` con una posición que existe y una letra que ya está en el almacén.
pub(super) fn known_character_at(heap: &mut Heap, arguments: &[Packed]) -> Option<Packed> {
    let (Value::Text(text), Some(place)) = (arguments[0].value(), arguments[1].as_number()) else {
        return None;
    };

    if place < 0.0 {
        return None;
    }

    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "no es negativo"
    )]
    let unit = heap.units(text).at(place as usize)?;

    heap.known_letter(unit)
        .map(|letter| Value::Text(letter).into())
}

pub(super) fn character_at(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let place = context.number(arguments[1])?.trunc();
    // Lo que no es un número cuenta como cero.
    let place = if place.is_nan() { 0.0 } else { place };

    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "sólo se convierte uno que no es negativo"
    )]
    let unit = (place >= 0.0)
        .then(|| context.heap.units(text(arguments)).at(place as usize))
        .flatten();

    Ok(Value::Text(match unit {
        Some(unit) => context.heap.letter(unit),
        None => context.heap.add_text(Units::from("")),
    }))
}

/// `Subcadena(cadena, inicio, fin)`. También da una parte de un arreglo.
pub(super) fn part(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let length = match arguments[0].value() {
        Value::Array(array) => context.heap.array(array).len(),
        _ => context.heap.text_length(text(arguments)),
    };
    let mut place = |limit: Packed, missing| -> Result<usize, String> {
        Ok(if limit.or_null() == Packed::NULL {
            missing
        } else {
            position(context.number(limit)?, length)
        })
    };
    let (start, end) = (place(arguments[1], 0)?, place(arguments[2], length)?);
    let end = end.max(start);

    if let Value::Array(array) = arguments[0].value() {
        let part = context.heap.array(array).slice(start..end);

        context.count_work(end - start);
        return Ok(Value::Array(context.heap.add_whole_array(part)));
    }

    let part = context.heap.units(text(arguments)).slice(start..end);

    context.count_work(end - start);
    context.new_text(part)
}

pub(super) fn to_uppercase(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let text = change_case(context.heap.units(text(arguments)), |text| {
        text.to_uppercase()
    });

    count_whole(context, arguments);
    context.new_text(text)
}

pub(super) fn to_lowercase(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let text = lowercase(context.heap.units(text(arguments)));

    count_whole(context, arguments);
    context.new_text(text)
}

/// Anota que una función recorre todo su texto.
fn count_whole(context: &mut Context<'_, '_>, arguments: &[Packed]) {
    context.count_work(context.heap.text_length(text(arguments)));
}

/// Un texto en minúsculas.
pub(crate) fn lowercase(text: &Units) -> Units {
    change_case(text, |text| text.to_lowercase())
}

fn change_case(text: &Units, change: fn(&str) -> String) -> Units {
    let mut result = TextBuilder::default();
    let mut run = String::new();

    // La mitad de un emoji no es una letra: se queda como está.
    for character in char::decode_utf16(text.iter()) {
        match character {
            Ok(character) => run.push(character),
            Err(half) => {
                result.push_str(&change(&run));
                result.push(half.unpaired_surrogate());
                run.clear();
            }
        }
    }
    result.push_str(&change(&run));
    result.finish()
}

pub(super) fn trim(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let text = trimmed(context.heap.units(text(arguments)));

    count_whole(context, arguments);
    context.new_text(text)
}

/// Un texto sin los espacios de sus extremos.
pub(crate) fn trimmed(units: &Units) -> Units {
    let is_blank = |unit: u16| char::from_u32(u32::from(unit)).is_some_and(is_space);
    let start = units.iter().take_while(|&unit| is_blank(unit)).count();
    let end = (start..units.len())
        .rev()
        .find(|&index| units.at(index).is_some_and(|unit| !is_blank(unit)))
        .map_or(start, |last| last + 1);

    units.slice(start..end)
}

pub(super) fn replace(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let (old, new) = (context.text_of(arguments[1]), context.text_of(arguments[2]));
    let whole = text(arguments);

    count_whole(context, arguments);

    let places = places(context, whole, old);
    let (old_length, new_length) = (context.heap.text_length(old), context.heap.text_length(new));
    let length = context.heap.text_length(whole);

    if length - places.len() * old_length + places.len() * new_length > MAXIMUM_LENGTH {
        return Err(TOO_LONG.to_owned());
    }

    let (whole, new) = context.heap.both_units(whole, new);
    let mut result = TextBuilder::default();
    let mut last = 0;

    for place in places {
        result.push_units(whole, last..place);
        result.push_units(new, 0..new_length);
        last = place + old_length;
    }
    result.push_units(whole, last..length);
    context.new_text(result.finish())
}

/// Dónde está un texto dentro de otro, sin que una vez se monte en la siguiente. Uno vacío está entre cada dos unidades.
fn places(context: &mut Context<'_, '_>, whole: TextRef, part: TextRef) -> Vec<usize> {
    let (whole, part) = context.heap.both_units(whole, part);

    if part.len() == 0 {
        return (0..=whole.len()).collect();
    }
    std::iter::successors(whole.find(part, 0), |place| {
        whole.find(part, place + part.len())
    })
    .collect()
}

pub(super) fn split(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let whole = text(arguments);

    count_whole(context, arguments);
    if arguments[1].or_null() == Packed::NULL {
        let array = context.heap.add_array(vec![arguments[0]]);

        return Ok(Value::Array(array));
    }

    let separator = context.separator(arguments[1]);
    let width = context.heap.text_length(separator);
    let length = context.heap.text_length(whole);
    let mut parts = Vec::new();

    if width == 0 {
        for index in 0..length {
            let unit = context.heap.units(whole).at(index).expect("está dentro");

            parts.push(Value::Text(context.heap.letter(unit)).into());
        }
    } else {
        let mut last = 0;

        for place in places(context, whole, separator)
            .into_iter()
            .chain([length])
        {
            let part = context.heap.units(whole).slice(last..place);

            parts.push(Value::Text(context.heap.add_text(part)).into());
            last = place + width;
        }
    }
    Ok(Value::Array(context.heap.add_array(parts)))
}

pub(super) fn is_numeric(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    Ok(Value::Boolean(match arguments[0].value() {
        Value::Number(number) => !number.is_nan(),
        Value::Text(text) => {
            let content = context.written(text);

            count_whole(context, arguments);
            !content.trim_matches(is_space).is_empty()
                && read_number(&content).is_some_and(|number| !number.is_nan())
        }
        _ => false,
    }))
}

pub(super) fn starts_with(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let part = context.text_of(arguments[1]);

    context.count_work(context.heap.text_length(part));

    let (whole, part) = context.heap.both_units(text(arguments), part);

    Ok(Value::Boolean(whole.has_at(part, 0)))
}

pub(super) fn ends_with(context: &mut Context<'_, '_>, arguments: &[Packed]) -> Answer {
    let part = context.text_of(arguments[1]);

    context.count_work(context.heap.text_length(part));

    let (whole, part) = context.heap.both_units(text(arguments), part);

    Ok(Value::Boolean(
        whole
            .len()
            .checked_sub(part.len())
            .is_some_and(|start| whole.has_at(part, start)),
    ))
}
