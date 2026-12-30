// Una conversación con un depurador por DAP: la misma con la 3.0.0 y con `clrs dap`.
import path from "node:path";

/** Lo que se mira de cada parada: una estructura que se contiene a sí misma no tiene fin. */
const MAXIMUM_DEPTH = 4;
const MAXIMUM_VARIABLES = 1500;
const COMMANDS = Object.freeze({ continue: "continue", stepIn: "stepIn", stepOver: "next", stepOut: "stepOut" });

/** La ruta de un archivo de un programa, como la escribe el sistema. */
export const pathOf = name => path.resolve(name);

/**
 * Los puntos de interrupción de una sesión, por archivo.
 *
 * @param {Record<string, string>} files
 * @param {import("./FollowedPrograms.mjs").DebugSession} session
 */
export function pointsOf(files, { breakpoints }) {
    const [main] = Object.keys(files);

    return Object.keys(files).map(name => ({
        source: { path: pathOf(name) },
        breakpoints: breakpoints.filter(({ file = main }) => file === name)
            .map(({ line, condition, hitCondition, logMessage }) => ({ line, condition, hitCondition, logMessage }))
    }));
}

/**
 * Lo que hace un editor cada vez que el programa se detiene: mirar dónde está y con qué variables, y dar la orden siguiente. Al
 * acabarse las órdenes, quita los puntos y sigue.
 *
 * @param {(command: string, args?: object) => Promise<any>} request
 * @param {Record<string, string>} files @param {string|undefined} order
 */
export async function attendStop(request, files, order) {
    const state = await readState(request);

    if (order == null) {
        for (const name of Object.keys(files)) { await request("setBreakpoints", { source: { path: pathOf(name) }, breakpoints: [] }); }
    }

    return { state, answer: await request(COMMANDS[order ?? "continue"], { threadId: 1 }) };
}

async function readState(request) {
    const { body: { stackFrames, totalFrames } } = await request("stackTrace", { threadId: 1 });
    let left = MAXIMUM_VARIABLES;
    const open = async (variablesReference, depth) => {
        if (variablesReference === 0 || depth === 0 || left <= 0) { return variablesReference === 0 ? null : "…"; }

        const { body: { variables } } = await request("variables", { variablesReference });

        left -= variables.length;

        const found = [];

        for (const { variablesReference: inside, ...variable } of variables) {
            found.push({ ...variable, inside: await open(inside, depth - 1) });
        }

        return found;
    };
    const frames = [];

    for (const { id, ...frame } of stackFrames) {
        const { body: { scopes } } = await request("scopes", { frameId: id });
        const read = [];

        // Los apartados comunes a todas las llamadas basta mirarlos una vez.
        for (const { variablesReference, ...scope } of scopes) {
            const isShared = frames.length > 0 && !["Parámetros", "Variables locales"].includes(scope.name);

            read.push({ ...scope, variables: isShared ? "los de antes" : await open(variablesReference, MAXIMUM_DEPTH) });
        }
        frames.push({ ...frame, scopes: read });
    }

    return { totalFrames, frames };
}

/** Un aviso, sin lo que depende de cómo se ejecuta: las llaves en el mismo orden y sin su número. */
export function describeEvent({ event, body = {} }) {
    return { event, body };
}
