import { addToName, nameTable } from "./NameTable.js";

/**
 * Formas afines: `3·i - j + 2` es `{ coefficients: { i: 3, j: -1 }, constant: 2 }`.
 *
 * Son valores: ninguna operación cambia sus operandos. El análisis crea cientos
 * de miles, así que recorren los coeficientes sin listas intermedias.
 */

export function affineForm(coefficients, constant = 0) {
    return { coefficients: nameTable(coefficients), constant };
}

export function constantAffine(value) {
    return { coefficients: nameTable(), constant: value };
}

export function symbolAffine(name) {
    const coefficients = nameTable();

    coefficients[name] = 1;

    return { coefficients, constant: 0 };
}

export function isConstant(affine) {
    for (const _ in affine.coefficients) {
        return false;
    }

    return true;
}

export function addAffine(left, right) {
    return combine(left, right, 1);
}

export function subtractAffine(left, right) {
    return combine(left, right, -1);
}

function combine(left, right, sign) {
    const coefficients = nameTable();

    for (const name in left.coefficients) {
        const value = left.coefficients[name] + sign * (right.coefficients[name] ?? 0);

        if (value !== 0) {
            coefficients[name] = value;
        }
    }

    for (const name in right.coefficients) {
        const value = right.coefficients[name];

        if (value !== 0 && !(name in left.coefficients)) {
            coefficients[name] = sign * value;
        }
    }

    return { coefficients, constant: left.constant + sign * right.constant };
}

export function scaleAffine(affine, factor) {
    const coefficients = nameTable();

    for (const name in affine.coefficients) {
        coefficients[name] = affine.coefficients[name] * factor;
    }

    return { coefficients, constant: affine.constant * factor };
}

/**
 * La forma con cada nombre cambiado por su definición, si la tiene.
 *
 * @param {object} affine
 * @param {Map<string, object>} definitions
 */
export function substituteAffine(affine, definitions) {
    if (!needsSubstitution(affine, definitions)) {
        return affine;
    }

    const coefficients = nameTable();
    let { constant } = affine;

    for (const name in affine.coefficients) {
        const factor = affine.coefficients[name];
        const definition = definitions.get(name);

        if (definition == null) {
            addToName(coefficients, name, factor);
            continue;
        }

        constant += definition.constant * factor;

        for (const part in definition.coefficients) {
            addToName(coefficients, part, definition.coefficients[part] * factor);
        }
    }

    return { coefficients, constant };
}

function needsSubstitution(affine, definitions) {
    for (const name in affine.coefficients) {
        // Un coeficiente nulo también se quita.
        if (affine.coefficients[name] === 0 || definitions.has(name)) {
            return true;
        }
    }

    return false;
}

/** Texto que identifica la forma, sea cual sea el orden de sus nombres. */
export function affineKey(affine) {
    let key = "";

    for (const name of Object.keys(affine.coefficients).sort()) {
        if (affine.coefficients[name] !== 0) {
            key += `${affine.coefficients[name]}*${name}+`;
        }
    }

    return key + affine.constant;
}
