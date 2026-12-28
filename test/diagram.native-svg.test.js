import { test } from "node:test";
import assert from "node:assert/strict";
import { drawNativeSvg } from "../frontend/src/renderer/NativeSvgDrawing.js";
import { ARROW_REACH, ARROW_TIP, shortenForTip } from "../frontend/src/renderer/ArrowShape.js";
import { CONNECTION_STYLES } from "../frontend/src/config/ConnectionStyles.js";
import { createPortableTheme, exportNativeSvg } from "../frontend/src/renderer/NativeSvgExporter.js";
import { flattenColor } from "../frontend/src/themes/Color.js";
import { createDiagramScene, NODE_SHAPES } from "../frontend/src/scene/DiagramScene.js";
import { getAvailableThemes, getTheme } from "../frontend/src/themes/ThemeManager.js";
import { prepare, project } from "./fixtures/diagram-layout.js";
import { createDiagramLayout } from "../frontend/src/layout/DiagramLayout.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { createSvgDocument, flatten, mountedPieces } from "./fixtures/svg-document.js";

// El doble sólo acepta primitivas de presentación de la política del Host.
// La sonda Chromium contrasta el DOM, XMLSerializer y las medidas reales.
const document = createSvgDocument();
/** Dibujo completo con sus índices. */
function draw(input) {
    const drawing = drawNativeSvg(document, input);
    return { ...drawing, bounds: drawing.bounds, ...mountedPieces(drawing, input.scene) };
}

function prepareDrawing(source, options) {
    const input = prepare(createDiagramScene(project(source), options));
    return { ...input, layout: createDiagramLayout(input), theme: getTheme("classic").theme };
}

// El dibujo escribe centésimas de píxel.
const round = value => Math.round(value * 100) / 100;
const sample = id => diagramPerformanceCorpus.find(c => c.id === id).source;
const contents = text => text.children.map(span => span.textContent).join("");
const all = (element, name) => element.children.flatMap(c =>
    c.name === name ? [c] : all(c, name));

test("SVG nativo: todas las figuras, firmas, títulos y ramas respetan las seis configuraciones", () => {
    for (const direction of ["TB", "LR"]) {
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const input = prepareDrawing(`${sample("catalog")}\nNodo\n    clave: Entero32\n    siguiente: Puntero\nNodo.Ver()\n    retornar 1\n`, { direction, connectionStyle });
            const { scene, layout, figures } = input;
            const { nodes, edges, svgElement } = draw(input);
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
                    const { outline, bars, rules, width } = figures.byId[node.id];
                    shapes.add(node.shape);
                    assert.equal(attrs.transform, `translate(${round(box.x)} ${round(box.y)})`);
                    assert.equal(attrs.class, "node node-" + node.type);
                    assert.equal(children[0].name, outline.kind);
                    if (bars.length) {
                        assert.equal(children[1].name, "path");
                        assert.equal(children[1].attrs.d.match(/V/gu).length, 2);
                    }
                    if (rules.length) {
                        assert.equal(children[1].attrs.d, rules.map(y => `M0 ${round(y)}H${round(width)}`).join(" "));
                        // El nombre va centrado; los campos y los métodos, desde el borde izquierdo.
                        assert.deepEqual(children.at(-1).children.map(line => line.attrs["text-anchor"]), [undefined, "start", "start", "start"]);
                    }
                    if (node.type === "merge") { assert.equal(children.length, 1); }
                    else { assert.equal(contents(children.at(-1)), node.label.text.replaceAll("\n", "")); }
                }
                for (const [j, edge] of scope.edges.entries()) {
                    const { attrs } = edges.get(edge.id);
                    const path = frame.edges[j].points;
                    if (edge.label) { labels.push(edge.label.text); }
                    assert.equal(attrs.fill, "none");
                    assert.equal(attrs["marker-end"], "url(#" + marker.attrs.id + ")");
                    assert.match(attrs.d, connectionStyle === "curved" ? / C/u : / L/u);
                    assert.deepEqual(attrs.d.slice(1).split(/[ CL]+/u).map(Number), shortenForTip(path, connectionStyle === "curved" && path.length > 2)
                        .flatMap(p => [round(p.x), round(p.y)]));
                }
            }
            assert.deepEqual(shapes, new Set(Object.values(NODE_SHAPES)));
            assert.deepEqual(all(svgElement, "text").filter(n => n.attrs.class === "diagram-scope-title" ||
                ["Sí", "No"].includes(contents(n))).map(contents), labels);
        }
    }
});

