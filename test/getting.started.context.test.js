import test from "node:test";
import assert from "node:assert/strict";

import {
    CLRS_CONTEXTUAL_START_COMMAND,
    registerContextualStartCommands
} from "../extension/commands/ContextualStartCommands.js";
import {
    CLRS_CONTEXTUAL_START_STATE,
    resolveCLRSContextualStart
} from "../extension/getting-started/CLRSContextualStart.js";

test("clasifica espacios vacíos, programas, pruebas y proyectos probados", () => {
    const programUri = uri("/curso/programa.clrs");
    const testUri = uri(
        "/curso/programa.prueba.clrs"
    );
    const empty = resolveCLRSContextualStart();
    const available = resolveCLRSContextualStart({
        programUris: [programUri]
    });
    const tested = resolveCLRSContextualStart({
        programUris: [programUri],
        testUris: [testUri]
    });
    const activeProgram =
        resolveCLRSContextualStart({
            activeDocument: {
                languageId: "clrs-es",
                uri: programUri
            },
            testUris: [testUri]
        });
    const activeTests =
        resolveCLRSContextualStart({
            activeDocument: {
                // Un archivo de pruebas también es un programa CLRS.
                languageId: "clrs-es",
                uri: testUri
            },
            programUris: [programUri]
        });

    assert.equal(
        empty.state,
        CLRS_CONTEXTUAL_START_STATE.EMPTY
    );
    assert.equal(
        empty.actions[0].commandId,
        "CLRS.createExampleProject"
    );
    assert.match(
        empty.actions[0].label,
        /Crear proyecto CLRS de CLI/
    );
    assert.equal(
        available.state,
        CLRS_CONTEXTUAL_START_STATE
            .PROGRAM_AVAILABLE
    );
    assert.equal(
        available.actions[0].kind,
        "document"
    );
    assert.equal(
        tested.state,
        CLRS_CONTEXTUAL_START_STATE
            .TESTED_PROJECT
    );
    assert.equal(
        activeProgram.state,
        CLRS_CONTEXTUAL_START_STATE
            .PROGRAM_ACTIVE
    );
    assert.ok(
        activeProgram.actions.some(
            action =>
                action.commandId ===
                "workbench.view.testing.focus"
        )
    );
    assert.equal(
        activeTests.state,
        CLRS_CONTEXTUAL_START_STATE
            .TESTS_ACTIVE
    );
    assert.deepEqual(
        activeTests.actions.map(
            action => action.commandId ?? action.documentUri
        ),
        ["CLRS.runCode", "CLRS.debugCode", "workbench.view.testing.focus", programUri, "CLRS.openWalkthrough"]
    );
    assert.equal(
        available.actions[1].commandId,
        "CLRS.createTestFile"
    );
    assert.equal(
        Object.isFrozen(
            activeTests.actions
        ),
        true
    );
});

test("ejecuta la acción elegida para el contexto activo", async () => {
    const fixture = createFixture({
        activeDocument: {
            languageId: "clrs-es",
            uri: uri("/curso/programa.clrs")
        },
        testUris: [
            uri(
                "/curso/programa.prueba.clrs"
            )
        ],
        select(actions) {
            return actions.find(
                action =>
                    action.commandId ===
                    "CLRS.toggleDiagram"
            );
        }
    });

    registerContextualStartCommands({
        vscodeApi: fixture.vscode,
        lifecycle: fixture.lifecycle,
        sdk: fixture.sdk,
        documentResolver: fixture.documentResolver
    });
    const result = await fixture.handlers.get(
        CLRS_CONTEXTUAL_START_COMMAND
    )();

    assert.deepEqual(result, {
        status: "selected",
        state: "program-active",
        action: "CLRS.toggleDiagram"
    });
    assert.deepEqual(fixture.executions, [
        "CLRS.toggleDiagram"
    ]);
    assert.equal(
        fixture.quickPickOptions.title,
        "Continúa con el programa activo"
    );
});

