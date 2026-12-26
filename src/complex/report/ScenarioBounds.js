import {
    formatOrder,
    orderDominates,
    asymptoticOrderVariables
} from "../asymptotic/AsymptoticOrder.js";
import {
    ComplexityResultKind,
    presentComplexityResult
} from "./ComplexityResultPresentation.js";
import { StandardFunctionName as S, lengthSymbol } from "../../standard-library/LibraryNames.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { InternalCall } from "../algebra/InternalCall.js";

// Los alias los asigna el normalizador de cada función: n o m pueden
// estar reservados y celdas(M) no representa el número de columnas.
export function describeStructuralSizes(node) {
    const sizes = node?.structuralSizes ?? [];
    const matrices = new Set(sizes.filter(({ expression }) =>
        expression.name === InternalCall.CELL_COUNT || expression.name === InternalCall.ROW_WIDTH
    ).map(({ expression }) => expression.args[0].name));
    const lines = [];
    for (const { alias, expression } of sizes) {
        const [data, index] = expression.args;
        if (data?.kind !== "symbol") continue;
        if (!matrices.has(data.name)) {
            // En recurrencias n puede designar otra medida de descenso.
            if (expression.name === S.LENGTH && !node.functionCostSummary?.directRecursion?.worst &&
                !node.functionCallComponent?.mutual) {
                lines.push(alias + " = " + lengthSymbol(data.name));
            }
            continue;
        }
        if (expression.name === S.LENGTH) lines.push(alias + " = cantidad de filas de " + data.name);
        if (expression.name === InternalCall.CELL_COUNT) lines.push(index
            ? alias + " = total de posiciones del nivel " + index.value + " de " + data.name
            : alias + " = total de celdas de " + data.name);
        if (expression.name === InternalCall.ROW_WIDTH) lines.push(alias + " = longitud de " + data.name + "[" + index.value + "]");
    }
    return lines.length ? ["Medidas: " + lines.join("; ") + "."] : [];
}

/**
 * Cotas de cada escenario de una función, tal como se comunican.
 *
 * Es la única fuente de la conclusión que muestran el informe y el costo en
 * línea, para que nunca discrepen. Por escenario conserva:
 *
 * - la afirmación (Θ, O, Ω o no determinado) con sus condiciones;
 * - la mejor cota verdadera disponible cuando no hay Θ: el mejor caso nunca
 *   cuesta más que el peor (su O sirve de techo) y el peor nunca menos que el
 *   mejor (su Ω sirve de piso). Quicksort: mejor caso entre Ω(n log n) y
 *   O(n²);
 * - la entrada testigo que realiza el escenario y la regla que decidió la
 *   cota.
 */
export function describeScenarioBounds(node) {
    const analysis = node?.scenarioAsymptoticAnalysis;

    if (analysis == null) {
        return null;
    }

    const scenario = node.scenarioCost;
    const best = scenarioClaim({
        analysis: analysis.best ?? node.asymptoticAnalysis,
        confidence:
            analysis.confidence?.best ??
            scenario?.confidence?.best ??
            "unknown",
        recurrence: node.bestRecurrenceAnalysis ?? null
    });
    const worst = scenarioClaim({
        analysis: analysis.worst ?? node.asymptoticAnalysis,
        confidence:
            analysis.confidence?.worst ??
            scenario?.confidence?.worst ??
            "unknown",
        // Encerrado por el mejor caso, no depende de lo que diera su recurrencia.
        recurrence: analysis.rules?.worst === "enclosure" ? null : node.recurrenceAnalysis ?? null
    });
    // Lo que cuesta como mínimo toda ejecución vale para los dos casos.
    const floor = analysis.floor?.order?.known === true && !isConstant(analysis.floor.order)
        ? {
            order: analysis.floor.order,
            conditions: analysis.floor.assumptions ?? [],
            from: null
        }
        : null;
    const recursive = Boolean(
        node.functionCostSummary?.directRecursion?.worst ||
        node.functionCallComponent?.mutual
    );
    const measure = recursive && !node.recurrenceScenarioProfile?.enumeration
        ? measureLabel(
            node.recurrenceAnalysis?.measure ??
            node.bestRecurrenceAnalysis?.measure ??
            null,
            withoutInternalMark(node.measureName ?? MEASURE_NAME)
        )
        : null;
    const measureName = node.measureName ?? MEASURE_NAME;

    return Object.freeze({
        best: finishScenario({
            name: "best",
            own: best,
            other: worst,
            witness: analysis.witnesses?.best ?? null,
            rule: analysis.rules?.best ?? null,
            floor,
            recursive,
            measure,
            measureName
        }),
        worst: finishScenario({
            name: "worst",
            own: worst,
            other: best,
            witness: analysis.witnesses?.worst ?? null,
            rule: analysis.rules?.worst ?? null,
            floor,
            recursive,
            measure,
            measureName
        })
    });
}

