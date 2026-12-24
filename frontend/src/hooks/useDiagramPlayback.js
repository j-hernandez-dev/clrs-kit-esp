import { useEffect, useMemo, useRef, useState } from "react";
import {
    createDiagramPlaybackTrace,
    findDiagramExecutionNode,
    findDiagramNodeAtLocation,
    projectDiagramExecutionEdges,
    relocateDiagramPlaybackStep
} from "../../../src/api/shared/visualization.js";
import { getDiagramPlaybackNavigation, moveDiagramPlaybackIndex } from "../execution/DiagramPlaybackNavigation.js";

const NORMAL_SPEED = 500;

/**
 * Reproducción de una traza sobre el diagrama visible. Una sola secuencia
 * gobierna el contador, el nodo activo, los recorridos y el centrado. Sólo
 * cambia lo que se mira: nunca detiene ni reanuda el programa.
 */
export function useDiagramPlayback({ executionTrace, model, focusedModel, onLeaveScope }) {
    const { traceId, status } = executionTrace;
    const trace = useMemo(() => createDiagramPlaybackTrace(focusedModel, executionTrace), [focusedModel, executionTrace]);
    const { steps, presentationState } = trace;
    const [cursor, setCursor] = useState({ traceId, model: focusedModel, steps, index: -1, follow: true, playing: false });
    const [speed, setSpeed] = useState(NORMAL_SPEED);

    // Una posición sólo significa algo en su lista. Al aislar una función la
    // lista es otra: se busca el mismo paso antes de pintar.
    let current = cursor;
    if (cursor.traceId !== traceId) {
        current = { traceId, model: focusedModel, steps, index: -1, follow: true, playing: false };
    } else if (cursor.model !== focusedModel) {
        current = { ...cursor, model: focusedModel, steps, index: relocateDiagramPlaybackStep(cursor.steps, steps, cursor.index) };
    } else if (cursor.steps !== steps) {
        current = { ...cursor, steps };
    }
    if (current !== cursor) { setCursor(current); }

    const { follow, playing } = current;
    const { stepIndex: index, hasSteps, canGoForward } = getDiagramPlaybackNavigation(
        steps.length, follow ? steps.length - 1 : current.index);

    const nodes = useMemo(() => steps.map(step => findDiagramExecutionNode(focusedModel, step)), [focusedModel, steps]);
    // Todos los focos, terminales y recorridos proceden del mismo prefijo de
    // pasos visuales normalizados.
    const projection = useMemo(
        () => projectDiagramExecutionEdges(focusedModel, steps, nodes, index, presentationState),
        [focusedModel, steps, nodes, index, presentationState]);

    // Depende de si hay un paso siguiente, no de cuántos: mientras el programa
    // envía pasos, reiniciar la espera con cada uno impediría avanzar.
    useEffect(() => {
        if (!playing) { return undefined; }
        if (!canGoForward) {
            if (hasSteps && status !== "running") { setCursor(state => ({ ...state, playing: false })); }
            return undefined;
        }
        const timer = setTimeout(() => setCursor(state =>
            ({ ...state, index: moveDiagramPlaybackIndex(state.steps.length, state.index, "next") })), speed);
        return () => clearTimeout(timer);
    }, [playing, index, canGoForward, hasSteps, status, speed]);

    // Una función aislada que termina vuelve a quien la llamó. Mostrar el
    // diagrama completo hace visible ese destino. Sólo al avanzar: elegir el
    // alcance con la ejecución terminada no debe deshacerse solo.
    const shownRef = useRef({});
    useEffect(() => {
        const shown = shownRef.current;
        shownRef.current = { traceId, index, focusedModel };
        if (focusedModel === model || shown.focusedModel !== focusedModel ||
            (shown.traceId === traceId && shown.index === index)) { return; }
        const location = steps[index]?.location;
        if (location && !findDiagramNodeAtLocation(focusedModel, location) && findDiagramNodeAtLocation(model, location)) {
            onLeaveScope();
        }
    }, [traceId, index, steps, focusedModel, model, onLeaveScope]);

    const move = (action, { follow: next = false, playing: play = false } = {}) => setCursor(state => ({
        ...state, follow: next, playing: play,
        index: moveDiagramPlaybackIndex(state.steps.length, state.follow ? state.steps.length - 1 : state.index, action)
    }));

    return {
        trace, nodes, projection, index, follow, playing, speed, setSpeed,
        first: () => move("first"),
        previous: () => move("previous"),
        next: () => move("next"),
        latest: () => move("latest", { follow: true }),
        toggle: () => playing ? setCursor(state => ({ ...state, playing: false })) : move("replay", { playing: true })
    };
}
