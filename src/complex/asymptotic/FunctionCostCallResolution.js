import { CALLING, receivedArgument } from "../../standard-library/ArrayFunctions.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { callProfile, selectsLinearDescent } from "./CallProfile.js";
import { asCeiling, constantOrder, createUnknownOrder, isTight } from "./AsymptoticOrder.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import {
    FunctionCostScenario,
    instantiateFunctionCostSummary
} from "../function-summary/index.js";
import {
    InterproceduralProvenanceBuilder,
    InterproceduralResolutionKind
} from "../provenance/index.js";
import { allowedFunctionSymbols, definitionMeasure } from "./FunctionCostDefinitions.js";
import {
    isRecursiveDefinition,
    bestNeedsWitness,
    canResolveRecursiveBest,
    recursiveBestUnknown
} from "./RecursiveCostPolicy.js";
import { createContext } from "./AsymptoticContext.js";
import { resolveRecursiveScenario } from "./FunctionRecurrenceResolution.js";
import {
    buildOrderReplacements,
    firstUnknownReplacement
} from "./FunctionOrderComposition.js";
import { argumentsOutsideDomain, keyOfSmall, losesWork, smallParameters } from "./ArgumentDomain.js";
import { costNameOf, functionOfCost } from "../algebra/CostName.js";
import { resolveMutualScenario } from "./MutualRecurrenceResolution.js";

// Cada análisis tiene su propia caché, pila de llamadas y cadena de proveniencia.
function functionResolutionKey(
    name,
    args,
    scenario,
    semanticContextKey
) {
    return [
        semanticContextKey,
        scenario,
        name,
        ...args.map(
            canonicalCostExpressionKey
        )
    ].join("|");
}

function resolutionKindForOrder(
    order,
    fallback
) {
    return order?.code ===
        "CLRS_ASYMPTOTIC_CALL_ARGUMENT_MISSING"
        ? InterproceduralResolutionKind
            .INVALID_ARGUMENTS
        : fallback;
}
// Los testigos aritméticos de una función sólo se pueden reutilizar
// si el llamador conserva ambos grados de libertad. En otro contexto
// queda el techo universal, no la certeza de que se alcance.
function transferredEuclid(pair, parameters, args, classifier, context, scenario) {
    const a = args[parameters.indexOf(pair.dividend)];
    const b = args[parameters.indexOf(pair.divisor)];
    if (!a || !b) return null;
    if (scenario === FunctionCostScenario.LOWER || a.kind === "constant" || b.kind === "constant") {
        return constantOrder();
    }
    const factors = a.kind === "product" ? a.factors : [a];
    const variables = factors.filter(x => x.kind !== "constant" || !Number.isSafeInteger(x.value));
    if (b.kind === "symbol" && variables.length === 1 && variables[0].kind === "symbol" &&
        variables[0].name === b.name) return constantOrder();
    const order = classifier.classify(Cost.logarithm(Cost.sum([b, Cost.constant(1)])), context);
    return asCeiling(order);
}

/**
 * Con un argumento fuera del dominio de la función (ver ArgumentDomain.js) vale
 * el costo estructural con el argumento ya sustituido. El de cada caso extremo
 * sólo si se decidió sin suponer que los parámetros crecen; si no, queda el techo
 * del peor, que además es el mínimo si no hay ramas. Si los argumentos fijan el
 * camino (`isPathFixed`), basta con que no se pierda trabajo en él.
 *
 * @returns {object|null} Orden, o `null` si todos los argumentos son medidas.
 */
