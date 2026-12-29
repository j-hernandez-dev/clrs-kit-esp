// Estado por proceso, marcos CLRS y serialización para inspección.
import { ExecutionStepLimit } from "../../../runtime/ExecutionTraceProtocol.js";

/**
 * @param {string} programKey
 * @param {{ isTestProgram?: boolean }} [options]
 * `isTestProgram`: quien carga el programa también puede recibir sus pasos; ver
 * `buildTestProgramStart`.
 */
export function declareRuntimeState(programKey, { isTestProgram = false } = {}) {
    return `
// El último paso, en números: crear un objeto en cada uno costaría más que el paso.
let runtimeStartLine_${programKey} = null;
let runtimeStartColumn_${programKey} = null;
let runtimeEndLine_${programKey} = null;
let runtimeEndColumn_${programKey} = null;
// El mismo lugar como objeto, cuando alguien lo pide. Ver \`lastRuntimeStep\`.
let runtimeLocation_${programKey} = null;
const runtimeTracePath_${programKey} = process.env.CLRS_TRACE_FILE ?? null;
let runtimeTraceFile_${programKey} = null;
const runtimeIsTraced_${programKey} = runtimeTracePath_${programKey} != null${isTestProgram ? " || $clrs$recordStep != null" : ""};
const runtimeControlPath_${programKey} = process.env.CLRS_CONTROL_FILE ?? null;
// Sin nadie que siga la ejecución, no hace falta anotar funciones ni variables.
const runtimeIsObserved_${programKey} = runtimeIsTraced_${programKey} || runtimeControlPath_${programKey} != null;
const runtimeTraceLimit_${programKey} = ${isTestProgram ? ExecutionStepLimit.TEST : ExecutionStepLimit.PROGRAM};
let runtimeTraceCount_${programKey} = 0;
let runtimeTraceTruncated_${programKey} = false;
let runtimeControlSequence_${programKey} = 0;
let runtimeControlReadAt_${programKey} = -Infinity;
// Las órdenes del editor que faltan por atender, y la última que se recibió.
const runtimeDebugOrders_${programKey} = [];
let runtimeDebugOrderSequence_${programKey} = 0;
let runtimeDebugBreakpoints_${programKey} = [];
const runtimeDebugHitCounts_${programKey} = new Map();
let runtimeDebugStepPlan_${programKey} = null;
let runtimeDebugEntryPending_${programKey} = false;
let runtimeDebugEntryConfigured_${programKey} = false;
const runtimeDebugWaitArray_${programKey} =
    new Int32Array(new SharedArrayBuffer(4));
let runtimeGlobalProvider_${programKey} = () => ({});
// Bloques del nivel superior del programa, fuera de toda función.
const runtimeGlobalBlocks_${programKey} = [];
// Valor que devuelve la lectura de un \`let\` todavía no declarado.
const runtimeUnboundBinding_${programKey} = Symbol("clrs.unbound");
let runtimeGlobalLocation_${programKey} = null;
const runtimeFrames_${programKey} = [];
// Sólo el ensamblado GUI instala estos puertos internos; consola conserva su flujo.
let runtimeGuiContext_${programKey} = null;
let runtimeGuiFlow_${programKey} = null;
let runtimeGuiTerminate_${programKey} = null;
let runtimeGuiCancellation_${programKey} = null;
function getRuntimeFrames_${programKey}() {
    return runtimeGuiContext_${programKey}?.getStore()?.frames ?? runtimeFrames_${programKey};
}
function locateRuntimeError_${programKey}(error) {
    runtimeGuiFlow_${programKey}?.fail();
    if (error instanceof Error && !error.location) {
        error.location = currentRuntimeLocation_${programKey}();
    }
    return error;
}
let runtimeFrameSequence_${programKey} = 1;
const runtimeStateDepthLimit_${programKey} = 4;
const runtimeStateChildLimit_${programKey} = 100;

`;
}

