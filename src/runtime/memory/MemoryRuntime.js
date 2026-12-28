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
 *   createTypes: typeof import("../../language/MemoryTypes.js").createMemoryTypes,
 *   createStructure: typeof import("../../language/StructureType.js").createStructureType,
 *   createSpace: typeof import("./MemorySpace.js").createMemorySpace,
 *   createLoans: typeof import("./MemoryLoans.js").createMemoryLoans,
 *   createManager: typeof import("./MemoryManager.js").createMemoryManager,
 *   createOwners: typeof import("./MemoryOwners.js").createMemoryOwners,
 *   createInspection: typeof import("./MemoryInspection.js").createMemoryInspection,
 *   sourceNames?: ReadonlyArray<string>|null,
 *   canRecover?: boolean
 * }} options
 * `rules`: las de cualquier programa. `sourceNames`: los archivos de un programa enlazado.
 * `canRecover`: ver `createMemoryOwners`.
 */
export function createMemoryRuntime({
    names, typeNames, floorName, rules, createTypes, createStructure, createSpace, createLoans, createManager, createOwners, createInspection,
    sourceNames = null, canRecover = false
}) {
    const MAXIMUM_PLACES = 10;
    // Primero la clase: preguntarle a un número por una propiedad es mucho más lento.
    const isPointer = value => typeof value === "object" && value !== null && value.isMemoryPointer === true;
    const describeKind = value => isPointer(value) ? "un puntero" : rules.describeKind(value);
    const base = { ...rules, describeKind };
    /** Un número grande, con sus cifras de tres en tres. */
    const group = number => String(number).replace(/\B(?=(\d{3})+$)/gu, " ");

    const types = createTypes({ names: typeNames, floorName, values: base, group });
    /** Los tipos de la biblioteca y las estructuras del programa. */
    const known = new Set(Object.values(types));
    const memory = createManager({ names, values: base, createSpace, createLoans, describePlace, group });
    const owners = createOwners({ names, values: base, memory, canRecover });
    const { describePointer, inspect } = createInspection({
        values: base, memory, describePlace, countBytes: bytes => bytes === 1 ? "1 byte" : `${group(bytes)} bytes`
    });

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
            rules.writeItem(target, index, owners.outsideArray(value), name);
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

    /** «un número», o el puntero que falta. */
    function requirePointer(value, name) {
        if (value != null && !isPointer(value)) {
            rules.fail(`«*» necesita un puntero, y «${name}» es ${describeKind(value)}.` +
                (Array.isArray(value) ? ` El primer elemento de un arreglo es «${name}[0]».` : ""));
        }

        return value;
    }

    const values = {
        ...base,
        ...owners,
        kindOf: value => isPointer(value) ? "pointer" : rules.kindOf(value),
        readItem,
        writeItem,
        readCell,
        writeCell,

        // Lo que el emisor sólo usa en un programa con memoria. Ver `JavaScriptExpressionVisitor`.

        /** `*nombre`; `label` es el texto entero. */
        readPointer: (target, name, label) => memory.read(requirePointer(target, name), 0, name, label),
        writePointer: (target, value, name, label) => { memory.write(requirePointer(target, name), 0, value, name, label); },
        /** `nombre.campo` */
        readField: memory.readField,
        writeField: memory.writeField,
        /** `Direccion(nombre.campo)` */
        addressOfField: memory.pointToField,
        /**
         * Lo que va antes del punto en `nombre[índice].campo`: en un bloque de estructuras, un
         * puntero a esa; en un arreglo o un bloque de punteros, el que haya guardado ahí.
         */
        elementAt(target, indexes, name) {
            const last = indexes.length - 1;
            const row = readRow(target, indexes, last, name);
            const label = rowName(name, indexes, last);

            return memory.pointsToStructure(row) ? memory.pointTo(row, indexes[last], label) : readItem(row, indexes[last], label);
        },
        /** Lo mismo en `(*nombre).campo`; `label` es `*nombre`. */
        elementBehind(target, name, label) {
            requirePointer(target, name);

            return memory.pointsToStructure(target) ? memory.pointTo(target, 0, name, label) : memory.read(target, 0, name, label);
        },
        /** Una estructura del programa, con el tipo de cada campo y sus métodos. */
        defineStructure(name, fields, methods) {
            const type = createStructure(name, fields, methods);

            known.add(type);

            return type;
        },
        /**
         * `nombre.Metodo(…)`: `place` es el de la llamada. A cuál se llama depende de la
         * estructura a la que apunte.
         */
        callMethod(target, method, name, place, ...args) {
            const { methods } = memory.requireMethod(target, method, name);

            return methods.get(method)(memory.receive(target, name, place), ...args);
        },
        /** `Direccion(nombre[índice]…)` */
        addressOf(target, indexes, name) {
            const last = indexes.length - 1;
            const row = readRow(target, indexes, last, name);
            const label = rowName(name, indexes, last);

            if (row != null && !isPointer(row)) {
                rules.fail(`«${label}» es ${describeKind(row)} y no está en esta memoria. Reserva un bloque para tener la dirección de sus elementos.`);
            }

            return memory.move(row, indexes[last], label);
        },
        /** `Transferir(nombre[índice]…)` */
        transferItem(target, indexes, name) {
            const last = indexes.length - 1;
            const row = readRow(target, indexes, last, name);
            const label = rowName(name, indexes, last);

            // En un arreglo no hay dueños: lo explica como si fuera una variable.
            return isMemory(row)
                ? memory.transferItem(row, indexes[last], label)
                : memory.transfer(rules.readItem(row, indexes[last], label), rowName(name, indexes, last + 1), null);
        },
        /** `Transferir(*nombre)` */
        transferPointer: (target, name, label) => memory.transferItem(requirePointer(target, name), 0, name, label),
        /** `Transferir(nombre.campo)` */
        transferField: memory.transferField,
        add: (left, right) => isPointer(left) && typeof right !== "string" && !isPointer(right) ? memory.move(left, right)
            : isPointer(right) && typeof left !== "string" && !isPointer(left) ? memory.move(right, left)
                : isPointer(left) && isPointer(right) ? rules.fail("Dos punteros no se pueden sumar. Restarlos da los elementos que hay entre ellos.")
                    : rules.add(left, right),
        subtract: (left, right) => !isPointer(left) ? left - right
            : isPointer(right) ? memory.distance(left, right)
                : memory.move(left, typeof right === "number" ? -right : right),
        /** Lo que un `para` suma o resta a su variable en cada vuelta. */
        advance: (value, step) => isPointer(value) ? memory.move(value, step, null, { isLoop: true }) : value + step,
        isEqual: (left, right) => left === right || (isPointer(left) && isPointer(right) && memory.isSame(left, right)),
        // Lo que dice una prueba de dos punteros que no son iguales. Ver `createTestingValues`.
        describePointer,
        explainPointers: (expected, actual) => (memory.areTogether(expected, actual)
            ? "Son dos sitios distintos del mismo bloque."
            : `El esperado se reservó en ${describePlace(expected.block.place)} y el obtenido, en ${describePlace(actual.block.place)}.`) +
            ` Dos punteros son iguales si apuntan al mismo sitio: «${names.COMPARE}» compara lo que contienen.`,
        /** `<`, `>`, `<=` y `>=` */
        compare(left, operator, right) {
            const arePointers = isPointer(left) && isPointer(right);
            const [first, second] = arePointers ? [memory.span(left, right), 0] : [left, right];

            switch (operator) {
                case "<": return first < second;
                case ">": return first > second;
                case "<=": return first <= second;
                default: return first >= second;
            }
        },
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

    const isType = value => known.has(value);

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
        [names.RESERVE_OWNED]: reserveWith(names.RESERVE_OWNED, { isOwned: true }),
        [names.CLONE]: (place, [pointer]) => memory.clone(pointer, place),
        [names.RESERVE_SHARED]: reserveWith(names.RESERVE_SHARED, { isShared: true }),
        [names.SHARE]: (_place, [pointer]) => pointer == null ? null : memory.share(pointer),
        [names.WEAKEN]: (_place, [pointer]) => pointer == null ? null : memory.weaken(pointer),
        [names.COUNT_OWNERS]: (_place, [pointer]) => memory.countOwners(pointer),
        [names.IS_ALIVE]: (_place, [pointer]) => memory.isAlive(pointer),
        [names.LEND]: (place, [pointer]) => memory.lend(pointer, false, place),
        [names.LEND_MUTABLE]: (place, [pointer]) => memory.lend(pointer, true, place),
        [names.END_LOAN]: (place, [pointer]) => {
            memory.finishLoan(pointer, place);

            return null;
        },
        [names.RESERVE_ALIGNED]: (place, args) =>
            reserveWith(names.RESERVE_ALIGNED, { alignment: args[2] ?? null })(place, args),
        [names.RESIZE]: (place, [pointer, count]) => memory.resize(pointer, count, { place }),
        [names.RELEASE]: (place, [pointer]) => {
            memory.release(pointer, { place });

            return null;
        },
        // El compilador resuelve sus llamadas: aquí sólo llega si se guarda en una variable.
        [names.ADDRESS]: () => rules.fail(`«${names.ADDRESS}» necesita una posición de un bloque, como en «${names.ADDRESS}(datos[0])».`),
        [names.TRANSFER]: () => rules.fail(`«${names.TRANSFER}» necesita la variable, el campo o la posición que tiene el bloque, ` +
            `como en «${names.TRANSFER}(datos)».`),
        // Lo mismo, pero el compilador le entrega la estructura y el nombre del campo.
        [names.OFFSET]: (_place, [type, field]) => isType(type) && type.fields?.has(field)
            ? type.fields.get(field).offset
            : rules.fail(`«${names.OFFSET}» necesita una estructura y uno de sus campos, como en «${names.OFFSET}(Nodo.clave)».`),
        [names.COPY]: (_place, [target, source, count]) => {
            memory.copy(target, source, count);

            return null;
        },
        [names.MOVE]: (_place, [target, source, count]) => {
            memory.copy(target, source, count, { allowsOverlap: true, name: names.MOVE });

            return null;
        },
        [names.FILL]: (_place, [target, value, count]) => {
            memory.fill(target, value, count);

            return null;
        },
        [names.COMPARE]: (_place, [left, right, count]) => memory.compare(left, right, count),
        [names.FIND]: (_place, [source, value, count]) => memory.find(source, value, count),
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

    /**
     * El aviso al terminar, o null si no queda nada. Lo que tienen las variables del programa se
     * libera antes. Los bloques compartidos que se poseen entre sí van aparte, porque su solución
     * es otra.
     */
    function describeUnreleased() {
        owners.globalOwners.abandon();

        const cycles = memory.findCycles();
        const notices = [
            [memory.blocks().filter(block => !cycles.has(block)), "", `«${names.RELEASE}» libera un bloque cuando ya no se necesita.`],
            [[...cycles], " en un ciclo", `${cycles.size === 1 ? "Un bloque compartido se posee a sí mismo" : "Son bloques compartidos que se poseen entre sí"}, ` +
                `y nunca se queda${cycles.size === 1 ? "" : "n"} sin dueños. «${names.WEAKEN}» apunta a un bloque sin ser su dueño.`]
        ].filter(([blocks]) => blocks.length > 0).map(notice => describeBlocks(...notice));

        return notices.length === 0 ? null : notices.join("\n\n");
    }

    /** Agrupa los bloques que se reservaron en la misma línea. */
    function describeBlocks(blocks, reason, advice) {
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
            `⚠ Quedó memoria sin liberar${reason}: ${describe({ blocks: blocks.length, bytes: groups.reduce((bytes, group) => bytes + group.bytes, 0) })}.`,
            ...lines,
            ...(groups.length > MAXIMUM_PLACES ? [`  Y en ${count(groups.length - MAXIMUM_PLACES, "línea más", "líneas más")}.`] : []),
            `  ${advice}`
        ].join("\n");
    }

    return { values, types, functions, describeUnreleased, inspect, protect: owners.protect };
}
