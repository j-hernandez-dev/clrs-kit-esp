import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import {
    CLRS_CLI_PROGRAM_SOURCE,
    CLRS_CLI_PROJECT,
    CLRS_GUI_PROJECT
} from "../getting-started/CLRSExampleProject.js";
import { EXTENSION_ID } from "../config/ExtensionConfiguration.js";
import { columnForNewFile, targetUri } from "./CommandTarget.js";
import { createTestFile } from "./CreateTestFile.js";
import {
    createWorkspaceCapabilities,
    WorkspaceCapability
} from "../security/WorkspaceCapabilities.js";

export const CLRS_WALKTHROUGH_ID =
    "clrsGettingStarted";

export const CLRS_GETTING_STARTED_COMMANDS =
    Object.freeze({
        OPEN_WALKTHROUGH:
            "CLRS.openWalkthrough",
        CREATE_PROGRAM:
            "CLRS.createFirstProgram",
        CREATE_TEST_FILE:
            "CLRS.createTestFile",
        CREATE_CLI_PROJECT:
            "CLRS.createExampleProject",
        CREATE_GUI_PROJECT:
            "CLRS.createGuiProject"
    });

export const CLRS_FIRST_PROGRAM_SOURCE =
    CLRS_CLI_PROGRAM_SOURCE;

/**
 * Registra las acciones utilizadas por el Walkthrough nativo. El primer
 * programa permanece sin guardar para que el usuario elija su ubicación.
 */
export function registerGettingStartedCommands(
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
        options.languageId ??
        "clrs-es";
    const capabilities = options.capabilities ?? createWorkspaceCapabilities(vscode.workspace);
    const documentResolver = requirePort(options.documentResolver, "clrsDocumentResolver", ["getEditor"]);
    lifecycle.add(
        vscode.commands.registerCommand(
            CLRS_GETTING_STARTED_COMMANDS
                .OPEN_WALKTHROUGH,
            () =>
                vscode.commands
                    .executeCommand(
                        "workbench.action.openWalkthrough",
                        `${EXTENSION_ID}#${CLRS_WALKTHROUGH_ID}`,
                        false
                    )
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_PROGRAM,
            () => openStarterDocument({
                vscode,
                language: languageId,
                viewColumn: columnForNewFile(vscode, documentResolver.getEditor()),
                content:
                    CLRS_FIRST_PROGRAM_SOURCE
            })
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_TEST_FILE,
            target => {
                const editor = documentResolver.getEditor(targetUri(target));

                return createTestFile({
                    vscode, languageId, capabilities,
                    document: editor?.document ?? null,
                    viewColumn: columnForNewFile(vscode, editor)
                });
            }
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_CLI_PROJECT,
            () => createProject({
                vscode,
                capabilities,
                project:
                    CLRS_CLI_PROJECT
            })
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_GUI_PROJECT,
            () => createProject({
                vscode,
                capabilities,
                project:
                    CLRS_GUI_PROJECT
            })
        )
    );

    return Object.freeze({
        walkthroughId:
            CLRS_WALKTHROUGH_ID,
        commandIds: Object.freeze(
            Object.values(
                CLRS_GETTING_STARTED_COMMANDS
            )
        )
    });
}

async function createProject({
    vscode,
    capabilities,
    project
}) {
    const denied = capabilities.check(WorkspaceCapability.WRITE_FILES);
    if (denied) { return projectRestricted(vscode, denied); }

    const selection =
        await vscode.window.showOpenDialog({
            canSelectFiles: false,
            canSelectFolders: true,
            canSelectMany: false,
            openLabel: "Usar esta carpeta",
            title:
                `Selecciona una carpeta vacía para el ${project.name.replace("Proyecto", "proyecto")}`
        });

    if (!Array.isArray(selection) ||
        selection.length === 0) {
        return Object.freeze({
            status: "cancelled"
        });
    }

    const projectUri = selection[0];
    const entries =
        await vscode.workspace.fs
            .readDirectory(projectUri);

    if (entries.length > 0) {
        await vscode.window
            .showWarningMessage(
                "La carpeta seleccionada debe estar vacía para crear el proyecto CLRS."
            );

        return Object.freeze({
            status: "not-empty",
            projectUri
        });
    }

    const encoder = new TextEncoder();
    const createdFiles = [];

    for (const file of project.files) {
        const writeDenied = capabilities.check(WorkspaceCapability.WRITE_FILES);
        if (writeDenied) { return projectRestricted(vscode, writeDenied); }

        const fileUri = vscode.Uri.joinPath(
            projectUri,
            file.relativePath
        );

        await vscode.workspace.fs.writeFile(
            fileUri,
            encoder.encode(file.content)
        );
        createdFiles.push(fileUri);
    }

    const openProjectLabel =
        "Abrir en otra ventana";
    const openProgramLabel = "Abrir programa";
    const action = await vscode.window
        .showInformationMessage(
            `${project.name} creado con su programa y sus pruebas.`,
            openProgramLabel,
            openProjectLabel
        );
    const programUri = createdFiles.find(
        uri => uri.path.endsWith(
            "/programa.clrs"
        )
    );

    if (action === openProgramLabel) {
        const document =
            await vscode.workspace
                .openTextDocument(programUri);

        await vscode.window.showTextDocument(
            document,
            {
                preview: false,
                preserveFocus: false
            }
        );
    } else if (action === openProjectLabel) {
        await vscode.commands.executeCommand(
            "vscode.openFolder",
            projectUri,
            true
        );
    }

    return Object.freeze({
        status: "created",
        projectUri,
        files: Object.freeze(createdFiles)
    });
}

function projectRestricted(vscode, error) {
    void vscode.window.showWarningMessage(error.message);
    return Object.freeze({ status: "restricted", code: error.code });
}

async function openStarterDocument({
    vscode,
    language,
    viewColumn,
    content
}) {
    const document =
        await vscode.workspace
            .openTextDocument({
                language,
                content
            });

    await vscode.window.showTextDocument(
        document,
        {
            viewColumn,
            preview: false,
            preserveFocus: false
        }
    );

    return document;
}