test("SVG nativo: textos literales, espacios, retornos y saltos por grafema sin HTML", () => {
    const literal = "Árbol  <script> & </text> #60; %%{init: {}}%% 🔎";
    const source = `Valor()
    retornar "${literal}"

Principal()
    escribir "${"e\u0301".repeat(161)}"`;
    const input = prepareDrawing(source);
    const { nodes, svgElement } = draw(input);
    const [fn, principal] = input.scene.groups;
    const returned = nodes.get(fn.nodes.at(-1).id).children.at(-1);
    assert.equal(returned.children.length, 1);
    assert.equal(contents(returned), 'Retornar "' + literal + '"');
    const output = principal.nodes.find(n => n.type === "write");
    const text = nodes.get(output.id).children.at(-1);
    // En la raíz no tendría efecto sobre los textos.
    const texts = all(svgElement, "text");
    assert.ok(texts.length > 0 && texts.every(item => item.attrs["xml:space"] === "preserve"));
    assert.equal(text.attrs["text-anchor"], "middle");
    assert.equal(text.attrs.stroke, "none");
    assert.ok(text.children.length > 1);
    assert.equal(contents(text), output.label.text);
    const box = input.figures.byId[output.id].labelBox;
    for (const [i, span] of text.children.entries()) {
        assert.doesNotMatch(span.textContent, /^\p{Mark}/u);
        assert.equal(+span.attrs.x, round(box.x + box.width / 2));
        assert.equal(+span.attrs.y, round(box.y + input.measurements.byId[box.id].lines[i].baseline));
    }
});

