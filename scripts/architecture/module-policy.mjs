// Las flechas existentes del núcleo. Agregar una significa modificar un
// límite de arquitectura, incluso si aún no introduce un ciclo entre archivos.
export const coreDependencies = {
    application: ["compiler", "errors", "infrastructure"],
    ast: ["errors"],
    broker95: ["application", "ast", "errors", "semantic", "standard-library", "testing", "webview"],
    "call-graph": [],
    compiler: ["application", "ast", "complex", "errors", "infrastructure", "language", "lexer", "runtime", "semantic", "standard-library"],
    complex: ["ast", "call-graph", "errors", "language", "semantic", "standard-library"],
    copilot: [],
    diagram: ["ast", "errors", "language", "standard-library"],
    errors: ["application", "standard-library"],
    infrastructure: ["errors", "standard-library"],
    language: ["ast", "errors", "lexer", "parser", "semantic", "standard-library"],
    lexer: ["errors", "language"],
    parser: ["language", "lexer"],
    performance: [],
    runtime: [],
    semantic: ["ast", "call-graph", "errors", "language", "standard-library"],
    "standard-library": [],
    testing: ["errors", "infrastructure", "runtime", "standard-library"],
    webview: ["diagram"]
};

// Cada fachada puede reexportar sólo desde las áreas que le pertenecen.
export const apiEntries = {
    "src/api/shared/application.js": ["application", "errors"],
    "src/api/shared/language.js": ["language"],
    "src/api/shared/syntax.js": ["ast"],
    "src/api/shared/standard-library.js": ["standard-library"],
    "src/api/shared/diagnostics.js": ["errors"],
    "src/api/shared/visualization.js": ["application", "diagram", "errors", "runtime"],
    "src/api/shared/webview.js": ["webview"],
    "src/api/shared/broker95.js": ["broker95"],
    "src/api/shared/broker95-protocol.js": ["broker95"],
    "src/api/host/language.js": ["language", "semantic"],
    "src/api/host/analysis.js": ["application", "complex"],
    "src/api/host/execution.js": ["application", "compiler", "infrastructure", "performance", "runtime"],
    "src/api/host/testing.js": ["runtime", "testing"],
    "src/api/host/visualization.js": ["diagram", "errors"],
    "src/api/host/broker95.js": ["broker95"],
    "src/api/host/broker95-llm.js": ["broker95"],
    "src/api/host/copilot.js": ["copilot"]
};

export const approvedBrowserPackages = [
    "chart.js", "chevrotain", "kaplay", "katex", "mermaid", "react", "react-dom", "svg-pan-zoom"
];
