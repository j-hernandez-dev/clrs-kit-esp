import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    asCeiling,
    asymptoticOrderVariables,
    createUnknownOrder,
    exponentialOrder,
    sumOrders
} from "../asymptotic/AsymptoticOrder.js";
import { unboundedToll } from "./LevelToll.js";
import { dependsOnlyOnMeasure, solveByParts, splitToll } from "./RecurrenceToll.js";
import {
    accumulateToll,
    approximatelyEqual,
    combineCharacteristicAndToll,
    rounded,
    solvePolynomialToll
} from "./TollAccumulation.js";

/** Crecimiento de un sistema de recurrencias: el radio espectral de su matriz de llamadas. */

const EPSILON = 1e-8;

const MAX_NUMERIC_VALUE = 1e12;

export function solveNormalizedSystem(system, { above, isShared }) {
    const toll =
        sumOrders(
            system.equations
                .flatMap(equation =>
                    equation.forms.map(
                        form =>
                            form.tollOrder
                    )
                )
        );

    if (!toll.known) {
        return solution({
            order: toll,
            method: null,
            boundKind:
                system.boundKind
        });
    }

    const solve = work => system.reductionKind ===
        "decrement"
        ? solveAdditiveSystem(
            system,
            work
        )
        : system.reductionKind ===
            "division"
            ? solveDivisionSystem(
                system,
                work
            )
            : solveMixedSystem(
                system,
                work
            );
    const parts = splitToll(toll);

    if (parts == null || dependsOnlyOnMeasure(parts)) {
        const solved = solve(toll);

        return above && solved.order.known
            ? { ...solved, order: asCeiling(solved.order), boundKind: "upper" }
            : solved;
    }

    const lost = parts.flatMap(({ factor }) => asymptoticOrderVariables(factor))
        .find(variable => !isShared(variable));

    return lost == null
        ? solveByParts(parts, solve, above)
        : solution({ order: unboundedToll(lost), method: null, boundKind: system.boundKind });
}

function solveAdditiveSystem(
    system,
    toll,
    options = {}
) {
    const relationWeight =
        options.relationWeight ??
        ((relation, base) =>
            1 /
            Math.pow(
                base,
                relation.amount
            ));
    const atOne =
        spectralRadius(
            transitionMatrix(
                system,
                relation =>
                    relationWeight(
                        relation,
                        1
                    )
            )
        );
    const boundKind =
        options.boundKind ??
        system.boundKind;

    if (atOne < 1 - EPSILON) {
        return solution({
            order: toll,
            method:
                options.method ??
                "scc-matrix-substitution",
            characteristic: 1,
            boundKind
        });
    }

    if (approximatelyEqual(atOne, 1)) {
        return solution({
            order:
                accumulateToll(toll),
            method:
                options.method ??
                simpleUnitCycle(system)
                    ? "scc-substitution"
                    : "scc-matrix-substitution",
            characteristic: 1,
            boundKind
        });
    }

    const base =
        solveDecrementBase(
            system,
            relationWeight
        );

    if (base == null) {
        return solution({
            order:
                createUnknownOrder(
                    "CLRS_RECURRENCE_SYSTEM_NUMERIC_LIMIT",
                    "No se pudo calcular la raíz espectral del sistema de recurrencias aditivas."
                ),
            method: null,
            boundKind
        });
    }

    const normalizedBase =
        rounded(base);

    return solution({
        order:
            combineCharacteristicAndToll(
                exponentialOrder(
                    normalizedBase,
                    MEASURE_NAME
                ),
                toll,
                normalizedBase
            ),
        method:
            options.method ??
            "scc-characteristic-root",
        characteristic:
            normalizedBase,
        boundKind
    });
}

function solveDivisionSystem(
    system,
    toll
) {
    const exponent =
        solveDivisionExponent(system);

    if (exponent == null) {
        return solution({
            order:
                createUnknownOrder(
                    "CLRS_RECURRENCE_SYSTEM_NUMERIC_LIMIT",
                    "No se pudo calcular el exponente espectral del sistema divide y vencerás."
                ),
            method: null,
            boundKind:
                system.boundKind
        });
    }

    const normalizedExponent =
        rounded(exponent);

    return solution({
        order:
            solvePolynomialToll(
                toll,
                normalizedExponent
            ),
        method:
            simpleUnitCycle(system)
                ? "scc-master-theorem"
                : "scc-akra-bazzi-system",
        characteristic:
            normalizedExponent,
        boundKind:
            system.boundKind
    });
}

function solveMixedSystem(
    system,
    toll
) {
    const cycle =
        deterministicCycle(system);

    if (cycle != null) {
        const exponent =
            cycle.coefficient <= 1
                ? 0
                : Math.log(
                    cycle.coefficient
                ) /
                Math.log(
                    1 / cycle.ratio
                );

        return solution({
            order:
                solvePolynomialToll(
                    toll,
                    rounded(exponent)
                ),
            method:
                "scc-mixed-cycle",
            characteristic:
                rounded(exponent),
            boundKind:
                system.boundKind
        });
    }

    return solveAdditiveSystem(
        system,
        toll,
        {
            relationWeight:
                (relation, base) =>
                    1 /
                    Math.pow(
                        base,
                        relation.kind ===
                            "decrement"
                            ? relation.amount
                            : 1
                    ),
            method:
                "scc-mixed-upper-bound",
            boundKind: "upper"
        }
    );
}

