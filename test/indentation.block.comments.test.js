import test from "node:test";
import assert from "node:assert/strict";

import { parseSource, tokenizeSource } from "../src/language/LanguageFrontend.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { IndentationError } from "../src/errors/FrontendErrors.js";

const CODE_AFTER_COMMENT =
    "Hay código después del cierre de un comentario de varias líneas. " +
    "Escríbelo en la línea siguiente: la sangría de esta línea empieza dentro del comentario.";

// El AST sin ubicaciones: los comentarios no deben cambiar la estructura.
function structure(source) {
    return JSON.parse(JSON.stringify(parseSource(source).ast, (key, value) =>
        key === "location" ? undefined : value));
}

function assertSameStructure(commented, plain) {
    assert.deepEqual(structure(commented.join("\n")), structure(plain.join("\n")));
}

function diagnose(lines) {
    return new LanguageDiagnosticsService().diagnose(lines.join("\n"));
}

test("las líneas interiores de un comentario no abren ni cierran bloques, sin importar su columna", () => {
    assertSameStructure([
        "SUMA(A[])",
        "    s = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        si A[i] > 0",
        "/* en la columna 1",
        "            más adentro que el bloque",
        "  y menos adentro */",
        "            s = s + A[i]",
        "        /*",
        "         * estilo con asteriscos",
        "         */",
        "    retornar s"
    ], [
        "SUMA(A[])",
        "    s = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        si A[i] > 0",
        "            s = s + A[i]",
        "    retornar s"
    ]);
});

test("los comentarios conservan si, sino, mientras y los cierres de bloque", () => {
    assertSameStructure([
        "F(n)",
        "    i = 0",
        "    mientras i < n",
        "        si i == 0",
        "            escribir 0",
        "    /* comentario entre el si y el sino,",
        "       con menos sangría que sus ramas */",
        "        sino",
        "            escribir i",
        "        i = i + 1",
        "/* comentario al final del archivo,",
        "   que no cierra los bloques por sí mismo */"
    ], [
        "F(n)",
        "    i = 0",
        "    mientras i < n",
        "        si i == 0",
        "            escribir 0",
        "        sino",
        "            escribir i",
        "        i = i + 1"
    ]);
});

test("un comentario de una sola línea al inicio no cambia la sangría de su línea", () => {
    assertSameStructure([
        "Principal()",
        "    /* nota */ escribir 1",
        "    para i = 1 hasta 3",
        "        /* a */ /* b */ escribir i"
    ], [
        "Principal()",
        "    escribir 1",
        "    para i = 1 hasta 3",
        "        escribir i"
    ]);
});

test("el código antes de abrir un comentario de varias líneas se admite", () => {
    assertSameStructure([
        "Principal()",
        "    x = 1 /* el comentario",
        "  sigue aquí */",
        "    escribir x"
    ], [
        "Principal()",
        "    x = 1",
        "    escribir x"
    ]);
});

test("una función vacía con su marcador sigue siendo válida junto a comentarios", () => {
    assertSameStructure([
        "/*",
        " * Pendiente de implementar.",
        " */",
        "PENDIENTE()",
        "    // Subproceso sin instrucciones",
        "/* comentario después */",
        "Principal()",
        "    PENDIENTE()"
    ], [
        "PENDIENTE()",
        "    // Subproceso sin instrucciones",
        "Principal()",
        "    PENDIENTE()"
    ]);
});

test("la marca de una función vacía va debajo de su encabezado, aunque ocupe varias líneas", () => {
    const structure = ["PENDIENTE(a, b)", "    // Subproceso sin instrucciones", "Principal()", "    PENDIENTE(1, 2)"];

    for (const header of [
        ["PENDIENTE(a,", "    b)"],
        ["PENDIENTE(a, // uno", "    b)  // dos"],
        ["PENDIENTE(a, b)  /* sigue", "  abajo */"],
        ["PENDIENTE(a, /* uno */", "    b", ")  /* sigue", "", "  abajo */"]
    ]) {
        assertSameStructure([...header, ...structure.slice(1)], structure);
    }

    // Una llamada no declara nada por lo que diga un comentario suelto.
    assert.equal(diagnose(["F()", "    escribir 1", "F()", "// Subproceso sin instrucciones"]).length, 0);
});

test("el código después del cierre de un comentario de varias líneas se rechaza", () => {
    const [diagnostic] = diagnose([
        "Principal()",
        "    /* primera línea",
        "       segunda */ escribir 1"
    ]);
    assert.deepEqual(diagnostic, {
        code: "CLRS_INDENTATION_ERROR",
        message: CODE_AFTER_COMMENT,
        phase: "indentation",
        severity: "error",
        location: { startLine: 3, startColumn: 19, endLine: 3, endColumn: 26 }
    });

    // También si el comentario empezó después de otro código.
    assert.equal(diagnose([
        "Principal()",
        "    x = 1 /* abre",
        "    cierra */ escribir x"
    ])[0].message, CODE_AFTER_COMMENT);

    // Y dentro de paréntesis: la regla es la misma en todo el programa.
    assert.throws(
        () => tokenizeSource("x = Maximo(1, /* a\n b */ 2)"),
        error => error instanceof IndentationError && error.diagnostics[0].message === CODE_AFTER_COMMENT
    );
});

test("tras el cierre sólo se admiten espacios y otros comentarios", () => {
    assertSameStructure([
        "Principal()",
        "    /* uno",
        "       dos */ /* tres */ // y una nota",
        "    escribir 1"
    ], [
        "Principal()",
        "    escribir 1"
    ]);
});
