import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import * as vscode from "vscode";
import { getDiagramNodes } from "../../src/api/shared/visualization.js";
import { createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft } from "../../frontend/src/editor/DiagramNodeEditorModel.js";

const extensionId =
    "j-hernandez-dev.clrs-kit-esp";

suite("CLRS Kit Español Extension Host", () => {
    let extension;
    let application;
    let sourceUri;
    let hierarchyUri;
    let advancedDebugUri;
    let advancedBreakpointsUri;

    suiteSetup(async function () {
        // Casi todo lo que se comprueba aquí lo da CLRS SDK.
        if (!process.env.CLRS_SDK) { this.skip(); }

        extension =
            vscode.extensions
                .getExtension(extensionId);

        assert.ok(
            extension,
            `No se encontró ${extensionId}.`
        );

        const workspace =
            vscode.workspace
                .workspaceFolders?.[0];

        assert.ok(
            workspace,
            "La prueba requiere el workspace fixture."
        );

        sourceUri = vscode.Uri.joinPath(
            workspace.uri,
            "programa.clrs"
        );
        hierarchyUri = vscode.Uri.joinPath(
            workspace.uri,
            "jerarquia.clrs"
        );
        advancedDebugUri =
            vscode.Uri.joinPath(
                workspace.uri,
                "depuracion-avanzada.clrs"
            );
        advancedBreakpointsUri =
            vscode.Uri.joinPath(
                workspace.uri,
                "breakpoints-avanzados.clrs"
            );
    });

    suiteTeardown(async () => {
        await vscode.commands
            .executeCommand(
                "workbench.action.closeAllEditors"
            );
    });

    test("activa la extensión desde un comando contribuido", async () => {
        const activationResult =
            await vscode.commands
                .executeCommand(
                    "CLRS.toggleCost"
                );

        assert.equal(
            activationResult.ok,
            true
        );
        assert.equal(
            extension.isActive,
            true
        );

        application =
            await extension.activate();

        assert.ok(application);
        followViews(application);
        assert.equal(
            application.config.languageId,
            "clrs-es"
        );
        await application.languageReady;
        assert.equal(application.languageServer.isConnected, true, "No se abrieron las ayudas de CLRS SDK.");

        const commands =
            await vscode.commands
                .getCommands(true);

        for (
            const { command }
            of extension.packageJSON.contributes.commands
        ) {
            assert.ok(
                commands.includes(command),
                `Falta el comando ${command}.`
            );
        }

        assert.ok(
            !commands.includes("CLRS.exportSVG"),
            "El SVG sólo se exporta desde el diagramador."
        );

        if (
            !application
                .viewState.showCost
        ) {
            await vscode.commands
                .executeCommand(
                    "CLRS.toggleCost"
                );
        }
    });

    test("crea las plantillas del inicio guiado como documentos sin guardar", async () => {
        const program =
            await vscode.commands
                .executeCommand(
                    "CLRS.createFirstProgram"
                );

        assert.equal(
            program.languageId,
            "clrs-es"
        );
        assert.equal(
            program.getText(),
            [
                "Principal()",
                "    escribir \"¡Hola mundo!\"",
                ""
            ].join("\n")
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("un programa nuevo se guarda, sigue abierto y es el que se ejecuta", async () => {
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(sourceUri), { preview: false });
        await vscode.commands.executeCommand("CLRS.createFirstProgram");

        const running = vscode.commands.executeCommand("CLRS.runCode");
        let result = null;

        void running.then(value => { result = value; });
        // Acepta el nombre que propone «Guardar como», en la carpeta abierta.
        await waitUntil(async () => {
            await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");

            return result != null;
        }, "El programa no se guardó.");

        const { document } = vscode.window.activeTextEditor;

        try {
            assert.equal(result.ok, true);
            assert.equal(document.isUntitled, false);
            assert.equal(result.value.sourcePath, document.uri.fsPath);
            assert.match(document.getText(), /¡Hola mundo!/u);
            await waitUntil(() => application.executionTraceService.getSnapshot()?.status === "correct", "El programa no terminó.");
        } finally {
            await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
            await vscode.workspace.fs.delete(document.uri);
        }
    });

    test("desde el inicio guiado, el programa y sus pruebas se abren y se guardan al lado, sin taparlo", async () => {
        const { tabGroups } = vscode.window;
        const focusGuide = () => vscode.commands.executeCommand("workbench.action.focusFirstEditorGroup");
        /** Qué hay a la vista en cada lado. De la guía, VS Code no dice nada. */
        const sides = () => tabGroups.all.map(({ activeTab }) => activeTab?.input?.uri == null ? "guía" : path.basename(activeTab.input.uri.path));
        const created = [];

        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        await vscode.commands.executeCommand("CLRS.openWalkthrough");
        await waitUntil(() => tabGroups.activeTabGroup.activeTab != null, "No se abrió el inicio guiado.");
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(sourceUri), { preview: false, viewColumn: vscode.ViewColumn.Two });
        try {
            await focusGuide();
            await waitUntil(() => tabGroups.activeTabGroup.activeTab?.input === undefined, "El inicio guiado no recibió el foco.");
            await vscode.commands.executeCommand("CLRS.createFirstProgram");
            assert.equal(sides()[0], "guía");
            assert.equal(vscode.window.activeTextEditor.viewColumn, vscode.ViewColumn.Two);

            await focusGuide();
            let result = null;

            void vscode.commands.executeCommand("CLRS.runCode").then(value => { result = value; });
            await waitUntil(async () => {
                await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");

                return result != null;
            }, "El programa no se guardó.");
            created.push(vscode.Uri.file(result.value.sourcePath));
            assert.deepEqual(sides(), ["guía", path.basename(result.value.sourcePath)]);
            await waitUntil(() => application.executionTraceService.getSnapshot().status === "correct", "El programa no terminó.");

            await focusGuide();
            const tests = await vscode.commands.executeCommand("CLRS.createTestFile");

            created.push(tests.uri);
            assert.deepEqual([tests.status, sides()], ["created", ["guía", path.basename(tests.uri.path)]]);
        } finally {
            await vscode.commands.executeCommand("workbench.action.closeAllEditors");
            for (const uri of created) { await vscode.workspace.fs.delete(uri); }
        }
    });

    test("un programa se ejecuta con CLRS SDK, y el diagrama recibe sus pasos y sus pruebas", async () => {
        const program = await createMultiFileProgram();
        const folder = path.basename(path.dirname(program.mainUri.fsPath));
        // Con acentos y un signo que las terminales tratan de forma especial.
        const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, "año $nuevo.prueba.clrs");
        const run = async target => {
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(target), { preview: false });

            const result = await vscode.commands.executeCommand("CLRS.runCode");

            assert.equal(result.ok, true, result.errors[0]?.message);
            await waitUntil(() => application.executionTraceService.getSnapshot().status !== "running", "El programa no terminó.");

            return application.executionTraceService.getSnapshot();
        };

        try {
            const trace = await run(program.mainUri);

            assert.equal(trace.status, "correct");
            assert.ok(trace.steps.some(step => step.sourceName === "lib/util.clrs" && step.flow?.kind === "enter"), "Faltan los pasos del archivo incluido.");

            await vscode.workspace.fs.writeFile(uri, Buffer.from(
                `incluir "clrs.lib.tst"\nincluir "./${folder}/lib/util.clrs"\n` +
                "ProbarBien()\n    AfirmarIgual(4, Duplicar(2))\nProbarMal()\n    AfirmarIgual(5, Duplicar(2))\n"));
            assert.equal((await run(uri)).status, "error");

            const { results } = application.testing.resultStore.getSnapshot(uri.fsPath);

            assert.deepEqual(results.map(({ name, status }) => [name, status]), [["ProbarBien", "passed"], ["ProbarMal", "failed"]]);
            assert.ok(results.every(({ steps }) => steps.steps.length > 0));
        } finally {
            await vscode.commands.executeCommand("workbench.action.closeAllEditors");
            await vscode.workspace.fs.delete(uri);
            await program.dispose();
        }
        await waitUntil(() => application.testing.tree.getFile(uri) == null, "El archivo borrado sigue en el panel.");
    });

    test("un programa que no termina se puede detener", async () => {
        const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, `sin-fin-${Date.now()}.clrs`);

        await vscode.workspace.fs.writeFile(uri, Buffer.from("mientras VERDAD\n    x = 1\n"));
        try {
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false });
            assert.equal((await vscode.commands.executeCommand("CLRS.runCode")).ok, true);
            await waitUntil(() => application.executionTraceService.getSnapshot().steps.length > 0, "El programa no empezó.");

            const terminal = vscode.window.activeTerminal;

            assert.equal((await vscode.commands.executeCommand("CLRS.stopCode")).value.stopped, true);
            assert.equal(application.executionTraceService.getSnapshot().status, "cancelled");
            await waitUntil(() => !vscode.window.terminals.includes(terminal), "La terminal sigue abierta.");
        } finally {
            await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
            await vscode.workspace.fs.delete(uri);
        }
    });

    test("sin CLRS SDK no se ejecuta ni se guarda nada, y el ajuste vale sin reiniciar", async () => {
        const settings = vscode.workspace.getConfiguration();
        const own = settings.inspect("clrs.sdk.carpeta").globalValue;
        const document = await vscode.workspace.openTextDocument({ language: "clrs-es", content: "escribir 1\n" });
        const terminals = vscode.window.terminals.length;

        await settings.update("clrs.sdk.carpeta", path.join(os.tmpdir(), "no-hay-sdk"), vscode.ConfigurationTarget.Global);
        try {
            await vscode.window.showTextDocument(document);

            const result = await vscode.commands.executeCommand("CLRS.runCode");

            assert.equal(result.ok, false);
            assert.equal(result.errors[0].code, "CLRS_SDK_WRONG_FOLDER");
            assert.deepEqual([document.isUntitled, vscode.window.terminals.length], [true, terminals]);
        } finally {
            await settings.update("clrs.sdk.carpeta", own, vscode.ConfigurationTarget.Global);
            await vscode.commands.executeCommand("notifications.clearAll");
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        }

        // Es del equipo: un proyecto no puede decir qué programa se ejecuta.
        await assert.rejects(async () => settings.update("clrs.sdk.carpeta", "/ajeno", vscode.ConfigurationTarget.Workspace));
    });

    test("con el foco en el panel Salida o en el inicio guiado, el programa en uso es el mismo", async () => {
        const channel = vscode.window.createOutputChannel("CLRS de prueba");
        const inUse = () => application.hosts.code.getActiveDocument()?.filePath ?? null;

        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(sourceUri), { preview: false });
        try {
            channel.appendLine("npm ci");
            channel.show(false);
            await waitUntil(() => vscode.window.activeTextEditor?.document.uri.scheme === "output", "El panel Salida no recibió el foco.");
            assert.equal(inUse(), sourceUri.fsPath);

            await vscode.commands.executeCommand("CLRS.openWalkthrough");
            // VS Code puede seguir dando el panel como editor activo aunque el foco ya no esté ahí.
            await waitUntil(() => vscode.window.tabGroups.activeTabGroup.activeTab?.input === undefined, "No se abrió el inicio guiado.");
            assert.equal(inUse(), sourceUri.fsPath);
        } finally {
            channel.dispose();
            await vscode.commands.executeCommand("workbench.action.closePanel");
            await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
        }
    });

    test("lista las pruebas del espacio de trabajo al activarse", async () => {
        await application.testing.ready;

        const { tree, runController } = application.testing;
        const roots = [];

        tree.controller.items.forEach(item => roots.push([item.label, item.children.size]));
        assert.deepEqual(roots, [["programa.prueba.clrs", 1]]);
        assert.deepEqual(
            [runController.profile, runController.debugProfile, runController.coverageProfile].map(({ label, kind }) => [label, kind]),
            [["Ejecutar", vscode.TestRunProfileKind.Run], ["Depurar", vscode.TestRunProfileKind.Debug], ["Cobertura", vscode.TestRunProfileKind.Coverage]]
        );
    });

    test("publica diagnósticos en línea y los elimina al corregir el documento", async () => {
        const document =
            await vscode.workspace
                .openTextDocument({
                    language:
                        "clrs-es",
                    content: [
                        "Principal()",
                        "    escribir fantasma"
                    ].join("\n")
                });
        const editor =
            await vscode.window
                .showTextDocument(
                    document
                );
        const diagnostics =
            await waitForDiagnostics(
                document.uri,
                items =>
                    items.some(
                        diagnostic =>
                            diagnostic.code ===
                            "CLRS_UNDEFINED_IDENTIFIER"
                    )
            );
        const undefinedIdentifier =
            diagnostics.find(
                diagnostic =>
                    diagnostic.code ===
                    "CLRS_UNDEFINED_IDENTIFIER"
            );

        assert.ok(
            undefinedIdentifier
        );
        assert.equal(
            undefinedIdentifier.source,
            "CLRS"
        );
        assert.equal(
            undefinedIdentifier.message,
            "El identificador «fantasma» no está definido."
        );
        assert.equal(
            undefinedIdentifier.range
                .start.line,
            1
        );
        assert.equal(
            undefinedIdentifier.range
                .start.character,
            13
        );

        await editor.edit(
            editBuilder => {
                editBuilder.replace(
                    new vscode.Range(
                        document.positionAt(0),
                        document.positionAt(
                            document.getText()
                                .length
                        )
                    ),
                    [
                        "Principal()",
                        "    dato = 1",
                        "    escribir dato"
                    ].join("\n")
                );
            }
        );

        await waitForDiagnostics(
            document.uri,
            items =>
                items.filter(
                    diagnostic =>
                        diagnostic.source ===
                        "CLRS"
                ).length === 0
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("expone correcciones y explicaciones mediante acciones rápidas nativas", async () => {
        const editableDocument =
            await vscode.workspace
                .openTextDocument({
                    language:
                        "clrs-es",
                    content: [
                        "Principal()",
                        "    edad = 18",
                        "    si edad = 18",
                        "        escribir edad"
                    ].join("\n")
                });

        await vscode.window
            .showTextDocument(
                editableDocument
            );
        await waitForDiagnostics(
            editableDocument.uri,
            items =>
                items.some(
                    diagnostic =>
                        diagnostic.code ===
                            "CLRS_PARSER_ERROR"
                )
        );

        const editActions =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeActionProvider",
                    editableDocument.uri,
                    new vscode.Range(
                        2,
                        12,
                        2,
                        13
                    )
                );
        const equality = editActions.find(
            action =>
                action.title ===
                    "Cambiar «=» por «==» en esta condición"
        );

        assert.ok(equality);
        assert.equal(
            equality.isPreferred,
            true
        );
        assert.ok(equality.edit);
        assert.equal(
            await vscode.workspace
                .applyEdit(equality.edit),
            true
        );
        assert.equal(
            editableDocument.lineAt(2)
                .text,
            "    si edad == 18"
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );

        const explanatoryDocument =
            await vscode.workspace
                .openTextDocument({
                    language:
                        "clrs-es",
                    content: [
                        "Principal()",
                        "    escribir total"
                    ].join("\n")
                });

        await vscode.window
            .showTextDocument(
                explanatoryDocument
            );
        await waitForDiagnostics(
            explanatoryDocument.uri,
            items =>
                items.some(
                    diagnostic =>
                        diagnostic.code ===
                            "CLRS_UNDEFINED_IDENTIFIER"
                )
        );

        const explanationActions =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeActionProvider",
                    explanatoryDocument.uri,
                    new vscode.Range(
                        1,
                        13,
                        1,
                        18
                    )
                );
        const explanation =
            explanationActions.find(
                action =>
                    action.title ===
                        "Explicar cómo inicializar «total»"
            );

        assert.ok(explanation);
        assert.equal(
            explanation.edit,
            undefined
        );
        assert.equal(
            explanation.isPreferred,
            false
        );
        assert.equal(
            explanation.command.command,
            "CLRS.explainCorrection"
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("no confunde tabulaciones ni continuaciones con bloques nuevos", async () => {
        const published = new Set();
        const subscription = application.languageServer.onDidPublishDiagnostics(({ uri }) => { published.add(uri.toString()); });
        const document =
            await vscode.workspace
                .openTextDocument({
                    language:
                        "clrs-es",
                    content: [
                        "Principal()",
                        "\tdato = (",
                        "        1 + 2",
                        "    )",
                        "    escribir dato"
                    ].join("\n")
                });

        await vscode.window
            .showTextDocument(document);
        await waitUntil(() => published.has(document.uri.toString()), "El programa no se revisó.");
        subscription.dispose();

        const diagnostics =
            vscode.languages
                .getDiagnostics(
                    document.uri
                )
                .filter(
                    diagnostic =>
                        diagnostic.source ===
                        "CLRS"
                );

        assert.deepEqual(
            diagnostics,
            []
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("expone CodeLens para el informe y alterna los costos locales", async () => {
        if (
            !application
                .viewState.showCost
        ) {
            await vscode.commands
                .executeCommand(
                    "CLRS.toggleCost"
                );
        }

        const document =
            await vscode.workspace
                .openTextDocument(
                    sourceUri
                );
        const lenses =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeLensProvider",
                    sourceUri
                );

        assert.ok(
            Array.isArray(lenses)
        );
        assert.ok(lenses.length > 0);
        assert.ok(
            lenses.every(lens =>
                !lens.command?.title
                    .includes("O(")
            )
        );
        const costLens =
            lenses.find(lens =>
                lens.command?.title ===
                    "Ver análisis de complejidad" &&
                lens.command?.command ===
                    "CLRS.showComplexityReport"
            );

        assert.ok(costLens);
        assert.equal(
            costLens.range.start.line,
            0
        );
        assert.equal(
            costLens.command
                .arguments[0]
                .functionId,
            "TPrincipal"
        );
        // El análisis es el mismo para todos.
        const shared = await application.documentAnalysisService.analyzeDocumentAsync(document);

        assert.equal(shared, await application.documentAnalysisService.analyzeDocumentAsync(document));
        assert.equal(shared.version, document.version);
        assert.equal(shared.getCostAnalysisResult().ok, true);

        const previous =
            application
                .viewState.showCost;
        const result =
            await vscode.commands
                .executeCommand(
                    "CLRS.toggleCost"
                );

        assert.equal(result.ok, true);
        assert.equal(
            application
                .viewState.showCost,
            !previous
        );

        const hiddenLenses =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeLensProvider",
                    sourceUri
                );

        assert.deepEqual(
            hiddenLenses,
            []
        );

        await vscode.commands
            .executeCommand(
                "CLRS.toggleCost"
            );

        const visibleLenses =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeLensProvider",
                    sourceUri
                );

        assert.ok(
            visibleLenses.some(lens =>
                lens.command?.title ===
                    "Ver análisis de complejidad"
            )
        );
    });

    test("expone símbolos, definiciones y referencias del documento", async () => {
        await vscode.workspace
            .openTextDocument(sourceUri);

        const symbols =
            await vscode.commands
                .executeCommand(
                    "vscode.executeDocumentSymbolProvider",
                    sourceUri
                );
        const principal =
            symbols.find(
                symbol =>
                    symbol.name ===
                    "Principal"
            );

        assert.ok(principal);
        assert.equal(
            principal.kind,
            vscode.SymbolKind.Function
        );
        assert.ok(
            principal.children.some(
                symbol =>
                    symbol.name ===
                        "dato" &&
                    symbol.kind ===
                        vscode.SymbolKind
                            .Variable
            )
        );

        const position =
            new vscode.Position(2, 13);
        const definitions =
            await vscode.commands
                .executeCommand(
                    "vscode.executeDefinitionProvider",
                    sourceUri,
                    position
                );

        assert.ok(
            Array.isArray(definitions)
        );
        assert.equal(
            definitions[0].range
                .start.line,
            1
        );
        assert.equal(
            definitions[0].range
                .start.character,
            4
        );

        const references =
            await vscode.commands
                .executeCommand(
                    "vscode.executeReferenceProvider",
                    sourceUri,
                    position
                );

        assert.ok(
            references.some(
                location =>
                    location.range.start
                        .line === 2 &&
                    location.range.start
                        .character === 13
            )
        );
    });

    test("expone la jerarquía nativa de llamadas", async () => {
        await vscode.workspace
            .openTextDocument(hierarchyUri);

        const prepared =
            await vscode.commands
                .executeCommand(
                    "_executePrepareCallHierarchy",
                    hierarchyUri,
                    new vscode.Position(0, 1)
                );
        const base = prepared.find(
            item => item.name === "BASE"
        );

        assert.ok(base);
        assert.equal(
            base.kind,
            vscode.SymbolKind.Function
        );

        const incoming =
            await vscode.commands
                .executeCommand(
                    "_executeProvideIncomingCalls",
                    base
                );

        assert.equal(incoming.length, 1);
        assert.equal(
            incoming[0].from.name,
            "DOBLE"
        );
        assert.deepEqual(
            incoming[0].fromRanges.map(
                range =>
                    range.start?.character ??
                    range.startColumn - 1
            ),
            [13, 23]
        );

        const outgoing =
            await vscode.commands
                .executeCommand(
                    "_executeProvideOutgoingCalls",
                    incoming[0].from
                );

        assert.equal(outgoing.length, 1);
        assert.equal(outgoing[0].to.name, "BASE");
        assert.equal(
            outgoing[0].fromRanges.length,
            2
        );
    });

    test("publica diagnósticos derivados del grafo de llamadas", async () => {
        const document =
            await vscode.workspace
                .openTextDocument({
                    language: "clrs-es",
                    content: [
                        "DIRECTA(n)",
                        "    retornar DIRECTA(n)",
                        "HUERFANA()",
                        "    retornar 0",
                        "Principal()",
                        "    escribir 1"
                    ].join("\n")
                });

        await vscode.window
            .showTextDocument(document);

        const diagnostics =
            await waitForDiagnostics(
                document.uri,
                items => items.some(
                    diagnostic =>
                        diagnostic.code ===
                            "CLRS_UNUSED_FUNCTION"
                )
            );
        const unused = diagnostics.filter(
            diagnostic =>
                diagnostic.code ===
                    "CLRS_UNUSED_FUNCTION"
        );

        assert.equal(unused.length, 2);
        assert.ok(
            unused.every(
                diagnostic =>
                    diagnostic.severity ===
                        vscode
                            .DiagnosticSeverity
                            .Hint
            )
        );
        assert.ok(
            unused.every(
                diagnostic =>
                    diagnostic.source === "CLRS"
            )
        );
        // La recursión de DIRECTA no genera ningún aviso.
        assert.equal(diagnostics.length, unused.length);

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("expone autocompletado, hover y ayuda de parámetros", async () => {
        await vscode.workspace
            .openTextDocument(sourceUri);

        const completionResult =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCompletionItemProvider",
                    sourceUri,
                    new vscode.Position(
                        2,
                        13
                    )
                );
        const completions =
            completionResult.items ??
            completionResult;

        assert.ok(
            completions.some(
                item =>
                    item.label === "dato" &&
                    item.kind ===
                        vscode
                            .CompletionItemKind
                            .Variable
            )
        );
        assert.ok(
            completions.some(
                item =>
                    // El programa no incluye su biblioteca.
                    item.label.label === "Longitud" &&
                    item.label.description === "clrs.lib.std" &&
                    item.kind ===
                        vscode
                            .CompletionItemKind
                            .Function
            )
        );

        const hovers =
            await vscode.commands
                .executeCommand(
                    "vscode.executeHoverProvider",
                    sourceUri,
                    new vscode.Position(
                        2,
                        13
                    )
                );

        assert.ok(Array.isArray(hovers));
        assert.ok(hovers.length > 0);
        assert.ok(
            hovers.some(hover =>
                hover.contents.some(
                    content =>
                        typeof content ===
                            "object" &&
                        content.value
                            .includes(
                                "variable dato"
                            )
                )
            )
        );

        const sourceLines = [
            "SUMA(a, b)",
            "    retornar a + b",
            "Principal()",
            "    resultado = SUMA(1, "
        ];
        const signatureDocument =
            await vscode.workspace
                .openTextDocument({
                    language: "clrs-es",
                    content:
                        sourceLines.join("\n")
                });
        const signature =
            await vscode.commands
                .executeCommand(
                    "vscode.executeSignatureHelpProvider",
                    signatureDocument.uri,
                    new vscode.Position(
                        3,
                        sourceLines[3].length
                    ),
                    ","
                );

        assert.ok(signature);
        assert.equal(
            signature.signatures[0]
                .label,
            "Función SUMA(a, b) → Número o Cadena"
        );
        assert.equal(
            signature.activeParameter,
            1
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("ayuda igual mientras el programa tiene errores, con el cursor al final de un nombre", async () => {
        const { uri } = await vscode.workspace.openTextDocument({
            language: "clrs-es",
            content: [
                "Medir(dato)", "    parcial = dato", "    retornar parcial",
                "si 1 > 0", "    interno = 2",
                "total = Medir(1)", "escribir total, zz"
            ].join("\n")
        });
        const execute = (command, ...values) => vscode.commands.executeCommand(`vscode.${command}`, uri, ...values);
        const endOfTotal = new vscode.Position(6, "escribir total".length);
        const symbols = await execute("executeDocumentSymbolProvider");
        const [definition] = await execute("executeDefinitionProvider", endOfTotal);
        const references = await execute("executeReferenceProvider", endOfTotal);
        const { items } = await execute("executeCompletionItemProvider", new vscode.Position(6, "escribir total, zz".length));
        const labels = items.map(({ label }) => label.label ?? label);

        assert.deepEqual(symbols.map(({ name }) => name), ["Medir", "interno", "total"]);
        assert.equal(definition.range.start.line, 5);
        assert.deepEqual(references.map(({ range }) => range.start.line), [5, 6]);
        assert.deepEqual(["Medir", "total", "interno", "parcial", "dato"].map(name => labels.includes(name)), [true, true, false, false, false]);

        // El cambio de nombre sí espera a que no haya errores.
        await assert.rejects(execute("executeDocumentRenameProvider", endOfTotal, "suma"), /errores/u);
    });

    test("publica tokens semánticos para los bindings CLRS", async () => {
        await vscode.workspace
            .openTextDocument(sourceUri);

        const semanticTokens =
            await vscode.commands
                .executeCommand(
                    "vscode.provideDocumentSemanticTokens",
                    sourceUri
                );

        assert.ok(semanticTokens);
        assert.ok(
            semanticTokens.data.length > 0
        );

        const decoded =
            decodeSemanticTokens(
                semanticTokens.data
            );

        assert.ok(
            decoded.some(token =>
                token.line === 0 &&
                token.character === 0 &&
                token.length === 9 &&
                token.type === 0 &&
                token.modifiers === 1
            )
        );
        assert.ok(
            decoded.some(token =>
                token.line === 1 &&
                token.character === 4 &&
                token.length === 4 &&
                token.type === 1 &&
                token.modifiers === 1
            )
        );
        assert.ok(
            decoded.some(token =>
                token.line === 2 &&
                token.character === 13 &&
                token.length === 4 &&
                token.type === 1 &&
                token.modifiers === 0
            )
        );
    });

    test("genera un WorkspaceEdit para renombrado seguro", async () => {
        await vscode.workspace
            .openTextDocument(sourceUri);

        const workspaceEdit =
            await vscode.commands
                .executeCommand(
                    "vscode.executeDocumentRenameProvider",
                    sourceUri,
                    new vscode.Position(
                        2,
                        13
                    ),
                    "valor"
                );

        assert.ok(workspaceEdit);

        const entries =
            workspaceEdit.entries();

        assert.equal(entries.length, 1);
        assert.equal(
            entries[0][0].toString(),
            sourceUri.toString()
        );
        assert.deepEqual(
            entries[0][1].map(edit => [
                edit.range.start.line,
                edit.range.start.character,
                edit.newText
            ]),
            [
                [1, 4, "valor"],
                [2, 13, "valor"]
            ]
        );
    });

    test("expone el formateador documental nativo de CLRS", async () => {
        assert.ok(
            (
                await vscode.commands
                    .getCommands(true)
            ).includes(
                "CLRS.formatDocument"
            )
        );
        const document =
            await vscode.workspace
                .openTextDocument({
                    language: "clrs-es",
                    content: [
                        "Principal( valor )",
                        "  si valor==1",
                        "      escribir \"uno\" // salida",
                        "  sino",
                        "      escribir valor"
                    ].join("\n")
                });
        const edits =
            await vscode.commands
                .executeCommand(
                    "vscode.executeFormatDocumentProvider",
                    document.uri,
                    {
                        tabSize: 4,
                        insertSpaces: true
                    }
                );

        assert.ok(edits.length > 0);
        const workspaceEdit = new vscode.WorkspaceEdit();
        workspaceEdit.set(document.uri, edits);
        assert.equal(
            await vscode.workspace.applyEdit(workspaceEdit),
            true
        );
        assert.equal(
            document.getText(),
            [
                "Principal(valor)",
                "    si valor == 1",
                "        escribir \"uno\"  // salida",
                "    sino",
                "        escribir valor"
            ].join("\n")
        );
    });

    test("conserva recurrencias resueltas dentro del informe", async () => {
        const document =
            await vscode.workspace
                .openTextDocument({
                    language: "clrs-es",
                    content: [
                        "BINARIA(n)",
                        "    si n > 1",
                        "        retornar BINARIA(n / 2)",
                        "    retornar 0"
                    ].join("\n")
                });

        await vscode.window
            .showTextDocument(document);

        const lenses =
            await vscode.commands
                .executeCommand(
                    "vscode.executeCodeLensProvider",
                    document.uri
                );

        assert.ok(
            lenses.some(lens =>
                lens.command?.title ===
                    "Ver análisis de complejidad" &&
                lens.command
                    ?.arguments?.[0]
                    ?.functionId ===
                    "TBINARIA"
            )
        );
        assert.ok(
            lenses.every(lens =>
                lens.command?.title !==
                "TBINARIA(n) = O(log n)"
            )
        );

        await vscode.commands
            .executeCommand(
                "workbench.action.closeActiveEditor"
            );
    });

    test("abre el informe de complejidad desde el comando del editor", async () => {
        application ??= await extension.activate();
        const previousReady = webviewReadyCount("complexity-report");
        const document =
            await vscode.workspace
                .openTextDocument(sourceUri);

        await vscode.window
            .showTextDocument(document);

        const opened =
            await vscode.commands
                .executeCommand(
                    "CLRS.showComplexityReport",
                    {
                        functionId:
                            "TPrincipal"
                    }
                );

        assert.equal(opened.ok, true);
        await waitForWebviewReady("complexity-report", previousReady);
        assert.equal(
            application.controllers
                .complexityReport
                .document.version,
            document.version
        );
        assert.equal(
            application.controllers
                .complexityReport
                .selectedFunctionId,
            "TPrincipal"
        );

        // La vista real genera el PDF; sólo se sustituye el diálogo de guardado.
        const report = application.controllers.complexityReport;
        const { savePdf } = report.host;
        let exported = null;
        report.host.savePdf = async (pdf, { functionName }) => { exported = { pdf, functionName }; return false; };
        try {
            await waitUntil(() => report.publishedReport, "El informe no llegó a publicarse.");
            const requested = await report.handlePanelMessage({
                type: "request-export-pdf", functionId: "TPrincipal", documentVersion: document.version
            }, report.panel);
            assert.equal(requested.value.requested, true);
            await waitUntil(() => exported, "La vista no devolvió el PDF.");
        } finally {
            report.host.savePdf = savePdf;
        }
        assert.equal(exported.functionName, "Principal");
        assert.equal(exported.pdf.subarray(0, 8).toString("latin1"), "%PDF-1.7");

        application.controllers
            .complexityReport
            .disposePanel();
    });

    test("abre la especificación de requisitos y va a la declaración de uno", async () => {
        application ??= await extension.activate();
        const previousReady = webviewReadyCount("requirements");
        const document = await vscode.workspace.openTextDocument({
            language: "clrs-es",
            content: "/* #proyecto Orden */\n/*\n#id RF-001\n#requisito Ordenar\n#descripcion Ordena A.\n*/\n"
        });
        await vscode.window.showTextDocument(document);
        const opened = await vscode.commands.executeCommand("CLRS.showRequirements");
        assert.equal(opened.ok, true);
        await waitForWebviewReady("requirements", previousReady);

        // «Ir» lleva a la línea de `#id`, como el clic en la ventana real.
        const { requirements } = application.controllers;
        await waitUntil(async () => (await requirements.handleMessage(
            { type: "open-target", target: 0, revision: 1 }, opened.value.panel)).value.opened === true,
        "La ventana no publicó los requisitos.");
        const editor = vscode.window.activeTextEditor;
        assert.equal(editor.document, document);
        assert.equal(editor.selection.active.line, 2);

        // La vista real genera el PDF; sólo se sustituye el diálogo de guardado.
        const filters = { text: "", type: [], coverage: [], state: [], priority: [], file: [] };
        const { savePdf } = requirements.host;
        let exported = null;
        requirements.host.savePdf = async (pdf, { title }) => { exported = { pdf, title }; return false; };
        try {
            const requested = await requirements.handleMessage({ type: "request-export-pdf", revision: 1, filters }, opened.value.panel);
            assert.equal(requested.value.requested, true);
            await waitUntil(() => exported, "La vista no devolvió el PDF de los requisitos.");
        } finally {
            requirements.host.savePdf = savePdf;
        }
        assert.equal(exported.title, "Orden");

        const { saveMarkdown } = requirements.host;
        requirements.host.saveMarkdown = async markdown => { exported = { ...exported, markdown }; return false; };
        try {
            await requirements.handleMessage({ type: "request-export-markdown", revision: 1, filters }, opened.value.panel);
        } finally {
            requirements.host.saveMarkdown = saveMarkdown;
        }
        assert.equal(exported.markdown, "# Orden\n\n## RF-001 · Ordenar\n\nOrdena A.\n");
        assert.equal(exported.pdf.subarray(0, 8).toString("latin1"), "%PDF-1.7");

        requirements.dispose();
        await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    });

    test("la especificación sigue a sus archivos al escribir, crearlos, moverlos y borrarlos", async () => {
        application ??= await extension.activate();
        const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-especificacion-"));
        const file = name => vscode.Uri.file(path.join(directory, name));
        const requirement = (id, name) => `/*\n#id ${id}\n#requisito ${name}\n#descripcion Texto.\n*/\n`;
        const { requirements } = application.controllers;
        const previousReady = webviewReadyCount("requirements");
        const load = requirements.projectService.load.bind(requirements.projectService);
        let shown = null;

        // Lo que se publica en la ventana real.
        requirements.projectService.load = async document => (shown = await load(document));
        const names = () => shown?.requirements.map(({ name }) => name).join();
        const expect = expected => waitUntil(() => names() === expected, `Se esperaba «${expected}» y quedó «${names()}».`);

        try {
            await writeFile(file("principal.clrs").fsPath, "/* #proyecto P */\n" + requirement("RF-001", "Uno"));
            const document = await vscode.workspace.openTextDocument(file("principal.clrs"));
            const editor = await vscode.window.showTextDocument(document);
            await vscode.commands.executeCommand("CLRS.showRequirements");
            await waitForWebviewReady("requirements", previousReady);
            await expect("Uno");

            await editor.edit(builder => builder.replace(new vscode.Range(3, "#requisito ".length, 3, 99), "Primero"));
            await expect("Primero");
            await document.save();

            // Fuera del espacio de trabajo VS Code no vigila, pero sí informa de sus propias operaciones.
            const create = new vscode.WorkspaceEdit();
            create.createFile(file("lib/otro.clrs"), { contents: Buffer.from(requirement("RF-002", "Dos")) });
            await vscode.workspace.applyEdit(create);
            await vscode.workspace.openTextDocument(file("lib/otro.clrs"));
            await expect("Primero,Dos");

            const move = new vscode.WorkspaceEdit();
            move.renameFile(file("principal.clrs"), file("inicio.clrs"));
            await vscode.workspace.applyEdit(move);
            await waitUntil(() => shown.files.some(({ name }) => name === "inicio.clrs") &&
                !shown.files.some(({ name }) => name === "principal.clrs"), "No siguió al archivo movido.");

            const remove = new vscode.WorkspaceEdit();
            remove.deleteFile(file("lib"), { recursive: true });
            await vscode.workspace.applyEdit(remove);
            await expect("Primero");

            // Uno sin guardar: al guardarlo, VS Code lo cierra y abre otro.
            const untitled = await vscode.workspace.openTextDocument(file("suelta/nuevo.clrs").with({ scheme: "untitled" }));
            await vscode.languages.setTextDocumentLanguage(untitled, "clrs-es");
            const untitledEditor = await vscode.window.showTextDocument(untitled, vscode.ViewColumn.One);
            await untitledEditor.edit(builder => builder.insert(new vscode.Position(0, 0), requirement("RF-005", "Nuevo")));
            await vscode.commands.executeCommand("CLRS.showRequirements");
            await expect("Nuevo");
            assert.equal(shown.isDeclared, false);
            assert.equal(await untitled.save(), true);
            // Guardado pertenece al proyecto de la carpeta superior.
            await expect("Primero,Nuevo");
        } finally {
            requirements.projectService.load = load;
            requirements.dispose();
            await vscode.commands.executeCommand("workbench.action.closeAllEditors");
            // Windows puede tardar en soltar una carpeta que se estaba vigilando.
            await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        }
    });

    test("muestra y oculta los Inlay Hints con su comando", async () => {
        const document = await vscode.workspace.openTextDocument({
            language: "clrs-es",
            content: "Sumar(a, b)\n    retornar a + b\nPrincipal()\n    escribir Sumar(1, 2)\n"
        });
        const labels = async () => (await vscode.commands.executeCommand("vscode.executeInlayHintProvider",
            document.uri, new vscode.Range(0, 0, document.lineCount, 0))).map(hint => hint.label);

        assert.deepEqual(await labels(), ["a:", "b:"], "Se muestran de forma predeterminada.");
        const hidden = await vscode.commands.executeCommand("CLRS.toggleInlayHints");
        assert.equal(hidden.value.showInlayHints, false);
        assert.deepEqual(await labels(), []);
        await vscode.commands.executeCommand("CLRS.toggleInlayHints");
        assert.deepEqual(await labels(), ["a:", "b:"]);
    });

    test("abre el diagrama y valida el SVG devuelto por la vista real", async () => {
        application ??= await extension.activate();
        const previousReady = webviewReadyCount("diagram");
        const document =
            await vscode.workspace
                .openTextDocument(
                    sourceUri
                );

        await vscode.window
            .showTextDocument(document);

        const opened =
            await vscode.commands
                .executeCommand(
                    "CLRS.toggleDiagram"
                );
        assert.equal(opened.ok, true);
        const diagram = application.controllers.diagram;
        const host = application.hosts.diagram;
        const save = host.saveSvg;
        let savedSvg;
        const replies = [];
        const requests = [];
        const responseSubscription = opened.value.panel.onMessage(message => { replies.push(message.type); });
        // Prueba el transporte real y el validador sin abrir un diálogo ni escribir un archivo.
        host.saveSvg = async svg => { savedSvg = svg; return false; };
        try {
            await waitForWebviewReady("diagram", previousReady);
            const postedModel = await diagram.postDiagramModel();
            assert.notEqual(postedModel, false, "El Host envió el modelo validado al panel.");
            const deadline = Date.now() + 8000;
            while (!savedSvg && Date.now() < deadline) {
                const requested = await diagram.handlePanelMessage({ type: "request-export-svg",
                    requestId: `svg-${requests.length}`, documentVersion: document.version }, opened.value.panel);
                assert.equal(requested.ok, true);
                requests.push(requested.value.requested);
                if (!savedSvg) { await new Promise(resolve => setTimeout(resolve, 350)); }
            }
            assert.match(savedSvg ?? "", /<svg\b[^>]*\bviewBox=/u,
                `El Host recibió el SVG real (solicitudes: ${requests}; respuestas: ${replies}).`);
            const navigated = await diagram.handlePanelMessage({ type: "navigate", nodeId: "N2", documentVersion: document.version,
                location: { startLine: 2, startColumn: 5, endLine: 2, endColumn: 13 } }, opened.value.panel);
            assert.equal(navigated.value.navigated, true);
            const editor = vscode.window.activeTextEditor;
            assert.equal(editor?.document.uri.toString(), sourceUri.toString());
            assert.deepEqual([editor.selection.active.line, editor.selection.active.character], [1, 4]);
        } finally {
            responseSubscription.dispose();
            host.saveSvg = save;
            diagram.disposePanel();
        }
    });

    test("una edición estructural conserva el rango, se deshace y rechaza la revisión anterior", async () => {
        application ??= await extension.activate();
        const original = "Principal()\n    activo = VERDAD\n    escribir activo";
        const temporaryRoot = await realpath(os.tmpdir());
        const temporaryPrefix = "clrs-undo-";
        let temporaryDirectory;
        let document;
        let diagram;
        try {
            temporaryDirectory = await mkdtemp(path.join(temporaryRoot, temporaryPrefix));
            const documentPath = path.join(temporaryDirectory, "programa.clrs");
            await writeFile(documentPath, original, "utf8");
            document = await vscode.workspace.openTextDocument(vscode.Uri.file(documentPath));
            await vscode.window.showTextDocument(document);
            diagram = application.controllers.diagram;
            const opened = await vscode.commands.executeCommand("CLRS.toggleDiagram");
            assert.equal(opened.ok, true);
            const { panel, document: session } = opened.value;
            const capture = await diagram.projection.read(session);
            const node = getDiagramNodes(capture.model).find(item => item.identity?.figure === "assignment");
            assert.equal(node.location.startLine, 2);
            assert.equal(node.location.startColumn, 5);
            const intent = createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(createDiagramNodeEditorDraft(node), "expression", "FALSO"));
            const message = { type: "diagram-edit", requestId: "edit-integration-1", intent, expectedDocumentVersion: document.version };
            assert.equal((await diagram.handlePanelMessage(message, panel)).ok, true);
            assert.equal(document.getText(), original.replace("activo = VERDAD", "activo = FALSO"));

            for (let attempt = 0; attempt < 3 && document.getText() !== original; attempt++) {
                await vscode.window.showTextDocument(document, { preserveFocus: false });
                assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), document.uri.toString());
                await vscode.commands.executeCommand("undo");
                for (let wait = 0; wait < 10 && document.getText() !== original; wait++) {
                    await new Promise(resolve => setTimeout(resolve, 25));
                }
            }
            assert.equal(document.getText(), original);
            const stale = await diagram.handlePanelMessage({ ...message, requestId: "edit-integration-2" }, panel);
            assert.equal(stale.errors?.[0]?.code, "CLRS_DIAGRAM_EDIT_STALE_DOCUMENT");
            assert.equal(document.getText(), original);
        } finally {
            diagram?.disposePanel();
            if (document) {
                if (document.isDirty) { await document.save(); }
                const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs)
                    .filter(tab => tab.input?.uri?.toString() === document.uri.toString());
                if (tabs.length) { await vscode.window.tabGroups.close(tabs); }
            }
            if (temporaryDirectory) {
                const resolvedDirectory = await realpath(temporaryDirectory);
                assert.equal(resolvedDirectory, temporaryDirectory);
                assert.equal(path.dirname(resolvedDirectory), temporaryRoot);
                assert.ok(path.basename(resolvedDirectory).startsWith(temporaryPrefix));
                await rm(resolvedDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
            }
        }
    });

    test("controla un breakpoint y avanza desde VS Code", async () => {
        const document =
            await vscode.workspace
                .openTextDocument(sourceUri);

        await vscode.window
            .showTextDocument(document);

        const breakpoint =
            new vscode.SourceBreakpoint(
                new vscode.Location(
                    sourceUri,
                    new vscode.Position(1, 0)
                )
            );

        vscode.debug.addBreakpoints([
            breakpoint
        ]);

        const diagramPanelBefore =
            application.controllers
                .diagram.panel;
        const diagramTraceBefore =
            application.executionTraceService
                .getSnapshot()?.traceId ?? null;
        let session = null;
        const observer = observeDebugSession(
            candidate =>
                candidate.type === "clrs" &&
                candidate.configuration
                    .program === sourceUri.fsPath
        );

        try {
            const result =
                await vscode.commands
                    .executeCommand(
                        "CLRS.debugCode"
                    );
            session =
                await withTimeout(
                    observer.started,
                    5000,
                    "La sesión DAP CLRS no inició."
                );

            assert.equal(result.ok, true);
            assert.equal(session.type, "clrs");
            assert.equal(
                session.configuration.program,
                sourceUri.fsPath
            );
            assert.equal(
                application.controllers
                    .diagram.panel,
                diagramPanelBefore
            );

            const breakpointFrame =
                await waitForStackLine(
                    session,
                    2
                );

            assert.equal(
                breakpointFrame.source.path,
                sourceUri.fsPath
            );

            const beforeAssignment =
                await getScopeVariables(
                    session,
                    breakpointFrame,
                    "Variables locales"
                );

            // Antes de su primera asignación, «dato» todavía no existe en su
            // bloque: el panel no la muestra.
            assert.deepEqual(
                beforeAssignment.map(variable =>
                    [variable.name, variable.value]
                ),
                []
            );
            assert.equal(
                application.executionTraceService
                    .getSnapshot()?.traceId ?? null,
                diagramTraceBefore
            );

            await vscode.commands.executeCommand(
                "workbench.action.debug.stepOver"
            );

            const nextFrame =
                await waitForStackLine(
                    session,
                    3
                );

            assert.equal(nextFrame.line, 3);

            const afterAssignment =
                await getScopeVariables(
                    session,
                    nextFrame,
                    "Variables locales"
                );

            assert.deepEqual(
                afterAssignment.map(variable =>
                    [variable.name, variable.value]
                ),
                [["dato", "1"]]
            );

            await vscode.commands.executeCommand(
                "workbench.action.debug.continue"
            );

            const terminatedSession =
                await withTimeout(
                    observer.ended,
                    10000,
                    "La sesión DAP CLRS no finalizó con la ejecución."
                );

            assert.equal(
                terminatedSession.id,
                session.id
            );
        } finally {
            observer.dispose();
            vscode.debug.removeBreakpoints([
                breakpoint
            ]);

            if (
                session &&
                vscode.debug
                    .activeDebugSession?.id ===
                    session.id
            ) {
                await vscode.debug
                    .stopDebugging(session);
            }
        }
    });

    test("distingue Step Into, Step Over y Step Out entre funciones", async () => {
        const document =
            await vscode.workspace
                .openTextDocument(
                    advancedDebugUri
                );

        await vscode.window
            .showTextDocument(document);

        const breakpoint =
            new vscode.SourceBreakpoint(
                new vscode.Location(
                    advancedDebugUri,
                    new vscode.Position(5, 0)
                )
            );

        vscode.debug.addBreakpoints([
            breakpoint
        ]);

        let firstRun = null;
        let secondRun = null;

        try {
            firstRun =
                await launchCLRSSession(
                    advancedDebugUri,
                    document.version,
                    false
                );
            await waitForStackLine(
                firstRun.session,
                6
            );
            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.stepOver"
                );

            const overFrame =
                await waitForStackLine(
                    firstRun.session,
                    7
                );

            assert.equal(
                overFrame.name,
                "Principal"
            );

            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.continue"
                );
            await withTimeout(
                firstRun.ended,
                10000,
                "Step Over no permitió finalizar la sesión."
            );
            firstRun.dispose();
            firstRun = null;

            secondRun =
                await launchCLRSSession(
                    advancedDebugUri,
                    document.version,
                    false
                );
            await waitForStackLine(
                secondRun.session,
                6
            );
            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.stepInto"
                );

            const insideFrame =
                await waitForStackLine(
                    secondRun.session,
                    2
                );
            const insideStack =
                await secondRun.session
                    .customRequest(
                        "stackTrace",
                        {
                            threadId: 1,
                            startFrame: 0,
                            levels: 10
                        }
                    );

            assert.equal(
                insideFrame.name,
                "DOBLE"
            );
            assert.deepEqual(
                insideStack.stackFrames
                    .slice(0, 2)
                    .map(frame => frame.name),
                ["DOBLE", "Principal"]
            );

            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.stepOut"
                );

            const outFrame =
                await waitForStackLine(
                    secondRun.session,
                    7
                );

            assert.equal(
                outFrame.name,
                "Principal"
            );

            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.continue"
                );
            await withTimeout(
                secondRun.ended,
                10000,
                "Step Out no permitió finalizar la sesión."
            );
        } finally {
            firstRun?.dispose();
            secondRun?.dispose();
            vscode.debug.removeBreakpoints([
                breakpoint
            ]);

            if (
                vscode.debug
                    .activeDebugSession
                    ?.type === "clrs"
            ) {
                await vscode.debug
                    .stopDebugging(
                        vscode.debug
                            .activeDebugSession
                    );
            }
        }
    });

    test("integra condiciones, impactos y logpoints con VS Code", async () => {
        const document =
            await vscode.workspace
                .openTextDocument(
                    advancedBreakpointsUri
                );

        await vscode.window
            .showTextDocument(document);

        const conditional =
            new vscode.SourceBreakpoint(
                new vscode.Location(
                    advancedBreakpointsUri,
                    new vscode.Position(2, 0)
                ),
                true,
                "i >= 2",
                "2"
            );
        const logpoint =
            new vscode.SourceBreakpoint(
                new vscode.Location(
                    advancedBreakpointsUri,
                    new vscode.Position(3, 0)
                ),
                true,
                undefined,
                undefined,
                "Iteración {i}: {valor}"
            );
        const adapterMessages = [];
        const tracker =
            vscode.debug
                .registerDebugAdapterTrackerFactory(
                    "clrs",
                    {
                        createDebugAdapterTracker() {
                            return {
                                onDidSendMessage(message) {
                                    adapterMessages.push(
                                        message
                                    );
                                }
                            };
                        }
                    }
                );

        vscode.debug.addBreakpoints([
            conditional,
            logpoint
        ]);

        let run = null;

        try {
            run = await launchCLRSSession(
                advancedBreakpointsUri,
                document.version,
                false
            );

            const frame =
                await waitForStackLine(
                    run.session,
                    3
                );
            const variables =
                await getScopeVariables(
                    run.session,
                    frame,
                    "Variables locales"
                );

            assert.equal(
                variables.find(variable =>
                    variable.name === "i"
                ).value,
                "3"
            );

            await vscode.commands
                .executeCommand(
                    "workbench.action.debug.continue"
                );
            await withTimeout(
                run.ended,
                10000,
                "Los breakpoints avanzados no permitieron finalizar la sesión."
            );

            const logMessages =
                adapterMessages
                    .filter(message =>
                        message.type === "event" &&
                        message.event === "output" &&
                        message.body?.output
                            ?.startsWith(
                                "Iteración "
                            )
                    )
                    .map(message =>
                        message.body.output
                    );

            assert.deepEqual(
                logMessages,
                [
                    "Iteración 1: 10\n",
                    "Iteración 2: 20\n",
                    "Iteración 3: 30\n",
                    "Iteración 4: 40\n"
                ]
            );
        } finally {
            run?.dispose();
            tracker.dispose();
            vscode.debug.removeBreakpoints([
                conditional,
                logpoint
            ]);

            if (
                vscode.debug
                    .activeDebugSession
                    ?.type === "clrs"
            ) {
                await vscode.debug
                    .stopDebugging(
                        vscode.debug
                            .activeDebugSession
                    );
            }
        }
    });

    test("detener desde VS Code cancela solamente la sesión DAP", async () => {
        const document =
            await vscode.workspace
                .openTextDocument(sourceUri);

        await vscode.window
            .showTextDocument(document);

        const diagramTraceBefore =
            application.executionTraceService
                .getSnapshot()?.traceId ?? null;
        let session = null;
        const observer = observeDebugSession(
            candidate =>
                candidate.type === "clrs" &&
                candidate.configuration
                    .program === sourceUri.fsPath
        );

        try {
            await vscode.commands
                .executeCommand(
                    "CLRS.debugCode"
                );
            session = await withTimeout(
                observer.started,
                5000,
                "La sesión DAP CLRS no inició."
            );
            await waitForStackLine(
                session,
                2
            );

            const openedDiagram =
                await vscode.commands
                    .executeCommand(
                        "CLRS.toggleDiagram"
                    );

            assert.equal(
                openedDiagram.ok,
                true
            );
            application.controllers.diagram
                .disposePanel();
            assert.equal(
                application.controllers
                    .diagram.panel,
                null
            );

            const reopenedDiagram =
                await vscode.commands
                    .executeCommand(
                        "CLRS.toggleDiagram"
                    );

            assert.equal(
                reopenedDiagram.ok,
                true
            );
            // Abrir y cerrar el diagrama no afecta a la sesión.
            await waitForStackLine(session, 2);

            await vscode.debug
                .stopDebugging(session);
            const terminatedSession =
                await withTimeout(
                    observer.ended,
                    10000,
                    "La sesión DAP CLRS no se detuvo."
                );

            assert.equal(
                terminatedSession.id,
                session.id
            );
            assert.equal(
                application.executionTraceService
                    .getSnapshot()?.traceId ?? null,
                diagramTraceBefore
            );
        } finally {
            observer.dispose();

            if (
                session &&
                vscode.debug
                    .activeDebugSession?.id ===
                    session.id
            ) {
                await vscode.debug
                    .stopDebugging(session);
            }
        }
    });

    test("dos sesiones DAP del mismo archivo conservan pila y cancelación independientes", async () => {
        const document = await vscode.workspace.openTextDocument(sourceUri);
        await vscode.window.showTextDocument(document);
        const said = new Map();
        const tracker = vscode.debug.registerDebugAdapterTrackerFactory("clrs", {
            createDebugAdapterTracker: ({ id }) => ({
                onDidSendMessage: ({ event, body }) => { if (event === "output") { said.set(id, `${said.get(id) ?? ""}${body.output}`); } }
            })
        });
        const remaining = new Set();
        const launched = [];
        try {
            const a = await launchCLRSSession(sourceUri, document.version, true, "Aislamiento DAP A");
            launched.push(a);
            remaining.add(a.session);
            await waitForStackLine(a.session, 2);

            const b = await launchCLRSSession(sourceUri, document.version, true, "Aislamiento DAP B");
            launched.push(b);
            remaining.add(b.session);
            await waitForStackLine(b.session, 2);
            // La primera sigue detenida donde estaba.
            await waitForStackLine(a.session, 2);

            await vscode.debug.stopDebugging(a.session);
            assert.equal((await withTimeout(a.ended, 10_000, "No terminó DAP A.")).id, a.session.id);
            remaining.delete(a.session);
            assert.match(said.get(a.session.id), /fue detenida/u);
            assert.doesNotMatch(said.get(b.session.id), /fue detenida|terminó/u);
            await waitForStackLine(b.session, 2);
            await b.session.customRequest("next", { threadId: 1 });
            await waitForStackLine(b.session, 3);
            await b.session.customRequest("continue", { threadId: 1 });
            assert.equal((await withTimeout(b.ended, 10_000, "No terminó DAP B.")).id, b.session.id);
            remaining.delete(b.session);
            assert.match(said.get(b.session.id), /terminó correctamente/u);
        } finally {
            for (const session of remaining) { await vscode.debug.stopDebugging(session); }
            for (const launch of launched) { launch.dispose(); }
            tracker.dispose();
        }
    });

    test("un programa con incluir se analiza, se navega y se actualiza con su archivo incluido", async () => {
        const program = await createMultiFileProgram({ isWatched: true });
        try {
            const main = await vscode.workspace.openTextDocument(program.mainUri);
            await vscode.window.showTextDocument(main);
            await waitForDiagnostics(main.uri, items => items.length === 0);

            const links = await vscode.commands.executeCommand("vscode.executeLinkProvider", main.uri);
            assert.deepEqual(links.map(link => link.target.toString()), [program.utilUri.toString()]);

            // «Duplicar» en la línea 4 de main.clrs, declarada en lib/util.clrs.
            const [definition] = await vscode.commands.executeCommand(
                "vscode.executeDefinitionProvider", main.uri, new vscode.Position(3, 15));
            assert.equal((definition.uri ?? definition.targetUri).toString(), program.utilUri.toString());
            assert.equal((definition.range ?? definition.targetRange).start.line, 0);

            const completion = await vscode.commands.executeCommand(
                "vscode.executeCompletionItemProvider", main.uri, new vscode.Position(0, "incluir \"./".length));
            const labels = completion.items.map(item => item.label.label ?? item.label);
            assert.ok(labels.some(label => label.startsWith("lib")), JSON.stringify(labels.slice(0, 10)));

            // Una función incluida se sugiere aunque el nombre a medio escribir sea un error.
            const mainEditor = vscode.window.activeTextEditor;
            await mainEditor.edit(builder => builder.insert(new vscode.Position(4, 0), "    otro = Dupl\n"));
            const typing = await vscode.commands.executeCommand(
                "vscode.executeCompletionItemProvider", main.uri, new vscode.Position(4, "    otro = Dupl".length));
            assert.ok(typing.items.some(item => item.label === "Duplicar"));
            await mainEditor.edit(builder => builder.delete(new vscode.Range(4, 0, 5, 0)));
            await waitForDiagnostics(main.uri, items => items.length === 0);

            // Un cambio sin guardar en el archivo incluido llega al que lo incluye.
            const util = await vscode.workspace.openTextDocument(program.utilUri);
            const utilEditor = await vscode.window.showTextDocument(util);
            await utilEditor.edit(builder => builder.replace(new vscode.Range(0, 0, 0, "Duplicar".length), "Triplicar"));
            assert.equal(util.isDirty, true);
            const [missing] = await waitForDiagnostics(main.uri, items =>
                items.some(item => item.code === "CLRS_UNDEFINED_IDENTIFIER"));
            assert.equal(missing.range.start.line, 3);

            // Y un error suyo se muestra en la línea incluir, con su ubicación real.
            await utilEditor.edit(builder => builder.replace(new vscode.Range(0, 0, 1, 0), "Duplicar(x\n"));
            const [failed] = await waitForDiagnostics(main.uri, items =>
                items.some(item => item.code === "CLRS_INCLUDE_FAILED"));
            assert.equal(failed.range.start.line, 0);
            assert.equal(failed.relatedInformation?.[0]?.location.uri.toString(), program.utilUri.toString());

            await vscode.window.showTextDocument(util);
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
            await waitForDiagnostics(main.uri, items => items.length === 0);

            // Con el archivo cerrado, el cambio llega desde el disco.
            await vscode.workspace.fs.delete(program.utilUri);
            await waitForDiagnostics(main.uri, items => items.some(item => item.code === "CLRS_INCLUDE_NOT_FOUND"));
        } finally {
            await program.dispose();
        }
    });

    test("las bibliotecas se incluyen con la corrección rápida y el autocompletado", async () => {
        const open = async content => {
            const document = await vscode.workspace.openTextDocument({ language: "clrs-es", content });

            await vscode.window.showTextDocument(document);
            return document;
        };
        const close = () => vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");

        const missing = await open("Principal()\n    escribir Longitud([1, 2])");
        const [diagnostic] = await waitForDiagnostics(missing.uri, items =>
            items.some(item => item.code === "CLRS_LIBRARY_NOT_INCLUDED"));
        const actions = await vscode.commands.executeCommand(
            "vscode.executeCodeActionProvider", missing.uri, diagnostic.range);
        const include = actions.find(action => action.title === "Agregar «incluir \"clrs.lib.std\"»");

        assert.equal(include.isPreferred, true);
        assert.equal(await vscode.workspace.applyEdit(include.edit), true);
        assert.equal(missing.getText().replaceAll("\r\n", "\n"),
            "incluir \"clrs.lib.std\"\n\nPrincipal()\n    escribir Longitud([1, 2])");
        await waitForDiagnostics(missing.uri, items => items.length === 0);
        await close();

        // Aceptar la sugerencia escribe la llamada y agrega su biblioteca.
        // También si la cabecera va justo donde empieza la palabra escrita.
        for (const before of ["Principal()\n    x = ", ""]) {
            const typed = await open(before + "Longit");
            const end = typed.positionAt(typed.getText().length);

            vscode.window.activeTextEditor.selection = new vscode.Selection(end, end);
            await vscode.commands.executeCommand("editor.action.triggerSuggest");
            await waitUntil(async () => {
                await vscode.commands.executeCommand("acceptSelectedSuggestion");
                return typed.getText().includes("Longitud(");
            }, "No se aceptó la sugerencia «Longitud».");
            assert.equal(typed.getText().replaceAll("\r\n", "\n"),
                `incluir "clrs.lib.std"\n\n${before}Longitud(estructura)`);
            await close();
        }

        const path = await open("incluir \"\"");
        const { items } = await vscode.commands.executeCommand(
            "vscode.executeCompletionItemProvider", path.uri, new vscode.Position(0, "incluir \"".length));
        assert.deepEqual(items.map(item => item.label).filter(label => String(label).startsWith("clrs.lib.")).sort(),
            ["clrs.lib.gui", "clrs.lib.mem", "clrs.lib.std", "clrs.lib.tst"]);
        await close();

        // Donde va un tipo sólo se sugieren tipos.
        const typed = await open("incluir \"clrs.lib.mem\"\np = Reservar(");
        const types = await vscode.commands.executeCommand(
            "vscode.executeCompletionItemProvider", typed.uri, new vscode.Position(1, "p = Reservar(".length));
        const offered = types.items.filter(({ kind }) => kind === vscode.CompletionItemKind.Struct).map(({ label }) => label);

        assert.equal(offered.length, 11);
        assert.ok(offered.includes("Entero32"));
        await close();

        const unused = await open("incluir \"clrs.lib.gui\"\nescribir 1");
        const [notice] = await waitForDiagnostics(unused.uri, all =>
            all.some(item => item.code === "CLRS_UNUSED_LIBRARY"));
        assert.equal(notice.severity, vscode.DiagnosticSeverity.Hint);
        assert.deepEqual(notice.tags, [vscode.DiagnosticTag.Unnecessary]);
        await close();
    });

    test("la memoria de un programa se avisa, se corrige, se sugiere, se depura y se dibuja", async () => {
        application ??= await extension.activate();
        const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, "con-memoria.clrs");
        const lines = [
            "incluir \"clrs.lib.mem\"", "", "Nodo", "    clave: Entero32", "    siguiente: Puntero", "", "Nodo.Mostrar()", "    escribir este.clave", "",
            "Principal()", "    x = ReservarConPropiedad(Nodo)", "    x.clave = 7", "    x.siguiente = NULO", "    z = x", "    x.Mostrar()", ""
        ];
        const breakpoint = new vscode.SourceBreakpoint(new vscode.Location(uri, new vscode.Position(14, 0)));
        const { hosts: { diagram: host }, controllers: { diagram } } = application;
        const save = host.saveSvg;
        let launch;

        await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(lines.join("\n")));
        try {
            const document = await vscode.workspace.openTextDocument(uri);

            await vscode.window.showTextDocument(document);

            // El programa se puede ejecutar: es un aviso, y ninguna de sus correcciones se prefiere.
            const [warning] = await waitForDiagnostics(uri, items => items.some(({ code }) => code === "CLRS_MEMORY_COPY"));
            const actions = await vscode.commands.executeCommand("vscode.executeCodeActionProvider", uri, warning.range);
            const lend = actions.find(({ title }) => title === "Usar «Prestar(x)»");

            assert.deepEqual([warning.severity, warning.range.start.line, lend.isPreferred ?? false], [vscode.DiagnosticSeverity.Warning, 13, false]);
            assert.equal(await vscode.workspace.applyEdit(lend.edit), true);
            assert.equal(document.lineAt(13).text, "    z = Prestar(x)");
            await waitForDiagnostics(uri, items => items.length === 0);
            await document.save();

            const { items } = await vscode.commands.executeCommand("vscode.executeCompletionItemProvider", uri, new vscode.Position(14, "    x.".length));

            assert.deepEqual(items.filter(({ kind }) => [vscode.CompletionItemKind.Field, vscode.CompletionItemKind.Method].includes(kind))
                .map(({ label }) => label).sort(), ["Mostrar", "clave", "siguiente"]);

            vscode.debug.addBreakpoints([breakpoint]);
            launch = await launchCLRSSession(uri, document.version, false, "DAP con memoria");

            const frame = await waitForStackLine(launch.session, 15);
            const locals = await getScopeVariables(launch.session, frame, "Variables locales");
            const memory = await getScopeVariables(launch.session, frame, "Memoria");

            assert.deepEqual(locals.map(({ name, value }) => `${name} = ${value}`), ["x = 0x1000 → Nodo (dueño)", "z = 0x1000 → Nodo (préstamo, para leer)"]);
            assert.ok(memory.length >= 3, "Los bytes en uso, el máximo y los bloques.");

            const { variables: fields } = await launch.session.customRequest("variables", { variablesReference: locals[0].variablesReference });

            assert.deepEqual(fields.map(({ name, value }) => `${name} = ${value}`), ["clave = 7", "siguiente = NULO"]);
            await launch.session.customRequest("continue", { threadId: 1 });
            await withTimeout(launch.ended, 10_000, "No terminó la sesión con memoria.");

            // Detenerse no deja nada seleccionado: el diagrama es el de todo el programa, con la figura de la estructura.
            assert.equal(vscode.window.visibleTextEditors.find(({ document: shown }) => shown === document).selection.isEmpty, true);

            const previousReady = webviewReadyCount("diagram");
            const opened = await vscode.commands.executeCommand("CLRS.toggleDiagram");
            let svg = null;

            host.saveSvg = async text => { svg = text; return false; };
            await waitForWebviewReady("diagram", previousReady);
            await diagram.postDiagramModel();
            for (let request = 0; svg === null && request < 25; request += 1) {
                await diagram.handlePanelMessage({ type: "request-export-svg", requestId: `mem-${request}`, documentVersion: document.version }, opened.value.panel);
                await new Promise(resolve => setTimeout(resolve, 300));
            }
            for (const text of ["clave: Entero32", "siguiente: Puntero", "Mostrar()"]) { assert.ok(svg?.includes(text), `Falta «${text}» en la figura.`); }
        } finally {
            host.saveSvg = save;
            diagram.disposePanel();
            vscode.debug.removeBreakpoints([breakpoint]);
            launch?.dispose();
            await vscode.commands.executeCommand("workbench.action.closeAllEditors");
            await vscode.workspace.fs.delete(uri, { useTrash: false });
        }
    });

    test("los comentarios de requisitos tienen avisos, sugerencias, ayuda y navegación", async () => {
        application ??= await extension.activate();
        const close = () => vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        const document = await vscode.workspace.openTextDocument({
            language: "clrs-es",
            content: "/*\n#id RF-001\n#requisito Ordenar\n#descripcion Ordena A.\n#priordad Alta\n*/\n" +
                "/* #implementa RF-001 */\nOrdenar(A)\n    retornar A\n\n/* #verifica  */\nOrdenar([2, 1])\n"
        });
        const editor = await vscode.window.showTextDocument(document);
        const label = await waitForDiagnostics(document.uri, items =>
            items.some(item => item.code === "CLRS_REQUIREMENT_UNKNOWN_LABEL"));
        assert.ok(label.every(item => item.severity === vscode.DiagnosticSeverity.Warning));

        const id = new vscode.Position(6, "/* #implementa RF".length);
        const run = (command, ...args) => vscode.commands.executeCommand(command, document.uri, ...args);

        // Al escribir el espacio sólo responden los identificadores, sin código.
        const { items } = await run("vscode.executeCompletionItemProvider",
            new vscode.Position(10, "/* #verifica ".length), " ");
        assert.deepEqual(items.map(item => item.label), ["RF-001"]);

        const [hover] = await run("vscode.executeHoverProvider", id);
        assert.match(hover.contents[0].value, /RF-001[^]*Ordenar[^]*Implementaciones: 1/u);
        const [definition] = await run("vscode.executeDefinitionProvider", id);
        assert.equal((definition.range ?? definition.targetRange).start.line, 1);
        const references = await run("vscode.executeReferenceProvider", id);
        assert.deepEqual(references.map(({ range }) => range.start.line).sort(), [1, 6]);

        // Enter sigue las reglas del archivo de configuración del lenguaje.
        const type = async (text, expected) => {
            const read = () => document.getText().replaceAll("\r\n", "\n");

            // El editor clasifica las líneas nuevas en segundo plano, y las reglas
            // de Enter dependen de esa clasificación. Con el equipo ocupado tarda más.
            // Y VS Code ignora lo tecleado si el foco sigue en otra parte de la ventana.
            for (const wait of [300, 1000, 3000]) {
                await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
                await editor.edit(builder => builder.replace(
                    new vscode.Range(0, 0, document.lineCount, 0), text));
                const end = document.lineAt(document.lineCount - 1).range.end;
                editor.selection = new vscode.Selection(end, end);
                await new Promise(resolve => setTimeout(resolve, wait));
                await vscode.commands.executeCommand("type", { text: "\n" });
                if (read() === text + expected) { return; }
            }
            assert.equal(read(), text + expected);
        };
        await type("    /*", "\n    ");
        await type("/*\n    #version 1.0", "\n    ");
        await type("/*\n#titulo gestion", "\n    ");
        await close();
    });

    test("un archivo de pruebas recibe avisos y sugerencias de sus etiquetas", async () => {
        const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, `etiquetas-${Date.now()}.prueba.clrs`);

        await vscode.workspace.fs.writeFile(uri, Buffer.from(
            "incluir \"clrs.lib.tst\"\n/* @etiquetas humo,  */\nProbarNada()\n    x = 1\n/* @etiquetas lenta, humo */\nProbarOtra()\n    AfirmarIgual(1, 1)\n"));
        try {
            const document = await vscode.workspace.openTextDocument(uri);

            await vscode.window.showTextDocument(document);
            const [warning] = await waitForDiagnostics(uri, all => all.some(item => item.code === "CLRS_TEST_WITHOUT_ASSERTIONS"));
            assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
            assert.equal(warning.range.start.line, 2);

            const { items } = await vscode.commands.executeCommand(
                "vscode.executeCompletionItemProvider", uri, new vscode.Position(1, "/* @etiquetas humo, ".length));
            assert.deepEqual(items.map(item => item.label).filter(label => ["humo", "lenta"].includes(label)),
                ["lenta"]);
        } finally {
            await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
            await vscode.workspace.fs.delete(uri);
        }
    });

    test("genera junto al programa su archivo compilado y su ejecutable, y abre el explorador de pruebas", async () => {
        application ??= await extension.activate();
        const program = await createMultiFileProgram();
        const folder = vscode.Uri.joinPath(program.mainUri, "..");
        const name = path.basename(program.mainUri.path, ".clrs");
        const products = { "CLRS.compileCode": `${name}.clrsb`, "CLRS.exportCode": process.platform === "win32" ? `${name}.exe` : name };

        try {
            const document = await vscode.workspace.openTextDocument(program.mainUri);
            const editor = await vscode.window.showTextDocument(document);

            for (const [command, file] of Object.entries(products)) {
                // Lo que no está guardado también cuenta.
                await editor.edit(edit => edit.insert(new vscode.Position(document.lineCount, 0), "\n"));
                const result = await vscode.commands.executeCommand(command, program.mainUri);

                assert.equal(result.ok, true, result.errors[0]?.message);
                assert.equal(document.isDirty, false);
                assert.equal(path.basename(result.value.filePath), file);
                assert.ok((await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder, file))).size > 0);
            }
            await vscode.commands.executeCommand("CLRS.testCode");
        } finally { await program.dispose(); }
    });

    test("crea las pruebas junto al programa, listas para ejecutarse", async () => {
        application ??= await extension.activate();
        const { tree, runController } = application.testing;
        const program = await createMultiFileProgram();
        const uri = vscode.Uri.joinPath(program.utilUri, "..", "util.prueba.clrs");

        try {
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(program.utilUri));
            assert.equal((await vscode.commands.executeCommand("CLRS.createTestFile")).status, "created");

            const { document } = vscode.window.activeTextEditor;
            assert.deepEqual([document.uri.toString(), document.languageId, document.isDirty], [uri.toString(), "clrs-es", false]);
            assert.match(document.getText(), /incluir "\.\/util\.clrs"/u);
            await waitUntil(() => tree.getFile(uri)?.tests.size === 1, "El archivo creado no apareció en el panel.");
            assert.deepEqual(vscode.languages.getDiagnostics(uri), []);
            await runController.run(new vscode.TestRunRequest([tree.getFile(uri).item]));

            // La segunda vez lo abre sin tocarlo, también desde el propio archivo de pruebas.
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(program.utilUri));
            assert.equal((await vscode.commands.executeCommand("CLRS.createTestFile")).status, "exists");
            assert.equal(vscode.window.activeTextEditor.document.uri.toString(), uri.toString());

            // El fragmento toma el nombre del programa del nombre del archivo.
            const editor = vscode.window.activeTextEditor;
            const snippets = JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(
                vscode.Uri.joinPath(extension.extensionUri, "extension/snippets/clrs-testing.code-snippets"))));
            await editor.edit(edit => edit.delete(new vscode.Range(0, 0, document.lineCount, 0)));
            await editor.insertSnippet(new vscode.SnippetString(snippets["Archivo de Pruebas"].body.join("\n")));
            assert.match(document.getText().replaceAll("\r\n", "\n"),
                /^incluir "clrs\.lib\.tst"\nincluir "\.\/util\.clrs"\n\nProbarNombre\(\)\n    AfirmarIgual\(esperado, obtenido\)$/u);
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        } finally {
            await program.dispose();
        }
    });

    test("el panel lista las pruebas de un archivo y las ejecuta", async () => {
        application ??= await extension.activate();
        const { tree, runController } = application.testing;
        const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, `panel-${Date.now()}.prueba.clrs`);

        await vscode.workspace.fs.writeFile(uri, Buffer.from(
            "incluir \"clrs.lib.tst\"\n/* @etiquetas lenta */\nProbarDoble(caso, n)\n    AfirmarIgual(4, n * 2)\n" +
            "CasosDoble()\n    retornar [[\"bien\", 2], [\"mal\", 3]]\n"));
        try {
            await waitUntil(() => tree.getFile(uri)?.tests.size === 1, "El archivo no apareció en el panel.");
            const test = tree.getFile(uri).tests.get("ProbarDoble");
            assert.deepEqual([test.label, test.range.start.line, test.tags.map(tag => tag.id)], ["Doble", 2, ["lenta"]]);

            await runController.run(new vscode.TestRunRequest([test]));
            const cases = [];
            test.children.forEach(item => cases.push(item.label));
            assert.deepEqual(cases, ["bien", "mal"]);

            // Depurar se detiene en la prueba, en cada uno de sus casos.
            const frames = await debugTests(runController, [test], new vscode.Location(uri, new vscode.Position(3, 0)), 2);
            for (const frame of frames) {
                assert.deepEqual([frame.name, frame.line], ["ProbarDoble", 4]);
                assert.equal(frame.source.path.toLowerCase(), uri.fsPath.toLowerCase());
            }
        } finally {
            await vscode.workspace.fs.delete(uri);
        }
        await waitUntil(() => tree.getFile(uri) == null, "El archivo borrado sigue en el panel.");
    });

    test("depurar una prueba usa lo que se ve en el editor y no guarda nada", async () => {
        application ??= await extension.activate();
        const { tree, runController } = application.testing;
        const program = await createMultiFileProgram();
        const uri = vscode.Uri.joinPath(program.mainUri, "..", "sin-guardar.prueba.clrs");

        try {
            await vscode.workspace.fs.writeFile(uri, Buffer.from("incluir \"clrs.lib.tst\"\nProbarDuplicar()\n    AfirmarIgual(4, 4)\n"));
            await waitUntil(() => tree.getFile(uri)?.tests.size === 1, "El archivo no apareció en el panel.");

            // En el disco todavía no incluye el archivo del punto de interrupción.
            const document = await vscode.workspace.openTextDocument(uri);
            const editor = await vscode.window.showTextDocument(document);
            await editor.edit(edit => {
                edit.replace(new vscode.Range(2, 0, 3, 0), "    AfirmarIgual(4, Duplicar(2))\n");
                edit.insert(new vscode.Position(1, 0), "incluir \"./lib/util.clrs\"\n");
            });
            // Con un documento sin título delante, VS Code pediría dónde guardarlo y no empezaría.
            const untitled = await vscode.workspace.openTextDocument({ language: "clrs-es", content: "x = 1\n" });
            await vscode.window.showTextDocument(untitled);

            const [frame] = await debugTests(runController, [tree.getFile(uri).item],
                new vscode.Location(program.utilUri, new vscode.Position(1, 0)), 1);

            assert.deepEqual([frame.name, frame.line], ["Duplicar", 2]);
            assert.equal(frame.source.path.toLowerCase(), program.utilUri.fsPath.toLowerCase());
            assert.deepEqual([document.isDirty, untitled.isDirty], [true, true]);

            await vscode.window.showTextDocument(untitled);
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        } finally {
            await program.dispose();
        }
    });

    test("la cobertura de un archivo de pruebas es del programa que incluye, y llega a su diagrama", async () => {
        application ??= await extension.activate();
        const { tree, runController, coverageStore } = application.testing;
        const program = await createMultiFileProgram();
        const uri = vscode.Uri.joinPath(program.mainUri, "..", "util.prueba.clrs");
        const diagram = application.controllers.diagram;
        const host = application.hosts.diagram;
        const sent = [];

        // Lo que se envía a la vista real, y si VS Code lo entregó.
        host.createPanel = (...options) => {
            const panel = Object.getPrototypeOf(host).createPanel.apply(host, options);

            return {
                ...panel,
                postMessage(message) {
                    const delivered = panel.postMessage(message);

                    if (message.type === "test-coverage") { sent.push({ ...message, delivered }); }
                    return delivered;
                }
            };
        };

        try {
            await vscode.workspace.fs.writeFile(uri, Buffer.from(
                "incluir \"clrs.lib.tst\"\nincluir \"./lib/util.clrs\"\nProbarDuplicar()\n    AfirmarIgual(4, Duplicar(2))\n"));
            await waitUntil(() => tree.getFile(uri)?.tests.size === 1, "El archivo no apareció en el panel.");

            const util = await vscode.workspace.openTextDocument(program.utilUri);
            await vscode.window.showTextDocument(util);
            const previousReady = webviewReadyCount("diagram");
            assert.equal((await vscode.commands.executeCommand("CLRS.toggleDiagram")).ok, true);
            await waitForWebviewReady("diagram", previousReady);

            await runController.coverageProfile.runHandler(
                new vscode.TestRunRequest([tree.getFile(uri).item], [], runController.coverageProfile),
                new vscode.CancellationTokenSource().token);

            const snapshot = coverageStore.getSnapshot(program.utilUri.fsPath);
            const { coverage, documentVersion } = snapshot;
            assert.equal(documentVersion, util.version);
            assert.deepEqual(coverage.points.map(({ kind, hitCount }) => [kind, hitCount]).toSorted(), [["function", 1], ["statement", 1]]);
            assert.equal(coverageStore.getSnapshot(uri.fsPath), null);

            const last = sent.at(-1);

            assert.deepEqual([last.documentVersion, last.coverage?.points], [util.version, coverage.points], "El diagrama abierto no reconoce la cobertura.");
            assert.equal(await last.delivered, true, "La vista no recibió la cobertura.");
        } finally {
            delete host.createPanel;
            diagram.disposePanel();
            await program.dispose();
        }
    });

    test("el diagrama agrega y quita una biblioteca en un documento sin guardar", async () => {
        application ??= await extension.activate();
        const diagram = application.controllers.diagram;
        const previousReady = webviewReadyCount("diagram");
        try {
            const document = await vscode.workspace.openTextDocument({
                language: "clrs-es", content: "escribir Longitud([1, 2])"
            });
            await vscode.window.showTextDocument(document);
            const opened = await vscode.commands.executeCommand("CLRS.toggleDiagram");
            assert.equal(opened.ok, true);
            const { panel } = opened.value;
            await waitForWebviewReady("diagram", previousReady);

            // El selector nativo empieza en la primera biblioteca que falta.
            let added = null;
            const adding = diagram.handlePanelMessage({ type: "include-add", documentVersion: document.version }, panel)
                .then(result => { added = result; });
            await waitUntil(async () => {
                await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");
                return added != null;
            }, "No se eligió la biblioteca.");
            await adding;
            assert.deepEqual(added.value, { added: true, path: "clrs.lib.std" }, added.errors?.[0]?.message);
            assert.equal(document.getText().replaceAll("\r\n", "\n"),
                "incluir \"clrs.lib.std\"\n\nescribir Longitud([1, 2])");
            await waitForDiagnostics(document.uri, items => items.length === 0);

            const removed = await diagram.handlePanelMessage({
                type: "include-remove", documentVersion: document.version, index: 0, path: "clrs.lib.std"
            }, panel);
            assert.equal(removed.value?.removed, true, removed.errors?.[0]?.message);
            assert.equal(document.getText(), "escribir Longitud([1, 2])");
        } finally {
            diagram.disposePanel();
            await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
        }
    });

    test("el diagrama real pasa a un archivo incluido y regresa", async () => {
        application ??= await extension.activate();
        const program = await createMultiFileProgram();
        const diagram = application.controllers.diagram;
        const previousReady = webviewReadyCount("diagram");
        let subscription;
        try {
            const main = await vscode.workspace.openTextDocument(program.mainUri);
            await vscode.window.showTextDocument(main);
            const opened = await vscode.commands.executeCommand("CLRS.toggleDiagram");
            assert.equal(opened.ok, true);
            const { panel } = opened.value;
            const bindings = [];
            subscription = panel.onMessage(message => {
                if (message.type === "document-ready") { bindings.push(message.bindingId); }
            });
            await waitForWebviewReady("diagram", previousReady);

            const followed = await diagram.handlePanelMessage({
                type: "include-open", documentVersion: main.version, index: 0, path: "./lib/util.clrs"
            }, panel);
            assert.equal(followed.value?.opened, true, followed.errors?.[0]?.message);
            assert.equal(vscode.Uri.file(diagram.document.filePath).toString(), program.utilUri.toString());
            assert.equal(diagram.panel, panel, "se conserva el mismo panel");
            assert.deepEqual(diagram.trail.describe().map(step => step.name), ["main.clrs", "util.clrs"]);
            // La vista real confirma el documento nuevo antes de que el host la atienda.
            await waitUntil(() => bindings.includes(diagram.bindingId), "La vista no confirmó el archivo incluido.");

            const [{ step }] = diagram.trail.describe();
            const returned = await diagram.handlePanelMessage({ type: "trail-open", bindingId: diagram.bindingId, step }, panel);
            assert.equal(returned.value?.opened, true, returned.errors?.[0]?.message);
            assert.equal(vscode.Uri.file(diagram.document.filePath).toString(), program.mainUri.toString());
            await waitUntil(() => bindings.includes(diagram.bindingId), "La vista no confirmó el regreso.");
        } finally {
            subscription?.dispose();
            diagram.disposePanel();
            await program.dispose();
        }
    });

    test("un punto en un encabezado pasa a su primera instrucción, y sin depurar no detiene nada", async () => {
        application ??= await extension.activate();
        const program = await createMultiFileProgram();
        const breakpoint = new vscode.SourceBreakpoint(new vscode.Location(program.mainUri, new vscode.Position(2, 0)));
        let launch;
        let running = false;
        try {
            const main = await vscode.workspace.openTextDocument(program.mainUri);
            await vscode.window.showTextDocument(main);
            vscode.debug.addBreakpoints([breakpoint]);

            launch = await launchCLRSSession(program.mainUri, main.version, false, "DAP sin depurar", { noDebug: true });
            running = true;
            await withTimeout(launch.ended, 10_000, "«Ejecutar sin depurar» se detuvo.");
            running = false;
            launch.dispose();

            launch = await launchCLRSSession(program.mainUri, main.version, false, "DAP con un encabezado");
            running = true;
            await waitForStackLine(launch.session, 4);
            assert.equal((await launch.session.getDebugProtocolBreakpoint(breakpoint)).line, 4);
            await launch.session.customRequest("continue", { threadId: 1 });
            await withTimeout(launch.ended, 10_000, "No terminó la sesión.");
            running = false;
        } finally {
            vscode.debug.removeBreakpoints([breakpoint]);
            if (running) { await vscode.debug.stopDebugging(launch.session); }
            launch?.dispose();
            await program.dispose();
        }
    });

    test("un breakpoint en un archivo incluido detiene la sesión en ese archivo", async () => {
        application ??= await extension.activate();
        const program = await createMultiFileProgram();
        const breakpoint = new vscode.SourceBreakpoint(
            new vscode.Location(program.utilUri, new vscode.Position(1, 0)));
        let launch;
        let running = false;
        try {
            const main = await vscode.workspace.openTextDocument(program.mainUri);
            await vscode.window.showTextDocument(main);
            vscode.debug.addBreakpoints([breakpoint]);
            launch = await launchCLRSSession(program.mainUri, main.version, false, "DAP con incluir");
            running = true;

            const included = await waitForStackLine(launch.session, 2);
            assert.equal(vscode.Uri.file(included.source.path).toString(), program.utilUri.toString());

            const { stackFrames } = await launch.session.customRequest("stackTrace", { threadId: 1 });
            assert.deepEqual(
                stackFrames.map(frame => path.basename(frame.source.path)).slice(0, 2),
                ["util.clrs", "main.clrs"]
            );

            await launch.session.customRequest("stepOut", { threadId: 1 });
            const caller = await waitForStackLine(launch.session, 5);
            assert.equal(vscode.Uri.file(caller.source.path).toString(), program.mainUri.toString());
            await launch.session.customRequest("continue", { threadId: 1 });
            await withTimeout(launch.ended, 10_000, "No terminó la sesión con archivos incluidos.");
            running = false;
        } finally {
            vscode.debug.removeBreakpoints([breakpoint]);
            if (running) { await vscode.debug.stopDebugging(launch.session); }
            launch?.dispose();
            await program.dispose();
        }
    });

    test("alterna comentarios de bloque y de línea con los comandos del editor", async () => {
        // El filtro del explorador de pruebas es también un editor: si la ventana no tiene el foco, VS Code puede comentar en él.
        await vscode.commands.executeCommand("workbench.action.closeSidebar");
        const document = await vscode.workspace.openTextDocument({ language: "clrs-es", content: "x = 1" });
        const editor = await vscode.window.showTextDocument(document);
        const selectAll = () => {
            const end = document.lineAt(document.lineCount - 1).range.end;
            editor.selection = new vscode.Selection(new vscode.Position(0, 0), end);
        };

        selectAll();
        await vscode.commands.executeCommand("editor.action.blockComment");
        assert.equal(document.getText(), "/* x = 1 */");
        selectAll();
        await vscode.commands.executeCommand("editor.action.blockComment");
        assert.equal(document.getText(), "x = 1");
        selectAll();
        await vscode.commands.executeCommand("editor.action.commentLine");
        assert.equal(document.getText(), "// x = 1");

        await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    });

    test("devuelve un error estructurado sin documento CLRS activo", async () => {
        const nonClrsDocument =
            await vscode.workspace
                .openTextDocument({
                    language: "plaintext",
                    content: "sin documento CLRS activo"
                });

        await vscode.window
            .showTextDocument(nonClrsDocument);

        const result =
            await vscode.commands
                .executeCommand(
                    "CLRS.showRequirements"
                );

        assert.equal(result.ok, false);
        assert.equal(
            result.errors[0].code,
            "CLRS_NO_ACTIVE_DOCUMENT"
        );
    });

    test("desactiva y libera la aplicación de forma idempotente", async () => {
        const entry =
            await import(
                "../../extension-dist/extension.js"
            );

        entry.deactivate();
        entry.deactivate();

        assert.equal(
            application
                .lifecycle.disposed,
            true
        );
    });
});

