import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

import {
    parseSource,
    tokenizeSource,
    tryParseSource
} from "../src/language/LanguageFrontend.js";
import { ParserError } from "../src/errors/FrontendErrors.js";
import { SemanticError } from "../src/errors/SemanticError.js";
import { NodeTypes } from "../src/ast/core/NodeTypes.js";
import { includePathProblem } from "../src/ast/core/IncludeNode.js";
import { inspectAST } from "../src/ast/validation/ASTValidator.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";

/**
 * `incluir "ruta.clrs"` forma la cabecera del archivo. En este bloque solo
 * existe su sintaxis: la cabecera se valida y los demás módulos la ignoran
 * hasta que el enlazador resuelva los archivos.
 */

const HEADER = [
    "/* utilidades compartidas */",
    "incluir \"./util.clrs\"",
    "",
    "// matemáticas",
    "incluir \"../lib/mat.clrs\"",
    ""
];

const BODY = [
    "Doble(x)",
    "    retornar x * 2",
    "",
    "Principal()",
    "    para i = 1 hasta 3",
    "        escribir Doble(i)"
];

function parseFailure(source) {
    const result = tryParseSource(source);

    assert.equal(result.ok, false, source);

    return result.errors[0];
}

function semanticFailure(source) {
    const { ast } = parseSource(source);

    try {
        new SemanticAnalyzer().analyze(ast);
    } catch (error) {
        return error;
    }

    assert.fail(`Se esperaba un error semántico en ${JSON.stringify(source)}.`);
}

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyzeDocument({ uri: "file:///incluir.clrs", version: 1, getText: () => sourceCode });
}

function json(path) {
    return JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
}

function run(source) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: new JavaScriptGenerator().generate(parseSource(source).ast).generatedCode,
        encoding: "utf8",
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        timeout: 60000,
        windowsHide: true
    });

    return {
        status: execution.status,
        stdout: execution.stdout.trim().split(/\r?\n/u).filter(Boolean),
        stderr: execution.stderr
    };
}

function diagramNodes(source) {
    const result = new DiagramService().buildFromSource(source);

    assert.equal(result.ok, true);

    return getDiagramEntities(result.value.diagram)
        .filter(entity => entity.identity?.entityType === "node")
        .map(entity => entity.identity.figure);
}

// Léxico ---------------------------------------------------------------------

test("incluir es una palabra reservada; incluirX e Incluir siguen siendo nombres", () => {
    const names = source => tokenizeSource(source).map(token => token.tokenType.name);

    assert.deepEqual(names("incluir \"./a.clrs\""), ["Include", "StringLiteral"]);
    assert.deepEqual(names("incluirX = 1"), ["Identifier", "Assignment", "NumberLiteral"]);
    assert.deepEqual(names("Incluir = 1"), ["Identifier", "Assignment", "NumberLiteral"]);
});

// Cabecera -------------------------------------------------------------------

test("la cabecera admite comentarios y líneas vacías, y conserva el orden", () => {
    const { ast } = parseSource([...HEADER, ...BODY].join("\n"));

    assert.deepEqual(
        ast.includes.map(include => include.path.value),
        ["./util.clrs", "../lib/mat.clrs"]
    );
    assert.ok(ast.includes.every(include => include.type === NodeTypes.INCLUDE));
    assert.ok(ast.includes.every(include => include.path.type === NodeTypes.STRING_LITERAL));
    assert.deepEqual(
        ast.statements.map(statement => statement.type),
        [NodeTypes.FUNCTION_DECLARATION, NodeTypes.FUNCTION_DECLARATION]
    );
});

test("cada inclusión ubica la instrucción completa y, aparte, la ruta", () => {
    const { ast } = parseSource([...HEADER, ...BODY].join("\n"));
    const [util] = ast.includes;

    assert.deepEqual(util.location, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 21 });
    assert.deepEqual(util.path.location, { startLine: 2, startColumn: 9, endLine: 2, endColumn: 21 });
});

