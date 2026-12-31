import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
    CLRS_FIRST_PROGRAM_SOURCE,
    CLRS_GETTING_STARTED_COMMANDS,
    CLRS_WALKTHROUGH_ID,
    registerGettingStartedCommands
} from "../extension/commands/GettingStartedCommands.js";
import {
    createExtensionConfiguration,
    EXTENSION_ID
} from "../extension/config/ExtensionConfiguration.js";
import { PREVIOUS_VERSION } from "../extension/sdk/SdkLocator.js";
import {
    createViewState
} from "../extension/providers/ViewState.js";

test("registra el inicio guiado y abre el primer programa sin guardarlo", async () => {
    const fixture = createFixture();
    const registration =
        registerGettingStartedCommands({
            vscodeApi: fixture.vscode,
            lifecycle: fixture.lifecycle,
            languageId: "clrs-es",
            documentResolver: { getEditor: () => fixture.editor }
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
                `${EXTENSION_ID}#${CLRS_WALKTHROUGH_ID}`,
                false
            ]
        }]
    );

    const program = await fixture.handlers.get(
        CLRS_GETTING_STARTED_COMMANDS
            .CREATE_PROGRAM
    )();

    assert.equal(
        program.languageId,
        "clrs-es"
    );
    assert.equal(
        program.getText(),
        CLRS_FIRST_PROGRAM_SOURCE
    );
    assert.equal(fixture.shown.length, 1);
    assert.ok(
        fixture.shown.every(
            item =>
                item.options.preview ===
                    false &&
                item.options
                    .preserveFocus === false
        )
    );
    assert.equal(fixture.shown[0].options.viewColumn, undefined);

    // Desde la guía se abre donde está el último programa, para no taparla. Desde una pestaña cualquiera, ahí mismo.
    fixture.editor = { document: { uri: { path: "/p/a.clrs" } }, viewColumn: 2 };
    for (const [activeTab, column] of [[{ input: undefined }, 2], [{ input: {} }, undefined], [undefined, undefined]]) {
        fixture.vscode.window.tabGroups.activeTabGroup.activeTab = activeTab;
        await fixture.handlers.get(CLRS_GETTING_STARTED_COMMANDS.CREATE_PROGRAM)();
        assert.equal(fixture.shown.at(-1).options.viewColumn, column);
    }
});

test("el manifiesto publica los pasos de la guía, y todos llevan a algo", () => {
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
    assert.deepEqual(
        walkthrough.steps.map(
            step => step.id
        ),
        [
            "unsupportedSystem",
            "installSdk",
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
                        /^on(?:Command|Context):/u.test(event)
                    )
        )
    );

    // VS Code muestra una sola comilla invertida tal cual: el código va entre dos.
    for (const { id, description } of walkthrough.steps) {
        assert.doesNotMatch(description, /(?<!`)`(?!`)/u, id);
    }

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

    for (const { id, description, completionEvents } of walkthrough.steps) {
        const links = [...description.matchAll(/\]\(command:(?:toSide:)?([^)]+)\)/gu)].map(([, command]) => command);

        assert.ok(links.length > 0, id);
        for (const command of [...links, ...completionEvents.flatMap(event => event.startsWith("onCommand:") ? event.slice(10) : [])]) {
            assert.ok(contributed.has(command) || command === "workbench.view.testing.focus", `${id}: ${command}`);
        }
        // La acción principal va sola en su línea: así VS Code la muestra como un botón.
        assert.match(description, /^\[[^\]]+\]\(command:[^)]+\)$/mu, id);
    }
});

test("en macOS la guía sólo dice cómo volver a la versión anterior, salvo conectado a otro equipo", () => {
    const { contributes } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const { steps } = contributes.walkthroughs[0];
    const visible = (isMac, remoteName) => steps
        .filter(({ when }) => new Function("isMac", "remoteName", `return Boolean(${when});`)(isMac, remoteName))
        .map(({ id }) => id);
    const usual = steps.slice(1).map(({ id }) => id);

    assert.deepEqual(visible(true, ""), ["unsupportedSystem"]);
    assert.deepEqual([visible(false, ""), visible(true, "ssh-remote"), visible(false, "wsl")], [usual, usual, usual]);
    assert.match(steps[0].description, new RegExp(`versión ${PREVIOUS_VERSION.replaceAll(".", "\\.")}\\]`, "u"));
    // Fuera de macOS ese comando sobra en la paleta.
    assert.deepEqual(contributes.menus.commandPalette, [{ command: "CLRS.installPreviousVersion", when: "isMac" }]);
    assert.ok(contributes.commands.some(({ command, title }) => command === "CLRS.installPreviousVersion" && title.endsWith(PREVIOUS_VERSION)));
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
            ["navigation@5", "Requisitos", "$(checklist)"]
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
            "Crear archivo de pruebas CLRS"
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
        "CLRS.downloadSdk",
        "CLRS.chooseSdkFolder",
        "CLRS.installCopilotCliSupport",
        "CLRS.toggleCost",
        "CLRS.toggleInlayHints"
    ]) {
        assert.ok(contributed.has(command), command);
        assert.ok(!inMenus.has(command), command);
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
            tabGroups: { activeTabGroup: { activeTab: undefined } },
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
        /** El del último programa. */
        editor: null,
        lifecycle,
        handlers,
        executions,
        shown
    };
}