function resolveOutsideDomain({ definition, args, bindings, scenario, classifier, callerContext, isPathFixed }) {
    const { summary, node } = definition;
    const classify = (expression, context) => classifier.classify(expression, context);
    const { constants, bounded, decided, unbounded, disordered } = argumentsOutsideDomain(
        definition, name => args[summary.parameters.indexOf(name)], callerContext, classify
    );
    const losesPath = losesWork(definition, smallParameters(bindings, callerContext, classify));

    if (!unbounded && !disordered && (isPathFixed ? !losesPath : constants.size === 0 && !bounded)) {
        return null;
    }

    const uniform = canonicalCostExpressionKey(node.scenarioCost.best) ===
        canonicalCostExpressionKey(node.scenarioCost.worst);
    const equation = scenario === FunctionCostScenario.BEST && summary.best === node.boundedBest
        ? node.steadyBest
        : summary[scenario];
    const own = !unbounded && !decided && equation != null &&
        !(scenario === FunctionCostScenario.BEST && losesPath);

    if (scenario === FunctionCostScenario.LOWER && !uniform && !own) {
        return constantOrder();
    }

    const { expression } = instantiateFunctionCostSummary(
        own ? { ...summary, [scenario]: equation } : summary,
        args,
        own ? scenario : FunctionCostScenario.WORST,
        { allowMissing: true }
    );
    const order = classifier.classify(expression, callerContext);

    // Con ese argumento puede no cumplirse la condición de la rama más cara.
    return own || uniform ? order : asCeiling(order);
}

/** Lo que cuesta al menos una recursión sale de su propia recurrencia. */
function hasRecursiveFloor(definition) {
    return bestNeedsWitness(definition) ||
        isRecursiveDefinition(definition) &&
        !definition.callGraphComponent?.mutual &&
        canResolveRecursiveBest(definition) &&
        definition.earlyExitBest !== true;
}

/**
 * Lo que cuesta al menos una llamada, si no se calcula con el resumen de la función.
 * Una recursión mutua sólo aporta su mejor caso si no llama a otras: el de un
 * auxiliar puede ser únicamente una cota superior.
 */
function lowerBoundSummary({ definition, functions, resolveBest }) {
    const component = definition.callGraphComponent;

    if (!isRecursiveDefinition(definition) && definition.summary.lower != null) {
        return null;
    }

    const callsOthers = component?.mutual && component.names.some(member =>
        functions.get(member).node.callSites?.some(({ name }) =>
            functions.has(costNameOf(name)) && !component.names.includes(costNameOf(name))
        )
    );
    const best = component?.mutual && !callsOthers && canResolveRecursiveBest(definition)
        ? resolveBest()
        : null;

    return best != null && isTight(best) ? best : constantOrder();
}

/** Por qué no se sabe lo que cuesta llamar a una función que no es ni del programa ni de una biblioteca: la tiene una variable. */
const explainUnknownCallee = name => CALLING.has(name)
    ? `El costo de ${name} es el de la función que recibe, con cada elemento, y aquí no se sabe cuál es.`
    : receivedArgument(name) !== null
    ? `El costo de ${name} es el de la función que recibe, y aquí no se sabe cuál es, con qué se la llama o cuánta memoria libera si falla.`
    : `No se sabe lo que cuesta «${withoutInternalMark(name)}» aquí: puede ser otra función cada vez, o cambiar variables de la que la contiene.`;

