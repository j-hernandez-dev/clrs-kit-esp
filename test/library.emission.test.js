import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { JavaScriptExportProfiles } from "../src/compiler/export/JavaScriptExportProfile.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { buildStandardFunctions } from "../src/compiler/runtime/source/StandardFunctionsSource.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";
import { StandardFunctionName } from "../src/standard-library/LibraryNames.js";
import { guiDapHarness } from "./fixtures/gui/GuiDapHarness.js";

/**
 * El JavaScript lleva solo las funciones de biblioteca que usa el programa y
 * las que ellas llaman. La biblioteca GUI se prepara si el programa la
 * incluye, la use o no.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const NAMES = Object.values(StandardFunctionName);
const GUI_CONTEXT = { gui: {
    moduleUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
    factorySource: getGuiRuntimeFactorySource()
} };

function createArtifact(source, { files = {}, runtimeContext } = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, semanticModel, sources } = service.prepareSource(source, MAIN);

    return service.createArtifact(ast, MAIN, { semanticModel, sources, runtimeContext });
}

const compile = (source, options) => createArtifact(source, options).generatedCode;

/** Funciones de la biblioteca estándar declaradas en un JavaScript, en orden alfabético. */
const emitted = code => NAMES.filter(name => new RegExp(`^(?:async )?function ${name}\\(`, "mu").test(code)).sort();

const fileImports = code => code.match(/^import \{ ([^}]+) \} from 'fs\/promises';$/mu)?.[1].split(", ") ?? [];

function run(code) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        input: code, encoding: "utf8", timeout: 60000, windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);
    return execution.stdout.trim().split(/\r?\n/u);
}

// Funciones usadas ---------------------------------------------------------------------

test("cada función declara las funciones y los módulos de Node que necesita", () => {
    const calls = (source, names) => names.filter(name => new RegExp(`(?<![.\\w])${name}\\(`, "u").test(source));

    for (const name of NAMES) {
        const { source, imports } = buildStandardFunctions([name]);
        const declared = emitted(source);

        assert.ok(declared.includes(name), name);
        assert.deepEqual(calls(source, NAMES).filter(item => !declared.includes(item)), [], name);
        assert.deepEqual(
            [...imports].sort(),
            calls(source, ["readFile", "stat", "writeFile", "appendFile", "unlink"]).sort(),
            name
        );
    }
    assert.deepEqual(buildStandardFunctions([]), { source: "", imports: new Set() });
    assert.deepEqual(emitted(buildStandardFunctions().source), NAMES.toSorted());
});

test("un programa sin funciones de biblioteca no lleva ninguna", () => {
    const code = compile("escribir 1");

    assert.deepEqual(emitted(code), []);
    assert.doesNotMatch(code, /fs\/promises|^\/\/ (?:FILES|MATH|STRINGS|ARRAY|TYPES|ERROR)$/mu);
    assert.ok(code.length < compile(`${STD}escribir Longitud([1])`).length);
    // Incluir la biblioteca da acceso a los nombres; no emite nada por sí solo.
    assert.deepEqual(emitted(compile(`${STD}escribir 1`)), []);
});

test("el JavaScript lleva las funciones usadas y sus dependencias", () => {
    const source = `${STD}Medir(A)\n    retornar Longitud(A)\nescribir Varianza([1, 3]), Medir([1, 2, 3])`;
    const code = compile(source);

    // `Varianza` llama a `Promedio`, y esta a `Suma`.
    assert.deepEqual(emitted(code), ["Longitud", "Promedio", "Suma", "Varianza"]);
    assert.deepEqual(run(code), ["1 3"]);
    // Una función guardada en una variable también se usa.
    assert.deepEqual(run(compile(`${STD}medir = Longitud\nescribir medir([1, 2])`)), ["2"]);
});

test("en varios archivos cuentan las funciones de todos, según lo que ve cada uno", () => {
    const util = { "/p/util.clrs": `${STD}Total(A)\n    retornar Suma(A)` };
    const own = "Suma(A)\n    retornar 99\n";

    assert.deepEqual(emitted(compile(`incluir "./util.clrs"\n${own}escribir Total([1]), Suma([1])`, { files: util })), ["Suma"]);
    // Una función propia no trae la de la biblioteca.
    assert.deepEqual(emitted(compile(`${STD}${own}escribir Suma([1])`)), []);
});

