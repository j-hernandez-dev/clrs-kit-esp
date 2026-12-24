import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
    CLRS_EXTENSION_ID,
    CLRS_FIRST_PROGRAM_SOURCE,
    CLRS_FIRST_TEST_SUITE_SOURCE,
    CLRS_GETTING_STARTED_COMMANDS,
    CLRS_WALKTHROUGH_ID,
    registerGettingStartedCommands
} from "../extension/commands/GettingStartedCommands.js";
import {
    createExtensionConfiguration
} from "../extension/config/ExtensionConfiguration.js";
import {
    createViewState
} from "../extension/providers/ViewState.js";

test("registra el inicio guiado y abre documentos iniciales sin guardarlos", async () => {
    const fixture = createFixture();
    const registration =
        registerGettingStartedCommands({
            vscodeApi: fixture.vscode,
            lifecycle: fixture.lifecycle,
            languageId: "clrs-es"
        });

    assert.equal(
        registration.walkthroughId,
        CLRS_WALKTHROUGH_ID
    );
    assert.deepEqual(
        registration.commandIds,
        Object.values(
            CLRS_GETTING_STARTED_COMMANDS
        )
    );
    assert.equal(
        fixture.lifecycle.resources.length,
        5
    );

    await fixture.handlers.get(
        CLRS_GETTING_STARTED_COMMANDS
            .OPEN_WALKTHROUGH
    )();

    assert.deepEqual(
        fixture.executions,
        [{
            command:
                "workbench.action.openWalkthrough",
            args: [
                `${CLRS_EXTENSION_ID}#${CLRS_WALKTHROUGH_ID}`,
                false
            ]
        }]
    );

    const program = await fixture.handlers.get(
        CLRS_GETTING_STARTED_COMMANDS
            .CREATE_PROGRAM
    )();
    const suite = await fixture.handlers.get(
        CLRS_GETTING_STARTED_COMMANDS
            .CREATE_TEST_SUITE
    )();

    assert.equal(
        program.languageId,
        "clrs-es"
    );
    assert.equal(
        program.getText(),
        CLRS_FIRST_PROGRAM_SOURCE
    );
    assert.equal(suite.languageId, "json");
    assert.deepEqual(
        JSON.parse(suite.getText()),
        JSON.parse(
            CLRS_FIRST_TEST_SUITE_SOURCE
        )
    );
    assert.equal(fixture.shown.length, 2);
    assert.ok(
        fixture.shown.every(
            item =>
                item.options.preview ===
                    false &&
                item.options
                    .preserveFocus === false
        )
    );
});

test("el manifiesto publica cinco pasos nativos accionables", () => {
    const manifest = JSON.parse(
        fs.readFileSync(
            new URL(
                "../package.json",
                import.meta.url
            ),
            "utf8"
        )
    );
    const walkthrough =
        manifest.contributes
            .walkthroughs.find(
                item =>
                    item.id ===
                    CLRS_WALKTHROUGH_ID
            );

    assert.ok(walkthrough);
    assert.equal(walkthrough.steps.length, 5);
    assert.deepEqual(
        walkthrough.steps.map(
            step => step.id
        ),
        [
            "createProgram",
            "runProgram",
            "openDiagram",
            "debugProgram",
            "createTests"
        ]
    );
    assert.ok(
        walkthrough.steps.every(
            step =>
                typeof step.media
                    ?.markdown === "string" &&
                step.media.markdown.length > 0 &&
                fs.existsSync(
                    new URL(
                        `../${step.media.markdown}`,
                        import.meta.url
                    )
                ) &&
                step.completionEvents
                    .some(event =>
                        event.startsWith(
                            "onCommand:"
                        )
                    )
        )
    );

    const contributed = new Set(
        manifest.contributes.commands.map(
            command => command.command
        )
    );

    assert.ok(
        Object.values(
            CLRS_GETTING_STARTED_COMMANDS
        ).every(command =>
            contributed.has(command)
        )
    );
});