/** `memory`: el programa puede tener punteros, que se muestran con aquello a lo que apuntan. */
export function buildRuntimeState(programKey, { memory = false } = {}) {
    return `${memory ? `// La memoria en la última parada; ver \`createMemoryInspection\`.
let runtimeMemoryView_${programKey} = null;

` : ""}function registerRuntimeGlobals_${programKey}(provider) {
    if (runtimeControlPath_${programKey} == null) {
        return;
    }

    if (typeof provider === "function") {
        runtimeGlobalProvider_${programKey} = provider;
    }
}

function enterRuntimeFrame_${programKey}(
    name,
    location,
    parameterNames,
    provider
) {
    const frames = getRuntimeFrames_${programKey}();
    const parent = frames.at(-1);
    const frame = {
        id: runtimeFrameSequence_${programKey}++,
        parentFrameId: parent?.id ?? null,
        name: String(name),
        location,
        parameterNames: Array.isArray(parameterNames)
            ? parameterNames
            : [],
        provider: typeof provider === "function"
            ? provider
            : () => ({}),
        blocks: []
    };
    frames.push(frame);
    if (runtimeGuiFlow_${programKey}) {
        runtimeGuiFlow_${programKey}.enter(frame);
    } else {
        recordRuntimeExecutionFlow_${programKey}(
            "enter",
            frame.location,
            frame.name,
            frame
        );
    }
}

function leaveRuntimeFrame_${programKey}() {
    const frames = getRuntimeFrames_${programKey}();
    const frame = frames.pop();
    const parent = frames.at(-1);
    if (runtimeGuiFlow_${programKey}) {
        runtimeGuiFlow_${programKey}.leave(frame, parent);
    } else if (frame) {
        recordRuntimeExecutionFlow_${programKey}(
            "return",
            parent?.location ?? frame.location,
            frame.name,
            frame
        );
    }
}

function runtimeBlockStack_${programKey}() {
    return getRuntimeFrames_${programKey}().at(-1)?.blocks ??
        runtimeGlobalBlocks_${programKey};
}

function enterRuntimeBlock_${programKey}(names, provider) {
    runtimeBlockStack_${programKey}().push({
        names: Array.isArray(names) ? names : [],
        provider: typeof provider === "function"
            ? provider
            : () => ({})
    });
}

function setRuntimeBlockProvider_${programKey}(provider) {
    const block = runtimeBlockStack_${programKey}().at(-1);

    if (block && typeof provider === "function") {
        block.provider = provider;
    }
}

function leaveRuntimeBlock_${programKey}() {
    runtimeBlockStack_${programKey}().pop();
}

/** Variables visibles en una pila de bloques, de la más externa a la interna. */
function readRuntimeBlockBindings_${programKey}(blocks) {
    const bindings = {};
    const names = [];

    for (const block of blocks ?? []) {
        const values = readRuntimeBindings_${programKey}(block.provider);

        for (const name of block.names) {
            if (Object.hasOwn(values, name) && !names.includes(name)) {
                names.push(name);
                bindings[name] = values[name];
            }
        }
    }

    return { bindings, names };
}

/** Globales del programa; los bloques del nivel superior sólo fuera de funciones. */
function readRuntimeGlobalBindings_${programKey}() {
    const bindings = readRuntimeBindings_${programKey}(
        runtimeGlobalProvider_${programKey}
    );

    if (getRuntimeFrames_${programKey}().length === 0) {
        Object.assign(
            bindings,
            readRuntimeBlockBindings_${programKey}(
                runtimeGlobalBlocks_${programKey}
            ).bindings
        );
    }

    return bindings;
}

function updateRuntimeFrameLocation_${programKey}(location) {
    if (runtimeControlPath_${programKey} == null && !(runtimeGuiContext_${programKey} && runtimeIsTraced_${programKey})) {
        return;
    }

    const frame = getRuntimeFrames_${programKey}().at(-1);

    if (frame) {
        frame.location = location;
    } else {
        runtimeGlobalLocation_${programKey} = location;
    }
}

function captureRuntimeState_${programKey}() {
${memory ? `    runtimeMemoryView_${programKey} = memory_${programKey}.inspect();

` : ""}    return {
        globalLocation: runtimeGlobalLocation_${programKey},
        globals: captureRuntimeBindings_${programKey}(
            readRuntimeGlobalBindings_${programKey}
        ),
        frames: getRuntimeFrames_${programKey}().map(frame => {
            const parameters = readRuntimeBindings_${programKey}(
                frame.provider
            );
            const locals = readRuntimeBlockBindings_${programKey}(
                frame.blocks
            );

            return {
                id: frame.id,
                name: frame.name,
                location: frame.location,
                parameters: captureRuntimeBindings_${programKey}(
                    () => parameters,
                    frame.parameterNames.filter(name => Object.hasOwn(parameters, name))
                ),
                locals: captureRuntimeBindings_${programKey}(
                    () => locals.bindings,
                    locals.names
                )
            };
        })${memory ? `,
        // Al final: ya se conocen los punteros de todas las variables.
        memory: runtimeMemoryView_${programKey}.finish()` : ""}
    };
}

function readRuntimeBindings_${programKey}(provider) {
    try {
        const bindings = provider();

        if (!bindings || typeof bindings !== "object") {
            return {};
        }

        // Un \`let\` todavía no declarado no es visible: se omite.
        return Object.fromEntries(
            Object.entries(bindings).filter(
                ([, value]) => value !== runtimeUnboundBinding_${programKey}
            )
        );
    } catch {
        return {};
    }
}

function captureRuntimeBindings_${programKey}(
    provider,
    selectedNames = null
) {
    const bindings = readRuntimeBindings_${programKey}(provider);
    const names = Array.isArray(selectedNames)
        ? selectedNames
        : Object.keys(bindings);

    return names.map(name => {
        let value;

        try {
            value = bindings[name];
        } catch {
            return {
                name,
                type: "error",
                value: "No disponible",
                children: []
            };
        }

        try {
            return {
                name,
                ...serializeRuntimeValue_${programKey}(
                    value,
                    0,
                    new WeakSet()
                )
            };
        } catch {
            return {
                name,
                type: "error",
                value: "No disponible",
                children: []
            };
        }
    });
}

function serializeRuntimeValue_${programKey}(
    value,
    depth,
    ancestors
) {
${memory ? `    if (values_${programKey}.kindOf(value) === "pointer") {
        return runtimeMemoryView_${programKey}.describe(value);
    }

` : ""}    const scalarType = {
        null: "nulo",
        string: "cadena",
        number: "número",
        boolean: "booleano",
        bigint: "entero grande",
        function: "función",
        symbol: "símbolo"
    }[values_${programKey}.kindOf(value)];

    if (scalarType != null) {
        return {
            type: scalarType,
            value: values_${programKey}.write(value),
            children: []
        };
    }

    const isArray = Array.isArray(value);
    const count = isArray ? value.length : Object.keys(value).length;
    const visibleCount = Math.min(count, runtimeStateChildLimit_${programKey});
    // En un arreglo cuentan todas sus posiciones, también las que no tienen valor.
    const visibleKeys = isArray
        ? Array.from({ length: visibleCount }, (_, index) => String(index))
        : Object.keys(value).slice(0, visibleCount);
    const summary = isArray
        ? "Arreglo(" + String(value.length) + ")"
        : "Objeto";

    if (ancestors.has(value)) {
        return {
            type: isArray ? "arreglo" : "objeto",
            value: "↻ referencia circular",
            children: []
        };
    }

    if (depth >= runtimeStateDepthLimit_${programKey}) {
        return {
            type: isArray ? "arreglo" : "objeto",
            value: summary,
            children: []
        };
    }

    ancestors.add(value);
    const children = visibleKeys.map(key => {
        try {
            return {
                name: key,
                ...serializeRuntimeValue_${programKey}(
                    value[key],
                    depth + 1,
                    ancestors
                )
            };
        } catch {
            return {
                name: key,
                type: "error",
                value: "No disponible",
                children: []
            };
        }
    });

    ancestors.delete(value);

    if (count > visibleCount) {
        children.push({
            name: "…",
            type: "información",
            value:
                String(count - visibleCount) +
                " elementos más",
            children: []
        });
    }

    return {
        type: isArray ? "arreglo" : "objeto",
        value: summary,
        indexed: isArray,
        children
    };
}

`;
}
