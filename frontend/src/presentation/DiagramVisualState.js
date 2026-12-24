/**
 * Qué se ve cuando varios estados coinciden en una figura. Módulo puro: no
 * conoce el DOM, los colores ni el motor.
 *
 * Una figura tiene un solo contorno. Lo ocupa el estado de mayor prioridad y
 * los demás pasan a un anillo exterior o a una insignia, sin desaparecer.
 */

// De mayor a menor prioridad. Primero lo que hace el programa; después, lo que
// el usuario señala; al final, la cobertura, que suele abarcar todo el flujo.
// "coverage-covered" no está: el verde en el contorno significa ejecutado.
export const CONTOUR_PRIORITY = Object.freeze([
    "execution-error", "execution-waiting", "execution-active", "execution-visited",
    "diagnostic", "search-active", "search-match", "location", "focus",
    "coverage-partial", "coverage-uncovered", "coverage-unknown"
]);

// Del más próximo a la figura al más alejado. El foco del teclado va por fuera.
export const RING_ORDER = Object.freeze([
    "diagnostic", "search-active", "search-match", "location", "selected", "focus"
]);

// La selección recorre el contorno, salvo si su dueño necesita un trazo
// continuo o ya usa un patrón propio que dejaría de reconocerse.
const FIXED_PATTERN = new Set([
    "execution-error", "execution-waiting", "execution-active",
    "search-match", "coverage-partial", "coverage-uncovered", "coverage-unknown"
]);

export const EMPTY_NODE_STATE = Object.freeze({
    execution: null, diagnostic: 0, search: null, location: false,
    focus: false, selected: false, coverage: null
});

function present({ execution, diagnostic, search, location, focus, coverage }) {
    return new Set([
        execution && "execution-" + execution.phase, diagnostic > 0 && "diagnostic",
        search && "search-" + search, location && "location", focus && "focus",
        coverage && "coverage-" + coverage.status
    ].filter(Boolean));
}

/**
 * @returns {{contour: string|null, live: boolean, ants: boolean, rings: string[], badges: string[]}}
 * `rings` va de dentro hacia fuera. El diagnóstico y la cobertura llevan
 * siempre su insignia: no deben confundirse con un fallo o un paso ejecutado.
 */
export function composeNodeState(state) {
    const active = present({ ...EMPTY_NODE_STATE, ...state });
    const contour = CONTOUR_PRIORITY.find(name => active.has(name)) ?? null;
    const ants = Boolean(state.selected) && !FIXED_PATTERN.has(contour);
    const secondary = new Set(active);
    secondary.delete(contour);
    if (state.selected && !ants) { secondary.add("selected"); }
    return Object.freeze({
        contour, ants,
        live: contour === "execution-active" && Boolean(state.execution.live),
        rings: Object.freeze(RING_ORDER.filter(name => secondary.has(name))),
        badges: Object.freeze([
            active.has("diagnostic") && "diagnostic",
            ...[...active].filter(name => name.startsWith("coverage-"))
        ].filter(Boolean))
    });
}
