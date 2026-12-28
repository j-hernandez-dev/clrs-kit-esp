import assert from "node:assert/strict";
import test from "node:test";

import { MemoryTypeName } from "../src/standard-library/LibraryNames.js";
import { createMemory, createMemoryFromSource } from "./support/MemoryHarness.js";
import { EMPTY, MemoryModel, SAMPLES } from "./support/MemoryModel.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

const failsWith = (operation, message) => assert.throws(operation, error => {
    assert.equal(error.message, message);
    // Es un error del programa del estudiante, no del kit.
    assert.equal(error.name, "CLRSUserError");
    return true;
});

test("cada tipo ocupa lo suyo y devuelve lo que se guardó", () => {
    const { memory, types } = createMemory();
    const cases = {
        INTEGER_8: [1, [-128, 0, 127]],
        INTEGER_16: [2, [-32768, 32767]],
        INTEGER_32: [4, [-2147483648, 2147483647]],
        NATURAL_8: [1, [0, 255]],
        NATURAL_16: [2, [0, 65535]],
        NATURAL_32: [4, [0, 4294967295]],
        REAL_32: [4, [0.5, -3.25, 3.4028234663852886e38, Infinity]],
        REAL_64: [8, [0.1, Number.MAX_VALUE, 2 ** 53, -Infinity, NaN]],
        BOOLEAN: [1, [true, false]],
        CHARACTER: [4, ["a", "ñ", "€", "😀", "\n"]],
        POINTER: [8, [null]]
    };

    assert.deepEqual(Object.keys(cases), Object.keys(MemoryTypeName));
    for (const [key, [size, items]] of Object.entries(cases)) {
        const type = types[key];
        const block = memory.reserve(type, items.length);

        assert.deepEqual([type.name, type.size, type.alignment], [MemoryTypeName[key], size, size]);
        items.forEach((item, index) => memory.write(block, index, item, "datos"));
        assert.deepEqual(items.map((_, index) => memory.read(block, index, "datos")), items, key);
    }

    // Un real de 32 bits conserva unas 7 cifras: no es un error.
    const real = memory.reserve(types.REAL_32, 1);

    memory.write(real, 0, 0.1, "x");
    assert.equal(memory.read(real, 0, "x"), 0.10000000149011612);
});

test("un valor que no cabe se explica y no cambia lo que había", () => {
    const { memory, types } = createMemory();
    const cases = [
        ["INTEGER_32", 3.5, "«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3.5. Para quitar los decimales usa «Piso»."],
        ["INTEGER_32", 3e9, "«Entero32» guarda enteros de -2 147 483 648 a 2 147 483 647, y recibió 3000000000."],
        ["INTEGER_8", 128, "«Entero8» guarda enteros de -128 a 127, y recibió 128."],
        ["NATURAL_16", -1, "«Natural16» guarda enteros de 0 a 65 535, y recibió -1."],
        ["NATURAL_8", "7", "«Natural8» guarda enteros de 0 a 255, y recibió una cadena."],
        ["NATURAL_8", null, "«Natural8» guarda enteros de 0 a 255, y recibió NULO."],
        ["NATURAL_8", true, "«Natural8» guarda enteros de 0 a 255, y recibió VERDAD."],
        ["INTEGER_16", Infinity, "«Entero16» guarda enteros de -32 768 a 32 767, y recibió Infinity."],
        ["REAL_32", 1e300, "«Real32» guarda números de hasta 3.40e+38, y recibió 1e+300. «Real64» admite números mayores."],
        ["REAL_64", [1], "«Real64» guarda números, y recibió un arreglo."],
        ["BOOLEAN", 1, "«Logico» guarda VERDAD o FALSO, y recibió 1."],
        ["CHARACTER", "hola", "«Caracter» guarda una sola letra o un solo símbolo, y recibió una cadena con 4."],
        ["CHARACTER", "😀!", "«Caracter» guarda una sola letra o un solo símbolo, y recibió una cadena con 2."],
        ["CHARACTER", "", "«Caracter» guarda una sola letra o un solo símbolo, y recibió una cadena vacía."],
        ["CHARACTER", 5, "«Caracter» guarda una letra o un símbolo, y recibió 5."],
        ["POINTER", 4096, "«Puntero» guarda un puntero o NULO, y recibió 4096."]
    ];

    for (const [key, value, message] of cases) {
        const block = memory.reserve(types[key], 1, { isZeroed: true });
        const before = memory.read(block, 0, "x");

        failsWith(() => memory.write(block, 0, value, "x"), message);
        assert.equal(memory.read(block, 0, "x"), before);
    }
});

