import { getDiagramEditFields } from "../src/diagram/editing/DiagramEditSchema.js";
import { createExampleFunctionIntent, createExampleInsertionIntent } from "./support/DiagramExamples.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { createDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";

const fromDiagramHost = message => ({ data: createVisualizationMessage("diagram", "host_to_webview", message) });
const modelProjection = (source, semanticDiagnostics = []) => ({ status: "ready",
    model: createDiagramModelPacket(new DiagramService().buildFromSource(source).value.diagram), errors: [], semanticDiagnostics });
const wireEditIntent = (intent, expectedDocumentVersion) => decodeVisualizationMessage("diagram", "webview_to_host",
    JSON.parse(JSON.stringify(createVisualizationMessage("diagram", "webview_to_host", {
        type: "diagram-edit", requestId: "edit-test-1", expectedDocumentVersion, intent
    })))).intent;

import {
    createDefaultDiagram
} from "../src/diagram/model/DefaultDiagram.js";
import {
    createWebviewApplication
} from "../frontend/src/composition/createWebviewApplication.js";
import {
    WebviewBridge
} from "../frontend/src/extension/Bridge.js";
import {
    DiagramService
} from "../frontend/src/services/DiagramService.js";
import {
    DiagramSourceEditService
} from "../src/diagram/editing/DiagramSourceEditService.js";
import {
    createDiagramNodeDeleteIntent,
    createDiagramNodeEditIntent,
    createDiagramNodeEditorDraft,
    updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import {
    createDiagramInsertionDraft,
    getDiagramInsertionFigures,
    selectDiagramInsertionFigure,
    updateDiagramInsertionDraft,
    validateDiagramInsertionDraft
} from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramFunctionDraft,
    createDiagramFunctionIntent,
    updateDiagramFunctionDraft,
    validateDiagramFunctionDraft
} from "../frontend/src/editor/DiagramFunctionEditorModel.js";
import {
    getDiagramEntities
} from "../src/diagram/model/DiagramEditableIdentity.js";
import {
    DiagramModelStatus
} from "../frontend/src/state/DiagramModelStore.js";
import {
    DiagramGenerationError
} from "../src/errors/DiagramGenerationError.js";
import {
    ParserError
} from "../src/errors/FrontendErrors.js";

test("DiagramService distingue fuente vacía y programa válido", () => {
    const service = new DiagramService();
    const empty =
        service.buildFromSource("   ");
    const valid =
        service.buildFromSource(
            "dato = 1"
        );

    assert.equal(empty.ok, true);
    assert.equal(empty.value.empty, true);
    assert.equal(empty.value.ast, null);
    assert.deepEqual(
        empty.value.diagram,
        createDefaultDiagram()
    );

    assert.equal(valid.ok, true);
    assert.equal(valid.value.empty, false);
    assert.equal(
        valid.value.ast.type,
        "Program"
    );
    assert.equal(
        valid.value.diagram.nodes[1].label,
        "dato = 1"
    );
});

test("DiagramService traslada las ubicaciones de un fragmento al documento original", () => {
    const result =
        new DiagramService()
            .buildFromSource(
                "dato = 1\nescribir dato",
                {
                    sourceOrigin: {
                        startLine: 8,
                        startColumn: 5
                    }
                }
            );

    assert.equal(result.ok, true);
    assert.deepEqual(
        result.value.diagram.nodes[1]
            .location,
        {
            startLine: 8,
            startColumn: 5,
            endLine: 8,
            endColumn: 12
        }
    );
    assert.deepEqual(
        result.value.diagram.nodes[2]
            .location,
        {
            startLine: 9,
            startColumn: 1,
            endLine: 9,
            endColumn: 13
        }
    );
});

test("DiagramService conserva errores del frontend", () => {
    const result =
        new DiagramService()
            .buildFromSource("si");

    assert.equal(result.ok, false);
    assert.equal(result.value, null);
    assert.ok(
        result.errors[0]
        instanceof ParserError
    );
    assert.equal(
        result.errors[0].phase,
        "parser"
    );
});

