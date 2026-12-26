// Operaciones al azar sobre todos los componentes, con GTK real y sin mostrar ventanas. Comprueba
// lo que la biblioteca promete a cualquier programa:
//   - una función sólo da los errores que declara, y si falla no cambia nada;
//   - se lee el valor que se escribió;
//   - cada cambio de estado avisa una vez, con el valor actual, y nada más avisa.
// La misma semilla repite las mismas operaciones.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { getGuiRuntimeFactorySource } from "../../src/runtime/gui/GuiRuntimeSource.js";
import { GUI_COMPONENTS, GUI_WIDGET_PROPERTIES } from "../../src/standard-library/gui/GuiComponentCatalog.js";
import { GUI_FUNCTION_DEFINITIONS } from "../../src/standard-library/gui/GuiFunctionCatalog.js";
import { createRandom } from "../../test/support/RandomPrograms.js";

const [binding, seedText = "1", totalText = "4000"] = process.argv.slice(2);
const seed = Number(seedText), total = Number(totalText), SESSION_OPERATIONS = 400;
const random = createRandom(seed);
const chance = probability => random() < probability;
const integer = (minimum, maximum) => minimum + Math.floor(random() * (maximum - minimum + 1));
const pick = list => list[integer(0, list.length - 1)];
const some = (length, create) => Array.from({ length }, (_, index) => create(index));

const TEXTS = ["", "a", "Ana ñ", "_guion <b>x</b> & y", "dos\nlíneas", "emoji 😀", "x".repeat(300), "%s %d", "\t", "NULO"];
const ICONS = ["document-open", "edit-copy-symbolic", "no-existe"];
const CELLS = [null, true, 3.5, "t", ""];
const KEYS = some(9, index => "k" + index);
// Esperan a una persona o muestran algo en la pantalla.
const VISIBLE_ACTIONS = ["MostrarAlerta", "Maximizar", "Minimizar", "PantallaCompleta", "Restaurar"];
const isWindow = type => GUI_COMPONENTS[type].profile === "window";
const factory = Function(`return (${getGuiRuntimeFactorySource()})`)();

let session, components, notices, nextId, step = 0, noticeCount = 0;
const recent = [];
const check = (condition, message, detail = "") => {
    assert.ok(condition, `${message} ${JSON.stringify(detail)}\nSemilla ${seed}, operación ${step}. Las últimas:\n${recent.slice(-12).join("\n")}`);
};
const read = (id, name) => session.invoke("Obtener", [id, name]);
const readable = type => Object.entries(GUI_COMPONENTS[type].properties).filter(([, property]) => property.read).map(([name]) => name);
const describe = id => Object.fromEntries(readable(components.get(id).type).map(name => [name, read(id, name)]));
const childrenOf = id => [...components].filter(([, component]) => component.parent === id).map(([child]) => child);
const anyComponent = () => components.size && chance(0.97) ? pick([...components.keys()]) : "nadie";

/** Un valor del dominio, sin mirar el estado del componente. */
function valueFor(domain, name) {
    if (domain.oneOf) { return valueFor(pick(domain.oneOf), name); }
    if (domain.enum) { return pick(domain.enum); }
    switch (domain.type) {
        case "null": return null;
        case "boolean": return chance(0.5);
        case "string":
            if (domain.role === "component-id") { return anyComponent(); }
            return name === "icono" ? pick(ICONS) : name === "archivo" ? "no-existe.png" : pick(TEXTS.filter(text => text || !domain.minLength));
        case "number": {
            const minimum = domain.minimum ?? (domain.exclusiveMinimum === undefined ? -50 : domain.exclusiveMinimum + 0.1);
            const maximum = Math.min(domain.maximum ?? 60, minimum + 110);
            return domain.integer ? integer(minimum, maximum) : Number((minimum + random() * (maximum - minimum)).toFixed(3));
        }
        case "array":
            if (domain.format === "calendar-date") { return [integer(1990, 2050), integer(1, 12), integer(1, 28)]; }
            if (domain.format === "tree-nodes") {
                return some(integer(0, 8), index => [KEYS[index], index && chance(0.6) ? KEYS[integer(0, index - 1)] : null, pick(TEXTS)]);
            }
            return domain.tuple ? domain.tuple.map(item => valueFor(item, name)) : some(integer(0, 4), () => valueFor(domain.items, name));
        default: return pick([null, true, 3, "t", [1, 2]]);
    }
}
/** Un valor que además suele tener sentido ahora: filas del ancho de la tabla, índices que existen… */
function plausibleValue(id, type, name, domain) {
    const count = type === "ColumnView" ? read(id, "datos").length : childrenOf(id).length;
    if (["ColumnView", "ListBox"].includes(type) && name === "seleccion" && chance(0.9)) {
        return read(id, "modo_seleccion") === "multiple" ? some(count, index => index).filter(() => chance(0.4)) : integer(-1, count - 1);
    }
    if (type === "ColumnView" && name === "datos") {
        const width = read(id, "columnas").length;
        return some(integer(0, 6), () => some(width, () => pick(CELLS)));
    }
    if (type === "Tree" && name === "expandidos") { return [...new Set(some(integer(0, 3), () => pick(KEYS)))]; }
    if (type === "Tree" && name === "seleccion") { return pick([null, ...KEYS]); }
    return valueFor(domain, name);
}
/** Lo que debe leerse después de escribirlo. */
function normalized(id, type, name, value) {
    if (Array.isArray(value) && ["seleccion", "expandidos"].includes(name)) { return [...new Set(value)].sort(); }
    // Un campo descarta lo que no cabe en su longitud máxima.
    const maximum = type === "Entry" && name === "texto" ? read(id, "longitud_maxima") : 0;
    return maximum ? [...value].slice(0, maximum).join("") : value;
}

