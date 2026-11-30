import { useSyncExternalStore } from "react";

import {
    requirePort
} from "../../../src/api/shared/application.js";

export function useDiagramModel(modelStore) {
    const store = requirePort(
        modelStore,
        "diagramModelStore",
        [
            "getState",
            "subscribe"
        ]
    );
    return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
