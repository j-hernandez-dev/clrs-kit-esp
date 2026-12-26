import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { compareAffineReduction, createAffine, lengthSymbol, substituteAffine } from "./AffineExpression.js";
import { isEuclideanCall } from "./EuclideanReduction.js";
import { generalizedReductionForCall } from "./GeneralizedReduction.js";
import { indexGrowthRelation } from "./IndexGrowthMeasure.js";

/**
 * Medidas de una recursión: el tamaño que cada llamada reduce, y en cuánto. Puede
 * ser un parámetro, el ancho de un intervalo o lo que falta de un arreglo.
 */

export function validMeasures(
    parameters,
    recursiveCalls,
    { arrays = [], stableArrays = [] } = {}
) {
    if (
        parameters.length === 0 ||
        recursiveCalls.length === 0
    ) {
        return [];
    }

    // Un arreglo no es un número: sólo su longitud puede ser parte de una
    // medida.
    const scalars = parameters.filter(parameter =>
        !arrays.includes(parameter)
    );
    const candidates = [
        ...scalars.map(
            parameter =>
                parameterMeasure(
                    parameter
                )
        ),
        ...intervalMeasures(
            scalars
        ),
        ...lengthMeasures(
            scalars,
            stableArrays
        )
    ];
    const valid =
        candidates.filter(candidate =>
            recursiveCalls.every(call =>
                relationForRecord(
                    candidate,
                    parameters,
                    call
                ) != null
            )
        );

    valid.sort(
        compareMeasures
    );

    return valid;
}

export function relationForRecord(
    measure,
    parameters,
    record,
    { expandDecrements = false } = {}
) {
    if (measure?.kind === "joint") {
        return Object.freeze({ kind: "joint", aggregation: measure.aggregation });
    }

    // Crecimiento geométrico del índice: demostrado camino por camino.
    if (measure?.kind === "growth") {
        return indexGrowthRelation(measure);
    }

    // MCD(b, a % b): el divisor decrece estrictamente hasta 0 (Lamé).
    if (
        measure?.kind === "parameter" &&
        isEuclideanCall(record.node, parameters, measure.parameter)
    ) {
        return Object.freeze({ kind: "euclid" });
    }

    const variants =
        expandArgumentAlternatives(
            record.arguments,
            record.argumentAlternatives
        );
    const relations = variants.map(
        argumentsList =>
            relationForCall(
                measure,
                parameters,
                argumentsList
            )
    );

    if (relations.some(relation =>
        relation == null
    )) {
        return null;
    }

    // La prueba de frontera debe cubrir cada salto de la unión SSA.
    // El contrato público de progreso sigue usando sólo el mínimo.
    if (expandDecrements && relations.every(relation => relation.kind === "decrement")) {
        return relations;
    }
    return combineRelations(relations);
}

function expandArgumentAlternatives(
    argumentsList,
    alternatives
) {
    if (
        !Array.isArray(alternatives) ||
        alternatives.length !==
            argumentsList.length
    ) {
        return [argumentsList];
    }

    let variants = [[]];

    for (const values of alternatives) {
        variants = variants.flatMap(prefix =>
            values.map(value => [
                ...prefix,
                value
            ])
        );

        if (variants.length > 32) {
            return [argumentsList];
        }
    }

    return variants;
}

function combineRelations(relations) {
    const kinds = new Set(
        relations.map(relation =>
            relation.kind
        )
    );

    if (kinds.size !== 1) {
        return null;
    }

    const kind = relations[0].kind;

    if (kind === "bounded") {
        const first = JSON.stringify(relations[0]);

        return relations.every(relation => JSON.stringify(relation) === first)
            ? relations[0]
            : Object.freeze({
                kind,
                amount: Math.min(
                    ...relations.map(relation => relation.amount)
                ),
                split: null,
                next: null
            });
    }

    if (kind === "decrement") {
        return Object.freeze({
            ...relations[0],
            amount: Math.min(...relations.map(relation => relation.amount))
        });
    }

    if (kind === "division") {
        return Object.freeze({
            ...relations[0],
            ratio: Math.max(
                ...relations.map(
                    relation =>
                        relation.ratio
                )
            ),
            floor: relations.every(
                relation =>
                    relation.floor === true
            )
        });
    }

    const first = JSON.stringify(
        relations[0]
    );

    return relations.every(relation =>
        JSON.stringify(relation) === first
    )
        ? relations[0]
        : null;
}

