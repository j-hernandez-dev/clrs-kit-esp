import {
    findDiagramNodeAtLocation,
    getDiagramNodes,
    getNodesAtLine
} from "../model/DiagramLocations.js";
import {
    DIAGRAM_NODE_ROLES,
    getDiagramEdges,
    isDiagramLoopFeedback
} from "../model/DiagramEditableIdentity.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";

const STATE_FLOW_KINDS = new Set([
    "wait",
    "resume",
    "idle",
    "paused"
]);

const PASS_THROUGH_NODE_TYPES = new Set([
    "merge",
    "structure"
]);
const IMMUTABLE_INDEXES = new WeakMap();
// La traza en curso de cada modelo. Se olvida al terminar.
const SEQUENCES = new WeakMap();

/**
 * Clase de un paso que ocurre en un archivo incluido. No tiene nodo propio en
 * este diagrama: conserva el de la llamada que llevó la ejecución hasta ahí, o
 * ninguno si es código global del archivo incluido.
 */
export const INCLUDED_FILE_STEP = "included-file";

// La navegación sigue prefiriendo la declaración. La secuencia visual,
// en cambio, resuelve primero la identidad estructural normalizada.
export function findDiagramExecutionNode(
    diagram,
    step
) {
    const presentationNodeId =
        step?.presentation?.nodeId;

    if (presentationNodeId != null) {
        if (diagram == null) { return null; }
        return Object.isFrozen(diagram) ? executionIndex(diagram).byId.get(presentationNodeId) ?? null
            : getDiagramNodes(diagram).find(node => node.id === presentationNodeId) ?? null;
    }

    const node = findDiagramNodeAtLocation(
        diagram,
        step?.location
    );

    if (
        !node ||
        (
            step?.flow &&
            !["statement", "return"]
                .includes(step.flow.kind)
        )
    ) {
        return node;
    }

    // Se busca en cada paso: sólo entre las figuras de su línea, y no entre todas.
    return getNodesAtLine(diagram, step.location?.startLine)
        .find(candidate =>
            candidate.type === "call" &&
            candidate.synthetic === true &&
            candidate.reference?.name ===
                ENTRY_FUNCTION_NAME &&
            candidate.location?.startLine ===
                step.location?.startLine &&
            candidate.location?.startColumn ===
                step.location?.startColumn
        ) ?? node;
}

/**
 * Deriva la única secuencia que consume el diagramador. No modifica la
 * traza del runtime: agrega exclusivamente pasos estructurales existentes en
 * el modelo y deja en cada paso la transición entrante que lo hizo alcanzable.
 *
 * Los pasos de archivos incluidos también cuentan: mientras duran, el nodo
 * activo es la llamada de este archivo.
 *
 * Con `trace.isTest` la secuencia es la de una prueba. La llama la biblioteca y no
 * el flujo global, así que empieza y termina en su función.
 */
export function createDiagramPlaybackTrace(
    diagram,
    trace
) {
    if (!diagram) {
        return {
            ...trace,
            steps: []
        };
    }

    // Casi siempre no se está ejecutando nada: no indexar el modelo de cada
    // revisión para una secuencia vacía.
    if (trace?.traceId == null && !trace?.steps?.length && trace?.status !== "correct") {
        return { ...trace, steps: [], lastStepFailed: false, presentationState: null };
    }

    // Mientras el programa se ejecuta llegan pasos cada pocos milisegundos. La
    // secuencia de un modelo inmutable continúa donde quedó.
    const known = SEQUENCES.get(diagram);
    SEQUENCES.delete(diagram);
    const sequence = known?.continues(trace) ? known : createSequence(diagram, trace);
    const result = sequence.advance(trace);
    if (Object.isFrozen(diagram) && trace?.status === "running" && trace.traceId != null) {
        SEQUENCES.set(diagram, sequence);
        // Los pasos se siguen añadiendo a la original.
        return { ...result, steps: [...result.steps] };
    }

    return result;
}

function getLargestFrameId(steps, from) {
    let largest = 0;
    for (let i = from; i < steps.length; i += 1) {
        const id = steps[i]?.flow?.frameId;
        if (Number.isSafeInteger(id) && id > largest) { largest = id; }
    }
    return largest;
}

