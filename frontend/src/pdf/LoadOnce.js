/** Conserva el resultado de una carga; si falla, la siguiente llamada la repite. */
export function loadOnce(load) {
    let result = null;

    return () => {
        result ??= load().catch(error => {
            result = null;
            throw error;
        });

        return result;
    };
}
