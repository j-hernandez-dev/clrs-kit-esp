import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { BROKER95_GLOBAL_CONVERSATION_KEY } from "../../extension/adapters/VSCodeGlobalStateBrokerConversationRepository.js";
import { BROKER95_GLOBAL_STATE_KEY } from "../../extension/adapters/VSCodeGlobalStateBrokerGameRepository.js";
import { BROKER95_GLOBAL_SETTINGS_KEY } from "../../extension/adapters/VSCodeGlobalStateBrokerSettingsRepository.js";
import { BROKER95_PROVIDER_API_KEY_SECRET_PREFIX } from "../../extension/adapters/VSCodeSecretStorageBrokerCredentialRepository.js";
import { DEFAULT_CLI_CONFIGURATION } from "../../src/application/config/CliConfiguration.js";
import { BROKER_SETTINGS_SCHEMA_VERSION } from "../../src/broker95/configuration/BrokerSettings.js";
import { BROKER_SETTINGS_SNAPSHOT_VERSION } from "../../src/broker95/configuration/BrokerSettingsSerializer.js";
import { BROKER_CONVERSATION_SNAPSHOT_VERSION } from "../../src/broker95/conversation/BrokerConversationSerializer.js";
import { BROKER_CONVERSATION_SCHEMA_VERSION } from "../../src/broker95/conversation/BrokerConversationState.js";
import { BROKER_GAME_SCHEMA_VERSION } from "../../src/broker95/core/BrokerGameState.js";
import {
    BROKER_LLM_PROTOCOL_ID,
    BROKER_LLM_PROTOCOL_VERSION,
    BrokerLLMOperation,
    getBrokerLLMOperationDescriptor
} from "../../src/broker95/llm/BrokerLLMProtocol.js";
import { listBrokerLLMProviderDescriptors } from "../../src/broker95/llm/BrokerLLMProvider.js";
import { BROKER_GAME_SNAPSHOT_VERSION } from "../../src/broker95/persistence/BrokerGameStateSerializer.js";
import {
    BROKER_PROTOCOL_ID,
    BROKER_PROTOCOL_VERSION,
    BrokerHostMessageType,
    BrokerWebviewMessageType
} from "../../src/broker95/protocol/BrokerProtocolTypes.js";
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
import {
    CLRS_TEST_DOCUMENT_SUFFIX,
    CLRS_TEST_DOCUMENT_VERSION
} from "../../src/testing/declarative/CLRSTestDocumentDecoder.js";
import {
    CLRS_TEST_LIMITS,
    CLRSTestComparison,
    CLRSTestFailureKind,
    CLRSTestResultStatus
} from "../../src/testing/domain/CLRSTestTypes.js";

export async function collectPublicContracts(root) {
    const manifest = await readJson(root, "package.json");
    const {
        languages, commands, menus, grammars, snippets, configurationDefaults,
        jsonValidation, debuggers, breakpoints, walkthroughs, chatInstructions
    } = manifest.contributes;
    const testSchemaPath = jsonValidation.find(item =>
        item.fileMatch === `*${CLRS_TEST_DOCUMENT_SUFFIX}`).url;
    const testSchema = await readJson(root, testSchemaPath);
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
            suffix: CLRS_TEST_DOCUMENT_SUFFIX,
            version: CLRS_TEST_DOCUMENT_VERSION,
            schemaPath: testSchemaPath,
            schemaSha256: jsonDigest(testSchema),
            comparisons: Object.values(CLRSTestComparison),
            resultStatuses: Object.values(CLRSTestResultStatus),
            failureKinds: Object.values(CLRSTestFailureKind),
            limits: CLRS_TEST_LIMITS
        },
        javascriptExport: {
            profiles: Object.values(JavaScriptExportProfiles),
            parentDirectory: JAVASCRIPT_EXPORT_ROOT_DIRECTORY,
            exampleCli: exportExample(cli, []),
            exampleGui: exportExample(gui, [gui.preparePackableFile, gui.bootstrapFile])
        },
        broker95: {
            storage: {
                game: {
                    key: BROKER95_GLOBAL_STATE_KEY,
                    modelVersion: BROKER_GAME_SCHEMA_VERSION,
                    snapshotVersion: BROKER_GAME_SNAPSHOT_VERSION
                },
                settings: {
                    key: BROKER95_GLOBAL_SETTINGS_KEY,
                    modelVersion: BROKER_SETTINGS_SCHEMA_VERSION,
                    snapshotVersion: BROKER_SETTINGS_SNAPSHOT_VERSION
                },
                conversation: {
                    key: BROKER95_GLOBAL_CONVERSATION_KEY,
                    modelVersion: BROKER_CONVERSATION_SCHEMA_VERSION,
                    snapshotVersion: BROKER_CONVERSATION_SNAPSHOT_VERSION
                },
                credentialKeyPrefix: BROKER95_PROVIDER_API_KEY_SECRET_PREFIX
            },
            webviewProtocol: {
                id: BROKER_PROTOCOL_ID,
                version: BROKER_PROTOCOL_VERSION,
                webviewToHost: Object.values(BrokerWebviewMessageType),
                hostToWebview: Object.values(BrokerHostMessageType)
            },
            llmProtocol: {
                id: BROKER_LLM_PROTOCOL_ID,
                version: BROKER_LLM_PROTOCOL_VERSION,
                operations: Object.fromEntries(Object.values(BrokerLLMOperation)
                    .map(operation => [operation, getBrokerLLMOperationDescriptor(operation)])),
                providers: listBrokerLLMProviderDescriptors()
                    .map(({ id, credentialKind, endpointKind }) => ({ id, credentialKind, endpointKind }))
            }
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
