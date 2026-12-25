/** Vista de un dibujo con todo su contrato, montada entera, sobre elementos de prueba. */
export function createDiagramView({ nodes = new Map(), edges = new Map(), ...overrides } = {}) {
    const none = () => {};
    return {
        nodes, edges, svgElement: {},
        findNode(id) { return this.nodes.get(id) ?? null; },
        findEdge(id) { return this.edges.get(id) ?? null; },
        hasNode(id) { return this.nodes.has(id); },
        hasEdge(id) { return this.edges.has(id); },
        getNodeBox(id) { return this.nodes.has(id) ? { x: 0, y: 0, width: 100, height: 40 } : null; },
        getEdgeBox(id) { return this.edges.has(id) ? { x: 0, y: 0, width: 0, height: 9 } : null; },
        getFlowBox(id) { return this.getNodeBox(id); },
        getShapes: () => [], readStyles: looks => looks.map(() => ({})),
        identify: () => null, isDetailed: () => true, isWindowed: () => false, keep: none, onMounted: () => none,
        prepare: async () => none, applyTheme: none, exportSvg: () => "<svg/>", dispose: none,
        viewport: Object.fromEntries(["getSnapshot", "subscribe", "panToPoint", "setInsets", "fitAll", "fitReadable", "showNode", "showFlow", "centerNode",
            "focusNode", "captureFrame", "restoreFrame"].map(name => [name, none])),
        ...overrides
    };
}