test("DiagramService normaliza fallos de generación", () => {
    const expectedError =
        DiagramGenerationError
            .unsupportedNode({
                type: "Desconocido",
                location: null
            });
    const service = new DiagramService({
        diagramVisitorFactory: () => ({
            build() {
                throw expectedError;
            }
        })
    });
    const result =
        service.buildFromSource(
            "dato = 1"
        );

    assert.equal(result.ok, false);
    assert.equal(
        result.errors[0],
        expectedError
    );
    assert.equal(
        result.errors[0].phase,
        "diagram"
    );
});

test("el servicio rechaza versiones obsoletas, inyección multilínea y resultados inválidos", () => {
    const source = [
        "Principal()",
        "    dato = 1"
    ].join("\n");
    const node = editableNode(
        source,
        "assignment"
    );
    const draft =
        createDiagramNodeEditorDraft(node);
    const service =
        new DiagramSourceEditService();

    assert.throws(
        () => service.plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 1,
                startColumn: 1
            },
            documentVersion: 8,
            expectedDocumentVersion: 7,
            intent:
                createDiagramNodeEditIntent(
                    draft
                )
        }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_STALE_DOCUMENT"
    );

    const injected = {
        ...createDiagramNodeEditIntent(
            draft
        ),
        values: {
            ...draft.values,
            expression:
                "1\nescribir \"inyectado\""
        }
    };

    assert.throws(
        () => service.plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 1,
                startColumn: 1
            },
            documentVersion: 8,
            expectedDocumentVersion: 8,
            intent: injected
        }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_INVALID_VALUE"
    );

    assert.throws(
        () => service.plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 1,
                startColumn: 1
            },
            documentVersion: 8,
            expectedDocumentVersion: 8,
            intent:
                createDiagramNodeDeleteIntent(
                    node
                )
        }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_EMPTY_BLOCK"
    );
});

test("el editor estructural ofrece figuras y valores iniciales según el ámbito", () => {
    const source = [
        "Principal()",
        "    dato = 1",
        "    escribir dato"
    ].join("\n");
    const edge = editableEdge(
        source,
        insertion =>
            insertion.containerId ===
                "function_Principal/body" &&
            insertion.index === 1
    );
    const initial =
        createDiagramInsertionDraft(edge);
    const changed =
        selectDiagramInsertionFigure(
            initial,
            "for-downto"
        );
    const updated =
        updateDiagramInsertionDraft(
            changed,
            "finalValue",
            "1"
        );

    assert.equal(
        initial.figure,
        "assignment"
    );
    assert.deepEqual(
        initial.values,
        {
            target: "",
            expression: ""
        }
    );
    assert.equal(
        getDiagramInsertionFigures(edge)
            .at(-1).figure,
        "return"
    );
    assert.equal(
        updated.values.finalValue,
        "1"
    );
    assert.equal(
        createExampleInsertionIntent(
            updated
        ).operation,
        "insert-node"
    );

    const topLevelEdge = editableEdge(
        "dato = 1\nescribir dato",
        insertion => insertion.index === 1
    );

    assert.equal(
        getDiagramInsertionFigures(
            topLevelEdge
        ).some(item =>
            item.figure === "return"
        ),
        false
    );
});

test("al insertar, todos los campos empiezan vacíos y muestran un ejemplo", () => {
    const edge = editableEdge("F()\n    x = 1\n    y1 = 2", insertion => insertion.index === 1);

    for (const { figure } of getDiagramInsertionFigures(edge)) {
        const draft = selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), figure);

        assert.ok(draft.fields.every(({ name, placeholder }) => draft.values[name] === "" && placeholder !== ""), figure);
        assert.deepEqual(
            validateDiagramInsertionDraft(draft).missingFields,
            getDiagramEditFields(figure).filter(({ required }) => required).map(({ name }) => name),
            `${figure}: lo obligatorio es lo que exige el Host.`
        );
    }
});

