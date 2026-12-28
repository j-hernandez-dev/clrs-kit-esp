import test from "node:test";
import assert from "node:assert/strict";

import { CLRSCodeActionProvider } from "../extension/providers/CodeActionProvider.js";
import { CLRSIncludePathProvider } from "../extension/providers/IncludePathProvider.js";
import { CLRSLanguageIntelligenceProvider } from "../extension/providers/LanguageIntelligenceProvider.js";
import { createVSCodeDiagnostic } from "../extension/providers/StaticDiagnosticsProvider.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { CLRSCorrectionExplanationPlanner, CLRSCorrectionPlanner } from "../src/language/corrections/index.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemoryDiagnosticsService } from "../src/language/diagnostics/MemoryDiagnosticsService.js";
import {
    SemanticCallDiagnosticCode, SemanticCallDiagnosticsService
} from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { includedLibraries, scanVisibleSources } from "../src/language/linking/IncludeHeader.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";

/**
 * Las bibliotecas en el editor: la corrección rápida que incluye la que
 * falta, el autocompletado, la ayuda, el renombrado y el aviso de una
 * biblioteca sin usar.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const FILES = {
    "/p/util.clrs": `${STD}Total(A)\n    retornar Suma(A)`,
    "/p/ventana.clrs": `${GUI}incluir "./util.clrs"\nAbrir()\n    Ventana("v", "Hola")`,
    "/p/a.clrs": "incluir \"./b.clrs\"",
    "/p/b.clrs": `incluir "./a.clrs"\n${STD}`
};

let documentCount = 0;

/** Un documento con el cursor en `|`, si lo tiene. */
function openDocument(marked, { saved = true } = {}) {
    const offset = marked.indexOf("|");
    const text = marked.replace("|", "");
    const lines = text.split("\n");
    const positionAt = target => {
        const before = text.slice(0, target).split("\n");

        return { line: before.length - 1, character: before.at(-1).length };
    };

    documentCount += 1;
    const key = `documento-${documentCount}`;

    return {
        uri: { scheme: saved ? "file" : "untitled", fsPath: MAIN, toString: () => key },
        sourcePath: saved ? MAIN : undefined,
        languageId: "clrs-es",
        version: 1,
        lineCount: lines.length,
        cursor: offset < 0 ? null : positionAt(offset),
        getText: () => text,
        lineAt: line => ({ text: lines[line] ?? "" }),
        positionAt,
        /** El texto tras aplicar una edición de VS Code. */
        with({ range, newText }) {
            const at = ({ line, character }) =>
                lines.slice(0, line).reduce((sum, item) => sum + item.length + 1, 0) + character;

            return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
        }
    };
}

const record = (...names) => class {
    constructor(...values) {
        names.forEach((name, index) => { this[name] = values[index]; });
    }
};

const vscode = {
    Range: class {
        constructor(startLine, startCharacter, endLine, endCharacter) {
            this.start = { line: startLine, character: startCharacter };
            this.end = { line: endLine, character: endCharacter };
        }
    },
    EventEmitter: class { event = () => {}; fire() {} dispose() {} },
    MarkdownString: class {
        constructor(value = "") { this.value = value; }
        appendCodeblock(value) { this.value += value; }
        appendMarkdown(value) { this.value += value; }
    },
    Hover: record("contents", "range"),
    CompletionItem: record("label", "kind"),
    CompletionItemKind: { Function: 2, Variable: 5, Keyword: 13, TypeParameter: 24, Module: 8, File: 16, Folder: 18 },
    SnippetString: record("value"),
    TextEdit: record("range", "newText"),
    CodeAction: record("title", "kind"),
    CodeActionKind: { QuickFix: "quickfix" },
    WorkspaceEdit: class {
        edits = [];
        replace(uri, range, newText) { this.edits.push({ uri, range, newText }); }
    },
    Diagnostic: record("range", "message", "severity"),
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    DiagnosticTag: { Unnecessary: 1 }
};

const resolver = new MemorySourceResolver(FILES);
const developerLogger = { error(message) { assert.fail(message); } };
const analysisService = () => new DocumentAnalysisService({
    languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver: resolver }),
    analyzeCost() { return null; }
});

const analyze = (sourceCode, sourcePath = MAIN) =>
    analysisService().analyzeDocument({ uri: MAIN, version: 1, getText: () => sourceCode, sourcePath });

