import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import v8 from "node:v8";
import vm from "node:vm";

import { createMemoryBytes } from "../src/runtime/memory/MemoryBytes.js";
import { createMemorySpace } from "../src/runtime/memory/MemorySpace.js";
import { createStructureType } from "../src/language/StructureType.js";
import { createMemory } from "./support/MemoryHarness.js";
import { run } from "./support/MemoryPrograms.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** Cómo se guarda la memoria por dentro: sin gastar de más, y sin que se note en lo que hace. */

const SEGMENT = 2 ** 20;
/** Las fichas que caben en una página, y las reservas de un grupo del historial, son menos que esto. */
const MANY = 12000;

const createNode = types => createStructureType("Nodo", [["clave", types.INTEGER_32], ["siguiente", types.POINTER]]);

v8.setFlagsFromString("--expose-gc");

const collectGarbage = vm.runInNewContext("gc");

/** Los bytes que ocupan los objetos y los buffers de JavaScript. */
function measureProcess() {
    collectGarbage();
    collectGarbage();

    const { heapUsed, arrayBuffers } = process.memoryUsage();

    return heapUsed + arrayBuffers;
}

// Direcciones --------------------------------------------------------------------------------------------------

test("con miles de huecos se elige siempre el primero donde cabe", () => {
    const random = createRandom(5);
    const integer = limit => Math.floor(random() * limit);
    const space = createMemorySpace({ limit: 2 ** 24 });
    /** Lo mismo con una lista sencilla de huecos `[dirección, tamaño]`. */
    let holes = [[4096, 65536 - 4096]];
    let capacity = 65536;
    const release = (address, size) => {
        holes.push([address, size]);
        holes.sort(([left], [right]) => left - right);
        holes = holes.reduce((joined, [start, length]) => {
            const last = joined.at(-1);

            if (last !== undefined && last[0] + last[1] === start) { last[1] += length; } else { joined.push([start, length]); }

            return joined;
        }, []);
    };
    const reserve = size => {
        const hole = holes.find(([, available]) => available >= size);

        if (hole === undefined) {
            const [start, available] = holes.at(-1) ?? [capacity, 0];
            const next = Math.max(capacity * 2, (start + available === capacity ? start : capacity) + size);

            release(capacity, next - capacity);
            capacity = next;

            return reserve(size);
        }

        const [address] = hole;

        hole[0] += size;
        hole[1] -= size;
        holes = holes.filter(([, available]) => available > 0);

        return address;
    };
    const live = [];
    let most = 0;

    for (let count = 0; count < 6000; count += 1) { live.push([space.reserve(16), 16]); reserve(16); }
    for (let step = 0; step < 6000; step += 1) {
        if (random() < (step < 3000 ? 0.75 : 0.3) && live.length > 0) {
            const [[address, size]] = live.splice(integer(live.length), 1);

            space.release(address, size);
            release(address, size);
        } else {
            const size = 16 * (1 + integer(random() < 0.9 ? 4 : 200));
            const address = space.reserve(size);

            assert.equal(address, reserve(size), `paso ${step}`);
            live.push([address, size]);
        }
        most = Math.max(most, holes.length);
        if (step % 200 === 0) {
            assert.deepEqual(space.holes(), holes.map(([address, size]) => ({ address, size })), `paso ${step}`);
            assert.deepEqual(space.measure(), { limit: 2 ** 24, acquired: capacity, reusable: holes.reduce((sum, [, size]) => sum + size, 0) });
        }
    }
    // Bastantes para que los grupos se partan.
    assert.ok(most > 1000, `${most} huecos`);

    // Al liberarlo todo desaparecen, y lo que queda sigue sirviendo.
    while (live.length > 0) {
        const [[address, size]] = live.splice(integer(live.length), 1);

        space.release(address, size);
        release(address, size);
        if (live.length % 500 === 0) { assert.deepEqual(space.holes(), holes.map(([start, length]) => ({ address: start, size: length }))); }
    }
    for (const size of [16, 4096, 2 ** 20, 32]) { assert.equal(space.reserve(size), reserve(size)); }
});

