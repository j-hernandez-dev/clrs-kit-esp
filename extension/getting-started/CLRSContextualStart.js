import { isTestFile } from "../../src/api/shared/standard-library.js";

export const CLRS_CONTEXTUAL_START_STATE =
    Object.freeze({
        EMPTY: "empty",
        PROGRAM_AVAILABLE:
            "program-available",
        PROGRAM_ACTIVE: "program-active",
        TESTS_ACTIVE: "tests-active",
        TESTED_PROJECT: "tested-project"
    });

const COMMANDS = Object.freeze({
    CREATE_PROJECT:
        "CLRS.createExampleProject",
    CREATE_PROGRAM:
        "CLRS.createFirstProgram",
    CREATE_TESTS:
        "CLRS.createTestFile",
    OPEN_WALKTHROUGH:
        "CLRS.openWalkthrough",
    RUN: "CLRS.runCode",
    DIAGRAM: "CLRS.toggleDiagram",
    DEBUG: "CLRS.debugCode",
    TESTING: "workbench.view.testing.focus"
});

/**
 * Qué se puede hacer ahora. Si no hay un CLRS SDK que sirva, lo primero es arreglarlo.
 *
 * @param {any} [options] `sdkProblem` es lo que da `describeSdkProblem`
 */
export function resolveCLRSContextualStart(options = {}) {
    const start = resolveByDocuments(options);
    const { sdkProblem = null } = options;

    if (sdkProblem == null) { return start; }

    const { summary, remedies: [remedy] } = sdkProblem;

    return Object.freeze({
        ...start,
        actions: Object.freeze([command(`$(warning) ${remedy.title}`, `${summary}.`, remedy.command, remedy.arguments), ...start.actions])
    });
}

function resolveByDocuments(options) {
    const activeDocument =
        options.activeDocument ?? null;
    const programUris = normalizeUris(
        options.programUris
    );
    const testUris = normalizeUris(
        options.testUris
    );
    const languageId =
        options.languageId ?? "clrs-es";
    const activeTests = isTestFile(
        activeDocument?.uri?.path
    );
    const activeProgram = !activeTests &&
        activeDocument?.languageId ===
            languageId;
    const programUri = activeProgram
        ? activeDocument.uri
        : programUris[0] ?? null;
    const hasTests = testUris.length > 0 ||
        activeTests;

    if (activeProgram) {
        return context(
            CLRS_CONTEXTUAL_START_STATE
                .PROGRAM_ACTIVE,
            "Continúa con el programa activo",
            "Elige la herramienta CLRS que quieres utilizar ahora.",
            [
                command(
                    "$(play) Ejecutar código",
                    "Muestra la salida en la terminal integrada.",
                    COMMANDS.RUN
                ),
                command(
                    "$(type-hierarchy-sub) Abrir diagrama de flujo",
                    "Observa y edita la estructura del programa.",
                    COMMANDS.DIAGRAM
                ),
                command(
                    "$(debug-alt) Depurar paso a paso",
                    "Inicia el depurador CLRS sobre este archivo.",
                    COMMANDS.DEBUG
                ),
                hasTests
                    ? command(
                        "$(beaker) Abrir pruebas",
                        "Ejecuta o depura las pruebas del proyecto.",
                        COMMANDS.TESTING
                    )
                    : command(
                        "$(new-file) Crear archivo de pruebas CLRS",
                        "Crea las pruebas junto al programa.",
                        COMMANDS.CREATE_TESTS
                    )
            ]
        );
    }

    if (activeTests) {
        return context(
            CLRS_CONTEXTUAL_START_STATE
                .TESTS_ACTIVE,
            "Continúa con las pruebas",
            "Ejecuta el archivo activo o regresa al programa.",
            compact([
                command(
                    "$(play) Ejecutar las pruebas",
                    "Muestra los resultados en la terminal integrada.",
                    COMMANDS.RUN
                ),
                command(
                    "$(debug-alt) Depurar las pruebas",
                    "Se detiene en tus puntos de interrupción.",
                    COMMANDS.DEBUG
                ),
                command(
                    "$(beaker) Abrir pruebas",
                    "Ejecuta, depura o mide la cobertura de una sola prueba.",
                    COMMANDS.TESTING
                ),
                programUri == null
                    ? null
                    : openDocument(
                        "$(file-code) Abrir programa CLRS",
                        "Regresa al programa disponible en el proyecto.",
                        programUri
                    ),
                command(
                    "$(rocket) Abrir inicio guiado",
                    "Consulta el recorrido completo de CLRS Kit.",
                    COMMANDS.OPEN_WALKTHROUGH
                )
            ])
        );
    }

    if (programUri != null && hasTests) {
        return context(
            CLRS_CONTEXTUAL_START_STATE
                .TESTED_PROJECT,
            "Continúa con el proyecto CLRS",
            "El proyecto ya contiene un programa y sus pruebas.",
            [
                openDocument(
                    "$(file-code) Abrir programa CLRS",
                    "Abre el primer programa encontrado.",
                    programUri
                ),
                command(
                    "$(beaker) Abrir pruebas",
                    "Ejecuta o depura las pruebas del proyecto.",
                    COMMANDS.TESTING
                ),
                command(
                    "$(rocket) Abrir inicio guiado",
                    "Consulta el recorrido completo de CLRS Kit.",
                    COMMANDS.OPEN_WALKTHROUGH
                )
            ]
        );
    }

    if (programUri != null) {
        return context(
            CLRS_CONTEXTUAL_START_STATE
                .PROGRAM_AVAILABLE,
            "Continúa con el proyecto CLRS",
            "Abre el programa existente o prepara sus primeras pruebas.",
            [
                openDocument(
                    "$(file-code) Abrir programa CLRS",
                    "Abre el primer programa encontrado.",
                    programUri
                ),
                command(
                    "$(new-file) Crear archivo de pruebas CLRS",
                    "Crea las pruebas junto al programa.",
                    COMMANDS.CREATE_TESTS
                ),
                command(
                    "$(rocket) Abrir inicio guiado",
                    "Consulta el recorrido completo de CLRS Kit.",
                    COMMANDS.OPEN_WALKTHROUGH
                )
            ]
        );
    }

    return context(
        CLRS_CONTEXTUAL_START_STATE.EMPTY,
        "Comienza con CLRS Kit Español",
        "Crea un proyecto completo o abre un documento CLRS.",
        [
            command(
                "$(folder-library) Crear proyecto CLRS de CLI",
                "Incluye un programa de consola y sus pruebas.",
                COMMANDS.CREATE_PROJECT
            ),
            command(
                "$(new-file) Crear programa CLRS",
                "Abre un documento CLRS inicial sin guardarlo.",
                COMMANDS.CREATE_PROGRAM
            ),
            command(
                "$(rocket) Abrir inicio guiado",
                "Recorre las herramientas principales paso a paso.",
                COMMANDS.OPEN_WALKTHROUGH
            )
        ]
    );
}

function context(
    state,
    title,
    placeHolder,
    actions
) {
    return Object.freeze({
        state,
        title,
        placeHolder,
        actions: Object.freeze(actions)
    });
}

function command(label, description, commandId, args = []) {
    return Object.freeze({
        kind: "command",
        label,
        description,
        commandId,
        arguments: args
    });
}

function openDocument(
    label,
    description,
    documentUri
) {
    return Object.freeze({
        kind: "document",
        label,
        description,
        documentUri
    });
}

function normalizeUris(value) {
    return Array.isArray(value)
        ? value.filter(Boolean)
        : [];
}

function compact(values) {
    return values.filter(Boolean);
}