/**
 * En una recursión, `n` nombra su medida: lo que falta de un arreglo
 * (`Longitud(A) - i`), un intervalo (`r - p + 1`), un índice que crece
 * (`(n + 1)/(i + 1)`) o un parámetro con otro nombre. Sin esta aclaración,
 * `Θ(n)` se leería como la longitud del arreglo. Devuelve `null` si la
 * medida ya se llama como se muestra (`name`).
 */
function measureLabel(measure, name = "n") {
    if (measure == null) {
        return null;
    }

    let label = null;

    switch (measure.kind) {
        case "parameter":
            label = measure.parameter ?? null;
            break;
        case "interval":
            label = `${measure.upper} - ${measure.lower} + 1`;
            break;
        case "length":
            label = `${lengthSymbol(measure.array)} - ${measure.index}`;
            break;
        case "growth": {
            const bound = measure.boundArray == null
                ? measure.bound
                : lengthSymbol(measure.boundArray);

            label = `(${bound} + 1)/(${measure.index} + 1)`;
            break;
        }
        default:
            label = affineLabel(measure.affine);
    }

    return label == null || withoutInternalMark(label) === name ? null : label;
}

function affineLabel(affine) {
    if (affine?.coefficients == null) {
        return null;
    }

    const terms = Object.entries(affine.coefficients)
        .filter(([, value]) => value !== 0)
        .map(([name, value], index) => {
            const magnitude = Math.abs(value) === 1 ? name : `${Math.abs(value)}${name}`;

            return index === 0
                ? (value < 0 ? `-${magnitude}` : magnitude)
                : (value < 0 ? `- ${magnitude}` : `+ ${magnitude}`);
        });

    if (terms.length === 0) {
        return null;
    }

    const constant = affine.constant ?? 0;

    if (constant !== 0) {
        terms.push(constant < 0 ? `- ${Math.abs(constant)}` : `+ ${constant}`);
    }

    return terms.join(" ");
}

/**
 * Texto breve de las dos conclusiones: `Θ(1) │ Θ(log n)`, o una sola si
 * coinciden. Lo usa el costo en línea de la cabecera de la función.
 */
export function formatScenarioBoundsInline(bounds, unknownCode = null) {
    if (bounds == null) {
        return null;
    }

    const best = inlineClaim(bounds.best, unknownCode);
    const worst = inlineClaim(bounds.worst, unknownCode);

    return best === worst
        ? best
        : `${best} │ ${worst}`;
}

const RULE_LABELS = Object.freeze({
    "witness-bounds":
        "una entrada testigo alcanza la cota y toda ejecución la respeta",
    "prime-multiples":
        "marcado de múltiplos y suma de recíprocos de primos (Mertens)",
    "amortized-work":
        "costo acumulado demostrado para la secuencia completa de operaciones",
    "input-independent":
        "el costo no depende de los valores de la entrada",
    "universal-lower":
        "cota inferior de toda ejecución",
    "witness-recurrence":
        "recurrencia con una entrada testigo",
    "variable-split":
        "pivote libre: reparto equilibrado y reparto más desigual",
    "capped-by-worst":
        "el mejor caso no supera al peor",
    "callee-bound":
        "la hereda de una función que llama, de la que sólo se conoce una cota",
    constant:
        "costo constante",
    enclosure:
        "el peor caso no es menor que el mejor caso demostrado",
    structural:
        "conteo de iteraciones y sumatorias del código",
    "recurrence:master-theorem":
        "teorema maestro",
    "recurrence:akra-bazzi":
        "teorema de Akra–Bazzi",
    "recurrence:substitution":
        "sustitución (suma de los costos de cada nivel)",
    "recurrence:characteristic-root":
        "raíz característica de una recurrencia lineal",
    "recurrence:joint-descent":
        "descenso conjunto hasta agotar una o todas las medidas",
    "recurrence:bounded-steps":
        "una rama por nivel con saltos aditivos acotados",
    "recurrence:bounded-ratios":
        "una rama por nivel con contracciones geométricas acotadas",
    "recurrence:stable-selector":
        "un selector invariable permite repetir cada recorrido extremo",
    "recurrence:periodic-descent":
        "la paridad obliga a dividir al menos una vez cada dos niveles",
    "mixed-envelope":
        "la reducción más rápida acota por debajo todas las ramas",
    "recurrence:mixed-envelope":
        "la reducción más lenta acota por arriba todas las ramas",
    "recurrence:conserved-split":
        "conservación del tamaño con trabajo constante por nodo",
    "recurrence:lame":
        "teorema de Lamé (reducción euclidiana)",
    "recurrence:variable-split":
        "pivote libre: reparto más desigual",
    "recurrence:power-reduction":
        "reducción por potencias (n → √n)",
    "recurrence:base-case":
        "caso base",
    "recurrence:branch-combination":
        "combinación de ramas recursivas",
    "recurrence:enumeration-tree":
        "conteo de hojas y trabajo por resultado en un árbol de búsqueda completo",
    "recurrence:factorial-product":
        "producto factorial",
    "recurrence:generalized-factorial-product":
        "producto factorial generalizado",
    "recurrence:quasi-polynomial-product":
        "producto cuasipolinomial",
    "recurrence:mixed-reduction-upper-bound":
        "mayoración de reducciones mixtas",
    "recurrence:soundness-firewall":
        "no se demostró que la medida decrezca",
    "recurrence:size-change-termination":
        "terminación por cambio de tamaño"
});

