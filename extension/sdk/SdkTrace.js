import path from "node:path";

// Todo ocurre en el programa. Los de cada evento de una ventana todavía no se distinguen.
const PROGRAM_CONTEXT = 1;

/**
 * Traduce lo que cuenta el SDK de un programa a los avisos que usan el diagrama y
 * los resultados de las pruebas.
 *
 * Un lugar llega como `[archivo, línea, columna, última línea, última columna]`, y un
 * paso, como la posición de su lugar. El de una función, como
 * `[lugar, "enter"|"return", función, llamada, llamada que la hizo]`.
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
                continue;
            }

            const [place, kind, functionName, frameId, parentFrameId] = step;

            this.#accept({
                type: "execution-flow",
                location: this.#places[place],
                flow: { kind, contextId: PROGRAM_CONTEXT, functionName, frameId, parentFrameId }
            });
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

/** Los pasos de una prueba, como los guarda `TestResultStore`. */
function summarizeSteps({ places, steps, isTruncated }) {
    const flows = [];
    const positions = new Map();
    const findFlow = (kind, functionName) => {
        const key = `${kind} ${functionName}`;

        if (!positions.has(key)) { positions.set(key, flows.push({ kind, functionName }) - 1); }

        return positions.get(key);
    };

    return {
        locations: places.map(([file, ...lines]) => file === 0 ? lines : [...lines, file]),
        steps: steps.map(step => {
            if (typeof step === "number") { return step; }

            const [place, kind, functionName, frameId, parentFrameId] = step;

            return [place, findFlow(kind, functionName), PROGRAM_CONTEXT, frameId, parentFrameId ?? 0];
        }),
        flows,
        isTruncated
    };
}
