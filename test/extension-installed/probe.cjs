const assert = require("node:assert/strict");
const { realpath, writeFile } = require("node:fs/promises");
const vscode = require("vscode");

exports.run = async () => {
    const { CLRS_VSIX_PROBE_ID: id, CLRS_VSIX_PROBE_VERSION: version,
        CLRS_VSIX_PROBE_INSTALLED: installed, CLRS_VSIX_PROBE_PROGRAM: program,
        CLRS_VSIX_PROBE_MARKER: marker } = process.env;
    const extension = vscode.extensions.getExtension(id);
    assert.ok(extension, "CLRS Kit no se cargó desde el perfil desechable.");
    assert.equal(extension.packageJSON.version, version);
    assert.equal(await realpath(extension.extensionPath), await realpath(installed));

    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(program));
    await vscode.window.showTextDocument(document);
    assert.equal(document.languageId, "clrs-es");
    const commands = await vscode.commands.getCommands();
    for (const command of ["CLRS.runCode", "CLRS.generateCode", "CLRS.debugCode", "CLRS.toggleDiagram"]) {
        assert.ok(commands.includes(command), `Falta el comando registrado ${command}.`);
    }
    const { languageReady } = await extension.activate();
    await languageReady;
    const symbols = !process.env.CLRS_SDK ? null : await vscode.commands.executeCommand("vscode.executeDocumentSymbolProvider", document.uri);
    assert.ok(symbols == null || symbols.some(symbol => symbol.name.includes("Principal")));

    const diagram = await vscode.commands.executeCommand("CLRS.toggleDiagram");
    assert.ok(diagram?.ok && diagram.value?.panel, "No se pudo abrir el diagrama desde el VSIX instalado.");
    diagram.value.panel.dispose();
    await writeFile(marker, JSON.stringify({ version, language: document.languageId, commands: true, diagram: true }));
};
