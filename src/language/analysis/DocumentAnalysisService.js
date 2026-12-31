import { ApplicationError } from "../../errors/ApplicationError.js";
import { DocumentAnalysisSnapshot } from "./DocumentAnalysisSnapshot.js";
import {
    awaitDocumentAnalysis,
    checkDocumentAnalysisSignal,
    documentAnalysisCancelled,
    scheduleDocumentAnalysis
} from "./DocumentAnalysisCancellation.js";

const DEFAULT_MAXIMUM_SNAPSHOTS = 16;

/**
 * Una revisión activa por URI y una caché LRU de snapshots.
 *
 * Un documento que incluye otros archivos depende de ellos: cuando uno cambia, quien aloja el servicio descarta lo que se sabía
 * de los documentos que lo usan (`invalidateDocuments`) y se avisa a los oyentes de `onDidInvalidate`.
 */
export class DocumentAnalysisService {

    #snapshots = new Map();
    #documents = new Map();
    #invalidationListeners = new Set();
    disposed = false;

    constructor(options = {}) {
        this.programReader = requireMethod(options.programReader, "programReader", "analyze");
        this.analyzeCost = requireFunction(options.analyzeCost, "analyzeCost");
        this.scheduleAnalysis = requireFunction(
            options.scheduleAnalysis ?? scheduleDocumentAnalysis, "scheduleAnalysis");

        this.maximumSnapshots = options.maximumSnapshots ?? DEFAULT_MAXIMUM_SNAPSHOTS;
        if (!Number.isInteger(this.maximumSnapshots) || this.maximumSnapshots <= 0) {
            throw ApplicationError.configuration("maximumSnapshots", "a positive integer");
        }
    }

    /** Registra la revisión de un documento. Falso si no es la última. */
    #observe(document) {
        this.#ensureActive();
        if (document?.isClosed === true) { return false; }

        const key = getDocumentKey(document);
        const version = document.version ?? null;
        const previous = this.#documents.get(key);
        if (previous?.document === document) {
            if (Object.is(previous.version, version)) { return true; }
            if (Number.isSafeInteger(previous.version) &&
                (!Number.isSafeInteger(version) || version < previous.version)) { return false; }
        } else if (previous && previous.document.isClosed !== true) {
            return false;
        }

        const entry = { document, version, work: null };
        this.#documents.set(key, entry);
        if (previous || !Object.is(this.#snapshots.get(key)?.version, version)) {
            this.#snapshots.delete(key);
        }
        this.#cancel(previous);
        return true;
    }

    async analyzeDocumentAsync(document, { signal } = {}) {
        checkDocumentAnalysisSignal(signal);
        const { source, entry } = this.#capture(document);
        checkDocumentAnalysisSignal(signal);
        const cached = this.#match(source);
        if (cached) { return cached; }

        if (entry.work?.sourceCode !== source.sourceCode) {
            this.#cancel(entry);
        }

        if (entry.work == null) {
            const work = { sourceCode: source.sourceCode, controller: new AbortController(), waiters: 0 };
            entry.work = work;
            work.promise = this.#analyzeDeferred(source, entry, work);
        }

        const work = entry.work;
        work.waiters += 1;
        try {
            const snapshot = await awaitDocumentAnalysis(work.promise, signal);
            checkDocumentAnalysisSignal(signal);
            this.#checkCurrent(source, entry);
            return snapshot;
        } finally {
            work.waiters -= 1;
            if (entry.work === work && work.waiters === 0) { this.#cancel(entry); }
        }
    }

    /**
     * Lo que se sabía de unos documentos ya no vale, aunque su texto sea el mismo.
     * Sin indicarlos, de todos.
     *
     * @param {readonly string[]} [keys]
     */
    invalidateDocuments(keys = [...this.#documents.keys()]) {
        for (const key of keys) {
            this.#snapshots.delete(key);
            this.#cancel(this.#documents.get(key));
            this.#documents.delete(key);
        }

        if (keys.length > 0) {
            for (const listener of this.#invalidationListeners) {
                listener(keys);
            }
        }
    }

    /** Oyentes de las claves cuyos resultados se descartaron. */
    onDidInvalidate(listener) {
        this.#invalidationListeners.add(listener);
        return { dispose: () => this.#invalidationListeners.delete(listener) };
    }

    invalidateDocument(document) {
        const key = getDocumentKey(document);
        const entry = this.#documents.get(key);
        if (entry && entry.document !== document) { return false; }

        this.#documents.delete(key);
        this.#cancel(entry);

        return this.#snapshots.delete(key);
    }

    dispose() {
        if (this.disposed) { return; }
        this.disposed = true;
        this.#documents.forEach(entry => this.#cancel(entry));
        this.#documents.clear();
        this.#snapshots.clear();
        this.#invalidationListeners.clear();
    }

    #capture(document) {
        if (!this.#observe(document)) { throw documentAnalysisCancelled(); }
        const entry = this.#documents.get(getDocumentKey(document));
        const source = createDocumentRequest(document);
        this.#checkCurrent(source, entry);
        return { source, entry };
    }

    #checkCurrent(source, entry) {
        if (!entry || !Object.is(entry.version, source.version) || !this.#isCurrent(source.key, entry)) {
            throw documentAnalysisCancelled();
        }
    }

    #isCurrent(key, entry) {
        return !this.disposed && this.#documents.get(key) === entry &&
            entry.document.isClosed !== true &&
            Object.is(entry.version, entry.document.version ?? null);
    }

    #cancel(entry) {
        const work = entry?.work;
        if (!work) { return; }
        entry.work = null;
        work.controller.abort(documentAnalysisCancelled());
    }

