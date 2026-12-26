import { constantAffine } from "../algebra/AffineForm.js";

/**
 * Qué símbolos son medidas, que crecen sin límite con la entrada.
 *
 * @param {(name: string) => boolean} test
 * @returns {((name: string) => boolean) & { decided: Set<string>, fromZero: Function, unrecorded: Function }}
 *   `decided` reúne las medidas con las que alguna comparación se decidió
 *   suponiendo que crecen, salvo con `unrecorded`; con `fromZero` sólo se supone
 *   que no son negativas.
 */
export function growingMeasures(test) {
    return Object.assign(name => test(name), {
        decided: new Set(),
        fromZero: Object.assign(name => test(name), { atLeastZero: true }),
        unrecorded: test
    });
}

/**
 * Cota inferior de una expresión que sólo depende de medidas: su constante si
 * no tiene símbolos, +∞ a escala si todos sus coeficientes son positivos.
 * Cualquier otro símbolo impide acotarla.
 */
export function scaleLowerBound(affine, isMeasure) {
    let symbolic = false;

    for (const name in affine.coefficients) {
        if (!(affine.coefficients[name] > 0) || !isMeasure(name)) {
            return null;
        }

        symbolic = true;
    }

    return symbolic && !isMeasure.atLeastZero
        ? { value: Infinity, strict: true }
        : { value: affine.constant, strict: false };
}

const NO_FACT = { affine: constantAffine(0), strict: false };

/**
 * Cota inferior de `affine` usando uno o dos hechos (`≥ 0` o `> 0`): la de
 * `affine` menos su suma, calculada sin construir ninguna de las dos.
 */
export function residualLowerBound(affine, isMeasure, first, second = NO_FACT) {
    const own = affine.coefficients;
    const one = first.affine.coefficients;
    const two = second.affine.coefficients;
    let symbolic = false;

    for (const name in own) {
        const residual = own[name] - ((one[name] ?? 0) + (two[name] ?? 0));

        if (residual === 0) {
            continue;
        }

        if (residual < 0 || !isMeasure(name)) {
            return null;
        }

        symbolic = true;
    }

    for (const coefficients of [one, two]) {
        for (const name in coefficients) {
            if (name in own) {
                continue;
            }

            // El residuo es -total: sólo sirve si es positivo y una medida.
            const total = (one[name] ?? 0) + (two[name] ?? 0);

            if (total === 0) {
                continue;
            }

            if (total > 0 || !isMeasure(name)) {
                return null;
            }

            symbolic = true;
        }
    }

    return symbolic && !isMeasure.atLeastZero
        ? { value: Infinity, strict: true }
        : {
            value: affine.constant - (first.affine.constant + second.affine.constant),
            strict: first.strict || second.strict
        };
}

/**
 * Mejor cota inferior de `affine` usando dos hechos a la vez.
 *
 * El segundo hecho debe cancelar lo que el primero deja de cada símbolo que no es
 * una medida: basta mirar uno de esos símbolos para descartar casi todos los pares.
 */
export function pairLowerBound(affine, isMeasure, facts) {
    let best = null;

    for (let index = 0; index < facts.length - 1; index++) {
        const pending = pendingSymbol(affine, facts[index], isMeasure);

        for (let other = index + 1; other < facts.length; other++) {
            const { coefficients } = facts[other].affine;

            if (pending != null && Math.abs((coefficients[pending.name] ?? 0) - pending.value) > 1e-9) {
                continue;
            }

            best = betterLowerBound(best, residualLowerBound(affine, isMeasure, facts[index], facts[other]));
        }
    }

    return best;
}

/** Un símbolo que no es una medida y que queda en `affine` menos el hecho. */
function pendingSymbol(affine, fact, isMeasure) {
    const own = affine.coefficients;
    const used = fact.affine.coefficients;

    for (const name in own) {
        const value = own[name] - (used[name] ?? 0);

        if (value !== 0 && !isMeasure(name)) {
            return { name, value };
        }
    }

    for (const name in used) {
        if (!(name in own) && used[name] !== 0 && !isMeasure(name)) {
            return { name, value: -used[name] };
        }
    }

    return null;
}

export function betterLowerBound(left, right) {
    if (left == null) {
        return right;
    }

    if (right == null) {
        return left;
    }

    if (left.value !== right.value) {
        return left.value > right.value ? left : right;
    }

    return left.strict ? left : right;
}

export function negateBound(bound) {
    return bound == null
        ? null
        : { value: -bound.value, strict: bound.strict };
}

/**
 * `lower` = { value, strict }: x > value o x >= value.
 * `upper` = { value, strict }: x < value o x <= value.
 */
export function decideWithBounds(operator, lower, upper) {
    const positive = lower != null &&
        (lower.value > 0 || (lower.value === 0 && lower.strict));
    const nonNegative = lower != null && lower.value >= 0;
    const negative = upper != null &&
        (upper.value < 0 || (upper.value === 0 && upper.strict));
    const nonPositive = upper != null && upper.value <= 0;

    switch (operator) {
        case ">":
            return positive ? true : nonPositive ? false : null;
        case ">=":
            return nonNegative ? true : negative ? false : null;
        case "<":
            return negative ? true : nonNegative ? false : null;
        case "<=":
            return nonPositive ? true : positive ? false : null;
        case "==":
            return positive || negative
                ? false
                : nonNegative && nonPositive
                    ? true
                    : null;
        case "!=":
            return positive || negative
                ? true
                : nonNegative && nonPositive
                    ? false
                    : null;
        default:
            return null;
    }
}
