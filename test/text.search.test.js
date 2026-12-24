import assert from "node:assert/strict";
import test from "node:test";

import { foldText, matchesSearch } from "../src/api/shared/text.js";

test("la búsqueda ignora mayúsculas y acentos y pide todas las palabras en cualquier orden", () => {
    const text = "OrdenarPorInserción(A, tamaño) lib/orden.clrs";

    for (const query of ["", "   ", "INSERCION", "orden insercion", "lib/ (a", "tamano", "inserción"]) {
        assert.equal(matchesSearch(text, query), true, query);
    }
    for (const query of ["mezcla", "insercion mezcla", "[a"]) {
        assert.equal(matchesSearch(text, query), false, query);
    }
    assert.equal(foldText("ÁRBOL Ñandú"), "arbol nandu");
});