function codeActions(document, range, derivedDiagnosticsServices = []) {
    return new CLRSCodeActionProvider({
        vscodeApi: vscode,
        documentAnalysisService: analysisService(),
        correctionPlanner: new CLRSCorrectionPlanner(),
        explanationPlanner: new CLRSCorrectionExplanationPlanner(),
        derivedDiagnosticsServices,
        languageId: "clrs-es",
        developerLogger
    }).provideCodeActions(document, range, { diagnostics: [{ code: "CLRS_LIBRARY_NOT_INCLUDED" }] });
}

test("la bombilla ofrece las correcciones de un aviso de memoria", () => {
    const document = openDocument("incluir \"clrs.lib.mem\"\na = ReservarConPropiedad(Entero32)\nb = |a\n");
    const actions = codeActions(document, { start: document.cursor, end: document.cursor }, [new MemoryDiagnosticsService()]);

    assert.deepEqual(actions.map(({ title, isPreferred }) => [title, isPreferred]),
        [["Usar «Transferir(a)»", false], ["Usar «Prestar(a)»", false], ["Usar «Clonar(a)»", false]]);
    // Sin el servicio, el análisis del documento no tiene nada que corregir.
    assert.deepEqual(codeActions(document, { start: document.cursor, end: document.cursor }), []);
});

const intelligence = () => new CLRSLanguageIntelligenceProvider({
    vscodeApi: vscode,
    documentAnalysisService: analysisService(),
    intelligenceService: new LanguageIntelligenceService({ sourceResolver: resolver }),
    viewState: { showInlayHints: true },
    languageId: "clrs-es",
    developerLogger
});

/** La sugerencia de un nombre y el documento con las líneas que agrega. */
function suggest(marked, name, options) {
    const document = openDocument(marked, options);
    const item = intelligence().provideCompletionItems(document, document.cursor)
        .find(({ label }) => (label.label ?? label) === name);

    return item == null ? null : {
        item,
        text: (item.additionalTextEdits ?? []).reduce((_, edit) => document.with(edit), document.getText())
    };
}

const hover = marked => {
    const document = openDocument(marked);

    return intelligence().provideHover(document, document.cursor)?.contents.value ?? null;
};

// Corrección rápida ----------------------------------------------------------------------

test("la corrección rápida agrega la biblioteca que falta a la cabecera", () => {
    for (const [source, line, column, library, expected] of [
        ["escribir Longitud([1])", 0, 10, "std", `${STD}\nescribir Longitud([1])`],
        ["Principal()\r\n    Boton(\"b\", \"a\")", 1, 6, "gui",
            "incluir \"clrs.lib.gui\"\r\n\r\nPrincipal()\r\n    Boton(\"b\", \"a\")"],
        [`${STD}\nVentana("v", "x")`, 2, 1, "gui", `${STD}${GUI}\nVentana("v", "x")`],
        ["// Autor\n\nescribir Suma([1])", 2, 10, "std", `// Autor\n\n${STD}\nescribir Suma([1])`]
    ]) {
        const document = openDocument(source, { saved: false });
        const actions = codeActions(document, new vscode.Range(line, column, line, column));

        assert.equal(actions.length, 1, source);
        assert.equal(actions[0].title, `Agregar «incluir "clrs.lib.${library}"»`);
        assert.equal(actions[0].isPreferred, true);
        assert.equal(actions[0].diagnostics.length, 1);
        assert.equal(actions[0].edit.edits.length, 1);

        const corrected = document.with(actions[0].edit.edits[0]);

        assert.equal(corrected, expected);
        assert.deepEqual(analyze(corrected, null).diagnostics, []);
    }
});

test("cada biblioteca se ofrece una vez, y solo donde se usa", () => {
    const document = openDocument("escribir Suma([1]), Longitud([1])\nBoton(\"b\", \"a\")\nescribir 1");
    const titles = (...range) => codeActions(document, new vscode.Range(...range)).map(action => action.title);

    assert.deepEqual(titles(0, 0, 0, 30), ["Agregar «incluir \"clrs.lib.std\"»"]);
    assert.deepEqual(titles(0, 0, 1, 5), [
        "Agregar «incluir \"clrs.lib.std\"»", "Agregar «incluir \"clrs.lib.gui\"»"
    ]);
    assert.deepEqual(titles(2, 0, 2, 5), []);
    // Un nombre que no es de ninguna biblioteca solo recibe orientación.
    assert.ok(codeActions(openDocument("escribir total"), new vscode.Range(0, 10, 0, 10))
        .every(action => action.edit == null));
});

// Autocompletado -------------------------------------------------------------------------

