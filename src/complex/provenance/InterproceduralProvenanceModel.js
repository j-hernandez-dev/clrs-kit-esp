import {
    formatOrder
} from "../asymptotic/AsymptoticOrder.js";
import {
    composeAsymptoticOrder
} from "../asymptotic/AsymptoticOrderComposer.js";
import { costExpressionKey } from "../algebra/CostExpression.js";
import {
    substituteCostExpression
} from "../algebra/CostExpressionSubstitution.js";
import { costNameOf, isCostName } from "../algebra/CostName.js";

export const InterproceduralResolutionKind =
    Object.freeze({
        SUMMARY: "summary",
        DIRECT_RECURSION: "direct-recursion",
        MUTUAL_RECURSION: "mutual-recursion",
        CACHE: "cache",
        MISSING_FUNCTION: "missing-function",
        INVALID_ARGUMENTS: "invalid-arguments",
        ACTIVE_CYCLE: "active-cycle"
    });

/**
 * Acumula, durante una pasada de análisis, la evidencia necesaria para
 * explicar cómo una llamada entre funciones conserva y transforma su
 * medida. Las entradas son mutables sólo durante esa pasada; el modelo que
 * se publica al informe es completamente inmutable.
 */
export class InterproceduralProvenanceBuilder {

    constructor() {
        this.nextId = 0;
        this.records = [];
    }

    begin({
        callee,
        caller = null,
        parentId = null,
        scenario,
        arguments: args = [],
        call = null,
        root = false,
        location = null
    }) {
        const record = {
            id: `interprocedural:${this.nextId++}`,
            callee: String(callee),
            caller:
                caller == null
                    ? null
                    : String(caller),
            parentId,
            scenario,
            root: Boolean(root),
            location,
            arguments: [...args],
            call,
            parameters: [],
            bindings: [],
            extraArguments: [],
            missing: [],
            requiredParameters: [],
            ignoredParameters: [],
            ignoredMissing: [],
            orderVariables: [],
            transferReplacements: [],
            instantiatedExpression: null,
            kind: null,
            method: null,
            reusedFrom: null,
            order: null,
            code: null,
            message: null
        };

        this.records.push(record);

        return record;
    }

    instantiate(record, {
        parameters = [],
        bindings = [],
        extraArguments = [],
        missing = [],
        expression = null,
        location = null
    } = {}) {
        record.parameters = [...parameters];
        record.bindings = bindings.map(binding => ({
            name: binding.name,
            expression: binding.expression
        }));
        record.extraArguments = [...extraArguments];
        record.missing = [...missing];
        record.instantiatedExpression = expression;
        record.location = location ?? record.location;

        return record;
    }

    complete(record, {
        kind,
        order,
        method = null,
        reusedFrom = null,
        code = null,
        message = null
    } = {}) {
        record.kind = kind;
        record.order = order ?? null;
        record.method = method;
        record.reusedFrom = reusedFrom;
        record.code =
            code ??
            order?.code ??
            null;
        record.message =
            message ??
            order?.message ??
            null;

        return record;
    }

    transfer(record, {
        requiredParameters = [],
        ignoredParameters = [],
        ignoredMissing = [],
        orderVariables = [],
        replacements = new Map()
    } = {}) {
        if (record == null) {
            return null;
        }

        record.requiredParameters = [
            ...requiredParameters
        ];
        record.ignoredParameters = [
            ...ignoredParameters
        ];
        record.ignoredMissing = [
            ...ignoredMissing
        ];
        record.orderVariables = [
            ...orderVariables
        ];
        record.transferReplacements = [
            ...replacements
        ].map(([name, order]) => ({
            name,
            order
        }));

        return record;
    }

    build() {
        return new InterproceduralProvenanceModel(
            this.records
        );
    }
}

/**
 * Pasos que enseña la traza de una función. Sin límite, un programa con funciones por
 * capas daría un paso por cada camino entre ellas: miles con treinta funciones.
 */
const MAXIMUM_STEPS = 60;
/** Llamadas que se encadenan: cada función tiene además su propia traza. */
const MAXIMUM_DEPTH = 12;

/** Por qué un paso con llamadas no las enseña. */
const TraceCut = Object.freeze({ REPEATED: "repeated", LIMIT: "limit" });

/**
 * Consulta inmutable de las instanciaciones de costos de funciones. Una
 * traza conserva el árbol de llamadas evaluado, las sustituciones formales
 * -> reales y el resultado o causa obtenida en cada paso.
 */
class InterproceduralProvenanceModel {

    constructor(records = []) {
        this.records = Object.freeze(
            records.map(freezeRecord)
        );
        this.recordsByCallee = groupBy(
            this.records,
            record => record.callee
        );
        this.childrenByParent = groupBy(
            this.records.filter(record =>
                record.parentId != null
            ),
            record => record.parentId
        );
    }

    /**
     * Las trazas de una función. Cada paso lleva sus llamadas en `children`, una vez
     * cada una aunque el análisis la evaluara varias, y `cut` dice por qué no están
     * (`TraceCut`), o es `null`.
     */
    traceFor(name, scenario = null) {
        return (this.recordsByCallee.get(toCostName(name)) ?? [])
            .filter(record => record.root && (scenario == null || record.scenario === scenario))
            .map(record => this.buildTrace(record));
    }

