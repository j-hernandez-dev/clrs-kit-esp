import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from "react";

import PreviewToolbar from "./PreviewToolbar.jsx";
import ExecutionToolbar from "./ExecutionToolbar.jsx";
import DiagramNodeEditor from "./DiagramNodeEditor.jsx";
import DiagramInsertionEditor
    from "./DiagramInsertionEditor.jsx";
import DiagramDeclarationEditor
    from "./DiagramDeclarationEditor.jsx";
import DiagramEditorPresence
    from "./DiagramEditorPresence.jsx";
import DiagramCoverageLegend
    from "./DiagramCoverageLegend.jsx";
import DiagramDrawingFailure from "./DiagramDrawingFailure.jsx";
import {
    DIAGRAM_DECLARATIONS
} from "../editor/DiagramDeclarationEditorModel.js";
import {
    DEFAULT_THEME_ID,
    getTheme
} from "../themes/ThemeManager.js";
import { createDocumentColorResolver } from "../themes/presets/VSCodeTheme.js";
import { createDiagramStateColors } from "../themes/DiagramStateColors.js";
import {
    DEFAULT_DIRECTION
} from "../config/Directions.js";
import {
    DEFAULT_CONNECTION_STYLE
} from "../config/ConnectionStyles.js";
import {
    bindDiagramInteractions,
    highlightDiagramDiagnostics,
    highlightDiagramCoverage,
    highlightDiagramEntitySelection,
    highlightDiagramExecution,
    highlightDiagramLocation,
    highlightDiagramSearch
} from "../interaction/DiagramDomInteraction.js";
import {
    findDiagramNodeAtLocation
} from "../../../src/api/shared/visualization.js";
import {
    DIAGRAM_ENTITY_TYPES,
    DIAGRAM_STRUCTURAL_FIGURES,
    findDiagramEntityByIdentity
} from "../../../src/api/shared/visualization.js";
import {
    ALL_DIAGRAM_SCOPE,
    findFunctionStart,
    focusDiagram,
    getDiagramScopes,
    hidesFunction,
    normalizeSearchIndex,
    searchDiagramNodes
} from "../navigation/DiagramNavigation.js";
import {
    createDiagramMinimap
} from "../navigation/DiagramMinimap.js";
import {
    INCLUDED_FILE_STEP,
    projectDiagramExecutionEdges
} from "../../../src/api/shared/visualization.js";
import { describeDiagramDrawing } from "../scene/DiagramScene.js";
import { followDiagramEntity } from "../editor/DiagramEditContinuity.js";
import { useDiagramEditFocus } from "../hooks/useDiagramEditFocus.js";
import { useDiagramFraming } from "../hooks/useDiagramFraming.js";
import { useDiagramPlayback } from "../hooks/useDiagramPlayback.js";
import { useHeightVariable } from "../hooks/useHeightVariable.js";
import { createDiagramPlaybackAnimation, getDiagramPlaybackDuration } from "../execution/DiagramPlaybackAnimation.js";
import { getSelectedTest } from "../execution/DiagramTests.js";
import { observeDiagramAppearance } from "../renderer/DiagramTypography.js";