test("un programa sin cabecera tiene la lista de inclusiones vacía", () => {
    assert.deepEqual(parseSource(BODY.join("\n")).ast.includes, []);
    assert.deepEqual(parseSource("").ast.includes, []);
});

test("la cabecera puede ser todo el archivo", () => {
    const { ast } = parseSource("incluir \"./a.clrs\"\nincluir \"./b.clrs\"");

    assert.equal(ast.includes.length, 2);
    assert.deepEqual(ast.statements, []);
});

test("el identificador de archivo llega a la inclusión y a su ruta", () => {
    const { ast } = parseSource("incluir \"./a.clrs\"", { sourceId: "/p/main.clrs" });

    assert.equal(ast.includes[0].location.sourceId, "/p/main.clrs");
    assert.equal(ast.includes[0].path.location.sourceId, "/p/main.clrs");
});

// Errores de sintaxis ------------------------------------------------------------

test("incluir después del cuerpo es un error de cabecera", () => {
    for (const source of [
        "escribir 1\nincluir \"./a.clrs\"",
        "Principal()\n    escribir 1\nincluir \"./a.clrs\"",
        "incluir \"./a.clrs\"\nx = 1\nincluir \"./b.clrs\""
    ]) {
        const error = parseFailure(source);

        assert.ok(error instanceof ParserError);
        assert.equal(
            error.message,
            "«incluir» debe ir en la cabecera del archivo, antes de cualquier otra instrucción."
        );
    }
});

test("incluir dentro de una función, un bloque o una expresión es un error", () => {
    for (const source of [
        "Principal()\n    incluir \"./a.clrs\"",
        "Principal()\n    escribir 1\n    incluir \"./a.clrs\"",
        "si VERDAD\n    incluir \"./a.clrs\"",
        "para i = 1 hasta 2\n    escribir i\n    incluir \"./a.clrs\"",
        "x = incluir",
        "escribir incluir"
    ]) {
        const error = parseFailure(source);

        assert.ok(error instanceof ParserError, source);
        assert.equal(
            error.message,
            "«incluir» solo puede ir en la cabecera del archivo; no puede usarse dentro de una función, un bloque ni una expresión.",
            source
        );
    }
});

test("incluir no puede usarse como nombre de variable", () => {
    const error = parseFailure("incluir = 3");

    assert.ok(error instanceof ParserError);
    assert.equal(error.message, "«incluir» es una palabra reservada de CLRS y no puede usarse como nombre.");
});

test("después de incluir se exige una cadena con la ruta", () => {
    assert.equal(
        parseFailure("incluir util.clrs").message,
        "Después de «incluir» se esperaba la ruta del archivo entre comillas dobles, pero se encontró «util»."
    );
    assert.equal(
        parseFailure("incluir 3").message,
        "Después de «incluir» se esperaba la ruta del archivo entre comillas dobles, pero se encontró «3»."
    );
    assert.equal(
        parseFailure("incluir").message,
        "Después de «incluir» se esperaba la ruta del archivo entre comillas dobles, pero se encontró el final de la línea."
    );
});

// Forma de la ruta -----------------------------------------------------------------

test("las rutas relativas y desde la raíz de la unidad son válidas", () => {
    for (const path of ["./a.clrs", "./lib/a.clrs", "../a.clrs", "../../x/y/a.clrs", "/a.clrs", "/usr/lib/a.clrs", "./mi archivo.clrs"]) {
        assert.equal(includePathProblem(path), null, path);
        assert.doesNotThrow(() => new SemanticAnalyzer().analyze(parseSource(`incluir "${path}"\nescribir 1`).ast), path);
    }
});

