// El índice sólo liga el sumando, no sus límites. Para elegir un nombre
// fresco también se reservan los índices de sumas interiores.
export function expressionSymbols(expression, includeBound = false) {
    const names = new Set();
    function visit(node, bound) {
        if (node == null || typeof node !== "object") return;
        if (Array.isArray(node)) {
            node.forEach(item => visit(item, bound));
        } else if (node.kind === "symbol") {
            if (includeBound || !bound.has(node.name)) names.add(node.name);
        } else if (node.kind === "summation") {
            if (includeBound) names.add(node.index);
            visit(node.lower, bound);
            visit(node.upper, bound);
            visit(node.term, new Set([...bound, node.index]));
        } else {
            Object.values(node).forEach(value => visit(value, bound));
        }
    }
    visit(expression, new Set());
    return names;
}

export function freshIndex(index, ...expressions) {
    const reserved = expressionSymbols(expressions, true);
    let fresh = index + "'";
    while (reserved.has(fresh)) fresh += "'";
    return fresh;
}

/** La expresión llama en algún punto a la función de costo `name`. */
export function mentionsCall(expression, name) {
    if (expression == null || typeof expression !== "object") {
        return false;
    }

    return expression.kind === "call" && expression.name === name ||
        Object.values(expression).some(value => mentionsCall(value, name));
}
