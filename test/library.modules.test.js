import test from "node:test";
import assert from "node:assert/strict";

import { includePathProblem, isLibraryPath } from "../src/ast/core/IncludePaths.js";
import {
    createIncludeSpecifier, includesSource, resolveIncludedSource, scanIncludeHeader
} from "../src/language/linking/IncludeHeader.js";
import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import {
    GuiFunctionName, LIBRARY_MODULE_NAMES, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { createServices, createSession } from "./support/DiagramHostHarness.js";
import { readProjection } from "./support/ProgramReader.js";

/**
 * Las bibliotecas de CLRS se incluyen por su nombre, en la misma cabecera que
 * los archivos. No son archivos: no se buscan en el disco.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";

// Nombres ----------------------------------------------------------------------------

test("un nombre de biblioteca nunca se confunde con la ruta de un archivo", () => {
    assert.deepEqual(LIBRARY_MODULE_NAMES, ["clrs.lib.std", "clrs.lib.gui", "clrs.lib.tst", "clrs.lib.mem"]);

    for (const name of [...LIBRARY_MODULE_NAMES, "clrs.lib.estándar", "Clrs.lib.std", "std", "clrs.lib.std.mas"]) {
        assert.deepEqual([isLibraryPath(name), includePathProblem(name)], [true, null], name);
    }
    for (const path of ["./clrs.lib.std", "./a.clrs", "../a.clrs", "/a.clrs", "biblioteca.clrs", "a/b", "C:/a", "", ".", "..", "mi util"]) {
        assert.equal(isLibraryPath(path), false, path);
    }
    assert.equal(includePathProblem("biblioteca.clrs"), "prefix");
});

test("las funciones y los tipos de las bibliotecas no comparten nombres", () => {
    const names = [StandardFunctionName, GuiFunctionName, TestingFunctionName, MemoryFunctionName, MemoryTypeName].flatMap(Object.values);

    assert.equal(new Set(names).size, names.length);
});

// Cabecera y diagrama ----------------------------------------------------------------

test("los ayudantes de la cabecera distinguen bibliotecas y archivos", () => {
    // Aunque exista un archivo con ese nombre, la biblioteca no lo señala.
    const resolver = new MemorySourceResolver({ "/p/main.clrs": STD, "/p/clrs.lib.std": "", "/p/biblioteca.clrs": "" });

    assert.deepEqual(scanIncludeHeader(STD + GUI).map(item => item.path), ["clrs.lib.std", "clrs.lib.gui"]);
    assert.equal(resolveIncludedSource(resolver, MAIN, "clrs.lib.std"), null);
    assert.equal(includesSource(resolver, MAIN, "/p/clrs.lib.std"), false);
    assert.equal(createIncludeSpecifier(resolver, MAIN, "/p/biblioteca.clrs").specifier, "./biblioteca.clrs");
});

test("el diagrama muestra el estado de cada biblioteca, también sin guardar", () => {
    const status = (source, isUntitled) => {
        const { includes } = readProjection(createSession("C:/p/main.clrs", source, { isUntitled }), createServices({})).includes;

        return includes.map(item => [item.name, item.status, item.message == null]);
    };

    for (const isUntitled of [true, false]) {
        assert.deepEqual(status(`${STD}${GUI}escribir 1`, isUntitled), [["clrs.lib.std", "ok", true], ["clrs.lib.gui", "ok", true]]);
        assert.deepEqual(status(`${STD}incluir "clrs.lib.red"\nescribir 1`, isUntitled), [["clrs.lib.std", "ok", true], ["clrs.lib.red", "missing", false]]);
    }
    assert.deepEqual(status(`${STD}incluir "./util.clrs"\nescribir 1`, true), [["clrs.lib.std", "ok", true], ["util.clrs", "error", false]]);
});
