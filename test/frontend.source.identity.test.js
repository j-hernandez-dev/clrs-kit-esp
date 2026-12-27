import test from "node:test";
import assert from "node:assert/strict";

import {
    buildASTFromTokens,
    parseSource,
    tokenizeSource,
    tryParseSource
} from "../src/language/LanguageFrontend.js";
import {
    formatLanguageError,
    formatLocation
} from "../src/api/shared/diagnostics.js";
import {
    FrontendInputError,
    IndentationError,
    LexicalError,
    ParserError
} from "../src/errors/FrontendErrors.js";
import { SemanticError } from "../src/errors/SemanticError.js";
import { formatTerminalError } from "../src/errors/ErrorFormatter.js";
import { LanguageAnalysis } from "../src/language/analysis/LanguageAnalysis.js";
import { createLanguageDiagnostics } from "../src/language/diagnostics/LanguageDiagnostic.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { SemanticCallGraph } from "../src/semantic/SemanticCallGraph.js";
import { SemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { validateAST } from "../src/ast/validation/ASTValidator.js";

const SOURCE = "/proyecto/util.clrs";

const PROGRAM = [
    "Doble(x)",
    "    retornar x * 2",
    "",
    "Principal()",
    "    total = 0",
    "    para i = 1 hasta 10 paso 2",
    "        si i > 4",
    "            total = total + Doble(i)",
    "        sino",
    "            total = total - 1",
    "    mientras total > 100",
    "        total = total - 10",
    "    escribir total"
].join("\n");

/** Todas las ubicaciones alcanzables desde un nodo del AST. */
function collectLocations(value, found = [], seen = new Set()) {
    if (value == null || typeof value !== "object" || seen.has(value)) {
        return found;
    }

    seen.add(value);

    if (Array.isArray(value)) {
        value.forEach(item => collectLocations(item, found, seen));
        return found;
    }

    for (const [key, child] of Object.entries(value)) {
        if (key === "location") {
            if (child != null) {
                found.push(child);
            }
            continue;
        }

        collectLocations(child, found, seen);
    }

    return found;
}

function stripSource(value) {
    return JSON.parse(
        JSON.stringify(value, (key, child) =>
            key === "sourceId" ? undefined : child
        )
    );
}

function parseError(source, options) {
    try {
        parseSource(source, options);
    } catch (error) {
        return error;
    }

    assert.fail("Se esperaba un error del frontend.");
}

test("sin identificador de archivo, ninguna ubicación lo incluye", () => {
    const { ast } = parseSource(PROGRAM);
    const locations = collectLocations(ast);

    assert.ok(locations.length > 40);
    assert.ok(
        locations.every(location => !("sourceId" in location))
    );
});

test("con identificador de archivo, cada ubicación del AST lo conserva", () => {
    const { ast } = parseSource(PROGRAM, { sourceId: SOURCE });
    const locations = collectLocations(ast);

    assert.ok(locations.length > 40);
    assert.ok(
        locations.every(location => location.sourceId === SOURCE)
    );
});

test("el identificador no cambia la forma del AST ni sus posiciones", () => {
    const plain = parseSource(PROGRAM).ast;
    const identified = parseSource(PROGRAM, { sourceId: SOURCE }).ast;

    assert.deepEqual(stripSource(identified), stripSource(plain));
});

test("buildASTFromTokens también acepta el identificador", () => {
    const tokens = tokenizeSource(PROGRAM, { sourceId: SOURCE });
    const { ast } = buildASTFromTokens(tokens, { sourceId: SOURCE });

    assert.equal(ast.statements[0].identifier.location.sourceId, SOURCE);
});

test("un identificador que no es cadena con contenido es un error de entrada", () => {
    for (const sourceId of ["", "   ", 7, {}, true]) {
        assert.throws(
            () => parseSource(PROGRAM, { sourceId }),
            error =>
                error instanceof FrontendInputError &&
                /identificador del archivo/u.test(error.message)
        );
    }

    const result = tryParseSource(PROGRAM, { sourceId: "" });

    assert.equal(result.ok, false);
    assert.ok(result.errors[0] instanceof FrontendInputError);
    assert.equal(result.errors[0].sourceId, null);
});

test("un error léxico conserva el archivo en el error y su ubicación", () => {
    const error = parseError("x = 1 $ 2", { sourceId: SOURCE });

    assert.ok(error instanceof LexicalError);
    assert.equal(error.sourceId, SOURCE);
    assert.equal(error.location.sourceId, SOURCE);
    assert.equal(error.toJSON().sourceId, SOURCE);
});

test("un error de indentación conserva el archivo", () => {
    const error = parseError(
        "Principal()\n    x = 1\n  y = 2",
        { sourceId: SOURCE }
    );

    assert.ok(error instanceof IndentationError);
    assert.equal(error.sourceId, SOURCE);
    assert.equal(error.location?.sourceId, SOURCE);
});

test("un error sintáctico conserva el archivo en todos sus diagnósticos", () => {
    const error = parseError(
        "si x >\n    escribir x\nmientras\n    y = 1",
        { sourceId: SOURCE }
    );

    assert.ok(error instanceof ParserError);
    assert.equal(error.sourceId, SOURCE);
    assert.equal(error.location.sourceId, SOURCE);
    assert.ok(error.diagnostics.length > 0);
    assert.ok(
        error.diagnostics.every(
            diagnostic =>
                diagnostic.location == null ||
                diagnostic.location.sourceId === SOURCE
        )
    );
});

test("sin identificador, los errores del frontend no lo exponen", () => {
    const error = parseError("x = 1 $ 2");

    assert.equal(error.sourceId, null);
    assert.equal("sourceId" in error.location, false);
    assert.equal("sourceId" in error.toJSON(), false);
});

test("tryParseSource devuelve el error con su archivo", () => {
    const result = tryParseSource("x = 1 $ 2", { sourceId: SOURCE });

    assert.equal(result.ok, false);
    assert.equal(result.errors[0].sourceId, SOURCE);
    assert.equal(result.errors[0].location.sourceId, SOURCE);
});

test("los errores semánticos heredan el archivo de los nodos", () => {
    const { ast } = parseSource(
        "Principal()\n    escribir faltante",
        { sourceId: SOURCE }
    );

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error =>
            error instanceof SemanticError &&
            error.sourceId === SOURCE &&
            error.location.sourceId === SOURCE &&
            error.toJSON().sourceId === SOURCE
    );
});

