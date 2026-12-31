import test from "node:test";
import assert from "node:assert/strict";

import {
    AsymptoticClassifier
} from "../src/complex/asymptotic/AsymptoticClassifier.js";
import {
    formatOrder
} from "../src/complex/asymptotic/AsymptoticOrder.js";
import {
    CostExpressionFactory as Cost
} from "../src/complex/algebra/CostExpressionFactory.js";
import {
    CLRS_STANDARD_LIBRARY, StandardLibraryCost, StandardLibraryReturnType, StandardLibrarySymbolicEffect
} from "../src/standard-library/StandardLibraryCatalog.js";
import { getStandardLibraryContract } from "../src/standard-library/StandardLibraryContracts.js";

const N = Cost.symbol("n");

test("cada función del catálogo tiene su costo, y las que no son de una biblioteca no están", () => {
    assert.ok(Object.isFrozen(CLRS_STANDARD_LIBRARY));
    for (const [name, definition] of Object.entries(CLRS_STANDARD_LIBRARY)) {
        assert.ok(Object.isFrozen(definition), name);
        assert.ok(Object.values(StandardLibraryCost).includes(definition.cost), name);
        assert.equal(getStandardLibraryContract(name), definition);
    }
    for (const name of ["constructor", "DESCONOCIDA", "Principal"]) { assert.equal(getStandardLibraryContract(name), null); }
});

test("el catálogo declara efectos y tipos", () => {
    assert.deepEqual(CLRS_STANDARD_LIBRARY.Piso.symbolicEffect, { kind: StandardLibrarySymbolicEffect.ROUNDING, argument: 0, direction: "floor" });
    assert.equal(CLRS_STANDARD_LIBRARY.Longitud.symbolicEffect.kind, StandardLibrarySymbolicEffect.SIZE);
    assert.equal(CLRS_STANDARD_LIBRARY.ANumero.returnType, StandardLibraryReturnType.NUMBER);
});

test("el clasificador consume transformaciones simbólicas declaradas", () => {
    const classifier =
        new AsymptoticClassifier();
    const cases = [
        [
            Cost.call(
                "Piso",
                [N]
            ),
            "O(n)"
        ],
        [
            Cost.call(
                "Absoluto",
                [N]
            ),
            "O(n)"
        ],
        [
            Cost.call(
                "Logaritmo2",
                [N]
            ),
            "O(log n)"
        ],
        [
            Cost.call(
                "RaizCuadrada",
                [N]
            ),
            "O(n^0.5)"
        ],
        [
            Cost.call(
                "Seno",
                [N]
            ),
            "O(1)"
        ]
    ];

    for (
        const [expression, notation]
        of cases
    ) {
        assert.equal(
            formatOrder(
                classifier.classify(
                    expression
                )
            ),
            notation
        );
    }
});
