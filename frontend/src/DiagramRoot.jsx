import App from "./App.jsx";
import { createWebviewApplication } from "./composition/createWebviewApplication.js";
import { createNativeSvgRenderer } from "./renderer/NativeSvgRenderer.js";

const application = createWebviewApplication({ renderer: createNativeSvgRenderer() });

export default function DiagramRoot() {
    return (
        <App application={application} />
    );
}