export function ruleLabel(code) {
    if (code == null) {
        return null;
    }

    if (Object.hasOwn(RULE_LABELS, code)) {
        return RULE_LABELS[code];
    }

    return code.startsWith("recurrence:scc-")
        ? "sistema de recurrencias mutuas"
        : code.startsWith("recurrence:")
            ? `recurrencia (${code.slice("recurrence:".length)})`
            : code;
}

/**
 * La conclusión de un escenario: la misma regla que usaba el informe para
 * decidir entre Θ, O y Ω.
 */
function scenarioClaim({ analysis, confidence, recurrence }) {
    const recurrenceBound =
        recurrence == null
            ? null
            : recurrence.boundKind ?? "tight";
    const effectiveConfidence =
        recurrenceBound === "upper"
            ? "upper-bound"
            : analysis?.boundKind === "upper"
                ? "upper-bound"
                : analysis?.boundKind === "lower"
                    ? "lower-bound"
                    : confidence;
    const presented = presentComplexityResult({
        analysis,
        confidence: effectiveConfidence,
        boundKind:
            recurrenceBound ??
            analysis?.boundKind ??
            null
    });

    return {
        analysis,
        presented,
        confidence: effectiveConfidence,
        order:
            analysis?.order?.known === true
                ? analysis.order
                : null,
        conditions: Object.freeze([
            ...new Set(analysis?.assumptions ?? [])
        ])
    };
}

// El mínimo y el máximo tienen obligaciones de prueba opuestas. No se
// atribuye una entrada concreta si no hay un testigo certificado.
function explainScenario(name, claim, witness) {
    const best = name === "best";
    let text;
    switch (claim.kind) {
        case ComplexityResultKind.TIGHT:
            text = best
                ? "El costo mínimo crece a este ritmo: coinciden sus cotas inferior y superior."
                : "El costo máximo crece a este ritmo: coinciden sus cotas inferior y superior.";
            if (witness != null) text += " La entrada testigo alcanza ese orden.";
            break;
        case ComplexityResultKind.UPPER_BOUND:
            text = best
                ? "El costo mínimo no supera este orden. Falta descartar entradas asintóticamente más baratas."
                : "El costo de cualquier entrada queda acotado por este orden. Falta demostrar que se alcanza.";
            break;
        case ComplexityResultKind.LOWER_BOUND:
            text = best
                ? "Toda entrada requiere al menos este orden de trabajo. Falta demostrar que el mínimo no crece más rápido."
                : "El costo máximo crece al menos a este ritmo. Falta un límite superior del mismo orden.";
            break;
        default:
            return claim;
    }
    const summary = claim.conditional ? "Bajo las condiciones indicadas: " + text : text;
    return Object.freeze({ ...claim, summary });
}

