import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { VSCodeDiagramHost } from "../extension/adapters/VSCodeDiagramHost.js";
import { installCopilotCliSupport } from "../extension/commands/CopilotCommands.js";
import { CodeCommandController } from "../extension/controllers/CodeCommandController.js";
import {
    createWorkspaceCapabilities,
    guardWorkspacePort,
    WorkspaceCapability,
    WORKSPACE_TRUST_REQUIRED
} from "../extension/security/WorkspaceCapabilities.js";

const trustError = { code: WORKSPACE_TRUST_REQUIRED };

test("la política falla cerrada, reevalúa la confianza y rechaza capacidades no declaradas", async () => {
    const workspace = {};
    const capabilities = createWorkspaceCapabilities(workspace);
    for (const capability of Object.values(WorkspaceCapability)) {
        assert.throws(() => capabilities.require(capability), trustError);
    }
    assert.throws(() => capabilities.check("desconocida"), TypeError);

    let calls = 0;
    const port = guardWorkspacePort(capabilities, WorkspaceCapability.PREPARE_GUI, {
        async prepare(value) {
            calls += 1;
            return value;
        }
    }, ["prepare"]);
    await assert.rejects(port.prepare("GUI"), trustError);
    workspace.isTrusted = true;
    assert.equal(await port.prepare("GUI"), "GUI");
    workspace.isTrusted = false;
    await assert.rejects(port.prepare("GUI"), trustError);
    assert.equal(calls, 1);
});

test("ejecutar no guarda en modo restringido y revalida antes de lanzar después de guardar", async () => {
    const workspace = { isTrusted: false };
    let saves = 0;
    let launches = 0;
    const controller = new CodeCommandController({
        capabilities: createWorkspaceCapabilities(workspace),
        path,
        presenter: { present() {}, info() {} },
        host: {
            getActiveDocument: () => document,
            getWorkspaceRoot() {},
            stopExecution() {},
            writeClipboard() {},
            showGeneratedPath() {},
            runCli() { launches += 1; }
        },
        generateJavaScriptUseCase: { execute() { assert.fail("No se solicitó una exportación."); } }
    });
    const document = {
        filePath: "programa.clrs",
        async save() {
            saves += 1;
            workspace.isTrusted = false;
            return true;
        }
    };

    assertDenied(await controller.runProgram("extension"));
    assert.equal(saves, 0);
    workspace.isTrusted = true;
    assertDenied(await controller.runProgram("extension"));
    assert.equal(saves, 1);
    assert.equal(launches, 0);
});

test("una selección de destino o confirmación no sustituye la confianza al escribir SVG o Copilot", async () => {
    const workspace = { isTrusted: true, fs: { writeFile() { assert.fail("No debe escribir."); } } };
    const vscode = {
        workspace,
        window: {
            async showSaveDialog() { workspace.isTrusted = false; return "diagram.svg"; },
            async showInformationMessage(_message, _details, action) {
                workspace.isTrusted = false;
                return action;
            },
            showWarningMessage() {}
        }
    };
    const diagramHost = new VSCodeDiagramHost(vscode, () => "", {});
    await assert.rejects(diagramHost.saveSvg("<svg/>"), trustError);

    workspace.isTrusted = true;
    const result = await installCopilotCliSupport({
        vscode,
        installer: {
            async install({ confirm }) {
                if (await confirm({ status: "missing", targetPath: "clrs.instructions.md" })) {
                    assert.fail("No debe confirmar la escritura en la configuración personal.");
                }
            }
        }
    });
    assert.equal(result.status, "restricted");
    assert.equal(result.code, WORKSPACE_TRUST_REQUIRED);
});


function assertDenied(result) {
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].code, WORKSPACE_TRUST_REQUIRED);
}
