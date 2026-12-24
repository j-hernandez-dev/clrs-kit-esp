import { createDiagramRenderSession } from "../renderer/DiagramRenderJob.js";
import {
    GenerateDiagramUseCase
} from "../../../src/api/shared/visualization.js";
import {
    requirePort
} from "../../../src/api/shared/application.js";
import {
    createDefaultDiagram
} from "../../../src/api/shared/visualization.js";
import {
    createWebviewConfiguration
} from "../config/WebviewConfiguration.js";
import {
    WebviewBridge
} from "../extension/Bridge.js";
import {
    DiagramModelStore
} from "../state/DiagramModelStore.js";

/**
 * Raíz de composición de la aplicación React/webview.
 */
export function createWebviewApplication(
    options = {}
) {
    const config =
        createWebviewConfiguration(
            options.config
        );
    const defaultDiagramFactory =
        options.defaultDiagramFactory ??
        createDefaultDiagram;
    // El parser local se inyecta sólo al usar el visor fuera del Extension Host.
    const diagramService = options.diagramService ?? null;
    const generateDiagramUseCase =
        options.generateDiagramUseCase ??
        (diagramService != null ? new GenerateDiagramUseCase({
            diagramService
        }) : null);
    const store =
        options.store ??
        new DiagramModelStore({
            generateDiagramUseCase,
            defaultDiagramFactory
        });
    // El visor de producción inyecta el motor. El modelo también se usa sin DOM.
    const rendering = options.renderer ? createDiagramRenderSession(options.renderer, options.layoutEngine) : null;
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

    if (config.initialSourceCode !== "") {
        requirePort(store, "localDiagramPreview", ["setSource"]).setSource(config.initialSourceCode);
    }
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
        config,
        diagramService,
        generateDiagramUseCase,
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