test("un hueco nuevo queda en su sitio, sea cual sea su posición entre los demás", () => {
    // Con 256 huecos el grupo está lleno y el siguiente lo parte.
    for (let position = 0; position <= 256; position += 1) {
        const space = createMemorySpace({ limit: 2 ** 20 });
        const parts = Array.from({ length: 520 }, () => space.reserve(16));
        const chosen = parts.filter((_, index) => index % 2 === 1).slice(0, 256);

        for (const [index, address] of chosen.entries()) { if (index !== position) { space.release(address, 16); } }
        if (position < 256) { space.release(chosen[position], 16); }

        const last = parts.at(-1) + 16;

        assert.deepEqual(space.holes(), [...chosen.map(address => ({ address, size: 16 })), { address: last, size: 65536 - last }], `posición ${position}`);
    }
});

test("el último bloque crece donde está, aunque haya que pedir más memoria", () => {
    const { memory, types } = createMemory();

    memory.reserve(types.INTEGER_8, 100);

    const last = memory.reserve(types.INTEGER_8, 50000);
    const grown = memory.resize(last, 200000);

    assert.equal(grown.address, last.address);
    assert.equal(memory.measure().acquired, 4096 + 112 + 200000);
    // Con otro detrás ya no puede.
    memory.reserve(types.INTEGER_8, 1);
    assert.notEqual(memory.resize(grown, 200001).address, last.address);
});

// Bytes --------------------------------------------------------------------------------------------------------

test("lo que admite cada tipo es justo lo que se guarda", () => {
    const { types } = createMemory();
    const bytes = createMemoryBytes();
    const values = [
        0, -0, 1, -1, 0.5, 127, 128, -128, -129, 255, 256, 32767, 32768, -32768, -32769, 65535, 65536, 2 ** 31 - 1, 2 ** 31, -(2 ** 31), -(2 ** 31) - 1,
        2 ** 32 - 1, 2 ** 32, 2 ** 53, 1e300, -1e300, 3.5e38, 5e-324, NaN, Infinity, -Infinity, true, false, "a", "ñ", "😀", "ab", "", "😀a", "\ud83d", null, undefined, [], [1], {}
    ];

    bytes.occupy(4096, 16);
    for (const type of Object.values(types).filter(({ isPointer }) => !isPointer)) {
        for (const value of values) {
            const isStored = bytes.store(type.format, 4096, value);

            assert.equal(isStored, type.explain(value) === null, `${type.name} ${String(value)}`);
            if (isStored) {
                assert.equal(bytes.load(type.format, 4096), type.format === "float32" ? Math.fround(value) : value === 0 && type.format !== "float64" ? 0 : value, `${type.name} ${String(value)}`);
            }
        }
    }
});

test("copiar entre segmentos, también si las zonas se pisan, conserva lo que tiene valor y lo que no", () => {
    const random = createRandom(9);
    const integer = limit => Math.floor(random() * limit);

    for (const [format, size] of [["uint8", 1], ["int16", 2], ["int32", 4], ["float64", 8]]) {
        const bytes = createMemoryBytes();
        const start = SEGMENT - 4096;
        const model = new Map();
        // Alrededor de las dos fronteras que hay en la zona.
        const near = () => pick(random, [SEGMENT, 2 * SEGMENT]) + (integer(400) - 200) * size;

        assert.ok(bytes.occupy(start, SEGMENT + 8192));
        for (let step = 0; step < 1500; step += 1) {
            if (random() < 0.6) {
                const address = near();

                bytes.store(format, address, step % 100);
                model.set(address, step % 100);
            } else {
                const count = integer(150);
                const source = near();
                const target = random() < 0.7 ? source + (integer(60) - 30) * size : near();
                const items = Array.from({ length: count }, (_, index) => model.get(source + index * size));

                bytes.copy(target, source, count * size, size);
                items.forEach((item, index) => { if (item === undefined) { model.delete(target + index * size); } else { model.set(target + index * size, item); } });
            }
        }
        for (const border of [SEGMENT, 2 * SEGMENT]) {
            for (let address = border - 400 * size; address < border + 400 * size; address += size) {
                assert.equal(bytes.load(format, address), model.get(address), `${format} ${address}`);
            }
        }
    }
});

