import path from "node:path";

import { requireObject } from "../../src/api/shared/application.js";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";

/** Aparece en el filtro del panel: `@clrs:lenta` son las pruebas con la etiqueta «lenta». */
const TEST_CONTROLLER_ID = "clrs";
export const TEST_CONTROLLER_LABEL = "Pruebas CLRS";

/**
 * El árbol del panel de pruebas: archivo → prueba → casos.
 *
 * Los archivos y sus pruebas se leen sin ejecutar nada. Los casos sólo se
 * conocen al ejecutar, porque los calcula una función del programa: se agregan
 * entonces y se conservan hasta la siguiente vez.
 *
 * El controlador se crea al encontrar la primera prueba. Sin ninguna, el panel
 * queda como si la extensión no estuviera.
 *
 * @typedef {{ kind: "file", uri: any, item: any, tests: Map<string, any> }} FileNode
 *   `tests` son los elementos de sus pruebas, por el nombre de la función.
 * @typedef {{ kind: "test", file: FileNode, name: string, hasCases: boolean }} TestNode
 * @typedef {{ kind: "case", file: FileNode, name: string, caseIndex: number }} CaseNode
 */
export class TestTree {
    #files = new Map();
    #nodes = new WeakMap();
    #timers = new Map();
    #refreshTimer = null;
    // La última lectura pedida de cada archivo: una anterior que termine tarde no cuenta.
    #reads = new Map();
    #listeners = new Set();
    #subscription = null;
    #disposed = false;

    /**
     * @param {{
     *   vscodeApi: any, workspace: import("./TestWorkspace.js").TestWorkspace, debounceMs?: number, developerLogger?: any,
     *   listTests: (text: string) => Promise<{ tests?: readonly any[], problem?: { message: string, line?: number }|null }|null>
     * }} options
     *   `listTests` da las pruebas de un archivo a partir de su texto, o por qué no se puede leer. Null, si ahora no hay
     *   quien lo haga.
     */
    constructor({ vscodeApi, workspace, listTests, debounceMs = 300, developerLogger = console }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.workspace = workspace;
        this.listTests = listTests;
        this.debounceMs = debounceMs;
        this.developerLogger = developerLogger;
        this.controller = null;
    }

