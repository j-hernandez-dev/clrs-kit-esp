import { useRef } from "react";

import { useExitPresence } from "../hooks/useExitPresence.js";

/**
 * Conserva brevemente el último editor al cerrarse para que la salida
 * visual pueda terminar antes de desmontar el formulario. La lógica y la
 * autoridad de la edición continúan viviendo fuera de esta capa.
 */
export default function DiagramEditorPresence({
    children
}) {
    const present = children != null &&
        children !== false;
    const lastChildRef = useRef(children);
    const { mounted, closing } =
        useExitPresence(present);

    if (present) {
        lastChildRef.current = children;
    }

    if (!mounted) {
        return null;
    }

    return (
        <div
            className={
                "diagram-editor-presence" +
                (closing
                    ? " diagram-editor-presence-closing"
                    : "")
            }
        >
            {lastChildRef.current}
        </div>
    );
}