test("abre el programa encontrado sin ejecutar una acción distinta", async () => {
    const programUri =
        uri("/curso/programa.clrs");
    const fixture = createFixture({
        programUris: [programUri],
        select(actions) {
            return actions.find(
                action =>
                    action.kind === "document"
            );
        }
    });

    registerContextualStartCommands({
        vscodeApi: fixture.vscode,
        lifecycle: fixture.lifecycle,
        sdk: fixture.sdk,
        documentResolver: fixture.documentResolver
    });
    const result = await fixture.handlers.get(
        CLRS_CONTEXTUAL_START_COMMAND
    )();

    assert.equal(result.status, "selected");
    assert.equal(
        result.action,
        "file:///curso/programa.clrs"
    );
    assert.equal(
        fixture.shown.at(0).document.uri,
        programUri
    );
    assert.equal(fixture.executions.length, 0);
});

test("la cancelación no ejecuta comandos ni abre documentos", async () => {
    const fixture = createFixture({
        select() {
            return undefined;
        }
    });

    registerContextualStartCommands({
        vscodeApi: fixture.vscode,
        lifecycle: fixture.lifecycle,
        sdk: fixture.sdk,
        documentResolver: fixture.documentResolver
    });
    const result = await fixture.handlers.get(
        CLRS_CONTEXTUAL_START_COMMAND
    )();

    assert.deepEqual(result, {
        status: "cancelled",
        state: "empty"
    });
    assert.equal(fixture.executions.length, 0);
    assert.equal(fixture.shown.length, 0);
});

test("si no hay un CLRS SDK que sirva, lo primero que se ofrece es arreglarlo", async () => {
    const start = async code => {
        const offered = [];
        const fixture = createFixture({
            sdkProblem: { code },
            select(actions) {
                offered.push(...actions);
                return actions[0];
            }
        });

        registerContextualStartCommands({
            vscodeApi: fixture.vscode, lifecycle: fixture.lifecycle, sdk: fixture.sdk, documentResolver: fixture.documentResolver
        });
        await fixture.handlers.get(CLRS_CONTEXTUAL_START_COMMAND)();

        return { offered, executions: fixture.executions };
    };
    const { offered, executions } = await start("CLRS_SDK_NOT_FOUND");

    assert.deepEqual([offered[0].label, offered[0].description], ["$(warning) Descargar CLRS SDK", "Falta instalar CLRS SDK."]);
    // Lo de siempre sigue detrás.
    assert.equal(offered[1].commandId, "CLRS.createExampleProject");
    assert.deepEqual(executions, ["CLRS.downloadSdk"]);
    assert.deepEqual((await start("CLRS_SDK_NEW")).executions, [["extension.open", "j-hernandez-dev.clrs-kit-esp"]]);
});

function createFixture(options = {}) {
    const handlers = new Map();
    const executions = [];
    const shown = [];
    const lifecycle = {
        resources: [],
        add(...resources) {
            this.resources.push(...resources);
        }
    };
    let quickPickOptions = null;
    const vscode = {
        commands: {
            registerCommand(command, handler) {
                handlers.set(command, handler);

                return {
                    dispose() {}
                };
            },
            async executeCommand(...command) {
                executions.push(command.length === 1 ? command[0] : command);
            }
        },
        workspace: {
            async findFiles(pattern, excluded) {
                // Un archivo de pruebas no es el programa del proyecto.
                assert.equal(excluded.includes("*.prueba.clrs"), pattern === "**/*.clrs");

                return pattern === "**/*.clrs"
                    ? options.programUris ?? []
                    : options.testUris ?? [];
            },
            async openTextDocument(documentUri) {
                return {
                    uri: documentUri
                };
            }
        },
        window: {
            async showQuickPick(
                actions,
                quickPick
            ) {
                quickPickOptions = quickPick;

                return options.select(actions);
            },
            async showTextDocument(
                document,
                editorOptions
            ) {
                shown.push({
                    document,
                    options: editorOptions
                });
            }
        }
    };

    return {
        vscode,
        lifecycle,
        documentResolver: { getDocument: () => options.activeDocument ?? null },
        sdk: { async find() { if (options.sdkProblem) { throw options.sdkProblem; } } },
        handlers,
        executions,
        shown,
        get quickPickOptions() {
            return quickPickOptions;
        }
    };
}

function uri(path) {
    return Object.freeze({
        path,
        toString() {
            return `file://${path}`;
        }
    });
}
