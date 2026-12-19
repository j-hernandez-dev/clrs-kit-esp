// Σ_{t=0}^{m-1} t^p. La misma identidad opera sobre el árbol simbólico y
// sobre el anillo de polinomios dispersos que comprueba regiones anidadas.
// Se conserva la factorización: u = m(m-1), v = 2m-1.
export const MAX_POWER = 6;

export function powerSum(m, p, { constant, add, multiply, divide }) {
    if (p === 0) return m;
    const u = multiply(m, add(m, constant(-1)));
    if (p === 1) return divide(u, 2);
    const v = add(multiply(constant(2), m), constant(-1));
    switch (p) {
        case 2: return divide(multiply(u, v), 6);
        case 3: return divide(multiply(u, u), 4);
        case 4: return divide(multiply(multiply(u, v), add(multiply(constant(3), u), constant(-1))), 30);
        case 5: return divide(multiply(multiply(u, u), add(multiply(constant(2), u), constant(-1))), 12);
        case 6: {
            const factor = add(multiply(constant(3), multiply(u, add(u, constant(-1)))), constant(1));
            return divide(multiply(multiply(u, v), factor), 42);
        }
        default: throw new RangeError("Grado no admitido para la suma de potencias.");
    }
}