test("un puntero caducado se reconoce aunque otro bloque ocupe su dirección", () => {
    const { memory, types } = createMemory();
    const message = "«p» apunta a un bloque que se liberó en la línea 9. Se había reservado en la línea 4.";
    const first = memory.reserve(types.INTEGER_32, 100, {}, 4);
    const second = memory.move(first, 1, "datos + 1");
    const box = memory.reserve(types.POINTER, 1);

    memory.write(first, 1, 150, "datos");
    memory.write(box, 0, second, "caja");
    assert.equal(memory.read(second, 0, "p"), 150);
    assert.equal(memory.read(memory.read(box, 0, "caja"), 0, "p"), 150);

    memory.release(first, 9);

    const other = memory.reserve(types.INTEGER_32, 100, { isZeroed: true });

    assert.equal(other.address, first.address);
    // Directo, y también si el puntero estaba guardado dentro de la memoria.
    for (const pointer of [first, second, memory.read(box, 0, "caja")]) {
        failsWith(() => memory.read(pointer, 0, "p"), message);
        failsWith(() => memory.write(pointer, 0, 1, "p"), message);
        failsWith(() => memory.move(pointer, 1, "p"), message);
    }
    assert.equal(memory.read(other, 1, "otro"), 0);
});

test("liberar exige el comienzo de un bloque sin liberar; NULO no hace nada", () => {
    const { memory, types } = createMemory();
    const block = memory.reserve(types.INTEGER_32, 5, {}, 4);

    failsWith(() => memory.release(memory.move(block, 3, "p")),
        "«Liberar» necesita el comienzo del bloque, y recibió un puntero a su elemento 3.");
    failsWith(() => memory.release(5), "«Liberar» necesita un puntero, y recibió un número.");

    memory.release(null);
    assert.equal(memory.blocks().length, 1);
    memory.release(block, 9);
    failsWith(() => memory.release(block), "Este bloque ya se liberó en la línea 9. Se había reservado en la línea 4.");
    assert.equal(memory.blocks().length, 0);
});

test("los límites son los del bloque, contados desde el puntero", () => {
    const { memory, types } = createMemory();
    const block = memory.reserve(types.INTEGER_32, 5, { isZeroed: true });
    const middle = memory.move(block, 3, "p");
    const end = memory.move(block, 5, "p");
    const single = memory.reserve(types.INTEGER_32, 1);

    memory.write(middle, -1, 7, "p");
    assert.equal(memory.read(block, 2, "datos"), 7);
    assert.equal(end.address - block.address, 20);

    failsWith(() => memory.read(block, 10, "datos"), "El índice 10 está fuera del bloque «datos», que tiene 5 elementos: del 0 al 4.");
    failsWith(() => memory.read(block, -1, "datos"), "El índice -1 está fuera del bloque «datos», que tiene 5 elementos: del 0 al 4.");
    failsWith(() => memory.read(single, 1, "x"), "El índice 1 está fuera del bloque «x», que tiene 1 elemento: el 0.");
    failsWith(() => memory.read(middle, 2, "p"), "«p[2]» está fuera del bloque, que tiene 5 elementos: del 0 al 4. «p» apunta a su elemento 3.");
    failsWith(() => memory.read(end, 0, "p"), "«p[0]» está fuera del bloque, que tiene 5 elementos: del 0 al 4. «p» apunta justo después del último.");
    failsWith(() => memory.move(block, 6, "p"), "El puntero quedaría en el elemento 6 de un bloque que tiene 5 elementos: del 0 al 4. Sólo puede llegar hasta justo después del último.");
    failsWith(() => memory.move(block, 0.5, "p"), "Un puntero avanza un número entero de elementos, y recibió 0.5.");
    failsWith(() => memory.read(block, 1.5, "datos"), "El índice de «datos» debe ser un número entero, y es 1.5.");
    failsWith(() => memory.read(block, "1", "datos"), "El índice de «datos» debe ser un número entero, y es una cadena. Conviértela con «ANumero».");
    failsWith(() => memory.read(null, 0, "datos"), "«datos» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]».");
    assert.equal(memory.reserve(types.INTEGER_32, 1).toString(), "0x1030");
});

