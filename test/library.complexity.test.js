import test from "node:test";
import assert from "node:assert/strict";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { SHADOWED_NAME_MARK } from "../src/complex/algebra/ShadowedNameMark.js";
import { isolateShadowedFunctions, shadowedLibraryFunctions } from "../src/complex/LibraryShadowing.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { complexityAuditControls } from "./fixtures/complexity-audit-controls.js";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityTransferCatalog } from "./fixtures/complexity-transfer-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import { withLibraries } from "./support/LibraryPrograms.js";

/**
 * El costo de una función de biblioteca se aplica donde el nombre es el de la
 * biblioteca. En los archivos que ven una función propia con ese nombre, vale
 * el costo de su cuerpo.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";

const traversal = (name, measure = "Longitud") =>
    `${name}(A[])\n    para i = 1 hasta ${measure}(A)\n        escribir i\n`;
const copies = name =>
    `${name}(A[], n)\n    para i = 1 hasta n\n        B = Copiar(A)\n`;

/** El informe de costo, por el editor y por el caso de uso: son el mismo. */
function costOf(source, files = {}) {
    const sourceResolver = new MemorySourceResolver(files);
    const compilation = new CompilationService({ sourceResolver });
    const snapshot = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }),
        analyzeCost: (ast, { semanticModel }) => compilation.analyzeCostAST(ast, semanticModel)
    }).analyzeDocument({ uri: MAIN, version: 1, getText: () => source, sourcePath: MAIN });

    assert.deepEqual(snapshot.diagnostics, []);

    const { ok, value, errors } = snapshot.getCostAnalysisResult();
    assert.equal(ok, true, String(errors[0]));

    const report = complexityReportBuilder.build(value);
    assert.deepEqual(
        orders(complexityReportBuilder.build(compilation.analyzeSource(source, MAIN))),
        orders(report)
    );

    return { cost: value, report };
}

const orders = ({ functions }) =>
    Object.fromEntries(functions.map(item => [item.name, item.worst.conclusion?.notation ?? null]));

const worst = (source, files) => orders(costOf(source, files).report);

test("redefinir una función en el programa no cambia el costo de los archivos incluidos", () => {
    const files = { "/p/util.clrs": STD + traversal("RecorrerUtil") };
    const main = "incluir \"./util.clrs\"\n" + traversal("Recorrer");

    assert.deepEqual(worst(main, files), { RecorrerUtil: "Θ(n)", Recorrer: "Θ(n)" });
    assert.deepEqual(worst(`${main}Longitud(A[])\n    retornar 5\n`, files), {
        RecorrerUtil: "Θ(n)", Recorrer: "Θ(1)", Longitud: "Θ(1)"
    });
});

test("dos archivos incluidos pueden usar versiones distintas de una función", () => {
    const files = {
        "/p/a.clrs": STD + copies("CopiarA"),
        "/p/b.clrs": "Copiar(A[])\n    retornar A\n" + copies("CopiarB")
    };

    // Con la biblioteca, cada vuelta copia el arreglo; `b` usa su función, que
    // no lo recorre.
    assert.deepEqual(worst(files["/p/a.clrs"]), { CopiarA: "Θ(n m)" });
    assert.deepEqual(worst(`incluir "./a.clrs"\nincluir "./b.clrs"\n${copies("CopiarMain")}`, files), {
        CopiarA: "Θ(n m)", Copiar: "Θ(1)", CopiarB: "Θ(n)", CopiarMain: "Θ(n)"
    });
});

test("el costo de la GUI también es el de la versión que ve cada archivo", () => {
    const show = name => `${name}(t)\n    Etiqueta("e", t)\n`;
    const files = { "/p/ventana.clrs": GUI + show("Avisar") };
    const main = `incluir "./ventana.clrs"\n${show("Mia")}`;

    assert.deepEqual(worst(main, files), { Avisar: "Θ(n)", Mia: "Θ(n)" });
    assert.deepEqual(worst(`${main}Etiqueta(id, t)\n    retornar 1\n`, files), {
        Avisar: "Θ(n)", Mia: "Θ(1)", Etiqueta: "Θ(1)"
    });

    // Una variable de otro archivo tampoco oculta la función de la biblioteca.
    assert.deepEqual(worst("incluir \"./datos.clrs\"\nincluir \"./ventana.clrs\"\n", {
        ...files, "/p/datos.clrs": "Etiqueta = 5\n"
    }), { Avisar: "Θ(n)" });
});

test("sin la biblioteca, su nombre no tiene un costo propio", () => {
    assert.deepEqual(worst(`Copiar(A[])\n    retornar A\n${copies("Repetir")}`), {
        Copiar: "Θ(1)", Repetir: "Θ(n)"
    });

    // Una variable con ese nombre es un dato, y su llamada no es la de la biblioteca.
    const halve = name => `Reducir(n)\n    ${name} = n\n    mientras ${name} > 1\n        ${name} = ${name} / 2\n`;
    assert.deepEqual(worst(halve("Suma")), worst(halve("valor")));

    const calls = name => `${STD}Repetir(${name}, A[], n)\n    para i = 1 hasta n\n        B = ${name}(A)\n`;
    assert.deepEqual(worst(calls("Copiar")), worst(calls("operacion")));
    assert.notEqual(worst(calls("Copiar")).Repetir, "Θ(n m)");
});

test("el informe muestra los nombres sin la marca interna", () => {
    const { cost, report } = costOf(
        `incluir "./util.clrs"\nLongitud(A[])\n    retornar 5\n${traversal("Recorrer")}`,
        { "/p/util.clrs": STD + traversal("RecorrerUtil") }
    );

    assert.equal(JSON.stringify(report).includes(SHADOWED_NAME_MARK), false);
    assert.equal(JSON.stringify(presentCostLines(cost)).includes(SHADOWED_NAME_MARK), false);
});

/*
 * Los catálogos se miden sin modelo semántico y el editor lo usa. Si ambos
 * caminos analizan el mismo programa, sus resultados no pueden diferir.
 */
test("los programas de los catálogos se analizan igual con el modelo semántico", () => {
    const programs = [
        ...complexityReferenceCatalog, ...complexityVariantsCatalog,
        ...complexityTransferCatalog, ...complexityAuditControls.map(control => control.entry)
    ];
    let checked = 0;

    for (const { id, source } of programs) {
        const { ast } = parseSource(withLibraries(source));
        const { model, errors } = new SemanticAnalyzer().collect(ast);

        assert.deepEqual(errors, [], id);
        if (shadowedLibraryFunctions(ast).size === 0) {
            assert.equal(isolateShadowedFunctions(ast, model), ast, id);
        } else {
            assert.deepEqual(isolateShadowedFunctions(ast, model), isolateShadowedFunctions(ast), id);
        }
        checked += 1;
    }
    assert.ok(checked > 100, String(checked));
});
