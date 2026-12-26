import test from "node:test";
import assert from "node:assert/strict";

import {
    CostAnalysisVisitor
} from "../src/complex/CostAnalysisVisitor.js";
import {
    getUnknownComplexityDefinition,
    listUnknownComplexityDefinitions,
    UnknownComplexityCategory
} from "../src/complex/unknown/index.js";
import {
    parseSource
} from "../src/language/LanguageFrontend.js";

test("cataloga todas las causas de O(?) sin incluir errores de API", () => {
    const definitions =
        listUnknownComplexityDefinitions();
    const codes =
        new Set(
            definitions.map(
                definition =>
                    definition.code
            )
        );

    assert.equal(definitions.length, 51);
    assert.equal(codes.size, 51);
    assert.ok(codes.has("CLRS_ASYMPTOTIC_ROW_AGGREGATION_UNRESOLVED"));
    assert.equal(
        codes.has(
            "CLRS_INVALID_COST_EXPRESSION"
        ),
        false
    );
    assert.equal(
        codes.has(
            "CLRS_ITERATION_PROGRAM_REQUIRED"
        ),
        false
    );
    assert.equal(
        codes.has(
            "CLRS_SCENARIO_CALL_PROPAGATION_PENDING"
        ),
        false
    );
    assert.deepEqual(
        getUnknownComplexityDefinition(
            "CLRS_ITERATION_BOUND_MUTATED"
        ),
        {
            code:
                "CLRS_ITERATION_BOUND_MUTATED",
            phase: "iteration",
            category:
                UnknownComplexityCategory
                    .MUTATION_INVALIDATES_PROOF,
            recoverability:
                "extend-analyzer"
        }
    );
});

test("conserva la causa de iteración y la enlaza al O(?) derivado", () => {
    const report = analyze([
        "F(n)",
        "    i = 0",
        "    mientras i < n",
        "        i = i + 1",
        "        n = n + 1"
    ]);
    const functionNode =
        report.statementsCost[0];
    const loop =
        functionNode.instructions[1];
    const reasons =
        report
            .unknownComplexityAnalysis
            .get(loop);
    const primary = reasons.find(
        reason =>
            reason.code ===
                "CLRS_ITERATION_BOUND_MUTATED"
    );
    const derived = reasons.find(
        reason =>
            reason.code ===
                "CLRS_ASYMPTOTIC_UNKNOWN_COST" &&
            reason.scenario === "worst"
    );

    assert.equal(primary.scenario, "both");
    assert.deepEqual(
        derived.causes,
        ["CLRS_ITERATION_BOUND_MUTATED"]
    );
    assert.equal(
        Object.isFrozen(primary),
        true
    );
    assert.equal(
        report
            .unknownComplexityAnalysis
            .byCategory(
                UnknownComplexityCategory
                    .MUTATION_INVALIDATES_PROOF
            ).length,
        2
    );
});

function analyze(lines) {
    return new CostAnalysisVisitor()
        .costAnalysis(
            parseSource(
                lines.join("\n")
            ).ast
        );
}
