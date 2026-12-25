import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    SemanticCallDiagnosticCode, SemanticCallDiagnosticsService
} from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { SemanticSymbolKind } from "../src/semantic/SemanticSymbol.js";
import { GuiFunctionName, libraryModuleOf, StandardFunctionName } from "../src/standard-library/LibraryNames.js";

/**
 * Cada archivo ve las funciones de las bibliotecas que incluye, de forma
 * directa o a través de otros archivos. Redefinir una función incluida solo
 * cambia los archivos que ven esa versión.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const MISSING = "CLRS_LIBRARY_NOT_INCLUDED";
const SHADOWED = SemanticCallDiagnosticCode.LIBRARY_FUNCTION_SHADOWED;

function diagnose(source, { files = {}, sourcePath = MAIN } = {}) {
    return new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) })
        .analyze(source, { sourcePath }).diagnostics
        .toSorted((left, right) => left.location.startLine - right.location.startLine);
}

/** Las advertencias por redefinir una función de biblioteca que da el editor. */
function shadowings(source, files = {}) {
    const snapshot = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) }),
        analyzeCost() { return null; }
    }).analyzeDocument({ uri: MAIN, version: 1, getText: () => source, sourcePath: MAIN });

    assert.deepEqual(snapshot.diagnostics, []);
    return new SemanticCallDiagnosticsService().diagnose(snapshot).filter(item => item.code === SHADOWED);
}

function output(source, files = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, semanticModel, sources } = service.prepareSource(source, MAIN);
    const { generatedCode } = service.createArtifact(ast, MAIN, { semanticModel, sources });
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        input: generatedCode, encoding: "utf8", timeout: 60000, windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);
    return execution.stdout.trim().split(/\r?\n/u);
}

const summary = diagnostics => diagnostics.map(item => [item.code, item.location.startLine]);

// Función sin su biblioteca ------------------------------------------------------------

test("cada función pertenece a una biblioteca y solo existe si se incluye", () => {
    for (const [names, library, header] of [
        [StandardFunctionName, "clrs.lib.std", STD], [GuiFunctionName, "clrs.lib.gui", GUI]
    ]) {
        for (const name of Object.values(names)) {
            const errorsOf = source => new SemanticAnalyzer().collect(parseSource(source).ast).errors;
            const missing = errorsOf(`escribir ${name}(1)`);

            assert.equal(libraryModuleOf(name), library);
            assert.equal(missing[0].code, MISSING, name);
            assert.deepEqual(missing[0].diagnostics[0].data, { kind: "missing-library", identifier: name, library });
            assert.equal(errorsOf(`${header}escribir ${name}(1)`).some(item => item.code === MISSING), false, name);
        }
    }
    assert.equal(libraryModuleOf("Principal"), null);
    assert.equal(libraryModuleOf("constructor"), null);
});

test("el error nombra la biblioteca que falta en cada uso, también sin guardar", () => {
    const source = `${GUI}Medir(A[])\n    retornar Longitud(A)\nescribir Medir([1]), Longitud([2])\nBoton("b", "x")`;

    for (const sourcePath of [null, MAIN]) {
        const diagnostics = diagnose(source, { sourcePath });

        assert.deepEqual(summary(diagnostics), [[MISSING, 3], [MISSING, 4]]);
        assert.equal(diagnostics[0].message,
            "La función «Longitud» es de «clrs.lib.std». Para usarla, " +
            "agrega «incluir \"clrs.lib.std\"» al inicio del archivo.");
        assert.deepEqual(diagnostics[1].location, { startLine: 4, startColumn: 22, endLine: 4, endColumn: 29 });
        assert.deepEqual(diagnostics[1].data,
            { kind: "missing-library", identifier: "Longitud", library: "clrs.lib.std" });
    }
});

test("un nombre desconocido sigue siendo un identificador sin definir", () => {
    // Las bibliotecas distinguen mayúsculas: «longitud» no es la función.
    assert.deepEqual(diagnose("escribir longitud([1])").map(item => item.code), ["CLRS_UNDEFINED_IDENTIFIER"]);
    assert.deepEqual(diagnose(`${STD}escribir Medida([1])`).map(item => item.code), ["CLRS_UNDEFINED_IDENTIFIER"]);
});

test("leer, escribir y los globales de JavaScript no necesitan bibliotecas", () => {
    assert.deepEqual(diagnose("dato = 0\nleer dato\nescribir dato, parseInt(\"7\")"), []);
});

// Visibilidad entre archivos -------------------------------------------------------------

test("un archivo ve las bibliotecas que incluye y las de sus archivos incluidos", () => {
    const files = { "/p/medio.clrs": "incluir \"./base.clrs\"\nUno()\n    retornar 1", "/p/base.clrs": STD + "Dos()\n    retornar 2" };

    assert.deepEqual(output("incluir \"./medio.clrs\"\nescribir Longitud([1, 2]), Uno()", files), ["2 1"]);
});

