/** Las fracciones que se reconocen: las de un programa casi siempre tienen un denominador pequeño. */
const LARGEST_DENOMINATOR = 60;

const NOISE = 1e-11;

/**
 * Un número sin el ruido de la aritmética binaria: `0.1 + 0.2` es 0.3. Una fracción sigue siendo ella misma, y no sus doce
 * primeras cifras: con `n / 3`, el 3 tiene que dar 1 para redondear bien.
 */
export function withoutNoise(value) {
    for (let denominator = 1; denominator <= LARGEST_DENOMINATOR; denominator += 1) {
        const scaled = value * denominator;
        const nearest = Math.round(scaled);

        if (Math.abs(scaled - nearest) < NOISE) {
            return nearest / denominator;
        }
    }

    return Number(value.toPrecision(12));
}
