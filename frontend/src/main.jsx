import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";

import ViewBoundary from "./controls/ViewBoundary.jsx";
import { LoadingState } from "./controls/ViewState.jsx";
import "./controls.css";
import "./style.css";

/** Cada vista se descarga sólo cuando se abre. */
const VIEWS = {
    diagram: lazy(() => import("./DiagramRoot.jsx")),
    "complexity-report": lazy(() => import("./report/ComplexityReportApp.jsx")),
    requirements: lazy(() => import("./requirements/RequirementsApp.jsx"))
};

const requested =
    document.querySelector('meta[name="clrs-webview-mode"]')?.content ??
    globalThis.__CLRS_WEBVIEW_MODE__ ??
    new URLSearchParams(globalThis.location?.search ?? "").get("view");
const view = Object.hasOwn(VIEWS, requested) ? requested : "diagram";
const View = VIEWS[view];

document.documentElement.dataset.webviewMode = view;

ReactDOM.createRoot(document.getElementById("app")).render(
    <React.StrictMode>
        <ViewBoundary view={view}>
            <Suspense fallback={<LoadingState view={view} />}>
                <View />
            </Suspense>
        </ViewBoundary>
    </React.StrictMode>
);
