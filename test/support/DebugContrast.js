import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { NodeTypes } from "../../src/ast/core/NodeTypes.js";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";

/**
 * Ejecuta un programa con el depurador que lleva dentro, y dice por separado
 * dónde debía detenerse. El programa cree que lee y escribe archivos: aquí
 * recibe la orden siguiente en cuanto se detiene, sin esperas.
 */

const IMPORT = "import { appendFileSync, openSync, readFileSync } from 'node:fs';";
const DOUBLES = `
import { parentPort as port$, workerData as data$ } from "node:worker_threads";
const events$ = []; let sequence$ = 1; let clock$ = 0; let isStopped$ = false; const orders$ = []; const pending$ = [...data$.commands];
const performance = { now: () => clock$ += 100 };
const openSync = () => 1;
const appendFileSync = (file, text) => {
    const event = JSON.parse(text);
    events$.push(event);
    if (event.type === "stopped") { isStopped$ = true; }
    if (event.type === "end") { port$.postMessage(events$); }
};
const readFileSync = () => {
    // Al acabarse las órdenes, sigue hasta el final sin puntos de interrupción.
    if (isStopped$) { isStopped$ = false; sequence$ += 1; orders$.push({ sequence: sequence$, command: pending$.shift() ?? "continue" }); }
    return JSON.stringify({ sequence: sequence$, orders: orders$, breakpoints: orders$.length > data$.commands.length ? [] : data$.breakpoints, stopOnEntry: data$.stopOnEntry });
};
`;

const service = new CompilationService();
let count = 0;

function compile(source) {
    const { ast } = service.prepareSource(source, "/p/programa.clrs");

    return service.createArtifact(ast, "/p/programa.clrs").generatedCode;
}

export function isValidProgram(source) {
    try {
        compile(source);
        return true;
    } catch {
        return false;
    }
}

/** Los sucesos de una ejecución con esas órdenes, o null si el programa tarda demasiado. */
export async function runDebugged(directory, source, { commands = [], breakpoints = [], stopOnEntry = false, isDebugging = true } = {}) {
    const code = compile(source);

    if (!code.includes(IMPORT)) { throw new Error("El programa ya no importa así sus archivos."); }
    mkdirSync(directory, { recursive: true });

    const file = path.join(directory, `programa-${count += 1}.mjs`);

    writeFileSync(file, code.replace(IMPORT, () => DOUBLES).replace(/(Atomics\.wait\([^)]*?)25(\s*\))/u, "$10$2"));

    const worker = new Worker(pathToFileURL(file), {
        env: { CLRS_TRACE_FILE: "traza", ...(isDebugging ? { CLRS_CONTROL_FILE: "control" } : {}) },
        workerData: { commands, breakpoints, stopOnEntry }, stdout: true, stderr: true
    });
    const timer = setTimeout(() => worker.terminate(), 5000);

    try {
        return await new Promise((resolve, reject) => {
            worker.once("message", resolve);
            worker.once("error", reject);
            worker.once("exit", () => resolve(null));
        });
    } finally {
        clearTimeout(timer);
        await worker.terminate();
    }
}

const keyOf = ({ startLine, startColumn, endLine, endColumn }) => [startLine, startColumn, endLine, endColumn].join(":");

/**
 * Las instrucciones que empieza el programa, en orden, con su marco y su
 * profundidad. Salen de la traza de una ejecución sin depurar. Preparar o
 * actualizar la variable de un `para` no es otra instrucción, ni tampoco la
 * llamada automática a `Principal`.
 */
export function listVisits(source, events) {
    const omitted = new Set();
    // Sin `paso`, actualizar la variable y comprobarla son dos avisos del mismo lugar.
    const repeated = new Set();
    const visit = value => {
        if (value === null || typeof value !== "object") { return; }
        if (value.type === NodeTypes.FOR_STATEMENT) {
            const [update, check] = [value.increment, value.condition].map(({ location }) => keyOf(location));

            omitted.add(keyOf(value.initializer.location));
            (update === check ? repeated : omitted).add(update);
        }
        if (value.type === NodeTypes.FUNCTION_DECLARATION) { omitted.add(keyOf(value.location)); }
        for (const [name, child] of Object.entries(value)) { if (name !== "location") { visit(child); } }
    };

    visit(service.prepareSource(source, "/p/programa.clrs").ast);

    const frames = [];
    const visits = [];
    let previous = null;

    for (const { type, location, flow } of events) {
        const key = type === "location" ? keyOf(location) : null;
        const isRepeated = repeated.has(key) && key === previous;

        previous = isRepeated ? null : key;

        if (flow?.kind === "enter") {
            frames.push(flow.frameId);
        } else if (flow?.kind === "return") {
            frames.pop();
        } else if (key != null && !isRepeated && !omitted.has(key)) {
            visits.push({ line: location.startLine, depth: frames.length, frame: frames.at(-1) ?? null });
        }
    }

    return visits;
}

/** Dónde se detiene, y qué escribe cada punto de registro, según esas visitas. */
export function predictStops(visits, { commands, breakpoints, stopOnEntry }) {
    const hits = new Map();
    const logged = [];
    const stops = [];
    const pending = [...commands];
    let plan = null;
    let isFree = false;

    for (const [index, { line, depth, frame }] of visits.entries()) {
        const reached = isFree ? [] : breakpoints.filter(breakpoint => {
            if (breakpoint.line !== line) { return false; }

            const count = (hits.get(breakpoint.id) ?? 0) + 1;
            const { operator, value } = breakpoint.hitCondition ?? { operator: ">", value: 0 };

            hits.set(breakpoint.id, count);

            return { "=": count === value, ">": count > value, "<=": count <= value, "%": count % value === 0 }[operator];
        });

        logged.push(...reached.filter(({ logSegments }) => logSegments != null).map(({ id }) => `${id}@${line}`));

        const reason = index === 0 && stopOnEntry ? "entry"
            : reached.some(({ logSegments }) => logSegments == null) ? "breakpoint"
                : plan != null && (plan.command === "stepIn" ||
                    (plan.command === "stepOver" && (depth < plan.depth || (depth === plan.depth && frame === plan.frame))) ||
                    (plan.command === "stepOut" && depth < plan.depth)) ? "step" : null;

        if (reason != null) {
            const command = pending.length > 0 ? pending.shift() : null;

            stops.push(`${line} ${reason}`);
            isFree = command == null;
            plan = command == null || command === "continue" ? null : { command, depth, frame };
        }
    }

    return { stops, logged };
}

/** Lo que pasó de verdad, contado igual. */
export function readStops(events) {
    return {
        stops: events.filter(({ type }) => type === "stopped").map(({ location, reason }) => `${location.startLine} ${reason}`),
        logged: events.filter(({ type }) => type === "output").map(({ breakpointId, location }) => `${breakpointId}@${location.startLine}`)
    };
}
