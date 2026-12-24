import { useCallback, useRef } from "react";
import { getDiagramNodes } from "../../../src/api/shared/visualization.js";
import { createDiagramFollower } from "../editor/DiagramEditContinuity.js";

// En una vista angosta el formulario cubre casi todo: no queda otro lado.
const LARGEST_SIDE_PANEL = 0.6;
// Recuadros que flotan sobre el lienzo sin ocupar un lado completo.
const FLOATING = [".diagram-diagnostics", ".diagram-minimap", ".diagram-coverage-legend", ".diagram-includes-pill"];

/**
 * Encuadre entre un dibujo y el siguiente. Editar, cambiar el código, el estilo
 * o la fuente sustituye el SVG; lo que se estaba mirando sigue en su sitio.
 */
export function useDiagramFraming({ containerRef, viewRef, viewModelRef, model, subject, leftInset }) {
    const latest = useRef({});
    latest.current = { model, subject, leftInset };
    const frameRef = useRef(null);
    const drawnSubjectRef = useRef(null);

    /** Cuánto cubren las barras y el formulario. Se mide al mover la vista. */
    const readInsets = useCallback(() => {
        const canvas = containerRef.current?.getBoundingClientRect();
        const panel = containerRef.current?.closest(".flow-app");
        if (!canvas || !panel) { return {}; }
        const find = selector => panel.querySelector(selector)?.getBoundingClientRect();
        const toolbar = find(".diagram-toolbar-floating");
        const execution = find(".diagram-execution-toolbar");
        const editor = find(".diagram-editor-presence:not(.diagram-editor-presence-closing) > *");
        const right = editor ? canvas.right - editor.left : 0;
        const obstacles = FLOATING.map(find).filter(Boolean).map(box => ({
            left: box.left - canvas.left, right: box.right - canvas.left, top: box.top - canvas.top, bottom: box.bottom - canvas.top
        }));
        return {
            obstacles,
            top: toolbar ? Math.max(0, toolbar.bottom - canvas.top) : 0,
            bottom: execution ? Math.max(0, canvas.bottom - execution.top) : 0,
            right: right > canvas.width * LARGEST_SIDE_PANEL ? 0 : Math.max(0, right),
            left: latest.current.leftInset
        };
    }, [containerRef]);

    /** Antes de retirar un dibujo. */
    const keepFrame = useCallback(() => {
        const view = viewRef.current;
        const drawn = viewModelRef.current;
        if (!view || !drawn) { return; }
        const figures = getDiagramNodes(drawn).filter(node => node.identity?.id)
            .map(node => [node.identity.id, view.getNodeBox(node.id)]).filter(([, box]) => box);
        frameRef.current = { ...view.viewport.captureFrame(figures), model: drawn, subject: drawnSubjectRef.current };
    }, [viewRef, viewModelRef]);

    /**
     * Al montar un dibujo: continuar el encuadre anterior o empezar uno.
     * `editedId` es la figura que resulta de una edición: ocupa la posición de
     * pantalla de la que tenía antes esa misma identidad.
     */
    const frameView = useCallback((view, editedId = null) => {
        const frame = frameRef.current;
        const { model: current, subject: next } = latest.current;
        drawnSubjectRef.current = next;
        if (frame?.framing === "free" && frame.subject === next) {
            const follow = createDiagramFollower(frame.model, current);
            const nodes = new Map(getDiagramNodes(current).map(node => [node.identity?.id, node.id]));
            const edited = frame.anchors.filter(anchor => anchor.key === editedId && nodes.has(editedId));
            const restored = view.viewport.restoreFrame({ ...frame, anchors: [...edited, ...frame.anchors] }, identityId => {
                const id = identityId === editedId ? editedId : follow(identityId);
                return id === null ? null : view.getNodeBox(nodes.get(id));
            });
            if (restored) { return; }
        }
        const [first] = getDiagramNodes(current);
        view.viewport.fitReadable(first ? view.getNodeBox(first.id) : null);
    }, []);

    return { readInsets, keepFrame, frameView };
}