test("las funciones de archivos importan de Node solo lo que usan", t => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-emision-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const file = JSON.stringify(path.join(directory, "dato.txt").replaceAll("\\", "/"));
    const code = compile([
        `${STD}ruta = ${file}`, "CrearArchivo(ruta)", "EscribirArchivo(ruta, \"hola\")",
        "escribir LeerArchivo(ruta), PesoArchivo(ruta), ExisteArchivo(ruta)",
        "EliminarArchivo(ruta)", "escribir ExisteArchivo(ruta)"
    ].join("\n"));

    assert.deepEqual(fileImports(code), ["readFile", "stat", "writeFile", "appendFile", "unlink"]);
    assert.deepEqual(run(code), ["hola 4 VERDAD", "FALSO"]);
    assert.deepEqual(fileImports(compile(`${STD}escribir ExisteArchivo("x")`)), ["stat"]);
    assert.deepEqual(fileImports(compile(`${STD}escribir Longitud("x")`)), []);
});

test("sin indicar funciones, el runtime conserva la biblioteca completa", () => {
    const { dependencies, library } = buildProgramRuntime(undefined);

    assert.deepEqual(emitted(library), NAMES.toSorted());
    assert.equal(fileImports(dependencies).length, 5);
});

test("el depurador evalúa funciones de biblioteca que el programa no lleva", { timeout: 30000 }, async t => {
    const session = await guiDapHarness("Principal()\n    A = [1, 2, 3]\n    escribir \"fin\"", {
        breakpoints: [{ line: 3, condition: "Longitud(A) == 3 y Suma(A) == 6" }]
    });
    t.after(() => session.dispose());

    assert.deepEqual(emitted(session.generated.generatedCode), []);
    await session.wait(() => session.events.some(event => event.type === "stopped"));
    session.request("continue");
    assert.match((await session.completion).stdout, /fin/u);
});

// Biblioteca GUI -------------------------------------------------------------------------

test("incluir la biblioteca GUI prepara GTK aunque no se use", async () => {
    const calls = [];
    const service = new CompilationService({
        sourceResolver: new MemorySourceResolver({ "/p/ventana.clrs": `${GUI}Abrir()\n    Ventana("v", "Hola")` }),
        runtimePreparation: new GuiRuntimePreparation({ dependencyManager: { async ensure() {
            calls.push("ensure");
            return { entryUrl: GUI_CONTEXT.gui.moduleUrl, nodeExecutable: process.execPath, version: "4.1.1" };
        } } }),
        fileEmitter: { async writeArtifact() { calls.push("emit"); } },
        programRunner: { async run(request) { calls.push("run"); return request; } }
    });

    for (const [source, requiresGui] of [
        [`${GUI}escribir 1`, true],
        ["incluir \"./ventana.clrs\"\nescribir 1", true],
        [`${STD}escribir 1`, false],
        ["Ventana(id)\n    retornar id\nescribir Ventana(1)", false]
    ]) {
        calls.length = 0;
        const { artifact, execution } = await service.runSource(source, MAIN);

        assert.deepEqual(calls, requiresGui ? ["ensure", "emit", "run"] : ["emit", "run"], source);
        assert.deepEqual(artifact.requiredCapabilities, requiresGui ? ["gui"] : []);
        assert.equal(execution.gui, requiresGui ? true : undefined);
    }
});

test("exportar elige el proyecto GUI por la biblioteca incluida", async () => {
    const service = new CompilationService({ projectExporter: { async export(artifact) { return artifact; } } });
    const profileOf = async source => (await service.compileSource(source, "programa.clrs", { exportProject: true })).exportProfile;

    assert.equal(await profileOf(`${GUI}escribir 1`), JavaScriptExportProfiles.GUI);
    assert.equal(await profileOf(`${STD}escribir Longitud("Ventana")`), JavaScriptExportProfiles.CLI);
});

test("un programa que incluye la GUI sin usarla se ejecuta y termina", () => {
    const code = compile(`${STD}${GUI}escribir Longitud([1, 2])`, { runtimeContext: GUI_CONTEXT });

    assert.deepEqual(emitted(code), ["Longitud"]);
    assert.doesNotMatch(code, /^function (?:Ventana|Boton|Mostrar)\(/mu);
    assert.deepEqual(run(code), ["2"]);
});

test("el programa lleva solo las funciones de la GUI que usa", () => {
    const code = compile(`${GUI}EstablecerModoTema("oscuro")\nescribir ObtenerModoTema()`, { runtimeContext: GUI_CONTEXT });

    assert.deepEqual([...code.matchAll(/^function (\w+)\(\.\.\.args\)/gmu)].map(match => match[1]).sort(),
        ["EstablecerModoTema", "ObtenerModoTema"]);
    assert.deepEqual(run(code), ["oscuro"]);
});

test("sin runtime gráfico, el error señala la inclusión de la biblioteca", () => {
    const files = { "/p/ventana.clrs": `\n\n${GUI}Abrir()\n    Ventana("v", "Hola")` };

    for (const source of [`\n${GUI}escribir 1`, "// Ventanas\nincluir \"./ventana.clrs\"\nAbrir()"]) {
        assert.throws(() => compile(source, { files }), error =>
            error.code === "CLRS_GUI_RUNTIME_NOT_READY" && error.location.startLine === 2);
    }
});