/** Secuencia visual de una traza, que puede crecer con cada lote de pasos. */
function createSequence(diagram, initialTrace) {
    const model = executionIndex(diagram);
    const { traceId, isTest = false } = initialTrace ?? {};
    let rawSteps = initialTrace?.steps ?? [];
    let consumed = 0;
    let invented = false;
    const visualSteps = [];
    const lastByContextAndScope = new Map();
    const lastByScope = new Map();
    const framesByContext = new Map();
    // Ciclo `para` de cada marco cuya comprobación aún no ha llegado.
    const preparedLoops = new Map();
    // Último nodo global de cada contexto. Los archivos incluidos se ejecutan
    // antes que este: mientras no haya ninguno, llama el código de otro archivo.
    const globalNodeByContext = new Map();
    let nextSyntheticFrameId = getLargestFrameId(rawSteps, 0) + 1;
    let activeContextId = 0;
    let lastGlobalNodeId = null;
    let presentationState = null;
    // Paso que precede a una pausa del depurador. Al continuar, la traza lo
    // repite para recuperar su estado, no porque vuelva a ejecutarse.
    let stepBeforePause = null;

    const setLastNode = (
        contextId,
        scope,
        nodeId,
        frame = null
    ) => {
        lastByContextAndScope.set(
            contextScopeKey(
                contextId,
                scope.id,
                frame?.id ?? null
            ),
            nodeId
        );
        if (!frame) {
            lastByScope.set(scope.id, nodeId);
        }

        if (scope === model.globalScope) {
            lastGlobalNodeId = nodeId;
        }
    };

    const getLastNode = (
        contextId,
        scope,
        frame = null
    ) => lastByContextAndScope.get(
        contextScopeKey(
            contextId,
            scope.id,
            frame?.id ?? null
        )
    ) ?? (
        frame
            ? null
            : lastByScope.get(scope.id) ?? null
    );

    const append = ({
        node,
        rawStep = null,
        kind = null,
        contextId = 0,
        frame = null,
        transitionKind = "none",
        edges = []
    }) => {
        if (!node) {
            return null;
        }

        const visualStep = {
            index: visualSteps.length,
            location:
                rawStep?.location
                    ? { ...rawStep.location }
                    : null,
            ...(rawStep?.flow
                ? { flow: { ...rawStep.flow } }
                : {}),
            presentation: {
                kind:
                    kind ??
                    getPresentationKind(node, edges.at(-1)),
                nodeId: node.id,
                contextId,
                ...(frame?.id != null
                    ? { frameId: frame.id }
                    : {}),
                ...(frame?.parentFrameId != null
                    ? {
                        parentFrameId:
                            frame.parentFrameId
                    }
                    : {}),
                originIndex:
                    Number.isInteger(rawStep?.index)
                        ? rawStep.index
                        : null,
                incomingTransition: {
                    kind: transitionKind,
                    edgeIds: edges
                        .map(edge =>
                            edge.identity?.modelId
                        )
                        .filter(Boolean)
                },
                ...(node.identity?.scopeId
                    ? {
                        scopeId:
                            node.identity.scopeId
                    }
                    : {}),
                ...(kind === "function-entry"
                    ? {
                        functionName:
                            rawStep?.flow
                                ?.functionName ??
                            model.scopeByNode
                                .get(node.id)
                                ?.title ??
                            node.label
                    }
                    : {})
            }
        };

        visualSteps.push(visualStep);

        const scope = model.scopeByNode.get(node.id);
        if (scope) {
            setLastNode(
                contextId,
                scope,
                node.id,
                frame
            );
        }

        return visualStep;
    };

    const appendIncludedStep = (
        rawStep,
        contextId,
        frame,
        callingNodeId
    ) => {
        visualSteps.push({
            index: visualSteps.length,
            location: null,
            ...(rawStep.sourceName == null
                ? {}
                : { sourceName: rawStep.sourceName }),
            ...(rawStep.flow
                ? { flow: { ...rawStep.flow } }
                : {}),
            presentation: {
                kind: INCLUDED_FILE_STEP,
                nodeId: callingNodeId,
                contextId,
                ...(frame?.id != null
                    ? { frameId: frame.id }
                    : {}),
                ...(frame?.parentFrameId != null
                    ? {
                        parentFrameId:
                            frame.parentFrameId
                    }
                    : {}),
                originIndex:
                    Number.isInteger(rawStep.index)
                        ? rawStep.index
                        : null,
                incomingTransition: {
                    kind: "none",
                    edgeIds: []
                }
            }
        });
    };

    const appendPath = (
        path,
        target,
        rawStep,
        contextId,
        frame = null
    ) => {
        let pendingEdges = [];

        for (const edge of path) {
            pendingEdges.push(edge);
            const node = model.byId.get(
                edge.target
            );

            if (!node) {
                continue;
            }

            const isTarget =
                node.id === target.id;

            if (
                !isTarget &&
                !isVisualStructuralNode(node)
            ) {
                continue;
            }

            append({
                node,
                rawStep:
                    isTarget
                        ? rawStep
                        : null,
                contextId,
                frame,
                transitionKind: "model-path",
                edges: pendingEdges
            });
            pendingEdges = [];
        }
    };

    const appendObservedNode = (
        node,
        rawStep,
        contextId,
        frame = null
    ) => {
        const scope = model.scopeByNode.get(node.id);
        if (!scope) {
            return null;
        }

        const previousId = getLastNode(
            contextId,
            scope,
            frame
        ) ?? findScopeEntryNode(scope)?.id ?? null;

        // `para` anuncia su inicio o su actualización y, después, su
        // comprobación. Todo sucede en la misma figura: es un solo paso.
        if (node.identity?.role === DIAGRAM_NODE_ROLES.FOR_PREPARATION) {
            const key = contextScopeKey(contextId, scope.id, frame?.id ?? null);
            if (previousId === node.id && preparedLoops.get(key) === node.id) {
                preparedLoops.delete(key);
                return null;
            }
            preparedLoops.set(key, node.id);
        }

        const path = previousId &&
            previousId !== node.id
            ? structuralPath(
                previousId,
                node.id,
                model
            )
            : [];
        if (
            previousId &&
            previousId !== node.id &&
            path.length > 0
        ) {
            appendPath(
                path,
                node,
                rawStep,
                contextId,
                frame
            );

            return visualSteps.at(-1) ?? null;
        }

        // Un ciclo sin cuerpo regresa a sí mismo.
        const around = previousId === node.id
            ? (model.outgoing.get(node.id) ?? []).filter(edge => edge.target === node.id) : [];

        return append({
            node,
            rawStep,
            contextId,
            frame,
            transitionKind:
                around.length > 0
                    ? "model-path"
                    : previousId &&
                        previousId !== node.id
                        ? "gap"
                        : "none",
            edges: around
        });
    };

    const annotateLastStep = (
        rawStep,
        frame = null
    ) => {
        const stepIndex = frame
            ? visualSteps.findLastIndex(step =>
                step.presentation?.frameId ===
                    frame.id
            )
            : visualSteps.length - 1;
        const lastStep = visualSteps[stepIndex];
        if (!lastStep || !rawStep?.flow) {
            return;
        }

        visualSteps[stepIndex] = {
            ...lastStep,
            flow: { ...rawStep.flow },
            presentation: {
                ...lastStep.presentation,
                stateOriginIndex:
                    Number.isInteger(rawStep.index)
                        ? rawStep.index
                        : null
            }
        };
    };

    const hasExecution =
        traceId != null ||
        rawSteps.length > 0 ||
        initialTrace?.status === "correct";
    const globalEntry = findScopeEntryNode(
        model.globalScope
    );

    if (hasExecution && globalEntry && !isTest) {
        append({
            node: globalEntry,
            kind: "entry",
            contextId: 0
        });
    }

    // Nodo de este archivo desde el que se entra a una función incluida. Es
    // null si la llama el código global de otro archivo, y undefined si el
    // filtro del diagrama oculta a quien la llama: sus pasos no se cuentan,
    // igual que los de cualquier función oculta.
    const findCallingNodeId = (contextId, parentFrame) => {
        if (parentFrame?.included) {
            return parentFrame.callingNodeId;
        }
        if (parentFrame) {
            return lastByContextAndScope.get(
                contextScopeKey(
                    contextId,
                    parentFrame.scopeId,
                    parentFrame.id
                )
            );
        }
        if (!globalEntry) {
            return undefined;
        }

        return globalNodeByContext.get(
            globalNodeByContext.has(contextId)
                ? contextId
                : 0
        ) ?? null;
    };

    // Nodo de un paso que ya ocurre dentro de un archivo incluido.
    const includedNodeId = frame => frame
        ? frame.callingNodeId
        : globalEntry
            ? null
            : undefined;

    /** Pertenece a la misma traza y sólo le añade pasos al final. */
    function continues(trace) {
        const steps = trace?.steps ?? [];
        return trace?.traceId === traceId && trace.status !== "error" && trace.status !== "cancelled" &&
            steps.length >= consumed && steps[consumed - 1] === rawSteps[consumed - 1] &&
            // Un marco sin identificador recibió uno que ahora está ocupado.
            !(invented && getLargestFrameId(steps, consumed) > 0);
    }

    function advance(trace) {
        rawSteps = trace?.steps ?? [];
        if (!invented) { nextSyntheticFrameId = Math.max(nextSyntheticFrameId, getLargestFrameId(rawSteps, consumed) + 1); }
        // Al fallar o interrumpirse, los marcos abiertos se deshacen uno tras otro
        // sin llegar a su Fin. Esos retornos son siempre los últimos de la traza:
        // los anteriores pertenecen a funciones que sí terminaron.
        const unwindingFrom = ["error", "cancelled"].includes(trace?.status)
            ? rawSteps.findLastIndex(step => step?.flow?.kind !== "return") + 1
            : rawSteps.length;

        for (; consumed < rawSteps.length; consumed += 1) {
            const rawIndex = consumed, rawStep = rawSteps[consumed];
            const flowKind = rawStep?.flow?.kind;
            const included = isIncludedFileStep(rawStep);

            if (flowKind === "paused") {
                stepBeforePause = rawSteps[rawIndex - 1] ?? null;
            } else if (stepBeforePause) {
                const repeated = !STATE_FLOW_KINDS.has(flowKind) &&
                    isSameRawStep(stepBeforePause, rawStep);
                stepBeforePause = null;
                if (repeated) {
                    presentationState = null;
                    continue;
                }
            }

            if (STATE_FLOW_KINDS.has(flowKind)) {
                const stateNode = included
                    ? null
                    : findDiagramExecutionNode(
                        diagram,
                        rawStep
                    );
                const contextId = resolveContextId(
                    rawStep,
                    activeContextId,
                    framesByContext
                );
                const callingNodeId = included
                    ? includedNodeId(resolveActiveFrame(
                        framesByContext.get(contextId),
                        rawStep.flow.frameId
                    ))
                    : undefined;
                presentationState = {
                    flow: { ...rawStep.flow },
                    nodeId: callingNodeId ?? stateNode?.id ?? null,
                    contextId,
                    ...(callingNodeId === undefined
                        ? {}
                        : { included: true }),
                    ...(rawStep.flow.frameId != null
                        ? {
                            frameId:
                                rawStep.flow.frameId
                        }
                        : {}),
                    originIndex:
                        Number.isInteger(rawStep.index)
                            ? rawStep.index
                            : null
                };
                continue;
            }

            presentationState = null;

            if (flowKind === "enter") {
                const contextId = rawStep.flow.contextId;
                const scope = included
                    ? undefined
                    : findFunctionScope(model, rawStep);
                const entry = findScopeEntryNode(scope);
                const stack = getContextFrames(
                    framesByContext,
                    contextId
                );
                const parentFrame = resolveParentFrame(
                    stack,
                    rawStep.flow.parentFrameId
                );
                const callingNodeId = included
                    ? findCallingNodeId(contextId, parentFrame)
                    : undefined;
                const frame = {
                    ...(included
                        ? { included, callingNodeId }
                        : {}),
                    id:
                        rawStep.flow.frameId ??
                        inventFrameId(),
                    parentFrameId:
                        rawStep.flow.parentFrameId ??
                        parentFrame?.id ??
                        null,
                    scopeId: scope?.id ?? null,
                    functionName:
                        rawStep.flow.functionName
                };

                activeContextId = contextId;
                stack.push(frame);
                if (included) {
                    if (callingNodeId !== undefined) {
                        appendIncludedStep(
                            rawStep,
                            contextId,
                            frame,
                            callingNodeId
                        );
                    }
                } else if (entry) {
                    append({
                        node: entry,
                        rawStep,
                        kind: "function-entry",
                        contextId,
                        frame,
                        transitionKind: "inter-scope"
                    });
                }
                continue;
            }

            // El marco sigue abierto y el paso que falló no describe un retorno.
            if (rawIndex >= unwindingFrom) { continue; }

            if (flowKind === "return") {
                const contextId = rawStep.flow.contextId;
                const stack = getContextFrames(
                    framesByContext,
                    contextId
                );
                const frame = resolveReturningFrame(
                    stack,
                    rawStep.flow.frameId,
                    rawStep.flow.functionName
                );
                // Sin su marco sólo se conoce el nombre de la función.
                const scope = frame
                    ? model.graphById.get(frame.scopeId)
                    : findFunctionScope(model, rawStep);
                const previousId = scope
                    ? getLastNode(
                        contextId,
                        scope,
                        frame
                    )
                    : null;
                const previous = model.byId.get(
                    previousId
                );
                const terminal = findScopeEndNode(scope);

                if (
                    terminal &&
                    previous &&
                    previous.identity?.role !==
                        DIAGRAM_NODE_ROLES
                            .EXPLICIT_RETURN
                ) {
                    const path = structuralPath(
                        previous.id,
                        terminal.id,
                        model
                    );

                    if (
                        previous.id === terminal.id
                    ) {
                        annotateLastStep(rawStep, frame);
                    } else if (path.length > 0) {
                        appendPath(
                            path,
                            terminal,
                            rawStep,
                            contextId,
                            frame
                        );
                    }
                } else {
                    annotateLastStep(rawStep, frame);
                }

                popFunctionFrame(
                    stack,
                    frame?.id
                );
                activeContextId = contextId;
                continue;
            }

            const node = included
                ? null
                : findDiagramExecutionNode(
                    diagram,
                    rawStep
                );
            if (!node && !included) {
                continue;
            }
            // Sin el nodo que la llama, la llamada automática coincide con la firma
            // de su función. La entrada real llega después, como otro paso.
            if (node?.identity?.role === DIAGRAM_NODE_ROLES.FUNCTION_START) {
                continue;
            }

            const contextId = resolveContextId(
                rawStep,
                activeContextId,
                framesByContext
            );
            activeContextId = contextId;
            const frame = resolveActiveFrame(
                framesByContext.get(contextId),
                rawStep?.flow?.frameId
            );

            if (included) {
                const callingNodeId = includedNodeId(frame);

                if (callingNodeId !== undefined) {
                    appendIncludedStep(
                        rawStep,
                        contextId,
                        frame,
                        callingNodeId
                    );
                }
                continue;
            }

            const visualStep = appendObservedNode(
                node,
                rawStep,
                contextId,
                frame
            );

            if (!frame && visualStep) {
                globalNodeByContext.set(
                    contextId,
                    visualStep.presentation.nodeId
                );
            }
        }

        if (
            trace?.status === "correct" &&
            trace?.truncated !== true &&
            !isTest
        ) {
            const globalEnd = findScopeEndNode(
                model.globalScope
            );
            const previousId =
                lastGlobalNodeId ??
                globalEntry?.id ??
                null;

            if (
                globalEnd &&
                previousId &&
                previousId !== globalEnd.id
            ) {
                const path = structuralPath(
                    previousId,
                    globalEnd.id,
                    model
                );
                if (path.length > 0) {
                    appendPath(
                        path,
                        globalEnd,
                        null,
                        0
                    );
                }
            }
        }

        return conclude(trace);
    }

    function inventFrameId() {
        invented = true;
        return nextSyntheticFrameId++;
    }

    function conclude(trace) {
        const lastFrameId = visualSteps.at(-1)?.presentation.frameId;

        return {
            ...trace,
            steps: visualSteps,
            // Con el diagrama filtrado, el último paso visible puede ser de una
            // función que terminó bien antes de que otra fallara. Con la traza
            // limitada, el fallo ocurrió después de los pasos guardados.
            lastStepFailed:
                trace?.status === "error" &&
                trace.truncated !== true &&
                visualSteps.length > 0 &&
                (
                    lastFrameId == null ||
                    [...framesByContext.values()].some(stack =>
                        stack.some(frame => frame.id === lastFrameId)
                    )
                ),
            presentationState:
                trace?.status === "running"
                    ? presentationState
                    : null
        };
    }

    return { continues, advance };
}

