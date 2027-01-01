import { exclusiveDescent } from "./ExclusiveDescent.js";
import { enumerationTree } from "./EnumerationTree.js";
import { euclideanRecursion } from "./EuclideanReduction.js";
import {
    classifyPathScale,
    hasEffectiveMeasureGuard,
    isBoundaryAlternative,
    RecurrencePathScale,
    worksOnlyWhenSmall
} from "./RecurrencePathScaleAnalysis.js";
import { collectLoopScaleFacts } from "./ConditionAtScale.js";
import {
    hasEqualityGuard,
    integerBoundary,
    isBoundaryCompatible,
    needsIntegerProof,
    pathBoundaryKind,
    roundedBoundary
} from "./RecursionBoundary.js";

export const RecurrenceBestStrategy =
    Object.freeze({
        SAME_RECURRENCE:
            "same-recurrence",
        ENVELOPE: "branch-envelope",
        // Lo decide una entrada testigo (ver RecursionWitnesses.js).
        WITNESS: "witness",
        UNKNOWN: "unknown"
    });

/**
 * Demuestra las obligaciones que conectan una transición recursiva con un
 * caso base para entradas cuyo tamaño crece. El análisis es deliberadamente
 * conservador: una guarda que sólo menciona otra entrada no se considera una
 * cota inferior de la medida.
 */
