//! Ordenar con una comparación que puede contradecirse.
//!
//! `Ordenar` compara dos números como números y lo demás como textos, así que en un arreglo mezclado puede pasar que
//! `10 < "5"`, `"5" < 9` y `9 < 10`. El resultado depende entonces de qué se compara con qué, y aquí se hace en el mismo orden
//! que la 3.0.0: tramos que ya estaban ordenados, inserción buscando por la mitad, y mezcla.

use std::cmp::Ordering;

/// Desde cuántos elementos se ordena por tramos.
const SHORT: usize = 64;

pub(super) fn sort<T: Copy>(items: &mut [T], mut compare: impl FnMut(&T, &T) -> Ordering) {
    let minimum = shortest_run(items.len());
    let mut runs = Vec::new();
    let mut start = 0;

    while start < items.len() {
        let rest = &mut items[start..];
        let sorted = first_run(rest, &mut compare);
        let length = sorted.max(minimum.min(rest.len()));

        insert_rest(&mut rest[..length], sorted, &mut compare);
        runs.push(start);
        start += length;
    }

    // Cada tramo se mezcla con el siguiente hasta que queda uno.
    while runs.len() > 1 {
        let ends: Vec<_> = runs.iter().skip(1).copied().chain([items.len()]).collect();

        for (pair, ends) in runs.chunks(2).zip(ends.chunks(2)) {
            if let (&[start, middle], &[_, end]) = (pair, ends) {
                merge(&mut items[start..end], middle - start, &mut compare);
            }
        }
        runs = runs.into_iter().step_by(2).collect();
    }
}

fn shortest_run(mut length: usize) -> usize {
    let mut extra = 0;

    while length >= SHORT {
        extra |= length & 1;
        length >>= 1;
    }
    length + extra
}

/// Cuántos elementos del principio ya están en orden. Si van al revés, les da la vuelta.
fn first_run<T: Copy>(items: &mut [T], compare: &mut impl FnMut(&T, &T) -> Ordering) -> usize {
    if items.len() < 2 {
        return items.len();
    }

    let is_descending = compare(&items[1], &items[0]).is_lt();
    let length = 2 + items[1..]
        .windows(2)
        .take_while(|pair| compare(&pair[1], &pair[0]).is_lt() == is_descending)
        .count();

    if is_descending {
        items[..length].reverse();
    }
    length
}

/// Coloca los elementos desde `sorted`, uno a uno, entre los anteriores.
fn insert_rest<T: Copy>(
    items: &mut [T],
    sorted: usize,
    compare: &mut impl FnMut(&T, &T) -> Ordering,
) {
    for next in sorted..items.len() {
        let item = items[next];
        let (mut left, mut right) = (0, next);

        while left < right {
            let middle = usize::midpoint(left, right);

            if compare(&item, &items[middle]).is_lt() {
                right = middle;
            } else {
                left = middle + 1;
            }
        }
        items.copy_within(left..next, left + 1);
        items[left] = item;
    }
}

/// Mezcla dos tramos ordenados. Entre dos iguales va antes el del primero.
fn merge<T: Copy>(items: &mut [T], middle: usize, compare: &mut impl FnMut(&T, &T) -> Ordering) {
    let first = items[..middle].to_vec();
    let (mut left, mut right) = (0, middle);

    for place in 0..items.len() {
        if left == first.len() {
            break;
        }
        if right < items.len() && compare(&items[right], &first[left]).is_lt() {
            items[place] = items[right];
            right += 1;
        } else {
            items[place] = first[left];
            left += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::sort;

    #[test]
    fn it_orders_and_keeps_equal_items_in_place() {
        for length in [0, 1, 2, 3, 31, 63, 64, 65, 200, 1000] {
            let mut state = 7_u32;
            let mut items: Vec<_> = (0..length)
                .map(|place| {
                    state = state.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                    (state >> 16 & 63, place)
                })
                .collect();
            let mut expected = items.clone();

            expected.sort_by_key(|item| item.0);
            sort(&mut items, |left, right| left.0.cmp(&right.0));
            assert_eq!(items, expected, "{length}");
        }
    }

    #[test]
    fn a_contradiction_still_has_an_end() {
        // Piedra, papel y tijera.
        let mut items: Vec<_> = (0..500).map(|index| index % 3).collect();

        sort(&mut items, |left, right| ((left - right + 4) % 3).cmp(&1));
        assert_eq!(items.iter().filter(|&&item| item == 0).count(), 167);
    }
}