    #match(source) {
        const cached = this.#snapshots.get(source.key);
        if (!cached || !Object.is(cached.version, source.version) || cached.sourceCode !== source.sourceCode) {
            return null;
        }
        this.#store(cached);
        return cached;
    }

    #store(snapshot) {
        this.#snapshots.delete(snapshot.key);
        if (this.#snapshots.size >= this.maximumSnapshots) {
            this.#snapshots.delete(this.#snapshots.keys().next().value);
        }
        this.#snapshots.set(snapshot.key, snapshot);
    }

    async #analyzeDeferred(source, entry, work) {
        const { signal } = work.controller;
        try {
            // Inicia en el siguiente microtask para que work ya tenga su primer lector.
            await Promise.resolve();
            checkDocumentAnalysisSignal(signal);
            await awaitDocumentAnalysis(this.scheduleAnalysis(signal), signal);
            this.#checkCurrent(source, entry);
            const cached = this.#match(source);
            if (cached) { return cached; }

            const analysis = await awaitDocumentAnalysis(
                this.programReader.analyze(source.sourceCode, { signal, uri: source.key }), signal);
            this.#checkCurrent(source, entry);
            checkDocumentAnalysisSignal(signal);
            const snapshot = this.#match(source) ?? this.#snapshot(source, analysis);
            this.#store(snapshot);
            return snapshot;
        } finally {
            if (entry.work === work) { entry.work = null; }
        }
    }

    #snapshot(source, analysis) {
        return new DocumentAnalysisSnapshot({ ...source, analysis, analyzeCost: this.analyzeCost });
    }

    #ensureActive() {
        if (this.disposed) {
            throw new ApplicationError("DocumentAnalysisService is disposed.", {
                code: "CLRS_DOCUMENT_ANALYSIS_DISPOSED",
                audience: "developer",
                publicMessage: "El servicio de análisis no está disponible."
            });
        }
    }
}

function createDocumentRequest(document) {
    if (typeof document?.getText !== "function") {
        throw ApplicationError.configuration("document", "getText()");
    }

    const sourceCode = document.getText();

    if (typeof sourceCode !== "string") {
        throw ApplicationError.invalidRequest("El análisis documental requiere código fuente.");
    }

    return {
        key: getDocumentKey(document),
        version: document.version ?? null,
        sourceCode
    };
}

function getDocumentKey(document) {
    const uri = document?.uri;
    return requireKey(typeof uri === "string" ? uri : uri?.toString?.());
}

function requireKey(value) {
    if (typeof value !== "string" || value.length === 0) {
        throw ApplicationError.invalidRequest("El análisis documental requiere una clave no vacía.");
    }
    return value;
}

function requireMethod(dependency, name, method) {
    if (typeof dependency?.[method] !== "function") {
        throw ApplicationError.configuration(name, `${method}()`);
    }
    return dependency;
}

function requireFunction(value, name) {
    if (typeof value !== "function") {
        throw ApplicationError.configuration(name, "a function");
    }
    return value;
}