test("un agregado semántico conserva el archivo de cada diagnóstico", () => {
    const { ast } = parseSource(
        "Principal()\n    escribir a\n    escribir b",
        { sourceId: SOURCE }
    );

    try {
        new SemanticAnalyzer().analyze(ast);
        assert.fail("Se esperaban errores semánticos.");
    } catch (error) {
        assert.ok(error instanceof SemanticError);
        assert.equal(error.diagnostics.length, 2);
        assert.ok(
            error.diagnostics.every(
                diagnostic => diagnostic.location.sourceId === SOURCE
            )
        );

        const diagnostics = createLanguageDiagnostics(error);

        assert.ok(
            diagnostics.every(
                diagnostic => diagnostic.location.sourceId === SOURCE
            )
        );
    }
});

test("los diagnósticos normalizados no agregan archivo si no lo hay", () => {
    const error = parseError("x = 1 $ 2");
    const [diagnostic] = createLanguageDiagnostics(error);

    assert.equal("sourceId" in diagnostic.location, false);
});

test("el índice de navegación y el grafo de llamadas conservan el archivo", () => {
    const { ast } = parseSource(PROGRAM, { sourceId: SOURCE });
    const semanticModel = new SemanticAnalyzer().analyze(ast);
    const navigation = new SemanticNavigationIndex(semanticModel);

    assert.ok(navigation.documentSymbols.length > 0);
    assert.ok(
        collectLocations(navigation.documentSymbols)
            .every(location => location.sourceId === SOURCE)
    );
    assert.ok(
        navigation.occurrences.every(
            occurrence => occurrence.location.sourceId === SOURCE
        )
    );

    const graph = new SemanticCallGraph({ ast, semanticModel });
    const doble = graph.getVertex("Doble");

    assert.equal(doble.location.sourceId, SOURCE);
    assert.equal(doble.selectionLocation.sourceId, SOURCE);
    assert.ok(graph.edges.length > 0);
    assert.ok(
        collectLocations(graph.edges)
            .every(location => location.sourceId === SOURCE)
    );
});

test("el validador rechaza un identificador de archivo inválido en una ubicación", () => {
    const { ast } = parseSource("x = 1");

    ast.statements[0].location.sourceId = "";

    assert.throws(
        () => validateAST(ast),
        error =>
            error.diagnostics.some(
                diagnostic => diagnostic.code === "CLRS_AST_INVALID_LOCATION"
            )
    );
});

test("LanguageAnalysis.parse transmite el identificador", () => {
    const { ast } = new LanguageAnalysis().parse("x = 1", { sourceId: SOURCE });

    assert.equal(ast.statements[0].location.sourceId, SOURCE);
});

test("formatLocation solo nombra el archivo cuando no es el principal", () => {
    const local = { startLine: 3, startColumn: 5, endLine: 3, endColumn: 9 };
    const foreign = { ...local, sourceId: SOURCE };

    assert.equal(formatLocation(local), "Línea 3, columna 5");
    assert.equal(
        formatLocation(foreign, { rootSourceId: SOURCE }),
        "Línea 3, columna 5"
    );
    assert.equal(
        formatLocation(foreign, { rootSourceId: "/proyecto/main.clrs" }),
        `Archivo ${SOURCE}, línea 3, columna 5`
    );
    assert.equal(
        formatLocation(foreign, {
            rootSourceId: "/proyecto/main.clrs",
            sourceName: () => "util.clrs"
        }),
        "Archivo util.clrs, línea 3, columna 5"
    );
    assert.equal(
        formatLocation(
            { startLine: 2, sourceId: SOURCE },
            { sourceName: () => "util.clrs" }
        ),
        "Archivo util.clrs, línea 2"
    );
});

test("los formateadores de errores nombran el archivo ajeno", () => {
    const error = parseError("x = 1 $ 2", { sourceId: SOURCE });
    const options = {
        rootSourceId: "/proyecto/main.clrs",
        sourceName: () => "util.clrs"
    };

    assert.match(
        formatLanguageError(error, null, options),
        /Archivo util\.clrs, línea 1, columna 7/u
    );
    assert.match(
        formatLanguageError(error, null, { rootSourceId: SOURCE }),
        /\nLínea 1, columna 7/u
    );

    const terminal = formatTerminalError(error, {
        ...options,
        terminalUI: {
            header: () => "",
            activity: value => value,
            error: value => value,
            secondary: value => value,
            separator: () => "",
            status: value => value
        }
    });

    assert.match(terminal, /Archivo util\.clrs, línea 1, columna 7/u);
});

test("sin identificador, el texto de los errores no cambia", () => {
    const error = parseError("x = 1 $ 2");

    assert.match(
        formatLanguageError(error),
        /\nLínea 1, columna 7/u
    );
    assert.doesNotMatch(formatLanguageError(error), /Archivo/u);
});
