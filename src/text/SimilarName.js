import { foldText } from "./TextSearch.js";

/**
 * El nombre que probablemente se quiso escribir: el mismo con otras mayúsculas o
 * acentos, o el más parecido. null si ninguno se parece.
 *
 * @param {string} name
 * @param {Iterable<string>} candidates
 * @returns {string|null}
 */
export function findSimilarName(name, candidates) {
    const written = foldText(name);
    // Un nombre corto se parece a demasiadas palabras.
    const limit = written.length >= 6 ? 2 : written.length >= 4 ? 1 : 0;
    let best = null;
    let bestDistance = limit + 1;

    for (const candidate of candidates) {
        const distance = editDistance(written, foldText(candidate));

        if (distance < bestDistance) {
            best = candidate;
            bestDistance = distance;
        }
    }

    return best;
}

function editDistance(left, right) {
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

    for (let row = 1; row <= left.length; row += 1) {
        const current = [row];

        for (let column = 1; column <= right.length; column += 1) {
            current[column] = Math.min(
                previous[column] + 1,
                current[column - 1] + 1,
                previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1)
            );
        }

        previous = current;
    }

    return previous[right.length];
}