test("completar una función de biblioteca agrega su inclusión si falta", () => {
    for (const [marked, name, expected] of [
        ["x = Lon|", "Longitud", `${STD}\nx = Lon`],
        [`${STD}x = Bot|`, "Boton", `${STD}${GUI}x = Bot`],
        ["Principal()\r\n    x = (Lon|", "Longitud", "incluir \"clrs.lib.std\"\r\n\r\nPrincipal()\r\n    x = (Lon"],
        // La cabecera va antes de la posición del cursor, aunque no haya nada escrito.
        ["|", "Longitud", `${STD}\n`],
        ["/* Autor */\n\n|", "Longitud", `/* Autor */\n\n${STD}\n`]
    ]) {
        for (const saved of [true, false]) {
            const { item, text } = suggest(marked, name, { saved });
            const library = expected.includes("clrs.lib.gui") ? "clrs.lib.gui" : "clrs.lib.std";

            assert.equal(text, expected);
            assert.deepEqual(item.label, { label: name, description: library });
            assert.match(item.documentation.value, new RegExp(`^Agrega \`incluir "${library}"\``, "u"));
            assert.match(item.insertText.value, new RegExp(`^${name}\\(`, "u"));
        }
    }
});

test("una función disponible se completa sin tocar la cabecera", () => {
    for (const marked of [
        `${STD}x = Lon|`,
        // A través de otro archivo, con y sin errores de sintaxis.
        "incluir \"./ventana.clrs\"\nx = 1\n|",
        "incluir \"./ventana.clrs\"\nx = Lon|",
        "incluir \"./ventana.clrs\"\nPrincipal()\n    x = (Lon|"
    ]) {
        const { item } = suggest(marked, "Longitud");

        assert.equal(item.label, "Longitud", marked);
        assert.equal(item.additionalTextEdits, undefined);
        assert.match(item.documentation.value, /Biblioteca: `clrs\.lib\.std`\.$/u);
    }

    // Las disponibles van antes que las que agregan una inclusión.
    const order = name => suggest(`${STD}x = |`, name).item.sortText;
    assert.ok(order("Longitud") < order("Boton"));
    // Una función propia con ese nombre se completa sin incluir nada.
    assert.equal(suggest("Suma(A)\n    retornar 1\nx = Su|", "Suma").item.additionalTextEdits, undefined);
});

test("las cabeceras dan las mismas bibliotecas que el programa enlazado", () => {
    const librariesOf = (source, options) => [...includedLibraries(scanVisibleSources(source, options))];

    for (const source of ["", STD, STD + GUI, "incluir \"./util.clrs\"", "incluir \"./ventana.clrs\"", "incluir \"./nada.clrs\""]) {
        const { linked, semanticModel } = analyze(source);

        assert.deepEqual(
            librariesOf(source, { sourcePath: MAIN, resolver }).sort(),
            [...(linked?.librariesFrom(linked.rootId) ?? semanticModel.librariesFrom())].sort(),
            source
        );
    }
    // Un ciclo de inclusiones no detiene la lectura.
    assert.deepEqual(librariesOf("incluir \"./a.clrs\"", { sourcePath: MAIN, resolver }), ["clrs.lib.std"]);
    assert.deepEqual(librariesOf(`incluir "./ventana.clrs"\n${STD}`), ["clrs.lib.std"]);
});

test("en la ruta de incluir se ofrecen las bibliotecas que faltan", async () => {
    const provider = new CLRSIncludePathProvider({
        vscodeApi: vscode, documentAnalysisService: analysisService(), languageId: "clrs-es", developerLogger
    });
    const complete = async (marked, options) => {
        const document = openDocument(marked, options);

        return (await provider.provideCompletionItems(document, document.cursor))
            .map(item => [item.label, item.range.start.character]);
    };
    const all = [["clrs.lib.std", 9], ["clrs.lib.gui", 9], ["clrs.lib.tst", 9], ["clrs.lib.mem", 9]];

    assert.deepEqual(await complete("incluir \"|"), [["./", 9], ["../", 9], ...all]);
    assert.deepEqual(await complete("incluir \"cl|\""), all);
    assert.deepEqual(await complete(`${STD}incluir "clrs.lib.|"`), [["clrs.lib.gui", 9], ["clrs.lib.tst", 9], ["clrs.lib.mem", 9]]);
    // Un documento sin guardar solo puede incluir bibliotecas.
    assert.deepEqual(await complete("incluir \"|", { saved: false }), all);
    assert.deepEqual(await complete("incluir \"./|", { saved: false }), []);
    // Ahí no se ofrecen funciones.
    assert.equal(suggest("incluir \"|\"", "Longitud"), null);
});

// Ayuda y renombrado -----------------------------------------------------------------------

