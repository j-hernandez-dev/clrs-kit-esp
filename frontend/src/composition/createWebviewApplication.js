import { createDiagramRenderSession } from "../renderer/DiagramRenderJob.js";
import {
    requirePort
} from "../../../src/api/shared/application.js";
import {
    WebviewBridge
} from "../extension/Bridge.js";
import {
    DiagramModelStore
} from "../state/DiagramModelStore.js";

/**
 * Raíz de composición de la vista del diagrama. El modelo siempre llega del Host.
 */
export function createWebviewApplication(
    options = {}
) {
    const store =
        options.store ??
        new DiagramModelStore();
    // El visor de producción inyecta el motor. El modelo también se usa sin DOM.
    const rendering = options.renderer ? createDiagramRenderSession(options.renderer) : null;
    const bridge =
        options.bridge ??
        new WebviewBridge({
            exportSvg: rendering?.exportSvg,
            ...options.bridgeOptions
        });

    requirePort(
        store,
        "diagramModelStore",
        [
            "getState",
            "subscribe",
            "acceptProjection",
            "rejectProjection"
        ]
    );
    requirePort(
        bridge,
        "webviewBridge",
        [
            "connect",
            "disconnect",
            "navigateToLocation",
            "requestDiagramEdit"
        ]
    );

    let disposed = false;

    return Object.freeze({
        store,
        bridge,
        rendering,
        dispose() {
            if (disposed) {
                return;
            }

            disposed = true;
            rendering?.dispose();
            bridge.disconnect();
        }
    });
}