test("si el equipo no tiene más memoria, la reserva da NULO y todo sigue como estaba", () => {
    const { ArrayBuffer: RealBuffer } = globalThis;
    const { memory, types } = createMemory();
    const small = memory.reserve(types.INTEGER_32, 4, { isZeroed: true });
    let available = 3;

    globalThis.ArrayBuffer = class {
        constructor(size) {
            if (available === 0) { throw new RangeError("Array buffer allocation failed"); }
            available -= 1;

            return new RealBuffer(size);
        }
    };
    try {
        const before = memory.measure();

        assert.equal(memory.reserve(types.NATURAL_8, 10 * SEGMENT), null);
        assert.equal(memory.resize(small, 3 * SEGMENT), null);
        assert.throws(() => memory.reserve(types.NATURAL_8, 10 * SEGMENT, { isOwned: true }), /No hay memoria para los 10 485 760 bytes/u);
        assert.deepEqual([memory.measure().inUse, memory.measure().peak, memory.blocks().length], [before.inUse, before.peak, 1]);
        assert.equal(memory.read(small, 3, "x"), 0);

        // Lo que se llegó a pedir se puede usar para otra cosa.
        const large = memory.reserve(types.NATURAL_8, 2 * SEGMENT);

        memory.write(large, 2 * SEGMENT - 1, 7, "x");
        assert.equal(memory.read(large, 2 * SEGMENT - 1, "x"), 7);

        // Y lo que sobra se devuelve: de los doce segmentos que consiguió se guardan cuatro.
        const { arrayBuffers } = process.memoryUsage();

        available = 12;
        assert.equal(createMemoryBytes().occupy(0, 20 * SEGMENT), false);
        assert.ok(process.memoryUsage().arrayBuffers - arrayBuffers < 5 * SEGMENT);
    } finally {
        globalThis.ArrayBuffer = RealBuffer;
    }
});

// Bloques ------------------------------------------------------------------------------------------------------

test("cada bloque caducado explica cómo terminó, aunque su sitio lo hayan ocupado otros muchos", () => {
    const { memory, types } = createMemory();
    const node = createNode(types);
    const random = createRandom(3);
    const box = memory.reserve(types.POINTER, MANY);
    let pointers = Array.from({ length: MANY }, (_, index) => ({ pointer: memory.reserve(node, 1, {}, 1 + index % 7), from: 1 + index % 7, until: null }));

    pointers.forEach(({ pointer }, index) => { memory.write(box, index, pointer, "caja"); });
    // Cada uno termina en una de veinte líneas, sin ningún orden.
    pointers.forEach(entry => {
        entry.until = 100 + Math.floor(random() * 20);
        if (random() < 0.5) { memory.release(entry.pointer, entry.until); } else { entry.next = memory.resize(entry.pointer, 2, entry.until); }
    });

    const others = Array.from({ length: MANY }, () => memory.reserve(node, 1, { isZeroed: true }));

    for (const [index, { pointer, from, until, next }] of pointers.entries()) {
        const message = next === undefined
            ? `«p» apunta a un bloque que se liberó en la línea ${until}. Se había reservado en la línea ${from}.`
            : `«p» apunta al bloque de antes de «Redimensionar», en la línea ${until}. Usa el puntero que devolvió esa llamada.`;

        // El de una variable y el que estaba guardado dentro de la memoria.
        for (const stale of [pointer, memory.read(box, index, "caja")]) {
            assert.throws(() => memory.readField(stale, "clave", "p"), error => error.message === message, message);
        }
    }

    // Al soltar los punteros guardados, y todo lo demás, no queda nada.
    memory.release(box);
    [...others, ...pointers.flatMap(({ next }) => next ?? [])].forEach(pointer => { memory.release(pointer); });
    pointers = null;
    assert.deepEqual([memory.measure().inUse, memory.countBlocks(), memory.holes().length], [0, 0, 1]);
});

