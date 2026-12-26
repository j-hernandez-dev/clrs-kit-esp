import test from "node:test";
import assert from "node:assert/strict";

import { buildStandardFunctions } from "../src/compiler/runtime/source/StandardFunctionsSource.js";
import {
    costSubstitution
} from "../src/complex/LibrarySubstitution.js";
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
    CLRS_STANDARD_LIBRARY,
    CLRS_STANDARD_LIBRARY_NAMES,
    CLRS_STANDARD_LIBRARY_HELP,
    GUI_FUNCTION_DEFINITIONS,
    StandardLibraryReturnType,
    StandardLibrarySymbolicEffect,
    getStandardLibraryContract,
    getStandardLibraryDefinition,
    getStandardLibraryHelp
} from "../src/api/shared/standard-library.js";
import {
    CLRS_STANDARD_SYMBOLS
} from "../src/semantic/StandardSymbols.js";

const N = Cost.symbol("n");

test("la fachada comparte metadatos estándar y GUI sin acoplarlos al runtime", () => {
    assert.equal(getStandardLibraryContract("Longitud"), getStandardLibraryDefinition("Longitud"));
    assert.equal(getStandardLibraryContract("Ventana"), GUI_FUNCTION_DEFINITIONS.Ventana);
    assert.equal(GUI_FUNCTION_DEFINITIONS.Ventana.requiresGui, true);
    assert.ok(Object.isFrozen(GUI_FUNCTION_DEFINITIONS.Ventana));
    assert.equal(getStandardLibraryContract("constructor"), null);
});

test("el catálogo comparte nombres, costos y funciones del runtime", () => {
    assert.deepEqual(
        CLRS_STANDARD_SYMBOLS,
        CLRS_STANDARD_LIBRARY_NAMES
    );
    assert.equal(
        Object.isFrozen(
            CLRS_STANDARD_LIBRARY
        ),
        true
    );

    const { source } = buildStandardFunctions();

    for (
        const name
        of CLRS_STANDARD_LIBRARY_NAMES
    ) {
        const definition =
            getStandardLibraryDefinition(
                name
            );

        assert.equal(
            Object.isFrozen(
                definition
            ),
            true
        );
        assert.ok(
            costSubstitution(name),
            `Falta el costo de ${name}.`
        );
        assert.match(
            source,
            new RegExp(
                `function\\s+${name}\\s*\\(`
            ),
            `Falta ${name} en el runtime.`
        );
        assert.ok(
            getStandardLibraryHelp(name),
            `Falta la ayuda de ${name}.`
        );
    }

    assert.deepEqual(
        Object.keys(CLRS_STANDARD_LIBRARY_HELP).filter(name => CLRS_STANDARD_LIBRARY_NAMES.includes(name)),
        CLRS_STANDARD_LIBRARY_NAMES
    );
    assert.equal(
        getStandardLibraryHelp("Longitud")
            .signature,
        "Longitud(estructura)"
    );
});

test("el catálogo declara efectos y tipos sin inferir funciones desconocidas", () => {
    assert.deepEqual(
        getStandardLibraryDefinition(
            "Piso"
        ).symbolicEffect,
        {
            kind:
                StandardLibrarySymbolicEffect
                    .ROUNDING,
            argument: 0,
            direction: "floor"
        }
    );
    assert.equal(
        getStandardLibraryDefinition(
            "Longitud"
        ).symbolicEffect.kind,
        StandardLibrarySymbolicEffect
            .SIZE
    );
    assert.equal(
        getStandardLibraryDefinition(
            "ANumero"
        ).returnType,
        StandardLibraryReturnType
            .NUMBER
    );
    assert.equal(
        getStandardLibraryDefinition(
            "DESCONOCIDA"
        ),
        null
    );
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
