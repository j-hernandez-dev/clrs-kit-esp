import path from "node:path";

/** Por qué espera un programa que no tiene nada que ejecutar. */
const REASONS = Object.freeze({ wait: "dialog", idle: "windows" });

/**
 * Traduce lo que cuenta el SDK de un programa a los avisos que usan el diagrama y
 * los resultados de las pruebas.
 *
 * Un lugar llega como `[archivo, línea, columna, última línea, última columna]`, y un
 * paso, como la posición de su lugar. Los demás son listas que empiezan por su lugar, lo
 * que ocurre y de qué parte del programa es: la principal es la 0, y cada respuesta a un
 * evento de una ventana, otra.
 *
 * - `[lugar, "statement", parte]`: una instrucción de otra parte que la anterior.
 * - `[lugar, "enter"|"return", parte, función, llamada, llamada que la hizo]`
 * - `[lugar, "wait", parte, función]`: espera a que se conteste el diálogo que abrió esa función.
 * - `[null, "idle", 0]`: espera a que se usen sus ventanas.
 */
export class SdkTrace {
    #accept;
    #sourceNames = null;
    #places = [];

    /** @param {(event: any) => void} accept recibe cada aviso */
    constructor(accept = () => {}) {
        this.#accept = accept;
    }

    /** Cómo se nombra un archivo del programa. Null, si es el principal. */
    nameOf(file) {
        return file === 0 ? null : this.#sourceNames?.[file] ?? null;
    }

    /** El primer archivo es el principal, y los demás se nombran desde su carpeta. */
    start({ files }) {
        const folder = path.dirname(files[0]);

        this.#sourceNames = files.length > 1
            ? files.map(file => path.relative(folder, file).split(path.sep).join("/"))
            : null;
        this.#accept({ type: "start", sourceNames: this.#sourceNames });
    }

    addSteps({ places, steps, isTruncated }) {
        for (const place of places) { this.#places.push(readPlace(place)); }

        for (const step of steps) {
            if (typeof step === "number") {
                this.#accept({ type: "location", location: this.#places[step] });
            } else {
                this.#accept({ type: "execution-flow", location: this.#places[step[0]] ?? null, flow: readFlow(step) });
            }
        }

        if (isTruncated) { this.#accept({ type: "truncated" }); }
    }

    addTest(test) {
        this.#accept({ type: "test", result: this.describeTest(test) });
    }

    /** Cómo terminó una prueba, como lo guarda `TestResultStore`. */
    describeTest({ name, title, case: ownCase, status, message, steps }) {
        return {
            name, title, status, message,
            caseIndex: ownCase?.index ?? null,
            caseName: ownCase?.name ?? null,
            steps: steps == null ? null : { ...summarizeSteps(steps), sourceNames: this.#sourceNames }
        };
    }
}

function readPlace([file, startLine, startColumn, endLine, endColumn]) {
    // El archivo principal no se indica.
    return { startLine, startColumn, endLine, endColumn, ...(file === 0 ? {} : { sourceIndex: file }) };
}

function readFlow([, kind, activity, functionName, frameId, parentFrameId]) {
    return { kind, contextId: activity + 1, functionName, frameId, parentFrameId, reason: REASONS[kind] };
}

/** Los pasos de una prueba, como los guarda `TestResultStore`. */
function summarizeSteps({ places, steps, isTruncated }) {
    const flows = [];
    const positions = new Map();
    const findFlow = ({ kind, functionName, reason }) => {
        const key = `${kind} ${functionName}`;

        if (!positions.has(key)) { positions.set(key, flows.push({ kind, functionName, reason }) - 1); }

        return positions.get(key);
    };

    return {
        locations: places.map(([file, ...lines]) => file === 0 ? lines : [...lines, file]),
        steps: steps.map(step => {
            if (typeof step === "number") { return step; }

            const flow = readFlow(step);

            return [step[0] ?? -1, findFlow(flow), flow.contextId, flow.frameId ?? 0, flow.parentFrameId ?? 0];
        }),
        flows,
        isTruncated
    };
}