test("un puntero que no cabe en ocho bytes se guarda entero", () => {
    const { memory, types } = createMemory();
    const node = createNode(types);
    const data = memory.reserve(types.INTEGER_32, 3, {}, 1);
    const item = memory.reserve(node, 1);
    const old = memory.reserve(node, 1, {}, 2);

    memory.release(old, 3);

    const special = {
        "justo después del último": memory.move(data, 3),
        "fuera, tras un recorrido": memory.move(data, -5, null, true),
        "un campo": memory.pointToField(item, "clave", "x"),
        "el final de un campo": memory.move(memory.pointToField(item, "clave", "x"), 1),
        "caducado antes de guardarse": old
    };
    const box = memory.reserve(types.POINTER, 10, { isZeroed: true });

    for (const [name, pointer] of Object.entries(special)) {
        memory.write(box, 0, pointer, "caja");
        memory.copy(memory.move(box, 5), box, 1);

        const loaded = memory.read(box, 5, "caja");

        assert.ok(memory.isSame(loaded, pointer), name);
        assert.deepEqual([String(loaded), memory.describeEnd(loaded)], [String(pointer), memory.describeEnd(pointer)], name);
    }
    // Al sobrescribirlos, su sitio vuelve a servir.
    memory.fill(box, null, 10);
    assert.equal(memory.read(box, 5, "caja"), null);
});

test("la lista de bloques va por orden de reserva, aunque las fichas se vuelvan a usar", () => {
    const { memory, types } = createMemory();
    const pointers = Array.from({ length: 12 }, (_, index) => memory.reserve(types.INTEGER_32, 1, {}, index));

    // Las fichas libres se reparten en otro orden.
    for (const index of [7, 2, 9, 4]) { memory.release(pointers[index]); }
    for (let index = 12; index < 18; index += 1) { memory.reserve(types.INTEGER_32, 1, {}, index); }

    const places = [0, 1, 3, 5, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17];

    assert.deepEqual(memory.blocks().map(({ place }) => place), places);
    assert.deepEqual(memory.blocks(5).map(({ place }) => place), places.slice(-5));
    assert.equal(memory.countBlocks(), places.length);
});

test("un préstamo que quedó activo tras un error no se confunde con el bloque que usa ahora su ficha", () => {
    const { memory, types, owners } = createMemory();
    const node = createNode(types);
    const scope = owners.openOwners();
    const reserve = () => memory.reserve(node, 1, { isOwned: true });
    const first = memory.reserve(node, 1, { isOwned: true });
    const lent = scope.set("p", memory.lend(first, true, 1));

    // Un error deshace las variables de dentro, y `p` es de fuera.
    memory.drop(first);

    const container = scope.set("c", reserve());

    memory.writeField(container, "siguiente", reserve(), "c");
    assert.equal(memory.countBlocks(), 2);
    memory.writeField(container, "clave", 1, "c");
    assert.throws(() => memory.readField(lent, "clave", "p"), /«p» apunta a un bloque que se liberó solo/u);
    memory.endLoan(lent);
    memory.release(container);
    assert.equal(memory.countBlocks(), 0);
});