/**
 * Depura desde el panel con un punto de interrupción y continúa en cada parada.
 * Devuelve el primer nivel de la pila de cada una.
 */
async function debugTests(runController, items, location, count) {
    const breakpoint = new vscode.SourceBreakpoint(location);
    const frames = [];
    const messages = [];
    let session = null;
    let stopCount = 0;
    const tracker = vscode.debug.registerDebugAdapterTrackerFactory("clrs", {
        createDebugAdapterTracker: started => ({
            onWillReceiveMessage: message => {
                messages.push(`> ${message.command} ${JSON.stringify(message.arguments?.breakpoints ?? "")}`);
            },
            onDidSendMessage: message => {
                messages.push(`< ${message.event ?? message.command} ${message.body?.output ?? message.message ?? ""}`);
                if (message.event === "stopped") {
                    session = started;
                    stopCount += 1;
                }
            }
        })
    });

    vscode.debug.addBreakpoints([breakpoint]);
    try {
        let isFinished = false;
        const running = runController.run(new vscode.TestRunRequest(items), undefined, { isDebugging: true })
            .finally(() => { isFinished = true; });

        for (let expected = 1; expected <= count; expected += 1) {
            await waitUntil(() => stopCount >= expected || isFinished, `La depuración no avanza:\n${messages.join("\n")}`);
            assert.equal(stopCount, expected, `No se detuvo en la parada ${expected}:\n${messages.join("\n")}`);
            frames.push(await waitForStackLine(session, location.range.start.line + 1));
            await session.customRequest("continue", { threadId: 1 });
        }
        await withTimeout(running, 10_000, "La depuración de la prueba no terminó.");
        session = null;
    } finally {
        vscode.debug.removeBreakpoints([breakpoint]);
        tracker.dispose();
        if (session != null) { await vscode.debug.stopDebugging(session); }
    }

    return frames;
}

