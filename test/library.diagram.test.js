import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { build } from "esbuild";

import { VSCodeDiagramHost } from "../extension/adapters/VSCodeDiagramHost.js";
import { describeCall, getCallSuggestions, listCallableFunctions } from "../frontend/src/editor/DiagramCallCatalog.js";
import { createIncludesPanelState, describeInclude, receiveIncludes } from "../frontend/src/includes/DiagramIncludesModel.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { GuiFunctionName, LIBRARY_MODULE_NAMES, libraryModuleOf, StandardFunctionName } from "../src/standard-library/LibraryNames.js";
import { LIBRARY_MODULE_HELP } from "../src/standard-library/StandardLibraryHelpCatalog.js";
import { createController, createServices, createSession } from "./support/DiagramHostHarness.js";

/**
 * Las bibliotecas en el diagrama: el panel «Inclusiones» las muestra, las
 * agrega y las quita, y el formulario de llamadas solo propone las funciones
 * que el documento puede usar.
 */

const MAIN = "C:/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const TST = "incluir \"clrs.lib.tst\"\n";
const MEM = "incluir \"clrs.lib.mem\"\n";
const [STANDARD, GRAPHICS, TESTING, MEMORY] = LIBRARY_MODULE_NAMES;

const project = (text, files = {}, options = {}) =>
    new DiagramDocumentProjection(createServices(files)).read(createSession(MAIN, text, options)).includes;
const states = ({ includes }) => includes.map(item => [item.path, item.library, item.status]);

// Proyección ----------------------------------------------------------------------------

test("una biblioteca aparece entre las inclusiones, correcta y sin archivo", () => {
    const projection = project(`${STD}incluir "./util.clrs"\nescribir Longitud([1])\n`, { "C:/p/util.clrs": "" });

    assert.deepEqual(states(projection), [[STANDARD, true, "ok"], ["./util.clrs", false, "ok"]]);
    assert.equal(projection.includes[0].name, STANDARD);
    // Tampoco depende de guardar el documento ni de que esté bien escrito.
    assert.deepEqual(states(project(STD, {}, { isUntitled: true })), [[STANDARD, true, "ok"]]);
    assert.deepEqual(states(project(`${STD}incluir "./util.clrs"\nsi x >\n`, { "C:/p/util.clrs": "" })), [
        [STANDARD, true, "ok"], ["./util.clrs", false, "unchecked"]
    ]);
});

test("una biblioteca que no existe o que se repite tiene su error", () => {
    const { includes } = project(`${STD}incluir "clrs.lib.nada"\n${STD}`);

    assert.deepEqual(includes.map(item => [item.library, item.status]), [[true, "ok"], [true, "missing"], [true, "error"]]);
    assert.match(includes[1].message, /clrs\.lib\.nada/u);
    // Con errores de sintaxis solo se afirma lo que no depende del análisis.
    assert.deepEqual(
        project(`${STD}incluir "clrs.lib.nada"\n${STD}si x >\n`).includes.map(item => item.status),
        ["ok", "unchecked", "unchecked"]
    );
});

test("el documento usa las bibliotecas propias y las que llegan de otros archivos", () => {
    const files = { "C:/p/a.clrs": "incluir \"./b.clrs\"\n", "C:/p/b.clrs": GUI };

    assert.deepEqual(project("escribir 1").libraries, []);
    assert.deepEqual(project(STD).libraries, [STANDARD]);
    assert.deepEqual(project(`incluir "./a.clrs"\n`, files).libraries, [GRAPHICS]);
    assert.deepEqual(project(`incluir "./a.clrs"\n${STD}`, files).libraries, [STANDARD, GRAPHICS]);
    assert.deepEqual(project(STD, {}, { isUntitled: true }).libraries, [STANDARD]);
});

// Controlador -----------------------------------------------------------------------------

/** Panel cuyo selector elige, en orden, lo que indica `choices`. */
async function createPicker(text, choices, { files = {}, options = {}, pickIncludeFile = () => assert.fail("No se pidió un archivo.") } = {}) {
    const offered = [];
    const session = createSession(MAIN, text, options);
    const context = createController(session, createServices(files), {
        host: {
            async pickIncludeKind(_, libraries) {
                offered.push(libraries);
                const choice = choices.shift();
                return typeof choice === "function" ? choice(context) : choice;
            },
            pickIncludeFile
        }
    });

    await context.send({ type: "webview-ready" });

    return {
        ...context, session, offered,
        add: () => context.send({ type: "include-add", documentVersion: session.version })
    };
}

