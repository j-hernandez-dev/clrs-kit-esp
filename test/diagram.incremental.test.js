import { test } from "node:test";
import assert from "node:assert/strict";
import { createDiagramLayout } from "../frontend/src/layout/DiagramLayout.js";
import { drawNativeSvg } from "../frontend/src/renderer/NativeSvgDrawing.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { createPassCache } from "../frontend/src/scene/PassCache.js";
import { alignSequences, createSceneTracker } from "../frontend/src/scene/SceneTracker.js";
import { getTheme } from "../frontend/src/themes/ThemeManager.js";
import { prepare, project } from "./fixtures/diagram-layout.js";
import { createRandom } from "./fixtures/diagram-random-programs.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { createSvgDocument, flatten, mountedPieces } from "./fixtures/svg-document.js";

const sample = id => diagramPerformanceCorpus.find(c => c.id === id).source;
const { theme } = getTheme("classic");

const read = (source, options) => prepare(createDiagramScene(project(source), options));
const layout = input => ({ ...input, layout: createDiagramLayout(input) });
const lines = source => source.split("\n");

/** Cambia la primera línea de asignación a partir de `from`. */
function edit(source, from, change) {
    const all = lines(source);
    const at = all.findIndex((line, i) => i >= from && /^\s+\w+ = /u.test(line));
    all.splice(at, 1, ...change(all[at]));
    return all.join("\n");
}

// Cambios de una línea que dejan un programa válido o se descartan.
function mutate(source, random) {
    const all = lines(source);
    const at = random(all.length), line = all[at];
    const indent = /^\s*/u.exec(line)[0];
    switch (random(6)) {
        case 0: all.splice(at, 1); break;
        case 1: all.splice(at, 0, `${indent}nuevo = ${random(10 ** random(12))}`); break;
        case 2: all.splice(at, 0, `${indent}si nuevo == ${random(9)}`, `${indent}    escribir nuevo`); break;
        case 3: all.splice(at, 0, line); break;
        case 4: all[at] = line.replace(/\d+/u, String(random(10 ** random(12)))); break;
        default: all.push("", `Extra${random(1000)}(n)`, "    retornar n"); break;
    }
    return all.join("\n");
}

for (const [i, id] of ["calculator", "catalog", "nested-12"].entries()) {
    test(`actualizar el dibujo equivale a dibujarlo de nuevo, tras una cadena de cambios: ${id}`, () => {
        const styles = ["curved", "straight", "orthogonal"], themes = ["classic", "dark", "modern"];
        const random = createRandom(i + 1);
        let source = sample(id), options = {}, colors = "classic", updates = 0;
        const document = createSvgDocument();
        const drawing = drawNativeSvg(document, { ...layout(read(source)), theme });
        for (let step = 0; step < 30; step++) {
            const candidate = mutate(source, random);
            try { project(candidate); } catch { continue; }
            source = candidate;
            if (step % 8 === 7) { options = { direction: options.direction === "LR" ? "TB" : "LR", connectionStyle: styles[random(3)] }; }
            if (step % 5 === 4) { colors = themes[random(3)]; }
            const input = { ...layout(read(source, options)), theme: getTheme(colors).theme };
            drawing.prepare(input)();
            updates++;
            const fresh = drawNativeSvg(createSvgDocument(), input);
            assert.deepEqual(flatten(drawing.svgElement), flatten(fresh.svgElement), `${id} ${step}`);
            assert.deepEqual(drawing.bounds, fresh.bounds);
            // Los índices señalan a los mismos lugares del árbol.
            for (const kind of ["nodes", "edges"]) {
                const places = drawing => [...mountedPieces(drawing, input.scene)[kind]].map(([key, element]) => {
                    const path = [key];
                    for (let at = element; at.parentNode; at = at.parentNode) { path.push(at.parentNode.children.indexOf(at)); }
                    return path.join(" ");
                });
                assert.deepEqual(places(drawing), places(fresh));
            }
        }
        assert.ok(updates > 10, `${updates} cambios válidos`);
    });
}

