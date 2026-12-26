/**
 * Datos que acompañan a un nodo del árbol de costo sin formar parte de él: no
 * se copian ni se guardan con el nodo.
 */
const loopDetails = new WeakMap();

/**
 * Lo que se sabe de un ciclo además de sus cotas.
 *
 * @param {object} bounds Cotas del ciclo.
 * @param {object} iterations Vueltas con cada testigo: la presentación las
 *   muestra como `t_j`.
 * @param {object|null} amortized Prueba del trabajo total, si la hay.
 */
export function describeLoopBounds(bounds, iterations, amortized) {
    loopDetails.set(bounds, { iterations: Object.freeze(iterations), amortized });

    return bounds;
}

export function attachExecutionBounds(node, bounds) {
    if (bounds == null) {
        return;
    }

    const details = loopDetails.get(bounds);

    attach(node, "executionBounds", bounds);

    if (details?.amortized) {
        attach(node, "amortized", details.amortized);
    }

    if (details != null) {
        attach(node, "executionIterations", details.iterations);
    }
}

export function attach(node, name, value) {
    Object.defineProperty(node, name, { value });
}