test("la llamada Principal derivada abre una consulta de subproceso de solo lectura", () => {
    const source = [
        "Principal(valor)",
        "    retornar valor"
    ].join("\n");
    const node = editableNodes(
        source,
        "function-call"
    ).find(candidate =>
        candidate.synthetic === true
    );

    assert.ok(node);
    assert.equal(node.identity.deletable, false);
    assert.equal(node.identity.readOnly, true);
    const draft = createDiagramNodeEditorDraft(
        node
    );
    assert.equal(
        draft.title,
        "Subproceso · llamada"
    );
    assert.deepEqual(draft.values, {
        identifier: "Principal",
        arguments: "valor"
    });
    assert.equal(draft.readOnly, true);

    assert.throws(
        () => updateDiagramNodeEditorDraft(
            draft,
            "arguments",
            "dato"
        ),
        /Read-only diagram nodes/u
    );

    assert.throws(
        () => createDiagramNodeEditIntent(
            draft
        ),
        /cannot produce edit intents/u
    );

    const forgedIntent =
        createDiagramNodeEditIntent({
            ...draft,
            readOnly: false,
            values: {
                ...draft.values,
                arguments: "dato"
            }
        });

    assert.throws(
        () => new DiagramSourceEditService()
            .plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 1,
                startColumn: 1
            },
            documentVersion: 10,
            expectedDocumentVersion: 10,
            intent: forgedIntent
            }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_READ_ONLY"
    );
});

test("el editor de funciones genera una intención estructural para la firma", () => {
    const draft =
        createDiagramFunctionDraft();
    const renamed =
        updateDiagramFunctionDraft(
            draft,
            "identifier",
            "CALCULAR"
        );

    assert.deepEqual(
        draft.values,
        {
            identifier: "",
            parameters: ""
        }
    );
    assert.equal(validateDiagramFunctionDraft(draft).valid, false, "El ejemplo no es un dato.");
    assert.deepEqual(
        wireEditIntent(createDiagramFunctionIntent(
            renamed
        ), 3),
        {
            schemaVersion: 1,
            operation: "create-function",
            identityId:
                "document:functions",
            figure:
                "function-declaration",
            values: {
                identifier: "CALCULAR",
                parameters: ""
            }
        }
    );
});

test("la creación de funciones rechaza duplicados y diagramas parciales", () => {
    const source = [
        "Principal()",
        "    escribir 1"
    ].join("\n");
    let duplicateDraft =
        createDiagramFunctionDraft();

    duplicateDraft =
        updateDiagramFunctionDraft(
            duplicateDraft,
            "identifier",
            "Principal"
        );
    const duplicateIntent =
        createDiagramFunctionIntent(
            duplicateDraft
        );
    const service =
        new DiagramSourceEditService();

    assert.throws(
        () => service.plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 1,
                startColumn: 1
            },
            wholeDocument: true,
            documentVersion: 16,
            expectedDocumentVersion: 16,
            intent: duplicateIntent
        }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_DUPLICATE_FUNCTION"
    );

    assert.throws(
        () => service.plan({
            sourceCode: source,
            sourceOrigin: {
                startLine: 4,
                startColumn: 1
            },
            wholeDocument: false,
            documentVersion: 16,
            expectedDocumentVersion: 16,
            intent:
                createExampleFunctionIntent()
        }),
        error =>
            error.code ===
                "CLRS_DIAGRAM_EDIT_FUNCTION_SCOPE"
    );
});

test("DiagramModelStore conserva el último modelo válido", () => {
    const store =
        createWebviewApplication({ diagramService: new DiagramService() }).store;
    const statuses = [];
    const unsubscribe = store.subscribe(
        state => {
            statuses.push(state.status);
        }
    );

    const ready =
        store.setSource("dato = 1");
    const validModel = ready.model;
    const failed =
        store.setSource("si");

    unsubscribe();

    assert.equal(
        ready.status,
        DiagramModelStatus.READY
    );
    assert.equal(
        failed.status,
        DiagramModelStatus.ERROR
    );
    assert.equal(
        failed.model,
        validModel
    );
    assert.equal(
        failed.errors[0].phase,
        "parser"
    );
    assert.deepEqual(
        statuses,
        [
            "loading",
            "ready",
            "loading",
            "error"
        ]
    );
});

test("DiagramModelStore vuelve al estado inicial con fuente vacía", () => {
    const store =
        createWebviewApplication({ diagramService: new DiagramService() }).store;

    store.setSource("dato = 1");
    const state = store.setSource("");

    assert.equal(
        state.status,
        DiagramModelStatus.IDLE
    );
    assert.equal(state.ast, null);
    assert.deepEqual(
        state.model,
        createDefaultDiagram()
    );
});

