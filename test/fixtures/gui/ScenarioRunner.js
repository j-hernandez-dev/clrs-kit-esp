// Compila y ejecuta los escenarios del corpus: lo comparten la suite y los ensayos nativos.
import { spawn } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { JavaScriptGenerator } from "../../../src/compiler/JavaScriptGenerator.js";
import { parseSource } from "../../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../../src/semantic/SemanticAnalyzer.js";
import { getGuiRuntimeFactorySource } from "../../../src/runtime/gui/GuiRuntimeSource.js";

export const corpus = JSON.parse(await readFile(new URL("./acceptance-corpus.v1.json", import.meta.url), "utf8"));
const matrix = JSON.parse(await readFile(new URL("./minimum-matrix.v1.json", import.meta.url), "utf8"));
// Algunos escenarios esperan a una persona: este guion la sustituye.
const person = new URL("./ScenarioPerson.mjs", import.meta.url).href;

export const scenarioNamed = id => corpus.scenarios.find(scenario => scenario.id === id);
export const scenarioSource = scenario => readFile(new URL(`./scenarios/${scenario.file}`, import.meta.url), "utf8");
export const expectedOutput = scenario => typeof scenario.stdout === "string" ? scenario.stdout : scenario.stdout.join("\n") + "\n";

export function compileScenario(source, moduleUrl) {
    const { ast } = parseSource(source), semanticModel = new SemanticAnalyzer().analyze(ast), gui = semanticModel.gui.usage.requiresGui;
    const { generatedCode } = new JavaScriptGenerator().generate(ast, { semanticModel,
        runtimeContext: gui ? { gui: { moduleUrl, factorySource: getGuiRuntimeFactorySource() } } : undefined });
    return { gui, generatedCode };
}

/**
 * Ejecuta la matriz mínima, varios programas a la vez, y devuelve los que no cumplen.
 * Un error termina su programa, así que cada caso necesita un proceso.
 */
export async function runMinimumMatrix({ binding, directory, parallel = 2 }) {
    const pending = [...matrix.cases], failures = [];
    async function worker() {
        for (let item = pending.shift(); item; item = pending.shift()) {
            const source = [...matrix.prologue, ...item.body.map(line => "    " + line)].join("\n");
            const entry = path.join(directory, `${item.id}.mjs`);
            await writeFile(entry, compileScenario(source, binding).generatedCode);
            const { code, stdout, stderr } = await execute(entry);
            const actual = code === 0 ? { prints: stdout.trimEnd().split(/\r?\n/u) } : { fails: /\[(CLRS_\w+)\]/u.exec(stderr)?.[1] ?? stderr };
            const expected = item.fails ? { fails: item.fails } : { prints: item.prints };
            if (JSON.stringify(actual) !== JSON.stringify(expected)) { failures.push({ id: item.id, expected, actual }); }
            await rm(entry);
        }
    }
    await Promise.all(Array.from({ length: parallel }, worker));
    return { cases: matrix.cases.map(({ id }) => id), failures };
}

function execute(entry) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entry], { windowsHide: true, timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        child.stdout.on("data", text => { stdout += text; });
        child.stderr.on("data", text => { stderr += text; });
        child.once("error", reject);
        child.once("close", code => resolve({ code, stdout, stderr }));
    });
}

/** Prepara el proceso de un escenario; `binding` es el módulo que carga GTK. */
export async function scenarioProcess(scenario, { generatedCode, entry, binding }) {
    await writeFile(entry, generatedCode);
    return { args: [...(scenario.person ? ["--import", person] : []), entry],
        env: { ...process.env, CLRS_GUI_SCENARIO: scenario.id, CLRS_GUI_SCENARIO_BINDING: binding } };
}
