/**
 * Respuestas del programa a los eventos. Van de una en una: si dos avanzaran a la vez, cada
 * una encontraría a medias lo que hace la otra. La siguiente empieza cuando la anterior
 * termina o mientras espera a una persona, que puede tardar lo que quiera.
 */
export function createGuiResponses({ invokeCallback, canAnswer, track }) {
    const unfinished = new Set();
    const queue = [];
    let busy = false;
    const release = () => {
        busy = false;
        while (!busy && queue.length) { queue.shift()(); }
    };
    const take = () => { busy = true; };
    // Nada interrumpe a una función síncrona, así que no necesita reservar el turno.
    const start = (answer, synchronous) => {
        if (synchronous) { return answer(); }
        take();
        return Promise.resolve(answer()).finally(release);
    };
    const inTurn = (answer, synchronous) => busy
        ? new Promise(resolve => { queue.push(() => resolve(start(answer, synchronous))); })
        : start(answer, synchronous);
    return {
        dispatch(reference, record, args, immediate) {
            if (!canAnswer(record)) { return immediate; }
            if (immediate) { return invokeCallback(reference, record.id, args, true); }
            // Al llegar su turno, el componente puede haberse cerrado o el programa haber fallado.
            const answer = () => canAnswer(record) ? invokeCallback(reference, record.id, args, false) : undefined;
            const response = Promise.resolve().then(() => inTurn(answer, reference.synchronous));
            const finished = () => { unfinished.delete(response); };
            unfinished.add(response);
            track(response).then(finished, finished);
            return false;
        },
        /** La respuesta en curso espera a una persona: otras pueden empezar, y continúa cuando le vuelve a tocar. */
        async whileWaiting(promise) {
            release();
            try { return await promise; }
            finally {
                if (busy) { await new Promise(resolve => { queue.push(() => { take(); resolve(); }); }); } else { take(); }
            }
        },
        /** Espera a las que ya empezaron o esperan su turno. */
        async settle() { while (unfinished.size > 0) { await Promise.allSettled([...unfinished]); } }
    };
}
