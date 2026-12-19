/**
 * Unidades del banco para operaciones nativas sin marcadores CLRS. Se
 * instrumenta exclusivamente el runtime de prueba, nunca el código fuente.
 * No se consultan el catálogo de costos ni las fórmulas del analizador.
 */
const scans = [
    "SUM", "COPIA", "INVER", "UNE", "MED", "ORDENA",
    "MAYUS", "MINUS", "RECORTA", "REEMP", "DIV", "ES_CAD_NUM"
];

function spliceWork(array, index, remove) {
    const length = array.length;
    const offset = Math.trunc(index) || 0;
    const start = offset < 0 ? Math.max(length + offset, 0) : Math.min(offset, length);
    return Math.max(0, length - start - remove);
}

// INDICE usa indexOf (HasProperty) y CONT usa includes (Get). Una búsqueda
// exitosa sólo examina el prefijo necesario, incluso si hay huecos.
function observedLookup(array, operation, tick) {
    return new Proxy(array, {
        [operation](target, key, ...rest) {
            if (typeof key === "string" && /^\d+$/u.test(key)) {
                tick(1);
            }
            return Reflect[operation](target, key, ...rest);
        }
    });
}

const units = Object.fromEntries(scans.map(name => [name, first => first.length]));
units.EMP_CON = units.TERM_CON = (text, part) => part.length;
units.ELIM = (array, index) => spliceWork(array, index, 1);
units.INSER = (array, index) => spliceWork(array, index, 0);

export function wrapOperation(name, fn, tick) {
    if (name === "INDICE" || name === "CONT") {
        const op = name === "INDICE" ? "has" : "get";
        return (array, value) => fn(observedLookup(array, op, tick), value);
    }
    if (name === "SUBCAD") {
        return async (...args) => {
            const result = await fn(...args);
            tick(result.length);
            return result;
        };
    }
    return (...args) => {
        tick(units[name](...args));
        return fn(...args);
    };
}

// El motor JS elige el algoritmo de ordenación. Contar las comparaciones
// efectivas, sin presuponer n log n ni modificar Array.prototype.
export function instrumentLibrary(library) {
    const hooks = [
        ["[...x].sort((a, b) => a - b)", "[...x].sort((a, b) => { __clrsMeter.tick(1); return a - b; })"],
        ["arreglo.sort((a, b) => {", "arreglo.sort((a, b) => { __clrsMeter.tick(1);"]
    ];
    for (const [original, measured] of hooks) {
        if (!library.includes(original)) {
            throw new Error("Cambió el comparador nativo; revisar la instrumentación del oráculo.");
        }
        library = library.replace(original, measured);
    }
    const names = [...Object.keys(units), "INDICE", "CONT", "SUBCAD"];
    return library + "\n" + names.map(name =>
        `${name} = __clrsMeter.wrap("${name}", ${name});`
    ).join("\n");
}
