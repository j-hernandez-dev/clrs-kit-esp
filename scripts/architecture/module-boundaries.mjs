import path from "node:path";
import {
    apiEntries,
    approvedBrowserPackages,
    coreDependencies
} from "./module-policy.mjs";

const FRONTEND = "frontend/src";
const SHARED_API = "src/api/shared";
const HOST_API = "src/api/host";
const GUI_RUNTIME = "src/runtime/gui";
const GUI_PROBE = GUI_RUNTIME + "/GuiEnvironmentProbe.js";
const EDIT_SCHEMA = "src/diagram/editing/DiagramEditSchema.js";
const COST_REPORT = "src/complex/report";
const BROKER_GAME_MESSAGES = "extension/broker95/BrokerGameMessageHandler.js";
const BROKER_CIPHER_MESSAGES = "extension/broker95/BrokerCipherMessageHandler.js";
const BROKER_PROVIDER_COMPOSITION = "extension/composition/registerBrokerProviderAdapters.js";
const BROKER_HOST_ONLY = [
    "src/broker95/application", "src/broker95/contracts", "src/broker95/economy",
    "src/broker95/persistence", "src/broker95/submission",
    "src/broker95/core/BrokerStateTransition.js",
    "src/broker95/configuration/BrokerConfigurationService.js",
    "src/broker95/llm/BrokerLearningPromptProjection.js",
    "src/broker95/llm/BrokerLLMPrompt.js",
    "src/broker95/llm/BrokerLLMPort.js",
    "src/broker95/llm/BrokerLLMProviderRegistry.js",
    "src/broker95/llm/BrokerLLMResiliencePolicy.js",
    "src/broker95/conversation/BrokerConversationSession.js",
    "src/broker95/conversation/BrokerConversationService.js"
];
const COST_REPORT_VALUES = new Set([
    "src/complex/asymptotic/AsymptoticAnalysis.js",
    "src/complex/asymptotic/AsymptoticOrder.js",
    "src/complex/asymptotic/GrowthTerm.js",
    "src/errors/ComplexAnalysisError.js",
    "src/errors/LanguageError.js",
    // Constantes de nombres públicos, sin dependencias ni análisis.
    "src/standard-library/LibraryNames.js"
]);
const LANGUAGE_CORE = new Set(["ast", "language", "lexer", "parser", "semantic"]);
const EXECUTION_AREAS = ["src/compiler", "src/infrastructure", "src/runtime", GUI_RUNTIME];
const EMITTER_ROOTS = new Set([
    "src/compiler/JavaScriptGenerator.js", "src/compiler/GenerationContext.js",
    "src/compiler/JavaScriptIdentifierResolver.js", "src/compiler/gui/GuiJavaScriptAssembly.js"
]);
const PASSIVE_ASSET = /\.(?:css|gif|ico|jpe?g|png|svg|webp|woff2?)$/u;