function resolveFunctionCost({
    classifier,
    recurrenceSolver,
    mutualRecurrenceSolver,
    name,
    args,
    callerContext,
    scenario,
    callExpression,
    root,
    functions,
    state,
    resolveFunction
}) {
    const definition =
        functions.get(name);
    const provenance =
        state.provenance.begin({
            callee: name,
            caller:
                callerContext?.functionName ??
                null,
            parentId:
                callerContext?.provenanceId ??
                null,
            scenario,
            arguments: args,
            call: callExpression,
            root,
            location:
                definition?.node.location ??
                callerContext?.functionLocation ??
                null
        });

    if (definition == null) {
        const order = createUnknownOrder(
            "CLRS_ASYMPTOTIC_CALL_UNRESOLVED",
            explainUnknownCallee(functionOfCost(name))
        );

        state.provenance.complete(
            provenance,
            {
                kind:
                    InterproceduralResolutionKind
                        .MISSING_FUNCTION,
                order
            }
        );

        return order;
    }

    // Una simplificación puede unir llamadas iguales de ramas distintas.
    // No transferir la condición de un único sitio en ese caso.
    const sites = functions.get(callerContext?.functionName)?.node?.callSites;
    const unique = sites?.filter(site => costNameOf(site.name) === name).length === 1;
    const profile = !root && !isRecursiveDefinition(definition) && !definition.callGraphComponent?.mutual
        ? callProfile(definition, args, callerContext, unique ? callExpression : null) : null;
    const instantiation =
        instantiateFunctionCostSummary(
            profile?.equation ? { ...definition.summary, [scenario]: profile.equation } : definition.summary,
            args,
            scenario,
            {
                allowMissing: true
            }
        );

    state.provenance.instantiate(
        provenance,
        {
            parameters:
                definition.summary.parameters,
            bindings:
                instantiation.bindings,
            extraArguments:
                instantiation.extraArguments,
            missing:
                instantiation.missing,
            expression:
                instantiation.expression,
            location:
                definition.node.location
        }
    );

    if (!instantiation.complete) {
        const order = createUnknownOrder(
            instantiation.code,
            `${name}: ${instantiation.message}`
        );

        state.provenance.complete(
            provenance,
            {
                kind:
                    InterproceduralResolutionKind
                        .INVALID_ARGUMENTS,
                order
            }
        );

        return order;
    }

    const pair = definition.node.euclidean ?? definition.recurrenceScenario?.euclidean;
    if (!root && pair) {
        const order = transferredEuclid(pair, definition.summary.parameters, args, classifier, callerContext, scenario);
        if (order) {
            state.provenance.complete(provenance, {
                kind: InterproceduralResolutionKind.SUMMARY, method: "euclidean-bindings", order
            });
            return order;
        }
    }

    const linear = root ? null : selectsLinearDescent(definition, args, callerContext);
    const cacheKey =
        functionResolutionKey(
            name,
            args,
            scenario,
            (callerContext?.semanticKey ?? "root") + (profile?.key ?? "") +
                (linear == null ? "" : "|linear:" + linear)
        );

    if (state.cache.has(cacheKey)) {
        const order = state.cache.get(
            cacheKey
        );

        state.provenance.complete(
            provenance,
            {
                kind:
                    InterproceduralResolutionKind
                        .CACHE,
                order,
                reusedFrom:
                    state.resolutionByCacheKey
                        .get(cacheKey) ??
                    null
            }
        );

        return order;
    }

    const outside = root || isRecursiveDefinition(definition) || definition.callGraphComponent?.mutual
        ? null
        : resolveOutsideDomain({
            definition, args, bindings: instantiation.bindings, scenario, classifier,
            isPathFixed: profile?.equation != null,
            // Las llamadas que haga dentro son suyas, no de quien la llama.
            callerContext: { ...callerContext, functionName: name, provenanceId: provenance.id }
        });

    if (outside != null) {
        state.cache.set(cacheKey, outside);
        state.resolutionByCacheKey.set(cacheKey, provenance.id);
        state.provenance.complete(provenance, {
            kind: InterproceduralResolutionKind.SUMMARY,
            method: "substituted-arguments",
            order: outside
        });

        return outside;
    }

    // La conservación sólo se acredita con el trabajo local del peor caso,
    // también cuando un llamador pide primero el mejor.
    if (scenario === FunctionCostScenario.BEST &&
        definition.recurrenceScenario?.partitionCandidate &&
        definition.node.recurrenceAnalysis == null) {
        resolveFunction(name, args, callerContext, FunctionCostScenario.WORST, callExpression);
    }

    if (
        scenario ===
            FunctionCostScenario.BEST &&
        isRecursiveDefinition(definition) &&
        !canResolveRecursiveBest(
            definition
        )
    ) {
        const order = recursiveBestUnknown(
            name
        );

        state.cache.set(cacheKey, order);
        state.resolutionByCacheKey.set(
            cacheKey,
            provenance.id
        );
        state.provenance.complete(
            provenance,
            {
                kind:
                    InterproceduralResolutionKind
                        .SUMMARY,
                method:
                    "best-scenario-soundness-firewall",
                order
            }
        );

        return order;
    }

    if (scenario === FunctionCostScenario.LOWER && !hasRecursiveFloor(definition)) {
        const order = lowerBoundSummary({
            definition, functions, resolveBest: () => resolveFunction(
                name, args, callerContext, FunctionCostScenario.BEST, callExpression
            )
        });

        if (order != null) {
            state.cache.set(cacheKey, order);
            state.resolutionByCacheKey.set(cacheKey, provenance.id);
            state.provenance.complete(provenance, {
                kind: InterproceduralResolutionKind.SUMMARY,
                method: "lower-bound-summary",
                order
            });

            return order;
        }
    }

    if (
        definition.callGraphComponent
            ?.mutual
    ) {
        const mutualOrder =
            resolveMutualScenario({
                classifier,
                mutualRecurrenceSolver,
                definition,
                instantiation,
                callerContext,
                functions,
                state,
                resolveFunction,
                provenanceId:
                    provenance.id,
                provenanceRecord:
                    provenance,
                scenario
            });

        state.cache.set(
            cacheKey,
            mutualOrder
        );
        state.resolutionByCacheKey.set(
            cacheKey,
            provenance.id
        );
        state.provenance.complete(
            provenance,
            {
                kind:
                    resolutionKindForOrder(
                        mutualOrder,
                        InterproceduralResolutionKind
                            .MUTUAL_RECURSION
                    ),
                order: mutualOrder,
                method:
                    definition.node
                        .recurrenceAnalysis
                        ?.method ??
                    null
            }
        );

        return mutualOrder;
    }

    const active =
        state.active[scenario];

    if (active.has(name)) {
        const order = createUnknownOrder(
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            `La función de costo ${name} participa en una recurrencia o ciclo de llamadas que todavía no puede resolverse.`
        );

        state.provenance.complete(
            provenance,
            {
                kind:
                    InterproceduralResolutionKind
                        .ACTIVE_CYCLE,
                order
            }
        );

        return order;
    }

    // Con salida temprana, el mejor caso es una expresión no recursiva.
    if (
        definition.summary
            .directRecursion.worst &&
        !(
            scenario === FunctionCostScenario.BEST &&
            definition.earlyExitBest === true
        )
    ) {
        const solved =
            resolveRecursiveScenario({
                functions,
                classifier,
                recurrenceSolver,
                name,
                definition,
                instantiation,
                callerContext,
                state,
                resolveFunction,
                provenanceId:
                    provenance.id,
                provenanceRecord:
                    provenance,
                scenario,
                // Quien llama fijó qué rama toma la recursión.
                branch: linear == null ? null :
                    linear ? FunctionCostScenario.WORST : FunctionCostScenario.BEST
            });
        // Sin un orden ajustado, sólo se sabe que cuesta una constante.
        const recursiveOrder = scenario === FunctionCostScenario.LOWER && !isTight(solved)
            ? constantOrder()
            : solved;

        state.cache.set(
            cacheKey,
            recursiveOrder
        );
        state.resolutionByCacheKey.set(
            cacheKey,
            provenance.id
        );
        state.provenance.complete(
            provenance,
            {
                kind:
                    resolutionKindForOrder(
                        recursiveOrder,
                        InterproceduralResolutionKind
                            .DIRECT_RECURSION
                    ),
                order: recursiveOrder,
                method:
                    definition.node
                        .recurrenceAnalysis
                        ?.method ??
                    null
            }
        );

        return recursiveOrder;
    }

    active.add(name);

    let order;
    let summaryResolution = null;

    try {
        summaryResolution =
            resolveParametricSummary({
                classifier,
                name,
                definition,
                scenario,
                state,
                resolveFunction,
                profile,
                lowestValues: smallParameters(instantiation.bindings, callerContext, (expression, context) =>
                    classifier.classify(expression, context)
                ),
                provenanceId:
                    provenance.id
            });
        const abstractOrder =
            summaryResolution.order;
        const replacements =
            buildOrderReplacements(
                classifier,
                definition,
                instantiation,
                callerContext,
                null,
                abstractOrder,
                state.provenance,
                provenance
            );
        const invalid =
            firstUnknownReplacement(
                replacements
            );

        order = !abstractOrder.known
            ? abstractOrder
            : invalid ??
                composeAsymptoticOrder(
                    abstractOrder,
                    replacements
                );
    } finally {
        active.delete(name);
    }

    state.cache.set(
        cacheKey,
        order
    );
    state.resolutionByCacheKey.set(
        cacheKey,
        provenance.id
    );
    state.provenance.complete(
        provenance,
        {
            kind:
                resolutionKindForOrder(
                    order,
                    InterproceduralResolutionKind
                        .SUMMARY
                ),
            order,
            method:
                profile?.equation ? "guarded-call-path" : summaryResolution?.cacheHit
                    ? "parametric-summary-cache"
                    : "parametric-summary",
            reusedFrom:
                summaryResolution
                    ?.reusedFrom ?? null
        }
    );

    return order;
}

