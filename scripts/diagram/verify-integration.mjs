// Ensayo optativo: diagnósticos, cobertura, cursor, fragmentos y archivos
// incluidos en el panel compilado. Lo que marca cada figura debe
// corresponder al código, y sólo un cambio visible debe volver a dibujar.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { NodeSourceResolver } from "../../src/infrastructure/sources/NodeSourceResolver.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";
import { CLRSNodeTestProcessRunner, CLRSTestExecutor, createCLRSTestSuite } from "../../src/testing/index.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const MAIN = "C:/p/main.clrs";
const SOURCE = `incluir "./lib/util.clrs"

Medir(n)
    si n > 2
        retornar Doble(n)
    retornar n

Principal()
    total = 0
    para i = 1 hasta 3
        total = total + Medir(i)
    mientras total > 100
        total = total - 1
    escribir total
`;
const FILES = {
    "C:/p/lib/util.clrs": "incluir \"./base.clrs\"\n\nDoble(x)\n    retornar Base(x) * 2\n",
    "C:/p/lib/base.clrs": "Base(x)\n    retornar x\n",
    "C:/p/roto.clrs": "escribir (\n"
};
const LINES = SOURCE.split("\n");
// La figura que corresponde a cada línea, escrita a mano.
const FIGURE_AT = {
    4: "n > 2", 5: "Retornar Doble(n)", 6: "Retornar n", 9: "total = 0", 11: "total = total + Medir(i)",
    12: "total > 100", 13: "total = total - 1", 14: "Salida total"
};
const line = number => ({ startLine: number, startColumn: LINES[number - 1].search(/\S/u) + 1, endLine: number, endColumn: LINES[number - 1].length + 1 });
const replaceLine = (number, ...text) => LINES.toSpliced(number - 1, 1, ...text).join("\n");
const insertBefore = (number, ...text) => LINES.toSpliced(number - 1, 0, ...text).join("\n");

/** Cobertura de una prueba real del programa. */
async function measureCoverage() {
    const temp = await realpath(os.tmpdir());
    const folder = await mkdtemp(path.join(temp, "clrs-coverage-"));
    try {
        const programPath = path.join(folder, "main.clrs");
        await writeFile(programPath, SOURCE.replace("./lib/util.clrs", "./util.clrs"));
        await writeFile(path.join(folder, "util.clrs"), FILES["C:/p/lib/util.clrs"]);
        await writeFile(path.join(folder, "base.clrs"), FILES["C:/p/lib/base.clrs"]);
        const sourceCode = SOURCE.replace("./lib/util.clrs", "./util.clrs");
        const { results: [result], coverage } = await new CLRSTestExecutor({
            documentAnalysisService: new DocumentAnalysisService({
                languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver: new NodeSourceResolver() }), analyzeCost: () => null
            }),
            javaScriptGenerator: new JavaScriptGenerator(), processRunner: new CLRSNodeTestProcessRunner()
        }).execute({
            suite: createCLRSTestSuite({ id: "suite:panel", name: "Panel", programPath, cases: [{
                id: "case:panel", name: "Total", input: { stdin: "" }, expectation: { stdout: "9\n" }, timeoutMs: 30_000
            }] }),
            sourceCode, sourceVersion: 1, seed: 1
        });
        assert.equal(result.status, "passed", JSON.stringify(result).slice(0, 400));
        return coverage;
    } finally {
        if (path.dirname(folder) === temp) { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); }
    }
}
const COVERAGE = await measureCoverage();
const COVERED = {
    "Medir(n)": "covered", "n > 2": "covered", "Retornar Doble(n)": "covered", "Retornar n": "covered", "Principal()": "covered",
    "total = 0": "covered", "total = total + Medir(i)": "covered", "total > 100": "partial", "total = total - 1": "uncovered", "Salida total": "covered"
};
const SHARDS = 2;

