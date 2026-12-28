import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { isLengthSymbol, lengthSymbol } from "../../standard-library/LibraryNames.js";
import { affineForm } from "../algebra/AffineForm.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { mentionsCall } from "../algebra/CostExpressionParts.js";
import { costNameOf } from "../algebra/CostName.js";
import { BlockCostNode } from "../BlockCostNode.js";
import { stateSpaceOracles } from "../iteration/StateSpaceAnalysis.js";
import { containerParameters, MeasureStability } from "../iteration/MeasureStability.js";
import { indexGrowthScaleFacts } from "../recurrence/IndexGrowthMeasure.js";
import { createFactEnvironment } from "../scenario/FactTransfer.js";
import { createScenarioCost } from "../scenario/index.js";
import { createInputWitnessOracles } from "../scenario/InputWitness.js";
import { loopGuardResolver } from "../scenario/LoopInvariants.js";
import {
    callSiteData,
    derivedNames,
    parametersThatLoseWork,
    scaleDecidedParameters
} from "../scenario/WitnessTransfer.js";
import { assignedVariables, changedContents } from "../scenario/WrittenVariables.js";
import { attachExecutionBounds } from "./CostNodeMetadata.js";
import { normalizeEarlyReturns } from "./EarlyReturns.js";
import { analyzeFunctionInputs } from "../scenario/FunctionInputs.js";

/** Lo que el análisis sabe de la función que recorre. */
const FUNCTION_STATE = Object.freeze([
    "factContext", "factEnvironment", "inputFacts", "loopTruth", "lostWork",
    "measures", "oracleFacts", "oracles", "useReturnFacts"
]);

/**
 * Nodo de costo de una función, con lo que después necesitan la recurrencia, los
 * testigos y quien la llame.
 *
 * @param {object} visitor Análisis en curso (ver `CostAnalysisVisitor.js`).
 * @param {object} statement
 */
export function functionCost(visitor, statement) {
    const outer = Object.fromEntries(FUNCTION_STATE.map(name => [name, visitor[name]]));

    try {
        enterFunction(visitor, statement);

        return functionNode(visitor, statement);
    } finally {
        Object.assign(visitor, outer);
    }
}

function enterFunction(visitor, statement) {
    const { controlFlowAnalysis, functions, references, structuralMeasures } = visitor;
    const flow = controlFlowAnalysis?.getFunction(statement);
    const inputs = visitor.inputs.get(statement) ?? analyzeFunctionInputs(statement, flow?.ir);
    // Cada arreglo ordenable empieza con la identidad de orígenes. En una
    // recursión sobre un intervalo [p, r], la medida crece con la entrada:
    // a escala, r - p ≥ 1 (como n > 0 para una medida simple).
    const measure = visitor.recurrenceInputAnalysis
        ?.getFunction?.(costNameOf(statement.identifier.name))
        ?.measure ?? null;
    const factOptions = {
        references,
        parameterArrays: inputs.arrayParameters,
        readOnlyCalls: visitor.readOnlyCalls,
        lengthPreservingCalls: visitor.lengthPreservingCalls,
        returnRanges: visitor.returnRanges,
        arrayEffects: visitor.arrayEffects,
        isReachable: node => controlFlowAnalysis?.isReachable(node?.normalizedFrom ?? node) ?? true
    };

    visitor.inputFacts = inputs;
    visitor.oracleFacts = new Map();
    visitor.lostWork = [];
    visitor.oracles = stateSpaceOracles(
        statement, functions, createInputWitnessOracles(statement, inputs), visitor.stateSpaces
    );
    visitor.measures = new MeasureStability(
        functions, references, containerParameters(statement), inputs.stableRows, structuralMeasures, visitor.valueOf
    );
    visitor.factEnvironment = createFactEnvironment({ ...factOptions, measures: inputs.measures });
    visitor.loopTruth = loopGuardResolver(
        statement.body.statements, flow?.ir?.loops ?? [], () => createFactEnvironment(factOptions)
    );
    // Las hipótesis de escala de una recursión describen el descenso,
    // no la entrada base. No usarlas para quitar líneas alcanzables.
    visitor.useReturnFacts = measure == null &&
        flow?.callSites.some(site => visitor.returnRanges.has(site.name));
    visitor.factContext = visitor.factEnvironment
        .empty()
        .withIdentity(inputs.orderedArrays)
        .withInequalities(scaleFacts(measure));
}

/** Lo que vale de la medida de una recursión en una entrada grande. */
function scaleFacts(measure) {
    switch (measure?.kind) {
        case "interval":
            return [{ affine: affineForm({ [measure.upper]: 1, [measure.lower]: -1 }, -1), strict: false }];
        // Lo que falta de un arreglo (`Longitud(A) - i`) también crece: a
        // escala, i < Longitud(A).
        case "length":
            return [{
                affine: affineForm({ [lengthSymbol(measure.array)]: 1, [measure.index]: -1 }, -1),
                strict: false
            }];
        default:
            return indexGrowthScaleFacts(measure);
    }
}

