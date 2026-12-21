import { ApplicationError } from "../../errors/ApplicationError.js";
import { DocumentAnalysisSnapshot } from "./DocumentAnalysisSnapshot.js";
import { sourcePathKey } from "../linking/SourcePaths.js";
import {
    awaitDocumentAnalysis,
    checkDocumentAnalysisSignal,
    documentAnalysisCancelled,
    scheduleDocumentAnalysis
} from "./DocumentAnalysisCancellation.js";

export { DocumentAnalysisSnapshot } from "./DocumentAnalysisSnapshot.js";

const DEFAULT_MAXIMUM_SNAPSHOTS = 16;

/**
 * Una revisión activa por URI y una caché LRU de snapshots. Las capturas
 * independientes se pueden analizar sin desplazar una revisión abierta.
 *
 * Un documento que incluye otros archivos depende de ellos: cuando quien
 * aloja el servicio avisa que uno cambió (`invalidateSource`), se descartan
 * los resultados que lo usaban y se avisa a los oyentes de `onDidInvalidate`.
 */
export class DocumentAnalysisService {

    #snapshots = new Map();
    #documents = new Map();
    #invalidation = 0;
    #dependencies = new Map();
    #invalidationListeners = new Set();
    #dependencyListeners = new Set();
    disposed = false;

    constructor(options = {}) {
        this.languageDiagnosticsService = requireMethod(
            options.languageDiagnosticsService, "languageDiagnosticsService", "analyze");
        this.analyzeCost = requireFunction(options.analyzeCost, "analyzeCost");
        this.performanceMonitor = options.performanceMonitor == null ? null
            : requireMethod(options.performanceMonitor, "performanceMonitor", "measure");
        this.scheduleAnalysis = requireFunction(
            options.scheduleAnalysis ?? scheduleDocumentAnalysis, "scheduleAnalysis");

        this.maximumSnapshots = options.maximumSnapshots ?? DEFAULT_MAXIMUM_SNAPSHOTS;
        if (!Number.isInteger(this.maximumSnapshots) || this.maximumSnapshots <= 0) {
            throw ApplicationError.configuration("maximumSnapshots", "a positive integer");
        }
    }

    /** Analiza una captura exacta; su versión no convierte la captura en documento activo. */
    analyze(request = {}) {
        this.#ensureActive();
        const source = normalizeRequest(request);
        const cached = this.#match(source);
        if (cached) { return cached; }

        const marker = this.#invalidation;
        const snapshot = this.#createSynchronousSnapshot(source);
        if (!this.disposed && marker === this.#invalidation && !this.#documents.has(source.key)) {
            const current = this.#snapshots.get(source.key);
            if (!Number.isSafeInteger(current?.version) ||
                (Number.isSafeInteger(source.version) && source.version > current.version)) {
                this.#store(snapshot);
            }
        }
        return snapshot;
    }

