// Ensayo optativo: encuadre, búsqueda y minimapa en el panel compilado.
// Ninguna de estas operaciones debe volver a dibujar el diagrama.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { DiagramService } from "../../frontend/src/services/DiagramService.js";
import { getDiagramNodes } from "../../src/api/shared/visualization.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const SOURCE = `Sumar(a, b)
    retornar a + b

Principal()
    total = 0
    limite = 0
    leer limite
    para i = 1 hasta limite
        si i > 10
            total = Sumar(total, i)
        sino
            escribir i
    mientras total > 100
        total = total - 1
    escribir "Total: ", total
    escribir "Listo"
`;
const nodes = getDiagramNodes(new DiagramService().buildFromSource(SOURCE).value.diagram);
const id = label => {
    const found = nodes.find(node => node.label === label);
    assert.ok(found, "Falta " + label);
    return found.identity.id;
};
const TOTAL = id('Salida "Total: ", total');
const near = (a, b, tolerance, message) =>
    assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a.toFixed(1)} y ${b.toFixed(1)}`);
const middle = ({ left, top, right, bottom }) => ({ x: (left + right) / 2, y: (top + bottom) / 2 });

async function exercise(panel) {
    const { driver, state, until, session } = panel;
    const results = new Map();
    const problems = [];
    const settle = () => state("panel.settle()");
    const figure = target => state(`panel.figure(${JSON.stringify(target)})`);
    const matrix = () => state("panel.matrix");
    const free = () => state("panel.free()");
    const click = async label => { await driver.click(await state(`panel.center('[aria-label="${label}"]')`)); await settle(); };
    const choose = (label, value) => state(`panel.choose(${JSON.stringify(label)}, ${JSON.stringify(value)})`);
    async function check(name, action, { draws = 0 } = {}) {
        if (values.only && !name.includes(values.only)) { return; }
        try {
            // Partir siempre del mismo encuadre: completo y sin selección.
            if (await state("Boolean(panel.form)")) { await driver.click(await state('panel.middle(panel.button("Cancelar"))')); }
            await until(async () => await state("panel.dialog()") === null, "Queda un formulario abierto.");
            if (session.getSource() !== SOURCE) { await panel.write(SOURCE, { fit: false }); }
            await choose("Buscar nodo del diagrama", "");
            await click("Ajustar diagrama completo");
            await state("panel.countDrawings()");
            results.set(name, await action() ?? true);
            assert.equal(await state("panel.drawings"), draws, "Dibujos nuevos");
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }
    async function centered(target, message = "Centrada") {
        const goal = middle(await free()), actual = middle(await figure(target));
        near(actual.x, goal.x, 2, message + " en X");
        near(actual.y, goal.y, 2, message + " en Y");
    }
    // El rectángulo del minimapa corresponde a lo que muestra el lienzo.
    async function minimapMatches() {
        const [map, view, area, box] = [await state("panel.minimap()"), await matrix(), await state('panel.rect(panel.document.querySelector(".diagram-canvas"))'),
            await state("(() => { const { x, y, width, height } = panel.svg.querySelector('.svg-pan-zoom_viewport').getBBox(); return { x, y, width, height }; })()")];
        const scale = Math.min(map.width / box.width, map.height / box.height);
        const offset = { x: (map.width - box.width * scale) / 2, y: (map.height - box.height * scale) / 2 };
        const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
        const project = (screen, origin, start, size, shift) => shift + (clamp((screen - origin) / view.zoom, start, start + size) - start) * scale;
        // El marco del dibujo añade un margen fijo de pocos píxeles.
        near(map.left, project(area.left, view.x, box.x, box.width, offset.x), 4, "Minimapa, izquierda");
        near(map.right, project(area.right, view.x, box.x, box.width, offset.x), 4, "Minimapa, derecha");
        near(map.top, project(area.top, view.y, box.y, box.height, offset.y), 4, "Minimapa, arriba");
        near(map.bottom, project(area.bottom, view.y, box.y, box.height, offset.y), 4, "Minimapa, abajo");
    }

    async function uncovered(selector) {
        const cover = await state(`panel.rect(panel.document.querySelector(${JSON.stringify(selector)}))`);
        for (const box of await state("panel.figures()")) {
            assert.ok(box.right <= cover.left || box.left >= cover.right || box.bottom <= cover.top || box.top >= cover.bottom,
                `Figura bajo ${selector}: ${JSON.stringify([box, cover])}`);
        }
    }

    await check("ajustar muestra todas las figuras fuera de las barras", async () => {
        const area = await free();
        for (const box of await state("panel.figures()")) {
            assert.ok(box.left >= area.left - 1 && box.top >= area.top - 1 && box.right <= area.right + 1 && box.bottom <= area.bottom + 1,
                `Figura tapada: ${JSON.stringify(box)} en ${JSON.stringify(area)}`);
        }
        await uncovered(".diagram-minimap");
        await minimapMatches();
    });
    await check("ajustar con problemas en el código esquiva su aviso", async () => {
        await panel.write(SOURCE.replace("    limite = 0\n", ""), { fit: false });
        await until(() => state('Boolean(panel.document.querySelector(".diagram-diagnostics"))'), "Sin aviso de problemas.");
        await click("Ajustar diagrama completo");
        await uncovered(".diagram-diagnostics");
        await uncovered(".diagram-minimap");
        // Con varios recuadros a la vez no debe acabar en una esquina.
        const [boxes, goal] = [await state("panel.figures()"), middle(await free())];
        near((Math.min(...boxes.map(box => box.left)) + Math.max(...boxes.map(box => box.right))) / 2, goal.x, 40, "Centrado en X");
    }, { draws: 1 });
    await check("ajustar con un formulario abierto usa el espacio libre", async () => {
        await driver.click(await state(`panel.point(${JSON.stringify(TOTAL)})`));
        await until(() => state("panel.dialog()"), "No se abrió el formulario.");
        await driver.evaluate("new Promise(resolve => setTimeout(resolve, 250))");
        await click("Ajustar diagrama completo");
        const area = await free();
        for (const box of await state("panel.figures()")) { assert.ok(box.right <= area.right + 1, "Figura bajo el formulario"); }
    });
    for (const label of ["total = 0", "Sumar(a, b)", "Retornar a + b", "i > 10", "Fin"]) {
        await check("centrar y ajustar " + label, async () => {
            const target = id(label);
            await choose("Buscar nodo del diagrama", label);
            await until(() => state('!panel.document.querySelector(\'[aria-label="Centrar nodo activo"]\').disabled'), "Sin nodo activo.");
            await click("Centrar nodo activo");
            await centered(target);
            const [box, area] = [await figure(target), await free()];
            assert.ok(box.right - box.left < area.right - area.left && box.bottom - box.top < area.bottom - area.top);
            assert.ok((await matrix()).zoom > 0.9, "Se acercó a la figura");
        });
    }
    await check("la búsqueda centra cada coincidencia sin cambiar el zoom", async () => {
        const [x, y] = await state('panel.center(".diagram-canvas")');
        for (let i = 0; i < 4; i++) { await driver.wheel([x, y], -120); }
        await settle();
        const { zoom } = await matrix();
        await driver.click(await state('panel.center(\'[aria-label="Buscar nodo del diagrama"]\')'));
        await driver.insertText("TOTÁL");
        const active = () => state('panel.svg.querySelector(".clrs-diagram-search-active")?.dataset.clrsIdentityId ?? null');
        const first = await until(active, "Sin coincidencias.");
        await settle();
        await centered(first, "Primera");
        const visited = [first];
        const count = Number((await state('panel.document.querySelector(".diagram-toolbar").textContent')).match(/1\/(\d+)/u)[1]);
        for (let i = 1; i <= count; i++) {
            const previous = visited.at(-1);
            await driver.press("Enter");
            visited.push(await until(async () => { const next = await active(); return next !== previous && next; }, "Enter no avanzó."));
            await settle();
            await centered(visited.at(-1), "Coincidencia " + i);
        }
        assert.equal(visited.at(-1), first, "El recorrido es circular");
        assert.equal(new Set(visited).size, count);
        // Varias pulsaciones en el mismo fotograma: cuenta la última.
        await state('(() => { const next = panel.document.querySelector(\'[aria-label="Coincidencia siguiente"]\'); next.click(); next.click(); next.click(); })()');
        await until(async () => await active() === visited[3 % count], "No llegó a la tercera.");
        await settle();
        await centered(visited[3 % count], "Tras tres pulsaciones");
        await driver.press("Enter", 8);
        await until(async () => await active() === visited[2 % count], "Mayús+Enter no retrocedió.");
        near((await matrix()).zoom, zoom, 1e-6, "Zoom");
        return visited;
    });
    await check("la rueda acerca hacia el puntero y el minimapa la sigue", async () => {
        const before = await matrix(), at = [500, 420];
        for (let i = 0; i < 5; i++) { await driver.wheel(at, -120); }
        await settle();
        const after = await matrix();
        assert.ok(after.zoom > before.zoom * 1.2);
        near((at[0] - after.x) / after.zoom, (at[0] - before.x) / before.zoom, 0.5, "Punto bajo el puntero");
        await minimapMatches();
        for (let i = 0; i < 80; i++) { await driver.wheel(at, 400); }
        await settle();
        assert.ok((await matrix()).zoom > 0, "El zoom mínimo conserva el dibujo");
    });
    await check("arrastrar desplaza el lienzo y el minimapa", async () => {
        const before = await matrix();
        const [x, y] = await state(`(() => {
            const { left, right, top, bottom } = panel.free();
            for (let x = left + 40; x < right; x += 40) {
                for (let y = top + 160; y < bottom; y += 40) {
                    const hit = panel.document.elementFromPoint(x, y);
                    if (panel.svg.contains(hit) && !hit.closest(".node, .diagram-edge")) { return [x, y]; }
                }
            }
        })()`);
        await driver.drag([x, y], [x + 90, y - 120]);
        await settle();
        const after = await matrix();
        near(after.x - before.x, 90, 1, "Arrastre en X");
        near(after.y - before.y, -120, 1, "Arrastre en Y");
        await minimapMatches();
    });
    await check("pulsar el minimapa lleva ese punto al centro", async () => {
        const [x, y] = await state('panel.center(".diagram-canvas")');
        for (let i = 0; i < 12; i++) { await driver.wheel([x, y], -120); }
        await settle();
        const box = await state('panel.rect(panel.document.querySelector(".diagram-minimap"))');
        const at = [box.left + (box.right - box.left) / 2, box.top + (box.bottom - box.top) * 0.36];
        await driver.click(at);
        await settle();
        const map = await state("panel.minimap()");
        const goal = middle(await free()), area = await state('panel.rect(panel.document.querySelector(".diagram-canvas"))');
        // El centro útil no es el del lienzo: las barras ocupan parte de él.
        const ratio = { x: (goal.x - area.left) / (area.right - area.left), y: (goal.y - area.top) / (area.bottom - area.top) };
        near(map.left + (map.right - map.left) * ratio.x, at[0] - box.left - 1, 4, "Centro en X");
        near(map.top + (map.bottom - map.top) * ratio.y, at[1] - box.top - 1, 4, "Centro en Y");
    });
    await check("redimensionar el panel conserva el punto central", async () => {
        const [x, y] = await state('panel.center(".diagram-canvas")');
        for (let i = 0; i < 4; i++) { await driver.wheel([x, y], -120); }
        await settle();
        const point = async () => { const goal = middle(await free()), view = await matrix(); return { x: (goal.x - view.x) / view.zoom, y: (goal.y - view.y) / view.zoom, zoom: view.zoom }; };
        const before = await point();
        for (const size of [[760, 640], [1300, 800], [1200, 900]]) {
            await driver.resize(...size);
            await driver.evaluate("new Promise(resolve => setTimeout(resolve, 120))");
            await settle();
            const after = await point();
            near(after.zoom, before.zoom, 1e-6, "Zoom");
            near(after.x, before.x, 3, `Centro en X a ${size}`);
            near(after.y, before.y, 3, `Centro en Y a ${size}`);
            await minimapMatches();
        }
    });
    await check("cerrar el formulario de una flecha la devuelve a su tamaño", async () => {
        const { driver } = panel;
        const first = 'panel.svg.querySelector(".diagram-edge.clrs-diagram-edge-editable")';
        const frame = 'document.querySelector("iframe").getBoundingClientRect()';
        const look = () => state(`(() => { const edge = ${first}, css = item => panel.document.defaultView.getComputedStyle(item);
            const tip = panel.svg.querySelector("marker" + edge.getAttribute("marker-end").slice(4, -1)).firstElementChild;
            return [css(edge).strokeWidth, css(tip).transform === "none", panel.document.activeElement === edge]; })()`);
        const settles = async (expected, text) => {
            let seen;
            await driver.until(async () => { seen = await look(); return String(seen) === String(expected); }, "", 2000).catch(() => {});
            assert.deepEqual(seen, expected, text);
        };
        const open = () => state('Boolean(panel.document.querySelector(".diagram-editor-presence"))');
        await state("panel.settle()");
        for (const way of ["Cancelar", "Escape"]) {
            await driver.click(await state(`(() => { const edge = ${first}, box = ${frame};
                const { x, y } = edge.getPointAtLength(edge.getTotalLength() / 2).matrixTransform(edge.getScreenCTM()); return [x + box.x, y + box.y]; })()`));
            await driver.until(open, "No se abrió el formulario.");
            await settles(["4px", false, false], "Seleccionada");
            if (way === "Escape") { await driver.press("Escape"); }
            else {
                await state("panel.settle()");
                await driver.click(await state(`(() => { const box = ${frame}, button = [...panel.document.querySelectorAll(".diagram-editor-presence button")]
                    .find(item => item.textContent.trim() === "Cancelar").getBoundingClientRect();
                    return [box.x + button.x + button.width / 2, box.y + button.y + button.height / 2]; })()`));
            }
            await driver.until(async () => !await open(), "No se cerró el formulario.");
            await driver.command("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
            // El foco vuelve a la flecha, pero sólo se señala a quien usa el teclado.
            await settles(["2px", true, true], "Tras cerrar con " + way);
        }
        await driver.press("Tab");
        await driver.press("Tab", 8);
        await settles(["4px", false, true], "Con el tabulador");
    });
    await check("ocultar y mostrar el minimapa", async () => {
        await click("Mostrar u ocultar minimapa");
        assert.equal(await state("panel.minimap()"), null);
        await click("Mostrar u ocultar minimapa");
        await minimapMatches();
    });

    // Con un dibujo nuevo, lo que el usuario miraba sigue donde estaba.
    async function keeps(action, target = TOTAL, follow = target) {
        const point = await state(`panel.point(${JSON.stringify(target)})`);
        for (let i = 0; i < 5; i++) { await driver.wheel(point, -120); }
        await settle();
        const before = { box: middle(await figure(target)), ...await matrix() };
        await state("panel.expectRender()");
        await action();
        await panel.rendered();
        await driver.evaluate("new Promise(resolve => setTimeout(resolve, 120))");
        await settle();
        const box = middle(await figure(follow));
        near((await matrix()).zoom, before.zoom, 1e-3, "Zoom");
        near(box.x, before.box.x, 3, "Posición en X");
        near(box.y, before.box.y, 3, "Posición en Y");
        await minimapMatches();
    }
    await check("un cambio en el código conserva el encuadre", () => keeps(() =>
        panel.write(SOURCE.replace("    leer limite\n", "    leer limite\n    leer otro\n    leer tercero\n"), { fit: false }),
    TOTAL, TOTAL.replace(/statement:(\d+)$/u, (match, index) => "statement:" + (Number(index) + 2))), { draws: 1 });
    await check("editar una figura conserva el encuadre", () => keeps(async () => {
        await driver.click(await state(`panel.point(${JSON.stringify(TOTAL)})`));
        await until(() => state("panel.dialog()"), "No se abrió el formulario.");
        await until(() => state('panel.edit("expressions")'), "Falta el campo.");
        await driver.insertText('"Resultado final: ", total');
        await driver.press("Tab");
        await driver.click(await until(() => state('panel.button("Aceptar") && panel.middle(panel.button("Aceptar"))'), "Sin Aceptar."));
        await until(() => session.getSource() !== SOURCE, "No se aplicó la edición.");
    }), { draws: 1 });
    await check("cambiar el estilo de conexión conserva el encuadre", async () => {
        await keeps(() => choose("Estilo de conexiones", "orthogonal"));
        await state("panel.expectRender()");
        await choose("Estilo de conexiones", "curved");
        await panel.rendered();
    }, { draws: 2 });
    await check("cambiar el tema conserva el encuadre", async () => {
        const before = await matrix();
        for (const theme of ["classic", "vscode"]) {
            await choose("Tema del diagrama", theme);
            await settle();
            assert.deepEqual(await matrix(), before, theme);
        }
    });
    await check("cambiar la orientación encuadra el dibujo nuevo", async () => {
        const point = await state(`panel.point(${JSON.stringify(TOTAL)})`);
        for (let i = 0; i < 8; i++) { await driver.wheel(point, -120); }
        await state("panel.expectRender()");
        await choose("Dirección del diagrama", "LR");
        await panel.rendered();
        await settle();
        const area = await free(), boxes = await state("panel.figures()"), first = await figure(nodes[0].identity.id);
        const [left, right] = [Math.min(...boxes.map(box => box.left)), Math.max(...boxes.map(box => box.right))];
        // A lo largo no cabe: empieza por la primera figura del programa, entera.
        assert.ok(right - left > area.right - area.left, "Cabe entero");
        assert.ok(first.left >= area.left && first.right <= area.right && first.top >= area.top && first.bottom <= area.bottom, "Primera figura fuera");
        assert.ok(left - area.left < 60 || Math.abs(middle(first).x - middle(area).x) < 2, "Hueco antes del dibujo");
        await minimapMatches();
        await state("panel.expectRender()");
        await choose("Dirección del diagrama", "TB");
        await panel.rendered();
    }, { draws: 2 });
    await check("aislar una función la encuadra y al volver se ve todo", async () => {
        await state("panel.expectRender()");
        await choose("Flujo visible", "function_Sumar");
        await panel.rendered();
        await driver.evaluate("new Promise(resolve => setTimeout(resolve, 120))");
        const area = await free(), figures = await state("panel.figures()");
        assert.equal(figures.length, 2);
        for (const box of figures) { assert.ok(box.top >= area.top && box.bottom <= area.bottom && box.left >= area.left && box.right <= area.right); }
        await state("panel.expectRender()");
        await choose("Flujo visible", "__all__");
        await panel.rendered();
    }, { draws: 2 });
    return { results, problems };
}

const outcome = await runPanels({ browser, shards: 1, source: SOURCE, exercise, size: [1200, 900] });
process.exitCode = reportPanels(outcome) ? 1 : 0;
