import { ApplicationError } from "../../src/api/shared/application.js";

export const EXTENSION_ID = "j-hernandez-dev.clrs-kit-esp";
/** El único ajuste de la persona: dónde está CLRS SDK, si no está donde lo deja su instalador. */
export const SDK_FOLDER_SETTING = "clrs.sdk.carpeta";

const isText = value => typeof value === "string" && value.length > 0;
const isDelay = value => Number.isFinite(value) && value >= 0;
const isCount = value => Number.isInteger(value) && value > 0;
const isFlag = value => typeof value === "boolean";

/** El valor de cada ajuste interno, qué se admite y cómo se dice. Ninguno lo cambia el usuario. */
const SETTINGS = Object.freeze({
    languageId: ["clrs-es", isText, "a non-empty string"],
    sdkDownloadUrl: ["https://clrs-lang.org/descargar", isText, "a non-empty string"],
    terminalName: ["CLRS", isText, "a non-empty string"],
    diagramViewType: ["clrsDiagram", isText, "a non-empty string"],
    diagramTitlePrefix: ["Diagrama de flujo", isText, "a non-empty string"],
    diagramInitialSourceDelay: [500, isDelay, "a number greater than or equal to zero"],
    complexityReportViewType: ["clrsComplexityReport", isText, "a non-empty string"],
    complexityReportTitlePrefix: ["Análisis de complejidad", isText, "a non-empty string"],
    complexityReportUpdateDelay: [180, isDelay, "a number greater than or equal to zero"],
    requirementsViewType: ["clrsRequirements", isText, "a non-empty string"],
    requirementsTitlePrefix: ["Especificación de requisitos", isText, "a non-empty string"],
    requirementsUpdateDelay: [300, isDelay, "a number greater than or equal to zero"],
    debugType: ["clrs", isText, "a non-empty string"],
    debugName: ["Depurar programa CLRS", isText, "a non-empty string"],
    diagnosticsDebounceMs: [300, isDelay, "a number greater than or equal to zero"],
    maximumAnalysisSnapshots: [16, isCount, "a positive integer"],
    initialShowCost: [false, isFlag, "a boolean"]
});

/** @param {Record<string, unknown>} [overrides] sólo lo que cambia una prueba */
export function createExtensionConfiguration(overrides = {}) {
    return Object.freeze(Object.fromEntries(Object.entries(SETTINGS).map(([name, [value, isValid, expected]]) => {
        const chosen = overrides[name] ?? value;

        if (!isValid(chosen)) { throw ApplicationError.configuration(`config.${name}`, expected); }

        return [name, chosen];
    })));
}
