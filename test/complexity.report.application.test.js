import test from "node:test";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { createExtensionConfiguration } from "../extension/config/ExtensionConfiguration.js";
import assert from "node:assert/strict";

import {
    ComplexityReportController
} from "../extension/controllers/ComplexityReportController.js";
import {
    VSCodeComplexityReportHost
} from "../extension/adapters/VSCodeComplexityReportHost.js";
import { createWorkspaceCapabilities } from "../extension/security/WorkspaceCapabilities.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";
import { settle } from "./support/DiagramHostHarness.js";
import { programReader } from "./support/ProgramReader.js";

test("el panel comparte el snapshot documental y conserva su versión exacta", async () => {
    const fixture = createFixture();

    const opened = fixture.controller
        .openReport(
            { extensionUri: {} },
            { functionId: "TF" }
        );

    await settle();
    assert.equal(opened.ok, true);
    assert.equal(
        fixture.analysisRequests.length,
        1
    );
    assert.equal(
        fixture.analysisRequests[0],
        fixture.rawDocument
    );
    assert.deepEqual(
        fixture.messages[0],
        {
            type: "complexity-report",
            report: fixture.presentation,
            selectedFunctionId: "TF",
            documentVersion: 3
        }
    );

    fixture.rawDocument.version = 4;
    fixture.documentChange();
    await settle();

    assert.equal(
        fixture.analysisRequests.length,
        2
    );
    assert.equal(
        fixture.buildMetadata[1].version,
        4
    );
});

test("el informe se vuelve a hacer cuando cambia un archivo que incluye el programa", async () => {
    let invalidate = null;
    let isListening = true;
    const fixture = createFixture({
        onDidInvalidate(listener) {
            invalidate = listener;

            return { dispose() { isListening = false; } };
        }
    });

    // Sin el panel abierto no hay nada que actualizar.
    invalidate(["file:///a.clrs"]);
    assert.equal(fixture.messages.length, 0);

    fixture.controller.openReport({ extensionUri: {} });
    invalidate(["file:///otro.clrs"]);
    await settle();
    assert.equal(fixture.messages.length, 1);
    invalidate(["file:///otro.clrs", "file:///a.clrs"]);
    await settle();
    assert.equal(fixture.messages.length, 2);
    assert.equal(fixture.messages[1].type, "complexity-report");

    fixture.controller.dispose();
    assert.equal(isListening, false);
});

test("el panel navega al código mediante el host", async () => {
    const fixture = createFixture();

    fixture.controller.openReport(
        { extensionUri: {} }
    );
    await settle();

    const location = {
        startLine: 2,
        startColumn: 1
    };
    const navigation =
        await fixture.controller
            .handlePanelMessage({
                type: "navigate",
                location,
                documentVersion: 3
            }, fixture.panel);
    assert.equal(navigation.ok, true);
    assert.deepEqual(
        fixture.navigated,
        [location]
    );
});

test("el informe cancela el análisis anterior y sólo muestra resultados de la revisión actual", async () => {
    const requests = [];
    const fixture = createFixture({
        analyzeDocumentAsync(document, { signal }) {
            const result = Promise.withResolvers();
            requests.push({ version: document.version, signal, ...result });
            return result.promise;
        }
    });
    const { controller, rawDocument, messages } = fixture;
    controller.openReport({ extensionUri: {} });
    rawDocument.version = 4;
    fixture.documentChange();
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests[1].version, 4);

    requests[1].resolve(costSnapshot(4, { ok: true, value: {} }));
    await new Promise(setImmediate);
    assert.deepEqual(fixture.buildMetadata.map(metadata => metadata.version), [4]);
    assert.deepEqual(messages.map(message => message.type), ["complexity-report"]);

    requests[0].reject(new Error("Fallo anterior fuera de orden"));
    const closing = controller.postReport();
    controller.dispose();
    assert.equal(requests[2].signal.aborted, true);
    requests[2].resolve(costSnapshot(4, { ok: false, errors: [new Error("Panel cerrado")] }));
    assert.equal(await closing, false);
    assert.equal(messages.length, 1);
    assert.deepEqual(fixture.loggedErrors, []);
});

