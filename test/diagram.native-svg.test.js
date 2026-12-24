import { test } from "node:test";
import assert from "node:assert/strict";
import { SVG_NAMESPACE, isDiagramSvgAttribute, isDiagramSvgElement } from "../src/api/shared/webview.js";
import { createElkLayout } from "../frontend/src/layout/ElkLayout.js";
import { drawNativeSvg } from "../frontend/src/renderer/NativeSvgDrawing.js";
import { createDiagramScene, NODE_SHAPES } from "../frontend/src/scene/DiagramScene.js";
import { getAvailableThemes, getTheme } from "../frontend/src/themes/ThemeManager.js";
import { createReference, prepare, project } from "./fixtures/diagram-layout.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";

// El doble sólo acepta primitivas de presentación de la política del Host.
// La sonda Chromium contrasta el DOM, XMLSerializer y las medidas reales.
const document = {
    createElementNS(ns, name) {
        assert.equal(ns, SVG_NAMESPACE);
        assert.ok(isDiagramSvgElement(ns, name), name);
        return {
            name, ownerDocument: document, attrs: {}, children: [],
            setAttributeNS(namespace, key, value) {
                assert.ok(isDiagramSvgAttribute(namespace, key, value), key + "=" + value);
                this.attrs[key] = value;
            },
            setAttribute(key, value) { this.setAttributeNS(null, key, value); },
            appendChild(child) { this.children.push(child); }
        };
    }
};

function renderer(t) {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    return async (source, options) => {
        const input = prepare(createDiagramScene(project(source), options));
        const layout = await engine.layout(input);
        return { ...input, layout, theme: getTheme("classic").theme };
    };
}

const sample = id => diagramPerformanceCorpus.find(c => c.id === id).source;
const contents = text => text.children.map(span => span.textContent).join("");
const all = (element, name) => element.children.flatMap(c =>
    c.name === name ? [c] : all(c, name));

test("SVG nativo: las siete figuras, firmas, títulos y ramas respetan las seis configuraciones", async t => {
    const prepareDrawing = renderer(t);
    for (const direction of ["TB", "LR"]) {
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const input = await prepareDrawing(sample("catalog"), { direction, connectionStyle });
            const { scene, layout, figures } = input;
            const { nodes, edges, svgElement } = drawNativeSvg(document, input);
            const [marker] = all(svgElement, "marker");
            const shapes = new Set();
            const labels = [];
            assert.deepEqual([...nodes.keys()], scene.groups.flatMap(g => g.nodes.map(n => n.id)));
            assert.deepEqual([...edges.keys()], scene.groups.flatMap(g => g.edges.map(e => e.id)));
            for (const [i, scope] of scene.groups.entries()) {
                const frame = layout.groups[i];
                labels.push(scope.title.text);
                for (const [j, node] of scope.nodes.entries()) {
                    const { attrs, children } = nodes.get(node.id);
                    const box = frame.nodes[j];
                    const { outline, bars } = figures.byId[node.id];
                    shapes.add(node.shape);
                    assert.equal(attrs.transform, `translate(${box.x} ${box.y})`);
                    assert.equal(attrs.class, "node node-" + node.type);
                    assert.equal(children[0].name, outline.kind);
                    if (bars.length) {
                        assert.equal(children[1].name, "path");
                        assert.equal(children[1].attrs.d.match(/V/gu).length, 2);
                    }
                    if (node.type === "merge") { assert.equal(children.length, 1); }
                    else { assert.equal(contents(children.at(-1)), node.label.text); }
                }
                for (const [j, edge] of scope.edges.entries()) {
                    const { attrs } = edges.get(edge.id);
                    const path = frame.edges[j].points;
                    if (edge.label) { labels.push(edge.label.text); }
                    assert.equal(attrs.fill, "none");
                    assert.equal(attrs["marker-end"], "url(#" + marker.attrs.id + ")");
                    assert.match(attrs.d, connectionStyle === "curved" ? / C/u : / L/u);
                    assert.deepEqual(attrs.d.slice(1).split(/[ CL]+/u).map(Number), path.flatMap(p => [p.x, p.y]));
                }
            }
            assert.deepEqual(shapes, new Set(Object.values(NODE_SHAPES)));
            assert.deepEqual(all(svgElement, "text").filter(n => n.attrs.class === "cluster-label" ||
                ["Sí", "No"].includes(contents(n))).map(contents), labels);
        }
    }
});

