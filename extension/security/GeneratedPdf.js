import { ApplicationError } from "../../src/api/shared/application.js";

// Nombres que darían comportamiento al documento. Los que genera la vista sólo dibujan.
const ACTIVE_CONTENT = /\/(?:JavaScript|OpenAction|AcroForm|Launch|EmbeddedFiles?|RichMedia|SubmitForm|ImportData)\b/u;

/** Comprueba el PDF que devuelve una vista antes de escribirlo. */
export function decodeGeneratedPdf(data) {
    const invalid = () => ApplicationError.invalidRequest("El archivo generado no es un PDF válido.");

    if (typeof data !== "string" || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(data)) {
        throw invalid();
    }

    const bytes = Buffer.from(data, "base64");
    const text = bytes.toString("latin1");

    if (!text.startsWith("%PDF-1.7\n") || !text.endsWith("%%EOF\n") || ACTIVE_CONTENT.test(text)) {
        throw invalid();
    }

    return bytes;
}
