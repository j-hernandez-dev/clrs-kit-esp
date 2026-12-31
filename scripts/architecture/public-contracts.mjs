import { readFile } from "node:fs/promises";
import path from "node:path";

import { MINIMUM_SDK_VERSION } from "../../extension/sdk/SdkVersion.js";
import { DIAGRAM_EDIT_FIELD_SCHEMA, DIAGRAM_NODE_EDIT_OPERATIONS } from "../../src/diagram/editing/DiagramEditSchema.js";
import { REQUIREMENT_LABELS } from "../../src/requirements/RequirementLabels.js";
import { listLibraryFunctions } from "../../src/standard-library/LibraryFunctions.js";
import { LIBRARY_MODULE_NAMES, MemoryTypeName } from "../../src/standard-library/LibraryNames.js";
import { TEST_FILE_SUFFIX, TEST_PREFIX } from "../../src/standard-library/testing/TestConventions.js";

/** Lo que ven los usuarios y otros programas, para saber cuándo cambia. */
export async function collectPublicContracts(root) {
    const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    const {
        languages, commands, menus, grammars, snippets, configuration, configurationDefaults,
        debuggers, breakpoints, walkthroughs, chatInstructions
    } = manifest.contributes;

    return {
        schemaVersion: 3,
        extension: {
            id: `${manifest.publisher}.${manifest.name}`,
            version: manifest.version,
            engine: manifest.engines.vscode,
            main: manifest.main,
            activationEvents: manifest.activationEvents,
            languages,
            commands: commands.map(({ command, title }) => ({ command, title })),
            menus,
            grammars,
            snippets,
            settings: Object.entries(configuration.properties).map(([id, { type, default: initial, scope }]) =>
                ({ id, type, default: initial, scope })),
            configurationDefaults,
            walkthroughs: walkthroughs.map(({ id, steps }) => ({
                id,
                steps: steps.map(({ id: stepId, when, completionEvents }) => ({ id: stepId, when, completionEvents }))
            })),
            chatInstructions,
            breakpoints,
            debuggers: debuggers.map(({ type, languages, initialConfigurations, configurationAttributes }) =>
                ({ type, languages, initialConfigurations, configurationAttributes }))
        },
        minimumSdk: MINIMUM_SDK_VERSION,
        libraries: Object.fromEntries(LIBRARY_MODULE_NAMES.map(library => [library, listLibraryFunctions(library).map(({ name }) => name).sort()])),
        memoryTypes: Object.values(MemoryTypeName),
        diagramEditing: {
            operations: Object.values(DIAGRAM_NODE_EDIT_OPERATIONS),
            fieldsByFigure: DIAGRAM_EDIT_FIELD_SCHEMA
        },
        testing: { suffix: TEST_FILE_SUFFIX, testPrefix: TEST_PREFIX },
        requirements: {
            labels: Object.fromEntries([...REQUIREMENT_LABELS].map(([name, { role }]) => [name, role]))
        }
    };
}