test("SVG nativo: textos literales, espacios, retornos y saltos por grafema sin HTML", async t => {
    const literal = "Árbol  <script> & </text> #60; %%{init: {}}%% 🔎";
    const source = `Valor()
    retornar "${literal}"

Principal()
    escribir "${"e\u0301".repeat(161)}"`;
    const input = await renderer(t)(source);
    const { nodes, svgElement } = drawNativeSvg(document, input);
    const [fn, principal] = input.scene.groups;
    const returned = nodes.get(fn.nodes.at(-1).id).children.at(-1);
    assert.equal(returned.children.length, 1);
    assert.equal(contents(returned), 'Retornar "' + literal + '"');
    const output = principal.nodes.find(n => n.type === "write");
    const text = nodes.get(output.id).children.at(-1);
    assert.equal(svgElement.attrs["xml:space"], "preserve");
    assert.equal(text.attrs["text-anchor"], "middle");
    assert.equal(text.attrs.stroke, "none");
    assert.ok(text.children.length > 1);
    assert.equal(contents(text), output.label.text);
    const box = input.figures.byId[output.id].labelBox;
    for (const [i, span] of text.children.entries()) {
        assert.doesNotMatch(span.textContent, /^\p{Mark}/u);
        assert.equal(+span.attrs.x, box.x + box.width / 2);
        assert.equal(+span.attrs.y, box.y + input.measurements.byId[box.id].lines[i].baseline);
    }
});

test("SVG nativo: colores de cada tema sin estilos activos y recursos locales independientes", async t => {
    const input = await renderer(t)("a = VERDAD");
    const ids = new Set();
    for (const { id } of getAvailableThemes()) {
        const { theme } = getTheme(id);
        const { svgElement, nodes } = drawNativeSvg(document, { ...input, theme });
        const [marker] = all(svgElement, "marker");
        ids.add(marker.attrs.id);
        assert.equal(marker.children[0].attrs.fill, theme.arrow.color);
        const process = nodes.get(input.scene.groups[0].nodes[1].id);
        assert.equal(process.attrs.stroke, theme.nodes.process.stroke);
        assert.equal(process.attrs.fill, theme.nodes.process.fill);
        assert.equal(process.children.at(-1).attrs.fill, theme.nodes.process.text);
    }
    assert.equal(ids.size, getAvailableThemes().length);
    const theme = structuredClone(input.theme);
    theme.nodes.process.fill = "url(https://example.invalid)";
    assert.throws(() => drawNativeSvg(document, { ...input, theme }), /Color SVG/u);
});

// Contraste relativo de WCAG 2 entre dos colores hexadecimales opacos.
function contrast(...colors) {
    const [a, b] = colors.map(hex => {
        const [red, green, blue] = hex.slice(1).match(/../gu).map(pair => {
            const value = parseInt(pair, 16) / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }).sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
}

test("SVG nativo: las ramas Sí y No se leen sobre su fondo en todos los temas", async t => {
    const input = await renderer(t)("a = 1\nsi a == 1\n    a = 2");
    for (const { id } of getAvailableThemes()) {
        const { svgElement } = drawNativeSvg(document, { ...input, theme: getTheme(id).theme });
        const branches = all(svgElement, "g").flatMap(scope => scope.children)
            .filter(g => g.attrs.class === "edgeLabel");
        assert.deepEqual(new Set(branches.map(g => contents(g.children[1]))), new Set(["Sí", "No"]));
        for (const { children: [background, text] } of branches) {
            const ratio = contrast(background.attrs.fill, text.attrs.fill);
            assert.ok(ratio >= 4.5, `${id}: ${ratio.toFixed(2)}`);
        }
    }
});

test("SVG nativo: los casos grandes del corpus no pierden nodos ni aristas", async t => {
    const prepareDrawing = renderer(t);
    for (const id of ["linear-1000", "text-above", "functions-20", "nested-12"]) {
        const input = await prepareDrawing(sample(id));
        const { svgElement, nodes, edges } = drawNativeSvg(document, input);
        const expected = input.scene.groups.flatMap(g => g.nodes);
        assert.equal(nodes.size, expected.length, id);
        assert.equal(edges.size, input.scene.groups.flatMap(g => g.edges).length, id);
        for (const node of expected) {
            if (node.label.text) { assert.equal(contents(nodes.get(node.id).children.at(-1)), node.label.text); }
        }
        assert.equal(all(svgElement, "marker").length, 1);
    }
});
