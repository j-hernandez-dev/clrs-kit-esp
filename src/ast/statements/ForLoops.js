/**
 * El paso que se escribió en un `para`, o null si es el de siempre, 1.
 *
 * Un `para` ya viene traducido: `i = inicio`, `i <= límite` o `i >= límite`, e `i = i + paso` o `i = i - paso`. El paso está sólo en
 * el último, para que un recorrido del árbol no lo visite dos veces.
 *
 * @param {any} node
 */
export function forLoopStep(node) {
    return node?.explicitStep === true ? node.increment?.right?.right ?? null : null;
}

/** Si un `para` va hacia atrás, con `bajahasta`. */
export function isDescendingForLoop(node) {
    return node?.increment?.right?.operator === "-";
}