test("una figura que continúa conserva su elemento; sólo se crea o retira lo que cambió", async () => {
    const original = sample("functions-20");
    const document = createSvgDocument();
    let input = { ...layout(read(original)), theme };
    const drawing = drawNativeSvg(document, input);
    const figures = () => [...mountedPieces(drawing, input.scene).nodes.values()];
    async function update(source) {
        const before = new Set(figures());
        input = { ...layout(read(source)), theme };
        const show = drawing.prepare(input);
        for (const key of Object.keys(document.writes)) { document.writes[key] = 0; }
        show();
        return { ...document.writes, kept: figures().filter(element => before.has(element)).length };
    }
    const total = figures().length;
    const none = { created: 0, attributes: 0, texts: 0, moved: 0, removed: 0, kept: total };
    assert.deepEqual(await update("// Nota\n" + original), none);
    // Con la misma caja se escribe un solo texto.
    const [first] = figures();
    const renamed = edit(original, 0, line => [line.replace(/= .*/u, "= 7")]);
    assert.deepEqual(await update(renamed), { ...none, texts: 1 });
    assert.equal(figures()[0], first);
    await update(original);
    // Una figura nueva: ella, sus textos y las dos flechas que la rodean.
    const inserted = await update(edit(original, 0, line => [line, line]));
    assert.equal(inserted.kept, total);
    assert.ok(inserted.created <= 8 && inserted.removed === 1, JSON.stringify(inserted));
    const removed = await update(original);
    assert.equal(removed.kept, total);
    assert.ok(removed.created <= 1 && removed.removed === 3, JSON.stringify(removed));
    // Aislar una función y volver a verlas todas no la rehace.
    const whole = createDiagramScene(project(original));
    for (const id of ["function_FUNCION_7", "function_PRINCIPAL"]) {
        const scene = { ...whole, groups: whole.groups.filter(group => group.id === id) };
        const find = () => scene.groups[0].nodes.map(node => drawing.findNode(node.id));
        const elements = find();
        drawing.prepare({ ...await layout(prepare(scene)), theme })();
        assert.ok(find().every((element, i) => element === elements[i]), id);
        assert.equal(mountedPieces(drawing, whole).nodes.size, elements.length);
        drawing.prepare({ ...await layout(prepare(whole)), theme })();
        assert.ok(find().every((element, i) => element === elements[i]), id);
    }
    // Cambiar el nombre de una función no rehace su cuerpo.
    const [name] = /^\w+/mu.exec(original);
    const other = await update(original.replaceAll(new RegExp(`\\b${name}\\b`, "gu"), name + "Nueva"));
    assert.equal(other.kept, total);
    assert.deepEqual([other.created, other.removed], [0, 0]);
});

test("un tema o una escena inválidos no tocan el dibujo montado", () => {
    const input = { ...layout(read("a = 1\nescribir a")), theme };
    const drawing = drawNativeSvg(createSvgDocument(), input);
    const before = flatten(drawing.svgElement);
    const broken = structuredClone(theme);
    broken.nodes.write.fill = "url(https://example.invalid)";
    assert.throws(() => drawing.prepare({ ...input, theme: broken }), /Color SVG/u);
    // Preparar no muestra nada: si llega otra revisión se descarta sin más.
    const next = { ...layout(read("a = 1\nb = 2\nescribir a")), theme };
    drawing.prepare(next);
    assert.deepEqual(flatten(drawing.svgElement), before);
    drawing.prepare(next)();
    assert.equal(mountedPieces(drawing, next.scene).nodes.size, 5);
});

test("alinear dos listas reconoce inserciones, eliminaciones y cambios entre elementos idénticos", () => {
    const align = (before, after) => alignSequences([...before], [...after],
        (a, b) => a === b, (a, b) => a.toLowerCase() === b.toLowerCase());
    assert.deepEqual(align("aaaa", "aaaaa"), [0, 1, 2, 3, -1]);
    assert.deepEqual(align("abcd", "abxcd"), [0, 1, -1, 2, 3]);
    assert.deepEqual(align("abcd", "acd"), [0, 2, 3]);
    assert.deepEqual(align("abcd", "abCd"), [0, 1, 2, 3]);
    assert.deepEqual(align("abcd", "abxd"), [0, 1, -1, 3]);
    assert.deepEqual(align("", "ab"), [-1, -1]);
    assert.deepEqual(align("ab", ""), []);
    // Ningún elemento anterior se asigna dos veces.
    const random = createRandom(9);
    for (let i = 0; i < 300; i++) {
        const word = () => Array.from({ length: random(8) }, () => "abAB"[random(4)]).join("");
        const used = align(word(), word()).filter(at => at >= 0);
        assert.equal(new Set(used).size, used.length);
    }
});

test("las claves de dos flechas entre las mismas figuras no se confunden", () => {
    const { scene } = read("si a\n    si b\n        x = 1\nescribir x");
    const [tracked] = createSceneTracker().track(scene);
    for (const keys of [tracked.nodes, tracked.edges]) { assert.equal(new Set(keys).size, keys.length); }
    const twin = structuredClone(scene);
    twin.groups[0].edges.push(structuredClone(twin.groups[0].edges[0]));
    const [{ edges }] = createSceneTracker().track(twin);
    assert.equal(new Set(edges).size, edges.length);
});

test("el presupuesto de la caché no expulsa lo que usa el dibujo en curso", () => {
    const cache = createPassCache({ maxEntries: 3, maxWeight: 10 });
    const read = key => cache.get(key);
    cache.beginPass();
    for (const key of ["a", "b", "c"]) { cache.set(key, key, 2); }
    cache.beginPass();
    assert.equal(read("a"), "a");
    cache.set("d", "d", 2);
    // "b" era la más antigua sin usar en este dibujo.
    assert.deepEqual(["b", "c", "d"].map(read), [undefined, "c", "d"]);
    // Un dibujo mayor que el presupuesto cabe entero, y se recorta después.
    cache.beginPass();
    for (let i = 0; i < 8; i++) { cache.set("n" + i, i, 5); }
    assert.equal(cache.size, 8);
    cache.beginPass();
    assert.deepEqual(Array.from({ length: 8 }, (_, i) => read("n" + i)), [0, 1, 2, 3, 4, 5, 6, 7]);
    cache.beginPass();
    cache.set("z", "z", 5);
    assert.equal(cache.size, 2);
    assert.equal(cache.weight, 10);
    cache.set("z", "otra", 1);
    assert.equal(cache.weight, 6);
    cache.clear();
    assert.deepEqual([cache.size, cache.weight, read("z")], [0, 0, undefined]);
});
