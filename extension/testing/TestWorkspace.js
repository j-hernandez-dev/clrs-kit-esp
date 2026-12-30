import path from "node:path";

import { sourcePathKey } from "../../src/api/host/language.js";
import { requireObject } from "../../src/api/shared/application.js";
import { isTestFile, TEST_FILE_SUFFIX } from "../../src/api/shared/standard-library.js";
import { createDisposableGroup } from "../application/DisposableStore.js";

const TEST_FILES = `**/*${TEST_FILE_SUFFIX}`;
const IGNORED_FOLDERS = "**/{.git,.clrs,node_modules}/**";
const IGNORED_PATH = /(?:^|[\\/])(?:\.git|\.clrs|node_modules)[\\/]/u;

/** Los archivos `.prueba.clrs` del espacio de trabajo: cuáles son, qué dicen y cuándo cambian. */
export class TestWorkspace {

    constructor(vscodeApi) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.workspace = this.vscode.workspace;
    }

    /** Los de las carpetas abiertas, y los que se abrieron sueltos. */
    async listFiles() {
        const found = await this.workspace.findFiles(TEST_FILES, IGNORED_FOLDERS);
        const listed = new Set(found.map(String));
        const loose = (this.workspace.textDocuments ?? [])
            .filter(document => document.isClosed !== true && isLoadedTestFile(document) && !listed.has(String(document.uri)))
            .map(({ uri }) => uri);
        // VS Code conserva un tiempo el documento de un archivo borrado.
        const present = await Promise.all(loose.map(uri => this.workspace.fs.stat(uri).then(() => true, () => false)));

        return [...found, ...loose.filter((_, index) => present[index])].toSorted((left, right) => left.fsPath.localeCompare(right.fsPath));
    }

    /** El texto del editor, aunque no esté guardado, o el del disco si no está abierto. */
    async read(uri) {
        const key = uri.toString();
        const document = (this.workspace.textDocuments ?? [])
            .find(item => item.isClosed !== true && item.uri.toString() === key);

        return document?.getText() ??
            new TextDecoder("utf-8").decode(await this.workspace.fs.readFile(uri));
    }

    /**
     * Las versiones que tienen ahora los documentos, para saber después si lo
     * que se ejecutó sigue siendo lo que se ve. Un archivo que no está abierto
     * tendrá la primera cuando se abra.
     *
     * @returns {(sourcePath: string) => number}
     */
    captureVersions() {
        const versions = new Map((this.workspace.textDocuments ?? [])
            .filter(({ isClosed, uri }) => isClosed !== true && uri.scheme === "file")
            .map(({ uri, version }) => [sourcePathKey(uri.fsPath), version]));

        return sourcePath => versions.get(sourcePathKey(sourcePath)) ?? 1;
    }

    /** Lo que hay escrito y no está guardado: se ejecuta lo que se ve, también de los archivos que se incluyen. */
    listUnsaved() {
        return (this.workspace.textDocuments ?? [])
            .filter(({ isClosed, isDirty, uri }) => isDirty && isClosed !== true && uri.scheme === "file" && path.extname(uri.fsPath) === ".clrs")
            .map(document => ({ path: document.uri.fsPath, text: document.getText() }));
    }

    /** De dónde parten las rutas relativas: la misma carpeta que usa la terminal. */
    getWorkingDirectory(uri) {
        return this.workspace.getWorkspaceFolder?.(uri)?.uri.fsPath ?? path.dirname(uri.fsPath);
    }

    /**
     * El nombre de un archivo con sus carpetas dentro del espacio de trabajo. Van
     * en el nombre y no en una descripción aparte, porque VS Code le lee sólo la
     * descripción a quien usa un lector de pantalla.
     */
    describeFile(uri) {
        const folder = this.workspace.getWorkspaceFolder?.(uri);

        if (folder == null) {
            return path.basename(uri.fsPath);
        }

        const relative = path.relative(folder.uri.fsPath, uri.fsPath).replaceAll("\\", "/");

        return (this.workspace.workspaceFolders?.length ?? 0) > 1 ? `${folder.name}/${relative}` : relative;
    }

    /**
     * @param {{
     *   onChange: (uri: any) => void, onDelete: (uri: any) => void, onReset: () => void,
     *   onFolder: (uri: any, change: { isDeleted: boolean }) => void
     * }} listeners
     * `onChange` también avisa de los cambios sin guardar. `onFolder`, de lo que
     * puede ser una carpeta creada, movida o borrada: VS Code no dice qué
     * archivos tenía.
     */
    subscribe({ onChange, onDelete, onReset, onFolder }) {
        const accept = listener => uri => {
            if (isTestFile(uri.fsPath) && !IGNORED_PATH.test(uri.fsPath)) { listener(uri); }
        };

        return createDisposableGroup(scope => {
            const watcher = scope.add(this.workspace.createFileSystemWatcher(TEST_FILES));

            scope.add(watcher.onDidCreate(accept(onChange)));
            scope.add(watcher.onDidChange(accept(onChange)));
            scope.add(watcher.onDidDelete(accept(onDelete)));

            const folders = scope.add(this.workspace.createFileSystemWatcher("**", false, true, false));

            scope.add(folders.onDidCreate(uri => { if (path.extname(uri.fsPath) === "") { onFolder(uri, { isDeleted: false }); } }));
            scope.add(folders.onDidDelete(uri => onFolder(uri, { isDeleted: true })));

            const read = document => { if (isLoadedTestFile(document)) { accept(onChange)(document.uri); } };

            scope.add(this.workspace.onDidOpenTextDocument?.(read));
            scope.add(this.workspace.onDidChangeTextDocument?.(({ document }) => read(document)));
            scope.add(this.workspace.onDidChangeWorkspaceFolders?.(() => onReset()));
        });
    }
}

/** Un documento del editor que es un archivo de pruebas guardado en el disco. */
function isLoadedTestFile({ uri }) {
    return uri.scheme === "file" && isTestFile(uri.fsPath) && !IGNORED_PATH.test(uri.fsPath);
}