test("leer sin inicializar es un error, también con lo que dejó el bloque anterior", () => {
    const { memory, types } = createMemory();
    const message = "«datos[2]» no tiene ningún valor todavía. «ReservarEnCero» da un bloque lleno de ceros.";
    const old = memory.reserve(types.INTEGER_32, 4, { isZeroed: true });

    memory.release(old);

    const block = memory.reserve(types.INTEGER_32, 4);

    assert.equal(block.address, old.address);
    failsWith(() => memory.read(block, 2, "datos"), message);
    memory.write(block, 1, 5, "datos");
    failsWith(() => memory.read(block, 2, "datos"), message);

    // El redondeo a 16 bytes no da valor a lo que llega al crecer.
    const zeroed = memory.reserve(types.INTEGER_32, 1, { isZeroed: true });

    failsWith(() => memory.read(memory.resize(zeroed, 4), 2, "datos"), message);
});

test("redimensionar conserva los datos y deja de valer el puntero anterior, se mueva o no", () => {
    const { memory, types } = createMemory();
    const stale = "«p» apunta al bloque de antes de «Redimensionar», en la línea 7. Usa el puntero que devolvió esa llamada.";
    const first = memory.reserve(types.INTEGER_32, 4);

    [1, 2, 3, 4].forEach((value, index) => memory.write(first, index, value, "p"));

    const grown = memory.resize(first, 8, 7);

    assert.equal(grown.address, first.address);
    failsWith(() => memory.read(first, 0, "p"), stale);
    failsWith(() => memory.release(first), "Este bloque es el de antes de «Redimensionar», en la línea 7. Usa el puntero que devolvió esa llamada.");

    // Con otro bloque detrás, tiene que mudarse.
    memory.reserve(types.INTEGER_32, 1);

    const moved = memory.resize(grown, 100);

    assert.notEqual(moved.address, grown.address);
    assert.deepEqual([0, 1, 2, 3].map(index => memory.read(moved, index, "p")), [1, 2, 3, 4]);

    const shrunk = memory.resize(moved, 2);

    failsWith(() => memory.read(shrunk, 2, "p"), "El índice 2 está fuera del bloque «p», que tiene 2 elementos: del 0 al 1.");
    // Lo que se recortó no reaparece al volver a crecer.
    failsWith(() => memory.read(memory.resize(shrunk, 4), 2, "p"),
        "«p[2]» no tiene ningún valor todavía. «ReservarEnCero» da un bloque lleno de ceros.");
});

test("la memoria crece según se necesita y el límite da NULO sin perder nada", () => {
    const { memory, types } = createMemory({ limit: 1 << 20 });

    assert.deepEqual(memory.measure(), { limit: 1 << 20, acquired: 65536, reusable: 61440, inUse: 0, peak: 0 });

    const block = memory.reserve(types.INTEGER_32, 100000);

    memory.write(block, 99999, 42, "datos");
    assert.equal(memory.measure().acquired, 404096);
    assert.equal(memory.reserve(types.INTEGER_32, 200000), null);
    assert.equal(memory.resize(block, 1e9), null);
    assert.equal(memory.reserve(types.REAL_64, Number.MAX_SAFE_INTEGER), null);
    assert.equal(memory.read(block, 99999, "datos"), 42);
    assert.equal(memory.measure().inUse, 400000);

    memory.release(block);
    assert.deepEqual([memory.measure().inUse, memory.measure().peak], [0, 400000]);
    assert.deepEqual(memory.holes(), [{ address: 4096, size: 400000 }]);
});

test("la alineación pedida se cumple, y una cantidad o una alineación sin sentido se explica", () => {
    const { memory, types } = createMemory();

    memory.reserve(types.INTEGER_8, 1);
    for (const alignment of [1, 8, 16, 64, 4096]) {
        assert.equal(memory.reserve(types.INTEGER_32, 3, { alignment }).address % alignment, 0);
    }
    for (const alignment of [0, 3, 48, -16, 1.5, "64", null]) {
        assert.throws(() => memory.reserve(types.INTEGER_32, 1, { alignment }), /^CLRSUserError: La alineación debe ser una potencia de dos/u);
    }
    for (const [count, text] of [[0, "0"], [-1, "-1"], [2.5, "2.5"], ["3", "una cadena"], [undefined, "NULO"], [NaN, "NaN"]]) {
        failsWith(() => memory.reserve(types.INTEGER_32, count), `«Reservar» necesita una cantidad entera mayor que cero, y recibió ${text}.`);
    }
});

