import { ApplicationError } from "../../errors/ApplicationError.js";

export const DOCUMENT_ANALYSIS_CANCELLED = "CLRS_DOCUMENT_ANALYSIS_CANCELLED";

export function isDocumentAnalysisCancelled(error) {
    return error?.code === DOCUMENT_ANALYSIS_CANCELLED;
}

export function documentAnalysisCancelled() {
    return new ApplicationError("El análisis se canceló o ya no corresponde a la revisión abierta.", {
        code: DOCUMENT_ANALYSIS_CANCELLED
    });
}

export function checkDocumentAnalysisSignal(signal) {
    if (signal?.aborted) { throw documentAnalysisCancelled(); }
}

// Deja que un consumidor cancele su espera sin cancelar a los otros lectores.
export function awaitDocumentAnalysis(value, signal) {
    const promise = Promise.resolve(value);
    if (signal == null) { return promise; }

    return new Promise((resolve, reject) => {
        const onAbort = () => {
            signal.removeEventListener("abort", onAbort);
            reject(documentAnalysisCancelled());
        };
        promise.then(
            result => { signal.removeEventListener("abort", onAbort); resolve(result); },
            error => { signal.removeEventListener("abort", onAbort); reject(error); }
        );
        if (signal.aborted) { onAbort(); }
        else { signal.addEventListener("abort", onAbort, { once: true }); }
    });
}

// Cede un turno antes de la fase síncrona y retira el temporizador si se cancela.
export function scheduleDocumentAnalysis(signal) {
    return new Promise((resolve, reject) => {
        checkDocumentAnalysisSignal(signal);
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            resolve();
        }, 0);
        function onAbort() {
            clearTimeout(timer);
            reject(documentAnalysisCancelled());
        }
        signal.addEventListener("abort", onAbort, { once: true });
    });
}
