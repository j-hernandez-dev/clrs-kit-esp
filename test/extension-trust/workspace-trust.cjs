const assert = require("node:assert/strict");
const { writeFile } = require("node:fs/promises");
const vscode = require("vscode");

const trustRequired = "CLRS_WORKSPACE_TRUST_REQUIRED";

exports.run = async function () {
    assert.equal(vscode.workspace.isTrusted, false, "La prueba debe ejecutarse en modo restringido real.");
    const extension = vscode.extensions.getExtension("j-hernandez-dev.clrs-kit-esp");
    assert.ok(extension);
    assert.equal(extension.packageJSON.capabilities.untrustedWorkspaces.supported, "limited");

    const workspace = vscode.workspace.workspaceFolders[0];
    const uri = vscode.Uri.joinPath(workspace.uri, "programa.clrs");
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document);
    const application = await extension.activate();
    assert.ok(application);
    assert.equal(application.broker95, undefined, "CLRS Kit 3.0.0 no incluye BROKER.95.");

    const hovers = await vscode.commands.executeCommand("vscode.executeHoverProvider", uri, new vscode.Position(2, 14));
    assert.ok(hovers.length > 0, "El análisis del editor sigue activo.");
    await editor.edit(builder => builder.insert(new vscode.Position(0, 0), "\n"));
    assert.equal(document.isDirty, true);
    const terminals = vscode.window.terminals.length;

    for (const command of [
        "CLRS.runCode", "CLRS.debugCode", "CLRS.generateCode"
    ]) {
        assertDenied(await vscode.commands.executeCommand(command), command);
    }
    for (const command of ["CLRS.createExampleProject", "CLRS.createGuiProject", "CLRS.installCopilotCliSupport"]) {
        const result = await vscode.commands.executeCommand(command);
        assert.equal(result.status, "restricted", command);
        assert.equal(result.code, trustRequired, command);
    }

    assert.equal(application.providers.debugConfiguration.resolveDebugConfiguration(workspace, {
        type: "clrs", request: "launch", name: "Prueba de confianza", program: uri.fsPath
    }), undefined, "La configuración desde launch.json/F5 se rechaza.");

    await application.testing.ready;
    const testProfile = application.testing.runProfile;
    const coverageProfile = application.testing.runController.coverageProfile;
    const debugProfile = application.testing.debugProfile;
    assert.ok(testProfile && coverageProfile && debugProfile, "Se descubren pruebas declarativas.");
    const token = new vscode.CancellationTokenSource();
    const executor = application.testing.executor;
    const execute = executor.execute;
    let invocations = 0;
    executor.execute = () => { invocations += 1; throw new Error("Ejecutor alcanzado sin confianza"); };
    try {
        for (const profile of [testProfile, coverageProfile, debugProfile]) {
            await profile.runHandler(new vscode.TestRunRequest(), token.token);
        }
    } finally {
        executor.execute = execute;
        token.dispose();
    }
    assert.equal(invocations, 0, "Los perfiles restringidos no alcanzan al ejecutor de pruebas.");

    const diagram = await vscode.commands.executeCommand("CLRS.toggleDiagram");
    assert.equal(diagram.ok, true, "El diagrama se puede consultar.");
    try {
        for (const type of ["execute-document", "save-document", "request-export-svg", "diagram-edit"]) {
            assertDenied(await application.controllers.diagram.handlePanelMessage({
                type, requestId: "restricted", expectedDocumentVersion: document.version, documentVersion: document.version
            }, diagram.value.panel), type);
        }
    } finally {
        application.controllers.diagram.disposePanel();
    }
    await vscode.window.showTextDocument(document);
    const report = await vscode.commands.executeCommand("CLRS.showComplexityReport");
    assert.equal(report.ok, true, "El informe de complejidad se puede consultar.");
    const complexityReport = application.controllers.complexityReport;
    try {
        const published = await until(() => complexityReport.publishedReport);
        assertDenied(await complexityReport.handlePanelMessage({
            type: "request-export-pdf", functionId: [...published.functions.keys()][0], documentVersion: published.documentVersion
        }, complexityReport.panel), "request-export-pdf");
    } finally {
        complexityReport.disposePanel();
    }

    assert.equal(document.isDirty, true, "Una acción denegada no puede guardar el documento.");
    assert.equal(vscode.window.terminals.length, terminals);
    assert.equal(vscode.debug.activeDebugSession, undefined);
    const files = await vscode.workspace.fs.readDirectory(workspace.uri);
    assert.deepEqual(files.map(([name]) => name).sort(), ["programa.clrs", "programa.clrs-tests.json"]);
    await writeFile(process.env.CLRS_TRUST_TEST_MARKER, JSON.stringify({ trusted: false, completed: true }));
};

async function until(read) {
    const deadline = Date.now() + 10_000;
    while (!read() && Date.now() < deadline) { await new Promise(resolve => setTimeout(resolve, 25)); }
    assert.ok(read(), "El informe no llegó a publicarse.");
    return read();
}

function assertDenied(result, operation) {
    assert.equal(result?.ok, false, operation);
    assert.equal(result.errors[0]?.code, trustRequired, operation);
}
