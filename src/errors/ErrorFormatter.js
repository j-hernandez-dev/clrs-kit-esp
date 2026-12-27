import { LanguageError } from "./LanguageError.js";
import {
    TerminalUI
} from "../application/presenters/TerminalUI.js";

const PHASE_TITLES = Object.freeze({
    frontend: "Error de entrada",
    lexer: "Error léxico",
    indentation: "Error de indentación",
    parser: "Error de sintaxis",
    ast: "Error interno del compilador",
    "ast-validation":
        "Error interno del compilador",
    "ast-visitor":
        "Error interno del compilador",
    link: "Error de inclusión",
    semantic: "Error semántico",
    transpiler: "Error de compilación",
    "compiler-io":
        "Error de archivos",
    runtime: "Error de ejecución",
    cost: "Error de análisis",
    diagram: "Error de diagrama",
    io: "Error de exportación",
    "runtime-dependency": "Error del entorno gráfico",
    application: "Error de aplicación"
});

/**
 * @typedef {{
 *   rootSourceId?: string|null,
 *   sourceName?: (sourceId: string) => string|null|undefined
 * }} SourceDisplayOptions
 * Una ubicación de otro archivo que `rootSourceId` se presenta con su nombre:
 * el de `sourceName` o, si no lo da, el propio identificador.
 */

/**
 * Convierte un error del lenguaje en texto apto para consola o webview.
 *
 * @param {any} error
 * @param {string|null} [fallbackTitle]
 * @param {SourceDisplayOptions} [options]
 * @returns {string}
 */
export function formatLanguageError(
    error,
    fallbackTitle = null,
    displayOptions = {}
) {
    if (!(error instanceof LanguageError)) {
        return (
            "[Error interno] " +
            "Ocurrió un error interno inesperado."
        );
    }

    const options = withSourceDisplay(error, displayOptions);

    const title = getErrorTitle(
        error,
        fallbackTitle
    );
    const lines = [
        `[${title}] ${getPublicMessage(error)}`
    ];

    if (error.location?.startLine != null) {
        lines.push(formatLocation(error.location, options));
    }

    for (const related of summaryRelated(error)) {
        lines.push(`  ${formatRelated(related, options)}`);
    }

    for (
        const diagnostic
        of visibleDiagnostics(error)
    ) {
        lines.push(`- ${diagnostic.message}`);

        if (diagnostic.location?.startLine != null) {
            lines.push(`  ${formatLocation(diagnostic.location, options)}`);
        }

        for (const related of diagnostic.related ?? []) {
            lines.push(`    ${formatRelated(related, options)}`);
        }
    }

    return lines.join("\n");
}

/**
 * Presenta un diagnóstico que ya es solo datos, como los que recibe una
 * vista: su mensaje es público, pero no es una instancia de `LanguageError`.
 *
 * @param {{ message: string, phase?: string|null, location?: any }} diagnostic
 * @param {string|null} [fallbackTitle]
 */
export function formatDiagnostic(diagnostic, fallbackTitle = null) {
    const title = PHASE_TITLES[diagnostic.phase] ?? fallbackTitle ?? "Error";
    const lines = [`[${title}] ${diagnostic.message}`];

    if (diagnostic.location?.startLine != null) {
        lines.push(formatLocation(diagnostic.location));
    }

    return lines.join("\n");
}

/**
 * Aplica la presentación minimalista del ejecutor de consola. Acepta también
 * `rootSourceId` y `sourceName` para nombrar ubicaciones de otros archivos.
 */