test("sobrescribir un campo cuyo bloque ya se liberó no depende de lo que haya prestado", () => {
    const { memory, types, owners } = createMemory();
    const node = createNode(types);
    const scope = owners.openOwners();
    const reserve = options => memory.reserve(node, 1, { isOwned: true, ...options });
    const first = scope.set("a", reserve());

    memory.writeField(first, "siguiente", reserve(), "a");
    memory.writeField(memory.readField(first, "siguiente", "a"), "siguiente", reserve(), "a.siguiente");
    scope.set("p", memory.lend(scope.set("s", reserve({ isShared: true })), false, 1));
    memory.release(memory.readField(first, "siguiente", "a"), 2);
    memory.writeField(first, "siguiente", null, "a");
    assert.equal(memory.readField(first, "siguiente", "a"), null);
    scope.close();
    assert.equal(memory.countBlocks(), 0);
});

test("una zona no puede empezar antes de su bloque", () => {
    const { memory, types } = createMemory();
    const before = memory.reserve(types.INTEGER_32, 4, { isZeroed: true });
    const data = memory.reserve(types.INTEGER_32, 4, { isZeroed: true });
    const other = memory.reserve(types.INTEGER_32, 4, { isZeroed: true });
    // Donde queda un puntero que recorrió su bloque hacia atrás.
    const outside = memory.move(data, -1, null, true);
    const message = name => `«${name}» empezaría en el elemento -1 de un bloque que tiene 4 elementos: del 0 al 3.`;
    const fails = (operation, name) => assert.throws(operation, error => error.message === message(name));

    memory.fill(other, 9, 4);
    fails(() => memory.copy(outside, other, 1), "CopiarMemoria");
    fails(() => memory.copy(other, outside, 2, { allowsOverlap: true, name: "MoverMemoria" }), "MoverMemoria");
    fails(() => memory.fill(outside, 9, 1), "RellenarMemoria");
    fails(() => memory.compare(outside, other, 1), "CompararMemoria");
    fails(() => memory.find(outside, 9, 1), "BuscarEnMemoria");
    // Sin elementos no llega a tocar nada.
    memory.copy(outside, other, 0);
    assert.deepEqual([0, 1, 2, 3].map(index => memory.read(before, index, "x")), [0, 0, 0, 0]);
});

// Lo que gasta --------------------------------------------------------------------------------------------------

test("un nodo de 16 bytes gasta poco más de lo que mide, y al liberarlo se devuelve", () => {
    const { memory, types } = createMemory();
    const node = createNode(types);
    const count = 200000;
    let list = null;
    const start = measureProcess();

    for (let index = 0; index < count; index += 1) {
        const next = memory.reserve(node, 1, {}, 1);

        memory.writeField(next, "clave", index, "x");
        memory.writeField(next, "siguiente", list, "x");
        list = next;
    }

    const perNode = (measureProcess() - start) / count;

    // Sus 16 bytes, 2 de marcas y 24 de ficha, más lo que sobra en el último segmento y en la última página.
    assert.ok(perNode < 56, `${perNode.toFixed(1)} bytes por nodo`);

    const { arrayBuffers } = process.memoryUsage();

    while (list !== null) {
        const next = memory.readField(list, "siguiente", "x");

        memory.release(list, 2);
        list = next;
    }
    // En el momento, sin esperar al recolector de JavaScript: sus datos y sus fichas.
    assert.ok(arrayBuffers - process.memoryUsage().arrayBuffers > 40 * count - 6 * SEGMENT, "vuelve casi todo");
});

