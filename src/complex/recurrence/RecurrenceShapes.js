import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { nameTable } from "../algebra/NameTable.js";
import {
    constantOrder,
    logarithmicOrder,
    polylogarithmicOrder,
    variableOrder,
    withOrderMetadata
} from "../asymptotic/AsymptoticOrder.js";
import { enumerationOrder } from "./EnumerationTree.js";
import { numericConstant, polynomialLogProfile } from "./TollAccumulation.js";

/** Recurrencias con solución propia: árboles certificados, ramas exclusivas y pivote libre. */

/**
 * Las medidas suman n - c, con c >= 0 fijo, para todo pivote admisible.
 * Con trabajo local n^d log^p(n), el reparto extremo acota por arriba
 * por O(n^(d+1) log^p(n)). Un árbol equilibrado da la cota inferior:
 * Ω(n) si d=0, Ω(n log^(p+1)(n)) si d=1 y Ω(n^d log^p(n)) si d>1.
 * Sin testigos no se afirma que se alcancen esos repartos. Si d=p=0
 * la conservación del tamaño basta para cerrar ambas cotas.
 */
export function solveVariableSplit(terms, toll, measure) {
    if (
        !toll.known ||
        terms.length !== 2 ||
        !terms.every(term =>
            term.relation.kind === "bounded" &&
            term.relation.next != null &&
            term.constant === 1
        ) ||
        terms[0].relation.split == null ||
        terms[0].relation.split !== terms[1].relation.split ||
        measure?.affine == null
    ) {
        return null;
    }

    const split = terms[0].relation.split;
    const total = nameTable();
    let constant = 0;

    for (const term of terms) {
        for (const [name, value] of Object.entries(term.relation.next.coefficients)) {
            total[name] = (total[name] ?? 0) + value;
        }

        constant += term.relation.next.constant;
    }

    const expected = measure.affine;
    const names = new Set([
        ...Object.keys(total),
        ...Object.keys(expected.coefficients)
    ]);
    const complementary =
        Math.abs((total[split] ?? 0)) < 1e-9 &&
        [...names]
            .filter(name => name !== split)
            .every(name =>
                Math.abs((total[name] ?? 0) - (expected.coefficients[name] ?? 0)) < 1e-9
            ) &&
        Number.isSafeInteger(expected.constant - constant) && constant <= expected.constant &&
        terms.every(term =>
            Math.abs(Math.abs(term.relation.next.coefficients[split] ?? 0) - 1) < 1e-9
        );
    const profile = polynomialLogProfile(toll);
    const degree = profile?.polynomial;
    const logs = profile?.logarithmic;
    if (!complementary || !Number.isSafeInteger(degree) || degree < 0 ||
        !Number.isSafeInteger(logs) || logs < 0) return null;

    const n = variableOrder(MEASURE_NAME);
    const worst = withOrderMetadata(
        polylogarithmicOrder(MEASURE_NAME, degree + 1, logs),
        { boundKind: "upper" }
    );
    const best = degree === 0 ? n :
        polylogarithmicOrder(MEASURE_NAME, degree, logs + (degree === 1 ? 1 : 0));

    return solution(
        worst,
        "variable-split",
        {
            boundKind: "upper",
            linearPartition: degree === 0 && logs === 0,
            bestLower:
                (toll.boundKind ?? "tight") === "tight" ? best : n,
            evidence: [
                "Las dos llamadas recursivas reciben partes complementarias del problema para cualquier pivote.",
                "El peor reparto es el más desigual: toda ejecución cuesta a lo más el orden del extremo.",
                "El mejor reparto es el equilibrado: toda ejecución cuesta al menos el orden del equilibrio."
            ]
        }
    );
}

