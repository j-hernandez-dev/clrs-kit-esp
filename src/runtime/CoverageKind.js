/** Qué se cuenta al medir la cobertura. Una decisión y un ciclo cuentan aparte cuándo se cumplen y cuándo no. */
export const CoverageKind = Object.freeze({
    STATEMENT: "statement",
    BRANCH: "branch",
    LOOP: "loop",
    FUNCTION: "function"
});
