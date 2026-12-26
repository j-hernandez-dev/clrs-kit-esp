import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { FunctionCostScenario, instantiateFunctionCostSummary } from "../function-summary/index.js";
import { measuredParameters } from "../recurrence/LevelToll.js";
import { keptByLevels } from "../scenario/WitnessTransfer.js";
import {
    argumentsOutsideDomain,
    keyOfSmall,
    losesWork,
    recursionOutsideDomain,
    smallParameters
} from "./ArgumentDomain.js";
import { createContext } from "./AsymptoticContext.js";
import { asCeiling, constantOrder } from "./AsymptoticOrder.js";
import { attachBestRecurrenceAnalysis, attachBestScenarioCost } from "./CostAnalysisMetadata.js";
import { definitionMeasure } from "./FunctionCostDefinitions.js";
import { isConstantGrowthTerm } from "./GrowthTerm.js";
import { bestOfLevels, ordersWithConstants } from "./RecursionWitnesses.js";
import { isRecursiveDefinition, recursiveBestUnknown } from "./RecursiveCostPolicy.js";
import { lowestLevels } from "../recurrence/FinalLevels.js";

/** Recurrencias cuyo trabajo por nivel depende de otros parámetros, y las que reciben constantes. */

/** Anota qué conserva la recursión de estas funciones de un nivel al siguiente. */
export function attachLevels(definitions) {
    const levels = keptByLevels(
        definitions.map(({ node }) => node),
        node => measuredParameters(definitionMeasure(
            definitions.find(definition => definition.node === node)
        ))
    );

    for (const { node } of definitions) {
        Object.defineProperty(node, "levels", { value: levels });
    }
}

/**
 * Parámetros ajenos a la medida que reciben una constante y de los que depende el
 * costo.
 */
export function constantArguments(definition, instantiation, classifier, callerContext) {
    const measured = new Set(measuredParameters(definitionMeasure(definition)));
    const { constants } = outsideDomainOf(definition, instantiation, classifier, callerContext);

    return new Map([...constants].filter(([name]) => !measured.has(name)));
}

function outsideDomainOf(definition, { bindings }, classifier, callerContext, except = new Set()) {
    const given = new Map(bindings.map(({ name, expression }) => [name, expression]));

    return argumentsOutsideDomain(
        definition,
        name => except.has(name) ? null : given.get(name),
        callerContext,
        (expression, context) => classifier.classify(expression, context)
    );
}

export function resolveWithConstants(constants, options) {
    const { name, definition, state } = options;
    const scenarios = [FunctionCostScenario.WORST, FunctionCostScenario.LOWER]
        .filter(item => !state.active[item].has(name));

    scenarios.forEach(item => state.active[item].add(name));

    try {
        return ordersWithConstants(
            definition.node,
            levelSolution(definition, createLevelSolver({ ...options, constants })),
            ![...constants.keys()].some(parameter => definition.node.scaleDecided?.has(parameter))
        );
    } finally {
        scenarios.forEach(item => state.active[item].delete(name));
    }
}

/**
 * Cota superior de una recursión que recibe valores pequeños en parámetros ajenos a
 * su medida, o `null` si no cambian lo que cuesta.
 */
export function ceilingWithSmallValues(options) {
    const { classifier, definition, instantiation, callerContext, name, state } = options;
    const classify = (expression, context) => classifier.classify(expression, context);
    const measured = new Set(measuredParameters(definitionMeasure(definition)));
    const small = new Map([...smallParameters(instantiation.bindings, callerContext, classify)]
        .filter(([parameter]) => !measured.has(parameter)));
    const { WORST } = FunctionCostScenario;

    if (state.active[WORST].has(name) || !losesWork(definition, small)) {
        return null;
    }

    const key = ["small", name, keyOfSmall(small)].join(":");

    if (!state.recurrenceCache.has(key)) {
        state.active[WORST].add(name);

        try {
            const { order } = createLevelSolver({ ...options, lowestValues: small })(
                definition.node.costExpression, WORST
            );

            state.recurrenceCache.set(key, asCeiling(order));
        } finally {
            state.active[WORST].delete(name);
        }
    }

    return state.recurrenceCache.get(key);
}

/** Lo que queda del orden de una recursión con los argumentos de quien la llama. */
export function withinDomain({
    order, definition, instantiation, replacements, classifier, callerContext, scenario, resolveFunction,
    branchIsFixed = false, lostConstants = false
}) {
    const measured = new Set(measuredParameters(definitionMeasure(definition)));
    const { constants } = outsideDomainOf(definition, instantiation, classifier, callerContext);
    // El signo de la medida ya cuenta al sustituirla.
    const { unbounded, disordered } = outsideDomainOf(
        definition, instantiation, classifier, callerContext, measured
    );
    const decided = [...constants.keys()].some(name =>
        measured.has(name) && definition.node.scaleDecided?.has(name)
    );
    // Con una medida que no crece (`F(0, n)`) la recursión puede quedarse en su
    // caso base, sin el trabajo de ningún nivel.
    const still = replacements.get(MEASURE_NAME)?.terms.every(isConstantGrowthTerm) === true &&
        !order.terms.every(isConstantGrowthTerm);

    return recursionOutsideDomain(
        order,
        scenario,
        { constant: decided && !branchIsFixed || still, unbounded: unbounded || disordered || lostConstants },
        () => resolveFunction(
            definition.summary.name,
            definition.summary.parameters.map(name =>
                instantiation.bindings.find(binding => binding.name === name)?.expression
            ),
            callerContext,
            FunctionCostScenario.WORST
        )
    );
}