    async start() {
        this.#subscription = this.workspace.subscribe({
            onChange: uri => this.#schedule(uri),
            onDelete: uri => this.#remove(uri),
            onReset: () => void this.refresh(),
            onFolder: (uri, { isDeleted }) => {
                if (!isDeleted || this.#hasFilesIn(uri)) { this.#scheduleRefresh(); }
            }
        });
        await this.refresh();
    }

    /** Busca de nuevo los archivos y lee todos. */
    async refresh() {
        try {
            const uris = await this.workspace.listFiles();
            const present = new Set(uris.map(String));

            for (const { uri } of [...this.#files.values()]) {
                if (!present.has(String(uri))) { this.#remove(uri); }
            }
            for (const uri of uris) {
                await this.update(uri);
            }
        } catch (error) {
            this.developerLogger.error(formatDeveloperError(error));
        }
    }

    /**
     * Lee un archivo y actualiza sus pruebas.
     *
     * @returns {Promise<string|null>} su texto, o null si ya no se puede leer
     */
    async update(uri) {
        const key = String(uri);
        const read = {};

        clearTimeout(this.#timers.get(key));
        this.#timers.delete(key);
        this.#reads.set(key, read);

        let sourceCode;

        try {
            sourceCode = await this.workspace.read(uri);
        } catch {
            // Se borró entre el aviso y la lectura.
            if (this.#reads.get(key) === read) { this.#remove(uri); }
            return null;
        }

        const found = await this.listTests(sourceCode);

        if (found != null && !this.#disposed && this.#reads.get(key) === read) { this.#render(uri, found); }

        return sourceCode;
    }

    /** Avisa cuando existe el controlador, también si ya existía. */
    onDidCreateController(listener) {
        this.#listeners.add(listener);
        if (this.controller != null) { listener(this.controller); }

        return { dispose: () => this.#listeners.delete(listener) };
    }

    getFile(uri) {
        return this.#files.get(String(uri)) ?? null;
    }

    /**
     * Lo que pide una ejecución, agrupado por archivo.
     *
     * @param {{ include?: readonly any[], exclude?: readonly any[] }} request
     * @returns {{ file: FileNode, tests: Map<string, Set<number>|null>|null }[]}
     *   `tests` es null si es el archivo completo. Los casos son null si son todos.
     */
    select({ include, exclude } = {}) {
        const selection = new Map();
        const excluded = new Set(exclude ?? []);
        const add = item => {
            const node = this.#nodes.get(item);

            if (node == null || excluded.has(item)) { return; }

            const file = node.kind === "file" ? node : node.file;

            if (node.kind === "file") {
                if (excluded.size === 0) {
                    selection.set(file, null);
                } else {
                    item.children.forEach(add);
                }
                return;
            }
            if (selection.has(file) && selection.get(file) === null) { return; }
            if (!selection.has(file)) { selection.set(file, new Map()); }

            const tests = selection.get(file);

            if (node.kind === "case") {
                if (tests.get(node.name) !== null) {
                    tests.set(node.name, (tests.get(node.name) ?? new Set()).add(node.caseIndex));
                }
            } else if ([...excluded].some(other => this.#nodes.get(other)?.kind === "case" && other.parent === item)) {
                item.children.forEach(add);
            } else {
                tests.set(node.name, null);
            }
        };

        if (include == null) {
            this.controller?.items.forEach(add);
        } else {
            include.forEach(add);
        }

        return [...selection].map(([file, tests]) => ({ file, tests }));
    }

    /**
     * Lo elegido de un archivo, como los elementos que tendrán resultado: las
     * pruebas y, en las que tienen parámetros, los casos que ya se conocen.
     */
    listItems(file, tests) {
        return [...file.tests].flatMap(([name, item]) => {
            const cases = tests == null ? null : tests.get(name);
            const children = [];

            item.children.forEach(child => children.push(child));
            if (cases === undefined) { return []; }
            if (cases !== null) { return children.filter(child => cases.has(this.#nodes.get(child).caseIndex)); }

            return this.#nodes.get(item).hasCases ? children : [item];
        });
    }

    /** El elemento de un caso, que se crea la primera vez que se ejecuta. */
    ensureCase(testItem, caseIndex, caseName) {
        const { file, name } = this.#nodes.get(testItem);
        const id = `${testItem.id}/${caseIndex}`;
        const item = testItem.children.get(id) ?? this.controller.createTestItem(id, caseName, testItem.uri);

        item.label = caseName;
        item.sortText = String(caseIndex).padStart(6, "0");
        item.range = testItem.range;
        item.tags = testItem.tags;
        this.#nodes.set(item, { kind: "case", file, name, caseIndex });
        testItem.children.add(item);

        return item;
    }

    /** Después de ejecutar una prueba completa, los casos que no salieron ya no existen. */
    keepCases(testItem, items) {
        testItem.children.replace(items);
    }

    dispose() {
        this.#disposed = true;
        this.#subscription?.dispose();
        this.#timers.forEach(clearTimeout);
        this.#timers.clear();
        clearTimeout(this.#refreshTimer);
        this.#files.clear();
        this.#listeners.clear();
        this.controller?.dispose();
        this.controller = null;
    }

    #schedule(uri) {
        const key = String(uri);

        clearTimeout(this.#timers.get(key));
        this.#timers.set(key, setTimeout(() => {
            this.update(uri).catch(error => this.developerLogger.error(formatDeveloperError(error)));
        }, this.debounceMs));
    }

    /** Mover una carpeta son varios avisos: basta con buscar una vez, al final. */
    #scheduleRefresh() {
        clearTimeout(this.#refreshTimer);
        this.#refreshTimer = setTimeout(() => void this.refresh(), this.debounceMs);
    }

    #hasFilesIn(folder) {
        return [...this.#files.values()].some(({ uri }) => {
            const relative = path.relative(folder.fsPath, uri.fsPath);

            return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
        });
    }

    #remove(uri) {
        const key = String(uri);
        const file = this.#files.get(key);

        clearTimeout(this.#timers.get(key));
        this.#timers.delete(key);
        this.#reads.delete(key);
        if (file != null) {
            this.#files.delete(key);
            this.controller.items.delete(file.item.id);
        }
    }

    #render(uri, { tests, problem }) {
        const known = this.getFile(uri);

        // Mientras se escribe, el programa pasa por muchos errores: se conserva
        // lo que había. Un archivo nuevo sí dice por qué no se ven sus pruebas.
        if (tests == null) {
            if (known == null) {
                this.#ensureFile(uri).item.error = problem == null
                    ? "No se pudieron leer sus pruebas."
                    : `${problem.message}${problem.line == null ? "" : ` (línea ${problem.line})`}`;
            }
            return;
        }
        if (tests.length === 0) {
            this.#remove(uri);
            return;
        }

        const file = this.#ensureFile(uri);

        file.item.error = undefined;
        file.tests = new Map(tests.map((test, index) => [test.name, this.#updateTest(file, test, index)]));
        file.item.children.replace([...file.tests.values()]);
    }

    #updateTest(file, { name, title, tags, hasCases, range }, index) {
        const item = file.tests.get(name) ?? this.controller.createTestItem(`${file.item.id}#${name}`, title, file.uri);

        item.label = title;
        // En el orden del archivo, no en el alfabético.
        item.sortText = String(index).padStart(6, "0");
        item.range = new this.vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character);
        item.tags = tags.map(tag => new this.vscode.TestTag(tag));
        if (!hasCases) { item.children.replace([]); }
        item.children.forEach(child => {
            child.range = item.range;
            child.tags = item.tags;
        });
        this.#nodes.set(item, { kind: "test", file, name, hasCases });

        return item;
    }

    #ensureFile(uri) {
        const known = this.getFile(uri);

        if (known != null) {
            return known;
        }

        const controller = this.#ensureController();
        const item = controller.createTestItem(String(uri), this.workspace.describeFile(uri), uri);
        const file = { kind: "file", uri, item, tests: new Map() };

        item.sortText = uri.fsPath;
        this.#files.set(String(uri), file);
        this.#nodes.set(item, file);
        controller.items.add(item);

        return file;
    }

    #ensureController() {
        if (this.controller == null) {
            this.controller = this.vscode.tests.createTestController(TEST_CONTROLLER_ID, TEST_CONTROLLER_LABEL);
            this.controller.refreshHandler = () => this.refresh();
            this.#listeners.forEach(listener => listener(this.controller));
        }

        return this.controller;
    }
}