export function analyzeRecurrenceScenarios({
    name,
    recursiveNames = new Set([name]),
    measure,
    flow,
    transitions = []
}) {
    const normalizedNames =
        new Set(recursiveNames);
    const recursiveSites =
        flow?.callSites.filter(site =>
            normalizedNames.has(site.name)
        ) ?? [];
    const exits = flow?.exits ?? [];
    const loopScaleFacts =
        collectLoopScaleFacts(
            flow?.node,
            measure,
            flow?.ir
        );

    if (recursiveSites.length === 0) {
        return Object.freeze({
            kind:
                "recurrence-scenario-analysis",
            applicable: false,
            terminationProven: true,
            hasReachableBaseCase: true,
            measureWellFounded: true,
            boundaryCompatible: true,
            callsGuardedByMeasure: true,
            guardSeparatesBase: true,
            code: null,
            message: null,
            best: freezeBest({
                strategy:
                    RecurrenceBestStrategy
                        .UNKNOWN
            }),
            paths: Object.freeze([]),
            evidence: Object.freeze([])
        });
    }

    const joint = measure?.kind === "joint" && transitions.length > 0 &&
        transitions.every(step => step?.kind === "joint");
    const paths = exits.map((exit, index) => {
        const recursive = exit.calls.some(
            call => normalizedNames.has(call)
        );
        const scale = joint
            ? recursive ? RecurrencePathScale.UNBOUNDED : RecurrencePathScale.BOUNDARY
            : classifyPathScale(exit.constraints, measure, { recursive, loopScaleFacts });
        const guardedBoundary =
            !joint && !recursive &&
            isBoundaryAlternative(
                exit.constraints,
                recursiveSites,
                measure
            );
        const boundaryKind = scale === RecurrencePathScale.BOUNDARY || guardedBoundary
            ? joint ? "threshold" : pathBoundaryKind(exit.constraints, measure, loopScaleFacts)
            : null;

        return Object.freeze({
            id: `recurrence-path:${index}`,
            recursive,
            scale,
            worksOnlyWhenSmall: !joint && recursive &&
                worksOnlyWhenSmall(exit.constraints, measure, loopScaleFacts),
            boundaryKind,
            kind: exit.kind,
            constraints: exit.constraints,
            location: exit.location ?? null
        });
    });
    const basePaths = paths.filter(path =>
        !path.recursive
    );
    const recursivePaths = paths.filter(path =>
        path.recursive
    );
    const hasReachableBaseCase =
        basePaths.length > 0;
    const boundaryBaseCase =
        basePaths.some(path =>
            path.scale ===
                RecurrencePathScale.BOUNDARY ||
            path.boundaryKind != null
        );
    const discrete = transitions.every(step => step?.kind === "decrement" ||
        (step?.kind === "division" && step.floor && step.offset === 0 &&
            step.ratio > 0 && step.ratio < 1)) &&
        (transitions.some(step => step.kind === "division") ||
            basePaths.some(path => path.boundaryKind === "equality") ||
            hasEqualityGuard(recursiveSites, measure));
    const integerProof = discrete
        ? integerBoundary(recursiveSites, transitions, measure) : null;
    const boundaryCompatible = discrete ? integerProof != null :
        // Las de una recursión mutua se comprueban juntas (`MutualRecurrenceSolver.js`).
        (normalizedNames.size > 1 || !needsIntegerProof(transitions) ||
            roundedBoundary(recursiveSites, transitions, measure)) &&
        (normalizedNames.size === 1 && transitions.length > 0 && transitions.every(step => step?.rounded) || isBoundaryCompatible(
            basePaths,
            transitions,
            measure
        ));
    const unboundedRecursivePaths =
        recursivePaths.filter(path =>
            path.scale ===
                RecurrencePathScale.UNBOUNDED
        );
    // El trabajo de una rama que sólo se toma en los últimos niveles (`si k == 1`)
    // no es el de los demás.
    const sameWork = !recursivePaths.some(path => path.worksOnlyWhenSmall);
    const unboundedBasePaths =
        basePaths.filter(path =>
            path.scale ===
                RecurrencePathScale.UNBOUNDED
        );
    const unknownPaths = paths.filter(path =>
        path.scale ===
            RecurrencePathScale.UNKNOWN
    );
    const measureWellFounded =
        (joint || measure?.affine != null) &&
        boundaryBaseCase &&
        boundaryCompatible &&
        unboundedRecursivePaths.length > 0;
    const callsGuardedByMeasure =
        joint || recursiveSites.every(site =>
            hasEffectiveMeasureGuard(
                site.constraints,
                measure
            )
        );
    const guardSeparatesBase =
        boundaryBaseCase &&
        unboundedBasePaths.length === 0 &&
        unknownPaths.length === 0;
    const terminationProven =
        measureWellFounded &&
        hasReachableBaseCase &&
        callsGuardedByMeasure;
    // Con un reparto que depende de los datos (pivote), un único camino no
    // fija la recurrencia: el mejor caso no es el peor.
    const variableSplit = transitions.some(transition =>
        transition?.kind === "bounded"
    );
    const descent = terminationProven && guardSeparatesBase && normalizedNames.size === 1
        ? exclusiveDescent({ name, flow, measure, sites: recursiveSites, transitions }) : null;
    const enumeration = terminationProven && normalizedNames.size === 1 && recursiveSites.length === 1 &&
        transitions.length === 1 && transitions[0]?.kind === "decrement" && transitions[0].amount === 1
        ? enumerationTree(flow.node, measure) : null;
    const sameRecurrence = enumeration || terminationProven && guardSeparatesBase && !variableSplit &&
        (joint || unboundedRecursivePaths.length === 1 && sameWork);
    const euclidean = terminationProven && guardSeparatesBase &&
        transitions.length === 1 && transitions[0]?.kind === "euclid"
        ? euclideanRecursion(flow.node, measure) : null;
    // Con varios caminos recursivos el trabajo de cada nivel puede depender de
    // los datos: hace falta una entrada que lo abarate en todos.
    const byWitness = terminationProven && !variableSplit && !joint && !euclidean;
    const bestStrategy = descent
        ? descent === "mixed-envelope"
            ? RecurrenceBestStrategy.UNKNOWN
            : RecurrenceBestStrategy.ENVELOPE
        : sameRecurrence
            ? RecurrenceBestStrategy.SAME_RECURRENCE
            : byWitness
                ? RecurrenceBestStrategy.WITNESS
                : RecurrenceBestStrategy.UNKNOWN;
    const failure = terminationProven
        ? null
        : terminationFailure({
            name,
            measure,
            hasReachableBaseCase,
            measureWellFounded,
            boundaryCompatible,
            callsGuardedByMeasure,
            guardSeparatesBase,
            isRounded: transitions.some(step => step?.rounded && step.floor !== true)
        });

    return Object.freeze({
        kind:
            "recurrence-scenario-analysis",
        applicable: true,
        terminationProven,
        hasReachableBaseCase,
        measureWellFounded,
        boundaryCompatible,
        callsGuardedByMeasure,
        guardSeparatesBase,
        descent,
        enumeration,
        euclidean,
        partitionCandidate: variableSplit && terminationProven && guardSeparatesBase &&
            unboundedRecursivePaths.length === 1 && transitions.length === 2 &&
            transitions[0]?.split != null && transitions[0].split === transitions[1]?.split,
        code: failure?.code ?? null,
        message: failure?.message ?? null,
        best: freezeBest({
            strategy: bestStrategy,
            forcedAtScale: [
                RecurrenceBestStrategy.SAME_RECURRENCE,
                RecurrenceBestStrategy.ENVELOPE
            ].includes(bestStrategy),
            unboundedRecursivePaths:
                unboundedRecursivePaths.length,
            unboundedBasePaths:
                unboundedBasePaths.length,
            unknownPaths:
                unknownPaths.length
        }),
        paths: Object.freeze(paths),
        evidence: Object.freeze([
            ...(joint ? [measure.aggregation === "min"
                ? "Todas las coordenadas activas decrecen hasta que la primera alcanza su frontera."
                : "La suma de los excesos positivos disminuye entre dos constantes positivas hasta agotarse."] : []),
            ...(integerProof ? [integerProof] : []),
            ...(enumeration ? [
                enumeration.fan === "factorial"
                    ? "Hay una llamada por posición pendiente: con d posiciones quedan d! hojas."
                    : `Cada nivel ofrece ${enumeration.fan} opciones sin poda: con profundidad d hay ${enumeration.fan}^d hojas.`,
                enumeration.length
                    ? `Cada hoja recorre ${enumeration.length} posiciones. Ese costo se multiplica por el número de hojas.`
                    : "Las hojas y las aristas tienen costo constante."
            ] : []),
            ...(boundaryBaseCase
                ? [
                    "El caso base ocupa una frontera acotada de la medida recursiva."
                ]
                : []),
            ...(unboundedRecursivePaths.length > 0
                ? [
                    "La recursión permanece alcanzable cuando la medida tiende a infinito."
                ]
                : []),
            ...(callsGuardedByMeasure
                ? [
                    "Cada llamada del componente está protegida por una guarda efectiva sobre su medida."
                ]
                : []),
            ...(boundaryCompatible
                ? [
                    "Las transiciones no pueden saltar la frontera que detiene la recurrencia."
                ]
                : []),
            ...(bestStrategy ===
                RecurrenceBestStrategy
                    .SAME_RECURRENCE
                ? [
                    "El descenso demostrado obliga a evaluar la recurrencia también en el mejor caso."
                ]
                : [])
        ])
    });
}