/**
 * Parámetros de los que depende una magnitud del costo: ella misma, los dos
 * extremos de un segmento (`r - p`) o el arreglo cuya longitud nombra. `null`
 * si no se reconoce.
 */
function parametersBehind(definition, variable) {
    const { parameters } = definition.summary;
    const names = variable.split(" - ");

    if (names.every(name => parameters.includes(name))) {
        return names;
    }

    const size = definition.sizeNormalizer?.entries()
        .find(entry => entry.alias === variable)?.expression;
    const behind = size == null
        ? []
        : [...expressionSymbols(size)].filter(name => parameters.includes(name));

    return behind.length === 0 ? null : behind;
}

/**
 * Resuelve la recurrencia de una función con distintos costos por nivel y, si
 * se indican, con `constants` en algunos de sus parámetros.
 *
 * @returns {{ (equation: object, scenario: string, options?: object): object,
 *   classify: (expression: object, scenario: string) => object }}
 */
export function createLevelSolver({
    functions, classifier, recurrenceSolver, name, definition, state, resolveFunction, provenanceId,
    constants = new Map(), lowestValues = new Map()
}) {
    const { node, recurrenceDefinition } = definition;
    const measure = recurrenceDefinition?.measure ?? null;
    const contexts = new Map();
    const contextOf = (scenario, changes) => {
        const key = `${scenario}:${changes == null ? "large" : "small"}`;

        if (!contexts.has(key)) {
            contexts.set(key, createContext({
                bounds: definition.bounds,
                resolveFunction,
                functionName: name,
                functionLocation: node.location,
                provenanceId,
                measure,
                sizeNormalizer: definition.sizeNormalizer,
                worstCallees: node.untransferredCallees?.best,
                lowestValues,
                scenario,
                state,
                ...changes
            }));
        }

        return contexts.get(key);
    };
    const classify = (expression, scenario, changes) => classifier.classify(
        constants.size === 0 ? expression : substituteCostExpression(expression, constants),
        contextOf(scenario, changes)
    );
    const small = smallLevelContext(state, lowestValues)(measure);

    return Object.assign((equation, scenario, { lowerBound = false } = {}) =>
        recurrenceSolver.solve(equation, {
            functionName: name,
            classify: expression => classify(expression, scenario),
            classifySmall: expression => classify(expression, scenario, small),
            measure,
            soundness: definition.recurrenceScenario ?? recurrenceDefinition?.soundness ?? null,
            scenario,
            lowerBound,
            parametersBehind: variable => parametersBehind(definition, variable),
            costOf: helperCosts(functions),
            constants: new Set(constants.keys()),
            location: node.location
        }), {
        classify,
        smallLevels: expression => recurrenceSolver.solveSmallLevels(expression, node.costExpression, {
            functionName: name,
            classifySmall: toll => classify(toll, FunctionCostScenario.WORST, small),
            measure
        })
    });
}

/**
 * Lo que cambia en el contexto de un nivel si se cuentan los de medida pequeña. Es
 * una consulta: no deja constancia de las llamadas que clasifica.
 */
export function smallLevelContext({ probe }, lowestValues = new Map()) {
    return measure => ({
        ...probe,
        provenanceId: null,
        lowestValues: new Map([...lowestValues, ...lowestLevels(measure)])
    });
}

/** Costo de peor caso de cada llamada a un auxiliar; `null` si es recursivo. */
export function helperCosts(functions) {
    return call => {
        const definition = functions.get(call.name);

        if (definition == null || isRecursiveDefinition(definition)) {
            return null;
        }

        const { complete, expression } = instantiateFunctionCostSummary(
            definition.summary, call.args, FunctionCostScenario.WORST, { allowMissing: true }
        );

        return complete ? expression.right ?? expression : null;
    };
}

/** `T(…) = expression`, o el costo directo si no vuelve a llamarse. */
export function levelSolution(definition, solve) {
    const equation = definition.node.costExpression;
    const withCost = expression => equation.kind === CostExpressionKind.RECURRENCE
        ? Cost.recurrence(equation.left, expression)
        : Cost.equation(equation.left, expression);

    return (expression, scenario, options) => {
        const solved = solve(withCost(expression), scenario, options);

        return solved.applicable
            ? { order: solved.order, analysis: solved.analysis }
            : { order: solve.classify(expression, scenario), analysis: null };
    };
}

/** Órdenes del mejor caso y de lo que cuesta al menos toda ejecución. */
export function resolveBestByWitness(definition, name, solve, state) {
    const { node } = definition;
    const best = bestOfLevels(node, name, levelSolution(definition, solve), solve.smallLevels);
    const orders = {
        [FunctionCostScenario.BEST]: best?.order ?? recursiveBestUnknown(name),
        [FunctionCostScenario.LOWER]: best?.lower ?? constantOrder()
    };

    for (const [scenario, order] of Object.entries(orders)) {
        state.recurrenceCache.set(`${scenario}:${name}`, order);
    }

    if (best != null && !Object.hasOwn(node, "bestByLevels")) {
        Object.defineProperty(node, "bestByLevels", { value: Object.freeze(best) });
        attachBestScenarioCost(node, Cost.equation(node.costExpression.left, best.expression));

        if (best.analysis != null) {
            attachBestRecurrenceAnalysis(node, best.analysis);
        }
    }

    return orders;
}
