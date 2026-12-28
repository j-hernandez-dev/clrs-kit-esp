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
import { ErrorState, LoadingState } from "./controls/ViewState.jsx";
import DiagramDiagnostics
    from "./preview/DiagramDiagnostics.jsx";
import DiagramPreview
    from "./preview/DiagramPreview.jsx";
import {
    createEmptyExecutionTrace,
    reduceExecutionTrace
} from "./execution/ExecutionTraceState.js";
import { followDiagramEntity } from "./editor/DiagramEditContinuity.js";
import {
    createDiagramCoverageState
} from "./coverage/DiagramCoverageState.js";
import { useMediaQuery } from "./hooks/useMediaQuery.js";
import { locateInDrawnRevision } from "../../src/api/shared/visualization.js";
import DiagramIncludesPanel
    from "./includes/DiagramIncludesPanel.jsx";
import DiagramTrail
    from "./includes/DiagramTrail.jsx";
import {
    createIncludesPanelState,
    getCanvasLeftInset,
    getCornerOffset,
    getIncludesPanelMode,
    INCLUDES_PANEL_WIDTH,
    INCLUDES_PILL_WIDTH,
    NARROW_LAYOUT_QUERY,
    receiveIncludes,
    setIncludesPanelOpen
} from "./includes/DiagramIncludesModel.js";
import { listCallableFunctions } from "./editor/DiagramCallCatalog.js";
import { LibraryModule } from "../../src/api/shared/standard-library.js";

/** Sin datos del host no se conoce qué funciones se pueden llamar. */
const UNKNOWN_INCLUDES = Object.freeze({
    editable: false,
    includes: Object.freeze([]),
    functions: null,
    libraries: Object.freeze([]),
    linkable: null
});
const EMPTY_TRAIL = Object.freeze([]);
/** `session` distingue cada selección del usuario, aunque repita figura. */
const NO_SELECTED_ENTITY = Object.freeze({ id: null, model: null, session: 0 });