test("agrupa las acciones del editor y conserva su orden visual", () => {
    const manifest = JSON.parse(
        fs.readFileSync(
            new URL(
                "../package.json",
                import.meta.url
            ),
            "utf8"
        )
    );
    const menus = manifest.contributes.menus;

    const commands = Object.fromEntries(
        manifest.contributes.commands.map(
            item => [item.command, item]
        )
    );
    const submenus = Object.fromEntries(
        manifest.contributes.submenus.map(
            item => [item.id, item]
        )
    );

    assert.deepEqual(
        menus["editor/title"].map(item => {
            const { label, shortTitle, title, icon } =
                submenus[item.submenu] ??
                commands[item.command];

            return [item.group, label ?? shortTitle ?? title, icon];
        }),
        [
            ["navigation@0", "Crear", "$(diff-added)"],
            ["navigation@1", "Ejecutar", "$(play)"],
            ["navigation@2", "Depurar", "$(bug)"],
            ["navigation@3", "Diagrama de flujo", "$(type-hierarchy-sub)"],
            ["navigation@4", "Complejidad algorítmica", "$(graph-line)"],
            ["navigation@5", "Requisitos", "$(checklist)"],
            ["navigation@6", "Generar código JavaScript", "$(file-code)"]
        ]
    );
    assert.ok(
        menus["editor/title"].every(
            item =>
                item.when ===
                    "resourceLangId == clrs-es"
        )
    );
    assert.deepEqual(
        Object.keys(submenus),
        ["clrs.editor.create", "clrs.editor.execute"]
    );
    assert.deepEqual(
        menus["clrs.editor.create"].map(
            item => commands[item.command].title
        ),
        [
            "Crear proyecto CLRS de CLI",
            "Crear proyecto CLRS de GUI",
            "Crear programa CLRS",
            "Crear suite de pruebas CLRS"
        ]
    );
    assert.deepEqual(
        menus["clrs.editor.execute"].map(
            item => commands[item.command].title
        ),
        [
            "Ejecutar código CLRS",
            "Detener ejecución de código CLRS"
        ]
    );
});

test("deja sólo como comando el inicio, los costos y los Inlay Hints", () => {
    const manifest = JSON.parse(
        fs.readFileSync(
            new URL(
                "../package.json",
                import.meta.url
            ),
            "utf8"
        )
    );
    const contributed = new Set(
        manifest.contributes.commands.map(
            item => item.command
        )
    );
    const inMenus = new Set(
        Object.values(manifest.contributes.menus)
            .flat()
            .map(item => item.command)
    );

    for (const command of [
        "CLRS.openWalkthrough",
        "CLRS.openContextualStart",
        "CLRS.installCopilotCliSupport",
        "CLRS.toggleCost",
        "CLRS.toggleInlayHints"
    ]) {
        assert.ok(contributed.has(command), command);
        assert.ok(!inMenus.has(command), command);
        assert.ok(
            manifest.activationEvents.includes(
                `onCommand:${command}`
            ),
            command
        );
    }

    // El SVG se exporta desde el diagramador, no con un comando.
    assert.doesNotMatch(
        JSON.stringify(manifest),
        /CLRS\.exportSVG/u
    );
});

test("oculta inicialmente el costo algorítmico y muestra los Inlay Hints", () => {
    assert.equal(
        createExtensionConfiguration()
            .initialShowCost,
        false
    );
    assert.equal(
        createViewState().showCost,
        false
    );
    assert.equal(
        createViewState().showInlayHints,
        true
    );
});

function createFixture() {
    const handlers = new Map();
    const executions = [];
    const shown = [];
    const lifecycle = {
        resources: [],
        add(...resources) {
            this.resources.push(...resources);
        }
    };
    const vscode = {
        commands: {
            registerCommand(command, handler) {
                handlers.set(command, handler);

                return {
                    dispose() {}
                };
            },
            executeCommand(command, ...args) {
                executions.push({
                    command,
                    args
                });

                return true;
            }
        },
        workspace: {
            async openTextDocument(options) {
                return {
                    languageId:
                        options.language,
                    getText() {
                        return options.content;
                    }
                };
            }
        },
        window: {
            async showTextDocument(
                document,
                options
            ) {
                shown.push({
                    document,
                    options
                });

                return {
                    document
                };
            }
        }
    };

    return {
        vscode,
        lifecycle,
        handlers,
        executions,
        shown
    };
}