export function checkModuleBoundaries(graph, { rootPackages, frontendPackages }) {
    const violations = [];
    const modules = new Map(graph.modules.map(module => [module.file, module]));
    const browserPaths = tracePaths(modules, file => inside(file, FRONTEND) || inside(file, SHARED_API));
    const diagramViewPaths = tracePaths(modules, file => file === FRONTEND + "/DiagramRoot.jsx");
    const diagramProjectionPaths = tracePaths(modules, file => inside(file, "src/diagram/model") || inside(file, "src/diagram/execution"));
    const costReportPaths = tracePaths(modules, file => inside(file, COST_REPORT));
    const languagePaths = tracePaths(modules, file => LANGUAGE_CORE.has(areaOf(file)) ||
        file === SHARED_API + "/standard-library.js" ||
        inside(file, "src/standard-library"));
    const emitterPaths = tracePaths(modules, file => EMITTER_ROOTS.has(file) ||
        inside(file, "src/compiler/visitors") ||
        (inside(file, "src/compiler/runtime") && file !== "src/compiler/runtime/CliTraceConfiguration.js"));
    const browserPackages = new Set(approvedBrowserPackages.filter(name =>
        name === "chevrotain" ? rootPackages.includes(name) : frontendPackages.includes(name)));
    const registeredRootPackages = new Set(rootPackages);

    for (const file of Object.keys(apiEntries)) {
        if (!modules.has(file)) {
            violations.push(finding("missing-api", file, "Falta una entrada pública declarada."));
        }
    }
    for (const cycle of graph.summary.cycles) {
        violations.push(finding("cycle", cycle[0], "Ciclo entre módulos: " + cycle.join(", ")));
    }

    for (const { file, references } of graph.modules) {
        const owner = areaOf(file);
        const isApi = owner === "api";
        const fromCore = inside(file, "src");
        const fromBrowser = inside(file, FRONTEND);
        const browser = browserPaths.has(file);
        // Este módulo sólo proporciona source serializable al generador GUI;
        // sus operaciones nativas se ejecutan en el hijo, nunca al ensamblar.
        const emitter = emitterPaths.has(file) && file !== GUI_PROBE;
        if (fromCore && (isApi ? !Object.hasOwn(apiEntries, file) : !Object.hasOwn(coreDependencies, owner))) {
            violations.push(finding("unknown-owner", file, "Declara el área o API en module-policy.mjs."));
        }

        for (const ref of references) {
            const report = (rule, message, withBrowserPath = false) => {
                const chain = withBrowserPath ? " Ruta: " + dependencyPath(browserPaths, file) + "." : "";
                violations.push(finding(rule, file, message + chain, ref));
            };
            if (ref.category === "module") {
                const target = ref.target;
                const isCoreTarget = inside(target, "src");
                const isApiTarget = inside(target, "src/api");
                const isPublicTarget = Object.hasOwn(apiEntries, target);
                if (isApi) {
                    if (ref.kind !== "reexport" || !apiEntries[file]?.includes(areaOf(target)) || !isCoreTarget) {
                        report("api-owner", "Usa reexportaciones nombradas de las áreas autorizadas para esta API.");
                    }
                } else if (fromCore) {
                    const targetOwner = areaOf(target);
                    if (!isCoreTarget || isApiTarget) {
                        report("core-direction", "El núcleo no depende de las fachadas ni de sus consumidores.");
                    } else if (targetOwner !== owner && !coreDependencies[owner]?.includes(targetOwner) &&
                        !allowedGuiBoundary(file, target)) {
                        report("core-area", "Dependencia entre áreas no autorizada: " + owner + " → " + targetOwner + ".");
                    }
                } else if (fromBrowser && !inside(target, FRONTEND) &&
                    !(isPublicTarget && inside(target, SHARED_API))) {
                    report("browser-entry", "El navegador sólo puede cruzar la frontera por una API compartida.");
                } else if (!fromBrowser && !fromCore && !inside(target, "extension") && !isPublicTarget) {
                    report("host-entry", "El Extension Host sólo puede cruzar la frontera por una API pública.");
                }
                if (browser && !fromBrowser && (inside(target, "extension") || inside(target, HOST_API))) {
                    report("browser-host", "Una dependencia del navegador alcanza código exclusivo del host.", true);
                }
                if (browser && inside(target, GUI_RUNTIME)) {
                    report("browser-runtime", "El runtime GTK pertenece al proceso Node, no al navegador.", true);
                }
                if (browser && BROKER_HOST_ONLY.some(area => target === area || inside(target, area))) {
                    report("browser-broker-authority", "El Webview de BROKER.95 sólo consume proyecciones; las transiciones y el almacenamiento pertenecen al Host.", true);
                }
                if ((file === BROKER_GAME_MESSAGES || file === BROKER_CIPHER_MESSAGES) &&
                    (inside(target, "extension/adapters") || inside(target, "extension/composition") ||
                        (file !== target && [BROKER_GAME_MESSAGES, BROKER_CIPHER_MESSAGES].includes(target)))) {
                    report("broker-message-ports", "Los manejadores se componen mediante puertos, sin importar al otro manejador ni adaptadores.");
                }
                if (inside(target, "extension/adapters") && /Broker95(?:LLMAdapter|LocalService)\.js$/u.test(target) &&
                    file !== BROKER_PROVIDER_COMPOSITION) {
                    report("broker-provider-composition", "La composición de proveedores es el punto de registro de sus adaptadores concretos.");
                }
                const diagramAuthority = inside(target, "src/diagram/document") ||
                    (inside(target, "src/diagram/editing") && target !== EDIT_SCHEMA);
                const languageParser = ["language", "lexer", "parser"].includes(areaOf(target));
                if (browser && diagramAuthority) {
                    report("browser-diagram-edit", "Las capturas y los planes de edición pertenecen al Host.", true);
                }
                if (diagramViewPaths.has(file) && languageParser) {
                    report("diagram-view-parser", "La vista consume la proyección del Host sin volver a analizar la fuente. Ruta: " +
                        dependencyPath(diagramViewPaths, file) + " → " + target + ".");
                }
                if (diagramProjectionPaths.has(file) && (diagramAuthority || languageParser || EXECUTION_AREAS.some(area => inside(target, area)))) {
                    report("diagram-model-purity", "El modelo y la proyección de trazas no dependen del parser, la edición ni la ejecución. Ruta: " +
                        dependencyPath(diagramProjectionPaths, file) + " → " + target + ".");
                }
                if (inside(file, "src/complex") && !inside(file, COST_REPORT) && inside(target, COST_REPORT)) {
                    report("cost-analysis-presentation", "El análisis de costo no depende de la presentación del informe.");
                }
                if (costReportPaths.has(file) && !inside(target, COST_REPORT) &&
                    !inside(target, "src/complex/algebra") && !COST_REPORT_VALUES.has(target)) {
                    report("cost-report-consumer", "El informe consume resultados y utilidades de representación, sin recalcular el análisis. Ruta: " +
                        dependencyPath(costReportPaths, file) + " → " + target + ".");
                }
                if (inside(file, "src/runtime") && !inside(file, GUI_RUNTIME) && inside(target, GUI_RUNTIME)) {
                    report("runtime-direction", "Los contratos de traza no dependen del runtime GTK.");
                }
                if (languagePaths.has(file) && EXECUTION_AREAS.some(area => inside(target, area)) &&
                    !EXECUTION_AREAS.some(area => inside(file, area))) {
                    report("language-runtime", "El lenguaje y el catálogo no dependen de la ejecución. Ruta: " +
                        dependencyPath(languagePaths, file) + " → " + target + ".");
                }
                if (emitter && ["src/infrastructure", "src/application", "src/compiler/adapters",
                    "src/compiler/services", "src/compiler/export"].some(area => inside(target, area))) {
                    report("generator-io", "La emisión de JavaScript no depende de escritura ni de procesos. Ruta: " +
                        dependencyPath(emitterPaths, file) + " → " + target + ".");
                }
            } else if (ref.category === "computed") {
                // Excepción existente: el host nativo resuelve el binding GTK físicamente antes de cargarlo.
                if (browser || file !== GUI_PROBE || ref.kind !== "dynamic-import") {
                    report("untracked-import", "La dependencia debe tener un destino literal verificable.", browser);
                }
            } else if (ref.category === "unresolved" || ref.category === "outside-graph") {
                if (ref.category !== "outside-graph" || !fromBrowser ||
                    !inside(ref.target, FRONTEND) || !PASSIVE_ASSET.test(ref.target) || ref.kind !== "import") {
                    report("untracked-import", "No se pudo resolver como un módulo del grafo o un recurso estático local.");
                }
            } else if (isApi) {
                report("api-owner", "Una API sólo reexporta símbolos de módulos propios del núcleo.");
            } else if (ref.category === "node") {
                if (emitter) {
                    report("generator-io", "La emisión de JavaScript no puede importar APIs nativas de Node.js.");
                }
                if (browser) {
                    report("browser-platform", "El navegador no puede importar módulos nativos de Node.js.", true);
                } else if (fromCore && !allowsNode(file, owner, ref.specifier)) {
                    report("core-platform", "El código dependiente de Node.js pertenece a un área del host.");
                }
            } else {
                const dependency = packageName(ref.specifier);
                if (browser && (
                    !browserPackages.has(dependency) || dependency === "node-gtk" || dependency === "vscode"
                )) {
                    report("browser-platform", "Paquete no autorizado para el navegador.", true);
                } else if (dependency === "vscode" &&
                    (file !== "extension/extension.js" || ref.specifier !== "vscode")) {
                    report("vscode-entry", "Sólo la raíz de activación importa VS Code; los adaptadores reciben su API.");
                } else if (!browser && dependency !== "vscode" && !registeredRootPackages.has(dependency)) {
                    report("unknown-package", "Usa un paquete de producción declarado o una ruta relativa verificable.");
                }
            }
        }
    }
    return violations;
}