    /** Registra cambios de documento antes de esperar un debounce o iniciar trabajo. */
    observeDocument(document) {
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

    analyzeDocument(document) {
        const { source, entry } = this.#capture(document);
        const snapshot = this.#match(source) ?? this.#createSynchronousSnapshot(source);
        this.#checkCurrent(source, entry);
        this.#store(snapshot);
        return snapshot;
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
     * Un archivo incluido cambió, apareció o desapareció. Descarta los
     * resultados que dependían de él y devuelve sus claves.
     *
     * @param {string} sourcePath ruta del archivo
     * @returns {string[]}
     */
    invalidateSource(sourcePath) {
        const changed = sourceIdentity(sourcePath);

        if (changed == null) {
            return [];
        }

        const keys = [...this.#dependencies]
            .filter(([, dependencies]) => dependencies.has(changed))
            .map(([key]) => key);

        // Sus dependencias se conservan hasta que el documento se vuelva a
        // analizar: un cambio posterior también debe avisar.
        for (const key of keys) {
            this.#invalidation += 1;
            this.#snapshots.delete(key);
            this.#cancel(this.#documents.get(key));
            this.#documents.delete(key);
        }

        if (keys.length > 0) {
            for (const listener of this.#invalidationListeners) {
                listener(keys);
            }
        }

        return keys;
    }

    /** Oyentes de las claves cuyos resultados se descartaron. */
    onDidInvalidate(listener) {
        this.#invalidationListeners.add(listener);
        return { dispose: () => this.#invalidationListeners.delete(listener) };
    }

    /** Oyentes del conjunto de archivos de los que dependen los documentos. */
    onDidChangeDependencies(listener) {
        this.#dependencyListeners.add(listener);
        return { dispose: () => this.#dependencyListeners.delete(listener) };
    }

    /** Rutas de los archivos incluidos por los documentos analizados. */
    get dependencies() {
        const all = new Set();

        for (const paths of this.#dependencies.values()) {
            for (const path of paths.values()) {
                all.add(path);
            }
        }

        return [...all];
    }

    peek(key) {
        const identity = String(key);
        const entry = this.#documents.get(identity);
        if (entry && !this.#isCurrent(identity, entry)) { return null; }
        return this.#snapshots.get(identity) ?? null;
    }

    invalidate(key) {
        const identity = String(key);
        this.#invalidation += 1;
        const entry = this.#documents.get(identity);
        this.#documents.delete(identity);
        const removed = this.#snapshots.delete(identity);
        this.#cancel(entry);
        this.#trackDependencies(identity, null);
        return removed;
    }

    invalidateDocument(document) {
        const key = getDocumentKey(document);
        const entry = this.#documents.get(key);
        if (entry && entry.document !== document) { return false; }
        return this.invalidate(key);
    }

    clear() {
        const entries = [...this.#documents.values()];
        this.#invalidation += 1;
        this.#documents.clear();
        this.#snapshots.clear();
        for (const entry of entries) { this.#cancel(entry); }
        if (this.#dependencies.size > 0) {
            this.#dependencies.clear();
            this.#notifyDependencies();
        }
    }

    get size() { return this.#snapshots.size; }

    dispose() {
        if (this.disposed) { return; }
        this.disposed = true;
        this.clear();
        this.#invalidationListeners.clear();
        this.#dependencyListeners.clear();
    }

    #capture(document) {
        if (!this.observeDocument(document)) { throw documentAnalysisCancelled(); }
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
        this.#trackDependencies(snapshot.key, snapshot.dependencies);
        this.#snapshots.delete(snapshot.key);
        if (this.#snapshots.size >= this.maximumSnapshots) {
            this.#snapshots.delete(this.#snapshots.keys().next().value);
        }
        this.#snapshots.set(snapshot.key, snapshot);
    }

    /**
     * Las dependencias se recuerdan por documento aunque la caché LRU
     * descarte su resultado: sus diagnósticos siguen publicados.
     */
    #trackDependencies(key, dependencies) {
        const previous = this.#dependencies.get(key);
        const next = new Map(
            (dependencies ?? [])
                .map(path => [sourceIdentity(path), path])
                .filter(([identity]) => identity != null)
        );

        if (next.size === 0) {
            if (!this.#dependencies.delete(key)) { return; }
        } else if (previous != null && sameKeys(previous, next)) {
            return;
        } else {
            this.#dependencies.set(key, next);
        }

        this.#notifyDependencies();
    }

    #notifyDependencies() {
        const dependencies = this.dependencies;

        for (const listener of this.#dependencyListeners) {
            listener(dependencies);
        }
    }

    #analyze(source, signal) {
        const analyze = () => this.languageDiagnosticsService.analyze(source.sourceCode, {
            signal,
            sourcePath: source.sourcePath
        });
        return this.performanceMonitor == null ? analyze() : this.performanceMonitor.measure("analysis.document", analyze);
    }

    #createSynchronousSnapshot(source) {
        const analysis = this.#analyze(source);
        if (typeof analysis?.then === "function") {
            Promise.resolve(analysis).catch(() => {});
            throw ApplicationError.configuration("languageDiagnosticsService", "a synchronous analyze() result");
        }
        return this.#snapshot(source, analysis);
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

            const analysis = await awaitDocumentAnalysis(this.#analyze(source, signal), signal);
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
        return new DocumentAnalysisSnapshot({
            ...source,
            analysis,
            analyzeCost: this.analyzeCost,
            performanceMonitor: this.performanceMonitor
        });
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

export function createDocumentRequest(document) {
    if (typeof document?.getText !== "function") {
        throw ApplicationError.configuration("document", "getText()");
    }

    return normalizeRequest({
        key: getDocumentKey(document),
        version: document.version,
        sourceCode: document.getText(),
        sourcePath: getDocumentSourcePath(document)
    });
}

/**
 * Ruta en disco de un documento guardado, o null si no la tiene (por
 * ejemplo, un documento nuevo sin guardar).
 */
export function getDocumentSourcePath(document) {
    if (typeof document?.sourcePath === "string") {
        return document.sourcePath;
    }

    const uri = document?.uri;

    if (uri != null && typeof uri === "object") {
        return uri.scheme === "file" && typeof uri.fsPath === "string"
            ? uri.fsPath
            : null;
    }

    if (typeof uri === "string" && uri.startsWith("file://")) {
        try {
            const pathname = decodeURIComponent(new URL(uri).pathname);

            return /^\/[A-Za-z]:\//u.test(pathname) ? pathname.slice(1) : pathname;
        } catch {
            return null;
        }
    }

    return null;
}

function sourceIdentity(path) {
    return sourcePathKey(path);
}

function sameKeys(left, right) {
    return left.size === right.size && [...left.keys()].every(key => right.has(key));
}

export function getDocumentKey(document) {
    const uri = document?.uri;
    return requireKey(typeof uri === "string" ? uri : uri?.toString?.());
}

function normalizeRequest({ key, version, sourceCode, sourcePath = null }) {
    if (typeof sourceCode !== "string") {
        throw ApplicationError.invalidRequest("El análisis documental requiere código fuente.");
    }
    return {
        key: requireKey(key),
        version: version ?? null,
        sourceCode,
        sourcePath: typeof sourcePath === "string" && sourcePath !== "" ? sourcePath : null
    };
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