async function exercise(panel, shard) {
    const { driver, state, until, session, host } = panel;
    const results = new Map();
    const problems = [];
    let position = 0;
    const settle = () => state("panel.settle()");
    const facts = () => state("panel.facts()");
    const notice = () => state("panel.notice()");
    const click = async selector => { await driver.click(await state(`panel.center(${JSON.stringify(selector)})`)); };
    const choose = (label, value) => state(`panel.choose(${JSON.stringify(label)}, ${JSON.stringify(value)})`);
    const figures = async () => (await state("panel.labels()")).length;
    /** Espera a que lo pendiente llegue y se pinte, haya o no otro dibujo. */
    async function quiet(ms = 260) {
        const end = Date.now() + ms;
        await until(() => Date.now() >= end, "");
        await until(() => state("Boolean(panel.svg?.querySelector('.node')) && !panel.document.querySelector('.diagram-canvas').classList.contains('rendering')"), "No terminó el dibujo.");
        await settle();
    }
    async function type(source, document) { panel.type(source, document); await quiet(); }
    async function shows(read, expected, message) {
        let seen;
        await until(async () => { seen = await read(); return JSON.stringify(seen) === JSON.stringify(expected); }, "", 2500).catch(() => {});
        assert.deepEqual(seen, expected, message);
    }
    async function reset() {
        if (await state("Boolean(panel.form)")) { await driver.click(await state('panel.middle(panel.button("Cancelar"))')); }
        Object.assign(panel.services.files, FILES);
        if (host.controller.document !== session) { host.controller.openDiagram({}, session); }
        // Otra revisión: la cobertura del caso anterior deja de corresponder.
        session.edit(SOURCE);
        session.select(null);
        for (const file of Object.keys(FILES)) { panel.services.documentAnalysisService.invalidateSource(file); }
        host.controller.postInitialState(host.panel, session);
        await quiet();
        await choose("Flujo visible", "__all__");
        await quiet(60);
        assert.deepEqual([await notice(), await facts()], [null, {}], "Quedan marcas de otro caso");
    }
    async function check(name, action, { draws = 0 } = {}) {
        if (values.only ? !name.includes(values.only) || shard > 0 : position++ % SHARDS !== shard) { return; }
        try {
            await reset();
            await state("panel.countDrawings()");
            results.set(name, await action() ?? true);
            assert.equal(await state("panel.drawings"), draws, "Dibujos nuevos");
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }
    async function accept() {
        await settle();
        await driver.click(await state('panel.middle(panel.button("Aceptar"))'));
    }
    const cover = (extra = {}) => panel.coverage.publish({ sourcePath: session.filePath, documentVersion: session.version, coverage: { ...COVERAGE, ...extra } });
    const coverageOf = seen => Object.fromEntries(Object.entries(seen).filter(([, fact]) => fact.coverage).map(([name, fact]) => {
        assert.ok(fact.coverageBadge, "Sin insignia: " + name);
        return [name, fact.coverage];
    }));

    // Diagnósticos --------------------------------------------------------------------
    await check("un problema semántico marca su figura y se retira al corregirlo", async () => {
        await type(replaceLine(14, "    escribir totales + otros"));
        const seen = await facts();
        assert.deepEqual(seen, { "Salida totales + otros": { problems: 2, invalid: "true", badge: true } });
        const { role, lines } = await notice();
        assert.equal(role, "status");
        assert.equal(lines.length, 3);
        assert.match(lines[1], /«totales» no está definido/u);
        await type(SOURCE);
        assert.deepEqual([await facts(), await notice()], [{}, null]);
        return [seen, lines];
    }, { draws: 2 });
    await check("dos funciones con el mismo nombre se dibujan y se corrige desde el diagrama", async () => {
        const repeated = SOURCE.replace("Principal()", "Medir(z)\n    retornar z\n\nPrincipal()");
        await type(repeated);
        assert.match((await notice()).lines[1], /«Medir» ya fue declarada/u);
        const drawn = await state("panel.labels()");
        assert.ok(["Medir(n)", "Medir(z)"].every(label => drawn.includes(label)), drawn.join(" | "));
        // Cada declaración es una figura distinta: se cambia la segunda.
        await driver.click(await state('panel.point("node:function_Medir-2/declaration")'));
        await until(() => state("Boolean(panel.form)"), "No se abrió el formulario.");
        await state('panel.edit("identifier")');
        await driver.insertText("Copia");
        await accept();
        await until(() => session.getSource() !== repeated, "No se aplicó la edición.");
        await panel.updated();
        assert.equal(session.getSource(), repeated.replace("Medir(z)", "Copia(z)"));
        assert.equal(await notice(), null);
        await type(SOURCE);
        return drawn;
    }, { draws: 3 });
    await check("cambiar un archivo incluido actualiza los problemas sin dibujar", async () => {
        const update = async text => {
            panel.services.files["C:/p/lib/util.clrs"] = text;
            panel.services.documentAnalysisService.invalidateSource("C:/p/lib/util.clrs");
            await quiet(500);
        };
        await update("Triple(x)\n    retornar x * 3\n");
        const seen = await facts();
        assert.deepEqual(seen, { "Retornar Doble(n)": { problems: 1, invalid: "true", badge: true } });
        await update(FILES["C:/p/lib/util.clrs"]);
        assert.deepEqual([await facts(), await notice()], [{}, null]);
        return seen;
    });
    await check("un problema no se oculta al buscar, aislar o reproducir", async () => {
        await type(replaceLine(14, "    escribir totales"));
        await state("panel.countDrawings()");
        const expected = { problems: 1, invalid: "true", badge: true };
        await choose("Buscar nodo del diagrama", "totales");
        await settle();
        assert.deepEqual((await facts())["Salida totales"], expected);
        await choose("Buscar nodo del diagrama", "");
        await choose("Flujo visible", "function_Principal");
        await quiet();
        assert.deepEqual(await facts(), { "Salida totales": expected });
        await choose("Flujo visible", "function_Medir");
        await quiet();
        assert.deepEqual(await facts(), {}, "Ese problema es de otra función");
        assert.equal((await notice()).lines.length, 2, "El aviso sigue");
    }, { draws: 2 });

    // Revisiones inválidas ------------------------------------------------------------
    await check("un error de sintaxis conserva el último dibujo y marca su figura", async () => {
        const before = await figures();
        await type(replaceLine(11, "        total = total + Medir(i"));
        const { role, lines } = await notice();
        assert.deepEqual([role, lines[0]], ["alert", "No se pudo actualizar el diagrama"]);
        assert.equal(await figures(), before);
        const seen = await facts();
        assert.deepEqual(seen, { [FIGURE_AT[11]]: { problems: 1, invalid: "true", badge: true } });
        await type(SOURCE);
        assert.deepEqual([await facts(), await notice()], [{}, null]);
        return [seen, lines];
    });
    await check("un error en una línea nueva no marca otra figura", async () => {
        // El analizador lo encuentra en la instrucción siguiente: se marca esa.
        await type(insertBefore(12, "    otro = "));
        const following = await notice();
        assert.match(following.lines[1], /Línea 13/u);
        assert.deepEqual(Object.keys(await facts()), [FIGURE_AT[12]]);
        // Aquí está en la línea nueva, que todavía no tiene figura.
        await type(insertBefore(12, "    otro = )"));
        const own = await notice();
        assert.match(own.lines[1], /Línea 12/u);
        assert.deepEqual(await facts(), {}, "La línea nueva no tiene figura");
        for (const [number, label] of Object.entries(FIGURE_AT)) {
            const shifted = Number(number) + (Number(number) >= 12 ? 1 : 0);
            panel.select({ startLine: shifted, startColumn: 9, endLine: shifted, endColumn: 9 });
            await shows(facts, { [label]: { cursor: true } }, "Cursor en la línea " + shifted);
        }
        panel.select({ startLine: 12, startColumn: 5, endLine: 12, endColumn: 5 });
        await shows(facts, {}, "Cursor en la línea nueva");
        return [following, own];
    });
    await check("con código inválido no se puede editar y se explica", async () => {
        await type(insertBefore(12, "    otro = "));
        await driver.click(await state(`panel.point(${JSON.stringify("node:function_Principal/body/statement:0")})`));
        await until(() => state("panel.dialog()"), "No se abrió el formulario.");
        await until(() => state('panel.edit("expression")'), "Falta el campo.");
        await driver.insertText("7");
        await settle();
        const { canAccept, canDelete } = await state("panel.dialog()");
        assert.deepEqual([canAccept, canDelete], [false, false], "Aceptar está disponible y no hace nada");
        const notes = await state(`[...panel.form.querySelectorAll("[role=status]")].map(note => note.textContent.trim())`);
        assert.match(notes.join(), /Corrígelos para poder aplicar cambios/u);
        // Al corregirlo se puede aplicar lo que se había escrito.
        await type(SOURCE);
        assert.equal((await state("panel.dialog()")).canAccept, true);
        await accept();
        await until(() => session.getSource() === SOURCE.replace("total = 0", "total = 7"), "No se aplicó lo escrito.");
        await quiet();
        return notes;
    }, { draws: 1 });

    // Actualizar sin reconstruir ------------------------------------------------------
    await check("comentarios y líneas en blanco no redibujan y se navega a la línea nueva", async () => {
        await type(insertBefore(9, "    // Una nota", ""));
        panel.revealed.length = 0;
        await driver.click(await state(`panel.point(${JSON.stringify("node:function_Principal/body/statement:0")})`));
        await until(() => state("panel.dialog()"), "No se abrió el formulario.");
        await driver.click(await state('panel.middle(panel.button("Ir"))'));
        await until(() => panel.revealed.length > 0, "No navegó.");
        assert.deepEqual(panel.revealed.map(([file, { startLine }]) => [file, startLine]), [["main.clrs", 11]]);
        await driver.press("Escape");
        panel.select({ startLine: 16, startColumn: 5, endLine: 16, endColumn: 5 });
        await shows(facts, { "Salida total": { cursor: true } });
    });
    await check("editar después de un cambio que no se dibuja usa la revisión vigente", async () => {
        await type(insertBefore(9, "    // Una nota"));
        await driver.click(await state(`panel.point(${JSON.stringify("node:function_Principal/body/statement:0")})`));
        await until(() => state('panel.edit("expression")'), "Falta el campo.");
        await driver.insertText("7");
        await accept();
        await until(() => session.getSource().includes("total = 7"), "No se aplicó la edición.");
        assert.equal(session.getSource(), insertBefore(9, "    // Una nota").replace("total = 0", "total = 7"));
        await quiet();
        await until(async () => await state("panel.focused()") === "node:function_Principal/body/statement:0", "El foco no volvió.");
    }, { draws: 1 });

    // Cursor ---------------------------------------------------------------------------
    await check("el cursor señala la figura de su línea", async () => {
        const seen = {};
        for (const [number, label] of Object.entries(FIGURE_AT)) {
            panel.select(line(Number(number)));
            await shows(facts, { [label]: { cursor: true } }, "Línea " + number);
        }
        for (const number of [3, 8, 10]) {
            panel.select(null);
            await shows(facts, {}, "Sin cursor");
            panel.select(line(number));
            await until(async () => { seen[number] = await facts(); return Object.keys(seen[number]).length === 1; }, "Línea " + number, 1500);
        }
        panel.select(line(1));
        await shows(facts, {}, "La cabecera no tiene figura");
        return seen;
    });

    // Cobertura ------------------------------------------------------------------------
    await check("la cobertura de una prueba real llega a cada figura", async () => {
        cover();
        await quiet();
        const seen = coverageOf(await facts());
        const loops = Object.fromEntries(Object.entries(seen).filter(([name]) => !(name in COVERED)));
        assert.deepEqual({ ...seen }, { ...COVERED, ...loops });
        assert.ok(Object.keys(loops).length <= 2 && Object.values(loops).every(status => status === "covered"), JSON.stringify(loops));
        const legend = await state("panel.texts('.diagram-coverage-legend > *')");
        const { totalPoints, coveredPoints } = COVERAGE.summary;
        assert.deepEqual(legend, [`Cobertura ${Math.round(coveredPoints * 100 / totalPoints)}%`, "✓ Cubierto", "◐ Parcial", "○ No ejecutado"]
            .map(text => text.replace(/^([✓◐○]) /u, "$1")));
        await choose("Flujo visible", "function_Medir");
        await quiet();
        assert.deepEqual(coverageOf(await facts()), Object.fromEntries(Object.entries(COVERED).filter(([name]) => ["Medir(n)", "n > 2", "Retornar Doble(n)", "Retornar n"].includes(name))));
        return [seen, legend];
    }, { draws: 1 });
    await check("una cobertura incompleta no afirma que algo no se ejecutó", async () => {
        cover({ complete: false });
        await quiet();
        const seen = coverageOf(await facts());
        assert.equal(seen["total = total - 1"], "unknown");
        assert.equal((await state("panel.texts('.coverage-key.uncovered')"))[0], "?Sin evidencia");
        return seen;
    });
    await check("la cobertura pertenece a su revisión", async () => {
        cover();
        await quiet();
        await type(insertBefore(9, "    // Una nota"));
        assert.deepEqual([await facts(), await state("panel.text('.diagram-coverage-legend')")], [{}, null]);
        // Un resultado que llega tarde, de la revisión anterior.
        panel.coverage.publish({ sourcePath: session.filePath, documentVersion: session.version - 1, coverage: COVERAGE });
        await quiet();
        assert.deepEqual(await facts(), {});
        panel.coverage.publish({ sourcePath: "C:/p/lib/util.clrs", documentVersion: session.version, coverage: COVERAGE });
        await quiet();
        assert.deepEqual(await facts(), {}, "Es de otro archivo");
    });

    // Fragmentos -----------------------------------------------------------------------
    const fragment = (first, last) => panel.openDocument(MAIN, LINES.slice(first - 1, last).join("\n") + "\n",
        { wholeDocument: false, origin: { startLine: first, startColumn: 1 } });
    async function openFragment(first, last) {
        const document = fragment(first, last);
        await state("panel.expectRender()");
        host.controller.openDiagram({}, document);
        await panel.rendered();
        await quiet();
        return document;
    }
    await check("un fragmento respeta su origen en el cursor, la cobertura y la navegación", async () => {
        const document = await openFragment(3, 6);
        panel.select({ startLine: 5, startColumn: 9, endLine: 5, endColumn: 9 });
        await shows(facts, { "Retornar Doble(n)": { cursor: true } });
        panel.select(null);
        panel.coverage.publish({ sourcePath: document.filePath, documentVersion: document.version, coverage: COVERAGE });
        await quiet();
        const seen = coverageOf(await facts());
        assert.deepEqual(seen, { "Medir(n)": "covered", "n > 2": "covered", "Retornar Doble(n)": "covered", "Retornar n": "covered" });
        panel.revealed.length = 0;
        await driver.click(await state(`panel.point(${JSON.stringify("node:function_Medir/body/statement:1")})`));
        await until(() => state("panel.dialog()"), "No se abrió el formulario.");
        await driver.click(await state('panel.middle(panel.button("Ir"))'));
        await until(() => panel.revealed.length > 0, "No navegó.");
        assert.equal(panel.revealed[0][1].startLine, 6);
        assert.equal(await state("panel.text('.diagram-includes-pill, .diagram-includes-panel')"), null, "Un fragmento no tiene cabecera");
        assert.equal(await state(`panel.document.querySelector('[aria-label="Crear función"], [aria-label="Agregar función"]')?.disabled ?? null`) !== false, true);
        return seen;
    }, { draws: 1 });

    // Archivos incluidos ---------------------------------------------------------------
    const trail = () => state("panel.text('.diagram-trail')");
    await check("abrir una inclusión y volver muestra cada archivo una vez", async () => {
        const labels = () => state("panel.labels().join(' | ')");
        const seen = [];
        const main = await labels();
        if (await state("Boolean(panel.document.querySelector('.diagram-includes-pill'))")) { await click(".diagram-includes-pill"); await quiet(); }
        await state("panel.expectRender()");
        await click(".diagram-include-open");
        await panel.rendered();
        await quiet();
        seen.push([await trail(), await labels()]);
        assert.match(seen[0][0], /main\.clrs.*util\.clrs/u);
        assert.match(seen[0][1], /Retornar Base\(x\) \* 2/u);
        await state("panel.expectRender()");
        await click(".diagram-trail button");
        await panel.rendered();
        await quiet();
        assert.equal(await labels(), main);
        assert.equal(await trail(), null);
        return seen;
    }, { draws: 2 });
    await check("una inclusión con errores se informa y no muestra el dibujo del archivo anterior", async () => {
        await type(replaceLine(2, "incluir \"./roto.clrs\"", "incluir \"./falta.clrs\""));
        if (await state("Boolean(panel.document.querySelector('.diagram-includes-pill'))")) { await click(".diagram-includes-pill"); await quiet(); }
        const statuses = await state("panel.texts('.diagram-include')");
        assert.match(statuses[1], /Con errores/u);
        assert.match(statuses[2], /No existe/u);
        await state("panel.countDrawings()");
        await driver.click(await state("panel.middle([...panel.document.querySelectorAll('.diagram-include-open')][1])"));
        await until(() => host.controller.document.fileName === "roto.clrs", "No se abrió.");
        // Sin un dibujo propio, la pantalla de error ocupa su lugar hasta que se muestra otro archivo.
        await until(() => state("Boolean(panel.document.querySelector('.view-error'))"), "Sin la pantalla de error.");
        assert.match(await state("panel.text('.view-error')"), /^No se pudo abrir el diagrama de flujo.+Línea 1, columna/u);
        assert.deepEqual([await notice(), await state("panel.document.querySelectorAll('.diagram-canvas .node').length")], [null, 0]);
        host.controller.showDocument(session);
        await quiet(500);
        assert.equal(await state("Boolean(panel.document.querySelector('.view-state'))"), false);
        assert.match(await state("panel.labels().join(' | ')"), /Inicio/u);
        return statuses;
    }, { draws: 1 });
    await check("quitar, agregar y deshacer una inclusión", async () => {
        if (await state("Boolean(panel.document.querySelector('.diagram-includes-pill'))")) { await click(".diagram-includes-pill"); await quiet(); }
        await click(".diagram-include-remove");
        await until(() => !session.getSource().includes("util.clrs"), "No se quitó.");
        await quiet();
        assert.equal(Object.keys(await facts()).join(), "Retornar Doble(n)", "Falta la función incluida");
        panel.picks.push({ library: null }, "C:/p/lib/util.clrs");
        await click(".diagram-includes-header button");
        await until(() => session.getSource().includes("util.clrs"), "No se agregó.");
        await quiet();
        assert.deepEqual([await facts(), await notice()], [{}, null]);
        await type(SOURCE);
        return state("panel.texts('.diagram-include')");
    });

    // Límites --------------------------------------------------------------------------
    await check("una fuente demasiado grande avisa y se recupera", async () => {
        await type(SOURCE + "// " + "x".repeat(530_000));
        assert.match((await notice()).lines[1], /demasiado grande para dibujarlo/u);
        assert.equal(await state("panel.text('.diagram-includes-pill, .diagram-includes-panel')"), null);
        await type(SOURCE);
        assert.equal(await notice(), null);
    });
    await check("la llamada implícita a Principal sólo se consulta", async () => {
        const target = await state(`[...panel.svg.querySelectorAll(".node")].filter(node => node.textContent.includes("Principal()")).map(node => node.dataset.clrsIdentityId)`);
        const seen = [];
        for (const id of target.filter(Boolean)) {
            await driver.click(await state(`panel.point(${JSON.stringify(id)})`));
            const { kind, canAccept, canDelete } = await until(() => state("panel.dialog()"), "No se abrió el formulario.");
            seen.push([kind, canAccept, canDelete]);
            await driver.press("Escape");
            await until(async () => await state("panel.dialog()") === null, "No se cerró.");
        }
        assert.ok(seen.some(([kind, canAccept, canDelete]) => kind === "Consultar figura" && !canAccept && !canDelete), JSON.stringify(seen));
        return seen.sort();
    });
    return { results, problems };
}

const outcome = await runPanels({ browser, shards: SHARDS, source: SOURCE,
    workspace: { main: MAIN, files: FILES }, exercise, size: [1200, 1000] });
process.exitCode = reportPanels(outcome) ? 1 : 0;
