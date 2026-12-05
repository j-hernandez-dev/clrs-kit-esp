import { AsymptoticClassifier } from "./AsymptoticClassifier.js";
import { orderKey } from "./AsymptoticOrder.js";

let sharedClassifier = null;

/**
 * Indica si todas las expresiones tienen el mismo orden asintótico y ese orden
 * es ajustado. En ese caso, el máximo y el mínimo de las expresiones conservan
 * el orden común: elegir cualquiera de ellas no cambia el crecimiento.
 *
 * La clasificación no usa contexto: las llamadas a funciones y los costos
 * desconocidos no se resuelven y vuelven la comparación negativa, lo que la
 * mantiene conservadora.
 *
 * @param {object[]} expressions
 * @returns {boolean}
 */
export function haveUniformTightOrder(expressions) {
    if (!Array.isArray(expressions) || expressions.length === 0) {
        return false;
    }

    sharedClassifier ??= new AsymptoticClassifier();

    let key = null;

    for (const expression of expressions) {
        const order = sharedClassifier.classify(expression, {});

        if (
            !order.known ||
            (order.boundKind ?? "tight") !== "tight" ||
            (order.conditions?.length ?? 0) > 0
        ) {
            return false;
        }

        const current = orderKey(order);

        if (key != null && current !== key) {
            return false;
        }

        key = current;
    }

    return true;
}

/**
 * Indica si la expresión crece sin límite con las entradas (su orden no es
 * constante). Se usa para saber que un ciclo hace al menos una iteración en
 * entradas suficientemente grandes.
 */
export function growsWithInput(expression) {
    sharedClassifier ??= new AsymptoticClassifier();

    const order = sharedClassifier.classify(expression, {});

    return (
        order.known &&
        (order.boundKind ?? "tight") === "tight" &&
        order.terms.length > 0 &&
        order.terms.every(term =>
            Object.keys(term.polynomial ?? {}).length > 0 ||
            Object.keys(term.logarithmic ?? {}).length > 0 ||
            (term.specialFactors?.length ?? 0) > 0
        )
    );
}