/**
 * El estado visual es un plegado puro del prefijo normalizado. No completa
 * terminales ni entradas por una ruta paralela.
 */
export function projectDiagramExecutionEdges(
    diagram,
    steps,
    nodes,
    lastIndex,
    presentationState = null
) {
    const topology = diagram == null || (!steps.length && !presentationState) ? null : executionIndex(diagram);
    const edgeById = topology?.edgeById ?? new Map();
    const visited = new Set();
    const visitedNodeIds = new Set();
    const boundedIndex = Math.min(
        lastIndex,
        steps.length - 1
    );

    for (
        let index = 0;
        index <= boundedIndex;
        index += 1
    ) {
        // El destino del prefijo es activo, no visitado por el mero hecho de
        // ser el paso actual. Si la misma figura apareció antes (por ejemplo,
        // al reevaluar un ciclo), conserva correctamente ambos estados.
        if (index < boundedIndex) {
            const nodeId = nodes[index]?.id;
            if (nodeId != null) {
                visitedNodeIds.add(nodeId);
            }
        }

        for (
            const edgeId of getIncomingEdgeIds(
                steps[index]
            )
        ) {
            const edge = edgeById.get(edgeId);
            if (edge) {
                visited.add(edge);
            }
        }
    }

    const activeStep =
        boundedIndex >= 0
            ? steps[boundedIndex]
            : null;
    const sequenceActiveNode =
        boundedIndex >= 0
            ? nodes[boundedIndex] ?? null
            : null;
    const showsLiveState =
        boundedIndex === steps.length - 1 &&
        presentationState?.flow;
    const activeNode = showsLiveState
        ? presentationState.flow.kind === "idle"
            ? null
            : topology?.byId.get(presentationState.nodeId) ??
                (presentationState.included === true
                    ? null
                    : sequenceActiveNode)
        : sequenceActiveNode;

    if (
        sequenceActiveNode &&
        sequenceActiveNode.id !== activeNode?.id
    ) {
        visitedNodeIds.add(sequenceActiveNode.id);
    }

    const activePath = (
        activeNode?.id === sequenceActiveNode?.id
            ? getIncomingEdgeIds(activeStep)
            : []
    )
        .map(edgeId => edgeById.get(edgeId))
        .filter(Boolean);
    const isIdle =
        showsLiveState
            ? presentationState.flow.kind === "idle"
            : activeStep?.flow?.kind === "idle";

    return {
        visited: [...visited],
        visitedNodeIds: [...visitedNodeIds],
        activePath,
        activeNode,
        sequenceActiveNode,
        activeTargetId:
            isIdle
                ? null
                : activeNode?.id ?? null,
        activeFocusId:
            isIdle
                ? null
                : activeNode?.id ?? null
    };
}

