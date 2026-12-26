import { ComplexityCoverageOutcome } from "../support/ComplexityCoverage.js";

const Outcome = ComplexityCoverageOutcome;

/**
 * Un programa por cada forma en que puede terminar un análisis: orden demostrado,
 * cota, condición, no terminación, error semántico y cada causa de «no
 * determinado».
 *
 * `expectedCodes`: causas que debe nombrar el informe.
 */
export const complexityOutcomes = Object.freeze([
    outcomeCase({
        id: "constant-cost",
        name: "costo constante",
        source: `
CONSTANTE()
    escribir 1`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(1)"
    }),
    outcomeCase({
        id: "linear-loop",
        name: "ciclo lineal",
        source: `
LINEAL(n)
    para i = 0 hasta n - 1
        escribir i`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(n)"
    }),
    outcomeCase({
        id: "nested-logarithmic-loop",
        name: "ciclo anidado n log n",
        source: `
N_LOG_N(A)
    n = Longitud(A)
    para i = 0 hasta n - 1
        j = n
        mientras j > 1
            escribir A[i]
            j = Piso(j / 2)`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(n log n)"
    }),
    outcomeCase({
        id: "user-function-symbolic-update",
        name: "actualización mediante función de usuario",
        source: `
MITAD(x)
    retornar Piso(x / 2)
REDUCE(n)
    i = n
    mientras i > 1
        i = MITAD(i)`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(log n)"
    }),
    outcomeCase({
        id: "master-recurrence",
        name: "recurrencia divide y vencerás",
        source: `
DIVIDE(n)
    si n > 1
        retornar DIVIDE(Piso(n / 2)) + DIVIDE(Piso(n / 2))
    retornar 0`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(n)"
    }),
    outcomeCase({
        id: "mixed-scc-upper-bound",
        name: "sistema recursivo con cota superior",
        source: `
PRIMERA(n)
    si n > 1
        retornar SEGUNDA(n - 1) + SEGUNDA(Piso(n / 2))
    retornar 0
SEGUNDA(q)
    si q > 1
        retornar PRIMERA(q - 1)
    retornar 0`,
        expectedOutcome: Outcome.UPPER_BOUND,
        expectedNotation: "O(1.414214^n)"
    }),
    outcomeCase({
        id: "proven-non-termination",
        name: "ciclo infinito demostrado",
        source: `
INFINITO()
    mientras VERDAD
        escribir 1`,
        expectedOutcome: Outcome.NON_TERMINATING,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_UNKNOWN_COST",
            "CLRS_ITERATION_NON_TERMINATING"
        ]
    }),
    outcomeCase({
        id: "recurrence-without-base",
        name: "recurrencia sin caso base alcanzable",
        source: `
SIN_BASE(n)
    retornar SIN_BASE(n - 1)`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            "CLRS_RECURRENCE_BASE_CASE_UNPROVEN"
        ]
    }),
    outcomeCase({
        id: "recurrence-unrelated-guard",
        name: "guarda recursiva ajena a la medida",
        source: `
GUARDA_AJENA(n, activo)
    si activo > 0
        retornar GUARDA_AJENA(n - 1, activo)
    retornar 0`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            "CLRS_RECURRENCE_GUARD_UNRELATED"
        ]
    }),
    outcomeCase({
        id: "recurrence-without-measure",
        name: "recurrencia sin medida bien fundada",
        source: `
SIN_MEDIDA(n, m)
    si n > 1
        retornar SIN_MEDIDA(m, n)
    retornar 0`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            "CLRS_RECURRENCE_MEASURE_UNPROVEN"
        ]
    }),
    outcomeCase({
        id: "local-symbol-without-postcondition",
        name: "símbolo local sin postcondición demostrada",
        source: `
DOS_FASES(n)
    i = 1
    mientras i < n
        i = i * 2
    mientras i > 1
        i = i - 1`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(n)"
    }),
    outcomeCase({
        id: "floor-division-to-zero",
        name: "división entera hasta cero",
        source: `
CONTAR_DIGITOS(n)
    c = 0
    mientras n > 0
        n = Piso(n / 10)
        c = c + 1
    retornar c`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(log n)"
    }),
    outcomeCase({
        id: "rounded-fixed-point",
        name: "punto fijo de Redondear dentro de la guarda",
        source: `
MITADES(n)
    i = n
    mientras i > 0
        i = Redondear(i / 2)`,
        expectedOutcome: Outcome.NON_TERMINATING,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_UNKNOWN_COST",
            "CLRS_ITERATION_NON_TERMINATING"
        ]
    }),
    outcomeCase({
        id: "floor-recursion-equality-base",
        name: "recursión con Piso y caso base exacto en cero",
        source: `
TERCIOS(n)
    si n == 0
        retornar 0
    retornar TERCIOS(Piso(n / 3)) + 1`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(log n)"
    }),
    outcomeCase({
        id: "partial-row-traversal",
        name: "recorrido que excluye la última fila de una matriz irregular",
        source: `
PREFIJO(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 2
        para j = 0 hasta Longitud(M[i]) - 1
            s = s + M[i][j]
    retornar s`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_ROW_AGGREGATION_UNRESOLVED"
        ]
    }),
    outcomeCase({
        id: "array-element-initializer",
        name: "valor inicial no representable",
        source: `
RECORRE(n, A)
    para i = A[0] hasta n
        escribir i`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ITERATION_VALUE_UNRESOLVED",
            "CLRS_ASYMPTOTIC_UNKNOWN_COST"
        ]
    }),
    outcomeCase({
        id: "mutable-loop-bound",
        name: "límite mutable",
        source: `
LIMITE_MUTABLE(n)
    i = 0
    mientras i < n
        i = i + 1
        n = n + 1`,
        expectedOutcome: Outcome.CONDITIONAL,
        expectedCodes: [
            "CLRS_ITERATION_BOUND_MUTATED",
            "CLRS_ASYMPTOTIC_UNKNOWN_COST"
        ]
    }),
    outcomeCase({
        id: "divergent-loop-direction",
        name: "dirección no terminante",
        source: `
DIRECCION(n)
    i = 0
    mientras i < n
        i = i - 1`,
        expectedOutcome: Outcome.CONDITIONAL,
        expectedCodes: [
            "CLRS_ITERATION_DIRECTION_MISMATCH",
            "CLRS_ASYMPTOTIC_UNKNOWN_COST"
        ]
    }),
    outcomeCase({
        id: "recursive-call-without-reduction",
        name: "recurrencia sin reducción",
        source: `
SIN_REDUCCION(n)
    retornar SIN_REDUCCION(n)`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_RECURRENCE_BASE_CASE_UNPROVEN",
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED"
        ]
    }),
    outcomeCase({
        id: "mixed-recursive-reduction",
        name: "reducción recursiva mixta",
        source: `
MIXTA(n)
    si n > 1
        MIXTA(n - 1)
        MIXTA(n / 2)`,
        expectedOutcome: Outcome.UPPER_BOUND,
        expectedNotation: "O(2^n)"
    }),
    outcomeCase({
        id: "mutual-recursion-without-base-case",
        name: "recursión mutua",
        source: `
A(n)
    retornar B(n - 1)
B(n)
    retornar A(n - 1)`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_CALL_GRAPH_BASE_CASE_UNPROVEN",
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED"
        ]
    }),
    outcomeCase({
        id: "unresolved-call-is-semantic-error",
        name: "función de costo ausente",
        source: `
USA(n)
    NO_EXISTE(n)`,
        expectedOutcome: Outcome.SEMANTIC_ERROR,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_CALL_UNRESOLVED"
        ]
    }),
    outcomeCase({
        id: "missing-function-argument",
        name: "argumento requerido ausente",
        source: `
RECORRE(n)
    para i = 0 hasta n - 1
        escribir i
USA()
    RECORRE()`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_CALL_ARGUMENT_MISSING"
        ]
    }),
    outcomeCase({
        id: "harmonic-bound-index",
        name: "sumatoria armónica con índice ligado",
        source: `
ARMONICA(n)
    para i = 1 hasta n
        para j = 1 hasta n / i
            escribir j`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(n log n)"
    }),
    outcomeCase({
        id: "quadratic-guard-linear-update",
        name: "guardia cuadrática con actualización lineal",
        source: `
RAIZ_LINEAL(n)
    i = 0
    mientras i * i < n
        i = i + 1`,
        expectedOutcome: Outcome.EXACT
    }),
    outcomeCase({
        id: "binary-search-interval",
        name: "búsqueda binaria por intervalo",
        source: `
BUSCA(A, x)
    p = 0
    r = Longitud(A) - 1
    mientras p <= r
        q = Piso((p + r) / 2)
        si A[q] < x
            p = q + 1
        sino
            r = q - 1`,
        expectedOutcome: Outcome.EXACT
    }),
    outcomeCase({
        id: "nonlinear-self-update",
        name: "actualización no lineal i = i²",
        source: `
POTENCIAS(n)
    i = 2
    mientras i < n
        i = i ^ 2`,
        expectedOutcome: Outcome.EXACT
    }),
    outcomeCase({
        id: "euclidean-remainder-loop",
        name: "ciclo euclidiano mediante residuo",
        source: `
MCD(a, b)
    mientras b != 0
        r = a % b
        a = b
        b = r`,
        expectedOutcome: Outcome.EXACT
    }),
    outcomeCase({
        id: "square-root-recurrence",
        name: "recurrencia con raíz cuadrada",
        source: `
RAIZ_RECURSIVA(n)
    si n > 1
        retornar RAIZ_RECURSIVA(RaizCuadrada(n))
    retornar 0`,
        expectedOutcome: Outcome.EXACT,
        expectedNotation: "O(log log n)"
    }),
    outcomeCase({
        id: "variable-mixed-recurrence",
        name: "recurrencia mixta con ramificación variable",
        source: `
VARIABLE_MIXTA(n)
    si n > 1
        para i = 1 hasta n
            VARIABLE_MIXTA(n - 1)
        VARIABLE_MIXTA(Piso(n / 2))
    retornar 0`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            "CLRS_RECURRENCE_MIXED_REDUCTION"
        ]
    }),
    outcomeCase({
        id: "real-division-limit-unreachable",
        name: "división real que nunca alcanza cero",
        source: `
LIMITE_CERO(n)
    i = n
    mientras i > 0
        i = i / 2`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_UNKNOWN_COST",
            "CLRS_ITERATION_LIMIT_UNREACHABLE"
        ]
    }),
    outcomeCase({
        id: "equality-base-skipped",
        name: "caso base exacto que la división puede saltar",
        source: `
TRES(n)
    si n == 3
        retornar 0
    retornar TRES(Piso(n / 2))`,
        expectedOutcome: Outcome.UNKNOWN,
        expectedCodes: [
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            "CLRS_RECURRENCE_BASE_LATTICE_UNPROVEN"
        ]
    })
]);

function outcomeCase({ source, functionName = null, expectedCodes = [], ...entry }) {
    const program = source.trim();

    return Object.freeze({
        ...entry,
        source: program,
        functionName: functionName ??
            program.split("\n").findLast(line => /^\w+\s*\(/u.test(line))?.match(/^\w+/u)[0] ?? null,
        expectedCodes: Object.freeze([...expectedCodes])
    });
}