test("cada pieza viaja como texto en el programa: no depende de su módulo", () => {
    const { memory, types } = createMemoryFromSource();
    const box = memory.reserve(types.POINTER, 2, { isZeroed: true }, 1);
    const block = memory.reserve(types.CHARACTER, 40000);

    memory.write(block, 39999, "ñ", "texto");
    memory.write(box, 1, block, "caja");
    assert.equal(memory.read(memory.read(box, 1, "caja"), 39999, "texto"), "ñ");
    assert.equal(memory.read(box, 0, "caja"), null);
    memory.release(block, 2);
    assert.throws(() => memory.read(memory.read(box, 1, "caja"), 0, "p"), /se liberó en la línea 2/u);
});

/**
 * Miles de operaciones al azar contra `MemoryModel`: misma dirección, mismos huecos,
 * mismas medidas y mismo contenido. `CLRS_MEMORY_SEED` y `CLRS_MEMORY_COUNT` eligen
 * otras y más.
 */
test("coincide con un modelo sencillo en operaciones al azar", () => {
    const first = Number(process.env.CLRS_MEMORY_SEED ?? 1);
    const count = Number(process.env.CLRS_MEMORY_COUNT ?? 12);
    let failures = 0;

    for (let seed = first; seed < first + count; seed += 1) {
        failures += contrast(createRandom(seed), `semilla ${seed}`);
    }
    // Se llega al límite de la memoria, no sólo se rodea.
    assert.ok(failures > 0);
});

