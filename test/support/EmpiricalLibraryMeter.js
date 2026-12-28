/**
 * Unidades del banco para operaciones nativas sin marcadores CLRS. Se
 * instrumenta exclusivamente el runtime de prueba, nunca el código fuente.
 * No se consultan el catálogo de costos ni las fórmulas del analizador.
 */
const scans = [
    "Suma", "Invertir", "Unir", "Mediana", "Ordenar",
    "AMayusculas", "AMinusculas", "Recortar", "Reemplazar", "Dividir", "EsCadenaNumerica"
];

function spliceWork(array, index, remove) {
    const length = array.length;
    const offset = Math.trunc(index) || 0;
    const start = offset < 0 ? Math.max(length + offset, 0) : Math.min(offset, length);
    return Math.max(0, length - start - remove);
}

// IndiceDe usa indexOf (HasProperty) y Contiene usa includes (Get). Una búsqueda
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

/** Copiar recorre cada arreglo una vez, por muchos lugares que lo contengan. */
function countItems(value, visited = new Set()) {
    if (!Array.isArray(value) || visited.has(value)) {
        return 0;
    }
    visited.add(value);
    return value.reduce((total, item) => total + countItems(item, visited), value.length);
}

const units = Object.fromEntries(scans.map(name => [name, first => first.length]));
units.Copiar = value => typeof value === "string" ? value.length : countItems(value);
units.EmpiezaCon = units.TerminaCon = (text, part) => part.length;
units.Eliminar = (array, index) => spliceWork(array, index, 1);
units.Insertar = (array, index) => spliceWork(array, index, 0);

export function wrapOperation(name, fn, tick) {
    if (name === "IndiceDe" || name === "Contiene") {
        const op = name === "IndiceDe" ? "has" : "get";
        return (array, value) => fn(observedLookup(array, op, tick), value);
    }
    if (name === "Subcadena") {
        return (...args) => {
            const result = fn(...args);
            tick(result.length);
            return result;
        };
    }
    return (...args) => {
        tick(units[name](...args));
        return fn(...args);
    };
}

/** Dónde trabaja el gestor de memoria con cada elemento, o con cada bloque que libera: qué va antes, la medida y qué va después. */
const MEMORY_HOOKS = [
    ["function endBlock(id, ending) {", "__clrsMeter.tick(1);"],
    ["if (isZeroed) {", "__clrsMeter.tick(count);", " clearRest("],
    // Rellenar, comparar y buscar van elemento a elemento; copiar, de una vez.
    ["for (let step = 0; step < count; step += 1) {", "__clrsMeter.tick(1);"],
    ["rejectOwners(source, count, name);", "__clrsMeter.tick(count);"],
    ["if (!stays) {", "__clrsMeter.tick(Math.min(count, blocks.countOf(id)));"],
    ["function duplicate(id, place) {", "__clrsMeter.tick(blocks.countOf(id));"]
];

export function instrumentMemory(library) {
    return MEMORY_HOOKS.reduce((source, [before, measure, after = ""]) => {
        if (!source.includes(before + after)) {
            throw new Error("Cambió el gestor de memoria; revisar la instrumentación del oráculo.");
        }
        return source.replaceAll(before + after, `${before} ${measure}${after}`);
    }, library);
}

// El motor JS elige el algoritmo de ordenación. Contar las comparaciones
// efectivas, sin presuponer n log n ni modificar Array.prototype.
export function instrumentLibrary(library) {
    const hooks = [
        [".sort((a, b) => a - b)", ".sort((a, b) => { __clrsMeter.tick(1); return a - b; })"],
        ["arreglo.sort((a, b) => ", "arreglo.sort((a, b) => __clrsMeter.tick(1) || "]
    ];
    for (const [original, measured] of hooks) {
        if (!library.includes(original)) {
            throw new Error("Cambió el comparador nativo; revisar la instrumentación del oráculo.");
        }
        library = library.replaceAll(original, measured);
    }
    const names = [...Object.keys(units), "IndiceDe", "Contiene", "Subcadena"];
    return library + "\n" + names.map(name =>
        `${name} = __clrsMeter.wrap("${name}", ${name});`
    ).join("\n");
}