test("cada forma de ruta inválida tiene su motivo y su mensaje", () => {
    const cases = [
        ["", "empty", /está vacía/u],
        ["   ", "empty", /está vacía/u],
        [".\\\\a.clrs", "backslash", /no puede usar «\\»/u],
        ["C:/a.clrs", "drive", /no puede indicar una unidad/u],
        ["d:a.clrs", "drive", /no puede indicar una unidad/u],
        ["//servidor/a.clrs", "network", /no puede empezar con «\/\/»/u],
        ["util.clrs", "prefix", /debe empezar con «\.\/», «\.\.\/» o «\/», por ejemplo «\.\/util\.clrs»/u],
        ["lib/util.clrs", "prefix", /debe empezar con/u],
        ["./util", "extension", /debe terminar en «\.clrs»/u],
        ["./util.CLRS", "extension", /debe terminar en «\.clrs»/u],
        ["./util.clrs ", "extension", /debe terminar en «\.clrs»/u],
        ["./carpeta/", "extension", /debe terminar en «\.clrs»/u]
    ];

    for (const [path, reason, message] of cases) {
        const error = semanticFailure(`incluir "${path}"\nescribir 1`);

        assert.ok(error instanceof SemanticError, path);
        assert.equal(error.code, "CLRS_INCLUDE_INVALID_PATH", path);
        assert.match(error.message, message, path);
        assert.deepEqual(error.diagnostics[0].data, {
            kind: "include-path",
            reason,
            path: path.replaceAll("\\\\", "\\\\")
        });
    }
});

test("el error de ruta se ubica en la cadena, no en la palabra incluir", () => {
    const error = semanticFailure("incluir \"util.clrs\"");

    assert.deepEqual(error.location, { startLine: 1, startColumn: 9, endLine: 1, endColumn: 19 });
});

test("cada ruta inválida de la cabecera se informa", () => {
    const error = semanticFailure("incluir \"a.clrs\"\nincluir \"./b.clrs\"\nincluir \"./c.txt\"");

    assert.equal(error.diagnostics.length, 2);
    assert.deepEqual(
        error.diagnostics.map(diagnostic => [diagnostic.data.reason, diagnostic.location.startLine]),
        [["prefix", 1], ["extension", 3]]
    );
});

test("el editor muestra los errores de cabecera y de ruta como diagnósticos", () => {
    const misplaced = analyze("escribir 1\nincluir \"./a.clrs\"").diagnostics;
    const invalid = analyze("incluir \"a.clrs\"\nescribir 1").diagnostics;

    assert.equal(misplaced[0].phase, "parser");
    assert.match(misplaced[0].message, /debe ir en la cabecera/u);
    assert.equal(misplaced[0].location.startLine, 2);
    assert.equal(invalid[0].code, "CLRS_INCLUDE_INVALID_PATH");
    assert.equal(invalid[0].location.startColumn, 9);
});

// Validador del AST -------------------------------------------------------------------

test("el validador exige que la cabecera solo contenga inclusiones con ruta de cadena", () => {
    const codes = ast => inspectAST(ast).diagnostics.map(diagnostic => diagnostic.code);
    const program = () => parseSource("incluir \"./a.clrs\"\nescribir 1").ast;

    assert.deepEqual(codes(program()), []);

    const notArray = program();
    notArray.includes = "./a.clrs";
    assert.ok(codes(notArray).length > 0);

    const wrongNode = program();
    wrongNode.includes = [wrongNode.statements[0]];
    assert.ok(codes(wrongNode).includes("CLRS_AST_UNEXPECTED_NODE"));

    const numericPath = program();
    numericPath.includes[0].path = parseSource("x = 1").ast.statements[0].right;
    assert.ok(codes(numericPath).includes("CLRS_AST_UNEXPECTED_NODE"));

    const asStatement = program();
    asStatement.statements.push(asStatement.includes[0]);
    assert.ok(codes(asStatement).includes("CLRS_AST_INVALID_STATEMENT"));

    const synthetic = program();
    delete synthetic.includes;
    assert.deepEqual(codes(synthetic), []);
});

// Los demás módulos ignoran la cabecera ------------------------------------------

test("el programa con cabecera se transpila y ejecuta igual que sin ella", () => {
    const withHeader = run([...HEADER, ...BODY].join("\n"));
    const withoutHeader = run(BODY.join("\n"));

    assert.equal(withHeader.status, 0, withHeader.stderr);
    assert.deepEqual(withHeader.stdout, ["2", "4", "6"]);
    assert.deepEqual(withHeader.stdout, withoutHeader.stdout);
    assert.doesNotMatch(
        new JavaScriptGenerator().generate(parseSource([...HEADER, ...BODY].join("\n")).ast).userCode,
        /util\.clrs|incluir/u
    );
});

