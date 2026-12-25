/** Lo que comparten las correcciones y las orientaciones: su petición y sus planes. */

/** @returns {string} */
export function requireSourceCode(value) {
    if (typeof value !== "string") {
        throw new TypeError("La planificación de correcciones requiere código fuente.");
    }

    return value;
}

/** Los diagnósticos de una petición: una lista en `diagnostics` o uno solo en `diagnostic`. */
export function requestedDiagnostics({ diagnostics, diagnostic }) {
    return (Array.isArray(diagnostics) ? diagnostics : [diagnostic]).filter(item => item != null);
}

/** El código de un diagnóstico, que VS Code también entrega como `{ value }`. */
export function diagnosticCodeValue(code) {
    const value = code != null && typeof code === "object" ? code.value : code;

    return typeof value === "string" ? value : "";
}

export function locationOf(source) {
    const { startLine = null, startColumn = null, endLine = null, endColumn = null } = source ?? {};

    return source == null ? null : Object.freeze({ startLine, startColumn, endLine, endColumn });
}

/** Dos diagnósticos pueden llevar al mismo plan: se ofrece una vez. */
export function withoutRepeatedPlans(plans) {
    return Object.freeze([...new Map(plans.map(plan => [plan.id, plan])).values()]);
}
