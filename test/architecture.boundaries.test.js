import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { checkModuleBoundaries, formatBoundaryViolation } from "../scripts/architecture/module-boundaries.mjs";
import { collectModuleGraph } from "../scripts/architecture/module-graph.mjs";
import { apiEntries } from "../scripts/architecture/module-policy.mjs";

const packages = {
    rootPackages: ["chevrotain"],
    frontendPackages: ["react", "katex"]
};

test("acepta APIs nombradas, dependencias del área, paquetes aprobados y recursos locales", async t => {
    const { graph, violations } = await scenario(t, {
        "extension/extension.js": 'import "vscode"; import "../src/api/host/execution.js";',
        "src/api/host/execution.js": 'export { run } from "../../compiler/Runner.js";',
        "src/compiler/Runner.js": 'import "node:child_process"; export const run = () => null;',
        "src/api/shared/language.js": 'export { parse } from "../../language/Parse.js";',
        "src/api/shared/standard-library.js": 'export { names } from "../../standard-library/Catalog.js";',
        "src/standard-library/Catalog.js": 'export const names = ["Longitud"];',
        "src/language/Parse.js": 'import "../lexer/Scan.js"; export const parse = () => null;',
        "src/lexer/Scan.js": 'import "chevrotain";',
        "frontend/src/main.jsx": [
            'import { parse } from "../../src/api/shared/language.js";',
            'import "react/jsx-runtime";',
            'import "katex/dist/katex.min.css";',
            'import "./style.css";',
            'void import(`./Lazy.mjs`);'
        ].join("\n"),
        "frontend/src/Lazy.mjs": "export const view = <span />;",
        "frontend/src/style.css": ""
    });
    assert.deepEqual(violations, []);
    assert.ok(graph.edgesBetweenRoots.some(edge => edge.target === "src/api/shared/language.js"));
});

test("rechaza atajos al núcleo, dependencias inversas, áreas nuevas sin declarar y reexportaciones abiertas", async t => {
    const { violations, root } = await scenario(t, {
        "extension/extension.js": 'import "../src/language/Model.js";',
        "frontend/src/main.jsx": 'export { model } from "../../src/language/Model.js";',
        "frontend/src/preview/Unused.js": 'import "../../../src/api/host/execution.js";',
        "src/language/Model.js": "export const model = 1;",
        "src/language/Reverse.js": 'import "../../frontend/src/preview/Unused.js";',
        "src/language/Relative.js": 'import "../api/shared/language.js";',
        "src/ast/Node.js": 'import "../runtime/State.js";',
        "src/runtime/State.js": "export {};",
        "src/api/shared/language.js": 'export * from "../../language/Model.js";',
        "src/api/shared/syntax.js": 'export { model } from "../../language/Model.js";',
        "src/api/shared/unregistered.js": "export {};",
        "src/unowned/Module.js": "export {};"
    });
    expectViolation(violations, "host-entry", "extension/extension.js");
    expectViolation(violations, "browser-entry", "frontend/src/main.jsx");
    expectViolation(violations, "browser-entry", "frontend/src/preview/Unused.js");
    expectViolation(violations, "core-direction", "src/language/Reverse.js");
    expectViolation(violations, "core-direction", "src/language/Relative.js");
    expectViolation(violations, "core-area", "src/ast/Node.js");
    expectViolation(violations, "api-owner", "src/api/shared/language.js");
    expectViolation(violations, "api-owner", "src/api/shared/syntax.js");
    expectViolation(violations, "unknown-owner", "src/api/shared/unregistered.js");
    expectViolation(violations, "unknown-owner", "src/unowned/Module.js");
    assert.ok(formatBoundaryViolation(root, violations.find(v => v.rule === "host-entry"))
        .includes(path.join(root, "extension", "extension.js") + ":1 [host-entry]"));
});