/**
 * El mismo paso en otra vista de la misma traza, por ejemplo al aislar una
 * función. Si esa vista no lo contiene, el último que muestra hasta ese momento;
 * -1 si todavía no muestra ninguno.
 */
export function relocateDiagramPlaybackStep(previousSteps, nextSteps, index) {
    const step = previousSteps[index];
    if (!step) { return -1; }
    const times = getRawTimes(nextSteps);
    const time = getRawTimes(previousSteps)[index];
    const same = nextSteps.findIndex((candidate, i) => times[i] === time &&
        candidate.presentation?.nodeId === step.presentation?.nodeId &&
        candidate.presentation?.kind === step.presentation?.kind);
    return same >= 0 ? same : times.findLastIndex(value => value <= time);
}

// Los pasos que agrega el modelo no tienen evento propio: suceden justo antes
// del que los hizo alcanzables, o al final de todo.
function getRawTimes(steps) {
    const times = [];
    let next = Infinity;
    for (let i = steps.length - 1; i >= 0; i--) {
        const { kind, originIndex } = steps[i].presentation ?? {};
        if (originIndex != null) { next = originIndex; }
        times[i] = kind === "entry" ? -1 : originIndex ?? next - 0.5;
    }
    return times;
}

function isSameRawStep(first, second) {
    return first?.flow?.kind === second?.flow?.kind &&
        first?.flow?.frameId === second?.flow?.frameId &&
        first?.flow?.contextId === second?.flow?.contextId &&
        JSON.stringify(first?.location) === JSON.stringify(second?.location);
}