let multiFilePrograms = 0;

/**
 * Un programa de dos archivos en la copia temporal del workspace.
 *
 * Cada programa tiene su carpeta. VS Code avisa tarde de que un archivo se
 * borró y retira sus breakpoints: con la misma ruta perdería los del siguiente.
 */
/**
 * Crea una carpeta y espera a que VS Code la vigile. En Linux, su vigilante no revisa lo que ya
 * hay dentro de una carpeta nueva: si se crean dos seguidas, puede no enterarse nunca de lo que
 * pase en la segunda.
 */
async function createWatchedDirectory(uri) {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.workspace.workspaceFolders[0], "**"));
    let isWatched = false;
    const subscription = watcher.onDidCreate(created => { isWatched ||= created.toString() === uri.toString(); });

    try {
        await vscode.workspace.fs.createDirectory(uri);
        await waitUntil(() => isWatched, `VS Code no avisó de la carpeta nueva ${uri.fsPath}.`);
    } finally {
        subscription.dispose();
        watcher.dispose();
    }
}

/** @param {{ isWatched?: boolean }} [options] `isWatched`: la prueba depende de los cambios en el disco. */
async function createMultiFileProgram({ isWatched = false } = {}) {
    const root = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, `varios-archivos-${++multiFilePrograms}`);
    const mainUri = vscode.Uri.joinPath(root, "main.clrs");
    const utilUri = vscode.Uri.joinPath(root, "lib", "util.clrs");
    const write = (uri, lines) => vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(`${lines.join("\n")}\n`));

    const createDirectory = isWatched ? createWatchedDirectory : uri => vscode.workspace.fs.createDirectory(uri);

    await createDirectory(root);
    await createDirectory(vscode.Uri.joinPath(root, "lib"));
    await write(utilUri, ["Duplicar(x)", "    retornar x * 2"]);
    await write(mainUri, ["incluir \"./lib/util.clrs\"", "", "Principal()", "    valor = Duplicar(21)", "    escribir valor"]);

    return {
        mainUri,
        utilUri,
        async dispose() {
            const inside = uri => uri?.toString().startsWith(`${root.toString()}/`);
            for (const document of vscode.workspace.textDocuments) {
                if (inside(document.uri) && document.isDirty) {
                    await vscode.window.showTextDocument(document);
                    await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
                }
            }
            const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab => inside(tab.input?.uri));
            if (tabs.length > 0) { await vscode.window.tabGroups.close(tabs); }
            await vscode.workspace.fs.delete(root, { recursive: true, useTrash: false });
        }
    };
}