test("alcanza APIs compartidas y vistas no usadas, detecta Node, VS Code, GTK y dependencias calculadas", async t => {
    const { violations } = await scenario(t, {
        "src/api/shared/language.js": 'export { parse } from "../../language/Parse.js";',
        "src/language/Parse.js": 'import "./Platform.js"; export const parse = () => null;',
        "src/language/Platform.js": [
            'import "node:fs/promises";',
            'module.require("node:os");',
            'require.resolve("node:buffer");'
        ].join("\n"),
        "frontend/src/preview/Unused.js": [
            'import "fs";',
            'import "vscode";',
            'import "node-gtk";',
            'import "declared-but-not-approved";',
            "const target = './Lazy.mjs';",
            "void import(target);",
            "require(target);",
            "import.meta.glob('./*.js');"
        ].join("\n"),
        "src/runtime/gui/GuiEnvironmentProbe.js": "export const probe = target => import(target);"
    }, { ...packages, frontendPackages: ["vscode", "node-gtk", "declared-but-not-approved"] });
    const native = expectViolation(violations, "browser-platform", "src/language/Platform.js", 1);
    assert.match(native.message, /src\/api\/shared\/language\.js → src\/language\/Parse\.js → src\/language\/Platform\.js/u);
    expectViolation(violations, "browser-platform", "src/language/Platform.js", 2);
    expectViolation(violations, "browser-platform", "src/language/Platform.js", 3);
    for (const line of [1, 2, 3, 4]) {
        expectViolation(violations, "browser-platform", "frontend/src/preview/Unused.js", line);
    }
    for (const line of [6, 7, 8]) {
        expectViolation(violations, "untracked-import", "frontend/src/preview/Unused.js", line);
    }
    assert.ok(!violations.some(v => v.file.endsWith("/GuiEnvironmentProbe.js")));
});

test("no permite alcanzar siquiera una API de host sin dependencias de plataforma", async t => {
    const { violations } = await scenario(t, {
        "src/api/shared/language.js": 'export { parse } from "../../language/Parse.js";',
        "src/language/Parse.js": 'import "../api/host/language.js"; export const parse = () => null;'
    });
    expectViolation(violations, "browser-host", "src/language/Parse.js");
    expectViolation(violations, "core-direction", "src/language/Parse.js");
});

test("el catálogo y el núcleo no pueden llegar a implementaciones de ejecución aunque sean JavaScript puro", async t => {
    const { violations } = await scenario(t, {
        "src/api/shared/standard-library.js": 'export { names } from "../../standard-library/Catalog.js";',
        "src/standard-library/Catalog.js": 'export { names } from "./gui/Definitions.js";',
        "src/standard-library/gui/Definitions.js": 'export { names } from "../../runtime/gui/PureImplementation.js";',
        "src/runtime/gui/PureImplementation.js": 'export const names = ["Ventana"];',
        "src/semantic/Analyzer.js": 'import "../errors/Diagnostic.js";',
        "src/errors/Diagnostic.js": 'import "../application/Logic.js";',
        "src/application/Logic.js": 'import "../compiler/PureBuilder.js";',
        "src/compiler/PureBuilder.js": 'export {};'
    });
    expectViolation(violations, "language-runtime", "src/standard-library/gui/Definitions.js");
    const language = expectViolation(violations, "language-runtime", "src/application/Logic.js");
    assert.match(language.message, /semantic\/Analyzer\.js → src\/errors\/Diagnostic\.js/u);
});

test("la API que comparte trazas no puede arrastrar el runtime GTK al navegador", async t => {
    const { violations } = await scenario(t, {
        "src/api/shared/visualization.js": 'export { trace } from "../../runtime/Trace.js";',
        "src/runtime/Trace.js": 'import "./gui/Library.js"; export const trace = 1;',
        "src/runtime/gui/Library.js": 'export {};'
    });
    expectViolation(violations, "browser-runtime", "src/runtime/Trace.js");
    expectViolation(violations, "runtime-direction", "src/runtime/Trace.js");
});

test("la vista de diagramas no puede volver a importar el parser ni el planificador del Host", async t => {
    const { violations } = await scenario(t, {
        "frontend/src/DiagramRoot.jsx": 'import "./Render.js";',
        "frontend/src/Render.js": 'import "../../src/api/shared/visualization.js";',
        "src/api/shared/visualization.js": 'export { diagram } from "../../diagram/model/Model.js";',
        "src/diagram/model/Model.js": 'import "../editing/Planner.js"; import "../../language/Parse.js"; export const diagram = {};',
        "src/diagram/editing/Planner.js": 'export {};',
        "src/language/Parse.js": 'export {};'
    });
    expectViolation(violations, "browser-diagram-edit", "src/diagram/model/Model.js");
    expectViolation(violations, "diagram-view-parser", "src/diagram/model/Model.js");
    expectViolation(violations, "diagram-model-purity", "src/diagram/model/Model.js");
});

