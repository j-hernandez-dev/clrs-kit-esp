import path from "node:path";

import { isTestFile, TEST_FILE_SUFFIX } from "../../src/api/shared/standard-library.js";
import {
    CLRS_STANDALONE_TEST_SOURCE, createTestSource
} from "../getting-started/CLRSExampleProject.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { OPEN_TEST_EXPLORER } from "./TestExplorer.js";

const PROGRAM_EXTENSION = ".clrs";
const EXCLUDED = `{**/{node_modules,.git,.clrs}/**,**/*${TEST_FILE_SUFFIX}}`;

/**
 * Crea `nombre.prueba.clrs` junto al programa que se va a probar y lo abre, con el explorador de pruebas al lado.
 *
 * El programa es el que está en uso o, si no hay ninguno, uno del espacio de
 * trabajo. Nunca reemplaza un archivo: si ya existe, sólo lo abre.
 *
 * @param {{ vscode: any, languageId: string, capabilities: any, document: any, viewColumn?: number }} request
 *   `document` es el del botón que se pulsó o el que está en uso, si lo hay; `viewColumn`, dónde se abre
 * @returns {Promise<{ status: string, uri?: any }>}
 */
export async function createTestFile({ vscode, languageId, capabilities, document, viewColumn }) {
    const show = opened => vscode.window.showTextDocument(opened, { viewColumn, preview: false, preserveFocus: false });
    const showWithExplorer = async uri => {
        // El foco vuelve al archivo: lo siguiente es escribir.
        await vscode.commands.executeCommand(OPEN_TEST_EXPLORER);
        await show(await vscode.workspace.openTextDocument(uri));
    };
    const isProgram = document != null && !isTestFile(document.uri.path);

    if (isProgram && document.uri.scheme !== "file") {
        // Las pruebas incluyen el programa por su ruta, y todavía no tiene.
        void vscode.window.showInformationMessage("Guarda el programa y vuelve a crear sus pruebas: lo incluyen por su nombre.");
        return result("unsaved-program");
    }

    const program = isProgram ? document.uri : await chooseProgram(vscode);

    if (program === null) {
        await show(await vscode.workspace.openTextDocument({ language: languageId, content: CLRS_STANDALONE_TEST_SOURCE }));
        return result("standalone");
    }
    if (program === undefined) { return result("cancelled"); }

    const name = path.posix.basename(program.path);
    const uri = vscode.Uri.joinPath(program, "..", `${removeExtension(name)}${TEST_FILE_SUFFIX}`);

    if (await exists(vscode, uri)) {
        await showWithExplorer(uri);
        void vscode.window.showInformationMessage(`«${path.posix.basename(uri.path)}» ya existe. Agrega ahí las pruebas que falten.`);
        return result("exists", uri);
    }

    const denied = capabilities.check(WorkspaceCapability.WRITE_FILES);

    if (denied) {
        void vscode.window.showWarningMessage(denied.message);
        return result("restricted");
    }

    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(createTestSource(name)));
    await showWithExplorer(uri);

    return result("created", uri);
}

/** Null si no hay programas, y undefined si no se eligió ninguno. */
async function chooseProgram(vscode) {
    const programs = await vscode.workspace.findFiles(`**/*${PROGRAM_EXTENSION}`, EXCLUDED);

    if (programs.length < 2) { return programs[0] ?? null; }

    const selected = await vscode.window.showQuickPick(
        programs
            .map(uri => ({ label: path.posix.basename(uri.path), description: describeFolder(vscode, uri), uri }))
            .toSorted((left, right) => left.description.localeCompare(right.description) || left.label.localeCompare(right.label)),
        { title: "¿Qué programa quieres probar?", placeHolder: "Elige el programa. Sus pruebas se crean en la misma carpeta.", matchOnDescription: true }
    );

    return selected?.uri;
}

function describeFolder(vscode, uri) {
    const folder = path.posix.dirname(vscode.workspace.asRelativePath(uri));

    return folder === "." ? "" : folder;
}

function removeExtension(name) {
    return name.toLowerCase().endsWith(PROGRAM_EXTENSION) ? name.slice(0, -PROGRAM_EXTENSION.length) : name;
}

async function exists(vscode, uri) {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch {
        return false;
    }
}

function result(status, uri) {
    return Object.freeze(uri == null ? { status } : { status, uri });
}