async function perform(name, args, subject = null) {
    recent.push(`${step}: ${name}(${args.map(value => JSON.stringify(value)?.slice(0, 60)).join(", ")})`);
    const before = subject && describe(subject);
    let failure = null;
    try { session.invoke(name, args); } catch (error) { failure = error; }
    if (failure) {
        check(GUI_FUNCTION_DEFINITIONS[name].errors.includes(failure.code), `${name} dio un error que no declara:`, failure.code ?? failure.message);
        if (subject) { check(isDeepStrictEqual(describe(subject), before), `${name} falló y cambió algo.`, [before, describe(subject)]); }
    }
    await session.settle();
    return !failure;
}
const payloadOf = (id, { payload }) => {
    const values = payload.properties.map(name => read(id, name));
    return payload.kind === "selected-option" ? [values[0], values[0] === -1 ? null : values[1][values[0]]] : values;
};
function checkNotices() {
    for (const [id, { type, listeners }] of components) {
        for (const [name, listener] of listeners) {
            const current = payloadOf(id, GUI_COMPONENTS[type].events[name]);
            const received = notices.filter(notice => notice[0] === id && notice[1] === name).map(notice => notice[2]);
            const expected = isDeepStrictEqual(current, listener.last) ? [] : [current];
            // Otra página puede ocupar el mismo índice, y también es un cambio.
            check(isDeepStrictEqual(received, expected) || (type === "Tabs" && isDeepStrictEqual(received, [current])),
                `${type}.${name} no avisó como debía.`, { antes: listener.last, ahora: current, avisos: received });
            listener.last = current;
        }
    }
    noticeCount += notices.length;
    notices.length = 0;
}

const operations = {
    async create() {
        const type = pick(Object.keys(GUI_COMPONENTS)), { name, parameters } = GUI_COMPONENTS[type].factory;
        const id = "c" + nextId++, args = [id, ...parameters.slice(1).map(parameter => valueFor(parameter.domain, parameter.name))];
        if (!await perform(name, args)) { return; }
        components.set(id, { type, parent: null, listeners: new Map() });
        describe(id);
        for (const [event, definition] of Object.entries(GUI_COMPONENTS[type].events)) {
            if (definition.notifies !== "state" || !chance(0.8)) { continue; }
            await perform("Conectar", [id, event, { callback() {}, synchronous: true, event }]);
            components.get(id).listeners.set(event, { last: payloadOf(id, definition) });
        }
    },
    async set() {
        const id = pick([...components.keys()]), { type } = components.get(id);
        const all = Object.entries(GUI_COMPONENTS[type].properties).filter(([name, { write }]) => write && !(isWindow(type) && name === "visible"));
        // Las comunes son muchas más, y casi nunca cambian un estado.
        const own = all.filter(([name]) => !Object.hasOwn(GUI_WIDGET_PROPERTIES, name));
        const [name, { domain, read: isReadable }] = pick(own.length && chance(0.8) ? own : all);
        const value = plausibleValue(id, type, name, domain);
        if (!await perform("Establecer", [id, name, value], id) || !isReadable) { return; }
        const current = read(id, name), expected = normalized(id, type, name, value);
        check(isDeepStrictEqual(name === "expandidos" ? [...current].sort() : current, expected), `${type}.${name} no conserva lo escrito.`, [value, current]);
    },
    async act() {
        const id = pick([...components.keys()]), { type } = components.get(id);
        const names = Object.keys(GUI_COMPONENTS[type].actions).filter(name => !GUI_FUNCTION_DEFINITIONS[name].asynchronous
            && !VISIBLE_ACTIONS.includes(name) && !(isWindow(type) && name === "Mostrar"));
        if (!names.length) { return; }
        const name = pick(names), args = GUI_FUNCTION_DEFINITIONS[name].parameters.map(parameter => valueFor(parameter.domain, parameter.name));
        args[0] = id;
        if (name === "AnexarFila") { args[1] = some(read(id, "columnas").length, () => pick(CELLS)); }
        const childAt = name === "AgregarSeccion" ? 2 : GUI_COMPONENTS[type].children ? 1 : -1;
        if (name === "Quitar" && childrenOf(id).length && chance(0.9)) { args[1] = pick(childrenOf(id)); }
        if (!await perform(name, args, id)) { return; }
        if (name === "Quitar") { components.get(args[1]).parent = null; }
        else if (name === "Cerrar") {
            // Con la ventana terminan sus componentes, lo que acompaña a cada uno y sus diálogos.
            for (const other of [...components.keys()]) { try { describe(other); } catch (error) { check(error.code === "CLRS_GUI_COMPONENT_NOT_FOUND", "Tras cerrar:", error.code); components.delete(other); } }
        } else if (childAt !== -1 && args.length > childAt) { components.get(args[childAt]).parent = id; }
    }
};

const started = performance.now();
while (step < total) {
    components = new Map(); notices = []; nextId = 0;
    session = await factory(await import(binding), { invokeCallback: ({ event }, id, args) => { notices.push([id, event, args]); return false; } });
    try {
        for (const last = Math.min(total, step + SESSION_OPERATIONS); step < last; step++) {
            await operations[components.size < 6 ? "create" : chance(0.15) ? "create" : chance(0.6) ? "set" : "act"]();
            checkNotices();
        }
    } finally { await session.dispose(); }
}
console.log(JSON.stringify({ ok: true, seed, operations: total, notices: noticeCount, seconds: Math.round((performance.now() - started) / 1000),
    checks: ["declared-errors-only", "failed-operations-change-nothing", "written-values-read-back", "state-events-once-with-current-value", "repeated-sessions"] }));
process.exit(0);