test("protege la raíz de activación, los ámbitos puros y los paquetes fuera del navegador", async t => {
    const { violations } = await scenario(t, {
        "extension/adapters/Editor.js": 'import "vscode"; import "#alias";',
        "src/semantic/Symbol.js": 'import "node:path"; import "another-package";'
    });
    expectViolation(violations, "vscode-entry", "extension/adapters/Editor.js", 1);
    expectViolation(violations, "unknown-package", "extension/adapters/Editor.js", 1);
    expectViolation(violations, "core-platform", "src/semantic/Symbol.js", 1);
    expectViolation(violations, "unknown-package", "src/semantic/Symbol.js", 1);
});

test("el análisis de costo no usa la presentación y el informe no vuelve a analizar", async t => {
    const { violations } = await scenario(t, {
        "src/api/host/analysis.js": 'export { build } from "../../complex/report/Report.js";',
        "src/complex/CostAnalysisVisitor.js": 'import "./report/Report.js";',
        "src/complex/report/Report.js": 'import "../algebra/Formatter.js"; import "../asymptotic/AsymptoticOrder.js"; export const build = () => null;',
        "src/complex/algebra/Formatter.js": 'void import("../iteration/LoopIterationAnalyzer.js");',
        "src/complex/asymptotic/AsymptoticOrder.js": 'import "./GrowthTerm.js";',
        "src/complex/asymptotic/GrowthTerm.js": "export {};",
        "src/complex/iteration/LoopIterationAnalyzer.js": "export {};"
    });
    expectViolation(violations, "cost-analysis-presentation", "src/complex/CostAnalysisVisitor.js");
    const recalculation = expectViolation(violations, "cost-report-consumer", "src/complex/algebra/Formatter.js");
    assert.match(recalculation.message, /report\/Report\.js → src\/complex\/algebra\/Formatter\.js → src\/complex\/iteration\/LoopIterationAnalyzer\.js/u);
    assert.ok(!violations.some(v => v.rule === "cost-report-consumer" && v.file.endsWith("/Report.js")));
});

test("el navegador no puede alcanzar transiciones ni persistencia de BROKER.95 a través de una proyección", async t => {
    const { violations } = await scenario(t, {
        "frontend/src/BrokerView.jsx": 'import "../../src/api/shared/broker95-protocol.js";',
        "src/api/shared/broker95-protocol.js": 'export { publicState } from "../../broker95/protocol/PublicState.js";',
        "src/broker95/protocol/PublicState.js": 'import "../core/Rules.js"; import "../application/BrokerGameSession.js"; export const publicState = {};',
        "src/broker95/core/Rules.js": "export {};",
        "src/broker95/application/BrokerGameSession.js": 'import "../persistence/GameStore.js";',
        "src/broker95/persistence/GameStore.js": "export {};"
    });
    assert.match(expectViolation(violations, "browser-broker-authority", "src/broker95/protocol/PublicState.js").message,
        /broker95-protocol\.js → src\/broker95\/protocol\/PublicState\.js/u);
    expectViolation(violations, "browser-broker-authority", "src/broker95/application/BrokerGameSession.js");
    assert.equal(violations.filter(value => value.rule === "browser-broker-authority").length, 2);
});