test("WebviewBridge recibe el modelo, exporta SVG y limpia listeners", async () => {
    const eventTarget =
        new FakeEventTarget();
    const messages = [];
    const sources = [];
    const sourceVersions = [];
    const wholeDocumentFlags = [];
    const semanticDiagnostics = [];
    const selections = [];
    const executionMessages = [];
    const coverageMessages = [];
    const editResults = [];
    const intent = { schemaVersion: 1, operation: "create-function", identityId: "function:root",
        figure: "function-declaration", values: { identifier: "F", parameters: "" } };
    let acquireCount = 0;
    const bridge = new WebviewBridge({
        eventTarget,
        acquireVsCodeApi() {
            acquireCount += 1;

            return {
                postMessage(message) {
                    messages.push(message);
                }
            };
        },
        exportSvg: async () =>
            "<svg></svg>",
        logger: silentLogger()
    });
    const disconnect = bridge.connect({
        onDiagramModel({ projection, documentVersion, wholeDocument }) {
            sources.push(restoreDiagramModel(projection.model).nodes[1].label);
            sourceVersions.push(
                documentVersion
            );
            wholeDocumentFlags.push(
                wholeDocument
            );
            semanticDiagnostics.push(
                projection.semanticDiagnostics
            );
        },
        onSelection(location) {
            selections.push(location);
        },
        onExecutionTrace(message) {
            executionMessages.push(message);
        },
        onTestCoverage(message) {
            coverageMessages.push(message);
        },
        onDiagramEditResult(message) {
            editResults.push(message);
        }
    });

    eventTarget.dispatch(fromDiagramHost({
            type: "diagram-model",
            sourceOrigin: {
                startLine: 4,
                startColumn: 5
            },
            documentVersion: 11,
            wholeDocument: true,
            projection: modelProjection("dato = 1", [{
                code: "CLRS_SEMANTIC_TEST",
                message: "Identificador no definido.",
                phase: "semantic",
                severity: "error",
                location: {
                    startLine: 4,
                    startColumn: 5
                }
            }]),
            selection: {
                startLine: 4,
                startColumn: 5
            }
    }));
    eventTarget.dispatch(fromDiagramHost({
            type: "test-coverage",
            documentVersion: 11,
            coverage: {
                revision: 1,
                points: []
            }
    }));
    eventTarget.dispatch(fromDiagramHost({
            type: "selection",
            documentVersion: 11,
            location: {
                startLine: 5,
                startColumn: 9
            }
    }));
    eventTarget.dispatch(fromDiagramHost({
            type: "diagram-edit-result",
            requestId: "diagram-edit-1",
            ok: true,
            operation: "create-function"
    }));
    eventTarget.dispatch(fromDiagramHost({
            type: "execution-event",
            documentVersion: 11,
            event: {
                type: "steps",
                traceId: "execution-1",
                steps: []
            }
    }));
    await bridge.handleMessage(fromDiagramHost({ type: "export-svg", documentVersion: 11, requestId: "svg-1" }));
    bridge.navigateToLocation(
        {
            startLine: 4,
            startColumn: 5
        },
        "N2"
    );
    const editRequestId =
        bridge.requestDiagramEdit(
            intent,
            11
        );
    const saveRequested =
        bridge.requestDocumentSave();
    const executionRequested =
        bridge.requestCodeExecution();
    const stopRequested =
        bridge.requestCodeStop();
    disconnect();
    eventTarget.dispatch({
        data: {
            type: "diagram-model",
            projection: modelProjection("dato = 2")
        }
    });

    bridge.connect();
    bridge.disconnect();

    assert.deepEqual(
        sources,
        ["dato = 1"]
    );
    assert.deepEqual(
        sourceVersions,
        [11]
    );
    assert.deepEqual(
        wholeDocumentFlags,
        [true]
    );
    assert.equal(
        semanticDiagnostics[0][0].code,
        "CLRS_SEMANTIC_TEST"
    );
    assert.deepEqual(
        selections,
        [
            {
                startLine: 4,
                startColumn: 5
            },
            {
                startLine: 5,
                startColumn: 9
            }
        ]
    );
    assert.deepEqual(
        executionMessages,
        [{
            type: "execution-event",
            documentVersion: 11,
            event: {
                type: "steps",
                traceId: "execution-1",
                steps: []
            }
        }]
    );
    assert.deepEqual(
        coverageMessages,
        [{
            type: "test-coverage",
            documentVersion: 11,
            coverage: {
                revision: 1,
                points: []
            }
        }]
    );
    assert.deepEqual(
        editResults,
        [{
            type: "diagram-edit-result",
            requestId: "diagram-edit-1",
            ok: true,
            operation: "create-function"
        }]
    );
    assert.equal(
        editRequestId,
        "diagram-edit-1"
    );
    assert.equal(saveRequested, true);
    assert.equal(executionRequested, true);
    assert.equal(stopRequested, true);
    assert.deepEqual(
        messages.map(message => decodeVisualizationMessage("diagram", "webview_to_host", message)),
        [
            {
                type: "webview-ready"
            },
            {
                type: "svg",
                documentVersion: 11,
                requestId: "svg-1",
                svg:
                    "<svg></svg>"
            },
            {
                type: "navigate",
                documentVersion: 11,
                location: {
                    startLine: 4,
                    startColumn: 5
                },
                nodeId: "N2"
            },
            {
                type: "diagram-edit",
                requestId:
                    "diagram-edit-1",
                expectedDocumentVersion: 11,
                intent
            },
            {
                type: "save-document", documentVersion: 11
            },
            {
                type: "execute-document", documentVersion: 11
            },
            {
                type: "stop-document", documentVersion: 11
            },
            {
                type: "webview-ready"
            }
        ]
    );
    assert.equal(acquireCount, 1);
    assert.equal(
        eventTarget.listenerCount,
        0
    );
});

