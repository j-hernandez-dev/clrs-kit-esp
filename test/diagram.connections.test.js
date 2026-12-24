import { test } from "node:test";
import assert from "node:assert/strict";
import { createConnectionPath } from "../frontend/src/layout/ConnectionPath.js";
import { createDiagramLayout } from "../frontend/src/layout/DiagramLayout.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { intersectFigureOutline } from "../frontend/src/scene/DiagramOutline.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { prepare, project } from "./fixtures/diagram-layout.js";
import { createRandomProgram } from "./fixtures/diagram-random-programs.js";

const STYLES = ["curved", "straight", "orthogonal"];
const sample = id => diagramPerformanceCorpus.find(c => c.id === id).source;
const sources = {
    lineal: "a = 1\nescribir a",
    "sin sino": "si a\n    x = 1\nescribir x",
    cadena: "si a\n    x = 1\nsino si b\n    x = 2\nsino si c\n    x = 3\nsino\n    x = 4\nescribir x",
    "cadena sin sino": "si a\n    x = 1\nsino si b\n    x = 2\nsino si c\n    x = 3\nescribir x",
    "rama ancha": 'si a\n    si b\n        escribir "Texto mucho más ancho que sus vecinos"\n    sino\n        x = 2\nsino\n    x = 3\nescribir x',
    "ciclos anidados": "para i = 1 hasta 10 paso 2\n    mientras n > 0\n        n = n - 1\nmientras t\n    t = FALSO",
    "cuatro niveles": "mientras a\n    mientras b\n        para i = 1 hasta 10\n            mientras c\n                escribir i\nescribir 1",
    "unión en ciclo": "mientras a\n    si b\n        x = 1\n    sino si c\n        x = 2\n    sino\n        x = 3",
    "ciclo en rama": "si n > 0\n    mientras a\n        si b\n            x = 1\nsino si t\n    para j = 1 hasta 10\n        escribir j\nescribir x",
    "retorno en ciclo": "F(n)\n    para i = 1 hasta n\n        si i == 1\n            retornar i\n        escribir i\n    retornar n",
    catálogo: sample("catalog"), calculadora: sample("calculator"), profundo: sample("nested-12")
};

const cubic = ([a, b, c, d], t) => {
    const s = 1 - t;
    const mix = k => s ** 3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t ** 3 * d[k];
    return { x: mix("x"), y: mix("y") };
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heading = (a, b) => ({ x: (b.x - a.x) / distance(a, b), y: (b.y - a.y) / distance(a, b) });
const dot = (a, b) => a.x * b.x + a.y * b.y;

// El trazo que se verá, no su envolvente ni sus controles.
function trace(points, curved) {
    const result = [points[0]];
    const stride = curved ? 3 : 1;
    for (let i = 0; i + stride < points.length; i += stride) {
        const piece = points.slice(i, i + stride + 1);
        const steps = Math.max(2, Math.ceil(distance(piece[0], piece.at(-1)) / 6));
        for (let k = 1; k <= steps; k++) {
            const t = k / steps;
            result.push(curved ? cubic(piece, t) : {
                x: piece[0].x + (piece[1].x - piece[0].x) * t, y: piece[0].y + (piece[1].y - piece[0].y) * t
            });
        }
    }
    return result;
}

// Profundidad bajo el contorno verdadero, no bajo el rectángulo envolvente.
function penetration(point, box, figure) {
    const local = { x: point.x - box.x, y: point.y - box.y };
    if (local.x <= 0 || local.y <= 0 || local.x >= box.width || local.y >= box.height) { return 0; }
    const center = { x: box.width / 2, y: box.height / 2 };
    const reach = distance(local, center);
    if (reach < 1e-6) { return Math.min(center.x, center.y); }
    return distance(intersectFigureOutline(figure, local.x - center.x, local.y - center.y), center) - reach;
}

function crossing(a, b, c, d) {
    const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return side(a, b, c) * side(a, b, d) < -1e-6 && side(c, d, a) * side(c, d, b) < -1e-6;
}

function bounds(points) {
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
const apart = (a, b) => a.x > b.x + b.width + 1 || b.x > a.x + a.width + 1 || a.y > b.y + b.height + 1 || b.y > a.y + a.height + 1;

/** Puntos de un trazo entre dos distancias a su punta. */
function beforeTip(points, from, to) {
    const result = [];
    let walked = 0;
    for (let i = points.length - 1; i > 0 && walked < to; i--) {
        const [a, b] = [points[i], points[i - 1]];
        const length = distance(a, b);
        for (let at = Math.max(0, Math.ceil(from - walked)); at <= Math.min(length, to - walked); at += 3) {
            result.push({ x: a.x + (b.x - a.x) * at / length, y: a.y + (b.y - a.y) * at / length });
        }
        walked += length;
    }
    return result;
}

function gap(point, points) {
    let nearest = Infinity;
    for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const span = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const t = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (span || 1)));
        nearest = Math.min(nearest, distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
    }
    return nearest;
}

