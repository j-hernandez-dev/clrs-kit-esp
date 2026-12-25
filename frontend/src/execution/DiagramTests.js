/**
 * Cómo se muestra el resultado de una prueba: el símbolo es el mismo que en la
 * terminal, y el texto, el nombre de su estado.
 */
const STATUS = Object.freeze({
    idle: { mark: "○", text: "Sin ejecutar" },
    passed: { mark: "✓", text: "Pasó" },
    failed: { mark: "✕", text: "Falló" },
    errored: { mark: "✕", text: "Error" },
    "timed-out": { mark: "✕", text: "Tiempo agotado" },
    skipped: { mark: "○", text: "Omitida" }
});

/** Las opciones de la lista de pruebas. */
export function createTestOptions(tests) {
    return tests.map(({ id, label, status }) => ({
        value: id,
        label,
        mark: STATUS[status].mark,
        detail: STATUS[status].text,
        className: `test-${status}`
    }));
}

/** La prueba que se está viendo, o null si el archivo no tiene ninguna. */
export function getSelectedTest(tests) {
    return tests?.tests.find(({ id }) => id === tests.selected) ?? null;
}

/** El estado de una prueba que ya se ejecutó. */
export function describeTestStatus({ status }) {
    return STATUS[status].text;
}
