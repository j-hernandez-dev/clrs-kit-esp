// El paquete de ELK se solicita únicamente al distribuir. El Webview no puede
// iniciar un worker directamente desde la URI de un recurso de la extensión.
export async function loadElkWorker(WorkerType = globalThis.Worker) {
    const [{ default: ELK }, { default: source }] = await Promise.all([
        import("elkjs/lib/elk-api.js"),
        import("elkjs/lib/elk-worker.min.js?raw")
    ]);
    return onFailure => createElkWorker(ELK, source, onFailure, WorkerType);
}

export function createElkWorker(ELK, source, onFailure, WorkerType) {
    // Sólo el script local de la distribución oficial. El programa y el grafo
    // nunca se interpolan en el Blob: ELK envía el grafo por postMessage.
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    let worker;
    try {
        worker = new WorkerType(url, { name: "clrs-elk" });
    } finally {
        URL.revokeObjectURL(url);
    }

    function dispose() {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
    }
    try {
        worker.onerror = () => onFailure(new Error("Falló el worker de distribución del diagrama."));
        worker.onmessageerror = () => onFailure(new Error("No se pudo leer la respuesta del worker de distribución."));
        const elk = new ELK({ algorithms: ["layered"], workerFactory: () => worker });
        return { layout: graph => elk.layout(graph), dispose };
    } catch (error) {
        dispose();
        throw error;
    }
}
