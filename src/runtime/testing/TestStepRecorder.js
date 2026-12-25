/**
 * Guarda los pasos de una prueba mientras se ejecuta.
 *
 * Es autocontenida, como las demás funciones de esta carpeta: su fuente se
 * copia en el proceso de las pruebas. Recibe los mismos eventos que la traza
 * de un programa. Al pedirlos los resume, porque un ciclo repite las mismas
 * líneas miles de veces: `readTestSteps` los recupera.
 *
 * @typedef {{
 *   locations: readonly (readonly number[])[],
 *   flows: readonly { kind: string, functionName?: string, reason?: string }[],
 *   steps: readonly (number | readonly number[])[],
 *   isTruncated: boolean
 * }} TestSteps
 *   Cada ubicación es `[línea, columna, línea final, columna final]` y, si es de
 *   un archivo incluido, su índice. Un paso es la posición de su ubicación en
 *   `locations`. Si además entra o sale de una función, o es de un programa
 *   gráfico, es `[ubicación, flujo, contexto, marco, marco que llamó]`, donde
 *   -1 es «sin ubicación» y 0, «sin marco».
 */
export function createTestStepRecorder() {
    let events = [];
    let isTruncated = false;
    let onFull = () => {};

    /** La posición de un valor en su tabla, que lo guarda la primera vez. */
    function createTable() {
        const positions = new Map();
        const values = [];

        return {
            values,
            find(key, create) {
                let position = positions.get(key);

                if (position === undefined) {
                    position = values.push(create()) - 1;
                    positions.set(key, position);
                }

                return position;
            }
        };
    }

    return {
        /** Avisa en cuanto ya no caben más pasos: quizá sea un ciclo que no termina. */
        notifyWhenFull(listener) { onFull = listener; },
        record(event) {
            switch (event.type) {
                // Cada carga del programa, y cada prueba, empieza sus pasos de cero.
                case "start":
                    events = [];
                    isTruncated = false;
                    break;
                case "location":
                case "execution-flow":
                case "gui-flow":
                    events.push(event);
                    break;
                case "truncated":
                    isTruncated = true;
                    onFull();
            }
        },
        get length() { return events.length; },
        /** @returns {TestSteps} */
        read() {
            const locations = createTable();
            const flows = createTable();
            const locate = location => {
                if (location == null) { return -1; }

                const { startLine, startColumn, endLine, endColumn, sourceIndex = null } = location;
                const values = [startLine, startColumn, endLine, endColumn];

                if (sourceIndex != null) { values.push(sourceIndex); }

                return locations.find(values.join(), () => values);
            };
            const steps = events.map(({ location, flow }) => {
                const position = locate(location);

                if (flow == null) { return position; }

                const { kind, functionName, reason, contextId, frameId = 0, parentFrameId = 0 } = flow;

                return [
                    position,
                    flows.find(`${kind} ${functionName} ${reason}`, () => ({ kind, functionName, reason })),
                    contextId, frameId, parentFrameId
                ];
            });

            return { locations: locations.values, flows: flows.values, steps, isTruncated };
        }
    };
}