test("se puede agregar una biblioteca, también en un documento sin guardar", async () => {
    for (const options of [{}, { isUntitled: true }]) {
        const context = await createPicker("escribir 1\n", [{ library: STANDARD }], { options });
        const result = await context.add();

        assert.deepEqual(result.value, { added: true, path: STANDARD });
        assert.deepEqual(context.failures, []);
        assert.deepEqual(context.infos, ["Se incluyó «clrs.lib.std»."]);
        assert.equal(context.session.getSource(), `${STD}\nescribir 1\n`);
        assert.deepEqual(states(context.last("diagram-includes")), [[STANDARD, true, "ok"]]);
        assert.deepEqual(context.last("diagram-includes").libraries, [STANDARD]);
    }
});

test("solo se ofrecen las bibliotecas que faltan; con todas, se pide el archivo", async () => {
    let picks = 0;
    const context = await createPicker(STD, [{ library: GRAPHICS }, { library: TESTING }, { library: MEMORY }], {
        files: { "C:/p/util.clrs": "" },
        async pickIncludeFile() { picks += 1; return "C:\\p\\util.clrs"; }
    });

    await context.add();
    await context.add();
    await context.add();
    assert.deepEqual(context.offered, [[GRAPHICS, TESTING, MEMORY], [TESTING, MEMORY], [MEMORY]]);
    await context.add();
    assert.equal(context.offered.length, 3);
    assert.equal(picks, 1);
    assert.equal(context.session.getSource(), `${STD}${GUI}${TST}${MEM}incluir "./util.clrs"\n`);
});

test("cancelar no cambia nada y un archivo sigue necesitando un documento guardado", async () => {
    const cancelled = await createPicker("escribir 1", [null]);

    assert.deepEqual((await cancelled.add()).value, { added: false });
    assert.deepEqual([cancelled.applied.length, cancelled.failures.length], [0, 0]);

    const unsaved = await createPicker("escribir 1", [{ library: null }], { options: { isUntitled: true } });

    await unsaved.add();
    assert.match(unsaved.failures[0].message, /Guarda primero el documento/u);
    assert.equal(unsaved.applied.length, 0);
});

test("una elección que llega tarde no repite la biblioteca ni cambia otro documento", async () => {
    const repeated = await createPicker("escribir 1", [({ controller }) => {
        controller.document.edit(STD);
        return { library: STANDARD };
    }]);

    await repeated.add();
    assert.match(repeated.failures[0].message, /«clrs\.lib\.std» ya está incluido/u);
    assert.equal(repeated.session.getSource(), STD);

    for (const library of [STANDARD, null]) {
        const moved = await createPicker("escribir 1", [({ controller }) => {
            controller.showDocument(createSession("C:/p/otro.clrs", "escribir 2"));
            return { library };
        }]);

        await moved.add();
        assert.equal(moved.applied.length, 0);
        assert.deepEqual(moved.failures, []);
    }
});

test("al quitar una biblioteca, sus funciones dejan de estar disponibles", async () => {
    const context = await createPicker(`${STD}escribir Longitud([1])\n`, []);

    await context.send({ type: "include-remove", documentVersion: context.session.version, index: 0, path: STANDARD });
    assert.equal(context.session.getSource(), "escribir Longitud([1])\n");
    assert.deepEqual(context.last("diagram-includes").libraries, []);
    assert.match(context.last("diagram-model").projection.semanticDiagnostics[0].message, /clrs\.lib\.std/u);
});

test("el selector de VS Code explica cada biblioteca y ofrece elegir un archivo", async () => {
    const shown = [];
    const answers = [items => items.find(item => item.library === GRAPHICS), items => items.at(-1), () => undefined];
    const host = new VSCodeDiagramHost({
        QuickPickItemKind: { Separator: -1, Default: 0 },
        workspace: { isTrusted: true },
        window: { async showQuickPick(items, options) { shown.push({ items, options }); return answers.shift()(items); } }
    }, () => "", {});
    const pick = () => host.pickIncludeKind({ fileName: "main.clrs" }, LIBRARY_MODULE_NAMES);

    assert.deepEqual([await pick(), await pick(), await pick()], [{ library: GRAPHICS }, { library: null }, null]);

    const { items, options } = shown[0];
    assert.match(options.title, /main\.clrs/u);
    assert.deepEqual(items.filter(item => item.kind !== -1).map(item => [item.label, item.detail]), [
        [STANDARD, LIBRARY_MODULE_HELP[STANDARD]],
        [GRAPHICS, LIBRARY_MODULE_HELP[GRAPHICS]],
        [TESTING, LIBRARY_MODULE_HELP[TESTING]],
        [MEMORY, LIBRARY_MODULE_HELP[MEMORY]],
        ["Elegir un archivo…", undefined]
    ]);
});

// Panel -----------------------------------------------------------------------------------

const include = (index, path, status = "ok") => ({ index, path, name: path.split("/").at(-1), library: path.startsWith("clrs.lib."), status, message: null });

