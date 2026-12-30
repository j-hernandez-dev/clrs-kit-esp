// Punto de comparación de cada módulo, con un mismo programa. Mide lo que el
// proyecto hace sin red, navegador ni GTK; no es una prueba y no fija límites.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { cpus, release, tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";

import { listFiles, PackageManager } from "@vscode/vsce";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { ComplexityReportBuilder } from "../../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../../src/complex/report/CostLinePresentation.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { CLRSFormatter } from "../../src/language/formatting/CLRSFormatter.js";
import { LanguageIntelligenceService } from "../../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenService } from "../../src/language/intelligence/SemanticTokenService.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { NodeSourceResolver } from "../../src/infrastructure/sources/NodeSourceResolver.js";
import { RenameService } from "../../src/language/refactoring/RenameService.js";
import { RequirementProjectService } from "../../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../../src/requirements/SpecificationMarkdown.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { compileScenario, scenarioNamed, scenarioProcess, scenarioSource } from "../../test/fixtures/gui/ScenarioRunner.js";
import { projectCase } from "../diagram/reference.mjs";
import { programReader } from "../../test/support/ProgramReader.js";

const FUNCTIONS = 100;
/** El análisis de costo es mucho más lento: se mide con menos funciones. */
const COST_FUNCTIONS = 20;
const ROUNDS = Object.freeze({ fast: 15, slow: 5 });
const WEBVIEW_BUNDLE = /^(?:index|DiagramRoot|ComplexityReportApp|RequirementsApp)-.+\.js$/u;
const REQUIREMENTS = "test/fixtures/requirements/ordenamiento/principal.clrs";
const GUI_BINDING = new URL("../../test/fixtures/gui/binding-testing-stub.mjs", import.meta.url).href;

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
                ...await measureProcesses(root, directory)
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
    const compiler = new CompilationService();

    return {
        "lenguaje: leer": sample(() => parseSource(source)),
        "lenguaje: analizar": sample(ast => new SemanticAnalyzer().analyze(ast), () => parseSource(source).ast),
        "lenguaje: diagnósticos completos": sample(service => service.analyze(source), () => new LanguageDiagnosticsService()),
        "compilador: generar JavaScript": sample(({ ast, semanticModel }) => compiler.generator.generate(ast, { semanticModel }),
            () => compiler.prepareSource(source, "programa.clrs"))
    };
}

function measureEditor() {
    const sourceCode = sampleProgram(FUNCTIONS);
    const line = sourceCode.split("\n").findIndex(text => text.includes("clave = A[j]")) + 1;
    // Sobre `clave`, recién escrito: los servicios guardan lo que ya calcularon.
    const edited = () => ({
        sourceCode, position: { line, column: 10 }, newName: "valor",
        snapshot: new LanguageDiagnosticsService().analyze(sourceCode)
    });
    const intelligence = new LanguageIntelligenceService();
    const untidy = sourceCode.replaceAll(" = ", "=");

    return {
        "editor: autocompletar": sample(request => intelligence.getCompletions(request), edited),
        "editor: ayuda al señalar": sample(request => intelligence.getHover(request), edited),
        "editor: colores semánticos": sample(request => new SemanticTokenService().getDocumentTokens(request), edited),
        "editor: cambiar un nombre": sample(request => new RenameService().planRename(request).edits, edited),
        "editor: formato": sample(ast => new CLRSFormatter().format(untidy, { ast }), () => parseSource(untidy).ast)
    };
}

function measureCost() {
    const analyzed = () => {
        const { ast } = parseSource(sampleProgram(COST_FUNCTIONS));

        new SemanticAnalyzer().analyze(ast);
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
    const service = new RequirementProjectService({ readFunctions: programReader.readFunctions, sourceResolver: new NodeSourceResolver() });
    const load = async () => createRequirementSpecification(await service.load({ sourceCode, sourcePath }));
    const { specification } = await load();

    return {
        "requisitos: reunir tres archivos": await sampleAsync(load),
        "requisitos: escribir Markdown": sample(() => createSpecificationMarkdown(specification))
    };
}

/** Procesos completos, desde que se piden hasta que terminan. */
async function measureProcesses(root, directory) {
    const cli = path.join(root, "src", "compiler", "CliEntry.js");
    const program = path.join(directory, "hola.clrs");
    const tests = path.join(directory, "cien.prueba.clrs");
    const window = path.join(directory, "ventana.mjs");
    const scenario = scenarioNamed("library-inventory");
    const compiled = compileScenario(await scenarioSource(scenario), GUI_BINDING);
    const gui = await scenarioProcess(scenario, { ...compiled, entry: window, binding: GUI_BINDING });

    await writeFile(program, 'Principal()\n    escribir "hola"\n');
    await writeFile(tests, ['incluir "clrs.lib.tst"', ...Array.from({ length: 100 }, (_, index) =>
        `ProbarCaso${index}()\n    AfirmarIgual(${index}, ${index})`)].join("\n\n") + "\n");

    return {
        "ejecución: programa mínimo": await sampleAsync(() => run([cli, program]), ROUNDS.slow),
        "pruebas: archivo con 100 pruebas": await sampleAsync(() => run([cli, tests]), ROUNDS.slow),
        "GUI: todos los componentes, sin GTK": await sampleAsync(() => run(gui.args, gui.env), ROUNDS.slow)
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
        guiProgramBytes: Buffer.byteLength(compileScenario(await scenarioSource(scenarioNamed("first-interface")), GUI_BINDING).generatedCode),
        packagedFiles: (await listFiles({ cwd: root, packageManager: PackageManager.None })).length
    };
}

function run(args, env = process.env) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, { env, stdio: "ignore", windowsHide: true });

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