// La prueba estructural cubre tanto los nodos internos como las hojas.
// No sumar a ese resultado el máximo sintáctico de las ramas.
export function solveCertifiedTree(soundness, recursiveForms, scenario) {
    if (soundness?.enumeration) {
        return solution(enumerationOrder(soundness.enumeration), "enumeration-tree", {
            evidence: soundness.evidence
        });
    }
    const pair = soundness?.euclidean;
    if (!pair || recursiveForms.length !== 1) return null;
    const best = scenario === "best";
    return solution(best ? constantOrder() : logarithmicOrder(MEASURE_NAME), "lame", {
        evidence: [
            "El valor absoluto del divisor baja al menos a la mitad cada dos pasos (Lamé).",
            best ? pair.cheap : pair.costly
        ]
    });
}

// No se suman alternativas excluyentes. Toda rama no terminal debe
// realizar exactamente una llamada, con trabajo local de orden constante.
export function solveExclusiveForms(forms, classify, descent, scenario) {
    if (!descent || forms.some(form => form.code != null ||
        (form.recursive && (form.terms.length !== 1 || numericConstant(form.terms[0].coefficient) !== 1)) ||
        polynomialDegree(classify(form.toll)) !== 0)) return null;
    const linear = variableOrder(MEASURE_NAME);
    const logarithmic = logarithmicOrder(MEASURE_NAME);
    switch (descent) {
        case "bounded-steps":
            return solution(linear, descent, {
                evidence: ["Cada rama resta entre dos constantes positivas; todos los recorridos son lineales."]
            });
        case "bounded-ratios":
            return solution(logarithmic, descent, {
                evidence: ["Todos los cocientes están separados de cero y de uno; la profundidad es logarítmica."]
            });
        case "stable-selector":
            return solution(scenario === "best" ? logarithmic : linear, descent, {
                evidence: ["El parámetro de selección se conserva. Un valor permite repetir la división y otro, repetir la resta."]
            });
        case "periodic-descent":
            return solution(logarithmic, descent, {
                evidence: ["La resta invierte la paridad: en dos niveles hay al menos una división por un factor fijo."]
            });
        case "mixed-envelope":
            return solution(withOrderMetadata(linear, { boundKind: "upper" }), descent, {
                boundKind: "upper",
                bestLower: logarithmic,
                evidence: ["No se demostró un selector estable. La profundidad queda entre la división y el descenso aditivo."]
            });
        default:
            return null;
    }
}

export function polynomialDegree(order) {
    if (!order.known) return null;
    if (order.terms.length !== 1) {
        return null;
    }

    const [term] = order.terms;
    const powers = Object.entries(term.polynomial ?? {});

    if (
        (term.specialFactors?.length ?? 0) > 0 ||
        Object.keys(term.logarithmic ?? {}).length > 0 ||
        powers.length > 1 ||
        (powers.length === 1 && powers[0][0] !== MEASURE_NAME)
    ) {
        return null;
    }

    const degree = powers.length === 0 ? 0 : powers[0][1];

    return Number.isInteger(degree) && degree >= 0 ? degree : null;
}

export function solution(
    order,
    method = null,
    options = {}
) {
    return {
        order,
        method,
        bestLower: options.bestLower ?? null,
        linearPartition: options.linearPartition === true,
        boundKind:
            options.boundKind ??
            "tight",
        characteristic:
            options.characteristic ??
            null,
        evidence:
            options.evidence ?? []
    };
}

export function commonCharacteristic(solutions) {
    const recursiveSolutions =
        solutions
            .filter(candidate =>
                candidate.method !==
                    "base-case"
            );

    if (
        recursiveSolutions.length === 0 ||
        recursiveSolutions.some(
            candidate =>
                candidate.characteristic == null
        )
    ) {
        return null;
    }

    const values =
        recursiveSolutions.map(
            candidate =>
                candidate.characteristic
        );
    const first = values[0];
    const key = JSON.stringify(first);

    return values.every(value =>
        JSON.stringify(value) === key
    )
        ? first
        : null;
}

export function measureParameter(measure) {
    return measure?.kind === "parameter"
        ? measure.parameter
        : null;
}
