import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import { TEST_FILE_SUFFIX } from "../../src/api/shared/standard-library.js";
import {
    resolveCLRSContextualStart
} from "../getting-started/CLRSContextualStart.js";
import { describeSdkProblem } from "../sdk/SdkRemedies.js";

export const CLRS_CONTEXTUAL_START_COMMAND =
    "CLRS.openContextualStart";

const IGNORED_FOLDERS =
    "**/{node_modules,.git,.clrs}/**";
const TEST_FILES = `**/*${TEST_FILE_SUFFIX}`;

export function registerContextualStartCommands(
    options = {}
) {
    const vscode = requireObject(
        options.vscodeApi,
        "vscodeApi"
    );
    const lifecycle = requirePort(
        options.lifecycle,
        "extensionLifecycle",
        ["add"]
    );
    const languageId =
        options.languageId ?? "clrs-es";
    const sdk = requirePort(options.sdk, "sdk", ["find"]);
    const documentResolver = requirePort(options.documentResolver, "clrsDocumentResolver", ["getDocument"]);
    const registration =
        vscode.commands.registerCommand(
            CLRS_CONTEXTUAL_START_COMMAND,
            () => openContextualStart({
                vscode,
                languageId,
                sdk,
                activeDocument: documentResolver.getDocument()
            })
        );

    lifecycle.add(registration);

    return Object.freeze({
        commandId:
            CLRS_CONTEXTUAL_START_COMMAND
    });
}

async function openContextualStart({
    vscode,
    languageId,
    sdk,
    activeDocument
}) {
    const [programUris, testUris, sdkProblem] =
        await Promise.all([
            vscode.workspace.findFiles(
                "**/*.clrs",
                `{${IGNORED_FOLDERS},${TEST_FILES}}`,
                1
            ),
            vscode.workspace.findFiles(
                TEST_FILES,
                IGNORED_FOLDERS,
                1
            ),
            sdk.find().then(() => null, describeSdkProblem)
        ]);
    const contextualStart =
        resolveCLRSContextualStart({
            activeDocument,
            programUris,
            testUris,
            languageId,
            sdkProblem
        });
    const selected =
        await vscode.window.showQuickPick(
            contextualStart.actions,
            {
                title: contextualStart.title,
                placeHolder:
                    contextualStart.placeHolder,
                matchOnDescription: true
            }
        );

    if (selected == null) {
        return Object.freeze({
            status: "cancelled",
            state: contextualStart.state
        });
    }

    if (selected.kind === "document") {
        const document =
            await vscode.workspace
                .openTextDocument(
                    selected.documentUri
                );

        await vscode.window.showTextDocument(
            document,
            {
                preview: false,
                preserveFocus: false
            }
        );
    } else {
        await vscode.commands.executeCommand(
            selected.commandId,
            ...selected.arguments
        );
    }

    return Object.freeze({
        status: "selected",
        state: contextualStart.state,
        action: selected.kind === "document"
            ? selected.documentUri.toString()
            : selected.commandId
    });
}