function functionNode(visitor, statement) {
    const { functions, inputFacts, oracles } = visitor;
    const { name } = statement.identifier;
    const callSites = visitor.controlFlowAnalysis?.getFunction(statement)?.callSites ?? [];
    // En una recursión, lo que sigue a un `si` cuyas ramas retornan sólo
    // se ejecuta en las demás ramas: así el peor caso toma el máximo de
    // las llamadas recursivas exclusivas en vez de sumarlas.
    const body = visitor.buildBlock(isRecursive(visitor, name)
        ? normalizeEarlyReturns(statement.body.statements)
        : statement.body.statements);
    const parameters = (statement.parameters ?? [])
        .map(parameter => parameter.identifier?.name)
        .filter(Boolean);
    const equation = costEquation(name, parameters);
    const { assumptions, best, confidence, evidence, worst } = body.scenarioCost;
    const cost = createScenarioCost({
        best: equation(best), worst: equation(worst), assumptions, evidence, confidence
    });
    const node = new BlockCostNode(
        NodeTypes.FUNCTION_DECLARATION, statement.location, cost.worst, body.instructions, cost
    );
    const bounds = body.executionBounds;
    const highs = oracles.map(oracle => bounds[oracle.id].high);
    // Testigos con los que el cuerpo sale sin llamarse a sí mismo: para
    // una recursión, su costo es un mejor caso no recursivo.
    const exits = oracles.filter((_, index) => !mentionsCall(highs[index], costNameOf(name)));
    const derived = derivedNames(statement);
    const cheapest = witnesses => equation(minimumOf(witnesses.map(({ id }) => bounds[id].high)));

    attachExecutionBounds(node, bounds);
    attachAll(node, {
        functionName: name,
        ...amortizedCost(body.instructions, cost, equation),
        ...(visitor.stateSpaces.get(statement)?.euclidean
            ? { euclidean: visitor.stateSpaces.get(statement).euclidean }
            : {}),
        // Variables locales: un costo que dependa de una sin valor conocido
        // no se expresa con las entradas (ver CostTreeClassification).
        localNames: new Set([...assignedVariables(statement.body)].filter(local =>
            !parameters.includes(local) && !isLengthSymbol(local)
        )),
        executionOracles: oracles,
        earlyExitOracles: Object.freeze(exits),
        boundedEarlyExit: exits.length === 0 ? null : cheapest(exits),
        // Mejor caso acotado: el costo de la entrada testigo más barata.
        // A diferencia del mínimo sintáctico, no elige ramas cuya
        // condición no puede controlarse con la entrada.
        boundedBest: cheapest(oracles),
        // El mismo sin los arreglos ordenados, que se siguen suponiendo que
        // las posiciones crecen: vale también si un argumento es constante.
        steadyBest: cheapest(oracles.filter(({ id }) => !id.startsWith("orden-"))),
        // Cota inferior de toda ejecución (sin entrada testigo).
        boundedLower: equation(bounds[oracles[0].id].low),
        entrySymbols: new Set([
            ...inputFacts.sizeParameters, ...inputFacts.valueParameters,
            ...inputFacts.freeScalars, ...inputFacts.freeFlags,
            ...[...inputFacts.lookupArrays].map(lengthSymbol)
        ]),
        inputData: Object.freeze({ parameters: Object.freeze([...new Set(parameters)]), inputs: inputFacts }),
        scaleDecided: scaleDecidedParameters(statement, inputFacts),
        derivedNames: derived,
        losesWorkWithSmall: parametersThatLoseWork(derived, visitor.lostWork),
        dataSites: callSiteData(
            statement,
            functions,
            item => item.type === NodeTypes.FUNCTION_CALL && visitor.readOnlyFunctions.has(item.identifier.name)
                ? new Set()
                : new Set([...visitor.factEnvironment.writtenIn(item), ...changedContents(item, visitor.references)]),
            call => visitor.callCosts.get(call) ?? null
        ),
        callSites,
        hasUserCalls: callSites.some(site => functions.has(site.name))
    });

    return node;
}

/** La función puede volver a empezar antes de terminar, por sí misma o por las que llama. */
function isRecursive({ controlFlowAnalysis, functions }, name) {
    const calleesOf = caller => (controlFlowAnalysis?.getFunction(functions.get(caller))?.callSites ?? [])
        .map(site => site.name)
        .filter(callee => functions.has(callee));
    const seen = new Set();

    for (const pending = calleesOf(name); pending.length > 0;) {
        const callee = pending.pop();

        if (callee === name) {
            return true;
        }

        if (!seen.has(callee)) {
            seen.add(callee);
            pending.push(...calleesOf(callee));
        }
    }

    return false;
}

/** `T(...) = cuerpo`, o una recurrencia si el cuerpo vuelve a llamarla. */
function costEquation(name, parameters) {
    const costName = costNameOf(name);
    const left = Cost.call(costName, parameters.map(parameter => Cost.symbol(parameter)));

    return body => mentionsCall(body, costName)
        ? Cost.recurrence(left, body)
        : Cost.equation(left, body);
}

function minimumOf(costs) {
    return costs.length === 1 ? costs[0] : Cost.minimum(costs);
}

/**
 * La fórmula de instrucciones permanece intacta. Sólo se proyectan en el
 * resumen de orden los ciclos certificados del nivel actual.
 */
function amortizedCost(instructions, cost, equation) {
    const proofs = instructions.map(child => child.amortized).filter(Boolean);

    return proofs.length === 0 || cost.worst.kind !== CostExpressionKind.EQUATION
        ? {}
        : {
            amortized: Object.freeze({
                high: equation(Cost.sum(instructions.map(child =>
                    child.amortized?.high ?? child.scenarioCost.worst
                ))),
                evidence: Object.freeze(proofs.flatMap(proof => proof.evidence)),
                rules: Object.freeze([...new Set(proofs.flatMap(proof => proof.rules))])
            })
        };
}

function attachAll(node, values) {
    Object.defineProperties(node, Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, { value }])
    ));
}
