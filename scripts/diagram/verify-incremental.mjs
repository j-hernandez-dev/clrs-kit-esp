// Ensayo optativo: cuánto trabajo cuesta cada operación en el panel compilado.
// Se cuentan los elementos creados o retirados y los que cambian
// de sitio. No se comparan tiempos: dependen del equipo.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { createExecutionCoveragePoint } from "../../src/runtime/ExecutionCoverageEvent.js";
import { reportPanels, runPanels } from "./panel-session.mjs";
import { diagramPerformanceCorpus } from "../../test/fixtures/diagram-performance-corpus.v1.js";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const SOURCE = `Doble(n)
    resultado = n * 2
    retornar resultado

Triple(n)
    mientras n < 0
        n = n + 1
    retornar n * 3

Principal()
    total = 0
    para i = 1 hasta 3
        si total > 10
            total = Doble(i)
        sino
            escribir total
    escribir Triple(total)
`;
const SHARDS = 2;
const STATEMENT = "node:function_Principal/body/statement:0";
const IDLE = { added: 0, removed: 0, moved: 0, blank: 0 };
const MEDIUM = diagramPerformanceCorpus.find(({ id }) => id === "linear-50").source;

async function exercise(panel, shard) {
    const { driver, state, until, session, trace, coverage } = panel;
    const results = new Map();
    const problems = [];
    let position = 0;
    const choose = (label, value) => state(`panel.choose(${JSON.stringify(label)}, ${JSON.stringify(value)})`);
    const click = async label => { await driver.click(await state(`panel.center('[aria-label="${label}"]')`)); await state("panel.settle()"); };
    const pointAt = id => state(`panel.point(${JSON.stringify(id)})`);
    const wait = ms => driver.evaluate(`new Promise(resolve => setTimeout(resolve, ${ms}))`);

    /** Trabajo de una operación, sin el tiempo. */
    async function work(action) {
        await panel.pump();
        await state("panel.settle()");
        await state("panel.countDrawings()");
        await state("panel.watchWork()");
        await action();
        await panel.updated();
        const { longest: _longest, ...seen } = await state("panel.worked()");
        return { ...seen, draws: await state("panel.drawings") };
    }
    async function edit(source) { return work(() => panel.type(source)); }
    const visual = async action => assert.deepEqual(await work(action), { ...IDLE, draws: 0 });
    const change = (from, to) => session.getSource().replace(from, to);
    // El dibujo montado, pieza por pieza, frente al archivo que se describe de cero.
    async function matchesFreshDrawing() {
        panel.saved.length = 0;
        await click("Exportar diagrama de flujo");
        await until(() => panel.saved.length > 0, "No respondió a Exportar.");
        // Sin foco ni cursor sobre el dibujo, y con los colores ya asentados.
        await driver.click([5, 5]);
        await until(() => state("!panel.svg.getAnimations({ subtree: true }).some(animation => animation.transitionProperty)"),
            "Las transiciones no terminaron.");
        const { pieces } = await state(`panel.open(${JSON.stringify(panel.saved[0])})`);
        const drawn = await state("panel.pieces(panel.svg)");
        const at = pieces.findIndex((piece, i) => piece !== drawn[i]);
        assert.ok(at < 0 && drawn.length === pieces.length, `Pieza ${at} de ${pieces.length}: ${drawn[at]} en lugar de ${pieces[at]}`);
        return pieces.length;
    }

    async function check(name, action) {
        if (values.only ? !name.includes(values.only) || shard > 0 : position++ % SHARDS !== shard) { return; }
        try {
            if (await state("Boolean(panel.form)")) { await driver.click(await state('panel.middle(panel.button("Cancelar"))')); }
            // Una revisión nueva retira la ejecución y la cobertura anteriores.
            panel.select(null);
            await edit(SOURCE + "\n");
            await edit(SOURCE);
            await choose("Buscar nodo del diagrama", "");
            await click("Ajustar diagrama completo");
            results.set(name, await action() ?? true);
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }

    await check("señalar, enfocar y seleccionar", async () => {
        const edge = await state(`[...panel.svg.querySelectorAll('[data-clrs-entity-type="edge"]')].map(element => element.dataset.clrsIdentityId).find(id => panel.point(id))`);
        for (const id of [STATEMENT, edge]) {
            const [x, y] = await pointAt(id);
            await visual(async () => { await driver.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await wait(200); });
        }
        assert.equal(await state(`panel.svg.querySelectorAll("marker").length`), 2, "Sólo la flecha señalada tiene su punta");
        await visual(async () => { for (let i = 0; i < 3; i++) { await driver.press("Tab"); } });
        for (const id of [STATEMENT, edge]) {
            await visual(async () => {
                await driver.click(await pointAt(id));
                await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
            });
            await visual(() => driver.press("Escape"));
        }
    });
    await check("reproducir una ejecución paso a paso", async () => {
        await visual(async () => {
            const { traceId } = trace.start({ sourcePath: session.filePath, documentVersion: session.version });
            for (const line of [11, 12, 13, 16]) { trace.accept(traceId, { type: "location", location: { startLine: line, startColumn: 5 } }); }
            await until(async () => (await state("panel.playback()")).active.length > 0, "Sin ejecución.");
            for (const label of ["Primer paso", "Paso siguiente", "Paso siguiente", "Último paso"]) { await state(`panel.press("${label}")`); }
            await wait(300);
        });
    });
    await check("cobertura, diagnósticos, búsqueda y cursor", async () => {
        const location = { startLine: 11, startColumn: 5, endLine: 11, endColumn: 14 };
        const { pointId, kind } = createExecutionCoveragePoint("statement", location);
        const facts = async () => Object.values(await state("panel.facts()"))[0] ?? {};
        await visual(async () => {
            coverage.publish({ sourcePath: session.filePath, documentVersion: session.version, coverage: {
                complete: true, truncated: false, eventCount: 3,
                points: [{ pointId, kind, location: { ...location, sourcePath: session.filePath }, hitCount: 3 }] } });
            await until(async () => (await facts()).coverage === "covered", "No se mostró la cobertura.");
        });
        await visual(async () => {
            panel.select(location);
            await until(async () => (await facts()).cursor, "No se señaló el cursor.");
        });
        await visual(async () => { await choose("Buscar nodo del diagrama", "total"); await wait(200); });
        // Un aviso del código llega con la revisión que lo provoca.
        const program = name => `Doble(n)\n    retornar n\n\nPrincipal()\n    ${name}(1)\n`;
        await edit(program("Doble"));
        const { draws, ...seen } = await edit(program("Dobla"));
        assert.deepEqual([seen, draws], [IDLE, 1]);
        assert.deepEqual(Object.values(await state("panel.facts()")).map(({ problems }) => problems), [1]);
    });
    await check("zoom, desplazamiento, ajuste y minimapa", async () => {
        const [x, y] = await pointAt(STATEMENT);
        await visual(async () => { for (let i = 0; i < 4; i++) { await driver.wheel([x, y], -120); } });
        await visual(() => driver.drag([620, 1300], [560, 1200]));
        await visual(async () => { await driver.click(await state("panel.center('.diagram-minimap')")); });
        await visual(() => click("Ajustar diagrama completo"));
    });
    await check("cambiar de tema sólo cambia colores", async () => {
        const fill = `panel.entity(${JSON.stringify(STATEMENT)}).getAttribute("fill")`;
        const before = await state(fill);
        for (const theme of ["dark", "modern", "vscode"]) { await visual(() => choose("Tema del diagrama", theme)); }
        await choose("Tema del diagrama", "dark");
        assert.notEqual(await state(fill), before);
        await matchesFreshDrawing();
        await choose("Tema del diagrama", "vscode");
    });
    await check("un comentario o un texto de la misma anchura no redistribuyen nada", async () => {
        assert.deepEqual(await edit("// Nota\n\n" + SOURCE), { ...IDLE, draws: 0 });
        assert.deepEqual(await edit(change("total = 0", "total = 7")), { ...IDLE, draws: 1 });
        assert.match((await state("panel.labels()")).join("\n"), /total = 7/u);
        await matchesFreshDrawing();
    });
    await check("cambiar, insertar y eliminar sólo tocan lo que cambia", async () => {
        const longer = await edit(change("total = 0", "total = 1000000000000"));
        assert.deepEqual({ ...longer, moved: 0 }, { ...IDLE, draws: 1 });
        const inserted = await edit(change("    resultado = n * 2\n", "    resultado = n * 2\n    n = 0\n"));
        assert.equal(inserted.blank, 0);
        // Una figura con su texto y su título, y dos flechas en lugar de una.
        assert.ok(inserted.added <= 14 && inserted.removed <= 4, JSON.stringify(inserted));
        await matchesFreshDrawing();
        const removed = await edit(change("    n = 0\n", ""));
        assert.equal(removed.blank, 0);
        assert.ok(removed.added <= 4 && removed.removed <= 14, JSON.stringify(removed));
        await matchesFreshDrawing();
        return { inserted: inserted.added, removed: removed.removed };
    });
    await check("aislar una función y volver no la rehace", async () => {
        const total = await state("panel.figures().length");
        const isolated = await work(() => choose("Flujo visible", "function_Triple"));
        assert.deepEqual([isolated.added, isolated.blank], [0, 0]);
        await matchesFreshDrawing();
        const all = await work(() => choose("Flujo visible", "__all__"));
        assert.deepEqual([all.removed, all.blank], [0, 0]);
        assert.equal(await state("panel.figures().length"), total);
        await matchesFreshDrawing();
    });
    await check("la orientación y el estilo conservan las figuras", async () => {
        for (const [label, other, usual] of [["Dirección del diagrama", "LR", "TB"], ["Estilo de conexiones", "orthogonal", "curved"]]) {
            for (const value of [other, usual]) {
                const changed = await work(() => choose(label, value));
                assert.deepEqual({ ...changed, moved: 0 }, { ...IDLE, draws: 1 }, label);
                assert.ok(changed.moved > 0, label);
                await matchesFreshDrawing();
            }
        }
    });
    await check("la figura enfocada y la seleccionada son las mismas tras editar otra función", async () => {
        await driver.click(await pointAt(STATEMENT));
        await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
        await driver.press("Escape");
        await until(async () => await state("panel.focused()") === STATEMENT, async () => "El foco está en " + await state("panel.focused()"));
        await state("panel.kept = panel.document.activeElement");
        await edit(change("    resultado = n * 2\n", "    n = 5\n    resultado = n * 2\n"));
        assert.equal(await state("panel.kept === panel.document.activeElement && panel.kept.isConnected"), true);
        // Con el formulario abierto y una edición encima de la misma figura.
        await driver.click(await pointAt(STATEMENT));
        await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
        await edit(change("Principal()\n", "Principal()\n    leer z\n"));
        assert.deepEqual(await state("panel.selected()"), ["node:function_Principal/body/statement:1"]);
        assert.equal(await state(`panel.entity("node:function_Principal/body/statement:1") === panel.kept`), true);
    });
    await check("escribir deprisa deja el dibujo de la última revisión", async () => {
        await edit(MEDIUM);
        await state("panel.countDrawings()");
        await state("panel.watchWork()");
        const lines = MEDIUM.split("\n");
        for (let i = 0; i < 15; i++) {
            lines.splice(10, 0, `nueva = ${i}`);
            panel.type(lines.join("\n"));
            await panel.pump();
            await wait(20);
        }
        await panel.updated();
        const { blank } = await state("panel.worked()");
        const draws = await state("panel.drawings");
        assert.equal(blank, 0);
        assert.ok(draws <= 15, `${draws} dibujos`);
        assert.equal(await state("panel.figures().length"), 65);
        await matchesFreshDrawing();
    });
    await check("editar y volver muchas veces no acumula elementos, manejadores ni memoria", async () => {
        const measure = async () => {
            await driver.command("HeapProfiler.collectGarbage", {}, 10_000);
            const { nodes, jsEventListeners } = await driver.command("Memory.getDOMCounters");
            return { nodes, listeners: jsEventListeners, bytes: (await driver.command("Runtime.getHeapUsage")).usedSize };
        };
        const cycle = async times => {
            for (let i = 0; i < times; i++) {
                await edit(change("    escribir Triple(total)\n", `    leer z\n    escribir z\n    escribir Triple(total)\n`));
                const [x, y] = await state(`panel.point([...panel.svg.querySelectorAll('[data-clrs-entity-type="edge"]')].map(element => element.dataset.clrsIdentityId).find(id => panel.point(id)))`);
                await driver.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                await choose("Flujo visible", i % 2 ? "__all__" : "function_Doble");
                await panel.updated();
                await choose("Flujo visible", "__all__");
                await edit(SOURCE);
            }
        };
        await cycle(4);
        const before = await measure();
        await cycle(16);
        const after = await measure();
        const text = JSON.stringify([before, after]);
        assert.ok(after.nodes <= before.nodes * 1.03 && after.listeners <= before.listeners * 1.03, text);
        assert.ok(after.bytes - before.bytes < 1.5 * 2 ** 20, text);
        return true;
    });
    return { results, problems };
}

const outcome = await runPanels({
    browser, shards: values.only ? 1 : SHARDS, source: SOURCE, exercise
});
process.exitCode = reportPanels(outcome) ? 1 : 0;
if (values.verbose) { for (const [name, value] of outcome.results) { console.log(`  ${name}: ${JSON.stringify(value)}`); } }
