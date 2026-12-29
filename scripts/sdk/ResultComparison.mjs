// En qué se diferencian el resultado de la 3.0.0 y el del SDK.

const EXCERPT = 160;

/**
 * La primera diferencia entre dos resultados en JSON.
 *
 * @param {string} reference
 * @param {string} actual
 * @returns {{ path: string, line: number|null, reference: string, actual: string }|null}
 * null si son iguales. `path` dice dónde está dentro del resultado y `line`, a qué línea del
 * programa corresponde, si se sabe. Una clave que falta es «nada».
 */
export function findDifference(reference, actual) {
    if (reference === actual) { return null; }

    return compareValues(JSON.parse(reference), JSON.parse(actual), "", null)
        // Mismo contenido con otro texto: las claves en otro orden, o un número escrito de otra forma.
        ?? { path: "el texto del JSON", line: null, ...excerpts(reference, actual) };
}

function compareValues(reference, actual, path, line) {
    if (isObject(reference) && isObject(actual) && Array.isArray(reference) === Array.isArray(actual)) {
        const current = reference.location?.startLine ?? line;

        for (const key of new Set([...Object.keys(reference), ...Object.keys(actual)])) {
            const place = Array.isArray(reference) ? `${path}[${key}]` : path === "" ? key : `${path}.${key}`;
            const difference = compareValues(reference[key], actual[key], place, current);

            if (difference != null) { return difference; }
        }

        return null;
    }

    return Object.is(reference, actual) ? null : { path, line, ...describeValues(reference, actual) };
}

const isObject = value => typeof value === "object" && value !== null;

/** Dos textos de varias líneas se muestran por la primera que cambia. */
function describeValues(reference, actual) {
    if (typeof reference === "string" && typeof actual === "string") {
        const [left, right] = [reference.split("\n"), actual.split("\n")];
        const index = left.findIndex((text, position) => text !== right[position]);
        const at = index === -1 ? left.length : index;
        const show = lines => at < lines.length ? shorten(JSON.stringify(lines[at])) : "nada";
        const where = left.length > 1 || right.length > 1 ? `línea ${at + 1}: ` : "";

        return { reference: where + show(left), actual: where + show(right) };
    }

    const show = value => value === undefined ? "nada" : shorten(JSON.stringify(value));

    return { reference: show(reference), actual: show(actual) };
}

function excerpts(reference, actual) {
    let same = 0;

    while (reference[same] === actual[same]) { same += 1; }

    const from = Math.max(0, same - 40);

    return { reference: shorten(reference.slice(from)), actual: shorten(actual.slice(from)) };
}

const shorten = text => text.length > EXCERPT ? `${text.slice(0, EXCERPT)}…` : text;
