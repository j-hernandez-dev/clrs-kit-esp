import App from "./App.jsx";
import {
    createWebviewApplication
} from "./composition/createWebviewApplication.js";

import { createElkLayout } from "./layout/ElkLayout.js";

// Selección exclusiva al compilar: el modo de comparación no cambia el
// protocolo del Host ni carga el motor de referencia en el mismo panel.
const renderer = import.meta.env.MODE === "diagram-native"
    ? (await import("./renderer/NativeSvgRenderer.js")).createNativeSvgRenderer()
    : (await import("./renderer/MermaidRenderer.js")).createMermaidRenderer();

const application = createWebviewApplication({
    renderer,
    layoutEngine: createElkLayout()
});

export default function DiagramRoot() {
    return (
        <App application={application} />
    );
}
