import { DEFAULT_GENERATION_CONTEXT } from "../GenerationContext.js";
import { RuntimeSourceTable } from "./RuntimeSourceTable.js";

/** Lo que separa las líneas de un archivo incluido de las del anterior en `line`. Ninguno tiene tantas. */
export const LINES_PER_FILE = 2 ** 24;

/**
 * Emite puntos de seguimiento que enlazan la ejecución de JavaScript con
 * ubicaciones 1-based del código CLRS. No conserva estado de ejecución: solo
 * genera llamadas al pequeño tracker incluido en el runtime.
 */
export class RuntimeLocationInstrumentation {

    constructor(options = {}) {
        const programKey =
            options.programKey ??
            DEFAULT_GENERATION_CONTEXT.programKey;

        this.markerName =
            options.markerName ??
            `setRuntimeLocation_${programKey}`;
        this.sources = new RuntimeSourceTable(options.sources);
    }

    /**
     * Tabla de archivos de un programa enlazado. Las ubicaciones de los
     * archivos incluidos llevan su índice; las del archivo principal no.
     *
     * @param {{ rootId: string, ids: ReadonlyArray<string> }|null} sources
     * @returns {() => void} restaura la tabla anterior
     */
    setSources(sources) {
        const previous = this.sources;

        this.sources = new RuntimeSourceTable(sources);

        return () => {
            this.sources = previous;
        };
    }

    /**
     * Genera una instrucción independiente antes de ejecutar un statement.
     */
    mark(location, options = {}) {
        const call = this.call(
            location,
            options
        );

        return call === ""
            ? ""
            : call + ";\n";
    }

    /**
     * Actualiza la ubicación cada vez que una expresión vuelve a evaluarse.
     * Es especialmente útil en condiciones e incrementos de ciclos.
     */
    wrap(expression, location, options = {}) {
        const call = this.call(location, options);

        return call === ""
            ? expression
            : `(${call}, ${expression})`;
    }

    /**
     * La línea como un solo número, que también dice de qué archivo es, para las funciones de la memoria:
     * se llaman millones de veces y no les hace falta más. Ver `createMemoryRuntime`.
     */
    line(location) {
        const startLine = normalizeLocation(location)?.startLine ?? null;

        return startLine === null ? "null" : String(startLine + ((this.sources.indexOf(location) ?? -1) + 1) * LINES_PER_FILE);
    }

    /**
     * La ubicación como valor, para una función que necesita saber desde dónde
     * se la llama.
     */
    literal(location) {
        const normalized = normalizeLocation(location);
        const sourceIndex = this.sources.indexOf(location);

        return JSON.stringify(normalized == null || sourceIndex == null
            ? normalized
            : { ...normalized, sourceIndex });
    }

    call(location, options = {}) {
        const normalized =
            normalizeLocation(location);

        if (normalized == null) {
            return "";
        }

        const sourceIndex = this.sources.indexOf(location);

        return (
            `${this.markerName}(` +
            `${normalized.startLine}, ` +
            `${normalized.startColumn}, ` +
            `${normalized.endLine}, ` +
            `${normalized.endColumn}` +
            (
                sourceIndex != null
                    ? `, ${options.debug === false ? "false" : "true"}, ${sourceIndex}`
                    : options.debug === false
                        ? ", false"
                        : ""
            ) +
            ")"
        );
    }
}

function normalizeLocation(location) {
    const startLine =
        positiveInteger(location?.startLine);

    if (startLine == null) {
        return null;
    }

    const startColumn =
        positiveInteger(
            location?.startColumn
        ) ?? 1;
    const endLine =
        positiveInteger(location?.endLine) ??
        startLine;
    const endColumn =
        positiveInteger(
            location?.endColumn
        ) ?? startColumn;

    return {
        startLine,
        startColumn,
        endLine:
            Math.max(startLine, endLine),
        endColumn:
            endLine < startLine
                ? startColumn
                : endColumn
    };
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}
