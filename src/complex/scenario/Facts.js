import {
    addAffine,
    affineKey,
    constantAffine,
    substituteAffine,
    symbolAffine
} from "../algebra/AffineForm.js";
import { lengthSymbol } from "../../standard-library/LibraryNames.js";

/** El índice de las regiones: `A[@]`. */
export const INDEX_SYMBOL = "@";

/**
 * Símbolos (sin el índice de las regiones) que menciona un hecho.
 */
export function factSymbols(fact) {
    const symbols = new Set();
    const add = value => {
        if (value == null) {
            return;
        }

        for (const name of Object.keys(value.coefficients)) {
            if (name !== INDEX_SYMBOL) {
                symbols.add(name);
            }
        }
    };

    switch (fact.kind) {
        case "definition":
            symbols.add(fact.name);
            add(fact.value);
            break;
        case "inequality":
            add(fact.affine);
            break;
        case "origin":
            symbols.add(fact.name);
            fact.lows.forEach(add);
            fact.highs.forEach(add);
            break;
        case "region":
            symbols.add(lengthSymbol(fact.array));
            add(fact.from);
            add(fact.to);
            add(fact.low);
            add(fact.high);
            break;
        default:
            break;
    }

    return symbols;
}

export function factKey(fact) {
    const key = value => value == null ? null : affineKey(value);

    switch (fact.kind) {
        case "definition":
            return `d:${fact.name}=${key(fact.value)}`;
        case "inequality":
            return `i:${key(fact.affine)}${fact.strict ? ">" : ">="}0`;
        case "origin":
            return `o:${fact.name}:${fact.lows.map(key).join(",")}:${fact.highs.map(key).join(",")}`;
        case "region":
            return `r:${fact.array}:${key(fact.from)}:${key(fact.to)}:${key(fact.low)}:${key(fact.high)}`;
        default:
            return JSON.stringify(fact);
    }
}

export function identityRegion(array) {
    const index = symbolAffine(INDEX_SYMBOL);

    return {
        kind: "region",
        array,
        from: constantAffine(0),
        to: addAffine(symbolAffine(lengthSymbol(array)), constantAffine(-1)),
        low: index,
        high: index
    };
}

export function isIdentityRegion(region) {
    return isIndexOnly(region.low) && isIndexOnly(region.high);
}

function isIndexOnly(value) {
    return value != null &&
        value.constant === 0 &&
        Object.keys(value.coefficients).length === 1 &&
        value.coefficients[INDEX_SYMBOL] === 1;
}

export function substituteIndex(affine, index) {
    return INDEX_SYMBOL in affine.coefficients
        ? substituteAffine(affine, new Map([[INDEX_SYMBOL, index]]))
        : affine;
}
