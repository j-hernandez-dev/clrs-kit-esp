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
            assert.ok(contributed.has(command), `${id}: ${command}`);
        }
        // La acción principal va sola en su línea: así VS Code la muestra como un botón.
        assert.match(description, /^\[[^\]]+\]\(command:[^)]+\)$/mu, id);
    }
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

    // Cada botón abre un menú, y cada menú, sus comandos en este orden.
    assert.deepEqual(
        menus["editor/title"].map(({ submenu, group, when }) => {
            assert.equal(when, "resourceLangId == clrs-es");
            const { label, icon } = submenus[submenu];
            const entries = menus[submenu].toSorted((left, right) => left.group.localeCompare(right.group));

            return [group, label, icon, entries.map(({ command }) => commands[command].title)];
        }),
        [
            ["navigation@0", "Crear", "$(diff-added)", ["Crear proyecto CLI", "Crear proyecto GUI", "Crear programa", "Crear prueba"]],
            ["navigation@1", "Ejecutar", "$(play)", ["Ejecutar código fuente", "Detener ejecución de código"]],
            ["navigation@2", "Herramientas", "$(tools)", [
                "Depurar algoritmo", "Probar algoritmo", "Editar diagrama de flujo", "Analizar complejidad algorítmica", "Especificar requisitos"
            ]],
            ["navigation@3", "Visualización", "$(eye)", ["Mostrar/ocultar costo algorítmico", "Mostrar/ocultar indicaciones (Inlay Hints)"]],
            ["navigation@4", "Generar", "$(package)", ["Generar archivo compilado", "Generar archivo ejecutable"]]
        ]
    );
    assert.equal(Object.keys(submenus).length, menus["editor/title"].length);
});

test("los demás comandos sólo están en la paleta, con CLRS delante", () => {
    const { commands, menus } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).contributes;
    const inButtons = new Set(Object.entries(menus).filter(([menu]) => menu.startsWith("clrs.editor.")).flatMap(([, items]) => items).map(({ command }) => command));

    assert.deepEqual(commands.filter(({ command }) => !inButtons.has(command)).map(({ title }) => title), [
        "Descargar CLRS SDK", "Indicar la carpeta de CLRS SDK", "Instalar soporte para Copilot CLI", "Formatear documento", "Abrir inicio guiado",
        "Abrir inicio contextual"
    ]);
    // VS Code la pone sola delante del nombre: «CLRS: Depurar algoritmo».
    assert.ok(commands.every(({ category }) => category === "CLRS"));
    // El SVG se exporta desde el diagramador, no con un comando.
    assert.ok(commands.every(({ command }) => command !== "CLRS.exportSVG"));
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
