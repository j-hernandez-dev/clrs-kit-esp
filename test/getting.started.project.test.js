import test from "node:test";
import assert from "node:assert/strict";

import {
    CLRS_GETTING_STARTED_COMMANDS,
    registerGettingStartedCommands
} from "../extension/commands/GettingStartedCommands.js";
import {
    CLRS_CLI_PROGRAM_SOURCE,
    CLRS_CLI_TEST_SOURCE,
    CLRS_GUI_PROGRAM_SOURCE,
    CLRS_GUI_TEST_SOURCE
} from "../extension/getting-started/CLRSExampleProject.js";

test("crea los proyectos CLI y GUI con programa.clrs y sin README", async () => {
    const scenarios = [
        {
            command:
                CLRS_GETTING_STARTED_COMMANDS
                    .CREATE_CLI_PROJECT,
            program: CLRS_CLI_PROGRAM_SOURCE,
            tests: CLRS_CLI_TEST_SOURCE
        },
        {
            command:
                CLRS_GETTING_STARTED_COMMANDS
                    .CREATE_GUI_PROJECT,
            program: CLRS_GUI_PROGRAM_SOURCE,
            tests: CLRS_GUI_TEST_SOURCE
        }
    ];

    for (const scenario of scenarios) {
        const fixture = createFixture({
            informationAction: "Abrir programa"
        });

        registerGettingStartedCommands({
            vscodeApi: fixture.vscode,
            lifecycle: fixture.lifecycle
        });

        const result = await fixture.handlers.get(
            scenario.command
        )();

        assert.equal(result.status, "created");
        assert.equal(result.files.length, 2);
        assert.deepEqual(
            [...fixture.files.entries()],
            [
                [
                    "/proyecto/programa.clrs",
                    scenario.program
                ],
                [
                    "/proyecto/programa.prueba.clrs",
                    scenario.tests
                ]
            ]
        );
        assert.equal(
            fixture.shown.at(0).document.uri.path,
            "/proyecto/programa.clrs"
        );
        assert.equal(fixture.executions.length, 0);
        assert.equal(
            fixture.files.has("/proyecto/README.md"),
            false
        );
    }
});

test("no sobrescribe una carpeta ocupada y respeta la cancelación", async () => {
    const occupied = createFixture({
        entries: [["existente.txt", 1]]
    });

    registerGettingStartedCommands({
        vscodeApi: occupied.vscode,
        lifecycle: occupied.lifecycle
    });

    const occupiedResult =
        await occupied.handlers.get(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_CLI_PROJECT
        )();

    assert.equal(
        occupiedResult.status,
        "not-empty"
    );
    assert.equal(occupied.files.size, 0);
    assert.equal(occupied.warnings.length, 1);

    const cancelled = createFixture({
        selection: undefined
    });

    registerGettingStartedCommands({
        vscodeApi: cancelled.vscode,
        lifecycle: cancelled.lifecycle
    });

    const cancelledResult =
        await cancelled.handlers.get(
            CLRS_GETTING_STARTED_COMMANDS
                .CREATE_GUI_PROJECT
        )();

    assert.equal(
        cancelledResult.status,
        "cancelled"
    );
    assert.equal(cancelled.files.size, 0);
});

function createFixture(options = {}) {
    const projectUri = uri("/proyecto");
    const handlers = new Map();
    const files = new Map();
    const shown = [];
    const warnings = [];
    const executions = [];
    const lifecycle = {
        add() {}
    };
    const vscode = {
        Uri: {
            joinPath(base, relativePath) {
                return uri(
                    `${base.path}/${relativePath}`
                );
            }
        },
        commands: {
            registerCommand(command, handler) {
                handlers.set(command, handler);

                return {
                    dispose() {}
                };
            },
            async executeCommand(
                command,
                ...args
            ) {
                executions.push({
                    command,
                    args
                });
            }
        },
        workspace: {
            isTrusted: true,
            fs: {
                async readDirectory() {
                    return options.entries ?? [];
                },
                async writeFile(fileUri, bytes) {
                    files.set(
                        fileUri.path,
                        new TextDecoder()
                            .decode(bytes)
                    );
                }
            },
            async openTextDocument(fileUri) {
                return {
                    uri: fileUri,
                    getText() {
                        return files.get(
                            fileUri.path
                        );
                    }
                };
            }
        },
        window: {
            async showOpenDialog() {
                return Object.hasOwn(
                    options,
                    "selection"
                )
                    ? options.selection
                    : [projectUri];
            },
            async showWarningMessage(message) {
                warnings.push(message);
            },
            async showInformationMessage() {
                return options
                    .informationAction;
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
        handlers,
        files,
        shown,
        warnings,
        executions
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