test("un archivo no ve las bibliotecas de quien lo incluye ni las de sus hermanos", () => {
    const uses = "Medir(A)\n    retornar Longitud(A)";
    const [included, ...others] = diagnose(`${STD}incluir "./util.clrs"\nescribir Medir([1])`, { files: { "/p/util.clrs": uses } });

    // El problema se ve en la línea que trae el archivo, con el lugar exacto.
    assert.deepEqual(others, []);
    assert.deepEqual([included.code, included.location.startLine], ["CLRS_INCLUDE_FAILED", 2]);
    assert.match(included.message, /^En el archivo incluido «\.\/util\.clrs»: La función «Longitud» es de «clrs\.lib\.std»/u);
    assert.equal(included.related[0].location.startLine, 2);

    const siblings = diagnose("incluir \"./uno.clrs\"\nincluir \"./util.clrs\"\nescribir Medir([1])", {
        files: { "/p/uno.clrs": STD + "Uno()\n    retornar 1", "/p/util.clrs": uses }
    });
    assert.deepEqual(summary(siblings), [["CLRS_INCLUDE_FAILED", 2]]);
});

// Redefiniciones ---------------------------------------------------------------------------

test("redefinir una función en un archivo no cambia la de los archivos que incluye", () => {
    const util = `${STD}Total(A)\n    retornar Suma(A)`;
    const own = "Suma(A)\n    retornar 99\n";

    // Antes, `Total` también devolvía 99.
    assert.deepEqual(
        output(`incluir "./util.clrs"\n${own}escribir Total([1, 2, 3])\nescribir Suma([1, 2, 3])`, { "/p/util.clrs": util }),
        ["6", "99"]
    );
    // Y con la redefinición en un hermano, que el archivo principal sí ve.
    assert.deepEqual(output("incluir \"./propia.clrs\"\nincluir \"./util.clrs\"\nescribir Total([1, 2, 3]), Suma([1, 2, 3])", {
        "/p/propia.clrs": own, "/p/util.clrs": util
    }), ["6 99"]);
});

test("una variable global con el nombre de una función tampoco cambia los archivos incluidos", () => {
    assert.deepEqual(output("incluir \"./util.clrs\"\nSuma = 5\nescribir Total([1, 2, 3]), Suma", {
        "/p/util.clrs": `${STD}Total(A)\n    retornar Suma(A)`
    }), ["6 5"]);
});

test("sin incluir la biblioteca, su nombre queda libre para el programa", () => {
    const source = "Longitud(A)\n    retornar 7\nSuma = 2\nescribir Longitud([1]), Suma";

    // No oculta nada, así que tampoco hay advertencia.
    assert.deepEqual(shadowings(source), []);
    assert.deepEqual(output(source), ["7 2"]);
    assert.deepEqual(summary(shadowings(STD + source)), [[SHADOWED, 2]]);
});

test("asignar dentro de un bloque no oculta la función en el resto del programa", () => {
    const source = `${STD}si 1 < 2\n    Suma = 3\n    escribir Suma\nescribir Suma([4, 5])`;

    assert.deepEqual(output(source), ["3", "9"]);
});

test("la función de un archivo incluido que oculta otra se avisa en su inclusión", () => {
    const files = { "/p/util.clrs": "Suma(A)\n    retornar 99" };
    const [warning, ...others] = shadowings(`${STD}incluir "./util.clrs"\n\nescribir Suma([1])`, files);

    assert.deepEqual(others, []);
    assert.deepEqual([warning.code, warning.severity, warning.location.startLine], [SHADOWED, "warning", 2]);
    assert.equal(warning.message,
        "La función «Suma» de «util.clrs» oculta la función del mismo nombre de «clrs.lib.std». " +
        "En este archivo, las llamadas a «Suma» usan la de «util.clrs».");
    assert.equal(warning.related[0].location.startLine, 1);

    // Sin la biblioteca, el archivo principal solo conoce la del archivo.
    assert.deepEqual(shadowings("incluir \"./util.clrs\"\nescribir Suma([1])", files), []);
});

test("el modelo semántico conserva la biblioteca de cada símbolo", () => {
    const semanticModel = new SemanticAnalyzer().analyze(parseSource(`${STD}x = Longitud([1])`).ast);

    assert.deepEqual([...semanticModel.librariesFrom()], ["clrs.lib.std"]);
    const names = semanticModel.references.filter(item => item.symbol?.kind === SemanticSymbolKind.BUILTIN)
        .map(item => [item.symbol.name, item.symbol.library]);
    assert.deepEqual(names, [["Longitud", "clrs.lib.std"]]);
});