/** Con paciencia: en un equipo lento, la primera terminal tarda en abrirse. Si todo va bien, no se nota. */
async function waitUntil(condition, message) {
    const deadline = Date.now() + 30_000;
    while (!await condition()) {
        if (Date.now() > deadline) { assert.fail(message); }
        await new Promise(resolve => setTimeout(resolve, 50));
    }
}

/** Cómo avisa cada vista de que está lista: su controlador, el método que recibe sus mensajes y el mensaje. */
const VIEWS = {
    diagram: ["diagram", "handlePanelMessage", "webview-ready"],
    "complexity-report": ["complexityReport", "handlePanelMessage", "ready"],
    requirements: ["requirements", "handleMessage", "ready"]
};
const readyViews = new Map();

/** Cuenta los avisos de las vistas, que llegan a su controlador como siempre. */
function followViews({ controllers }) {
    for (const [mode, [name, method, type]] of Object.entries(VIEWS)) {
        const controller = controllers[name];
        const receive = controller[method].bind(controller);

        controller[method] = (message, ...details) => {
            if (message?.type === type) { readyViews.set(mode, webviewReadyCount(mode) + 1); }

            return receive(message, ...details);
        };
    }
}

function webviewReadyCount(mode) {
    return readyViews.get(mode) ?? 0;
}