test("la complejidad y el diagrama no cambian por la cabecera", () => {
    // Sobre el AST de un solo archivo: con cabecera, analyzeSource enlazaría
    // los archivos incluidos (bloque 5); aquí solo importa que se ignore.
    const cost = source => {
        const report = new ComplexityReportBuilder().build(
            new CompilationService().analyzeAST(parseSource(source).ast)
        );

        return report.functions.map(item => [
            item.name,
            item.status,
            item.worst.simplified?.text,
            item.worst.bounds?.upper?.notation,
            item.best.bounds?.lower?.notation
        ]);
    };
    const expected = cost(BODY.join("\n"));

    assert.deepEqual(expected, [
        ["Doble", "known", "TDoble(x) = c", "O(1)", "Ω(1)"],
        ...expected.slice(1)
    ]);
    assert.equal(expected.length, 2);
    assert.deepEqual(cost([...HEADER, ...BODY].join("\n")), expected);
    const nodes = diagramNodes(BODY.join("\n"));

    assert.ok(nodes.length >= 4, JSON.stringify(nodes));
    assert.deepEqual(diagramNodes([...HEADER, ...BODY].join("\n")), nodes);
});

// Editor ---------------------------------------------------------------------

test("el formateador deja la cabecera en el margen con un espacio antes de la ruta", () => {
    const source = "incluir   \"./util.clrs\"\nincluir \"../mat.clrs\"   // nota\n\nescribir  1\n";
    const formatted = new CLRSFormatter().format(source, {
        ast: parseSource(source).ast,
        tabSize: 4,
        insertSpaces: true
    });

    assert.equal(formatted, [
        "incluir \"./util.clrs\"",
        "incluir \"../mat.clrs\"  // nota",
        "",
        "escribir 1",
        ""
    ].join("\n"));
});

test("el autocompletado y el hover explican incluir", () => {
    const source = "incluir \"./util.clrs\"\nescribir 1";
    const service = new LanguageIntelligenceService();
    const snapshot = analyze(source);
    const keywords = service
        .getCompletions({ sourceCode: "inc", snapshot, position: { line: 1, column: 4 } })
        .filter(item => item.kind === "keyword")
        .map(item => item.label);
    const hover = service.getHover({ sourceCode: source, snapshot, position: { line: 1, column: 3 } });

    assert.ok(keywords.includes("incluir"));
    assert.equal(hover.signature, "incluir");
    assert.match(hover.documentation, /cabecera/u);
});

test("incluir no puede usarse como nuevo nombre al renombrar", () => {
    const source = "archivo = 2\nescribir archivo";

    assert.throws(
        () => new RenameService().planRename({
            snapshot: analyze(source),
            position: { line: 1, column: 1 },
            newName: "incluir"
        }),
        error => error.code === "CLRS_RENAME_RESERVED_IDENTIFIER"
    );
});

test("la gramática TextMate resalta incluir como palabra de importación", () => {
    const grammar = json("extension/syntaxes/clrs.tmLanguage.json");
    const rule = grammar.repository.keywords.patterns
        .find(item => item.name === "keyword.control.import.clrs");
    const pattern = new RegExp(rule.match, "u");

    assert.ok(pattern.test("incluir \"./a.clrs\""));
    assert.equal(pattern.test("incluirlo"), false);
});

test("el fragmento incluir produce una cabecera válida", () => {
    const snippet = json("extension/snippets/clrs-core.code-snippets").Incluir;
    const source = snippet.body.join("\n").replace(/\$\{1:([^}]*)\}/u, "$1");

    assert.equal(snippet.prefix, "incluir");
    assert.equal(source, "incluir \"./archivo.clrs\"");
    assert.doesNotThrow(() => new SemanticAnalyzer().analyze(parseSource(source).ast));
});
