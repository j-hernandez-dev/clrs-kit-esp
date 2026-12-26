import { TranspilerError } from "../../errors/TranspilerError.js";
import { NODE_GTK_RUNTIME_DEPENDENCY } from "../../standard-library/gui/GuiContract.js";
import { createGuiCallbackReference, invokeGuiCallback } from "./GuiCallbackBridge.js";
import { GUI_FUNCTION_DEFINITIONS } from "../../standard-library/gui/GuiFunctionCatalog.js";
import { createGuiExecutionFlow } from "./GuiExecutionFlow.js";
import { GUI_BINDING_LOAD_PROTOCOL, createGuiBindingLoadSource } from "./GuiBindingLoadSource.js";

/** Contexto interno preparado por infraestructura; no resuelve/instala paquetes aquí. */
export function assembleGuiJavaScript({ dependencies, library, userCode, endProgram, gui, runtimeContext, generationContext, isTestProgram = false }) {
    const { programKey } = generationContext;
    const context = runtimeContext?.gui;
    if (!context || typeof context.factorySource !== "string" || !context.factorySource.trim()) {
        throw new TranspilerError("El programa incluye la biblioteca GUI, pero el runtime gráfico aún no está preparado. Se requiere el contexto de ejecución GUI.", gui.usage.location,
            { code: "CLRS_GUI_RUNTIME_NOT_READY", publicMessage: "El runtime gráfico aún no está preparado para ejecutar este programa." });
    }
    let url;
    try { url = new URL(context.moduleUrl); } catch { /* Se diagnostica a continuación. */ }
    if (url?.protocol !== "file:" && context.moduleUrl !== "node-gtk") {
        throw new TranspilerError("La dependencia GUI requiere una URL de archivo resuelta por la infraestructura.", null,
            { code: "CLRS_GUI_DEP_RESOLUTION_FAILED" });
    }
    const source = `
${createGuiBindingLoadSource({
        moduleSpecifier: context.moduleUrl === "node-gtk" ? "node-gtk" : url.href,
        capabilities: gui.usage.capabilities,
        verified: context.moduleUrl !== "node-gtk"
    })}
runtimeGuiContext_${programKey} = new $clrs$gui$AsyncLocalStorage();
let $clrs$gui$scopeSequence = 1;
const $clrs$gui$rootScope = { id: 1, frames: runtimeFrames_${programKey}, location: null };
runtimeGuiFlow_${programKey} = (${createGuiExecutionFlow.toString()})(event => {
    if (!runtimeIsTraced_${programKey} || runtimeGuiCancellation_${programKey}) { return; }
    if (runtimeTraceCount_${programKey} < runtimeTraceLimit_${programKey}) {
        writeRuntimeTrace_${programKey}(event); runtimeTraceCount_${programKey}++;
    } else if (!runtimeTraceTruncated_${programKey}) {
        runtimeTraceTruncated_${programKey} = true;
        writeRuntimeTrace_${programKey}({ type: "truncated", limit: runtimeTraceLimit_${programKey} });
    }
}, () => runtimeGuiContext_${programKey}.getStore() ?? $clrs$gui$rootScope, $clrs$gui$rootScope);
runtimeGuiTerminate_${programKey} = () => {
    const error = new Error("La ejecución CLRS fue detenida.");
    error.name = "CLRSUserError"; error.code = "CLRS_GUI_DEBUG_CANCELLED"; return error;
};
const $clrs$gui$invokeCallback = ${invokeGuiCallback.toString()};
const $clrs$gui$pollDebug = () => runtimeGuiContext_${programKey}.run($clrs$gui$rootScope, () =>
    handleRuntimeDebug_${programKey}(currentRuntimeLocation_${programKey}(), true));
function $clrs$gui$dispatch(reference, id, args, immediate) {
    // GTK exige el retorno en esta misma pila. Sólo un llamador CLRS activo
    // comparte sus frames; un evento externo no hereda funciones suspendidas.
    if (immediate && runtimeGuiContext_${programKey}.getStore()?.frames.length) {
        return $clrs$gui$invokeCallback(reference, id, args, true);
    }
    const parent = runtimeGuiContext_${programKey}.getStore();
    const scope = { id: ++$clrs$gui$scopeSequence, frames: [], location: reference.location,
        // Sólo una respuesta que puede esperar reserva el turno.
        whileWaiting: immediate || reference.synchronous ? null : $clrs$gui$session.whileWaiting };
    return runtimeGuiContext_${programKey}.run(scope, () => {
        const located = { ...reference, callback: (...values) => {
            try {
                const result = reference.callback(...values);
                return result?.then ? result.catch(error => { throw locateRuntimeError_${programKey}(error); }) : result;
            } catch (error) { throw locateRuntimeError_${programKey}(error); }
        } };
        const result = $clrs$gui$invokeCallback(located, id, args, immediate);
        // Un callback separado no inventa un llamador. Step Out puede detenerse
        // al volver a la espera de eventos, conservando la última ubicación CLRS.
        const finish = value => {
            runtimeGuiFlow_${programKey}.callbackFinished(scope, parent);
            if (runtimeControlPath_${programKey}) {
                handleRuntimeDebug_${programKey}(scope.location, true);
            }
            return value;
        };
        return immediate ? finish(result) : result.then(finish);
    });
}
const $clrs$gui$session = await (${context.factorySource})($clrs$gui$binding, {
    programKey: ${JSON.stringify(programKey)} + ":" + $clrs$gui$executionKey(),
    dependency: ${JSON.stringify(NODE_GTK_RUNTIME_DEPENDENCY)},
    invokeCallback: $clrs$gui$dispatch,
    pollDebug: runtimeControlPath_${programKey} ? $clrs$gui$pollDebug : undefined,
    onWaitForIdle: state => runtimeGuiFlow_${programKey}.idle(state)
});
const $clrs$gui$callback = ${createGuiCallbackReference.toString()};
const $clrs$gui$awaitedFunctions = new Set(${JSON.stringify(gui.usage.functionNames.filter(name => GUI_FUNCTION_DEFINITIONS[name]?.asynchronous))});
function $clrs$gui$invoke(name, args) {
    if (runtimeGuiCancellation_${programKey}) { throw runtimeGuiCancellation_${programKey}; }
    const location = currentRuntimeLocation_${programKey}();
    const locate = error => { runtimeGuiFlow_${programKey}.fail(); if (error instanceof Error && !error.location) { error.location = location; } throw error; };
    try {
        const result = $clrs$gui$session.invoke(name, args);
        if (result?.then && $clrs$gui$awaitedFunctions.has(name)) {
            const scope = runtimeGuiContext_${programKey}.getStore() ?? $clrs$gui$rootScope;
            const resume = runtimeGuiFlow_${programKey}.wait(scope, location, name);
            return (scope.whileWaiting?.(result) ?? result).then(value => { resume(); return value; }, error => {
                runtimeGuiFlow_${programKey}.fail(); resume(); return locate(error);
            });
        }
        // Lo que una función no devuelve es NULO.
        return result?.then ? result.catch(locate) : result ?? null;
    } catch (error) { return locate(error); }
}
${gui.usage.functionNames.map(name => `function ${name}(...args) { return $clrs$gui$invoke(${JSON.stringify(name)}, args); }`).join("\n")}
${isTestProgram ? `// Al probar, cada operación espera a los eventos que provocó: lo que sigue ya
// ve sus efectos. Una respuesta no espera, porque se esperaría a sí misma.
async function $clrs$gui$settled(result) {
    const value = await result;
    if (runtimeGuiContext_${programKey}.getStore() === $clrs$gui$rootScope) { await $clrs$gui$session.settle(); }
    return value;
}` : ""}
try {
await runtimeGuiContext_${programKey}.run($clrs$gui$rootScope, async () => {
${userCode}
if (runtimeControlPath_${programKey}) { $clrs$gui$pollDebug(); }
${isTestProgram ? "// Una prueba termina con su función, aunque deje ventanas abiertas." : "await $clrs$gui$session.waitForIdle();"}
});
} finally {
await $clrs$gui$session.dispose();
}
`;
    const guiEndProgram = endProgram.replace('const message = runtimeErrorMessage_',
        'const message = (typeof error?.code === "string" && error.code.startsWith("CLRS_GUI_") && !String(error.message).includes("[" + error.code + "]") ? "[" + error.code + "] " : "") + runtimeErrorMessage_')
        .replace('} catch (error) {', `} catch (error) {
if (error === runtimeGuiCancellation_${programKey}) {
    finishRuntimeTrace_${programKey}("cancelled"); await exitProgram_${programKey}(0);
}`);
    return GUI_BINDING_LOAD_PROTOCOL.moduleImportsStartMarker + dependencies
        + '\nimport { randomUUID as $clrs$gui$executionKey } from "node:crypto";\n'
        + 'import { AsyncLocalStorage as $clrs$gui$AsyncLocalStorage } from "node:async_hooks";\n'
        + GUI_BINDING_LOAD_PROTOCOL.moduleImportsEndMarker + '\n'
        + library + source + guiEndProgram;
}
