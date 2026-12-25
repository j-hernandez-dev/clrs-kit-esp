import { createHash } from "node:crypto";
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
import { ExecutionTraceStatus } from "../../src/runtime/ExecutionTraceService.js";
import {
    CLRS_GUI_STANDARD_SYMBOLS,
    CLRS_STANDARD_SYMBOLS,
    JAVASCRIPT_GLOBAL_SYMBOLS
} from "../../src/semantic/StandardSymbols.js";
import { GUI_CONTRACT, NODE_GTK_RUNTIME_DEPENDENCY } from "../../src/standard-library/gui/GuiContract.js";
import { CASES_PREFIX, TEST_FILE_SUFFIX, TEST_PREFIX } from "../../src/standard-library/testing/TestConventions.js";
import { TESTING_FUNCTION_DEFINITIONS } from "../../src/standard-library/testing/TestingFunctionCatalog.js";
import { TestDiagnosticCode, TestStatus } from "../../src/testing/index.js";
import { TEST_SESSION_LIMITS } from "../../src/testing/TestSessionProcess.js";

export async function collectPublicContracts(root) {
    const manifest = await readJson(root, "package.json");
    const {
        languages, commands, menus, grammars, snippets, configurationDefaults,
        debuggers, breakpoints, walkthroughs, chatInstructions
    } = manifest.contributes;
    const cli = createCliJavaScriptProjectDescriptor(path.join(root, "Programa de ejemplo.clrs"));
    const gui = createPortableJavaScriptProjectDescriptor(path.join(root, "Programa de ejemplo.clrs"));

    return {
        schemaVersion: 1,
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
            sampleDiagnostics: collectSampleDiagnostics(),
            standardFunctions: [...CLRS_STANDARD_SYMBOLS].sort(),
            guiFunctions: [...CLRS_GUI_STANDARD_SYMBOLS].sort(),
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
            functions: Object.keys(TESTING_FUNCTION_DEFINITIONS).sort(),
            resultStatuses: Object.values(TestStatus),
            diagnostics: Object.values(TestDiagnosticCode),
            limits: TEST_SESSION_LIMITS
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

function jsonDigest(value) {
    const canonical = JSON.stringify(value, (_, item) =>
        item && typeof item === "object" && !Array.isArray(item)
            ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
            : item);
    return createHash("sha256").update(canonical).digest("hex");
}

async function readJson(root, relative) {
    return JSON.parse(await readFile(path.join(root, relative), "utf8"));
}
