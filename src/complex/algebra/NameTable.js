/**
 * Números por nombre: los coeficientes de una forma afín, los exponentes de un
 * término.
 *
 * Las claves son nombres del programa, así que la tabla no hereda nada. En un
 * objeto corriente, una variable llamada `constructor` o `toString` encontraría
 * las funciones de JavaScript donde debe faltar un número.
 */
function NameTable() {}

NameTable.prototype = Object.freeze(Object.create(null));

/**
 * @param {object} [values] Valores iniciales; se copian.
 * @returns {Record<string, number>}
 */
export function nameTable(values = null) {
    const table = new NameTable();

    for (const name in values) {
        table[name] = values[name];
    }

    return table;
}

/** Suma `value` al número de `name`; el que queda en cero se quita. */
export function addToName(table, name, value) {
    const total = (table[name] ?? 0) + value;

    if (total === 0) {
        delete table[name];
    } else {
        table[name] = total;
    }
}
