import { createElkGraph } from "./ElkGraph.js";
import { createDiagramLayout } from "./DiagramLayout.js";
import { loadElkWorker } from "./ElkWorker.js";

/** Una sesión por panel, una sola distribución en curso y un worker reutilizable
 * tras cada éxito. Terminar el worker interrumpe ELK, pero no resuelve por sí
 * solo su promesa: la sesión es dueña de la respuesta al renderizador. */
export function createElkLayout({ load = loadElkWorker, timeoutMs = 30_000 } = {}) {
    let engine = null;
    let active = null;
    let closed = false;

    function release() {
        const previous = engine;
        engine = null;
        previous?.dispose();
    }

    function startWorker(create) {
        const instance = create(error => {
            if (engine !== instance) { return; }
            if (active) { active.fail(error); }
            else { release(); }
        });
        return instance;
    }

    async function distribute(input, job) {
        if (!engine) {
            const create = await load();
            if (active !== job) { return null; }
            engine = startWorker(create);
        }
        const results = [];
        for (const group of input.scene.groups) {
            const result = await engine.layout(createElkGraph(input, group));
            if (active !== job) { return null; }
            results.push(result);
        }
        return createDiagramLayout(input, results);
    }

    function layout(input, signal) {
        if (closed || signal?.aborted) { return Promise.resolve(null); }
        active?.cancel();

        return new Promise((resolve, reject) => {
            function finish(result, error) {
                if (active !== job) { return; }
                active = null;
                signal?.removeEventListener("abort", job.cancel);
                clearTimeout(timer);
                if (result === null) { release(); }
                if (error) { reject(error); }
                else { resolve(result); }
            }

            const job = {
                cancel: () => finish(null),
                fail: error => finish(null, error || new Error("No se pudo distribuir el diagrama."))
            };
            active = job;
            signal?.addEventListener("abort", job.cancel, { once: true });
            const timer = setTimeout(() => {
                job.fail(new Error("La distribución del diagrama excedió el tiempo límite."));
            }, timeoutMs);
            distribute(input, job).then(result => finish(result), job.fail);
        });
    }

    return Object.freeze({
        layout,
        dispose() {
            closed = true;
            active?.cancel();
            release();
        }
    });
}
