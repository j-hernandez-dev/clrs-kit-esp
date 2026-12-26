/** Comparaciones del lenguaje. */
export const COMPARISONS = Object.freeze(["<", "<=", ">", ">=", "==", "!="]);

/** La que vale cuando ésta no: `no (a < b)` es `a >= b`. */
export const NEGATED_COMPARISON = Object.freeze({
    "<": ">=",
    "<=": ">",
    ">": "<=",
    ">=": "<",
    "==": "!=",
    "!=": "=="
});

/** La misma con los operandos al revés: `a < b` es `b > a`. */
export const FLIPPED_COMPARISON = Object.freeze({
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
    "==": "==",
    "!=": "!="
});

export function isComparison(operator) {
    return COMPARISONS.includes(operator);
}