export default function App({
    application
}) {
    const [selection, setSelection] =
        useState(null);
    const [executionTrace, setExecutionTrace] =
        useState(createEmptyExecutionTrace);
    const [testCoverage, setTestCoverage] =
        useState(null);
    // Las del archivo que se ve, si es de pruebas.
    const [tests, setTests] = useState(null);
    const [includes, setIncludes] =
        useState(UNKNOWN_INCLUDES);
    const [trail, setTrail] =
        useState(EMPTY_TRAIL);
    const [includesPanel, setIncludesPanel] =
        useState(createIncludesPanelState);
    const narrow =
        useMediaQuery(NARROW_LAYOUT_QUERY);
    const narrowRef = useRef(narrow);
    narrowRef.current = narrow;
    const [selectedEntity, setSelectedEntity] =
        useState(NO_SELECTED_ENTITY);
    const selectedEntityId = selectedEntity.id;
    const setSelectedEntityId = useCallback((id, model = null) => {
        setSelectedEntity(current => id === null && current.id === null
            ? current
            : { id, model, session: current.session + 1 });
    }, []);
    const [editOperation, setEditOperationState] =
        useState(null);
    const editOperationRef = useRef(null);
    const setEditOperation = useCallback(value => {
        editOperationRef.current = value;
        setEditOperationState(value);
    }, []);
    // La figura que se está creando desde la barra, o null.
    const [declarationFigure, setDeclarationFigure] = useState(null);
    const bridge =
        application.bridge;
    const store = application.store;
    const diagramState = useDiagramModel(store);

    // Al cambiar el modelo, la identidad elegida puede ser ya otra figura. Se
    // resuelve antes de pintar: un formulario no llega a mostrar el destino
    // equivocado ni pierde lo escrito.
    if (selectedEntityId !== null && selectedEntity.model !== diagramState.model) {
        setSelectedEntity({
            ...selectedEntity,
            id: followDiagramEntity(selectedEntity.model, diagramState.model, selectedEntityId),
            model: diagramState.model
        });
    }
    const renderedDocumentVersion = ["ready", "idle"].includes(diagramState.status) ? diagramState.version : undefined;
    // Las figuras pueden ser de una revisión anterior: el error y el cursor se
    // buscan donde estaba esa instrucción. El aviso conserva la línea actual.
    const { errors, semanticDiagnostics, drift } = diagramState;
    const diagramDiagnostics = useMemo(
        () => [...errors, ...semanticDiagnostics].map(diagnostic =>
            ({ ...diagnostic, location: locateInDrawnRevision(diagnostic.location, drift) })),
        [errors, semanticDiagnostics, drift]
    );
    const activeLocation = useMemo(() => locateInDrawnRevision(selection, drift), [selection, drift]);
    const diagramCoverage = useMemo(() => createDiagramCoverageState(testCoverage), [testCoverage]);

    const acceptProjection = useCallback(message => {
        const previous = store.getState();
        const next = store.acceptProjection(message);
        if (previous.version !== next.version) {
            setExecutionTrace(createEmptyExecutionTrace());
            setTestCoverage(null);
        }
    }, [store]);
    const handleDocument = useCallback(({ bindingId }) => {
        store.startDocument(bindingId);
        setSelection(null);
        setExecutionTrace(createEmptyExecutionTrace());
        setTests(null);
        setTestCoverage(null);
        // La lista anterior queda a la vista los instantes que tarda la nueva;
        // el puente no atiende sus botones mientras tanto.
        setIncludes(current => ({ ...current, functions: null, linkable: null }));
        // Una edición pendiente era del documento anterior.
        setEditOperation(null);
        setSelectedEntityId(null);
        setDeclarationFigure(null);
    }, [store, setEditOperation, setSelectedEntityId]);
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
            setDeclarationFigure(null);
            setSelectedEntityId(
                entity?.identity?.id ?? null,
                diagramState.model
            );
        },
        [editOperation?.pending, setEditOperation, setSelectedEntityId, diagramState.model]
    );
    const handleDeclarationEditorOpen =
        useCallback(figure => {
            if (editOperation?.pending) {
                return;
            }

            setEditOperation(null);
            setSelectedEntityId(null);
            setDeclarationFigure(figure);
        }, [editOperation?.pending, setEditOperation, setSelectedEntityId]);
    const handleDeclarationEditorClose =
        useCallback(() => {
            if (!editOperation?.pending) {
                setEditOperation(null);
                setDeclarationFigure(null);
            }
        }, [editOperation?.pending, setEditOperation]);
    const editorOpen =
        selectedEntityId != null ||
        declarationFigure != null;
    const handleIncludes = useCallback(message => {
        setIncludes({
            editable: message.editable,
            includes: message.includes,
            functions: message.editable ? message.functions : null,
            libraries: message.libraries,
            linkable: message.editable ? message.linkable : null
        });
        setIncludesPanel(current => receiveIncludes(current, {
            editable: message.editable,
            includes: message.includes,
            narrow: narrowRef.current
        }));
    }, []);
    // En una vista angosta no caben los dos paneles laterales: abrir uno
    // cierra el otro.
    const handleIncludesOpenChange = open => {
        if (open && narrow && editorOpen) {
            if (editOperation?.pending) {
                return;
            }

            handleEntitySelect(null);
        }

        setIncludesPanel(current => setIncludesPanelOpen(current, open));
    };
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
                setDeclarationFigure(null);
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
        [setEditOperation, setSelectedEntityId]
    );

    useEffect(() => {
        if (narrow && editorOpen) {
            setIncludesPanel(current =>
                setIncludesPanelOpen(current, false));
        }
    }, [narrow, editorOpen]);

    useEffect(
        () =>
            bridge.connect({
                onDiagramModel: acceptProjection,
                onDocument: handleDocument,
                onTrail: setTrail,
                onIncludes: handleIncludes,
                onSourceUnavailable: message => {
                    store.rejectProjection(message);
                    setIncludes(UNKNOWN_INCLUDES);
                    setExecutionTrace(createEmptyExecutionTrace());
                    setTests(null);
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
                onTests: ({ trace, ...message }) => {
                    setTests(message);
                    if (trace !== undefined) {
                        setExecutionTrace(current => reduceExecutionTrace(current, { type: "execution-trace", trace }));
                    }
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
            handleDocument,
            handleIncludes,
            handleDiagramEditResult
        ]
    );

    const callableFunctions = useMemo(
        () => listCallableFunctions(includes),
        [includes]
    );
    const isUnavailable = diagramState.model == null && diagramState.status === "error";
    const includesMode =
        getIncludesPanelMode(includes, includesPanel);

    return (
        <main
            className="flow-app"
            style={{
                "--diagram-includes-width":
                    `${INCLUDES_PANEL_WIDTH}px`,
                "--diagram-includes-pill-width":
                    `${INCLUDES_PILL_WIDTH}px`,
                "--diagram-corner-offset":
                    `${getCornerOffset(includesMode, narrow)}px`
            }}
        >
            <DiagramPreview
                rendering={application.rendering}
                bindingId={diagramState.bindingId}
                model={diagramState.model}
                renderedDocumentVersion={renderedDocumentVersion}
                activeLocation={activeLocation}
                onNodeSelect={
                    handleNodeSelect
                }
                selectedEntityId={
                    selectedEntityId
                }
                selectionSession={selectedEntity.session}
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
                onCreateDeclarationIntent={
                    submitDiagramEdit
                }
                declarationFigure={
                    declarationFigure
                }
                onDeclarationEditorOpen={
                    handleDeclarationEditorOpen
                }
                onDeclarationEditorClose={
                    handleDeclarationEditorClose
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
                canUseMemory={
                    includes.libraries.includes(LibraryModule.MEMORY)
                }
                linkableFunctions={
                    includes.linkable
                }
                callableFunctions={
                    callableFunctions
                }
                canvasLeftInset={
                    getCanvasLeftInset(includesMode, narrow)
                }
                nodeEditOperation={
                    editOperation
                }
                executionTrace={
                    executionTrace
                }
                tests={tests}
                onSelectTest={id => bridge.requestTestSelection(id)}
                diagnostics={
                    diagramDiagnostics
                }
                testCoverage={diagramCoverage}
                loadingState={<LoadingState view="diagram" />}
                errorState={isUnavailable
                    ? <ErrorState view="diagram" messages={diagramState.errors} />
                    : null}
            />

            <div className="diagram-files-dock">
                <DiagramTrail
                    trail={trail}
                    onOpenStep={step =>
                        bridge.requestTrailOpen(step)
                    }
                />

                {includesMode !== "none" && (
                    <DiagramIncludesPanel
                        open={includesMode === "open"}
                        includes={includes.includes}
                        onOpenChange={
                            handleIncludesOpenChange
                        }
                        onAdd={() =>
                            bridge.requestIncludeAdd()
                        }
                        onRemove={include =>
                            bridge.requestIncludeRemove(include)
                        }
                        onSelect={include =>
                            bridge.requestIncludeOpen(include)
                        }
                    />
                )}
            </div>

            {!isUnavailable && (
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
            )}
        </main>
    );
}