test("WebviewBridge funciona fuera de VS Code", async () => {
    const eventTarget =
        new FakeEventTarget();
    const warnings = [];
    let receivedSource = null;
    const bridge = new WebviewBridge({
        eventTarget,
        acquireVsCodeApi: null,
        logger: {
            warn(message) {
                warnings.push(message);
            },
            error() {}
        }
    });

    bridge.connect({
        onDiagramModel({ projection }) {
            receivedSource = restoreDiagramModel(projection.model).nodes[1].label;
        }
    });
    eventTarget.dispatch(fromDiagramHost({ type: "diagram-model", projection: modelProjection("dato = 1"), sourceOrigin: null,
        documentVersion: null, wholeDocument: false, selection: null }));
    const exportResult =
        await bridge.handleMessage(fromDiagramHost({ type: "export-svg", documentVersion: null, requestId: "svg-dev" }));

    bridge.disconnect();

    assert.equal(
        receivedSource,
        "dato = 1"
    );
    assert.equal(
        exportResult.handled,
        false
    );
    assert.equal(
        bridge.navigateToLocation({
            startLine: 1,
            startColumn: 1
        }),
        false
    );
    assert.equal(
        bridge.requestDiagramEdit({}, 1),
        null
    );
    assert.equal(
        bridge.requestDocumentSave(),
        false
    );
    assert.equal(
        bridge.requestCodeExecution(),
        false
    );
    assert.deepEqual(
        warnings,
        ["Running outside VS Code."]
    );
});

class FakeEventTarget {

    constructor() {
        this.listeners = new Set();
    }

    get listenerCount() {
        return this.listeners.size;
    }

    addEventListener(type, listener) {
        if (type === "message") {
            this.listeners.add(listener);
        }
    }

    removeEventListener(type, listener) {
        if (type === "message") {
            this.listeners.delete(listener);
        }
    }

    dispatch(event) {
        for (const listener of this.listeners) {
            listener(event);
        }
    }
}

function silentLogger() {
    return {
        warn() {},
        error() {}
    };
}

function editableNode(source, figure) {
    return editableNodes(source, figure)[0];
}

function editableNodes(source, figure) {
    const result = new DiagramService()
        .buildFromSource(source);

    assert.equal(result.ok, true);

    return getDiagramEntities(
        result.value.diagram
    ).filter(entity =>
        entity.identity?.entityType ===
            "node" &&
        entity.identity?.figure === figure
    );
}

function editableEdge(source, predicate) {
    const result = new DiagramService()
        .buildFromSource(source);

    assert.equal(result.ok, true);

    const edge = getDiagramEntities(
        result.value.diagram
    ).find(entity =>
        entity.identity?.entityType ===
            "edge" &&
        entity.identity.editable === true &&
        predicate(entity.identity.insertion)
    );

    assert.ok(edge);

    return edge;
}