function resolveParametricSummary(options) {
    const {
        classifier, name, definition, scenario, state, resolveFunction, profile, lowestValues, provenanceId
    } = options;
    const key = [scenario, name, profile?.key ?? "", keyOfSmall(lowestValues)].join(":");
    const cached = state.summaryCache.get(key);

    if (cached != null) {
        return Object.freeze({
            order: cached,
            cacheHit: true,
            reusedFrom:
                state.summaryResolutionByKey
                    .get(key) ?? null
        });
    }

    const context = createContext({
        bounds: definition.bounds,
        resolveFunction,
        functionName: name,
        functionLocation:
            definition.node.location,
        provenanceId,
        measure:
            definitionMeasure(definition),
        sizeNormalizer:
            definition.sizeNormalizer,
        allowedSymbols:
            allowedFunctionSymbols(
                definition
            ),
        relationalContext:
            definition.relationalContext,
        worstCallees:
            definition.node.untransferredCallees?.best,
        lowestValues,
        scenario,
        state
    });
    if (profile) {
        context.callProfile = profile;
        context.semanticKey += "|" + profile.key;
    }
    const order = scenario === FunctionCostScenario.BEST && losesWork(definition, lowestValues)
        ? asCeiling(resolveParametricSummary({ ...options, scenario: FunctionCostScenario.WORST }).order)
        : classifier.classify(profile?.equation ?? definition.summary[scenario], context);

    state.summaryCache.set(key, order);
    state.summaryResolutionByKey.set(
        key,
        provenanceId
    );

    return Object.freeze({
        order,
        cacheHit: false,
        reusedFrom: null
    });
}