test("con dueños y préstamos gasta lo mismo, y recorrer la lista no deja nada", () => {
    const { memory, types, owners } = createMemory();
    const node = createNode(types);
    const scope = owners.openOwners();
    const count = 100000;
    const start = measureProcess();
    let list = null;

    for (let index = 0; index < count; index += 1) {
        const turn = owners.openOwners();
        const next = turn.set("x", memory.reserve(node, 1, { isOwned: true }, 1));

        memory.writeField(next, "clave", index, "x");
        memory.writeField(next, "siguiente", memory.transfer(list, "lista", 2), "x");
        list = scope.set("lista", memory.transfer(next, "x", 3));
        turn.close();
    }

    const built = measureProcess() - start;

    assert.ok(built / count < 60, `${(built / count).toFixed(1)} bytes por nodo`);

    let lent = scope.set("p", memory.lend(list, false, 4));

    // Hasta el último nodo, con su préstamo todavía activo.
    for (let index = 1; index < count; index += 1) { lent = scope.set("p", memory.lend(memory.readField(lent, "siguiente", "p"), false, 5)); }
    assert.equal(memory.readField(lent, "clave", "p"), 0);
    assert.ok(measureProcess() - start < built + SEGMENT, "los préstamos que terminan no se quedan");
    scope.close();
    assert.equal(memory.countBlocks(), 0);
    assert.ok(measureProcess() - start < 6 * SEGMENT, "vuelve casi todo");
});

test("reservar y liberar muchas veces no hace crecer nada", () => {
    const { memory, types } = createMemory();
    const random = createRandom(1);
    // Más bloques de los que caben en una página de fichas, y un puntero guardado a cada uno.
    const box = memory.reserve(types.POINTER, 8000, { isZeroed: true });
    const window = Array.from({ length: 8000 }, () => memory.reserve(types.INTEGER_32, 1));
    const turn = count => {
        for (let index = 0; index < count; index += 1) {
            const position = Math.floor(random() * window.length);

            // Desde varias líneas y en cualquier orden.
            memory.release(window[position], 10 + Math.floor(random() * 4));
            window[position] = memory.reserve(types.INTEGER_32, 1 + index % 5, {}, 1 + index % 3);
            memory.write(box, position, window[position], "caja");
        }
    };

    turn(40000);

    const start = measureProcess();

    turn(300000);
    // Recordar cómo terminó cada una de las reservas cuesta un cuarto de byte.
    assert.ok(measureProcess() - start < SEGMENT / 2, `${measureProcess() - start} bytes`);
});

test("un bloque enorme no ocupa memoria del equipo hasta que se usa, y la devuelve al liberarlo", () => {
    const { memory, types } = createMemory();
    const size = 300 * SEGMENT;
    const { rss, arrayBuffers } = process.memoryUsage();
    const block = memory.reserve(types.NATURAL_8, size);

    memory.write(block, size - 1, 1, "x");
    assert.ok(process.memoryUsage().rss - rss < size / 4, "reservado");
    for (let index = 0; index < size; index += 4096) { memory.write(block, index, 1, "x"); }
    assert.ok(process.memoryUsage().rss - rss > size / 2, "usado");
    memory.release(block);
    // Sin esperar al recolector de JavaScript. Cuándo lo descuenta `rss` depende de cada sistema.
    assert.ok(process.memoryUsage().arrayBuffers - arrayBuffers < 8 * SEGMENT, "liberado");
});

test("los programas de la comparación dan lo mismo con arreglos y con la biblioteca, y no dejan nada", async () => {
    const folder = new URL("../scripts/memory/programs/", import.meta.url);
    const files = readdirSync(folder).filter(file => file.endsWith(".clrs"));
    const results = await Promise.all(files.map(async file => {
        const source = readFileSync(new URL(file, folder), "utf8");

        assert.match(source, /\n {4}n = \d+\r?\n/u, file);

        return { file, ...await run(source.replace(/\n {4}n = \d+/u, "\n    n = 3000")) };
    }));
    const outputs = Map.groupBy(results, ({ file }) => file.split(".")[0]);

    assert.equal(outputs.size, 6);
    for (const [name, variants] of outputs) {
        assert.ok(variants.length > 1 && variants[0].output[0].length > 0, name);
        for (const { file, output, errors } of variants) { assert.deepEqual([output, errors], [variants[0].output, []], file); }
    }
});