test("SVG nativo: colores de cada tema sin estilos activos y recursos locales independientes", () => {
    const input = prepareDrawing("a = VERDAD");
    const ids = new Set();
    for (const { id } of getAvailableThemes()) {
        const { theme } = getTheme(id);
        const { svgElement, nodes } = draw({ ...input, theme });
        const [marker] = all(svgElement, "marker");
        ids.add(marker.attrs.id);
        // Una sola punta: toma el color de la línea, también al cambiar de estado.
        assert.equal(marker.children[0].attrs.fill, "context-stroke");
        assert.equal(svgElement.vars["--clrs-edge-theme-stroke"], theme.arrow.color);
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

test("SVG nativo: las ramas Sí y No se leen sobre su fondo en todos los temas", () => {
    const input = prepareDrawing("a = 1\nsi a == 1\n    a = 2");
    for (const { id } of getAvailableThemes()) {
        const { svgElement } = drawNativeSvg(document, { ...input, theme: getTheme(id).theme });
        const branches = all(svgElement, "g").flatMap(viewer => viewer.children).flatMap(scope => scope.children)
            .filter(g => g.attrs.class === "diagram-edge-label");
        assert.deepEqual(new Set(branches.map(g => contents(g.children[1]))), new Set(["Sí", "No"]));
        for (const { children: [background, text] } of branches) {
            const ratio = contrast(background.attrs.fill, text.attrs.fill);
            assert.ok(ratio >= 4.5, `${id}: ${ratio.toFixed(2)}`);
        }
    }
});

test("SVG nativo: repintar equivale a dibujar con ese tema y no toca la geometría", () => {
    const input = prepareDrawing(sample("catalog"));
    const drawing = drawNativeSvg(document, input);
    const colors = new Set(["fill", "stroke", "stroke-width"]);
    const geometry = node => ({
        ...node, vars: null, attrs: Object.fromEntries(Object.entries(node.attrs).filter(([key]) => !colors.has(key))),
        children: node.children.map(geometry)
    });
    const before = geometry(flatten(drawing.svgElement));
    for (const id of ["modern", "dark", "vscode", "classic"]) {
        const { theme } = getTheme(id);
        drawing.applyTheme(theme);
        assert.deepEqual(flatten(drawing.svgElement), flatten(drawNativeSvg(document, { ...input, theme }).svgElement), id);
        assert.deepEqual(geometry(flatten(drawing.svgElement)), before);
    }
    const last = flatten(drawing.svgElement);
    for (const change of [theme => { theme.nodes.write.text = "red"; }, theme => { theme.arrow.width = -1; }]) {
        const invalid = structuredClone(getTheme("dark").theme);
        change(invalid);
        assert.throws(() => drawing.applyTheme(invalid), /inválido/u);
        assert.deepEqual(flatten(drawing.svgElement), last, "Un tema inválido no deja la vista a medio pintar");
    }
});

test("la línea termina dentro de la punta y el vértice queda en el contacto", () => {
    const at = (points, t) => {
        const mix = list => list.length === 1 ? list[0] : mix(list.slice(1).map((p, i) =>
            ({ x: list[i].x + (p.x - list[i].x) * t, y: list[i].y + (p.y - list[i].y) * t })));
        return mix(points);
    };
    let checked = 0, bends = 0;
    for (const id of ["catalog", "calculator", "nested-12"]) {
        for (const connectionStyle of Object.values(CONNECTION_STYLES)) {
            for (const direction of ["TB", "LR"]) {
                const { layout } = prepareDrawing(sample(id), { direction, connectionStyle });
                for (const { id: edge, points } of layout.groups.flatMap(group => group.edges)) {
                    const curved = connectionStyle === CONNECTION_STYLES.CURVED && points.length > 2;
                    const drawn = shortenForTip(points, curved);
                    const bent = drawn.length > points.length;
                    const contact = points.at(-1), end = drawn.at(-1), before = drawn.at(bent ? -4 : -2);
                    const text = [id, connectionStyle, direction, edge].join(" ");
                    assert.ok(!bent || (curved && drawn.length === points.length + 3), text);
                    assert.ok(Math.abs(Math.hypot(contact.x - end.x, contact.y - end.y) - ARROW_REACH) < 0.02, text);
                    // La punta gira con el final de la línea: su vértice da en el contacto.
                    const size = Math.hypot(end.x - before.x, end.y - before.y);
                    const tip = { x: end.x + (end.x - before.x) / size * ARROW_REACH, y: end.y + (end.y - before.y) / size * ARROW_REACH };
                    assert.ok(size > 0.5 && Math.hypot(contact.x - tip.x, contact.y - tip.y) < 0.03, text);
                    // Y la curva sigue siendo la misma.
                    if (bent) {
                        const original = Array.from({ length: 4001 }, (_, i) => at(points.slice(-4), i / 4000));
                        for (const t of [0.25, 0.5, 0.75, 1]) {
                            const p = at(drawn.slice(-7, -3), t);
                            assert.ok(Math.min(...original.map(q => Math.hypot(p.x - q.x, p.y - q.y))) < 0.15, text);
                        }
                        bends++;
                    }
                    checked++;
                }
            }
        }
    }
    assert.ok(checked > 300 && bends > 20, `${checked} flechas, ${bends} curvas`);
});

/** Exporta con el doble del DOM y devuelve el árbol en lugar del texto. */
function exportTree(input, theme = input.theme) {
    let root;
    const source = exportNativeSvg({ ...createSvgDocument({ portable: true }), defaultView: { XMLSerializer: class {
        serializeToString(svgElement) { root = svgElement; return "<svg/>"; }
    } } }, { ...input, theme });
    assert.equal(source, '<?xml version="1.0" encoding="UTF-8"?>\n<svg/>');
    return root;
}

test("exportación nativa: conserva la geometría de la vista sin piezas interactivas", () => {
    const input = prepareDrawing(sample("catalog"));
    // Un renglón es un `tspan` en la vista y un `text` propio en el archivo.
    const pieces = root => {
        const seen = [];
        (function visit(node) {
            const own = new Set(["pointer-events", "textLength", "lengthAdjust", "xml:space"]);
            const attrs = Object.fromEntries(Object.entries(node.attrs).filter(([name]) => !own.has(name)));
            const line = node.textContent !== undefined && ["text", "tspan"].includes(node.name);
            if (line || ["rect", "polygon", "path", "circle"].includes(node.name)) {
                if (node.attrs.d === ARROW_TIP.path) { return; }
                seen.push([line ? "renglón" : node.name, line ? { x: attrs.x, y: attrs.y } : attrs, node.textContent]);
            }
            node.children.forEach(visit);
        })(root);
        return JSON.stringify(seen).replace(/diagram-[\da-f-]{36}/gu, "diagram");
    };
    const { svgElement, bounds } = drawNativeSvg(document, input);
    const file = exportTree(input);
    assert.equal(pieces(file), pieces(svgElement));
    assert.equal(all(file, "marker")[0].children[0].attrs.fill, input.theme.arrow.color);
    assert.equal(file.attrs.viewBox, [bounds.x, bounds.y, bounds.width, bounds.height].join(" "));
    for (const name of ["width", "height", "font-family", "font-size", "font-weight", "text-rendering"]) {
        assert.equal(file.attrs[name], svgElement.attrs[name], name);
    }
    assert.doesNotMatch(JSON.stringify(flatten(file)), /pointer-events|tabindex|"style"/u);
    // Una sola vez cada texto, con el ancho que se midió para él.
    const lines = all(file, "text");
    const measured = Object.values(input.measurements.byId).flatMap(box => box.lines);
    assert.ok(lines.length > 0 && lines.every(line => line.attrs.lengthAdjust === "spacingAndGlyphs" &&
        measured.some(({ text, advance }) => text === line.textContent && String(round(advance)) === line.attrs.textLength)));
    assert.equal(all(svgElement, "text").some(line => "textLength" in line.attrs), false);
});

test("exportación nativa: un color translúcido se guarda opaco, como se ve sobre el lienzo", () => {
    const theme = structuredClone(getTheme("dark").theme);
    theme.canvas.background = "#000000";
    theme.subgraph.fill = "#ffffff80";
    theme.nodes.process.fill = "#ff000080";
    theme.nodes.process.text = "#ffffff80";
    const colors = root => JSON.stringify(flatten(root)).match(/(?<=")#[\da-f]+(?=")/giu);
    const framed = prepareDrawing("Doble(n)\n    a = 1\n    retornar a");
    const simple = prepareDrawing("a = 1");
    for (const [input, surface] of [[framed, "#808080"], [simple, "#000000"]]) {
        const root = exportTree(input, theme);
        assert.ok(colors(root).every(color => color.length === 7), "Sin canal alfa");
        const process = all(root, "g").flatMap(scope => [scope, ...scope.children]).find(node => node.attrs.class === "node node-process");
        assert.equal(process.attrs.fill, flattenColor("#ff000080", surface));
        assert.equal(process.children.at(-1).attrs.fill, flattenColor("#ffffff80", process.attrs.fill));
    }
    // La vista conserva la transparencia del tema.
    assert.ok(colors(drawNativeSvg(document, { ...simple, theme }).svgElement).includes("#ff000080"));
    // Un tema opaco no cambia.
    const { theme: opaque } = getTheme("classic");
    assert.deepEqual(createPortableTheme(opaque, true).nodes, opaque.nodes);
});

test("SVG nativo: los casos grandes del corpus no pierden nodos ni aristas", () => {
    for (const id of ["linear-1000", "text-above", "functions-20", "nested-12"]) {
        const input = prepareDrawing(sample(id));
        const { svgElement, nodes, edges } = draw(input);
        const expected = input.scene.groups.flatMap(g => g.nodes);
        assert.equal(nodes.size, expected.length, id);
        assert.equal(edges.size, input.scene.groups.flatMap(g => g.edges).length, id);
        for (const node of expected) {
            if (node.label.text) { assert.equal(contents(nodes.get(node.id).children.at(-1)), node.label.text); }
        }
        assert.equal(all(svgElement, "marker").length, 1);
    }
});
