import { asCeiling, createUnknownOrder, sumOrders } from "../asymptotic/AsymptoticOrder.js";
import { measuredParameters, parameterMovements, tollOfAllLevels } from "./LevelToll.js";
import { RecurrenceExtractor } from "./RecurrenceExtractor.js";
import { createRecurrenceSystem } from "./RecurrenceSystem.js";
import { solveNormalizedSystem } from "./RecurrenceSystemGrowth.js";
import { expandSystemVariants } from "./RecurrenceSystemVariants.js";
import { approximatelyEqual, numericConstant } from "./TollAccumulation.js";
import { costOfBases, costOfSmallLevels, numberOfEnds } from "./FinalLevels.js";

export class RecurrenceSystemSolver {

    constructor(options = {}) {
        this.extractor =
            options.extractor ??
            new RecurrenceExtractor();
    }

    solve({
        componentSystem,
        definitions,
        classify,
        classifySmall = null,
        resolveRelation,
        hasBaseCase,
        costOf
    }) {
        const built =
            this.buildSystem({
                componentSystem,
                definitions,
                classify,
                resolveRelation,
                hasBaseCase,
                costOf
            });

        if (!built.ok) {
            return unsupportedResult(
                componentSystem,
                built.code,
                built.message,
                built.system ?? null
            );
        }

        const system = built.system;

        if (!system.hasBaseCase) {
            return unsupportedResult(
                componentSystem,
                "CLRS_CALL_GRAPH_BASE_CASE_UNPROVEN",
                "No se encontró un camino base sin llamadas internas dentro del componente recursivo.",
                system
            );
        }

        const expansion =
            expandSystemVariants(
                system
            );
        const options = {
            above: built.above,
            // Una magnitud sólo se puede seguir si todas las funciones la
            // reciben en un parámetro del mismo nombre.
            isShared: variable => system.names.every(name =>
                definitions.get(name).summary.parameters.includes(variable)
            )
        };
        const solutions = expansion.variants.map(variant => solveNormalizedSystem(variant, options));
        const failed =
            solutions.find(
                candidate =>
                    !candidate.order.known
            );

        if (failed != null) {
            return unsupportedResult(
                componentSystem,
                failed.order.code,
                failed.order.message,
                system
            );
        }

        const order = sumOrders([
            ...solutions.map(({ order: part, boundKind }) => boundKind === "upper" ? asCeiling(part) : part),
            ...finalLevels(expansion.variants, system, definitions, classifySmall, options)
        ]);

        if (!order.known) {
            return unsupportedResult(componentSystem, order.code, order.message, system);
        }

        const { boundKind } = order;
        const method =
            expansion.variants.length === 1
                ? solutions[0].method
                : expansion.truncated
                    ? "scc-branch-upper-envelope"
                    : "scc-branch-envelope";
        const characteristic =
            expansion.variants.length === 1
                ? solutions[0]
                    .characteristic ??
                    null
                : commonCharacteristic(
                    solutions
                );

        return Object.freeze({
            ...componentSystem,
            solved: true,
            ready: true,
            order,
            method,
            boundKind,
            tight:
                boundKind === "tight",
            characteristic,
            recurrenceSystem:
                system,
            code: null,
            message: null
        });
    }

    buildSystem({
        componentSystem,
        definitions,
        classify,
        resolveRelation,
        hasBaseCase,
        costOf
    }) {
        const recursiveNames =
            new Set(
                componentSystem.names
            );
        const equations = [];
        const relationKinds =
            new Set();

        for (
            const name
            of componentSystem.names
        ) {
            const definition =
                definitions.get(name);
            const measure =
                componentSystem.measures
                    .find(record =>
                        record.name === name
                    )?.measure ?? null;
            const forms =
                this.extractor.extract(
                    definition.summary.worst,
                    name,
                    {
                        recursiveNames,
                        resolveRelation:
                            call =>
                                resolveRelation(
                                    name,
                                    call
                                )
                    }
                );
            const invalid =
                forms.find(form =>
                    form.code != null
                );

            if (invalid != null) {
                return failure(
                    invalid.code,
                    invalid.message
                );
            }

            const normalizedForms = [];

            for (const form of forms) {
                const terms = [];

                for (const term of form.terms) {
                    const coefficient =
                        numericConstant(
                            term.coefficient
                        );

                    if (
                        coefficient == null ||
                        !Number.isFinite(
                            coefficient
                        ) ||
                        coefficient < 0
                    ) {
                        return failure(
                            "CLRS_RECURRENCE_SYSTEM_COEFFICIENT_UNSUPPORTED",
                            "Los coeficientes de un sistema de recurrencias deben ser constantes no negativas."
                        );
                    }

                    if (coefficient === 0) {
                        continue;
                    }

                    relationKinds.add(
                        term.relation.kind
                    );
                    terms.push({
                        callee:
                            term.call.name,
                        coefficient,
                        relation:
                            term.relation,
                        call: term.call
                    });
                }

                normalizedForms.push({
                    recursive:
                        terms.length > 0,
                    toll: form.toll,
                    terms
                });
            }

            const recursiveForms =
                normalizedForms.filter(
                    form =>
                        form.recursive
                );

            if (recursiveForms.length === 0) {
                return failure(
                    "CLRS_CALL_GRAPH_SYSTEM_UNRESOLVED",
                    `La ecuación de ${name} no contiene una transición interna analizable.`
                );
            }

            const enveloped =
                recursiveForms.length > 1;

            equations.push({
                name,
                measure,
                forms:
                    normalizedForms,
                transitionTerms:
                    recursiveForms.flatMap(
                        form => form.terms
                    ),
                enveloped
            });
        }

        const above = classifyTolls(equations, definitions, classify, costOf);
        const reductionKind =
            relationKinds.size === 1
                ? [...relationKinds][0]
                : "mixed";
        const system =
            createRecurrenceSystem({
                componentId:
                    componentSystem
                        .component.id,
                names:
                    componentSystem.names,
                equations,
                reductionKind,
                hasBaseCase:
                    componentSystem.names
                        .some(name =>
                            hasBaseCase(
                                name,
                                recursiveNames
                            )
                        ),
                boundKind: "tight"
            });

        return {
            ok: true,
            system,
            above
        };
    }
}

