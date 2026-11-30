import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";

/**
 * Registra los comandos públicos conservando sus identificadores históricos.
 * La función no construye dependencias ni posee su ciclo de vida.
 */
export function registerCodeCommands(
    context,
    options = {}
) {
    const vscode =
        requireObject(
            options.vscodeApi,
            "vscodeApi"
        );
    const controller =
        requirePort(
            options.controller,
            "codeCommandController",
            [
                "runProgram",
                "stopProgram",
                "copyCostExpression",
                "toggleCost",
                "generateJavaScript"
            ]
        );
    const codeLensProvider =
        requirePort(
            options.codeLensProvider,
            "codeLensProvider",
            ["refresh", "provideCodeLenses"]
        );
    const costDecorator =
        requirePort(
            options.costDecorator,
            "costDecorator",
            ["update"]
        );
    const viewState =
        requireObject(
            options.viewState,
            "viewState"
        );
    const lifecycle =
        requirePort(
            options.lifecycle,
            "extensionLifecycle",
            ["add"]
        );
    const languageId =
        options.config.languageId;

    function updateDecorations() {
        const editor =
            vscode.window.activeTextEditor;

        if (
            !editor ||
            editor.document.languageId !==
                languageId
        ) {
            return;
        }

        costDecorator.update(editor);
    }

    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.runCode",
            () =>
                controller.runProgram(
                    context.extensionPath
                )
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.stopCode",
            () => controller.stopProgram()
        )
    );
    lifecycle.add(
        vscode.languages
            .registerCodeLensProvider(
                { language: languageId },
                codeLensProvider
            )
    );
    lifecycle.add(
        vscode.window
            .onDidChangeActiveTextEditor(
                updateDecorations
            )
    );
    lifecycle.add(
        vscode.workspace
            .onDidChangeTextDocument(
                updateDecorations
            )
    );
    lifecycle.add(
        vscode.window
            .onDidChangeVisibleTextEditors(
                editors => {
                    for (
                        const editor
                        of editors
                    ) {
                        if (
                            editor.document
                                .languageId ===
                            languageId
                        ) {
                            costDecorator
                                .update(editor);
                        }
                    }
                }
            )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.copyCostExpression",
            text =>
                controller
                    .copyCostExpression(
                        text
                    )
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.toggleCost",
            () =>
                controller.toggleCost(
                    viewState,
                    codeLensProvider,
                    updateDecorations
                )
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.generateCodeDiagram",
            async () => {}
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.generateCode",
            () =>
                controller
                    .generateJavaScript()
        )
    );

    updateDecorations();

    return {
        controller,
        updateDecorations
    };
}
