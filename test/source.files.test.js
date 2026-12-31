import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { VSCodeSourceResolver } from "../extension/adapters/VSCodeSourceResolver.js";
import { includePathProblem } from "../src/ast/core/IncludePaths.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import {
    normalizeSourcePath, relativeSourcePath, resolveIncludeTarget, sourceBaseName, sourceDirectory, sourcePathKey, sourceRoot
} from "../src/language/linking/SourcePaths.js";

/** Las rutas de los archivos de un programa, y quién los lee: el editor, si están abiertos, o el disco. */

test("normalizeSourcePath unifica separadores, unidad y segmentos", () => {
    assert.equal(normalizeSourcePath("c:\\Usuarios\\ana\\.\\p\\..\\main.clrs"), "C:/Usuarios/ana/main.clrs");
    assert.equal(normalizeSourcePath("C:/a//b/"), "C:/a/b");
    assert.equal(normalizeSourcePath("/home/ana/../../../x.clrs"), "/x.clrs");
    assert.equal(normalizeSourcePath("C:/../x.clrs"), "C:/x.clrs");
    assert.equal(normalizeSourcePath("main.clrs"), null);
    assert.equal(normalizeSourcePath("./main.clrs"), null);
    assert.equal(normalizeSourcePath("//servidor/x.clrs"), null);
    assert.equal(normalizeSourcePath(""), null);
});

test("resolveIncludeTarget parte de la carpeta del archivo o de la raíz de su unidad", () => {
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "./util.clrs"), "/p/src/util.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "./lib/./util.clrs"), "/p/src/lib/util.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "../comun/mat.clrs"), "/p/comun/mat.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "../../../../x.clrs"), "/x.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "/lib/x.clrs"), "/lib/x.clrs");
    assert.equal(resolveIncludeTarget("D:/p/main.clrs", "/lib/x.clrs"), "D:/lib/x.clrs");
    assert.equal(resolveIncludeTarget("D:/p/main.clrs", "../x.clrs"), "D:/x.clrs");
});

test("cada forma de escribir mal una ruta tiene su motivo", () => {
    for (const path of ["./a.clrs", "./lib/a.clrs", "../a.clrs", "../../x/y/a.clrs", "/a.clrs", "./mi archivo.clrs"]) {
        assert.equal(includePathProblem(path), null, path);
    }
    for (const [path, reason] of [
        ["", "empty"], ["   ", "empty"], [".\\a.clrs", "backslash"], ["C:/a.clrs", "drive"], ["d:a.clrs", "drive"], ["//servidor/a.clrs", "network"],
        ["util.clrs", "prefix"], ["lib/util.clrs", "prefix"], ["./util", "extension"], ["./util.CLRS", "extension"], ["./carpeta/", "extension"]
    ]) {
        assert.equal(includePathProblem(path), reason, path);
    }
});

test("relativeSourcePath, sourceDirectory, sourceRoot y sourceBaseName", () => {
    assert.equal(sourceRoot("C:/p/a.clrs"), "C:/");
    assert.equal(sourceRoot("/p/a.clrs"), "/");
    assert.equal(sourceDirectory("C:/p/a.clrs"), "C:/p/");
    assert.equal(sourceDirectory("/a.clrs"), "/");
    assert.equal(sourceBaseName("/p/lib/a.clrs"), "a.clrs");
    assert.equal(relativeSourcePath("/p/", "/p/main.clrs"), "main.clrs");
    assert.equal(relativeSourcePath("/p/", "/p/lib/d.clrs"), "lib/d.clrs");
    assert.equal(relativeSourcePath("/p/src/", "/p/comun/m.clrs"), "../comun/m.clrs");
    assert.equal(relativeSourcePath("C:/p/", "D:/x.clrs"), "D:/x.clrs");
});

test("sourcePathKey compara rutas de Windows sin distinguir mayúsculas", () => {
    assert.equal(sourcePathKey("c:\\P\\Lib.clrs"), sourcePathKey("C:/p/lib.clrs"));
    assert.notEqual(sourcePathKey("/p/Lib.clrs"), sourcePathKey("/p/lib.clrs"));
    assert.equal(sourcePathKey("lib.clrs"), null);
});