function solveDecrementBase(
    system,
    relationWeight
) {
    const radius = base =>
        spectralRadius(
            transitionMatrix(
                system,
                relation =>
                    relationWeight(
                        relation,
                        base
                    )
            )
        );
    let lower = 1;
    let upper = 2;

    while (
        radius(upper) > 1 &&
        upper < MAX_NUMERIC_VALUE
    ) {
        upper *= 2;
    }

    if (upper >= MAX_NUMERIC_VALUE) {
        return null;
    }

    return bisectRoot(
        lower,
        upper,
        value => radius(value) > 1
    );
}

function solveDivisionExponent(system) {
    const radius = exponent =>
        spectralRadius(
            transitionMatrix(
                system,
                relation =>
                    Math.pow(
                        relation.ratio,
                        exponent
                    )
            )
        );

    if (radius(0) <= 1) {
        return 0;
    }

    let lower = 0;
    let upper = 1;

    while (
        radius(upper) > 1 &&
        upper < 1024
    ) {
        upper *= 2;
    }

    if (upper >= 1024) {
        return null;
    }

    return bisectRoot(
        lower,
        upper,
        value => radius(value) > 1
    );
}

function deterministicCycle(system) {
    if (
        system.boundKind !== "tight" ||
        system.equations.some(equation =>
            equation.transitionTerms
                .length !== 1
        )
    ) {
        return null;
    }

    const byName =
        new Map(
            system.equations.map(
                equation => [
                    equation.name,
                    equation
                        .transitionTerms[0]
                ]
            )
        );
    const start = system.names[0];
    const visited = new Set();
    let current = start;
    let ratio = 1;
    let offset = 0;
    let coefficient = 1;

    while (!visited.has(current)) {
        visited.add(current);
        const term = byName.get(current);
        const relation = term.relation;
        const nextRatio =
            relation.kind === "division"
                ? relation.ratio
                : 1;
        const nextOffset =
            relation.kind === "division"
                ? relation.offset
                : -relation.amount;

        offset =
            nextRatio * offset +
            nextOffset;
        ratio *= nextRatio;
        coefficient *=
            term.coefficient;
        current = term.callee;
    }

    return (
        current === start &&
        visited.size ===
            system.names.length &&
        ratio > 0 &&
        ratio < 1
    )
        ? {
            ratio,
            offset,
            coefficient
        }
        : null;
}

function simpleUnitCycle(system) {
    return (
        system.boundKind === "tight" &&
        system.equations.every(
            equation =>
                equation.transitionTerms
                    .length === 1 &&
                equation.transitionTerms[0]
                    .coefficient === 1
        )
    );
}

function transitionMatrix(
    system,
    relationWeight
) {
    const indexByName =
        new Map(
            system.names.map(
                (name, index) => [
                    name,
                    index
                ]
            )
        );
    const matrix =
        system.names.map(() =>
            system.names.map(() => 0)
        );

    for (const equation of system.equations) {
        const row =
            indexByName.get(
                equation.name
            );

        for (
            const term
            of equation.transitionTerms
        ) {
            const column =
                indexByName.get(
                    term.callee
                );

            matrix[row][column] +=
                term.coefficient *
                relationWeight(
                    term.relation
                );
        }
    }

    return matrix;
}

function spectralRadius(matrix) {
    const size = matrix.length;

    if (size === 0) {
        return 0;
    }

    const shifted =
        matrix.map(
            (row, rowIndex) =>
                row.map(
                    (value, columnIndex) =>
                        value +
                        (rowIndex ===
                            columnIndex
                            ? 1
                            : 0)
                )
        );
    let vector =
        Array(size).fill(1 / size);
    let lower = 0;
    let upper = Infinity;

    for (
        let iteration = 0;
        iteration < 1000;
        iteration++
    ) {
        const next =
            shifted.map(row =>
                row.reduce(
                    (sum, value, index) =>
                        sum +
                        value * vector[index],
                    0
                )
            );
        const ratios =
            next.map(
                (value, index) =>
                    value / vector[index]
            );

        lower = Math.min(...ratios);
        upper = Math.max(...ratios);

        const norm =
            next.reduce(
                (sum, value) =>
                    sum + value,
                0
            );

        if (norm === 0) {
            return 0;
        }

        vector = next.map(
            value => value / norm
        );

        if (
            upper - lower <
            1e-12
        ) {
            break;
        }
    }

    return Math.max(
        0,
        (lower + upper) / 2 - 1
    );
}

function bisectRoot(
    lower,
    upper,
    chooseLower
) {
    for (
        let iteration = 0;
        iteration < 120;
        iteration++
    ) {
        const middle =
            (lower + upper) / 2;

        if (chooseLower(middle)) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return (lower + upper) / 2;
}

function solution({
    order,
    method,
    characteristic = null,
    boundKind = "tight"
}) {
    return {
        order,
        method,
        characteristic,
        boundKind
    };
}