function finishScenario({
    name,
    own,
    other,
    witness,
    rule,
    floor = null,
    recursive,
    measure = null,
    measureName = MEASURE_NAME
}) {
    const presented = explainScenario(name, own.presented, witness);
    const kind = presented.kind;
    let lower = sideOf(own, "lower");
    let upper = sideOf(own, "upper");

    if (name === "best") {
        // El mejor caso nunca cuesta más que el peor.
        const ceiling = sideOf(other, "upper");

        if (
            ceiling != null &&
            (
                upper == null ||
                strictlyBelow(ceiling.order, upper.order)
            )
        ) {
            upper = { ...ceiling, from: "worst" };
        }
    } else {
        // El peor caso nunca cuesta menos que el mejor; un piso constante no
        // dice nada.
        const cheapest = sideOf(other, "lower");

        if (
            cheapest != null &&
            !isConstant(cheapest.order) &&
            (
                lower == null ||
                strictlyBelow(lower.order, cheapest.order)
            )
        ) {
            lower = { ...cheapest, from: "best" };
        }
    }

    if (
        floor != null &&
        (
            lower == null ||
            strictlyBelow(lower.order, floor.order)
        )
    ) {
        lower = floor;
    }

    const tight = kind === ComplexityResultKind.TIGHT;
    // Un resultado sin determinar no tiene regla que lo decidiera.
    const ruleCode = kind === ComplexityResultKind.UNKNOWN
        ? null
        : rule ?? (recursive ? null : "structural");

    return Object.freeze({
        name,
        kind,
        operator: presented.operator,
        order: kind === ComplexityResultKind.UNKNOWN ? null : own.order,
        notation: presented.notation,
        label: presented.label,
        summary: presented.summary,
        conditional: presented.conditional,
        conditions: own.conditions,
        confidence: own.confidence,
        boundKind: presented.boundKind,
        analysis: own.analysis,
        code: own.analysis?.code ?? null,
        message: own.analysis?.message ?? null,
        presented,
        lower: freezeSide(lower, "Ω"),
        upper: freezeSide(upper, "O"),
        range:
            tight || (lower == null && upper == null)
                ? null
                : rangeText(lower, upper),
        witness:
            witness == null
                ? null
                : Object.freeze({
                    id: witness.id,
                    label: witness.label
                }),
        rule:
            ruleCode == null
                ? null
                : Object.freeze({
                    code: ruleCode,
                    label: ruleLabel(ruleCode)
                }),
        // Qué es `n` si la conclusión lo usa y la función es recursiva.
        measure:
            measure != null &&
            [own.order, lower?.order, upper?.order].some(order =>
                order?.known === true &&
                asymptoticOrderVariables(order).includes(measureName)
            )
                ? measure
                : null,
        measureName: withoutInternalMark(measureName)
    });
}

function sideOf(claim, side) {
    if (claim.order == null) {
        return null;
    }

    const kind = claim.presented.kind;
    const provides =
        kind === ComplexityResultKind.TIGHT ||
        (
            side === "upper"
                ? [
                    ComplexityResultKind.UPPER_BOUND,
                    ComplexityResultKind.SYNTACTIC_BOUND,
                    ComplexityResultKind.UNQUALIFIED
                ].includes(kind)
                : kind === ComplexityResultKind.LOWER_BOUND
        );

    return provides
        ? {
            order: claim.order,
            conditions: claim.conditions,
            from: null
        }
        : null;
}

function strictlyBelow(left, right) {
    return orderDominates(right, left) &&
        !orderDominates(left, right);
}

function isConstant(order) {
    return order.terms.every(term =>
        Object.keys(term.polynomial ?? {}).length === 0 &&
        Object.keys(term.logarithmic ?? {}).length === 0 &&
        (term.specialFactors?.length ?? 0) === 0
    );
}

function freezeSide(side, operator) {
    if (side == null) {
        return null;
    }

    return Object.freeze({
        order: side.order,
        operator,
        notation: formatOrder(side.order).replace(/^O/u, operator),
        from: side.from,
        conditions: Object.freeze([...side.conditions])
    });
}

function rangeText(lower, upper) {
    const low = lower == null
        ? null
        : formatOrder(lower.order).replace(/^O/u, "Ω");
    const high = upper == null
        ? null
        : formatOrder(upper.order);

    if (low != null && high != null) {
        return `entre ${low} y ${high}`;
    }

    return low != null
        ? `al menos ${low}`
        : `a lo más ${high}`;
}

function inlineClaim(scenario, unknownCode) {
    if (scenario.kind === ComplexityResultKind.UNKNOWN) {
        const code = unknownCode ?? scenario.code;

        return code == null
            ? "?"
            : `? ${shortCode(code)}`;
    }

    return scenario.conditions.length === 0
        ? scenario.notation
        : `${scenario.notation} [${scenario.conditions.join(", ")}]`;
}

/**
 * Código breve para mostrar junto a `?`: sin el prefijo común.
 */
export function shortCode(code) {
    return String(code).replace(/^CLRS_/u, "");
}