function check({ scene, figures, ports }, layout) {
    const curved = scene.connectionStyle === "curved";
    for (const [index, group] of layout.groups.entries()) {
        // Pulsar la línea de una llegada a una unión elige esa flecha y no su vecina.
        // En el ortogonal las últimas bajan juntas: el círculo no da para más.
        for (const { id } of scene.groups[index].nodes.filter(node => node.type === "merge")) {
            const arriving = group.edges.filter(edge => edge.target === id).map(edge => [edge.id, trace(edge.points, curved)]);
            if (arriving.length > 5 || scene.connectionStyle === "orthogonal") { continue; }
            for (const [own, points] of arriving) {
                for (const [other, others] of arriving) {
                    assert.ok(own === other || beforeTip(points, 14, 80).every(point => gap(point, others) > 1.2), own + " se confunde con " + other);
                }
            }
        }
        const labels = group.edges.map(edge => edge.labelBox).filter(Boolean);
        const traces = group.edges.map(edge => trace(edge.points, curved));
        const areas = traces.map(bounds);
        for (const [i, edge] of group.edges.entries()) {
            assert.equal(edge.id, scene.groups[index].edges[i].id);
            const near = group.nodes.filter(node => !apart(node, areas[i]));
            for (const point of traces[i]) {
                for (const node of near) {
                    assert.ok(penetration(point, node, figures.byId[node.id]) < 0.01, edge.id + " entra en " + node.id);
                }
                for (const box of labels) {
                    assert.ok(point.x < box.x || point.x > box.x + box.width ||
                        point.y < box.y || point.y > box.y + box.height, edge.id + " tapa " + box.id);
                }
            }
            // La punta apunta hacia la figura y la salida se aleja de ella.
            const { points } = edge;
            const arrival = heading(points.at(-2), points.at(-1));
            const departure = heading(points[0], points[1]);
            assert.ok(dot(arrival, ports.byId[edge.targetPort].normal) < -0.1, "Llegada de " + edge.id);
            assert.ok(dot(departure, ports.byId[edge.sourcePort].normal) > 0.1, "Salida de " + edge.id);
            if (curved) {
                for (let j = 3; j < points.length - 1; j += 3) {
                    assert.ok(dot(heading(points[j - 1], points[j]), heading(points[j], points[j + 1])) > 0.999,
                        "Quiebre en " + edge.id);
                }
            } else {
                assert.ok(points.slice(2).every((point, j) => dot(heading(points[j], points[j + 1]), heading(points[j + 1], point)) < 1 - 1e-9),
                    "Vértice sobrante en " + edge.id);
            }
            for (let k = 0; k < i; k++) {
                if (apart(areas[i], areas[k])) { continue; }
                for (let p = 1; p < traces[i].length; p++) {
                    for (let q = 1; q < traces[k].length; q++) {
                        assert.ok(!crossing(traces[i][p - 1], traces[i][p], traces[k][q - 1], traces[k][q]),
                            edge.id + " cruza " + group.edges[k].id);
                    }
                }
            }
        }
    }
}

for (const direction of ["TB", "LR"]) {
    for (const connectionStyle of STYLES) {
        test(`trazo ${connectionStyle} ${direction}: sin invadir figuras ni rótulos, sin cruces ni quiebres`, () => {
            const failures = [];
            for (const [name, source] of Object.entries(sources)) {
                const input = prepare(createDiagramScene(project(source), { direction, connectionStyle }));
                try { check(input, createDiagramLayout(input)); }
                catch (error) { failures.push(name + ": " + error.message); }
            }
            assert.deepEqual(failures, []);
        });
    }
}

for (const [part, direction] of [[0, "TB"], [1, "LR"]]) {
    test(`programas al azar ${direction}: sin solapes, sin cruces y con cada figura después de la anterior`, () => {
        const failures = [];
        for (let seed = 1; seed <= 30; seed++) {
            const source = createRandomProgram(seed * 2 + part, 16);
            const input = prepare(createDiagramScene(project(source), { direction, connectionStyle: STYLES[seed % 3] }));
            try { check(input, createDiagramLayout(input)); }
            catch (error) { failures.push(`${seed * 2 + part}: ${error.message}\n${source}`); }
        }
        assert.deepEqual(failures.slice(0, 2), [], `${failures.length} fallos`);
    });
}

test("el estilo sólo cambia el trazo: mismas flechas, puertos, sentido y rótulos", async () => {
    const model = project(sources["unión en ciclo"]);
    const [first, ...others] = await Promise.all(STYLES.map(async connectionStyle => {
        const layout = createDiagramLayout(prepare(createDiagramScene(model, { connectionStyle })));
        return layout.groups.map(group => group.edges.map(edge => ({
            id: edge.id, source: edge.source, target: edge.target,
            sourcePort: edge.sourcePort, targetPort: edge.targetPort, label: edge.labelBox?.id
        })));
    }));
    for (const other of others) { assert.deepEqual(other, first); }
});

test("una esquina sin espacio reduce su radio y nunca rebasa los tramos vecinos", () => {
    const axis = { cross: "x", depth: "y" };
    for (const [style, points] of [["orthogonal", 3], ["straight", 4], ["curved", 10]]) {
        for (const room of [100, 6, 0, -4]) {
            const path = createConnectionPath(style, { x: 0, y: 0 }, axis);
            path.corner(0, 40, { x: 40, y: 40 }, room);
            path.line(40, 40);
            const result = path.points();
            assert.equal(result.length, room > 0 || style === "orthogonal" ? points : style === "curved" ? 7 : 3);
            assert.ok(result.every(p => p.x >= 0 && p.x <= 40 && p.y >= 0 && p.y <= 40));
            assert.deepEqual(result.at(-1), { x: 40, y: 40 });
        }
    }
});
