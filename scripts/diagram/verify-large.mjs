// Ensayo optativo: un programa de miles de figuras en el panel compilado.
// Sólo se monta lo que se ve, pero buscar, recorrer con el teclado,
// ejecutar, editar, exportar y la miniatura deben abarcar el diagrama entero.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { reportPanels, runPanels } from "./panel-session.mjs";
import { diagramStressCorpus } from "../../test/fixtures/diagram-stress-corpus.v1.js";
import { DiagramService } from "../../frontend/src/services/DiagramService.js";
import { getDiagramNodes, isEditableDiagramEntity } from "../../src/api/shared/visualization.js";
import { createCoveragePoint } from "../../src/runtime/CoveragePoint.js";
import { createTestCoverage } from "../../src/testing/index.js";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string", multiple: true }, verbose: { type: "boolean" }
} });

const SHARDS = 3;
const SOURCE = diagramStressCorpus.find(({ id }) => id === "program-3000").source;
const LINES = SOURCE.split("\n");
const readModel = source => new DiagramService().buildFromSource(source).value.diagram;
const model = readModel(SOURCE);
const nodes = getDiagramNodes(model);
const scopes = [model, ...model.subgraphs];
const interactive = node => node.location?.startLine != null || isEditableDiagramEntity(node);
// El orden del tabulador con todo montado: por ámbito, flechas y figuras. Una
// figura que no se edita, como la condición de un `para`, se nombra por su texto.
const TAB_ORDER = scopes.flatMap(scope => [
    ...scope.edges.filter(isEditableDiagramEntity), ...scope.nodes.filter(interactive)
].map(entity => entity.identity.editable ? entity.identity.id : entity.label));

