import { useCallback, useEffect, useRef } from "react";
import { DIAGRAM_ENTITY_TYPES, findDiagramEntityByIdentity } from "../../../src/api/shared/visualization.js";
import { findEditFocus, followDiagramEntity } from "../editor/DiagramEditContinuity.js";

/**
 * Devuelve el foco al diagrama al cerrar un formulario o al redibujar. Editar
 * con el teclado sustituye el SVG: sin esto habría que recorrerlo de nuevo.
 *
 * El destino es una identidad, nunca un elemento, porque puede montarse más
 * tarde. No se toma el foco si el usuario está en otra parte de VS Code.
 */
export function useDiagramEditFocus({ containerRef, viewRef, viewModelRef, model, selectedEntity, editorOpen }) {
    const modelRef = useRef(model);
    modelRef.current = model;
    const requestRef = useRef(null);
    const submittedRef = useRef(null);
    const openedRef = useRef(null);

    /** `drawn` es el modelo de esa vista: puede quedar una por retirar. */
    const returnFocus = useCallback((view, drawn) => {
        const request = requestRef.current;
        if (!request || !view || drawn !== modelRef.current) { return; }
        requestRef.current = null;
        const id = followDiagramEntity(request.model, modelRef.current, request.identityId);
        const entity = findDiagramEntityByIdentity(modelRef.current, id);
        if (!entity) { return; }
        const { entityType, modelId } = entity.identity;
        // En un diagrama grande puede no estar montada todavía.
        view.keep("focus", [modelId]);
        const element = entityType === DIAGRAM_ENTITY_TYPES.NODE ? view.findNode(modelId) : view.findEdge(modelId);
        element?.focus?.({ preventScroll: true });
    }, []);

    /** Antes de retirar un dibujo: recordar qué figura o flecha tenía el foco. */
    const keepFocus = useCallback(previousModel => {
        const container = containerRef.current;
        const document = container?.ownerDocument;
        const focused = document?.activeElement;
        if (requestRef.current) { return; }
        const identityId = focused && container.contains(focused) ? focused.dataset?.clrsIdentityId : null;
        if (identityId && document.hasFocus()) { requestRef.current = { model: previousModel, identityId }; }
    }, [containerRef]);

    // Se registra al enviar: cuando llegue el resultado la figura de origen
    // puede haber desaparecido del modelo.
    const submitting = submit => submit && (intent => {
        submittedRef.current = { intent, model: modelRef.current, before: selectedEntity?.identity ?? null };
        submit(intent);
    });

    useEffect(() => {
        if (!editorOpen) { return undefined; }
        const document = containerRef.current?.ownerDocument;
        const opener = document?.activeElement;
        openedRef.current = {
            // Un botón de la barra sigue montado; una figura puede no estarlo.
            opener: containerRef.current?.contains(opener) ? null : opener
        };
        return () => {
            const { opener: button } = openedRef.current;
            const selected = openedRef.current;
            const submitted = submittedRef.current;
            submittedRef.current = null;
            const focused = document.activeElement;
            const inside = !focused || focused === document.body || focused.closest(".diagram-editor-presence");
            if (!inside || !document.hasFocus()) { return; }
            const current = modelRef.current;
            const identityId = submitted && submitted.model !== current
                ? findEditFocus(current, submitted.intent, submitted.before)
                : selected.identityId;
            if (!identityId) { if (button?.isConnected) { button.focus({ preventScroll: true }); } return; }
            requestRef.current = { model: submitted && submitted.model !== current ? current : selected.model, identityId };
            returnFocus(viewRef.current, viewModelRef.current);
        };
    }, [editorOpen, containerRef, viewRef, viewModelRef, returnFocus]);

    // La figura del formulario abierto, seguida entre revisiones.
    useEffect(() => {
        if (openedRef.current && selectedEntity) {
            Object.assign(openedRef.current, { identityId: selectedEntity.identity.id, model });
        }
    }, [selectedEntity, model]);

    /** Identidad que recibirá el foco tras la edición recién aplicada. */
    const getEditedIdentity = useCallback(() => {
        const request = requestRef.current;
        return request?.model === modelRef.current ? request.identityId : null;
    }, []);

    return { keepFocus, returnFocus, submitting, getEditedIdentity };
}
