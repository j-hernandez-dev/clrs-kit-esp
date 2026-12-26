import assert from "node:assert/strict";

import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../../src/api/shared/webview.js";
import { DiagramCommandController } from "../../extension/controllers/DiagramCommandController.js";

/**
 * El controlador real del diagrama con archivos en memoria y un host
 * simulado: sirve para probar varios archivos sin VS Code.
 */

export function applyPlan(source, plan) {
    return plan.edits.reduce((text, edit) => {
        assert.equal(text.slice(edit.startOffset, edit.endOffset), edit.expectedText);
        return text.slice(0, edit.startOffset) + edit.newText + text.slice(edit.endOffset);
    }, source);
}

export function createServices(initial) {
    const files = { ...initial };
    const sourceResolver = {
        canonicalize: path => new MemorySourceResolver(files, { caseInsensitive: true }).canonicalize(path),
        read: sourceId => new MemorySourceResolver(files, { caseInsensitive: true }).read(sourceId)
    };
    const documentAnalysisService = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }),
        analyzeCost: () => null
    });

    return { files, sourceResolver, documentAnalysisService };
}

let nextVersion = 1;

/** Sesión del host sobre un documento con texto y versión que cambian. */
export function createSession(path, text, { wholeDocument = true, isUntitled = false } = {}) {
    const document = {
        uri: { scheme: isUntitled ? "untitled" : "file", fsPath: path, toString: () => `file:///${path}` },
        languageId: "clrs-es",
        version: nextVersion,
        isUntitled,
        isClosed: false,
        text,
        getText() { return this.text; }
    };

    return {
        document,
        documentUri: document.uri.toString(),
        fileName: path.split("/").at(-1),
        filePath: path,
        get version() { return document.version; },
        getSource: () => document.text,
        getSourceOrigin: () => ({ startLine: 1, startColumn: 1 }),
        getSelection: () => null,
        isWholeDocument: () => wholeDocument,
        matchesSession(other) { return other?.documentUri === this.documentUri; },
        edit(value) {
            document.text = value;
            document.version += 1;
        }
    };
}

const trusted = { check: () => null, require() {} };

export function createController(session, services, overrides = {}) {
    const posted = [];
    const titles = [];
    const scheduled = [];
    const failures = [];
    const infos = [];
    const applied = [];
    const watched = new Set();
    let documentListener = null;
    const subscriptions = { active: 0 };
    const subscribe = listener => {
        documentListener = listener;
        subscriptions.active += 1;
        return { dispose() { subscriptions.active -= 1; } };
    };
    const panel = {
        postMessage(message) {
            // Los mismos controles que aplica el panel real. Un mensaje mal formado
            // es un fallo de la prueba; uno que no cabe se rechaza, como en VS Code.
            try {
                decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(JSON.stringify(
                    createVisualizationMessage("diagram", "host_to_webview", message)
                )));
            } catch (error) {
                if (error.code === "WEBVIEW_SIZE") { return false; }
                throw error;
            }
            posted.push(message);
            return true;
        },
        onMessage: () => ({ dispose() {} }),
        onDispose: () => ({ dispose() {} }),
        setTitle: title => titles.push(title),
        reveal() {},
        dispose() {}
    };
    const controller = new DiagramCommandController({
        capabilities: trusted,
        host: {
            getActiveDocument: () => session,
            createPanel: () => panel,
            panelTitle: document => `Diagrama - ${document.fileName}`,
            schedule(callback, delay) {
                const entry = { callback, delay, disposed: false };
                scheduled.push(entry);
                return { dispose() { entry.disposed = true; } };
            },
            onDocumentChange: (document, listener) => subscribe(listener),
            onSelectionChange: () => ({ dispose() {} }),
            onSourcesChange(sourceIds, listener) {
                const entry = { sourceIds, listener };
                watched.add(entry);
                return { dispose: () => watched.delete(entry) };
            },
            revealLocation: async () => true,
            // Sin otra indicación, se elige incluir un archivo.
            pickIncludeKind: async () => ({ library: null }),
            saveDocument: async () => true,
            saveSvg: async () => true,
            // VS Code devuelve el mismo texto con su misma versión.
            async reopenDocument({ document }) {
                document.isClosed = false;
                return null;
            },
            async applySourceEdits(document, plan) {
                assert.equal(plan.expectedDocumentVersion, document.version);
                applied.push(plan);
                document.edit(applyPlan(document.getSource(), plan));
                documentListener?.();
                return true;
            },
            ...overrides.host
        },
        presenter: {
            info: text => infos.push(text),
            present: result => failures.push(result.errors[0])
        },
        executionTraceService: { getSnapshot: () => null, subscribe: () => ({ dispose() {} }) },
        documentAnalysisService: services.documentAnalysisService,
        sourceResolver: services.sourceResolver,
        initialSourceDelay: 0,
        ...overrides.controller
    });

    controller.openDiagram({}, session);

    return {
        controller, panel, posted, titles, scheduled, failures, infos, applied, subscriptions, watched,
        send: message => controller.handlePanelMessage(message, panel),
        last: type => posted.filter(message => message.type === type).at(-1)
    };
}