export default function DiagramPreview({
    rendering,
    bindingId,
    model,
    renderedDocumentVersion,
    activeLocation = null,
    onNodeSelect = null,
    selectedEntityId = null,
    selectionSession = 0,
    onEntitySelect = null,
    onNodeEditIntent = null,
    onNodeDeleteIntent = null,
    onEdgeInsertIntent = null,
    onCreateDeclarationIntent = null,
    // La figura que se está creando desde la barra: una función o una estructura.
    declarationFigure = null,
    onDeclarationEditorOpen = null,
    onDeclarationEditorClose = null,
    onSaveDocument = null,
    onExportDiagram = null,
    onRunCode = null,
    onStopCode = null,
    canCreateFunction = true,
    canUseMemory = false,
    callableFunctions = null,
    linkableFunctions = null,
    canvasLeftInset = 0,
    nodeEditOperation = null,
    executionTrace = EMPTY_EXECUTION_TRACE,
    tests = null,
    onSelectTest = null,
    diagnostics = EMPTY_DIAGNOSTICS,
    testCoverage = null,
    loadingState = null,
    errorState = null
}) {
    const containerRef = useRef(null);
    // La barra ocupa una o varias filas según el ancho: los paneles y la ruta
    // de archivos empiezan debajo de ella.
    const toolbarRef = useHeightVariable("--diagram-toolbar-bottom", { fromTop: true });
    const minimapContainerRef =
        useRef(null);
    const interactionRef = useRef(null);
    // Los manejadores cambian al empezar y terminar una edición. No forman
    // parte del dibujo: no deben iniciar otro.
    const handlersRef = useRef({});
    handlersRef.current = { onNodeSelect, onEntitySelect };
    const minimapBindingRef = useRef(null);
    // Lo que se ve y el modelo al que corresponde. Mientras se calcula otro
    // dibujo sigue siendo el anterior: ver getCurrentView.
    const viewRef = useRef(null);
    const viewModelRef = useRef(null);
    const viewDrawingRef = useRef(null);
    const viewBindingRef = useRef(null);
    const [mountedView, setMountedView] = useState(null);
    const [drawingFailed, setDrawingFailed] = useState(false);
    // Hasta el primer dibujo se muestra la carga; al cambiarlo por otro, no.
    const [isDrawn, setDrawn] = useState(false);
    const activeLocationRef =
        useRef(activeLocation);
    const selectedEntityIdRef =
        useRef(selectedEntityId);
    const diagnosticsRef =
        useRef(diagnostics);
    const testCoverageRef =
        useRef(testCoverage);
    const searchStateRef = useRef({
        matches: [],
        activeNodeId: null
    });
    const lastCenteredExecutionNodeRef =
        useRef(null);
    const openedTestRef = useRef(null);
    const lastCenteredSearchRef = useRef(null);
    const playbackAnimationRef = useRef(null);
    const playbackStepRef = useRef(null);

    activeLocationRef.current =
        activeLocation;
    selectedEntityIdRef.current =
        selectedEntityId;
    diagnosticsRef.current = diagnostics;
    testCoverageRef.current = testCoverage;

    const [themeName, setThemeName] =
        useState(DEFAULT_THEME_ID);
    const [colorRevision, setColorRevision] = useState(0);
    const [layoutRevision, setLayoutRevision] = useState(0);
    const [paintRevision, setPaintRevision] = useState(0);
    const themeConfigRef = useRef(null);
    const stateColorsRef = useRef(null);
    const [direction, setDirection] =
        useState(DEFAULT_DIRECTION);
    const [
        connectionStyle,
        setConnectionStyle
    ] = useState(
        DEFAULT_CONNECTION_STYLE
    );
    const [scopeId, setScopeId] =
        useState(ALL_DIAGRAM_SCOPE);
    const [searchQuery, setSearchQuery] =
        useState("");
    const [searchIndex, setSearchIndex] =
        useState(0);
    const [showMinimap, setShowMinimap] =
        useState(true);
    const [renderRevision, setRenderRevision] =
        useState(0);
    const scopes = useMemo(
        () => getDiagramScopes(model),
        [model]
    );
    const focusedModel = useMemo(
        () => focusDiagram(model, scopeId),
        [model, scopeId]
    );
    const drawing = useMemo(() => describeDiagramDrawing(focusedModel), [focusedModel]);
    const modelRef = useRef(focusedModel);
    modelRef.current = focusedModel;
    const drawingRef = useRef(drawing);
    drawingRef.current = drawing;
    const bindingIdRef = useRef(bindingId);
    bindingIdRef.current = bindingId;
    /** La vista, sólo si muestra el modelo vigente. */
    const getCurrentView = () => viewModelRef.current === modelRef.current ? viewRef.current : null;
    const documentVersionRef = useRef(renderedDocumentVersion);
    documentVersionRef.current = renderedDocumentVersion;
    // Sin revisión vigente se ve la última válida, que ya no se puede editar.
    const outdated = renderedDocumentVersion === undefined;
    const searchMatches = useMemo(
        () => searchDiagramNodes(
            focusedModel,
            searchQuery
        ),
        [focusedModel, searchQuery]
    );
    const activeSearchIndex =
        normalizeSearchIndex(
            searchIndex,
            searchMatches.length
        );
    const activeSearchNode =
        searchMatches[activeSearchIndex] ??
        null;
    const activeEditorNode = useMemo(
        () => findDiagramNodeAtLocation(
            focusedModel,
            activeLocation
        ),
        [focusedModel, activeLocation]
    );
    const selectedEntity = useMemo(
        () => findDiagramEntityByIdentity(
            focusedModel,
            selectedEntityId
        ),
        [focusedModel, selectedEntityId]
    );
    const selectedEditableNode =
        selectedEntity?.identity?.entityType ===
            DIAGRAM_ENTITY_TYPES.NODE &&
        selectedEntity.identity.editable === true
            ? selectedEntity
            : null;
    const selectedEditableEdge =
        selectedEntity?.identity?.entityType ===
            DIAGRAM_ENTITY_TYPES.EDGE &&
        selectedEntity.identity.editable === true &&
        selectedEntity.identity.insertion
            ? selectedEntity
            : null;
    const selectedEntityOperation =
        nodeEditOperation?.identityId ===
            selectedEntity?.identity?.id
            ? nodeEditOperation
            : null;
    const { keepFocus, returnFocus, submitting, getEditedIdentity } = useDiagramEditFocus({
        containerRef,
        viewRef,
        viewModelRef,
        model: focusedModel,
        selectedEntity,
        editorOpen: selectedEditableNode !== null || selectedEditableEdge !== null || declarationFigure !== null
    });
    const { readInsets, keepFrame, frameView } = useDiagramFraming({
        containerRef,
        viewRef,
        viewModelRef,
        model: focusedModel,
        // Otro documento, alcance u orientación es otro dibujo que encuadrar.
        subject: JSON.stringify([bindingId, scopeId, direction]),
        leftInset: canvasLeftInset
    });
    const declarationOperation =
        declarationFigure !== null && nodeEditOperation?.identityId ===
            DIAGRAM_DECLARATIONS[declarationFigure].identityId
            ? nodeEditOperation
            : null;
    const createDeclaration = figure => {
        onEntitySelect?.(null);
        onDeclarationEditorOpen?.(figure);
    };
    const showWholeDiagram = useCallback(() => setScopeId(ALL_DIAGRAM_SCOPE), []);
    // Al abrir los pasos de una prueba con otra función aislada no se vería ninguno.
    // Aislarla después sí se respeta.
    const shownTest = executionTrace.steps.length > 0 ? getSelectedTest(tests) : null;
    const hidesTestRef = useRef(false);
    hidesTestRef.current = shownTest !== null && hidesFunction(model, scopeId, shownTest.name);
    useEffect(() => {
        if (hidesTestRef.current) { showWholeDiagram(); }
    }, [executionTrace.traceId, showWholeDiagram]);
    const [soughtTest, setSoughtTest] = useState(null);
    const selectTest = id => {
        const { name, hasSteps } = tests.tests.find(test => test.id === id);
        onSelectTest?.(id);
        if (hidesFunction(model, scopeId, name)) { showWholeDiagram(); }
        // Si tiene pasos, la reproducción ya lleva la vista hasta el último.
        setSoughtTest(hasSteps ? null : { name });
    };
    const playback = useDiagramPlayback({ executionTrace, model, focusedModel, onLeaveScope: showWholeDiagram });
    const activeExecutionFocusNode = playback.projection.activeNode;

    searchStateRef.current = {
        matches: searchMatches,
        activeNodeId:
            activeSearchNode?.id ?? null
    };

    const ownerDocument =
        containerRef.current
            ?.ownerDocument ??
        globalThis.document ??
        null;
    // colorRevision representa valores CSS que React no puede observar.
    const { themeConfig, stateColors } = useMemo(() => {
        const resolveColor = createDocumentColorResolver(ownerDocument);
        const themeConfig = getTheme(themeName, { resolveColor, previous: themeConfigRef.current });
        const stateColors = createDiagramStateColors(themeConfig.theme, {
            resolveColor, previous: stateColorsRef.current
        });
        return { colorRevision, themeConfig, stateColors };
    }, [themeName, ownerDocument, colorRevision]);
    themeConfigRef.current = themeConfig;
    stateColorsRef.current = stateColors;
    const canvasBackground = themeConfig.theme.canvas.background;

    useEffect(() => {
        if (
            !scopes.some(scope =>
                scope.id === scopeId
            )
        ) {
            setScopeId(
                ALL_DIAGRAM_SCOPE
            );
        }
    }, [scopes, scopeId]);

    useEffect(() => {
        setSearchIndex(0);
    }, [searchQuery, scopeId]);

    useEffect(() => {
        if (!containerRef.current) { return undefined; }
        return observeDiagramAppearance(containerRef.current, {
            onColors: () => setColorRevision(revision => revision + 1),
            onFont: () => setLayoutRevision(revision => revision + 1)
        });
    }, [ownerDocument]);

    useEffect(() => {
        const document =
            containerRef.current
                ?.ownerDocument;
        const root =
            document?.documentElement;

        root?.style.setProperty(
            "--diagram-background",
            canvasBackground
        );
        document?.body?.style.setProperty(
            "--diagram-background",
            canvasBackground
        );
    }, [canvasBackground]);

    const hasModel = Boolean(focusedModel);
    useEffect(() => {
        const container = containerRef.current;
        if (!hasModel || !container) {
            rendering.clear();
            container?.removeAttribute("aria-busy");
            setDrawn(false);
            setDrawingFailed(false);
            return;
        }

        // Mientras se calcula se sigue viendo el dibujo anterior, y se puede
        // señalar una figura que en el modelo nuevo tiene otra identidad.
        const inCurrentModel = entity => {
            const drawn = viewModelRef.current, current = modelRef.current;
            if (viewBindingRef.current !== bindingIdRef.current) { return null; }
            return drawn === current ? entity
                : findDiagramEntityByIdentity(current, followDiagramEntity(drawn, current, entity.identity?.id));
        };
        const select = (entity, notify) => {
            const target = entity && inCurrentModel(entity);
            if (target || !entity) { notify?.(target); }
        };

        container.setAttribute("aria-busy", "true");
        const model = modelRef.current;
        const { ready } = rendering.start({
            bindingId,
            container,
            model,
            themeConfig: themeConfigRef.current,
            connectionStyle,
            direction,
            documentVersion: documentVersionRef.current,
            onRendered(view) {
                // Mientras se dibujaba pudo llegar otra revisión que se ve igual.
                const focusedModel = drawingRef.current === drawing ? modelRef.current : model;
                viewRef.current = view;
                viewModelRef.current = focusedModel;
                viewDrawingRef.current = drawing;
                viewBindingRef.current = bindingId;
                view.viewport.setInsets(readInsets);
                // Antes de encuadrar: mover la vista monta y desmonta piezas del
                // modelo nuevo.
                if (interactionRef.current) { interactionRef.current.update(focusedModel); }
                else {
                    interactionRef.current = bindDiagramInteractions({
                        view,
                        diagram: focusedModel,
                        onNodeSelect: node => select(node, handlersRef.current.onNodeSelect),
                        onEntitySelect: entity => select(entity, handlersRef.current.onEntitySelect)
                    });
                }
                frameView(view, getEditedIdentity());
                highlightDiagramLocation({ view, diagram: focusedModel, location: activeLocationRef.current });
                highlightDiagramSearch({ view, ...searchStateRef.current });
                highlightDiagramEntitySelection({ view, diagram: focusedModel, identityId: selectedEntityIdRef.current });
                highlightDiagramDiagnostics({ view, diagram: focusedModel, diagnostics: diagnosticsRef.current });
                highlightDiagramCoverage({ view, diagram: focusedModel, coverage: testCoverageRef.current });
                returnFocus(view, focusedModel);
                container.removeAttribute("aria-busy");
                setMountedView(view);
                setDrawn(true);
                setDrawingFailed(false);
                setRenderRevision(revision => revision + 1);
            },
            onRepainted() { setPaintRevision(revision => revision + 1); },
            // Antes de cambiar el dibujo en su sitio (kept) o de retirarlo.
            onRetiring(view, kept) {
                keepFocus(viewModelRef.current);
                keepFrame();
                playbackAnimationRef.current?.cancel();
                if (kept) { return; }
                interactionRef.current?.dispose();
                interactionRef.current = null;
                viewRef.current = null;
                viewModelRef.current = null;
                viewDrawingRef.current = null;
                setMountedView(null);
            }
        });

        ready.catch(error => {
            container.removeAttribute("aria-busy");
            setDrawingFailed(true);
            console.error("No se pudo dibujar el diagrama.", error);
        });
    }, [
        rendering,
        bindingId,
        hasModel,
        drawing,
        connectionStyle,
        direction,
        layoutRevision,
        keepFocus,
        returnFocus,
        readInsets,
        keepFrame,
        frameView,
        getEditedIdentity
    ]);

    useEffect(() => () => rendering.clear(), [rendering]);

    // Otra revisión con el mismo dibujo, por ejemplo al escribir un comentario:
    // las figuras pasan a sus líneas nuevas sin volver a dibujarse.
    useEffect(() => {
        const view = viewRef.current;
        if (!view || viewModelRef.current === focusedModel || viewDrawingRef.current !== drawing) { return; }
        viewModelRef.current = focusedModel;
        interactionRef.current?.update(focusedModel);
        returnFocus(view, focusedModel);
    }, [focusedModel, drawing, returnFocus]);

    useEffect(() => { rendering.setDocumentVersion(renderedDocumentVersion); }, [rendering, renderedDocumentVersion, renderRevision]);

    // Un cambio de tema repinta el dibujo montado y conserva el encuadre. Si el
    // motor no puede, o aún no terminó, se inicia un render con el tema nuevo.
    useEffect(() => {
        if (!rendering.applyTheme(themeConfig)) {
            setLayoutRevision(revision => revision + 1);
        }
    }, [rendering, themeConfig]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        highlightDiagramDiagnostics({
            view,
            diagram: focusedModel,
            diagnostics
        });
    }, [
        focusedModel,
        diagnostics,
        renderRevision
    ]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        highlightDiagramCoverage({
            view,
            diagram: focusedModel,
            coverage: testCoverage
        });
    }, [
        focusedModel,
        testCoverage,
        renderRevision
    ]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        highlightDiagramEntitySelection({
            view,
            diagram: focusedModel,
            identityId: selectedEntityId
        });
    }, [
        focusedModel,
        selectedEntityId,
        renderRevision
    ]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        highlightDiagramLocation({
            view,
            diagram: focusedModel,
            location: activeLocation
        });
    }, [
        focusedModel,
        activeLocation,
        renderRevision
    ]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        highlightDiagramSearch({
            view,
            matches: searchMatches,
            activeNodeId:
                activeSearchNode?.id ?? null
        });

        // Centrar al buscar o recorrer coincidencias, no cada vez que se
        // redibuja: editar con una búsqueda activa no debe mover la vista.
        const centered = JSON.stringify([searchQuery, searchIndex, scopeId, direction]);
        if (activeSearchNode && lastCenteredSearchRef.current !== centered) {
            view.viewport.centerNode(view.getNodeBox(activeSearchNode.id));
        }
        lastCenteredSearchRef.current = activeSearchNode ? centered : null;
    }, [
        searchMatches,
        activeSearchNode,
        renderRevision,
        searchQuery,
        searchIndex,
        scopeId,
        direction
    ]);

    // Una prueba sin ejecutar se muestra desde donde empieza.
    useEffect(() => {
        const view = getCurrentView();
        const start = soughtTest && findFunctionStart(focusedModel, soughtTest.name);

        if (view && start) {
            view.viewport.showFlow(view.getFlowBox(start.id));
            setSoughtTest(null);
        }
    }, [soughtTest, focusedModel, renderRevision]);

    useEffect(() => {
        const view = getCurrentView();

        if (!view) {
            return;
        }

        const centerNode = highlightDiagramExecution({
            view,
            diagram: focusedModel,
            steps: playback.trace.steps,
            resolvedNodes: playback.nodes,
            activeIndex: playback.index,
            status: playback.trace.status,
            lastStepFailed: playback.trace.lastStepFailed,
            presentationState: playback.trace.presentationState,
            projection: playback.projection
        });
        const centerKey = centerNode
            ? JSON.stringify([executionTrace.traceId, scopeId, direction, centerNode.id])
            : null;

        if (
            centerNode &&
            centerKey !==
                lastCenteredExecutionNodeRef
                    .current
        ) {
            const box = view.getNodeBox(centerNode.id);
            // Una prueba se abre por donde terminó, y lo útil es ver su función
            // entera. Al recorrerla, cada paso se centra como en un programa.
            if (executionTrace.isTest && openedTestRef.current !== executionTrace.traceId) {
                openedTestRef.current = executionTrace.traceId;
                view.viewport.showFlow(view.getFlowBox(centerNode.id), box);
            } else {
                view.viewport.centerNode(box);
            }
            lastCenteredExecutionNodeRef.current =
                centerKey;
        }
    }, [
        focusedModel,
        playback.trace,
        playback.nodes,
        playback.index,
        playback.projection,
        renderRevision,
        executionTrace.traceId,
        executionTrace.isTest,
        scopeId,
        direction
    ]);

    useEffect(() => {
        const animation = createDiagramPlaybackAnimation(getCurrentView());
        playbackAnimationRef.current = animation;
        playbackStepRef.current = null;
        return () => animation.cancel();
    }, [renderRevision, executionTrace.traceId, playback.follow]);

    useEffect(() => {
        const { index, trace: { steps } } = playback;
        const previous = playbackStepRef.current;
        playbackStepRef.current = { index, model: focusedModel, visited: playback.projection.visited };
        // Con otro alcance la posición cambia sin que se haya avanzado.
        if (playback.follow || previous?.model !== focusedModel || previous.index === index) { return; }
        // Dentro de un archivo incluido no se llega a ningún nodo: la llamada
        // sigue resaltada, sin un destello por cada paso.
        if (index !== previous.index + 1 || steps[index]?.presentation?.kind === INCLUDED_FILE_STEP) {
            playbackAnimationRef.current?.cancel();
            return;
        }
        // Sin el estado en vivo: llegar al paso donde el programa espera
        // también recorre su conexión.
        const { activePath, activeTargetId } = projectDiagramExecutionEdges(focusedModel, steps, playback.nodes, index);
        void playbackAnimationRef.current?.play(activePath, activeTargetId, getDiagramPlaybackDuration(playback.speed),
            { known: previous.visited });
    }, [playback.index, renderRevision, playback.follow, focusedModel]);

    // La miniatura acompaña a la vista: al actualizar el dibujo sólo se pinta.
    useEffect(() => {
        if (!showMinimap || !minimapContainerRef.current || !mountedView) { return undefined; }
        const binding = createDiagramMinimap({ container: minimapContainerRef.current, view: mountedView });
        minimapBindingRef.current = binding;
        return () => {
            binding?.dispose();
            minimapBindingRef.current = null;
        };
    }, [showMinimap, mountedView]);

    useEffect(() => { minimapBindingRef.current?.update(); }, [renderRevision]);
    useEffect(() => { minimapBindingRef.current?.refresh(); }, [paintRevision, stateColors, testCoverage]);

    const moveSearch = increment => {
        setSearchIndex(current =>
            normalizeSearchIndex(
                current + increment,
                searchMatches.length
            )
        );
    };
    const fitSelection = () => {
        const node =
            activeSearchNode ??
            activeExecutionFocusNode ??
            activeEditorNode;
        const view = getCurrentView();

        if (node && view) { view.viewport.focusNode(view.getNodeBox(node.id)); }
    };
    const backgroundClass = themeConfig.theme.appearance === "dark" ? "dark-mode" : "light-mode";

    return (
        <div
            className={
                `diagram-preview ${backgroundClass}`
            }
        >
            <div
                ref={toolbarRef}
                className="diagram-toolbar-floating"
            >
                <PreviewToolbar
                    theme={themeName}
                    direction={direction}
                    connectionStyle={
                        connectionStyle
                    }
                    scopes={scopes}
                    scopeId={scopeId}
                    searchQuery={searchQuery}
                    searchResultCount={
                        searchMatches.length
                    }
                    searchResultIndex={
                        activeSearchIndex
                    }
                    showMinimap={showMinimap}
                    canFitSelection={Boolean(
                        activeSearchNode ??
                        activeExecutionFocusNode ??
                        activeEditorNode
                    )}
                    onThemeChange={setThemeName}
                    onDirectionChange={
                        setDirection
                    }
                    onConnectionStyleChange={
                        setConnectionStyle
                    }
                    onScopeChange={setScopeId}
                    onSearchChange={
                        setSearchQuery
                    }
                    onPreviousResult={() =>
                        moveSearch(-1)
                    }
                    onNextResult={() =>
                        moveSearch(1)
                    }
                    onFitAll={() =>
                        viewRef.current?.viewport
                            ?.fitAll()
                    }
                    onFitSelection={fitSelection}
                    onToggleMinimap={() =>
                        setShowMinimap(
                            visible => !visible
                        )
                    }
                    onCreateFunction={() => createDeclaration(DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION)}
                    onCreateStructure={() => createDeclaration(DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION)}
                    canUseMemory={canUseMemory}
                    onSaveDocument={
                        onSaveDocument
                    }
                    onExportDiagram={onExportDiagram}
                    editPending={
                        nodeEditOperation?.pending ===
                            true
                    }
                    canCreateFunction={
                        canCreateFunction
                    }
                />
            </div>

            <div className="diagram-canvas-container">
                <div
                    ref={containerRef}
                    className={
                        `diagram-canvas ${backgroundClass}`
                    }
                    style={stateColors}
                />
                {drawingFailed && (
                    <DiagramDrawingFailure onRetry={() => setLayoutRevision(revision => revision + 1)} />
                )}
            </div>

            <ExecutionToolbar
                trace={playback.trace}
                tests={tests}
                onSelectTest={selectTest}
                onRunCode={onRunCode}
                onStopCode={onStopCode}
                stepIndex={playback.index}
                stepNode={playback.nodes[playback.index]}
                isPlaying={playback.playing}
                speed={playback.speed}
                onSpeedChange={playback.setSpeed}
                onFirst={playback.first}
                onPrevious={playback.previous}
                onTogglePlay={playback.toggle}
                onNext={playback.next}
                onLatest={playback.latest}
            />

            <DiagramCoverageLegend
                coverage={testCoverage}
            />

            {showMinimap && (
                <div
                    ref={minimapContainerRef}
                    className="diagram-minimap"
                />
            )}

            <DiagramEditorPresence>
                {selectedEditableNode && (
                    <DiagramNodeEditor
                        key={selectionSession}
                        outdated={outdated}
                        node={selectedEditableNode}
                        callableFunctions={
                            callableFunctions
                        }
                        linkableFunctions={linkableFunctions}
                        wholeDocument={canCreateFunction}
                        onGoTo={onNodeSelect}
                        onCancel={() =>
                            onEntitySelect?.(null)
                        }
                        onAccept={
                            selectedEditableNode
                                .identity?.readOnly === true
                                ? null
                                : submitting(onNodeEditIntent)
                        }
                        onDelete={
                            selectedEditableNode
                                .identity?.deletable === false
                                ? null
                                : submitting(onNodeDeleteIntent)
                        }
                        operation={
                            selectedEntityOperation
                        }
                    />
                )}
            </DiagramEditorPresence>

            <DiagramEditorPresence>
                {selectedEditableEdge && (
                    <DiagramInsertionEditor
                        key={selectionSession}
                        outdated={outdated}
                        diagram={focusedModel}
                        edge={selectedEditableEdge}
                        callableFunctions={
                            callableFunctions
                        }
                        onCancel={() =>
                            onEntitySelect?.(null)
                        }
                        onAccept={submitting(onEdgeInsertIntent)}
                        operation={
                            selectedEntityOperation
                        }
                    />
                )}
            </DiagramEditorPresence>

            <DiagramEditorPresence>
                {declarationFigure !== null && (
                    <DiagramDeclarationEditor
                        key={declarationFigure}
                        figure={declarationFigure}
                        linkableFunctions={linkableFunctions}
                        outdated={outdated}
                        onCancel={
                            onDeclarationEditorClose
                        }
                        onAccept={submitting(onCreateDeclarationIntent)}
                        operation={declarationOperation}
                    />
                )}
            </DiagramEditorPresence>

            {errorState ?? (!isDrawn && !drawingFailed && loadingState)}
        </div>
    );

}

const EMPTY_EXECUTION_TRACE = Object.freeze({
    traceId: null,
    status: "idle",
    steps: Object.freeze([]),
    truncated: false,
    maxSteps: 0
});

const EMPTY_DIAGNOSTICS = Object.freeze([]);
