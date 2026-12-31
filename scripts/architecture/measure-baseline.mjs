// Cuánto tarda cada parte con un mismo programa. No usa red, navegador ni ventanas; no es una prueba y no fija límites.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { cpus, release, tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";

import { listFiles, PackageManager } from "@vscode/vsce";
import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { ComplexityReportBuilder } from "../../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../../src/complex/report/CostLinePresentation.js";
import { NodeSourceResolver } from "../../src/infrastructure/sources/NodeSourceResolver.js";
import { RequirementProjectService } from "../../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../../src/requirements/SpecificationMarkdown.js";
import { createSemanticModel } from "../../src/semantic/createSemanticModel.js";
import { SDK } from "../../test/support/InstalledSdk.js";
import { analyzeFiles, parseSource, programReader } from "../../test/support/ProgramReader.js";
import { askSdk } from "../../test/support/SdkQuestions.js";
import { projectCase } from "../diagram/reference.mjs";

const FUNCTIONS = 100;
/** El análisis de costo es mucho más lento: se mide con menos funciones. */
const COST_FUNCTIONS = 20;
const ROUNDS = Object.freeze({ fast: 15, slow: 5 });
const WEBVIEW_BUNDLE = /^(?:index|DiagramRoot|ComplexityReportApp|RequirementsApp)-.+\.js$/u;
const REQUIREMENTS = "test/fixtures/requirements/ordenamiento/principal.clrs";

/** Algoritmos del libro; `#` es el número que los hace distintos. */
const ALGORITHMS = [
    `ORDENAR_INSERCION_#(A[])
    para j = 1 hasta Longitud(A) - 1
        clave = A[j]
        i = j - 1
        mientras i >= 0 y A[i] > clave
            A[i + 1] = A[i]
            i = i - 1
        A[i + 1] = clave
    retornar A`,
    `BUSCAR_BINARIO_#(A[], x)
    bajo = 0
    alto = Longitud(A) - 1
    mientras bajo <= alto
        medio = Piso((bajo + alto) / 2)
        si A[medio] == x
            retornar medio
        sino si A[medio] < x
            bajo = medio + 1
        sino
            alto = medio - 1
    retornar -1`,
    `MULTIPLICAR_#(A[][], B[][], n)
    C = []
    para i = 0 hasta n - 1
        C[i] = []
        para j = 0 hasta n - 1
            C[i][j] = 0
            para k = 0 hasta n - 1
                C[i][j] = C[i][j] + A[i][k] * B[k][j]
    retornar C`,
    `MCD_#(a, b)
    si b == 0
        retornar a
    retornar MCD_#(b, a % b)`,
    `ORDENAR_MEZCLA_#(A[], p, r)
    si p < r
        q = Piso((p + r) / 2)
        ORDENAR_MEZCLA_#(A, p, q)
        ORDENAR_MEZCLA_#(A, q + 1, r)
        para k = p hasta r
            A[k] = A[k]
    retornar A`,
    `CONTAR_PARES_#(A[], limite)
    total = 0
    para i = 0 hasta Longitud(A) - 1
        si A[i] % 2 == 0 y A[i] < limite
            total = total + 1
    escribir "Pares:", total
    retornar total`
];