test("la ayuda dice de qué biblioteca es una función y si falta incluirla", () => {
    assert.match(hover(`${STD}escribir Lon|gitud([1])`), /Biblioteca: `clrs\.lib\.std`\.$/u);
    assert.match(hover("escribir Lon|gitud([1])"), /Biblioteca: `clrs\.lib\.std`, que este archivo no incluye\.$/u);
    assert.match(hover(`${STD}Bo|ton("b", "a")`), /Biblioteca: `clrs\.lib\.gui`, que este archivo no incluye\.$/u);
    assert.match(hover("incluir \"./ventana.clrs\"\nBo|ton("), /Biblioteca: `clrs\.lib\.gui`\.$/u);
    assert.doesNotMatch(hover("Suma(A)\n    retornar 1\nescribir Su|ma(1)"), /Biblioteca/u);
});

test("la línea incluir explica qué contiene la biblioteca", () => {
    assert.match(hover("incluir \"clrs.lib|.std\"\nescribir 1"), /^incluir "clrs\.lib\.std"\nBiblioteca estándar/u);
    assert.match(hover("incluir \"clrs.lib.g|ui\""), /prepara GTK/u);
    assert.match(hover("inclu|ir \"clrs.lib.std\""), /otro archivo \.clrs o una biblioteca/u);
    assert.equal(hover("escribir \"clrs.lib.s|td\""), null);
});

test("un nombre de biblioteca está libre para renombrar si el archivo no la ve", () => {
    const rename = (source, line) => new RenameService().planRename({
        snapshot: analyze(source), position: { line, column: 1 }, newName: "Suma"
    }).edits.length;
    const own = "Sumar(A)\n    retornar 1\nescribir Sumar(1)";

    assert.equal(rename(own, 1), 2);
    assert.equal(rename(GUI + own, 2), 2);
    for (const header of [STD, "incluir \"./util.clrs\"\n"]) {
        assert.throws(() => rename(header + own, 2), /Suma/u);
    }
});

// Biblioteca sin usar ------------------------------------------------------------------------

function unusedLibraries(source) {
    const snapshot = analyze(source);

    assert.deepEqual(snapshot.diagnostics, [], source);
    return new SemanticCallDiagnosticsService().diagnose(snapshot)
        .filter(item => item.code === SemanticCallDiagnosticCode.UNUSED_LIBRARY);
}

test("se avisa de una biblioteca incluida que el programa no usa", () => {
    const [notice, ...others] = unusedLibraries(`${STD}${GUI}escribir Longitud([1])`);

    assert.deepEqual(others, []);
    assert.equal(notice.message,
        "Este archivo no usa ninguna función de «clrs.lib.gui». Al ejecutarlo se prepara GTK de todos modos.");
    assert.equal(notice.data.library, "clrs.lib.gui");

    // VS Code atenúa la línea completa, como una importación sin usar.
    const document = openDocument(`${STD}${GUI}escribir Longitud([1])`);
    const item = createVSCodeDiagnostic(vscode, document, notice);
    assert.equal(item.severity, vscode.DiagnosticSeverity.Hint);
    assert.deepEqual(item.tags, [vscode.DiagnosticTag.Unnecessary]);
    assert.deepEqual(item.range, new vscode.Range(1, 0, 1, GUI.length - 1));
});

test("el aviso solo cuenta lo que usa el propio archivo", () => {
    const libraries = source => unusedLibraries(source).map(item => item.data.library);

    assert.deepEqual(libraries(`${STD}escribir 1`), ["clrs.lib.std"]);
    assert.deepEqual(libraries(`${STD}Principal()\n    x = 1`), ["clrs.lib.std"]);
    // El archivo incluido ya trae la suya.
    assert.deepEqual(libraries(`${STD}incluir "./util.clrs"\nescribir Total([1])`), ["clrs.lib.std"]);
    // Las llamadas a una función propia no usan la de la biblioteca.
    assert.deepEqual(libraries(`${STD}Suma(A)\n    retornar 1\nescribir Suma(1)`), ["clrs.lib.std"]);
    // Guardar la función en una variable también la usa.
    assert.deepEqual(libraries(`${STD}medir = Longitud\nescribir medir([1])`), []);
    // Sin inclusión directa no hay nada que quitar.
    assert.deepEqual(libraries("incluir \"./util.clrs\"\nescribir Total([1])"), []);
});

test("un archivo que solo declara nombres no recibe el aviso", () => {
    // Otro archivo puede incluirlo y usar la biblioteca a través de él.
    for (const body of ["", "Doble(x)\n    retornar x * 2", "LIMITE = 10"]) {
        assert.deepEqual(unusedLibraries(STD + body), [], body);
    }
});
