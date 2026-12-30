import { readFile } from "node:fs/promises";
import path from "node:path";

import { DEFAULT_CLI_CONFIGURATION } from "../../src/application/config/CliConfiguration.js";
import { JavaScriptExportProfiles } from "../../src/compiler/export/JavaScriptExportProfile.js";
import {
    JAVASCRIPT_EXPORT_ROOT_DIRECTORY,
    createCliJavaScriptProjectDescriptor,
    createPortableJavaScriptProjectDescriptor
} from "../../src/compiler/export/JavaScriptProjectDescriptor.js";
import {
    DIAGRAM_EDIT_FIELD_SCHEMA,
    DIAGRAM_NODE_EDIT_OPERATIONS
} from "../../src/diagram/editing/DiagramEditSchema.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { KEYWORDS, LITERALS, OPERATORS, PUNCTUATION } from "../../src/lexer/tokens/Index.js";
import { REQUIREMENT_LABELS } from "../../src/requirements/RequirementLabels.js";
import { ExecutionTraceStatus } from "../../src/runtime/ExecutionTraceProtocol.js";
import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../src/semantic/StandardSymbols.js";
import { LIBRARY_MODULE_NAMES, libraryModuleOf, MemoryTypeName } from "../../src/standard-library/LibraryNames.js";
import { CLRS_STANDARD_LIBRARY_CONTRACT_NAMES } from "../../src/standard-library/StandardLibraryContracts.js";
import { GUI_CONTRACT, NODE_GTK_RUNTIME_DEPENDENCY } from "../../src/standard-library/gui/GuiContract.js";
import { CASES_PREFIX, TEST_FILE_SUFFIX, TEST_PREFIX } from "../../src/standard-library/testing/TestConventions.js";
import { TestDiagnosticCode, TestStatus } from "../../src/testing/index.js";
import { TEST_SESSION_LIMITS } from "../../src/testing/TestSessionProcess.js";

export async function collectPublicContracts(root) {
    const manifest = await readJson(root, "package.json");
    const {
        languages, commands, menus, grammars, snippets, configuration, configurationDefaults,
        debuggers, breakpoints, walkthroughs, chatInstructions
    } = manifest.contributes;
    const cli = createCliJavaScriptProjectDescriptor(path.join(root, "Programa de ejemplo.clrs"));
    const gui = createPortableJavaScriptProjectDescriptor(path.join(root, "Programa de ejemplo.clrs"));

    return {
        schemaVersion: 2,
        extension: {
            id: `${manifest.publisher}.${manifest.name}`,
            version: manifest.version,
            engine: manifest.engines.vscode,
            main: manifest.main,
            activationEvents: manifest.activationEvents,
            languages,
            commands: commands.map(({ command, title }) => ({ command, title })),
            menus,
            grammars,
            snippets,
            settings: Object.entries(configuration.properties).map(([id, { type, default: initial, scope }]) =>
                ({ id, type, default: initial, scope })),
            configurationDefaults,
            walkthroughs: walkthroughs.map(({ id, steps }) => ({
                id,
                steps: steps.map(({ id: stepId, completionEvents }) => ({ id: stepId, completionEvents }))
            })),
            chatInstructions,
            breakpoints,
            debuggers: debuggers.map(({ type, languages, initialConfigurations, configurationAttributes }) =>
                ({ type, languages, initialConfigurations, configurationAttributes }))
        },
        language: {
            vocabulary: {
                keywords: KEYWORDS.map(token => token.LABEL),
                literals: LITERALS.map(token => token.LABEL),
                operators: [...OPERATORS, ...PUNCTUATION].map(token => token.LABEL)
            },
            sampleDiagnostics: collectSampleDiagnostics(),
            libraries: Object.fromEntries(LIBRARY_MODULE_NAMES.map(library => [
                library,
                CLRS_STANDARD_LIBRARY_CONTRACT_NAMES.filter(name => libraryModuleOf(name) === library).sort()
            ])),
            memoryTypes: Object.values(MemoryTypeName),
            recognizedJavaScriptGlobals: [...JAVASCRIPT_GLOBAL_SYMBOLS].sort(),
            guiContractVersion: GUI_CONTRACT.schemaVersion,
            guiDependency: {
                package: NODE_GTK_RUNTIME_DEPENDENCY.name,
                version: NODE_GTK_RUNTIME_DEPENDENCY.version,
                minimumGtkVersion: NODE_GTK_RUNTIME_DEPENDENCY.minimumGtkVersion,
                supportedNodeMajors: NODE_GTK_RUNTIME_DEPENDENCY.supportedNodeMajors
            }
        },
        runtime: {
            cliExitCodes: DEFAULT_CLI_CONFIGURATION,
            traceStatuses: Object.values(ExecutionTraceStatus)
        },
        diagramEditing: {
            operations: Object.values(DIAGRAM_NODE_EDIT_OPERATIONS),
            fieldsByFigure: DIAGRAM_EDIT_FIELD_SCHEMA
        },
        testing: {
            suffix: TEST_FILE_SUFFIX,
            testPrefix: TEST_PREFIX,
            casesPrefix: CASES_PREFIX,
            resultStatuses: Object.values(TestStatus),
            diagnostics: Object.values(TestDiagnosticCode),
            limits: TEST_SESSION_LIMITS
        },
        requirements: {
            labels: Object.fromEntries([...REQUIREMENT_LABELS].map(([name, { role }]) => [name, role]))
        },
        javascriptExport: {
            profiles: Object.values(JavaScriptExportProfiles),
            parentDirectory: JAVASCRIPT_EXPORT_ROOT_DIRECTORY,
            exampleCli: exportExample(cli, []),
            exampleGui: exportExample(gui, [gui.preparePackableFile, gui.bootstrapFile])
        }
    };
}

function collectSampleDiagnostics() {
    const service = new LanguageDiagnosticsService();
    const samples = {
        lexical: "escribir @",
        syntactic: "escribir )",
        semantic: "escribir variableAusente"
    };
    return Object.fromEntries(Object.entries(samples).map(([name, source]) => {
        const result = service.analyze(source);
        if (result.ok || result.diagnostics.length === 0) {
            throw new Error(`La muestra diagnóstica ${name} ha dejado de producir un error.`);
        }
        return [name, { source, diagnostics: result.diagnostics }];
    }));
}

function exportExample(descriptor, helperFiles) {
    return {
        directoryName: descriptor.directoryName,
        files: [descriptor.entryFile, ...helperFiles, "package.json", "package-lock.json"],
        manifest: descriptor.manifest
    };
}

async function readJson(root, relative) {
    return JSON.parse(await readFile(path.join(root, relative), "utf8"));
}