export function createFunctionCostResolution({
    classifier,
    recurrenceSolver,
    mutualRecurrenceSolver,
    functions,
    componentSystems
}) {
    const resolutionState = {
        cache: new Map(),
        resolutionByCacheKey:
            new Map(),
        active: {
            best: new Set(),
            worst: new Set(),
            lower: new Set()
        },
        recurrenceCache:
            new Map(),
        summaryCache:
            new Map(),
        summaryResolutionByKey:
            new Map(),
        componentCache:
            new Map(),
        componentSystems,
        componentRecords: [],
        recurrenceRecords: [],
        provenance:
            new InterproceduralProvenanceBuilder(),
        nextContextId: 0
    };
    const resolverWith = state => {
        const resolveFunction =
            (
                name,
                args = [],
                callerContext = null,
                scenario =
                    FunctionCostScenario.WORST,
                callExpression = null,
                options = {}
            ) =>
                resolveFunctionCost({
                    classifier,
                    recurrenceSolver,
                    mutualRecurrenceSolver,
                    name,
                    args,
                    callerContext,
                    scenario,
                    callExpression,
                    root:
                        options.root === true,
                    functions,
                    state,
                    resolveFunction
                });

        return {
            resolveFunction,
            createContext: options => createContext({ ...options, resolveFunction, state })
        };
    };
    const resolver = resolverWith(resolutionState);
    // Para preguntar por el costo de una llamada sin que la consulta quede en la
    // proveniencia ni en las cachés de la que se publica.
    const probeState = {
        ...resolutionState,
        cache: new Map(),
        resolutionByCacheKey: new Map(),
        summaryCache: new Map(),
        summaryResolutionByKey: new Map(),
        provenance: new InterproceduralProvenanceBuilder()
    };
    const probe = resolverWith(probeState);

    resolutionState.probe = probeState.probe = {
        resolveFunction: probe.resolveFunction,
        state: probeState
    };

    return {
        ...resolver,
        createProbeContext: probe.createContext,
        recurrenceRecords: resolutionState.recurrenceRecords,
        componentRecords: resolutionState.componentRecords,
        buildProvenance: () => resolutionState.provenance.build()
    };
}
