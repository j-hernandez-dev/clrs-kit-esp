import { NO_TESTS_MESSAGE } from "../../standard-library/testing/TestConventions.js";
import { TerminalUI } from "./TerminalUI.js";

const INDENT = "    ";
const OUTPUT_LINES = 20;
// Una prueba rápida no necesita anunciarse.
const ACTIVITY_DELAY_MS = 300;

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
 * Muestra las pruebas de un archivo en la terminal según terminan, y al final
 * un resumen. De las que pasan sólo se ve el nombre.
 */
export class TestResultsPresenter {
    #previous = null;
    #activity = null;

    /** @param {{ logger?: { log: (text: string) => void }, terminalUI?: TerminalUI, standardOutput?: any, environment?: any }} [options] */
    constructor({ logger = console, terminalUI, standardOutput = process.stdout, environment = process.env } = {}) {
        this.logger = logger;
        this.ui = terminalUI ?? new TerminalUI({ stream: standardOutput, environment });
    }

    /** @param {string} displayName */
    begin(displayName) {
        this.#previous = null;
        this.logger.log(`\n${this.ui.header(displayName, "Pruebas CLRS")}\n`);
    }

    /** Si una prueba tarda, se ve cuál es. */
    start(test) {
        this.#clearActivity();
        this.#activity = setTimeout(() => this.ui.updateLine(this.ui.secondary(`… ${nameOf(test)}`)), ACTIVITY_DELAY_MS);
        this.#activity.unref?.();
    }

    /** @param {import("../../testing/TestExecutor.js").TestResult} result */
    result(result) {
        this.#clearActivity();

        const { status, message } = result;
        const name = nameOf(result);

        if (status === "passed") {
            this.logger.log(this.ui.success(name));
        } else if (status === "skipped") {
            this.logger.log(this.ui.skipped(`${name} — omitida${message ? `: ${message}` : ""}`));
        } else {
            this.logger.log([
                this.ui.error(name + (SUFFIXES[status] ?? "")),
                ...this.#describeFailure(result).map(line => (INDENT + line).trimEnd())
            ].join("\n"));
        }
        this.#previous = result;
    }

    /**
     * @param {{ isCancelled: boolean, results: readonly any[], durationMs: number }} outcome
     * @returns {boolean} si todo salió bien; un archivo sin pruebas no cuenta como tal
     */
    end({ isCancelled, results, durationMs }) {
        this.#clearActivity();

        const summary = summarize(results);
        const isCorrect = !isCancelled && results.length > 0 &&
            results.every(({ status }) => status === "passed" || status === "skipped");
        const conclusion = isCancelled
            ? this.ui.cancellation(`Cancelado${summary === "" ? "" : `: ${summary}`}`)
            : results.length === 0
                ? this.ui.warning(NO_TESTS_MESSAGE)
                : isCorrect ? this.ui.success(summary) : this.ui.error(summary);

        this.logger.log(["", this.ui.separator(), conclusion, this.ui.time(durationMs), ""].join("\n"));

        return isCorrect;
    }

    #describeFailure({ message, location, output }) {
        const previous = this.#previous;

        // Si el archivo no se pudo cargar, todas sus pruebas fallan por lo mismo.
        if (previous?.message === message && samePlace(previous?.location, location)) {
            return ["Por la misma causa."];
        }

        return [
            ...message.split("\n"),
            this.ui.secondary(describeLocation(location)),
            ...describeOutput(output).map((line, index) => index === 0 ? line : `  ${line}`)
        ];
    }

    #clearActivity() {
        clearTimeout(this.#activity);
        this.#activity = null;
        this.ui.clearLine();
    }
}

function nameOf({ title, caseName }) {
    return caseName == null ? title : `${title} · ${caseName}`;
}

/** Como en los errores de ejecución: el archivo sólo se nombra si es otro. */
function describeLocation({ sourceName, startLine, startColumn }) {
    const line = `ínea ${startLine}, columna ${startColumn}`;

    return sourceName == null ? `L${line}` : `Archivo ${sourceName}, l${line}`;
}

function samePlace(left, right) {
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
