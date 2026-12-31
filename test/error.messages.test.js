import assert from "node:assert/strict";
import test from "node:test";

import { ApplicationError } from "../src/errors/ApplicationError.js";
import { ComplexAnalysisError } from "../src/errors/ComplexAnalysisError.js";
import {
    formatDeveloperError, formatDiagnostic, formatLanguageError, formatLocation, getPublicMessage, shouldLogDeveloperError
} from "../src/errors/ErrorFormatter.js";

/** Cómo se dice un error: a la persona, y a quien desarrolla la extensión. */

const place = { startLine: 3, startColumn: 5, endLine: 3, endColumn: 9 };

test("un error de la persona dice qué pasó, dónde y sus detalles", () => {
    const error = new ApplicationError("No se pudo guardar.", {
        location: place, diagnostics: [{ message: "El disco está lleno." }, { message: "Revisa esta línea.", location: { startLine: 7 } }]
    });

    assert.equal(formatLanguageError(error), [
        "[Error de aplicación] No se pudo guardar.", "Línea 3, columna 5", "- El disco está lleno.", "- Revisa esta línea.", "  Línea 7"
    ].join("\n"));
    assert.equal(getPublicMessage(error), "No se pudo guardar.");
    assert.equal(shouldLogDeveloperError(error), false);
});

test("un error interno no enseña sus detalles, que van al registro con sus causas", () => {
    const error = new ComplexAnalysisError("Unsupported cost node.", null, { cause: new Error("Native failure"), diagnostics: [{ message: "node" }] });

    assert.equal(formatLanguageError(error), "[Error de análisis] Ocurrió un error interno durante el análisis de costo.");
    assert.match(formatDeveloperError(error), /^\[developer\]\[cost\]\[CLRS_COST_ANALYSIS_ERROR\]\nComplexAnalysisError: Unsupported cost node\.[^]*Caused by:\n[^]*Native failure/u);
    assert.equal(shouldLogDeveloperError(error), true);

    for (const unknown of [new TypeError("x is not a function"), null]) {
        assert.equal(formatLanguageError(unknown), "[Error interno] Ocurrió un error interno inesperado.");
        assert.equal(getPublicMessage(unknown), "Ocurrió un error interno inesperado.");
    }
});

test("un lugar sólo nombra su archivo si no es el principal", () => {
    const foreign = { ...place, sourceId: "/p/util.clrs" };

    assert.equal(formatLocation(place), "Línea 3, columna 5");
    assert.equal(formatLocation(foreign, { rootSourceId: "/p/util.clrs" }), "Línea 3, columna 5");
    assert.equal(formatLocation(foreign, { rootSourceId: "/p/main.clrs" }), "Archivo /p/util.clrs, línea 3, columna 5");
    assert.equal(formatLocation({ startLine: 2, sourceId: "/p/util.clrs" }, { sourceName: () => "util.clrs" }), "Archivo util.clrs, línea 2");
    assert.equal(formatDiagnostic({ message: "Falta algo.", location: place }), "Falta algo.\nLínea 3, columna 5");
    assert.equal(formatDiagnostic({ message: "No se puede dibujar.", location: null }), "No se puede dibujar.");
});