function contrast(random, context) {
    const limit = pick(random, [1 << 17, 200000 - 200000 % 16, 1 << 19]);
    const { memory, types } = createMemory({ limit });
    const model = new MemoryModel(limit);
    /** Cada puntero del programa, con el bloque del modelo o null si caducó. */
    const pointers = [];
    const keys = Object.keys(types);
    let failures = 0;
    const adopt = (pointer, block) => {
        assert.equal(pointer?.address ?? null, block?.address ?? null, context);
        if (block === null) { failures += 1; } else { pointers.push({ pointer, block, index: 0 }); }
    };
    const expire = block => { for (const entry of pointers) { if (entry.block === block) { entry.block = null; } } };
    // Muchos pequeños, donde importa el redondeo a 16 bytes, y algunos grandes.
    const orderOf = ({ block, index }, step) => block.items[index + step];
    const amount = () => random() < 0.5 ? Math.ceil(random() * 20) : Math.ceil(random() ** 4 * 6000) + 1;
    /** Cada lectura da un puntero nuevo, que lleva al mismo sitio y, si caducó, lo explica igual. */
    const assertValue = (actual, expected) => {
        if (actual?.isMemoryPointer && expected?.isMemoryPointer) {
            assert.ok(memory.isSame(actual, expected), context);
            assert.equal(memory.describeEnd(actual), memory.describeEnd(expected), context);
        } else {
            assert.equal(actual, expected, context);
        }
    };

    /** Copiar, rellenar, buscar y comparar entre dos punteros a bloques del mismo tipo. */
    function contrastZones(target, source) {
        const room = Math.min(target.block.items.length - target.index, source.block.items.length - source.index);
        const count = Math.floor(random() * (Math.min(room, 60) + 1));
        const overlaps = target.block === source.block && count > 0 && Math.abs(target.index - source.index) < count;
        const values = Array.from({ length: count }, (_, step) => orderOf(source, step));
        const { key } = target.block;
        const sample = () => key === "POINTER" ? pick(random, [null, target.pointer]) : SAMPLES[key](random);
        const isEqual = (left, right) => key !== "POINTER" || left === null || right === null ? left === right : memory.isSame(left, right);

        assert.equal(memory.isSame(target.pointer, source.pointer), target.block === source.block && target.index === source.index, context);
        if (target.block === source.block) {
            assert.equal(memory.distance(target.pointer, source.pointer), target.index - source.index, context);
        } else {
            assert.throws(() => memory.distance(target.pointer, source.pointer), /bloques distintos/u, context);
        }

        switch (Math.floor(random() * 4)) {
            case 0:
                if (overlaps) { assert.throws(() => memory.copy(target.pointer, source.pointer, count), /zonas que se pisan/u, context); }
                memory.copy(target.pointer, source.pointer, count, { allowsOverlap: overlaps });
                target.block.items.splice(target.index, count, ...values);
                values.forEach((item, step) => {
                    if (item === EMPTY) { assert.throws(() => memory.read(target.pointer, step, "p"), /ningún valor/u, context); }
                    else { assertValue(memory.read(target.pointer, step, "p"), item); }
                });
                break;
            case 1: {
                const value = sample();

                memory.fill(target.pointer, value, count);
                target.block.items.fill(value, target.index, target.index + count);
                break;
            }
            case 2: {
                const value = values.length > 0 && random() < 0.7 && values.at(-1) !== EMPTY ? values.at(-1) : sample();
                const found = values.findIndex(item => item === EMPTY || isEqual(item, value));
                const search = () => memory.find(source.pointer, value, count);

                if (found >= 0 && values[found] === EMPTY) { assert.throws(search, /elemento sin valor/u, context); }
                else if (found < 0) { assert.equal(search(), null, context); }
                else { assert.equal(memory.distance(search(), source.pointer), found, context); }
                break;
            }
            default: {
                const step = values.findIndex((item, index) =>
                    item === EMPTY || orderOf(target, index) === EMPTY || !isEqual(item, orderOf(target, index)));
                const check = () => memory.compare(target.pointer, source.pointer, count);

                if (step >= 0 && (values[step] === EMPTY || orderOf(target, step) === EMPTY)) { assert.throws(check, /elemento sin valor/u, context); }
                else if (step < 0) { assert.equal(check(), 0, context); }
                else {
                    assert.notEqual(check(), 0, context);
                    if (typeof values[step] === "number") { assert.equal(check(), orderOf(target, step) < values[step] ? -1 : 1, context); }
                }
            }
        }
    }

    for (let step = 0; step < 600; step += 1) {
        const live = pointers.filter(entry => entry.block !== null);
        const entry = live.length > 0 ? pick(random, live) : null;
        const action = random();

        if (entry === null || action < 0.22) {
            const key = pick(random, keys);
            const options = { isZeroed: random() < 0.3, alignment: pick(random, [1, 16, 16, 16, 64, 1024]) };
            const size = amount();

            adopt(memory.reserve(types[key], size, options), model.reserve(key, types[key].size, size, options));
        } else if (action < 0.34 && entry.index === 0) {
            memory.release(entry.pointer);
            model.remove(entry.block);
            expire(entry.block);
        } else if (action < 0.42 && entry.index === 0) {
            const size = random() < 0.2 ? entry.block.items.length * 4 : amount();
            const block = model.resize(entry.block, size);
            const pointer = memory.resize(entry.pointer, size);

            if (block !== null) { expire(entry.block); }
            adopt(pointer, block);
        } else if (action < 0.62 && action >= 0.5) {
            // La mitad de las veces, dos zonas cercanas del mismo bloque: suelen pisarse.
            const index = Math.min(entry.block.items.length, Math.max(0, entry.index + Math.floor(random() * 13) - 6));

            contrastZones(entry, random() < 0.5
                ? { pointer: memory.move(entry.pointer, index - entry.index), block: entry.block, index }
                : pick(random, live.filter(({ block }) => block.key === entry.block.key)));
        } else if (action < 0.5) {
            const target = Math.floor(random() * (entry.block.items.length + 1));

            pointers.push({ pointer: memory.move(entry.pointer, target - entry.index, "p"), block: entry.block, index: target });
        } else {
            const position = Math.floor(random() * entry.block.items.length);
            const index = position - entry.index;

            if (random() < 0.6) {
                const chosen = pick(random, pointers);
                const value = entry.block.key === "POINTER"
                    ? pick(random, [null, chosen.pointer])
                    : SAMPLES[entry.block.key](random);

                memory.write(entry.pointer, index, value, "p");
                entry.block.items[position] = value;
            }

            const expected = entry.block.items[position];

            if (expected === EMPTY) { assert.throws(() => memory.read(entry.pointer, index, "p"), /ningún valor todavía/u, context); }
            else { assertValue(memory.read(entry.pointer, index, "p"), expected); }
        }

        const stale = pointers.find(({ block }) => block === null);

        if (stale) { assert.throws(() => memory.read(stale.pointer, 0, "p"), /se liberó en|de antes de/u, context); }
        if (step % 10 === 0) {
            const holes = model.holes();

            assert.deepEqual(memory.holes(), holes, context);
            assert.deepEqual(memory.measure(), {
                limit, acquired: model.capacity, reusable: holes.reduce((sum, { size }) => sum + size, 0),
                inUse: model.inUse, peak: model.peak
            }, context);
        }
    }

    // Todo el contenido, también lo que se mudó o quedó sin escribir.
    for (const { pointer, block, index } of pointers) {
        for (const [position, item] of block?.items.slice(0, 40).entries() ?? []) {
            const read = () => memory.read(pointer, position - index, "p");

            if (item === EMPTY) { assert.throws(read, /ningún valor todavía/u, context); }
            else { assertValue(read(), item); }
        }
    }

    return failures;
}