async function loadPanel() {
    const { outputFiles } = await build({
        stdin: {
            contents: `
                import { createElement } from "react";
                import { renderToStaticMarkup } from "react-dom/server";
                import Panel from "./includes/DiagramIncludesPanel.jsx";
                export const panel = props => renderToStaticMarkup(createElement(Panel, props));
            `,
            resolveDir: fileURLToPath(new URL("../frontend/src", import.meta.url)),
            loader: "js"
        },
        bundle: true, format: "cjs", platform: "node", jsx: "automatic", write: false, logLevel: "silent",
        define: { "process.env.NODE_ENV": "\"production\"" }
    });
    const module = { exports: {} };

    new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));

    return module.exports.panel;
}

test("en el panel una biblioteca dice qué es y se quita, pero no se abre", async () => {
    const panel = await loadPanel();
    const html = panel({ open: true, includes: [include(0, STANDARD), include(1, "./util.clrs")] });
    const [library, file] = html.split("<li").slice(1);

    assert.match(library, /<strong>clrs\.lib\.std<\/strong>.*Biblioteca estándar</u);
    assert.match(library, /aria-label="Quitar clrs\.lib\.std"/u);
    assert.doesNotMatch(library, /diagram-include-open/u);
    assert.equal(library.match(/<button/gu).length, 1);
    assert.match(file, /<button[^>]*diagram-include-open/u);
    assert.deepEqual(describeInclude(include(0, "clrs.lib.nada", "missing")), {
        detail: "Biblioteca desconocida", title: "clrs.lib.nada"
    });
});

test("las bibliotecas solas no abren el panel, salvo que tengan problemas", () => {
    const opens = includes => receiveIncludes(createIncludesPanelState(), { editable: true, includes, narrow: false }).open;

    assert.equal(opens([include(0, STANDARD), include(1, GRAPHICS)]), false);
    assert.equal(opens([include(0, STANDARD), include(1, "./util.clrs")]), true);
    assert.equal(opens([include(0, "clrs.lib.nada", "missing")]), true);
});

// Formulario de llamadas --------------------------------------------------------------------

const PROGRAM = [
    { name: "Suma", parameters: ["a", "b", "c"], file: null },
    { name: "Doble", parameters: ["x"], file: "util.clrs" }
];
const labels = catalog => getCallSuggestions(catalog).map(item => item.label);

test("el formulario solo propone las funciones de las bibliotecas que ve el documento", () => {
    const names = libraries => listCallableFunctions({ functions: [], libraries }).map(item => item.name).sort();

    assert.deepEqual(names([]), []);
    assert.deepEqual(names([STANDARD]), Object.values(StandardFunctionName).sort());
    assert.deepEqual(names([GRAPHICS]), Object.values(GuiFunctionName).sort());
    assert.equal(listCallableFunctions({ functions: null, libraries: [] }), null, "Un fragmento no conoce su contexto.");

    const catalog = listCallableFunctions({ functions: PROGRAM, libraries: [STANDARD] });

    // Primero las propias, luego las incluidas y al final las de biblioteca.
    assert.deepEqual(labels(catalog).slice(0, 3), ["Suma(a, b, c)", "Doble(x) — util.clrs", "Absoluto(numero) — clrs.lib.std"]);
    assert.equal(labels(catalog).filter(label => label.startsWith("Suma(")).length, 1, "La propia oculta la de biblioteca.");
    assert.ok(catalog.every(item => item.library == null || libraryModuleOf(item.name) === item.library));
});

test("el formulario explica cómo usar una función de una biblioteca sin incluir", () => {
    const describe = (libraries, name, values) => describeCall(listCallableFunctions({ functions: PROGRAM, libraries }), name, values);

    assert.deepEqual(describe([STANDARD], "Longitud", "A"), { kind: "info", message: "Longitud(estructura) — clrs.lib.std" });
    assert.deepEqual(describe([STANDARD], "Subcadena", "t, 1"), {
        kind: "warning", message: "«Subcadena(cadena, inicio, fin)» recibe 3 argumentos, y aquí hay 2. Falta «fin»."
    });
    assert.deepEqual(describe([], "Longitud", "A"), {
        kind: "warning", message: "«Longitud» es de «clrs.lib.std», que este documento no incluye. Agrégala en el panel Inclusiones."
    });
    assert.match(describe([STANDARD], "Ventana", "\"v\", \"T\"").message, /es de «clrs\.lib\.gui»/u);
    assert.deepEqual(describe([], "Suma", "1, 2, 3"), { kind: "info", message: "Suma(a, b, c)" });
    assert.match(describe([STANDARD], "Nada", "").message, /No hay una función «Nada» en este documento ni en lo que incluye/u);
});
