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
    const bridge =
        options.bridge ??
        new WebviewBridge(
            options.bridgeOptions
        );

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
        dispose() {
            if (disposed) {
                return;
            }

            disposed = true;
            bridge.disconnect();
        }
    });
}