export async function measureBaseline(root) {
    const directory = await mkdtemp(path.join(tmpdir(), "clrs-mediciones-"));

    try {
        return {
            environment: {
                node: process.version, platform: process.platform, arch: process.arch,
                osRelease: release(), cpu: cpus()[0]?.model.trim() ?? null
            },
            methodology: {
                functions: FUNCTIONS, lines: sampleProgram(FUNCTIONS).split("\n").length,
                costFunctions: COST_FUNCTIONS, rounds: ROUNDS, statistics: ["p50", "p95"]
            },
            milliseconds: {
                ...measureLanguage(),
                ...measureEditor(),
                ...measureCost(),
                ...measureDiagram(),
                ...await measureRequirements(root),
                ...await measureProcesses(directory)
            },
            artifacts: await measureArtifacts(root)
        };
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

function sampleProgram(functions) {
    const declarations = Array.from({ length: functions }, (_, index) =>
        ALGORITHMS[index % ALGORITHMS.length].replaceAll("#", String(index)));

    return ['incluir "clrs.lib.std"', ...declarations,
        "Principal()\n    escribir ORDENAR_INSERCION_0([3, 1, 2])"].join("\n\n") + "\n";
}

function measureLanguage() {
    const source = sampleProgram(FUNCTIONS);

    return {
        "lenguaje: leer un árbol": sample(() => parseSource(source)),
        "lenguaje: leer un programa y sus errores": sample(() => analyzeFiles({ "/p/mediciones.clrs": source })),
        "análisis: a qué se refiere cada nombre": sample(ast => createSemanticModel(ast), () => parseSource(source).ast)
    };
}

/** Lo que tarda cada ayuda después de escribir una letra. */
function measureEditor() {
    // Sin espacios, para que haya algo que ordenar.
    const sourceCode = sampleProgram(FUNCTIONS).replaceAll(" = ", "=");
    const uri = "file:///p/editor.clrs";
    const line = sourceCode.split("\n").findIndex(text => text.includes("clave=A[j]"));
    let version = 1;
    const ask = (method, params = {}) => sample(() => askSdk(method, { textDocument: { uri }, position: { line, character: 9 }, ...params }, [
        ["textDocument/didChange", { textDocument: { uri, version: version += 1 }, contentChanges: [{ text: `${sourceCode}// ${version}\n` }] }]
    ]));

    askSdk("clrs/words", { text: "" }, [["textDocument/didOpen", { textDocument: { uri, languageId: "clrs-es", version, text: sourceCode } }]]);

    return {
        "editor: autocompletar": ask("textDocument/completion"),
        "editor: ayuda al señalar": ask("textDocument/hover"),
        "editor: colores semánticos": ask("textDocument/semanticTokens/full"),
        "editor: cambiar un nombre": ask("textDocument/rename", { newName: "valor" }),
        "editor: formato": ask("textDocument/formatting", { options: { tabSize: 4, insertSpaces: true } })
    };
}

function measureCost() {
    const analyzed = () => {
        const { ast } = parseSource(sampleProgram(COST_FUNCTIONS));

        createSemanticModel(ast);
        return ast;
    };
    const report = () => new CostAnalysisVisitor().costAnalysis(analyzed());

    return {
        "complejidad: calcular costos": sample(ast => new CostAnalysisVisitor().costAnalysis(ast), analyzed, ROUNDS.slow),
        "informe: construir": sample(costs => new ComplexityReportBuilder().build(costs), report, ROUNDS.slow),
        "informe: cabeceras del editor": sample(costs => presentCostLines(costs), report, ROUNDS.slow)
    };
}

function measureDiagram() {
    const item = { id: "mediciones", source: sampleProgram(FUNCTIONS) };
    const rounds = Array.from({ length: ROUNDS.slow + 1 }, () => projectCase(item).times).slice(1);

    return {
        "diagramador: construir el modelo": percentiles(rounds.map(times => times.projectionMs)),
        "diagramador: preparar el envío a la vista": percentiles(rounds.map(times => times.encodeMs))
    };
}

async function measureRequirements(root) {
    const sourcePath = path.join(root, REQUIREMENTS).replaceAll("\\", "/");
    const sourceCode = await readFile(sourcePath, "utf8");
    const service = new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: new NodeSourceResolver() });
    const load = async () => createRequirementSpecification(await service.load({ sourceCode, sourcePath }));
    const { specification } = await load();

    return {
        "requisitos: reunir tres archivos": await sampleAsync(load),
        "requisitos: escribir Markdown": sample(() => createSpecificationMarkdown(specification))
    };
}

/** Procesos completos, desde que se piden hasta que terminan. */
async function measureProcesses(directory) {
    const program = path.join(directory, "hola.clrs");
    const tests = path.join(directory, "cien.prueba.clrs");

    await writeFile(program, 'Principal()\n    escribir "hola"\n');
    await writeFile(tests, ['incluir "clrs.lib.tst"', ...Array.from({ length: 100 }, (_, index) =>
        `ProbarCaso${index}()\n    AfirmarIgual(${index}, ${index})`)].join("\n\n") + "\n");

    return {
        "ejecución: programa mínimo": await sampleAsync(() => run(program), ROUNDS.slow),
        "pruebas: archivo con 100 pruebas": await sampleAsync(() => run("probar", tests), ROUNDS.slow)
    };
}

async function measureArtifacts(root) {
    const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    const views = (await readdir(path.join(root, "frontend/dist"), { withFileTypes: true, recursive: true }))
        .filter(entry => entry.isFile())
        .map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
    const sizes = await Promise.all(views.map(async file => (await stat(path.join(root, file))).size));

    return {
        bundles: await Promise.all([manifest.main,
            ...views.filter(file => WEBVIEW_BUNDLE.test(path.basename(file))).sort()].map(file => sizeOf(root, file))),
        views: { files: views.length, bytes: sizes.reduce((total, size) => total + size, 0) },
        sdkBytes: (await stat(SDK.command)).size,
        packagedFiles: (await listFiles({ cwd: root, packageManager: PackageManager.None })).length
    };
}

function run(...args) {
    return new Promise((resolve, reject) => {
        const child = spawn(SDK.command, args, { stdio: "ignore", windowsHide: true });

        child.once("error", reject);
        child.once("close", code => code === 0 ? resolve() : reject(new Error(`${args.at(-1)} terminó con ${code}.`)));
    });
}

/** Cada muestra recibe datos nuevos: medir un resultado guardado no dice nada. */
function sample(action, prepare = () => undefined, rounds = ROUNDS.fast) {
    const times = Array.from({ length: rounds + 2 }, () => {
        const input = prepare();
        const start = performance.now();
        const result = action(input);
        const time = performance.now() - start;

        if (result == null || result.length === 0) {
            throw new Error("Una medición no produjo ningún resultado.");
        }
        return time;
    });

    return percentiles(times.slice(2));
}

async function sampleAsync(action, rounds = ROUNDS.fast) {
    const times = [];

    for (let index = 0; index <= rounds; index += 1) {
        const start = performance.now();

        await action();
        times.push(performance.now() - start);
    }

    return percentiles(times.slice(1));
}

function percentiles(values) {
    const ordered = [...values].sort((left, right) => left - right);

    return [0.5, 0.95].map(quantile => Number(ordered[Math.ceil(quantile * ordered.length) - 1].toFixed(2)));
}

async function sizeOf(root, file) {
    const contents = await readFile(path.join(root, file));

    return { file: path.basename(file).replace(/-[\w-]{8}\.js$/u, ".js"), bytes: contents.length, gzipBytes: gzipSync(contents).length };
}
