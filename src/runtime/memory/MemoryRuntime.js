/**
 * `clrs.lib.mem` durante la ejecución: sus funciones, y las reglas de los valores
 * con una clase más, el puntero.
 *
 * Es autocontenida: ver `createMemoryTypes`. Las reglas se amplían aquí y no en
 * `createValueRules` porque su fuente va también en los programas sin la biblioteca,
 * que no cambian.
 *
 * Como en la biblioteca de pruebas, cada función recibe primero la ubicación de su
 * llamada: los argumentos se evalúan antes, y la última ubicación registrada puede
 * ser la de otra función.
 *
 * @param {{
 *   names: Record<string, string>,
 *   typeNames: Record<string, string>,
 *   floorName: string,
 *   rules: ReturnType<typeof import("../../language/ValueRules.js").createValueRules>,
 *   createTypes: typeof import("./MemoryTypes.js").createMemoryTypes,
 *   createSpace: typeof import("./MemorySpace.js").createMemorySpace,
 *   createManager: typeof import("./MemoryManager.js").createMemoryManager,
 *   sourceNames?: ReadonlyArray<string>|null
 * }} options
 * `rules`: las de cualquier programa. `sourceNames`: los archivos de un programa enlazado.
 */
export function createMemoryRuntime({
    names, typeNames, floorName, rules, createTypes, createSpace, createManager, sourceNames = null
}) {
    const MAXIMUM_PLACES = 10;
    const isPointer = value => value?.isMemoryPointer === true;
    const describeKind = value => isPointer(value) ? "un puntero" : rules.describeKind(value);
    const base = { ...rules, describeKind };

    const types = createTypes({ names: typeNames, floorName, values: base });
    const memory = createManager({ names, values: base, createSpace, describePlace });

    const sourceOf = place => sourceNames?.[place?.sourceIndex] ?? null;

    function describePlace(place) {
        const source = sourceOf(place);

        return place?.startLine == null
            ? "otra parte del programa"
            : `la línea ${place.startLine}${source === null ? "" : ` de ${source}`}`;
    }

    // --- Reglas de los valores ------------------------------------------------------

    /** NULO suele ser aquí una reserva que no se hizo, y lo explica el gestor. */
    const isMemory = target => target == null || isPointer(target);

    const readItem = (target, index, name) =>
        isMemory(target) ? memory.read(target, index, name) : rules.readItem(target, index, name);

    function writeItem(target, index, value, name) {
        if (isMemory(target)) {
            memory.write(target, index, value, name);
        } else {
            rules.writeItem(target, index, value, name);
        }
    }

    /** `nombre[fila]`, que sólo se escribe si hace falta para un mensaje. */
    const rowName = (name, indexes, depth) => depth === 0 ? name : {
        toString: () => name + indexes.slice(0, depth).map(index => `[${rules.write(index)}]`).join("")
    };

    /** Cada fila puede ser un arreglo o un bloque, también en el mismo valor. */
    const readRow = (target, indexes, depths, name) => indexes.slice(0, depths)
        .reduce((value, index, depth) => readItem(value, index, rowName(name, indexes, depth)), target);

    const readCell = (target, indexes, name) => readRow(target, indexes, indexes.length, name);

    function writeCell(target, indexes, value, name) {
        const last = indexes.length - 1;

        writeItem(readRow(target, indexes, last, name), indexes[last], value, rowName(name, indexes, last));
    }

    const values = {
        ...base,
        kindOf: value => isPointer(value) ? "pointer" : rules.kindOf(value),
        readItem,
        writeItem,
        readCell,
        writeCell,
        /** El mensaje de siempre, sin llamar «un objeto de JavaScript» a un puntero. */
        rejectArgument(value, kinds, name) {
            try {
                rules.rejectArgument(value, kinds, name);
            } catch (error) {
                error.message = error.message.replace(rules.describeKind(value), describeKind(value));
                throw error;
            }
        }
    };

    // --- Funciones --------------------------------------------------------------------

    const isType = value => Object.values(types).includes(value);

    function requireType(value, name) {
        if (!isType(value)) {
            rules.fail(`«${name}» necesita un tipo, como ${typeNames.INTEGER_32}, y recibió ${describeKind(value)}.`);
        }

        return value;
    }

    const reserveWith = (name, options = {}) => (place, args) =>
        memory.reserve(requireType(args[0], name), args.length < 2 ? 1 : args[1], { ...options, place, name });

    const functions = {
        [names.RESERVE]: reserveWith(names.RESERVE),
        [names.RESERVE_ZEROED]: reserveWith(names.RESERVE_ZEROED, { isZeroed: true }),
        [names.RESERVE_ALIGNED]: (place, args) =>
            reserveWith(names.RESERVE_ALIGNED, { alignment: args[2] ?? null })(place, args),
        [names.RESIZE]: (place, [pointer, count]) => memory.resize(pointer, count, { place }),
        [names.RELEASE]: (place, [pointer]) => {
            memory.release(pointer, { place });

            return null;
        },
        [names.SIZE](_place, [value]) {
            if (!isType(value) && !isPointer(value)) {
                rules.fail(`«${names.SIZE}» necesita un tipo o un puntero, y recibió ${describeKind(value)}.`);
            }

            return isType(value) ? value.size : memory.sizeOf(value, names.SIZE);
        },
        [names.ALIGNMENT]: (_place, [type]) => requireType(type, names.ALIGNMENT).alignment,
        [names.IN_USE]: () => memory.measure().inUse,
        [names.PEAK]: () => memory.measure().peak
    };

    // --- Lo que quedó sin liberar --------------------------------------------------------

    const count = (amount, one, many) => amount === 1 ? `1 ${one}` : `${amount} ${many}`;

    /** El aviso al terminar, o null si no queda nada. Agrupa lo que se reservó en la misma línea. */
    function describeUnreleased() {
        const blocks = memory.blocks();

        if (blocks.length === 0) { return null; }

        const places = new Map();

        for (const { place, count: elements, type } of blocks) {
            const key = `${place?.sourceIndex}:${place?.startLine}`;
            const group = places.get(key) ?? { place, blocks: 0, bytes: 0 };

            group.blocks += 1;
            group.bytes += elements * type.size;
            places.set(key, group);
        }

        const describe = ({ blocks: amount, bytes }) => `${count(amount, "bloque", "bloques")}, ${count(bytes, "byte", "bytes")}`;
        const groups = [...places.values()];
        const lines = groups.slice(0, MAXIMUM_PLACES).map(group => {
            const text = describePlace(group.place).replace(/^la /u, "");

            return `  ${text[0].toUpperCase()}${text.slice(1)}: ${describe(group)}`;
        });

        return [
            `⚠ Quedó memoria sin liberar: ${describe({ blocks: blocks.length, bytes: memory.measure().inUse })}.`,
            ...lines,
            ...(groups.length > MAXIMUM_PLACES ? [`  Y en ${count(groups.length - MAXIMUM_PLACES, "línea más", "líneas más")}.`] : []),
            `  «${names.RELEASE}» libera un bloque cuando ya no se necesita.`
        ].join("\n");
    }

    return { values, types, functions, describeUnreleased };
}