function terminationFailure({
    name,
    measure,
    hasReachableBaseCase,
    measureWellFounded,
    boundaryCompatible,
    callsGuardedByMeasure,
    guardSeparatesBase,
    isRounded
}) {
    if (!hasReachableBaseCase) {
        return {
            code:
                "CLRS_RECURRENCE_BASE_CASE_UNPROVEN",
            message:
                `No se encontró un camino base alcanzable de ${name} que evite la llamada recursiva.`
        };
    }

    if (measure == null) {
        return {
            code:
                "CLRS_RECURRENCE_MEASURE_UNPROVEN",
            message:
                `No se encontró una medida bien fundada para demostrar que ${name} progresa hacia un caso base.`
        };
    }

    if (!callsGuardedByMeasure) {
        return {
            code:
                "CLRS_RECURRENCE_GUARD_UNRELATED",
            message:
                `Las guardas de la recursión de ${name} no restringen efectivamente la medida que disminuye.`
        };
    }

    if (!boundaryCompatible) {
        return {
            code:
                "CLRS_RECURRENCE_BASE_LATTICE_UNPROVEN",
            message: isRounded
                ? `Al redondear, ${name} puede volver a llamarse con el mismo valor antes de llegar al caso base. Comprueba qué recibe con valores pequeños, como 1 y 2.`
                : `No se demostró que las transiciones de ${name} alcancen la frontera exacta del caso base sin saltarla.`
        };
    }

    if (!measureWellFounded || !guardSeparatesBase) {
        return {
            code:
                "CLRS_RECURRENCE_WELL_FOUNDEDNESS_UNPROVEN",
            message:
                `No se demostró que la medida de ${name} esté acotada por una frontera base alcanzable.`
        };
    }

    return null;
}

function freezeBest(value) {
    return Object.freeze({
        strategy:
            value.strategy ??
            RecurrenceBestStrategy.UNKNOWN,
        forcedAtScale:
            value.forcedAtScale === true,
        unboundedRecursivePaths:
            value.unboundedRecursivePaths ?? 0,
        unboundedBasePaths:
            value.unboundedBasePaths ?? 0,
        unknownPaths:
            value.unknownPaths ?? 0
    });
}