function isIncludedFileStep(step) {
    return step?.sourceName != null ||
        step?.location?.sourceIndex != null;
}

function executionIndex(diagram) {
    // Las revisiones restauradas del Host son inmutables. El corpus y las
    // herramientas también pueden entregar modelos mutables de forma directa.
    if (!Object.isFrozen(diagram)) { return createExecutionModel(diagram); }
    let index = IMMUTABLE_INDEXES.get(diagram);
    if (index == null) {
        index = createExecutionModel(diagram);
        IMMUTABLE_INDEXES.set(diagram, index);
    }
    return index;
}

function createExecutionModel(diagram) {
    const graphs = [
        diagram,
        ...(diagram?.subgraphs ?? [])
    ];
    const nodes = getDiagramNodes(diagram);
    const edges = getDiagramEdges(diagram);
    const byId = new Map(
        nodes.map(node => [node.id, node])
    );
    const scopeByNode = new Map();
    const graphById = new Map();
    const outgoing = new Map();

    for (const graph of graphs) {
        const graphId = graph.id ?? "__main__";
        graphById.set(graphId, graph);
        for (const node of graph.nodes ?? []) {
            scopeByNode.set(node.id, graph);
        }
    }

    for (const edge of edges) {
        if (!outgoing.has(edge.source)) {
            outgoing.set(edge.source, []);
        }
        outgoing.get(edge.source).push(edge);
    }

    const globalEntry = nodes.find(node =>
        node.identity?.role ===
            DIAGRAM_NODE_ROLES.GLOBAL_START
    );
    const globalScope =
        scopeByNode.get(globalEntry?.id) ??
        graphById.get("top_level") ??
        diagram;
    const functionScopes = new Map();

    for (const graph of graphs) {
        const entry = graph.nodes?.find(node =>
            node.identity?.role ===
                DIAGRAM_NODE_ROLES
                    .FUNCTION_START
        );
        if (entry) {
            const name = graph.title ??
                entry.label.replace(/\(.*/u, "");

            functionScopes.set(name, [
                ...(functionScopes.get(name) ?? []),
                { graph, line: entry.location?.startLine }
            ]);
        }
    }

    return {
        byId,
        edgeById: new Map(edges.map(edge => [edge.identity?.modelId, edge])),
        outgoing,
        scopeByNode,
        graphById,
        globalScope,
        functionScopes
    };
}

/**
 * El flujo de la función que nombra un paso. Dos funciones declaradas en
 * lugares distintos pueden llamarse igual: las distingue su línea.
 */
function findFunctionScope({ functionScopes }, { flow, location }) {
    const candidates = functionScopes.get(flow.functionName) ?? [];

    return (candidates.find(({ line }) => line === location?.startLine) ?? candidates[0])?.graph;
}

function findScopeEntryNode(graph) {
    return graph?.nodes?.find(node =>
        [
            DIAGRAM_NODE_ROLES.GLOBAL_START,
            DIAGRAM_NODE_ROLES.FUNCTION_START
        ].includes(node.identity?.role)
    ) ?? graph?.nodes?.find(node =>
        node.type === "start"
    ) ?? null;
}

function findScopeEndNode(graph) {
    return graph?.nodes?.find(node =>
        [
            DIAGRAM_NODE_ROLES.GLOBAL_END,
            DIAGRAM_NODE_ROLES.FUNCTION_END
        ].includes(node.identity?.role)
    ) ?? null;
}

function getPresentationKind(node, arrival) {
    switch (node.identity?.role) {
        case DIAGRAM_NODE_ROLES.GLOBAL_START:
            return "entry";
        case DIAGRAM_NODE_ROLES.GLOBAL_END:
            return "end";
        case DIAGRAM_NODE_ROLES.FUNCTION_START:
            return "function-entry";
        case DIAGRAM_NODE_ROLES.FUNCTION_END:
            return "function-end";
        case DIAGRAM_NODE_ROLES.EXPLICIT_RETURN:
            return "return";
        case DIAGRAM_NODE_ROLES.FOR_PREPARATION:
            return arrival && isDiagramLoopFeedback(arrival, node) ? "for-update" : "for-preparation";
        case DIAGRAM_NODE_ROLES.LOOP_DECISION:
            return "loop-decision";
        default:
            return "runtime";
    }
}

function isVisualStructuralNode(node) {
    return node.type === "structure" || [
        DIAGRAM_NODE_ROLES.FOR_PREPARATION,
        DIAGRAM_NODE_ROLES.LOOP_DECISION,
        DIAGRAM_NODE_ROLES.GLOBAL_END,
        DIAGRAM_NODE_ROLES.FUNCTION_END
    ].includes(node.identity?.role);
}

function structuralPath(
    from,
    to,
    model,
    seen = new Set()
) {
    if (seen.has(from)) {
        return [];
    }

    const nextSeen = new Set(seen);
    nextSeen.add(from);
    const candidates = [];

    for (
        const edge of model.outgoing.get(from) ?? []
    ) {
        if (edge.target === to) {
            candidates.push([edge]);
            continue;
        }

        const middle = model.byId.get(edge.target);
        if (!canTraverseIntermediate(middle)) {
            continue;
        }

        const rest = structuralPath(
            edge.target,
            to,
            model,
            nextSeen
        );
        if (rest.length > 0) {
            candidates.push([edge, ...rest]);
        }
    }

    return candidates.length === 1
        ? candidates[0]
        : [];
}

/**
 * Una unión no es un paso. Un ciclo, sí: si no tiene el suyo, no se pasó por él. Una
 * estructura no ejecuta nada y la traza no la menciona: su paso lo da el modelo.
 */
function canTraverseIntermediate(node) {
    return PASS_THROUGH_NODE_TYPES.has(node?.type);
}

function getIncomingEdgeIds(step) {
    return step?.presentation
        ?.incomingTransition
        ?.edgeIds ?? [];
}

function contextScopeKey(
    contextId,
    scopeId,
    frameId
) {
    return `${contextId}:${frameId ?? "global"}:${scopeId}`;
}

function resolveContextId(
    step,
    activeContextId,
    framesByContext
) {
    if (step?.flow?.contextId != null) {
        return step.flow.contextId;
    }
    if (
        framesByContext.get(activeContextId)
            ?.length > 0
    ) {
        return activeContextId;
    }

    const activeContexts = [
        ...framesByContext.entries()
    ].filter(([, frames]) =>
        frames.length > 0
    );

    return activeContexts.length === 1
        ? activeContexts[0][0]
        : activeContextId;
}

function getContextFrames(framesByContext, contextId) {
    if (!framesByContext.has(contextId)) {
        framesByContext.set(contextId, []);
    }

    return framesByContext.get(contextId);
}

function resolveActiveFrame(stack, frameId) {
    if (!stack || stack.length === 0) {
        return null;
    }

    if (frameId != null) {
        return stack.find(frame =>
            frame.id === frameId
        ) ?? null;
    }

    return stack.at(-1) ?? null;
}

function resolveParentFrame(stack, parentFrameId) {
    if (parentFrameId != null) {
        return stack.find(frame =>
            frame.id === parentFrameId
        ) ?? null;
    }

    return stack.at(-1) ?? null;
}

function resolveReturningFrame(
    stack,
    frameId,
    functionName
) {
    if (!stack || stack.length === 0) {
        return null;
    }

    if (frameId != null) {
        return [...stack].reverse().find(frame =>
            frame.id === frameId
        ) ?? null;
    }

    return [...stack].reverse().find(frame =>
        frame.functionName === functionName
    ) ?? stack.at(-1) ?? null;
}

function popFunctionFrame(stack, frameId) {
    if (!stack || frameId == null) {
        return;
    }

    const index = stack.findLastIndex(frame =>
        frame.id === frameId
    );
    if (index >= 0) {
        stack.splice(index, 1);
    }
}