export function formatTerminalError(
    error,
    terminalOptions = {}
) {
    const options = withSourceDisplay(error, terminalOptions);
    const terminalUI =
        options.terminalUI ??
        new TerminalUI({
            stream:
                options.stream ??
                process.stderr,
            environment:
                options.environment ??
                process.env
        });
    const title =
        getErrorTitle(
            error,
            options.fallbackTitle ?? null
        );
    const displayName =
        options.displayName ?? null;
    const status =
        options.status ??
        getTerminalStatus(error);
    const lines = [
        terminalUI.header(
            null,
            options.title ??
                "CLRS Runtime"
        )
    ];

    if (displayName) {
        lines.push(
            terminalUI.activity(
                displayName
            )
        );
    }

    lines.push(
        "",
        terminalUI.error(title),
        ""
    );

    for (
        const line
        of getPublicMessage(error).split("\n")
    ) {
        lines.push(`  ${line}`);
    }

    if (error?.location?.startLine != null) {
        lines.push(
            terminalUI.secondary(
                `  ${formatLocation(error.location, options)}`
            )
        );
    }

    for (const related of summaryRelated(error)) {
        lines.push(
            terminalUI.secondary(
                `    ${formatRelated(related, options)}`
            )
        );
    }

    for (
        const diagnostic
        of visibleDiagnostics(error)
    ) {
        lines.push("");

        for (
            const [index, line]
            of diagnostic.message
                .split("\n")
                .entries()
        ) {
            lines.push(
                index === 0
                    ? `  • ${line}`
                    : `    ${line}`
            );
        }

        if (
            diagnostic.location
                ?.startLine != null
        ) {
            lines.push(
                terminalUI.secondary(
                    "    " +
                    formatLocation(
                        diagnostic.location,
                        options
                    )
                )
            );
        }

        for (const related of diagnostic.related ?? []) {
            lines.push(
                terminalUI.secondary(
                    `      ${formatRelated(related, options)}`
                )
            );
        }
    }

    if (
        error?.audience === "developer" &&
        error?.code
    ) {
        lines.push(
            "",
            `  Código: ${error.code}`
        );
    }

    lines.push(
        "",
        terminalUI.separator(),
        terminalUI.status(status)
    );

    return lines.join("\n");
}

/**
 * Conserva mensaje, stack y causas originales para logs de desarrollo.
 */
export function formatDeveloperError(error) {
    const phase =
        error?.phase ?? "internal";
    const code =
        error?.code ?? "UNCLASSIFIED";
    const name =
        error?.name ?? "Error";
    const message =
        error?.technicalMessage ??
        error?.message ??
        String(error);
    const lines = [
        `[developer][${phase}][${code}]`,
        `${name}: ${message}`
    ];

    if (error?.stack) {
        lines.push("", error.stack);
    }

    let cause = error?.cause;

    while (cause != null) {
        lines.push(
            "",
            "Caused by:",
            cause.stack ??
            cause.message ??
            String(cause)
        );
        cause = cause.cause;
    }

    return lines.join("\n");
}

export function shouldLogDeveloperError(error) {
    return (
        error?.audience === "developer" ||
        error?.cause != null
    );
}

function getErrorTitle(
    error,
    fallbackTitle = null
) {
    return (
        fallbackTitle ??
        PHASE_TITLES[error?.phase] ??
        "Error interno"
    );
}

export function getPublicMessage(error) {
    if (error instanceof LanguageError) {
        return error.publicMessage;
    }

    return "Ocurrió un error interno inesperado.";
}

/**
 * @param {any} location
 * @param {SourceDisplayOptions} [options]
 */
export function formatLocation(location, options = {}) {
    const line = location.startLine;
    const column = location.startColumn;
    const position =
        column == null
            ? `línea ${line}`
            : `línea ${line}, columna ${column}`;
    const source = foreignSourceName(
        location.sourceId,
        options
    );

    return source == null
        ? position.charAt(0).toUpperCase() + position.slice(1)
        : `Archivo ${source}, ${position}`;
}

function foreignSourceName(sourceId, options) {
    if (
        sourceId == null ||
        sourceId === (options?.rootSourceId ?? null)
    ) {
        return null;
    }

    return options?.sourceName?.(sourceId) ?? sourceId;
}

/** Las opciones explícitas mandan sobre las que trae el error. */
function withSourceDisplay(error, options) {
    return error?.sourceDisplay == null
        ? options
        : { ...error.sourceDisplay, ...options };
}

/**
 * Ubicaciones relacionadas, por ejemplo el error real dentro de un archivo
 * incluido: «↳ Archivo util.clrs, línea 3, columna 9: mensaje».
 */
function formatRelated(related, options) {
    return related.location?.startLine == null
        ? `↳ ${related.message}`
        : `↳ ${formatLocation(related.location, options)}: ${related.message}`;
}

/** Las relacionadas del diagnóstico que repite el mensaje principal. */
function summaryRelated(error) {
    if (
        !(error instanceof LanguageError) ||
        error.audience === "developer"
    ) {
        return [];
    }

    const first = error.diagnostics[0];

    return first?.message === error.message
        ? first.related ?? []
        : [];
}

function visibleDiagnostics(error) {
    if (
        !(error instanceof LanguageError) ||
        error.audience === "developer"
    ) {
        return [];
    }

    const firstDiagnosticIsSummary =
        error.diagnostics[0]?.message !==
        error.message;
    const diagnosticStart =
        firstDiagnosticIsSummary
            ? 0
            : 1;

    return error.diagnostics.slice(
        diagnosticStart
    );
}

function getTerminalStatus(error) {
    return error?.phase === "runtime"
        ? "Error"
        : "No ejecutado";
}