test("un error de costo de una revisión anterior no se publica con la versión nueva", async () => {
    const fixture = createFixture({
        async analyzeDocumentAsync(document) {
            return {
                version: document.version,
                getCostAnalysisResult() {
                    document.version += 1;
                    return { ok: false, errors: [new Error("Error de costo anterior")] };
                }
            };
        }
    });
    fixture.controller.openReport({ extensionUri: {} });
    await settle();
    assert.equal(fixture.rawDocument.version, 4);
    assert.deepEqual(fixture.messages, []);
    assert.deepEqual(fixture.loggedErrors, []);
    fixture.controller.dispose();
});

test("un error sólo nombra el archivo si es otro, y cumple el protocolo", async () => {
    const position = { startLine: 1, startColumn: 9 };

    for (const [location, expected] of [
        [{ ...position, sourceId: "C:/p/a.clrs" }, position],
        [{ ...position, sourceId: "C:/p/lib.clrs" }, { ...position, sourceId: "C:/p/lib.clrs" }],
        [undefined, null]
    ]) {
        const fixture = createFixture({
            analyzeDocumentAsync: async ({ version }) => costSnapshot(version, { ok: false, errors: [{ code: "E", message: "Falla.", location }] })
        });
        fixture.document.isForeign = sourceId => sourceId !== "C:/p/a.clrs";
        fixture.controller.openReport({ extensionUri: {} });
        await settle();

        const [message] = fixture.messages;
        assert.deepEqual(message.error, { code: "E", message: "Falla.", location: expected });
        assert.doesNotThrow(() => createVisualizationMessage("complexity-report", "host_to_webview", message));
    }
});

test("revela el informe enlazado cuando el Webview deja al editor sin documento activo", () => {
    const fixture = createFixture();

    const opened = fixture.controller
        .openReport({ extensionUri: {} });

    fixture.setActiveDocument(null);

    const reused = fixture.controller
        .openReport({ extensionUri: {} });

    assert.equal(opened.value.reused, false);
    assert.equal(reused.ok, true);
    assert.equal(reused.value.reused, true);
    assert.equal(
        reused.value.document,
        fixture.document
    );
    assert.equal(fixture.panel.revealCount, 1);
    assert.equal(
        fixture.analysisRequests.length,
        2
    );
});

test("el host revela el informe en su grupo actual", () => {
    const revealCalls = [];
    const rawPanel = {
        viewColumn: 7,
        webview: {
            html: "",
            postMessage() {},
            onDidReceiveMessage() {
                return disposable();
            }
        },
        onDidDispose() {
            return disposable();
        },
        reveal(...args) {
            revealCalls.push(args);
        },
        dispose() {}
    };
    const vscode = {
        ViewColumn: { Beside: 2 },
        Uri: {
            joinPath() {
                return {};
            }
        },
        window: {
            createWebviewPanel(viewType, title) {
                rawPanel.title = title;
                return rawPanel;
            }
        }
    };
    const host =
        new VSCodeComplexityReportHost(
            vscode,
            () => "<html></html>",
            {
                complexityReportViewType:
                    "clrsComplexityReport",
                complexityReportTitlePrefix:
                    createExtensionConfiguration().complexityReportTitlePrefix
            }
        );
    const panel = host.createPanel(
        { extensionUri: {} },
        { fileName: "programa.clrs" }
    );

    panel.reveal();

    assert.equal(rawPanel.title, "Análisis de complejidad - programa.clrs");
    assert.deepEqual(
        revealCalls,
        [[7, true]]
    );
});

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<< >>\nendobj\n%%EOF\n", "latin1");
const FUNCTIONS = [{ id: "TF", name: "F", location: { startLine: 2, startColumn: 1, endLine: 3, endColumn: 14 } }];

async function analyzeSource(document) {
    return {
        version: document.version,
        sourceCode: "// F\nF(n)\n    retornar n\nG()\n    F(1)\n",
        getCostAnalysisResult: () => ({ ok: true, value: {} })
    };
}