test("el resolutor de disco usa la ruta real y solo acepta archivos", () => {
    const directory = mkdtempSync(join(tmpdir(), "clrs-link-"));

    try {
        mkdirSync(join(directory, "lib"));
        writeFileSync(join(directory, "lib", "util.clrs"), "Doble(x)\n    retornar x * 2\n");

        const resolver = new NodeSourceResolver();
        const base = normalizeSourcePath(directory);
        const real = resolver.canonicalize(`${base}/lib/util.clrs`);

        assert.match(real, /\/lib\/util\.clrs$/u);
        assert.equal(real, normalizeSourcePath(real));
        assert.equal(resolver.read(real), "Doble(x)\n    retornar x * 2\n");
        assert.equal(resolver.canonicalize(`${base}/lib`), null);
        assert.equal(resolver.canonicalize(`${base}/lib/falta.clrs`), null);
        assert.equal(resolver.canonicalize(`${base}/lib/util.clrs/otra.clrs`), null);

        if (process.platform === "win32") {
            assert.equal(resolver.canonicalize(`${base}/LIB/Util.clrs`), real);
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test("el resolutor de disco no oculta errores inesperados del sistema", () => {
    const resolver = new NodeSourceResolver({
        realpath() {
            throw Object.assign(new Error("sin permiso"), { code: "EACCES" });
        }
    });

    assert.throws(() => resolver.canonicalize("/p/a.clrs"), /sin permiso/u);
});

test("el resolutor del editor lee el buffer abierto y, si no, el disco", () => {
    const open = vscodeDocument("c:\\p\\lib.clrs", "Doble(x)\n    retornar x * 3");
    const fake = createFakeVSCode([open]);
    const disk = {
        canonicalize: path => path.toLowerCase().endsWith(".clrs") ? path : null,
        read: sourceId => `disco:${sourceId}`
    };
    const resolver = new VSCodeSourceResolver({ vscodeApi: fake.api, diskResolver: disk });

    assert.equal(resolver.canonicalize("C:/p/lib.clrs"), "C:/p/lib.clrs");
    assert.equal(resolver.read("C:/P/LIB.clrs"), "Doble(x)\n    retornar x * 3");
    assert.equal(resolver.read("C:/p/otro.clrs"), "disco:C:/p/otro.clrs");

    open.isClosed = true;
    assert.equal(resolver.read("C:/p/lib.clrs"), "disco:C:/p/lib.clrs");
});

test("en un proyecto abierto por un enlace, cada archivo conserva la ruta del editor", t => {
    const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "clrs-enlace-")));
    const [project, link] = ["proyecto", "enlace"].map(name => join(folder, name));

    t.after(() => {
        rmSync(link, { recursive: false, force: true });
        rmSync(folder, { recursive: true, force: true });
    });
    mkdirSync(project);
    // En Windows, una unión no necesita permisos de administrador.
    symlinkSync(project, link, "junction");
    writeFileSync(join(project, "lib.clrs"), "Doble(x)\n    retornar x * 2");
    writeFileSync(join(folder, "comun.clrs"), "base = 1");

    const text = "incluir \"./lib.clrs\"\nincluir \"../comun.clrs\"\nx = Doble(base)\nescribir x";
    const main = vscodeDocument(join(link, "main.clrs"), text);
    const library = vscodeDocument(join(link, "lib.clrs"), "Doble(x)\n    // sin guardar\n    retornar x * 3");
    const pathOf = path => normalizeSourcePath(path);

    writeFileSync(join(project, "main.clrs"), text);

    // Con la carpeta abierta y con un archivo suelto.
    for (const folders of [[{ uri: { scheme: "file", fsPath: link } }], []]) {
        const fake = createFakeVSCode([main, library]);

        fake.api.workspace.workspaceFolders = folders;

        const resolver = new VSCodeSourceResolver({ vscodeApi: fake.api });
        const identify = path => resolver.canonicalize(pathOf(path));

        assert.equal(identify(main.uri.fsPath), pathOf(join(link, "main.clrs")));
        assert.equal(identify(join(link, "lib.clrs")), pathOf(library.uri.fsPath));
        assert.match(resolver.read(pathOf(library.uri.fsPath)), /sin guardar/u, "Lee lo que hay en el editor");
        // «../» sube desde la carpeta real, como hace el sistema.
        assert.equal(resolver.canonicalize(resolveIncludeTarget(pathOf(main.uri.fsPath), "../comun.clrs")), pathOf(join(folder, "comun.clrs")));
        assert.equal(identify(join(link, "nada.clrs")), null);
    }
});

function vscodeDocument(path, text, { languageId = "clrs-es", version = 1 } = {}) {
    return {
        uri: { scheme: "file", fsPath: path, toString: () => "file://" + path.replaceAll("\\", "/") },
        languageId,
        version,
        isClosed: false,
        getText: () => text,
        get lineCount() { return text.split("\n").length; },
        lineAt: line => ({ text: text.split("\n")[line] ?? "" })
    };
}

const createFakeVSCode = (textDocuments = []) => ({ api: { workspace: { textDocuments, workspaceFolders: [] } } });
