import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    createKnownOrder,
    multiplyOrders,
    orderKey,
    sumOrders,
    withOrderMetadata,
    asymptoticOrderVariables
} from "../asymptotic/AsymptoticOrder.js";
import { createGrowthTerm, isConstantGrowthTerm } from "../asymptotic/GrowthTerm.js";

/**
 * Trabajo propio de cada nivel de una recursión.
 *
 * Una recurrencia es lineal en ese trabajo: si `g` vale lo mismo en todos los
 * niveles, la solución de `T(n) = a·T(n/b) + g·h(n)` es `g·S(n)`, con
 * `S(n) = a·S(n/b) + h(n)`. Así `2T(n/2, m) + m` da `Θ(n·m)`: hay `Θ(n)`
 * llamadas y cada una trabaja `m`.
 *
 * @param {object} toll Orden del trabajo de un nivel.
 * @returns {{ factor: object, work: object }[]|null} Sumandos `g·h(n)`, o
 *   `null` si algún término mezcla la medida con otra magnitud.
 */
export function splitToll(toll) {
    const groups = new Map();

    for (const term of toll.terms) {
        const parts = splitTerm(term);

        if (parts == null) {
            return null;
        }

        const factor = createKnownOrder([parts.factor]);
        const key = orderKey(factor);
        const group = groups.get(key) ?? { factor, works: [] };

        group.works.push(createKnownOrder([parts.work]));
        groups.set(key, group);
    }

    return [...groups.values()].map(({ factor, works }) => ({
        factor,
        work: withOrderMetadata(sumOrders(works), {
            boundKind: toll.boundKind,
            conditions: toll.conditions
        })
    }));
}

function splitTerm(term) {
    const side = { factor: emptyTerm(), work: emptyTerm() };

    for (const kind of ["polynomial", "logarithmic"]) {
        for (const [name, exponent] of Object.entries(term[kind])) {
            side[name === MEASURE_NAME ? "work" : "factor"][kind][name] = exponent;
        }
    }

    for (const special of term.specialFactors) {
        const names = asymptoticOrderVariables(createKnownOrder([
            createGrowthTerm({ specialFactors: [special] })
        ]));
        const measured = names.filter(name => name === MEASURE_NAME).length;

        if (measured > 0 && names.length > measured) {
            return null;
        }

        side[measured > 0 ? "work" : "factor"].specialFactors.push(special);
    }

    return {
        factor: createGrowthTerm(side.factor),
        work: createGrowthTerm(side.work)
    };
}

function emptyTerm() {
    return { polynomial: {}, logarithmic: {}, specialFactors: [] };
}

/** El trabajo de cada nivel sólo depende de la medida. */
export function dependsOnlyOnMeasure(parts) {
    return parts.length === 1 && parts[0].factor.terms.every(isConstantGrowthTerm);
}

/**
 * Resuelve por separado cada sumando y lo multiplica por su factor.
 *
 * @param {{ factor: object, work: object }[]} parts
 * @param {(work: object) => object} solve Solución con un trabajo que sólo
 *   depende de la medida.
 * @param {boolean} above Los factores acotan a los de todos los niveles, pero
 *   alguno puede ser menor (ver LevelToll.js).
 */
export function solveByParts(parts, solve, above) {
    const solutions = parts.map(({ factor, work }) => ({ factor, ...solve(work) }));
    const failed = solutions.find(({ order }) => !order.known);

    if (failed != null) {
        return failed;
    }

    const shared = key => solutions.every(solution => solution[key] === solutions[0][key])
        ? solutions[0][key]
        : null;
    const combine = key => sumOrders(solutions.map(solution =>
        multiplyOrders([solution.factor, solution[key]])
    ));
    const upper = above || solutions.some(({ boundKind }) => boundKind === "upper");
    const order = combine("order");

    return {
        ...solutions[0],
        order: upper ? withOrderMetadata(order, { boundKind: "upper" }) : order,
        method: shared("method") ?? "branch-combination",
        characteristic: shared("characteristic"),
        boundKind: upper ? "upper" : "tight",
        bestLower: !above && solutions.every(({ bestLower }) => bestLower)
            ? combine("bestLower")
            : null,
        linearPartition: false,
        evidence: [
            ...new Set(solutions.flatMap(({ evidence }) => evidence ?? [])),
            "La recurrencia es lineal en el trabajo de cada nivel: se resuelve cada sumando y se multiplica por lo que no depende de la medida."
        ]
    };
}
