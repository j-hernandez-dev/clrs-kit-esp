import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";
import {
    useDiagramModel
} from "./hooks/useDiagramModel.js";
import DiagramDiagnostics
    from "./preview/DiagramDiagnostics.jsx";
import DiagramPreview
    from "./preview/DiagramPreview.jsx";
import {
    createEmptyExecutionTrace,
    reduceExecutionTrace
} from "./execution/ExecutionTraceState.js";
import {
    findDiagramEntityByIdentity
} from "../../src/api/shared/visualization.js";
import {
    createDiagramCoverageState
} from "./coverage/DiagramCoverageState.js";

export default function App({
    application
}) {
    const [selection, setSelection] =
        useState(null);
    const [executionTrace, setExecutionTrace] =
        useState(createEmptyExecutionTrace);
    const [testCoverage, setTestCoverage] =
        useState(null);
    const [selectedEntityId, setSelectedEntityId] =
        useState(null);
    const [editOperation, setEditOperationState] =
        useState(null);
    const editOperationRef = useRef(null);
    const setEditOperation = useCallback(value => {
        editOperationRef.current = value;
        setEditOperationState(value);
    }, []);
    const [functionEditorOpen,
        setFunctionEditorOpen] = useState(false);
    const bridge =
        application.bridge;
    const store = application.store;
    const diagramState = useDiagramModel(store);
    const renderedDocumentVersion = ["ready", "idle"].includes(diagramState.status) ? diagramState.version : undefined;
    const diagramDiagnostics = useMemo(
        () => [
            ...diagramState.errors,
            ...diagramState.semanticDiagnostics
        ],
        [
            diagramState.errors,
            diagramState.semanticDiagnostics
        ]
    );
    const diagramCoverage = useMemo(
        () => createDiagramCoverageState(
            testCoverage,
            diagramState.sourceOrigin
        ),
        [
            testCoverage,
            diagramState.sourceOrigin
        ]
    );

    const acceptProjection = useCallback(message => {
        const previous = store.getState();
        const next = store.acceptProjection(message);
        if (previous.version !== next.version) {
            setExecutionTrace(createEmptyExecutionTrace());
            setTestCoverage(null);
        }
    }, [store]);
    const handleNodeSelect = useCallback(
        node => {
            if (renderedDocumentVersion === undefined) { return; }
            bridge.navigateToLocation(
                node.location,
                node.id
            );
        },
        [bridge, renderedDocumentVersion]
    );
    const handleEntitySelect = useCallback(
        entity => {
            if (editOperation?.pending) {
                return;
            }

            setEditOperation(null);
            setFunctionEditorOpen(false);
            setSelectedEntityId(
                entity?.identity?.id ?? null
            );
        },
        [editOperation?.pending, setEditOperation]
    );
    const handleFunctionEditorOpen =
        useCallback(() => {
            if (editOperation?.pending) {
                return;
            }

            setEditOperation(null);
            setSelectedEntityId(null);
            setFunctionEditorOpen(true);
        }, [editOperation?.pending, setEditOperation]);
    const handleFunctionEditorClose =
        useCallback(() => {
            if (!editOperation?.pending) {
                setEditOperation(null);
                setFunctionEditorOpen(false);
            }
        }, [editOperation?.pending, setEditOperation]);
    const submitDiagramEdit = useCallback(
        intent => {
            if (editOperationRef.current?.pending || renderedDocumentVersion === undefined) {
                return;
            }

            const requestId =
                bridge.requestDiagramEdit(
                    intent,
                    renderedDocumentVersion
                );

            setEditOperation(
                requestId == null
                    ? {
                        requestId: null,
                        operation:
                            intent.operation,
                        identityId:
                            intent.identityId,
                        pending: false,
                        error:
                            "No fue posible comunicarse con VS Code."
                    }
                    : {
                        requestId,
                        operation:
                            intent.operation,
                        identityId:
                            intent.identityId,
                        pending: true,
                        error: null
                    }
            );
        },
        [
            bridge,
            setEditOperation,
            renderedDocumentVersion
        ]
    );
    const handleDiagramEditResult = useCallback(
        message => {
            const editOperation = editOperationRef.current;
            if (
                editOperation?.requestId !==
                    message.requestId
            ) {
                return;
            }

            if (message.ok) {
                if (
                    editOperation.operation ===
                        "create-function"
                ) {
                    setFunctionEditorOpen(false);
                }

                setEditOperation(null);
                setSelectedEntityId(null);
                return;
            }

            setEditOperation({
                requestId:
                    editOperation.requestId,
                operation:
                    editOperation.operation,
                identityId:
                    editOperation.identityId,
                pending: false,
                error:
                    message.error ??
                    "No fue posible aplicar el cambio."
            });
        },
        [setEditOperation]
    );

    useEffect(() => {
        if (
            selectedEntityId &&
            !findDiagramEntityByIdentity(
                diagramState.model,
                selectedEntityId
            )
        ) {
            setSelectedEntityId(null);
        }
    }, [
        diagramState.model,
        selectedEntityId
    ]);

    useEffect(
        () =>
            bridge.connect({
                onDiagramModel: acceptProjection,
                onSourceUnavailable: message => {
                    store.rejectProjection(message);
                    setExecutionTrace(createEmptyExecutionTrace());
                    setTestCoverage(null);
                },
                onSelection: setSelection,
                onExecutionTrace: message => {
                    setExecutionTrace(
                        current =>
                            reduceExecutionTrace(
                                current,
                                message
                        )
                    );
                },
                onTestCoverage: message => {
                    setTestCoverage(
                        message.coverage ?? null
                    );
                },
                onDiagramEditResult:
                    handleDiagramEditResult
            }),
        [
            bridge,
            store,
            acceptProjection,
            handleDiagramEditResult
        ]
    );

    return (
        <main className="flow-app">
            <DiagramPreview
                model={diagramState.model}
                renderedDocumentVersion={renderedDocumentVersion}
                activeLocation={selection}
                onNodeSelect={
                    handleNodeSelect
                }
                selectedEntityId={
                    selectedEntityId
                }
                onEntitySelect={
                    handleEntitySelect
                }
                onNodeEditIntent={
                    submitDiagramEdit
                }
                onNodeDeleteIntent={
                    submitDiagramEdit
                }
                onEdgeInsertIntent={
                    submitDiagramEdit
                }
                onCreateFunctionIntent={
                    submitDiagramEdit
                }
                functionEditorOpen={
                    functionEditorOpen
                }
                onFunctionEditorOpen={
                    handleFunctionEditorOpen
                }
                onFunctionEditorClose={
                    handleFunctionEditorClose
                }
                onSaveDocument={() =>
                    bridge.requestDocumentSave()
                }
                onExportDiagram={() =>
                    bridge.requestSvgExport()
                }
                onRunCode={() =>
                    bridge.requestCodeExecution()
                }
                onStopCode={() =>
                    bridge.requestCodeStop()
                }
                canCreateFunction={
                    diagramState.wholeDocument
                }
                nodeEditOperation={
                    editOperation
                }
                executionTrace={
                    executionTrace
                }
                diagnostics={
                    diagramDiagnostics
                }
                testCoverage={diagramCoverage}
            />

            <DiagramDiagnostics
                status={
                    diagramState.status
                }
                errors={
                    diagramState.errors
                }
                semanticDiagnostics={
                    diagramState
                        .semanticDiagnostics
                }
            />
        </main>
    );
}
