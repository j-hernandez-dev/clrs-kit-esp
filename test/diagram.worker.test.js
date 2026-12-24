import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElkLayout } from "../frontend/src/layout/ElkLayout.js";
import { createElkWorker } from "../frontend/src/layout/ElkWorker.js";

const requireFrontend = createRequire(new URL("../frontend/package.json", import.meta.url));
const ELK = requireFrontend("elkjs/lib/elk-api.js");
const input = {
    scene: {
        direction: "TB", connectionStyle: "curved",
        groups: [{ id: "G", nodes: [{ id: "N", text: "PRIVADO" }], edges: [] }]
    },
    figures: { byId: { N: { width: 100, height: 40 } } },
    ports: { byNodeId: { N: [] } }
};

// Usar el protocolo real de elk-api; controlar sólo el momento y contenido
// de las respuestas. El script de cálculo se prueba aparte en Chromium.
function harness(t) {
    const workers = [];
    class TestWorker {
        sent = [];
        stops = 0;

        constructor(url, { name }) {
            assert.equal(name, "clrs-elk");
            this.url = url;
            this.source = resolveObjectURL(url);
            workers.push(this);
        }

        postMessage(message) {
            this.sent.push(structuredClone(message));
            if (message.cmd === "register") {
                this.onmessage({ data: { id: message.id, data: true } });
            }
        }

        reply() {
            const { id, graph } = this.sent.at(-1);
            const data = { ...graph, width: 140, height: 80, children: [{ ...graph.children[0], x: 20, y: 20 }] };
            this.onmessage({ data: { id, data } });
        }

        terminate() { this.stops++; }
    }

    const session = createElkLayout({
        load: async () => fail => createElkWorker(ELK, "script local", fail, TestWorker)
    });
    t.after(() => session.dispose());
    return { workers, session };
}

test("abrir y cancelar durante la carga no crea un worker tardío", async () => {
    const loading = Promise.withResolvers();
    let created = 0, loads = 0;
    const engine = createElkLayout({ load() { loads++; return loading.promise; } });
    const controller = new AbortController();
    assert.equal(await engine.layout(input, AbortSignal.abort()), null);
    assert.equal(loads, 0);
    const pending = engine.layout(input, controller.signal);
    controller.abort();
    assert.equal(await pending, null);
    engine.dispose();
    loading.resolve(() => { created++; });
    await Promise.resolve();
    assert.equal(created, 0);
    assert.equal(loads, 1);
});

test("un worker por panel, sin código CLRS, se reutiliza sólo mientras es válido", async t => {
    const { workers, session } = harness(t);
    assert.equal(workers.length, 0);
    const old = new AbortController();
    const first = session.layout(input, old.signal);
    await Promise.resolve();
    const [worker] = workers;
    assert.equal(await worker.source.text(), "script local");
    assert.equal(resolveObjectURL(worker.url), undefined);
    assert.deepEqual(worker.sent.map(item => item.cmd), ["register", "layout"]);
    assert.deepEqual(worker.sent[0].algorithms, ["layered"]);
    assert.doesNotMatch(JSON.stringify(worker.sent), /PRIVADO/);
    worker.reply();
    const expected = await first;
    assert.equal(expected.groups[0].nodes[0].x, 20);
    const second = session.layout(input);
    old.abort();
    worker.reply();
    assert.deepEqual(await second, expected);
    assert.equal(workers.length, 1);
    assert.equal(worker.stops, 0);
    session.dispose();
    session.dispose();
    assert.equal(worker.stops, 1);
    assert.equal(worker.onmessage, null);
    assert.equal(worker.onerror, null);
    assert.equal(worker.onmessageerror, null);
});

test("reemplazar, abortar y cerrar interrumpen la espera incluso sin respuesta de ELK", async t => {
    const { workers, session } = harness(t);
    const first = session.layout(input);
    await Promise.resolve();
    const lateError = workers[0].onerror;
    workers[0].reply(); // elk-api difiere la entrega: el resultado ya está en cola.
    const controller = new AbortController();
    const next = session.layout(input, controller.signal);
    assert.equal(await first, null);
    assert.equal(workers[0].stops, 1);
    lateError();
    assert.equal(workers[1].stops, 0);
    controller.abort();
    assert.equal(workers[1].stops, 1);
    assert.equal(await next, null);
    const final = session.layout(input);
    await Promise.resolve();
    session.dispose();
    assert.equal(await final, null);
    assert.equal(workers[2].stops, 1);
    assert.equal(await session.layout(input), null);
    assert.equal(workers.length, 3);
});

test("un error o un mensaje ilegible descarta la instancia y permite volver a calcular", async t => {
    const { workers, session } = harness(t);
    for (const event of ["onerror", "onmessageerror"]) {
        const pending = session.layout(input);
        await Promise.resolve();
        const worker = workers.at(-1);
        worker[event]();
        await assert.rejects(pending, /worker de distribución/);
        assert.equal(worker.stops, 1);
    }
    const retry = session.layout(input);
    await Promise.resolve();
    workers.at(-1).reply();
    assert.equal((await retry).width, 140);
    workers.at(-1).onerror(); // fallo en reposo
    assert.deepEqual(workers.map(worker => worker.stops), [1, 1, 1]);
});

test("el límite de tiempo libera el worker bloqueado y no afecta al siguiente trabajo", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { workers, session } = harness(t);
    const pending = session.layout(input);
    await Promise.resolve();
    t.mock.timers.tick(30_000);
    await assert.rejects(pending, /tiempo límite/);
    assert.equal(workers[0].stops, 1);
    const retry = session.layout(input);
    await Promise.resolve();
    workers[1].reply();
    t.mock.timers.tick(1);
    assert.equal((await retry).width, 140);
    t.mock.timers.tick(30_000);
    assert.equal(workers[1].stops, 0);
});

test("un bloqueo de CSP o un fallo al inicializar la API no deja URLs ni workers vivos", () => {
    let url;
    let stops = 0;
    class Blocked {
        constructor(value) {
            url = value;
            throw new Error("CSP");
        }
    }
    class Incomplete {
        constructor(value) { url = value; }
        terminate() { stops++; }
    }
    assert.throws(() => createElkWorker(ELK, "", () => {}, Blocked), /CSP/);
    assert.equal(resolveObjectURL(url), undefined);
    assert.throws(() => createElkWorker(ELK, "", () => {}, Incomplete), /postMessage/);
    assert.equal(resolveObjectURL(url), undefined);
    assert.equal(stops, 1);
});