    /** Por niveles: si no caben todos, se muestran los más cercanos a la función. */
    buildTrace(root) {
        const createStep = (record, ...context) => ({ ...rebindRecord(record, ...context), children: [], cut: null });
        const trace = createStep(root, [], new Map());
        const pending = [{ record: root, step: trace, ancestors: [root.id] }];
        const detailed = new Set();
        let available = MAXIMUM_STEPS;

        for (const { record, step, ancestors } of pending) {
            const calls = this.callsOf(record, ancestors);
            const shown = new Set();

            if (calls.length === 0) {
                continue;
            }

            if (detailed.has(callKey(step))) {
                step.cut = TraceCut.REPEATED;
                continue;
            }

            if (ancestors.length > MAXIMUM_DEPTH) {
                step.cut = TraceCut.LIMIT;
                continue;
            }

            detailed.add(callKey(step));

            for (const call of calls) {
                const child = createStep(call, step.bindings, new Map(
                    step.transferReplacements.map(({ name, order }) => [name, order])
                ));
                const key = `${callKey(child)} ${child.notation}`;

                if (shown.has(key)) {
                    continue;
                }

                if (available === 0) {
                    step.cut = TraceCut.LIMIT;
                    break;
                }

                shown.add(key);
                available -= 1;
                step.children.push(child);
                pending.push({ record: call, step: child, ancestors: [...ancestors, call.id] });
            }
        }

        for (const { step } of pending) {
            Object.freeze(step.children);
            Object.freeze(step);
        }

        return trace;
    }

    /** Las llamadas que evaluó un paso, o las del resultado que reutilizó. */
    callsOf(record, ancestors) {
        const own = this.childrenByParent.get(record.id) ?? [];
        const calls = own.length === 0 && !ancestors.includes(record.reusedFrom)
            ? this.childrenByParent.get(record.reusedFrom) ?? []
            : own;

        return calls.filter(call => !ancestors.includes(call.id));
    }
}

function callKey({ callee, bindings }) {
    return `${callee}(${bindings.map(({ name, expression }) => `${name}=${costExpressionKey(expression)}`).join(", ")})`;
}

function freezeRecord(record) {
    const order = record.order ?? null;

    return Object.freeze({
        id: record.id,
        callee: record.callee,
        caller: record.caller,
        parentId: record.parentId ?? null,
        scenario: record.scenario,
        root: Boolean(record.root),
        location: freezeLocation(record.location),
        arguments: Object.freeze([
            ...record.arguments
        ]),
        call:
            record.call ??
            null,
        parameters: Object.freeze([
            ...record.parameters
        ]),
        bindings: Object.freeze(
            record.bindings.map(binding =>
                Object.freeze({
                    name: binding.name,
                    expression:
                        binding.expression
                })
            )
        ),
        extraArguments: Object.freeze([
            ...record.extraArguments
        ]),
        missing: Object.freeze([
            ...record.missing
        ]),
        requiredParameters: Object.freeze([
            ...record.requiredParameters
        ]),
        ignoredParameters: Object.freeze([
            ...record.ignoredParameters
        ]),
        ignoredMissing: Object.freeze([
            ...record.ignoredMissing
        ]),
        orderVariables: Object.freeze([
            ...record.orderVariables
        ]),
        transferReplacements:
            Object.freeze(
                record.transferReplacements
                    .map(replacement =>
                        Object.freeze({
                            name:
                                replacement.name,
                            order:
                                replacement.order
                        })
                    )
            ),
        instantiatedExpression:
            record.instantiatedExpression ??
            null,
        kind: record.kind,
        method: record.method,
        reusedFrom:
            record.reusedFrom ??
            null,
        status:
            order == null
                ? "unknown"
                : order.known
                    ? "resolved"
                    : "unknown",
        notation:
            order == null
                ? "O(?)"
                : formatOrder(order),
        order,
        code:
            record.code ??
            null,
        message:
            record.message ??
            null
    });
}

function rebindRecord(
    record,
    expressionBindings,
    orderReplacements
) {
    const bindings = expressionBindings.length === 0
        ? record.bindings
        : record.bindings.map(binding =>
            Object.freeze({
                ...binding,
                expression:
                    substituteCostExpression(
                        binding.expression,
                        expressionBindings
                    )
            })
        );
    const args = expressionBindings.length === 0
        ? record.arguments
        : record.arguments.map(argument =>
            substituteCostExpression(
                argument,
                expressionBindings
            )
        );
    const order =
        record.order?.known === true &&
        orderReplacements.size > 0
            ? composeAsymptoticOrder(
                record.order,
                orderReplacements
            )
            : record.order;
    const transferReplacements =
        record.transferReplacements.map(
            replacement =>
                Object.freeze({
                    name:
                        replacement.name,
                    order:
                        replacement.order
                            ?.known === true &&
                        orderReplacements.size > 0
                            ? composeAsymptoticOrder(
                                replacement.order,
                                orderReplacements
                            )
                            : replacement.order
                })
        );

    return {
        ...record,
        arguments: Object.freeze([...args]),
        bindings: Object.freeze([...bindings]),
        order,
        notation:
            order == null
                ? "O(?)"
                : formatOrder(order),
        transferReplacements:
            Object.freeze(
                transferReplacements
            )
    };
}

function groupBy(records, keyOf) {
    const groups = new Map();

    for (const record of records) {
        const key = keyOf(record);
        const entries = groups.get(key) ?? [];

        entries.push(record);
        groups.set(key, entries);
    }

    for (const [key, entries] of groups) {
        groups.set(
            key,
            Object.freeze(entries)
        );
    }

    return groups;
}

/** El nombre de costo de una función, dado éste o el de la función. */
function toCostName(name) {
    return isCostName(name) ? name : costNameOf(name);
}

function freezeLocation(location) {
    return location == null
        ? null
        : Object.freeze({
            ...location
        });
}