function parameterMeasure(parameter) {
    return Object.freeze({
        kind: "parameter",
        parameter,
        affine:
            createAffine(
                0,
                {
                    [parameter]: 1
                }
            )
    });
}

function intervalMeasures(parameters) {
    const measures = [];
    const reversed = [];

    // Los dos sentidos: `F(A, i, j)` con `i + 1` y `F(A, n, i)` con
    // `i + 1` recorren el mismo intervalo con los extremos en otro orden.
    // Los del orden de los parámetros se prefieren.
    for (
        let lowerIndex = 0;
        lowerIndex <
            parameters.length;
        lowerIndex++
    ) {
        for (
            let upperIndex = 0;
            upperIndex <
                parameters.length;
            upperIndex++
        ) {
            if (upperIndex === lowerIndex) {
                continue;
            }

            const lower =
                parameters[lowerIndex];
            const upper =
                parameters[upperIndex];

            (lowerIndex < upperIndex ? measures : reversed).push(
                Object.freeze({
                    kind: "interval",
                    lower,
                    upper,
                    ...(lowerIndex < upperIndex ? {} : { reversed: true }),
                    affine:
                        createAffine(
                            1,
                            {
                                [lower]: -1,
                                [upper]: 1
                            }
                        )
                })
            );
        }
    }

    return [...measures, ...reversed];
}

/**
 * Recursión que avanza un índice hasta el final de un arreglo
 * (`F(A, i + 1)` mientras `i < Longitud(A)`): la medida es lo que falta,
 * `Longitud(A) - i`. Sólo con arreglos de longitud estable.
 */
function lengthMeasures(scalars, stableArrays) {
    return stableArrays.flatMap(array =>
        scalars
            .map(index =>
                Object.freeze({
                    kind: "length",
                    array,
                    index,
                    affine:
                        createAffine(
                            0,
                            {
                                [lengthSymbol(array)]: 1,
                                [index]: -1
                            }
                        )
                })
            )
    );
}

function relationForCall(
    measure,
    parameters,
    argumentsList
) {
    const bounded = boundedRelationForCall(
        measure,
        parameters,
        argumentsList
    );

    if (bounded !== undefined) {
        return bounded;
    }

    const relation = compareAffineReduction(
        measure.affine,
        substituteAffine(
            measure.affine,
            parameters,
            argumentsList
        )
    );

    if (relation == null) {
        return generalizedReductionForCall(
            measure,
            parameters,
            argumentsList
        );
    }

    return relation.kind === "division" &&
        floorsMeasuredArgument(
            measure,
            parameters,
            argumentsList
        )
        ? Object.freeze({
            ...relation,
            floor: true
        })
        : relation;
}

/**
 * Argumentos con un valor acotado (`salida(id, desde, hasta)`, como el valor
 * de PARTICION en quicksort): la nueva medida es afín en ese valor, así que
 * sus extremos están en las esquinas. Si en cada esquina la medida baja al
 * menos 1 o queda en una constante de caso base (0 o 1), la llamada progresa:
 * la medida del subproblema está entre 0 y la medida menos 1.
 *
 * Devuelve `undefined` si no hay valores acotados, `null` si no se demuestra
 * el progreso y una relación «bounded» si se demuestra. Los solucionadores de
 * recurrencias no la interpretan como un decremento exacto.
 */
