import assert from "node:assert/strict";
import test from "node:test";

import { DisposableStore } from "../extension/application/DisposableStore.js";
import { BrokerCLRSTestIntegration } from "../extension/testing/BrokerCLRSTestIntegration.js";
import { CLRSTestDiscoveryController } from "../extension/testing/CLRSTestDiscoveryController.js";
import { CLRSTestWorkspaceEventKind, VSCodeCLRSTestWorkspace } from "../extension/testing/VSCodeCLRSTestWorkspace.js";

test("los ámbitos liberan recursos en orden inverso, incluso si uno falla", () => {
    const disposed = [];
    const monitor = { dispose: () => disposed.push("monitor") };
    const editor = new DisposableStore();
    const execution = new DisposableStore();
    const root = new DisposableStore();
    const failure = new Error("fallo al eliminar el panel");
    const panel = { dispose() { disposed.push("panel"); throw failure; } };
    editor.add({ dispose: () => disposed.push("editor") });
    execution.add({ dispose: () => disposed.push("terminal") }, panel, panel);
    root.add(monitor, editor, execution);

    assert.throws(() => root.dispose(), error =>
        error instanceof AggregateError && error.errors[0].errors[0] === failure);
    assert.deepEqual(disposed, ["panel", "terminal", "editor", "monitor"]);
    root.dispose();
    const late = { dispose: () => disposed.push("registro tardío") };
    execution.add(late, late);
    assert.deepEqual(disposed, ["panel", "terminal", "editor", "monitor", "registro tardío"]);
    assert.equal(root.resources.length, 0);
    assert.equal(execution.resources.length, 0);
});

test("crear los observadores de pruebas es reversible si falla el segundo", () => {
    const failure = new Error("segundo observador no disponible");
    let created = 0;
    let disposed = 0;
    const workspace = new VSCodeCLRSTestWorkspace({
        workspace: {
            async findFiles() { return []; },
            fs: { async readFile() {}, async stat() {} },
            createFileSystemWatcher() {
                created += 1;
                if (created === 2) { throw failure; }
                return { dispose() { disposed += 1; } };
            }
        }
    });

    assert.throws(() => workspace.subscribe(() => {}), error => error === failure);
    assert.equal(created, 2);
    assert.equal(disposed, 1);
});

test("cerrar una integración BROKER durante el arranque no abre una suscripción tardía", async () => {
    const load = Promise.withResolvers();
    let opened = 0;
    let closed = 0;
    const integration = new BrokerCLRSTestIntegration({
        gameSession: {
            initialize: () => load.promise,
            subscribe() {
                opened += 1;
                return { dispose() { closed += 1; } };
            },
            getState: () => assert.fail("No se consulta una partida cerrada.")
        },
        documentHost: { getActiveDocumentReference() {} },
        executor: { execute() {} }
    });
    const ready = integration.start();
    integration.dispose();
    load.resolve();
    assert.deepEqual((await ready).roots, []);
    assert.equal(integration.gameSubscription, null);
    assert.equal(opened, 1);
    assert.equal(closed, 1);
});

test("un descubrimiento externo pendiente no repuebla el explorador después de desactivar", async () => {
    const load = Promise.withResolvers();
    let notify;
    let notifyWorkspace;
    let removals = 0;
    const controller = new CLRSTestDiscoveryController({
        vscodeApi: { tests: { createTestController() { assert.fail("No debe abrir un explorador."); } } },
        discovery: {
            async discover() {}, async refresh() {}, async remove() {},
            getSnapshot: () => ({ entries: [] }),
            subscribe() {}
        },
        workspace: {
            subscribe(listener) { notifyWorkspace = listener; },
            toUri() {},
            describePath() {}
        }
    });
    await controller.start();
    const ready = controller.attachExternalSource({
        id: "external",
        start: () => load.promise,
        getSnapshot: () => ({ roots: [] }),
        subscribe(listener) {
            notify = listener;
            return { dispose() { removals += 1; } };
        }
    });
    const lateSnapshot = { roots: [{ label: "resultado tardío" }] };
    controller.dispose();
    notify(lateSnapshot);
    notifyWorkspace({ kind: CLRSTestWorkspaceEventKind.DEFINITION_CHANGED, definitionPath: "late.clrs-tests.json" });
    load.resolve(lateSnapshot);
    await ready;
    assert.equal(removals, 1);
    assert.equal(controller.externalSnapshots.size, 0);
    assert.equal(controller.changeTimers.size, 0);
    assert.equal(controller.isActive, false);
});