async function exercise(panel, shard) {
    const { driver, state, until, session, trace, coverage, host } = panel;
    const results = new Map();
    const problems = [];
    let position = 0;
    const quote = JSON.stringify;
    const choose = (label, value) => state(`panel.choose(${quote(label)}, ${quote(value)})`);
    const click = async label => { await driver.click(await state(`panel.center('[aria-label="${label}"]')`)); await state("panel.settle()"); };
    const wait = ms => driver.evaluate(`new Promise(resolve => setTimeout(resolve, ${ms}))`);
    const mounted = () => state(`panel.svg.querySelectorAll("*").length`);
    const isMounted = id => state(`Boolean(panel.entity(${quote(id)}))`);
    const zoom = () => state("panel.matrix.zoom");
    // Volver a ver todo el programa encuadra de nuevo, a tamaño de lectura.
    const readable = async () => {
        await choose("Flujo visible", "function_Funcion1");
        await panel.updated();
        await choose("Flujo visible", "__all__");
        await panel.updated();
        await state("panel.settle()");
    };
    const search = async text => { await choose("Buscar nodo del diagrama", text); await wait(250); await state("panel.settle()"); };
    const dismiss = async () => { if (await state("Boolean(panel.form)")) { await driver.click(await state('panel.middle(panel.button("Cancelar"))')); await wait(250); } };
    const focused = () => state("(() => { const { activeElement } = panel.document; return activeElement.dataset.clrsIdentityId ?? panel.labelOf(activeElement); })()");
    /** Lleva a la vista la figura de una línea buscándola por su texto. */
    async function goTo(node) {
        await search(node.label);
        const matches = nodes.filter(({ label }) => label.toLowerCase().includes(node.label.toLowerCase()));
        for (let i = 0; i < matches.indexOf(node); i++) { await click("Coincidencia siguiente"); }
        // Centrar no cambia el zoom: de lejos hay que acercarse.
        if (await zoom() < 0.3) { await click("Centrar nodo activo"); }
        await state("panel.settle()");
        // Tras insertar algo antes, la identidad de la figura es otra.
        const found = await state(`panel.svg.querySelectorAll(".node").values().find(node => panel.labelOf(node) === ${quote(node.label)})?.dataset.clrsIdentityId`);
        assert.ok(found, "No se montó la figura buscada");
        return found;
    }
    const unique = nodes.filter(node => node.identity.editable && node.type === "process" &&
        nodes.filter(({ label }) => label.toLowerCase().includes(node.label.toLowerCase())).length === 1);
    const [early, late] = [unique[5], unique.at(-5)];

    async function check(name, action) {
        if (values.only?.every(text => !name.includes(text)) || position++ % SHARDS !== shard) { return; }
        const started = performance.now();
        try {
            await dismiss();
            panel.select(null);
            if (session.getSource() !== SOURCE) {
                panel.type(SOURCE);
                await panel.updated();
            }
            await search("");
            await readable();
            results.set(name, await action() ?? true);
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
        if (values.verbose) { console.log(`  ${shard} · ${name}: ${Math.round(performance.now() - started)} ms`); }
    }

    // La misma zona en el lienzo y en el archivo completo, que no conoce la vista.
    async function matchesExport() {
        await state("panel.bare(true)");
        await driver.click([5, 5]);
        await wait(250);
        try {
            const clip = { x: 0, y: 0, width: 1160, height: 860 };
            const canvas = await driver.shot(clip);
            await state(`(async () => {
                const { zoom, x, y } = panel.matrix;
                await panel.overlay(${quote(panel.saved[0].replace(/ textLength="[^"]*" lengthAdjust="[^"]*"/gu, ""))});
                const image = document.querySelector("#exported");
                const [left, top, width, height] = /viewBox="([^"]+)"/u.exec(${quote(panel.saved[0].slice(0, 600))})[1].split(" ").map(Number);
                Object.assign(image.style, { left: x + left * zoom + "px", top: y + top * zoom + "px", width: width * zoom + "px", height: height * zoom + "px", objectFit: "fill" });
                await image.decode();
            })()`);
            const file = await driver.shot(clip);
            await state("panel.overlay(null)");
            const { ratio, drawn } = await state(`panel.difference(${quote(canvas)}, ${quote(file)})`);
            assert.ok(drawn > 100, "Captura vacía");
            assert.ok(ratio < 0.12, `Difiere el ${(ratio * 100).toFixed(1)} % de lo dibujado`);
        } finally { await state("panel.bare(false)"); }
    }
    async function save() {
        panel.saved.length = 0;
        await click("Exportar diagrama de flujo");
        host.failures.length = 0;
        await until(() => panel.saved.length > 0 || host.failures.length > 0, "No respondió a Exportar.", 15_000);
        assert.deepEqual(host.failures.map(({ message }) => message), []);
        return panel.saved[0];
    }

    await check("al abrir sólo se monta lo que se ve, y nada falta en pantalla", async () => {
        const total = await mounted();
        assert.ok(await zoom() > 0.7, "Tamaño de lectura");
        assert.ok(total > 50 && total < 2500, `${total} elementos`);
        await save();
        await matchesExport();
        // Hasta el otro extremo, a saltos: cada parada, completa.
        for (const node of [early, late, unique[unique.length >> 1]]) {
            await goTo(node);
            await matchesExport();
            assert.ok(await mounted() < 2500, "Se acumulan elementos al moverse");
        }
        return true;
    });
    await check("el archivo exportado contiene todas las figuras y flechas", async () => {
        const svg = await save();
        assert.equal(svg.match(/class="node node-/gu).length, nodes.length);
        assert.equal(svg.match(/class="diagram-edge"/gu).length, scopes.flatMap(scope => scope.edges).length);
    });
    await check("la búsqueda abarca todo el programa y lleva a figuras no montadas", async () => {
        assert.equal(await isMounted(late.identity.id), false);
        await search("vuelta");
        const expected = nodes.filter(({ label }) => label.toLowerCase().includes("vuelta")).length;
        assert.ok(expected > 50);
        const counter = await state(`panel.document.querySelector(".diagram-toolbar-floating").textContent`);
        assert.ok(counter.includes(`1/${expected}`), "Coincidencias: " + /\d+\/\d+/u.exec(counter)?.[0]);
        const id = await goTo(late);
        assert.equal(await state(`panel.entity(${quote(id)}).dataset.clrsContour`), "search-active");
        const [area, box] = [await state("panel.free()"), await state(`panel.figure(${quote(id)})`)];
        assert.ok(Math.abs((box.left + box.right - area.left - area.right) / 2) < 3, "Centrada");
        // Las demás coincidencias están marcadas al llegar a ellas.
        await search("vuelta");
        await click("Coincidencia siguiente");
        assert.ok(await state(`panel.svg.querySelectorAll('[data-clrs-contour="search-match"]').length`) > 0);
    });
    await check("el tabulador recorre el diagrama entero, en orden y con la vista detrás", async () => {
        const id = await goTo(early);
        await search("");
        await driver.click(await state(`panel.point(${quote(id)})`));
        await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
        await driver.press("Escape");
        await until(async () => await state("panel.focused()") === id, "El foco no volvió a la figura.");
        for (const [modifiers, step] of [[0, 1], [8, -1]]) {
            let at = TAB_ORDER.indexOf(await focused());
            for (let i = 0; i < 45; i++) {
                await driver.press("Tab", modifiers);
                at += step;
                assert.equal(await focused(), TAB_ORDER[at], `Paso ${i + 1}`);
            }
            await state("panel.settle()");
            const [area, box] = [await state("panel.free()"), await state("panel.rect(panel.document.activeElement)")];
            assert.ok(box.right > area.left && box.left < area.right && box.bottom > area.top && box.top < area.bottom, "El foco quedó fuera de la vista");
        }
        assert.ok(await mounted() < 2500);
    });
    await check("la selección, el formulario y la edición sobreviven a perder de vista la figura", async () => {
        const id = await goTo(early);
        await search("");
        await driver.click(await state(`panel.point(${quote(id)})`));
        await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
        // Con el minimapa, sin tocar el formulario.
        await driver.click(await state("(() => { const { left, bottom } = panel.document.querySelector('.diagram-minimap').getBoundingClientRect(); return [left + 12, bottom - 12]; })()"));
        await state("panel.settle()");
        assert.equal(await state("panel.dialog()?.title !== undefined"), true, "El formulario sigue abierto");
        await goTo(early);
        await search("");
        assert.deepEqual(await state("panel.selected()"), [id]);
        const field = await state("Object.keys(panel.dialog().fields).at(-1)");
        await state(`panel.edit(${quote(field)})`);
        await driver.insertText("123456");
        panel.intents.length = 0;
        await driver.click(await state('panel.middle(panel.button("Aceptar"))'));
        await until(() => session.getSource() !== SOURCE, "No se aplicó la edición.");
        await panel.updated();
        assert.equal(session.getSource().split("\n")[early.location.startLine - 1].trim(), `${early.label.split(" = ")[0]} = 123456`);
        assert.equal(await isMounted(id), true);
    });
    await check("los estados de lo que no está montado aparecen al llegar", async () => {
        const target = late, line = target.location.startLine;
        const location = { startLine: line, startColumn: LINES[line - 1].search(/\S/u) + 1, endLine: line, endColumn: LINES[line - 1].length + 1 };
        await goTo(early);
        await search("");
        assert.equal(await isMounted(target.identity.id), false);
        const point = { ...createCoveragePoint("statement", location), name: null, hitCount: 3, outcomeCounts: null };
        coverage.publish({ sourcePath: session.filePath, documentVersion: session.version, coverage: createTestCoverage({ points: [point] }) });
        panel.select(location);
        await panel.pump();
        await wait(200);
        assert.equal(await isMounted(target.identity.id), false, "Señalar una línea no mueve la vista");
        await goTo(target);
        await search("");
        const seen = await state(`(() => { const { clrsCoverage, clrsContour } = panel.entity(${quote(target.identity.id)}).dataset;
            return [clrsCoverage, clrsContour, Boolean(panel.entity(${quote(target.identity.id)}).querySelector('[data-state="coverage-covered"]'))]; })()`);
        assert.deepEqual(seen, ["covered", "location", true]);
    });
    await check("una ejecución se sigue de principio a fin y deja su recorrido", async () => {
        const { traceId } = trace.start({ sourcePath: session.filePath, documentVersion: session.version });
        const statements = nodes.filter(node => node.type === "process" && node.identity.editable);
        // A saltos por todo el programa: cada paso está lejos del anterior.
        const visited = Array.from({ length: 24 }, (_, i) => statements[Math.floor(i * (statements.length - 1) / 23)]);
        for (const { location } of visited) { trace.accept(traceId, { type: "location", location: { startLine: location.startLine, startColumn: location.startColumn } }); }
        await until(async () => /24\/24|25\/25/u.test((await state("panel.playback()")).counter), async () => "Sin traza: " + (await state("panel.playback()")).counter);
        await state(`panel.press("Primer paso")`);
        let seen = 0;
        for (let i = 0; i < 24; i++) {
            await state(`panel.press("Paso siguiente")`);
            const active = (await state("panel.playback()")).active;
            if (!active.length) { continue; }
            assert.equal(active.length, 1, "Una sola figura activa");
            const [area, box] = [await state("panel.free()"), await state("panel.activeFigure()")];
            assert.ok(Math.abs((box.top + box.bottom - area.top - area.bottom) / 2) < 3, "Paso activo centrado");
            seen++;
        }
        assert.ok(seen >= 23, `${seen} pasos vistos`);
        // La primera quedó atrás, sin montar. Al volver conserva su marca.
        await search(visited[1].label);
        await search("");
        const contour = await state(`panel.svg.querySelector('[data-clrs-contour="execution-visited"], [data-clrs-contour="execution-active"]') !== null`);
        assert.equal(contour, true);
        trace.cancel(traceId);
    });
    await check("la miniatura muestra todas las funciones", async () => {
        const blanks = await state(`(async () => {
            const canvas = panel.document.querySelector(".diagram-minimap canvas"), context = canvas.getContext("2d");
            const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
            const rows = 12, columns = 12; let blank = 0;
            for (let r = 0; r < rows; r++) { for (let c = 0; c < columns; c++) {
                let painted = false;
                for (let y = Math.floor(r * height / rows); y < (r + 1) * height / rows && !painted; y++) { for (let x = Math.floor(c * width / columns); x < (c + 1) * width / columns; x++) { if (data[4 * (Math.floor(y) * width + x) + 3] > 0) { painted = true; break; } } }
                if (!painted) { blank++; }
            } }
            return blank;
        })()`);
        assert.ok(blanks < 144 * 0.6, `${blanks} de 144 zonas vacías`);
        return true;
    });
    await check("de lejos están todas las figuras, sin textos, y se pueden pulsar", async () => {
        await click("Ajustar diagrama completo");
        await wait(200);
        assert.ok(await zoom() < 0.1);
        assert.equal(await state(`panel.svg.querySelectorAll(".node").length`), nodes.length);
        assert.ok(await state(`panel.svg.querySelectorAll(".node > text").length`) <= 3, "Textos ilegibles");
        const point = await state(`(() => { for (const node of panel.svg.querySelectorAll(".node-process")) { const { x, y, width, height } = node.getBoundingClientRect(); const at = [x + width / 2, y + height / 2]; if (panel.document.elementFromPoint(...at)?.closest(".node") === node) { return at; } } })()`);
        await driver.click(point);
        await until(() => state("Boolean(panel.form)"), "Pulsar una figura de lejos no la selecciona.");
        await dismiss();
        // Al acercarse vuelven los textos, y sólo queda lo que rodea a la figura.
        const id = await goTo(early);
        await search("");
        assert.equal(await state(`panel.entity(${quote(id)}).querySelector("text").textContent`), early.label);
        assert.ok(await mounted() < 2500);
    });
    await check("editar en un programa grande conserva lo que se mira", async () => {
        const id = await goTo(early);
        await search("");
        const before = await state(`panel.figure(${quote(id)})`);
        await state("panel.kept = panel.entity(" + quote(id) + ")");
        // Una línea nueva al principio renumera todas las figuras siguientes.
        const at = LINES.findIndex(line => /^ {4}total = /u.test(line));
        panel.type(LINES.toSpliced(at, 0, "    nueva = 1").join("\n"));
        await panel.updated();
        await state("panel.settle()");
        assert.equal(await state("panel.kept.isConnected"), true);
        const now = await state("panel.rect(panel.kept.querySelector(':scope > rect'))");
        assert.ok(Math.abs(now.left - before.left) < 2 && Math.abs(now.top - before.top) < 2, "La figura cambió de sitio en pantalla");
    });
    await check("recorrer y editar repetidamente no acumula elementos ni memoria", async () => {
        const measure = async () => {
            await driver.command("HeapProfiler.collectGarbage", {}, 15_000);
            const { nodes: count, jsEventListeners } = await driver.command("Memory.getDOMCounters");
            return { count, listeners: jsEventListeners, bytes: (await driver.command("Runtime.getHeapUsage")).usedSize };
        };
        const cycle = async times => {
            for (let i = 0; i < times; i++) {
                await goTo(i % 2 ? early : late);
                await search("");
                panel.type(LINES.toSpliced(3, 0, `    total = ${i}`).join("\n"));
                await panel.updated();
            }
            await click("Ajustar diagrama completo");
            await goTo(early);
            await search("");
            panel.type(SOURCE);
            await panel.updated();
        };
        await cycle(3);
        const before = await measure();
        await cycle(8);
        const after = await measure();
        const text = quote([before, after]);
        assert.ok(after.count <= before.count * 1.1 && after.listeners <= before.listeners * 1.05, text);
        assert.ok(after.bytes - before.bytes < 6 * 2 ** 20, text);
        return true;
    });
    // Un encuadre inicial en un hueco entre funciones parecería un panel vacío.
    const seesFigures = () => state(`(() => { const area = panel.free();
        return panel.figures().filter(box => box.right > area.left && box.left < area.right && box.bottom > area.top && box.top < area.bottom).length; })()`);
    await check("las formas extremas se abren por el principio del programa", async () => {
        const seen = {};
        for (const id of ["branches-200", "nested-60", "linear-10000", "program-10000", "single-5000"]) {
            const { source } = diagramStressCorpus.find(item => item.id === id);
            const all = getDiagramNodes(readModel(source));
            // Otro documento: sin nada que continuar del anterior.
            panel.type("inicio = 1");
            await panel.updated();
            await click("Ajustar diagrama completo");
            const started = performance.now();
            panel.type(source);
            await panel.updated();
            seen[id] = Math.round(performance.now() - started);
            await choose("Dirección del diagrama", "LR");
            await panel.updated();
            await choose("Dirección del diagrama", "TB");
            await panel.updated();
            await state("panel.settle()");
            assert.ok(await seesFigures() > 0, id + ": no se ve ninguna figura");
            assert.ok((await state("panel.labels()")).includes(all[0].label), id + ": no empieza por su primera figura");
            assert.ok(await mounted() < 4000, id + ": elementos");
        }
        if (values.verbose) { console.log("  ms desde la edición, con la espera del Host:", seen); }
    });
    await check("escribir deprisa en un programa grande dibuja sólo al parar", async () => {
        await state("panel.countDrawings()");
        const at = LINES.findIndex(line => /^ {4}total = /u.test(line));
        // Sin consultar al navegador entre teclas: con el equipo ocupado, esa ida
        // y vuelta supera la espera del Host y parecería que se dejó de escribir.
        const models = () => panel.host.posted.filter(message => message.type === "diagram-model").length;
        const before = models();
        // Con el equipo ocupado, una espera de 30 ms puede durar lo que la del
        // Host: entonces sí se dejó de escribir, y enviar es lo correcto.
        let pauses = 0;
        for (let i = 0; i < 25; i++) {
            const typed = performance.now();
            panel.type(LINES.toSpliced(at, 1, `    total = ${i + 1000}`).join("\n"));
            await wait(30);
            if (performance.now() - typed > 180) { pauses += 1; }
        }
        assert.ok(models() - before <= pauses, `Envió ${models() - before} revisiones mientras se escribía, con ${pauses} pausas`);
        await panel.updated();
        assert.ok(models() > before, "No envió la revisión al parar");
        assert.ok(await state("panel.drawings") <= pauses + 1, "Dibujos al parar");
        assert.ok((await state("panel.labels()")).includes("total = 1024"), "Falta la última revisión");
    });
    await check("cambiar muchas veces de documento no mezcla ni acumula dibujos", async () => {
        const files = { "C:/p/uno.clrs": "uno = 1\nescribir uno\n", "C:/p/grande.clrs": SOURCE, "C:/p/dos.clrs": "dos = 2\nescribir dos\n" };
        const documents = Object.entries(files).map(([name, text]) => panel.openDocument(name, text));
        const first = [/uno = 1/u, /Funcion0/u, /dos = 2/u];
        let steady = 0;
        for (let i = 0; i < 12; i++) {
            host.controller.showDocument(documents[i % 3]);
            await panel.updated();
            await state("panel.settle()");
            const labels = (await state("panel.labels()")).join("\n");
            assert.match(labels, first[i % 3], `Cambio ${i + 1}`);
            for (const [j, other] of first.entries()) { if (j !== i % 3) { assert.doesNotMatch(labels, other, `Cambio ${i + 1}`); } }
            if (i % 3 === 1) {
                const count = await mounted();
                steady ||= count;
                assert.ok(count <= steady * 1.2, `${count} elementos, antes ${steady}`);
            }
        }
        host.controller.showDocument(session);
        await panel.updated();
    });
    await check("una ejecución de 10 000 pasos se sigue sin perder ninguno", async () => {
        const statements = nodes.filter(node => node.type === "process" && node.identity.editable);
        const { traceId } = trace.start({ sourcePath: session.filePath, documentVersion: session.version, maxSteps: 10_000 });
        const before = await mounted();
        for (let i = 0; i < 9000; i++) {
            const { startLine, startColumn } = statements[i % 40].location;
            trace.accept(traceId, { type: "location", location: { startLine, startColumn } });
            if (i % 150 === 149) {
                await panel.pump();
                await wait(8);
            }
        }
        const last = async () => Number(/(\d+)\/(\d+)/u.exec((await state("panel.playback()")).counter)?.[2]);
        await until(async () => await last() >= 9000, async () => "Pasos recibidos: " + await last());
        for (const [label, expected] of [["Primer paso", 1], ["Paso siguiente", 2], ["Último paso", await last()]]) {
            await state(`panel.press("${label}")`);
            assert.equal(Number(/(\d+)\//u.exec((await state("panel.playback()")).counter)[1]), expected, label);
        }
        assert.ok(await mounted() < before + 1500);
        trace.cancel(traceId);
    });
    await check("abrir y cerrar la vista repetidamente vuelve siempre al mismo dibujo", async () => {
        const seen = [];
        for (let i = 0; i < 6; i++) {
            await panel.reopen();
            await state("panel.settle()");
            assert.ok(await seesFigures() > 0, `Apertura ${i + 1}: no se ve ninguna figura`);
            seen.push([await mounted(), (await zoom()).toFixed(3), (await state("panel.labels()")).length]);
        }
        for (const item of seen.slice(1)) { assert.deepEqual(item, seen[1]); }
        await driver.command("HeapProfiler.collectGarbage", {}, 15_000);
        const { documents } = await driver.command("Memory.getDOMCounters");
        assert.ok(documents <= 6, `${documents} documentos vivos`);
    });
    await check("si el dibujo falla se explica y se puede reintentar", async () => {
        // Sin contexto 2D no se pueden medir los textos.
        await state(`(() => { const { prototype } = frames[0].HTMLCanvasElement; panel.context = prototype.getContext; prototype.getContext = () => null; })()`);
        await state(`panel.document.documentElement.style.setProperty("--vscode-editor-font-size", "19px")`);
        await until(() => state(`Boolean(panel.document.querySelector(".diagram-canvas-container .view-error"))`), "Sin aviso del fallo.");
        assert.equal(await state(`panel.document.querySelector(".diagram-canvas-container .view-error").getAttribute("role")`), "alert");
        assert.equal(await state("panel.svg"), null, "No queda un dibujo que ya no corresponde");
        await state("frames[0].HTMLCanvasElement.prototype.getContext = panel.context, 1");
        await driver.click(await state("panel.center('.diagram-canvas-container .view-error button')"));
        await until(async () => await state(`!panel.document.querySelector(".diagram-canvas-container .view-error") && !panel.busy && panel.figures().length > 0`), "No se recuperó.");
        await state(`panel.document.documentElement.style.removeProperty("--vscode-editor-font-size")`);
        await panel.updated();
    });
    return { results, problems };
}

const outcome = await runPanels({
    browser, shards: SHARDS, source: SOURCE, exercise, size: [1200, 900]
});
process.exitCode = reportPanels(outcome) ? 1 : 0;