/** Lo que cuestan los casos base y lo que añaden los niveles pequeños (ver FinalLevels.js). */
function finalLevels(variants, system, definitions, classifySmall, options) {
    const ends = numberOfEnds(variants.map(variant => ({
        total: Math.max(...variant.equations.map(({ transitionTerms }) =>
            transitionTerms.reduce((total, { coefficient }) => total + coefficient, 0)
        )),
        solve: toll => solveNormalizedSystem({
            ...variant,
            equations: variant.equations.map(equation => ({
                ...equation,
                forms: equation.forms.map(form => ({ ...form, tollOrder: toll }))
            }))
        }, options).order
    })));
    const onlySmall = system.names.every(name =>
        definitions.get(name).recurrenceScenario?.guardSeparatesBase === true
    );

    const forms = system.equations.flatMap(({ name, measure, forms: alternatives }) =>
        alternatives.map(form => ({ ...form, name, measure }))
    );
    const bases = forms.filter(form => !form.recursive).map(form => form.tollOrder);
    const small = classifySmall == null ? [] : forms
        .filter(form => form.recursive)
        .map(({ name, measure, toll, tollOrder }) =>
            costOfSmallLevels(tollOrder, classifySmall(name, toll, measure), ends)
        );

    return [...costOfBases(bases, ends, { onlySmall }), ...small.filter(order => order != null)];
}

/**
 * Anota el trabajo que acota a todos los niveles en cada alternativa.
 *
 * @returns {boolean} Algún nivel puede trabajar menos.
 */
function classifyTolls(equations, definitions, classify, costOf) {
    const parametersOf = name => definitions.get(name).summary.parameters;
    const movements = parameterMovements(equations.map(({ name, measure, forms }) => ({
        name,
        measure,
        parameters: parametersOf(name),
        calls: forms.flatMap(({ terms }) =>
            terms.map(({ callee, call }) => ({ callee, args: call.args }))
        )
    })));
    let above = false;

    for (const { name, measure, forms } of equations) {
        for (const form of forms) {
            const toll = tollOfAllLevels(form.toll, movements.get(name), {
                classify: expression => classify(name, expression, measure),
                parametersBehind: variable => parametersOf(name).includes(variable) ? [variable] : null,
                measured: measuredParameters(measure),
                costOf
            });

            form.tollOrder = toll.order;
            above ||= toll.above;
        }
    }

    return above;
}

function commonCharacteristic(solutions) {
    const values =
        solutions.map(
            candidate =>
                candidate.characteristic
        );
    const first = values[0];

    return (
        first != null &&
        values.every(value =>
            value != null &&
            approximatelyEqual(
                value,
                first
            )
        )
    )
        ? first
        : null;
}

function unsupportedResult(
    componentSystem,
    code,
    message,
    recurrenceSystem
) {
    return Object.freeze({
        ...componentSystem,
        solved: false,
        ready: false,
        order:
            createUnknownOrder(
                code,
                message
            ),
        method: null,
        boundKind:
            recurrenceSystem
                ?.boundKind ??
            null,
        tight: false,
        characteristic: null,
        recurrenceSystem,
        code,
        message
    });
}

function failure(code, message) {
    return {
        ok: false,
        code,
        message,
        system: null
    };
}
