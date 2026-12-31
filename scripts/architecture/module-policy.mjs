// Qué áreas del núcleo usa cada una. Agregar una significa modificar un límite de arquitectura, incluso si aún no introduce un ciclo
// entre archivos.
export const coreDependencies = {
    application: ["errors"],
    ast: ["errors"],
    "call-graph": [],
    complex: ["ast", "call-graph", "errors", "language", "semantic", "standard-library"],
    copilot: [],
    diagram: ["ast", "errors", "language", "standard-library"],
    errors: ["standard-library"],
    icons: [],
    infrastructure: [],
    language: ["ast", "errors", "semantic", "standard-library"],
    requirements: ["language", "text"],
    runtime: [],
    semantic: ["ast", "standard-library"],
    "standard-library": [],
    testing: ["runtime"],
    text: [],
    webview: ["diagram"]
};

/** Las áreas que usan el disco u otra cosa de Node.js. */
export const hostAreas = ["copilot", "infrastructure"];

// Cada fachada puede reexportar sólo desde las áreas que le pertenecen.
export const apiEntries = {
    "src/api/shared/application.js": ["application", "errors"],
    "src/api/shared/syntax.js": ["ast"],
    "src/api/shared/standard-library.js": ["standard-library"],
    "src/api/shared/diagnostics.js": ["errors"],
    "src/api/shared/icons.js": ["icons"],
    "src/api/shared/requirements.js": ["requirements"],
    "src/api/shared/text.js": ["text"],
    "src/api/shared/visualization.js": ["diagram", "runtime"],
    "src/api/shared/webview.js": ["webview"],
    "src/api/host/language.js": ["language"],
    "src/api/host/analysis.js": ["complex"],
    "src/api/host/execution.js": ["infrastructure", "runtime"],
    "src/api/host/testing.js": ["runtime", "testing"],
    "src/api/host/visualization.js": ["diagram", "errors"],
    "src/api/host/copilot.js": ["copilot"],
    "src/api/host/requirements.js": ["requirements"]
};

export const approvedBrowserPackages = ["katex", "react", "react-dom", "svg-pan-zoom"];