function inside(file, prefix) {
    return file.startsWith(prefix + "/");
}

function allowedGuiBoundary(file, target) {
    return (inside(file, GUI_RUNTIME) && inside(target, "src/standard-library")) ||
        (inside(file, "src/infrastructure/gui") && inside(target, GUI_RUNTIME));
}

function areaOf(file) {
    return inside(file, "src") ? file.split("/")[1] : null;
}

function allowsNode(file, owner, specifier) {
    return ["compiler", "copilot", "infrastructure", "performance", "testing"].includes(owner) ||
        inside(file, "src/application/adapters") || inside(file, "src/application/composition") ||
        inside(file, GUI_RUNTIME) ||
        (owner === "broker95" && ["node:crypto", "crypto"].includes(specifier));
}

function packageName(specifier) {
    // Excluye alias, URLs, rutas absolutas y virtuales. Admite subrutas de paquetes aprobados.
    const match = /^(?<name>(?:@[a-z0-9_.-]+\/)?[a-z0-9_-][a-z0-9_.-]*)(?:\/[a-z0-9_.-]+)*$/iu.exec(specifier);
    if (!match || specifier.split("/").some(part => part === "." || part === "..")) { return null; }
    return match.groups.name;
}

function tracePaths(modules, isEntry) {
    const paths = new Map();
    const queue = [];
    for (const file of modules.keys()) {
        if (isEntry(file)) {
            queue.push(file);
            paths.set(file, null);
        }
    }
    for (const file of queue) {
        for (const ref of modules.get(file).references) {
            if (ref.category !== "module" || paths.has(ref.target)) { continue; }
            paths.set(ref.target, file);
            queue.push(ref.target);
        }
    }
    return paths;
}

function dependencyPath(paths, file) {
    const chain = [file];
    while (paths.get(file)) {
        file = paths.get(file);
        chain.push(file);
    }
    return chain.reverse().join(" → ");
}

function finding(rule, file, message, ref = {}) {
    return { rule, file, line: ref.line, dependency: ref.specifier ?? ref.kind, message };
}

export function formatBoundaryViolation(projectRoot, violation) {
    const file = path.join(projectRoot, violation.file);
    const line = violation.line == null ? "" : ":" + violation.line;
    const dependency = violation.dependency ? " (" + violation.dependency + ")" : "";
    return file + line + " [" + violation.rule + "] " + violation.message + dependency;
}