test("exporta el PDF de una función con su código y lo guarda una sola vez", async () => {
    const fixture = createFixture({ analyzeDocumentAsync: analyzeSource }, { functions: FUNCTIONS });
    const { controller, panel, messages, saved } = fixture;
    const ask = functionId => controller.handlePanelMessage({ type: "request-export-pdf", functionId, documentVersion: 3 }, panel);
    controller.openReport({ extensionUri: {} });
    await settle();

    assert.equal((await ask("TOtra")).value.ignored, true);
    assert.equal((await ask("TF")).value.requested, true);
    const request = messages.at(-1);
    assert.deepEqual({ ...request, requestId: null }, {
        type: "export-pdf",
        requestId: null,
        documentVersion: 3,
        functionId: "TF",
        source: {
            startLine: 2,
            lines: [
                [{ text: "F", kind: "function" }, { text: "(n)", kind: "plain" }],
                [{ text: "    ", kind: "plain" }, { text: "retornar", kind: "keyword" }, { text: " n", kind: "plain" }]
            ]
        },
        product: { name: "CLRS Kit Español", version: "9.9.9" }
    });
    assert.equal((await ask("TF")).value.requested, false, "Ya hay una exportación en curso.");

    const answer = { type: "pdf", requestId: request.requestId, documentVersion: 3, pdf: PDF.toString("base64") };
    assert.equal((await controller.handlePanelMessage({ ...answer, requestId: "otra" }, panel)).value.ignored, true);
    // Editar el programa mientras se genera no descarta lo que ya se pidió.
    fixture.rawDocument.version = 4;
    assert.equal((await controller.handlePanelMessage(answer, panel)).value.saved, true);
    assert.deepEqual(saved.map(item => [item.pdf.equals(PDF), item.functionName, item.document]), [[true, "F", fixture.document]]);
    assert.equal(saved[0].isCurrent(), true);
    assert.deepEqual(fixture.notices, ["Informe exportado correctamente."]);
    assert.equal((await controller.handlePanelMessage(answer, panel)).value.ignored, true);
    assert.equal(saved.length, 1);
    controller.dispose();
    assert.equal(saved[0].isCurrent(), false);
});

test("no escribe un PDF inválido, fallido o pedido en un área restringida", async () => {
    const fixture = createFixture({ analyzeDocumentAsync: analyzeSource }, { functions: FUNCTIONS });
    const { controller, panel, messages, saved } = fixture;
    controller.openReport({ extensionUri: {} });
    await settle();
    const answer = async message => {
        await controller.handlePanelMessage({ type: "request-export-pdf", functionId: "TF", documentVersion: 3 }, panel);
        return controller.handlePanelMessage({ requestId: messages.at(-1).requestId, documentVersion: 3, ...message }, panel);
    };
    const encoded = text => Buffer.from(text, "latin1").toString("base64");

    for (const message of [
        { type: "pdf-error" },
        { type: "pdf", pdf: "no es base64" },
        { type: "pdf", pdf: encoded("<html></html>") },
        { type: "pdf", pdf: encoded("%PDF-1.7\n<< /OpenAction 1 0 R >>\n%%EOF\n") }
    ]) {
        assert.equal((await answer(message)).ok, false);
    }
    assert.equal(fixture.presented.length, 4);

    const restricted = createFixture({ analyzeDocumentAsync: analyzeSource }, {
        functions: FUNCTIONS, capabilities: createWorkspaceCapabilities({ isTrusted: false })
    });
    restricted.controller.openReport({ extensionUri: {} });
    await settle();
    const denied = await restricted.controller.handlePanelMessage(
        { type: "request-export-pdf", functionId: "TF", documentVersion: 3 }, restricted.panel
    );
    assert.equal(denied.errors[0].code, "CLRS_WORKSPACE_TRUST_REQUIRED");
    assert.deepEqual(restricted.messages.map(message => message.type), ["complexity-report"]);
    assert.deepEqual([...saved, ...restricted.saved], []);
});