async function waitForWebviewReady(mode, before) {
    const deadline = Date.now() + 8000;
    while (webviewReadyCount(mode) <= before && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(webviewReadyCount(mode) > before, `No llegó la señal de la vista real ${mode}.`);
}

async function waitForDiagnostics(
    uri,
    predicate
) {
    const deadline =
        Date.now() + 5000;

    while (Date.now() < deadline) {
        const diagnostics =
            vscode.languages
                .getDiagnostics(uri);

        if (predicate(diagnostics)) {
            return diagnostics;
        }

        await new Promise(
            resolve =>
                setTimeout(
                    resolve,
                    50
                )
        );
    }

    const found = vscode.languages
        .getDiagnostics(uri)
        .map(({ code, message }) => `${code}: ${message}`);

    assert.fail(
        `Los diagnósticos no alcanzaron el estado esperado. Los que hay: ${found.join(" | ") || "ninguno"}.`
    );
}

async function launchCLRSSession(
    uri,
    documentVersion,
    stopOnEntry,
    name = "Prueba DAP avanzada",
    options = undefined
) {
    const runId =
        `clrs-extension-test-${nextDebugRunId++}`;
    const observer = observeDebugSession(
        candidate =>
            candidate.type === "clrs" &&
            candidate.configuration
                .__launchId === runId
    );
    const launched =
        await vscode.debug
            .startDebugging(
                vscode.workspace
                    .getWorkspaceFolder(uri),
                {
                    type: "clrs",
                    request: "launch",
                    name,
                    program: uri.fsPath,
                    __clrsDocumentVersion:
                        documentVersion,
                    __launchId: runId,
                    stopOnEntry
                },
                options
            );

    if (!launched) {
        observer.dispose();
        assert.fail(
            "VS Code rechazó la sesión DAP CLRS."
        );
    }

    const session = await withTimeout(
        observer.started,
        5000,
        "La sesión DAP CLRS no inició."
    );

    return {
        session,
        ended: observer.ended,
        dispose() {
            observer.dispose();
        }
    };
}

let nextDebugRunId = 1;

function observeDebugSession(predicate) {
    let observedSession = null;
    let resolveStarted;
    let resolveEnded;
    const terminatedBeforeStart =
        new Map();
    const started = new Promise(resolve => {
        resolveStarted = resolve;
    });
    const ended = new Promise(resolve => {
        resolveEnded = resolve;
    });
    const startSubscription = vscode.debug
        .onDidStartDebugSession(candidate => {
            if (
                observedSession != null ||
                !predicate(candidate)
            ) {
                return;
            }

            observedSession = candidate;
            resolveStarted(candidate);

            const terminated =
                terminatedBeforeStart.get(
                    candidate.id
                );

            if (terminated) {
                resolveEnded(terminated);
            }
        });
    const endSubscription = vscode.debug
        .onDidTerminateDebugSession(
            candidate => {
                if (!predicate(candidate)) {
                    return;
                }

                if (
                    observedSession?.id ===
                    candidate.id
                ) {
                    resolveEnded(candidate);
                    return;
                }

                terminatedBeforeStart.set(
                    candidate.id,
                    candidate
                );
            }
        );

    return {
        started,
        ended,
        dispose() {
            startSubscription.dispose();
            endSubscription.dispose();
            terminatedBeforeStart.clear();
        }
    };
}

async function waitForStackLine(
    session,
    expectedLine
) {
    const deadline = Date.now() + 10000;
    let lastResult = null;
    let lastError = null;

    while (Date.now() < deadline) {
        try {
            const result =
                await session.customRequest(
                    "stackTrace",
                    {
                        threadId: 1,
                        startFrame: 0,
                        levels: 1
                    }
                );
            lastResult = result;
            const frame =
                result.stackFrames?.[0];

            if (frame?.line === expectedLine) {
                return frame;
            }
        } catch (error) {
            lastError = error;
            // La sesión todavía puede estar iniciando o reanudándose.
        }

        await new Promise(resolve =>
            setTimeout(resolve, 50)
        );
    }

    assert.fail(
        `La sesión DAP ${session.id} no se detuvo en la línea ${expectedLine}. ` +
        `Última pila: ${JSON.stringify(lastResult)}. ` +
        `Último error: ${String(lastError ?? "ninguno")}.`
    );
}

async function getScopeVariables(
    session,
    frame,
    scopeName
) {
    const scopeResult =
        await session.customRequest(
            "scopes",
            { frameId: frame.id }
        );
    const scope =
        scopeResult.scopes.find(item =>
            item.name === scopeName
        );

    assert.ok(
        scope,
        `No se encontró el ámbito ${scopeName}.`
    );

    const variableResult =
        await session.customRequest(
            "variables",
            {
                variablesReference:
                    scope.variablesReference
            }
        );

    return variableResult.variables;
}

function decodeSemanticTokens(data) {
    const tokens = [];
    let line = 0;
    let character = 0;

    for (
        let index = 0;
        index < data.length;
        index += 5
    ) {
        const deltaLine = data[index];
        const deltaCharacter =
            data[index + 1];

        line += deltaLine;
        character = deltaLine === 0
            ? character + deltaCharacter
            : deltaCharacter;
        tokens.push({
            line,
            character,
            length: data[index + 2],
            type: data[index + 3],
            modifiers: data[index + 4]
        });
    }

    return tokens;
}

async function withTimeout(
    promise,
    timeoutMs,
    message
) {
    let timeout;

    try {
        return await Promise.race([
            promise,
            new Promise((resolve, reject) => {
                timeout = setTimeout(
                    () => reject(
                        new Error(message)
                    ),
                    timeoutMs
                );
            })
        ]);
    } finally {
        clearTimeout(timeout);
    }
}
