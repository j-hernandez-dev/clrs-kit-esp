import { isMainMeasure } from "../algebra/MeasureName.js";
import { formatGrowthTerm, growthTermDominates, growthTermKey } from "./GrowthTerm.js";

/**
 * Qué términos de una suma cuentan: los que ningún otro, ni la suma de los demás,
 * domina.
 */

// Si C ≤ A^t B^(1-t), con 0 ≤ t ≤ 1, entonces C ≤ max(A,B).
// Buscar un t común, no uno por eje. Exponentes enteros pequeños para
// comparar las fracciones por productos cruzados exactos en Number.
function coveredByPair(c, a, b) {
    let lo = 0, loDen = 1, hi = 1, hiDen = 1;
    for (const name of Object.keys(c)) {
        const slope = (a[name] ?? 0) - (b[name] ?? 0);
        const gap = c[name] - (b[name] ?? 0);
        if (slope === 0 && gap > 0) return false;
        if (slope > 0 && gap * loDen > lo * slope) {
            lo = gap;
            loDen = slope;
        }
        if (slope < 0 && -gap * hiDen < -hi * slope) {
            hi = -gap;
            hiDen = -slope;
        }
        if (lo * hiDen > hi * loDen) return false;
    }
    return true;
}

function eligible(term) {
    return term.specialFactors.length === 0 && !Object.keys(term.logarithmic).length &&
        Object.values(term.polynomial).every(p => Number.isInteger(p) && p >= 0 && p <= 1000);
}

// Para monomios crecientes basta cubrir cada elección de la variable
// mayor. Así n log m ≤ n log n + m log m sin imponer n = m.
function coveredAtLargest(term, terms) {
    const axes = new Set([...Object.keys(term.polynomial), ...Object.keys(term.logarithmic)]);
    const powers = [...Object.values(term.polynomial), ...Object.values(term.logarithmic)];
    if (axes.size < 2 || term.specialFactors.length ||
        !powers.every(p => Number.isInteger(p) && p >= 0 && p <= 1000)) return false;
    const degree = Object.values(term.polynomial).reduce((x, y) => x + y, 0);
    const logs = Object.values(term.logarithmic).reduce((x, y) => x + y, 0);
    return [...axes].every(name => terms.some(item => item !== term &&
        !item.specialFactors.length && (item.polynomial[name] ?? 0) >= degree &&
        (item.logarithmic[name] ?? 0) >= logs &&
        [...Object.values(item.polynomial), ...Object.values(item.logarithmic)].every(p => p >= 0)
    ));
}

export function coveredBySum(term, terms) {
    if (terms.length < 2 || terms.length > 32) return false;
    if (coveredAtLargest(term, terms)) return true;
    if (!eligible(term)) return false;
    const others = terms.filter(item => item !== term && eligible(item));
    return others.some((a, i) => others.some((b, j) => i < j &&
        coveredByPair(term.polynomial, a.polynomial, b.polynomial)));
}

export function reduceTerms(terms) {
    if (terms.length < 2) {
        return [...terms];
    }

    const unique =
        new Map();

    for (const term of terms) {
        unique.set(
            growthTermKey(term),
            term
        );
    }

    const candidates = [...unique.values()].sort(compareGrowthTerms);
    const maximal = candidates.filter((term, index) =>
        !candidates.some((other, otherIndex) =>
            index !== otherIndex && growthTermDominates(other, term) &&
            (otherIndex < index || !growthTermDominates(term, other))
        )
    );
    // Eliminar un término sólo con testigos que siguen en el conjunto.
    for (let i = maximal.length - 1; i >= 0 && maximal.length > 2; i--) {
        if (coveredBySum(maximal[i], maximal)) maximal.splice(i, 1);
    }
    return maximal;
}

export function compareGrowthTerms(left, right) {
    const leftUsesN =
        usesPreferredSize(left);
    const rightUsesN =
        usesPreferredSize(right);

    if (leftUsesN !== rightUsesN) {
        return leftUsesN ? -1 : 1;
    }

    return formatGrowthTerm(left)
        .localeCompare(
            formatGrowthTerm(right)
        );
}

function usesPreferredSize(term) {
    return [term.polynomial, term.logarithmic].some(powers =>
        Object.keys(powers).some(isMainMeasure)
    );
}