function boundedRelationForCall(measure, parameters, argumentsList) {
    const exits = new Map();

    for (const argument of argumentsList) {
        collectBoundedValues(argument, exits);
    }

    if (exits.size === 0) {
        return undefined;
    }

    if (exits.size > 3) {
        return null;
    }

    let corners = [new Map()];

    for (const [id, bounds] of exits) {
        corners = corners.flatMap(corner => [
            new Map([...corner, [id, bounds.low]]),
            new Map([...corner, [id, bounds.high]])
        ]);
    }

    let smallest = Infinity;

    for (const corner of corners) {
        const next = substituteAffine(
            measure.affine,
            parameters,
            argumentsList.map(argument =>
                replaceBoundedValues(argument, corner)
            )
        );

        if (next == null) {
            return null;
        }

        const relation = compareAffineReduction(measure.affine, next);

        if (relation?.kind === "decrement" && relation.amount >= 1) {
            smallest = Math.min(smallest, relation.amount);
            continue;
        }

        const constantOnly =
            Object.values(next.coefficients).every(value => value === 0);

        if (!constantOnly || next.constant > 1 || next.constant < 0) {
            return null;
        }
    }

    // La medida del subproblema como función del valor acotado: con un
    // único valor, dos llamadas complementarias (q - p y r - q) suman la
    // medida menos uno.
    const symbolic = exits.size === 1
        ? substituteAffine(
            measure.affine,
            parameters,
            argumentsList.map(argument =>
                replaceBoundedValues(
                    argument,
                    new Map([[[...exits.keys()][0], Cost.symbol([...exits.keys()][0])]])
                )
            )
        )
        : null;

    return Object.freeze({
        kind: "bounded",
        amount: Number.isFinite(smallest) ? smallest : 1,
        split: exits.size === 1 ? [...exits.keys()][0] : null,
        next: symbolic
    });
}

function collectBoundedValues(expression, exits) {
    if (expression == null || typeof expression !== "object") {
        return;
    }

    if (Array.isArray(expression)) {
        expression.forEach(item => collectBoundedValues(item, exits));
        return;
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        expression.name === InternalCall.EXIT_VALUE &&
        expression.args?.length === 3 &&
        expression.args[0]?.kind === CostExpressionKind.SYMBOL
    ) {
        exits.set(expression.args[0].name, {
            low: expression.args[1],
            high: expression.args[2]
        });
        return;
    }

    for (const value of Object.values(expression)) {
        collectBoundedValues(value, exits);
    }
}

function replaceBoundedValues(expression, corner) {
    if (expression == null || typeof expression !== "object") {
        return expression;
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        expression.name === InternalCall.EXIT_VALUE &&
        corner.has(expression.args?.[0]?.name)
    ) {
        return corner.get(expression.args[0].name);
    }

    switch (expression.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(expression.terms.map(term => replaceBoundedValues(term, corner)));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(
                replaceBoundedValues(expression.left, corner),
                replaceBoundedValues(expression.right, corner)
            );
        case CostExpressionKind.PRODUCT:
            return Cost.product(expression.factors.map(factor => replaceBoundedValues(factor, corner)));
        case CostExpressionKind.GROUP:
            return Cost.group(replaceBoundedValues(expression.expression, corner));
        default:
            return expression;
    }
}

/**
 * Una división de la medida es entera cuando el argumento del parámetro medido
 * es `Piso(...)`: entonces la medida recorre enteros no negativos y alcanza
 * exactamente 0.
 */
function floorsMeasuredArgument(
    measure,
    parameters,
    argumentsList
) {
    if (measure?.kind !== "parameter") {
        return false;
    }

    let argument =
        argumentsList[
            parameters.indexOf(measure.parameter)
        ];

    while (argument?.kind === CostExpressionKind.GROUP) {
        argument = argument.expression;
    }

    const effect =
        argument?.kind === CostExpressionKind.CALL
            ? getStandardLibraryDefinition(argument.name)
                ?.symbolicEffect
            : null;

    return (
        effect?.kind ===
            StandardLibrarySymbolicEffect.ROUNDING &&
        effect.direction === "floor"
    );
}

const MEASURE_PREFERENCE = Object.freeze(["parameter", "interval", "length"]);

function compareMeasures(left, right) {
    if (left.kind !== right.kind) {
        return MEASURE_PREFERENCE.indexOf(left.kind) -
            MEASURE_PREFERENCE.indexOf(right.kind);
    }

    return measureWidth(left) -
        measureWidth(right);
}

function measureWidth(measure) {
    return Object.keys(
        measure.affine.coefficients
    ).length;
}
