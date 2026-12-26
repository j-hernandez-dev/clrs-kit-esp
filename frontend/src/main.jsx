import React from "react";
import ReactDOM from "react-dom/client";

import ViewBoundary from "./controls/ViewBoundary.jsx";
import { LoadingState } from "./controls/ViewState.jsx";
import "./controls.css";
import "./style.css";

/** Cada vista se descarga sólo cuando se abre. */
const VIEWS = {
    diagram: () => import("./DiagramRoot.jsx"),
    "complexity-report": () => import("./report/ComplexityReportApp.jsx"),
    requirements: () => import("./requirements/RequirementsApp.jsx")
};

const requested =
    document.querySelector('meta[name="clrs-webview-mode"]')?.content ??
    globalThis.__CLRS_WEBVIEW_MODE__ ??
    new URLSearchParams(globalThis.location?.search ?? "").get("view");
const view = Object.hasOwn(VIEWS, requested) ? requested : "diagram";

document.documentElement.dataset.webviewMode = view;

const root = ReactDOM.createRoot(document.getElementById("app"));

function render(content) {
    root.render(
        <React.StrictMode>
            <ViewBoundary view={view}>{content}</ViewBoundary>
        </React.StrictMode>
    );
}

/** Una vista que no se pudo cargar se trata como una que falla al dibujarse. */
function FailedView({ error }) {
    throw error;
}

// `Suspense` retiene la pantalla de carga 300 ms aunque la vista ya haya llegado.
render(<LoadingState view={view} />);
VIEWS[view]().then(({ default: View }) => render(<View />), error => render(<FailedView error={error} />));