test("CIPHER, la partida y el Webview no pueden acceder directamente al transporte o al prompt privado", async t => {
    const { violations } = await scenario(t, {
        "src/api/shared/broker95-protocol.js": 'export { prompt } from "../../broker95/llm/BrokerLLMPrompt.js";',
        "src/broker95/llm/BrokerLLMPrompt.js": 'export const prompt = "";',
        "extension/broker95/BrokerGameMessageHandler.js": 'import "./BrokerCipherMessageHandler.js";',
        "extension/broker95/BrokerCipherMessageHandler.js": 'import "../adapters/OllamaBroker95LLMAdapter.js";',
        "extension/composition/registerBrokerProviderAdapters.js": 'import "../adapters/OllamaBroker95LLMAdapter.js";',
        "extension/adapters/OllamaBroker95LLMAdapter.js": "export {};"
    });
    expectViolation(violations, "browser-broker-authority", "src/api/shared/broker95-protocol.js");
    expectViolation(violations, "broker-message-ports", "extension/broker95/BrokerGameMessageHandler.js");
    expectViolation(violations, "broker-message-ports", "extension/broker95/BrokerCipherMessageHandler.js");
    expectViolation(violations, "broker-provider-composition", "extension/broker95/BrokerCipherMessageHandler.js");
    assert.ok(!violations.some(value => value.file === "extension/composition/registerBrokerProviderAdapters.js"));
});

test("el emisor no puede escribir ni lanzar procesos, directa o indirectamente", async t => {
    const { violations } = await scenario(t, {
        "src/compiler/JavaScriptGenerator.js": 'import "node:fs/promises"; import "./gui/Assembly.js";',
        "src/compiler/gui/Assembly.js": 'import "../../infrastructure/process/Host.js";',
        "src/infrastructure/process/Host.js": "export {};"
    });
    expectViolation(violations, "generator-io", "src/compiler/JavaScriptGenerator.js", 1);
    assert.match(expectViolation(violations, "generator-io", "src/compiler/gui/Assembly.js").message,
        /JavaScriptGenerator\.js → src\/compiler\/gui\/Assembly\.js/u);
});

test("falla si una importación se pierde del grafo, incluso cuando el archivo existe pero Git lo ignora", async t => {
    const { graph, violations } = await scenario(t, {
        ".gitignore": "/frontend/src/Untracked.js\n",
        "frontend/src/main.jsx": 'import "./Untracked"; import "./DoesNotExist.js"; import "../../helper.mjs";',
        "frontend/src/Untracked.js": "export {};",
        "helper.mjs": "export {};"
    });
    assert.deepEqual(graph.modules.find(m => m.file === "frontend/src/main.jsx").references.map(ref => ref.category),
        ["outside-graph", "unresolved", "outside-graph"]);
    assert.equal(violations.filter(v => v.rule === "untracked-import").length, 3);
});

test("detecta ciclos entre módulos y autoimportaciones, también mediante referencias literales diferidas", async t => {
    const { violations } = await scenario(t, {
        "src/ast/A.js": 'void import("./B.mjs");',
        "src/ast/B.mjs": 'export * from "./A.js";',
        "src/ast/Self.js": 'import "./Self.js";'
    });
    const pair = expectViolation(violations, "cycle", "src/ast/A.js");
    assert.match(pair.message, /src\/ast\/B\.mjs/u);
    expectViolation(violations, "cycle", "src/ast/Self.js");
});

test("una fuente TypeScript no escaneada no se acepta silenciosamente", async t => {
    await assert.rejects(scenario(t, {
        "frontend/src/preview/Unsupported.tsx": "export const view = <span />;"
    }), /TypeScript: frontend\/src\/preview\/Unsupported\.tsx/u);
});

async function scenario(t, overrides, dependencies = packages) {
    const parent = path.resolve(os.tmpdir());
    const prefix = "clrs-module-boundaries-";
    const root = await mkdtemp(path.join(parent, prefix));
    t.after(async () => {
        assert.equal(path.dirname(root), parent);
        assert.ok(path.basename(root).startsWith(prefix));
        await rm(root, { recursive: true, force: true });
    });
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    const files = {
        ...Object.fromEntries(Object.keys(apiEntries).map(entry => [entry, "export {};"])),
        "frontend/src/main.jsx": "export {};",
        ...overrides
    };
    for (const [file, source] of Object.entries(files)) {
        const destination = path.join(root, file);
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, source, "utf8");
    }
    const graph = await collectModuleGraph(root);
    return { root, graph, violations: checkModuleBoundaries(graph, dependencies) };
}

function expectViolation(violations, rule, file, line) {
    const violation = violations.find(v => v.rule === rule && v.file === file && (line == null || v.line === line));
    assert.ok(violation, rule + " en " + file + (line == null ? "" : ":" + line) + ": " + JSON.stringify(violations));
    return violation;
}