test("el host propone el PDF junto al programa y vuelve a comprobar el panel antes de escribir", async () => {
    const written = [];
    const dialogs = [];
    let answer = "/w/elegido.pdf";
    const vscode = {
        Uri: { joinPath: (base, ...parts) => [base.path ?? base, ...parts].join("/") },
        window: { async showSaveDialog(options) { dialogs.push(options); return answer; } },
        workspace: { fs: { async writeFile(...args) { written.push(args); } } }
    };
    const host = new VSCodeComplexityReportHost(vscode, () => "", {
        complexityReportViewType: "report", complexityReportTitlePrefix: "Informe", capabilities: trustedTestCapabilities
    });
    const document = { fileName: "orden.clrs", document: { uri: { scheme: "file", path: "/w/orden.clrs" } } };
    const save = options => host.savePdf(PDF, { document, functionName: "MERGE_SORT", ...options });

    assert.equal(await save(), true);
    assert.equal(dialogs[0].defaultUri, "/w/orden.clrs/../orden-MERGE_SORT-complejidad.pdf");
    assert.deepEqual(dialogs[0].filters, { PDF: ["pdf"] });
    assert.deepEqual(written, [["/w/elegido.pdf", PDF]]);
    assert.equal(await save({ isCurrent: () => false }), false);
    answer = undefined;
    assert.equal(await save(), false);
    assert.equal(written.length, 1);
});

function createFixture(analysisOverrides, { functions = [], capabilities = trustedTestCapabilities } = {}) {
    const presented = [];
    const notices = [];
    const saved = [];
    const messages = [];
    const analysisRequests = [];
    const buildMetadata = [];
    const navigated = [];
    const loggedErrors = [];
    const presentation = Object.freeze({
        kind: "complexity-report",
        document: {
            version: 3
        },
        functions
    });
    const rawDocument = {
        version: 3,
        uri: {
            toString() {
                return "file:///a.clrs";
            }
        },
        getText() {
            return "F()";
        }
    };
    const document = {
        documentUri: "file:///a.clrs",
        fileName: "a.clrs",
        get version() {
            return rawDocument.version;
        },
        getAnalysisDocument() {
            return rawDocument;
        },
        metadata() {
            return {
                uri: this.documentUri,
                fileName: this.fileName,
                version: this.version
            };
        }
    };
    let activeDocument = document;
    let documentChange = () => {};
    const panel = {
        revealCount: 0,
        postMessage(message) {
            messages.push(message);
            return true;
        },
        onMessage() {
            return disposable();
        },
        onDispose() {
            return disposable();
        },
        reveal() {
            this.revealCount += 1;
        },
        dispose() {}
    };
    const controller =
        new ComplexityReportController({
            host: {
                getActiveDocument() {
                    return activeDocument;
                },
                createPanel() {
                    return panel;
                },
                onDocumentChange(
                    _document,
                    listener
                ) {
                    documentChange = listener;
                    return disposable();
                },
                schedule(callback) {
                    callback();
                    return disposable();
                },
                async revealLocation(
                    _document,
                    location
                ) {
                    navigated.push(location);
                    return true;
                },
                async savePdf(pdf, target) {
                    saved.push({ pdf, ...target });
                    return true;
                }
            },
            presenter: {
                present(result) {
                    presented.push(result);
                },
                info(message) {
                    notices.push(message);
                }
            },
            capabilities,
            product: { name: "CLRS Kit Español", version: "9.9.9" },
            documentAnalysisService: {
                async analyzeDocumentAsync(request) {
                    analysisRequests.push(
                        request
                    );

                    return {
                        version:
                            request.version,
                        getCostAnalysisResult() {
                            return {
                                ok: true,
                                value: {
                                    statementsCost: []
                                }
                            };
                        }
                    };
                },
                ...analysisOverrides
            },
            sourceResolver: { read: () => assert.fail("Es el código del documento.") },
            programReader,
            reportBuilder: {
                build(_report, metadata) {
                    buildMetadata.push(
                        metadata
                    );
                    return presentation;
                }
            },
            updateDelay: 0,
            developerLogger: {
                error(...args) {
                    loggedErrors.push(args);
                }
            }
        });

    return {
        controller,
        rawDocument,
        presentation,
        document,
        panel,
        messages,
        analysisRequests,
        buildMetadata,
        navigated,
        presented,
        notices,
        saved,
        loggedErrors,
        setActiveDocument(value) {
            activeDocument = value;
        },
        documentChange() {
            documentChange();
        }
    };
}

function costSnapshot(version, result) {
    return { version, getCostAnalysisResult: () => result };
}

function disposable() {
    return {
        dispose() {}
    };
}
