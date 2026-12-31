import { NO_TESTS_MESSAGE } from "../../src/api/shared/standard-library.js";

const RESET = "\u001b[0m";
const Color = Object.freeze({
    DIM: "\u001b[2m", RED: "\u001b[31m", GREEN: "\u001b[32m", YELLOW: "\u001b[33m", CYAN: "\u001b[36m"
});
const SEPARATOR = paint("─".repeat(60), Color.DIM);
const INDENT = "    ";
const OUTPUT_LINES = 20;

/** Cómo se cuenta cada resultado en el resumen, y en qué orden. */
const COUNTS = Object.freeze([
    ["failed", "falló", "fallaron"],
    ["errored", "tuvo un error", "tuvieron errores"],
    ["timed-out", "agotó el tiempo", "agotaron el tiempo"],
    ["passed", "pasó", "pasaron"],
    ["skipped", "omitida", "omitidas"]
]);

/** Lo que se añade al nombre cuando el símbolo no basta para distinguirlo. */
const SUFFIXES = Object.freeze({ errored: " — error", "timed-out": " — tiempo agotado" });

/**
 * Escribe las pruebas de un archivo según terminan, y al final un resumen, como `clrs probar` en la terminal. De las que pasan
 * sólo se ve el nombre.
 */
export class TestReport {
    #write;
    #previous = null;

    /**
     * @param {string} fileName
     * @param {(text: string) => void} write
     */
    constructor(fileName, write) {
        this.#write = write;
        write(["", paint("● Pruebas CLRS", Color.CYAN), SEPARATOR, paint(`▶ ${fileName}`, Color.CYAN), ""].join("\n"));
    }

    /** @param {import("./SdkTestRun.js").TestResult} result */
    add(result) {
        const { status, message, title, caseName } = result;
        const name = caseName == null ? title : `${title} · ${caseName}`;

        if (status === "passed") {
            this.#write(paint(`✓ ${name}`, Color.GREEN));
        } else if (status === "skipped") {
            this.#write(paint(`○ ${name} — omitida${message ? `: ${message}` : ""}`, Color.DIM));
        } else {
            this.#write([
                paint(`✕ ${name}${SUFFIXES[status] ?? ""}`, Color.RED),
                ...this.#describeFailure(result).map(line => (INDENT + line).trimEnd())
            ].join("\n"));
        }
        this.#previous = result;
    }

    /** @param {{ isCancelled: boolean, results: readonly any[], durationMs: number }} outcome */
    end({ isCancelled, results, durationMs }) {
        const time = paint(`⌛︎Tiempo: ${Math.max(0, Math.round(durationMs))} ms`, Color.DIM);

        this.#write(["", SEPARATOR, conclude(results, isCancelled), time, ""].join("\n"));
    }

    #describeFailure({ message, location, output }) {
        const previous = this.#previous;

        // Si el archivo no se pudo cargar, todas sus pruebas fallan por lo mismo.
        if (previous?.message === message && isSamePlace(previous?.location, location)) {
            return ["Por la misma causa."];
        }

        return [
            ...message.split("\n"),
            paint(describeLocation(location), Color.DIM),
            ...describeOutput(output).map((line, index) => index === 0 ? line : `  ${line}`)
        ];
    }
}

function paint(text, color) {
    return color + text + RESET;
}

function conclude(results, isCancelled) {
    const summary = summarize(results);

    if (isCancelled) {
        return paint(`■ Cancelado${summary === "" ? "" : `: ${summary}`}`, Color.YELLOW);
    }
    if (results.length === 0) {
        return paint(`! ${NO_TESTS_MESSAGE}`, Color.YELLOW);
    }

    return results.every(({ status }) => status === "passed" || status === "skipped")
        ? paint(`✓ ${summary}`, Color.GREEN)
        : paint(`✕ ${summary}`, Color.RED);
}

/** Como en los errores de ejecución: el archivo sólo se nombra si es otro. */
function describeLocation({ sourceName, startLine, startColumn }) {
    const line = `ínea ${startLine}, columna ${startColumn}`;

    return sourceName == null ? `L${line}` : `Archivo ${sourceName}, l${line}`;
}

function isSamePlace(left, right) {
    return left?.sourcePath === right?.sourcePath && left?.startLine === right?.startLine && left?.startColumn === right?.startColumn;
}

/** Lo que escribió la prueba ayuda a entender por qué falló. */
function describeOutput(output) {
    if (output === "") {
        return [];
    }

    const lines = output.split("\n");
    const hidden = lines.length - OUTPUT_LINES;

    return ["Escribió:", ...(hidden > 1 ? [...lines.slice(0, OUTPUT_LINES), `… ${hidden} líneas más`] : lines)];
}

/** «1 falló, 4 pasaron y 1 omitida» */
function summarize(results) {
    const parts = COUNTS.flatMap(([status, singular, plural]) => {
        const count = results.filter(result => result.status === status).length;

        return count === 0 ? [] : [`${count} ${count === 1 ? singular : plural}`];
    });

    return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
}
