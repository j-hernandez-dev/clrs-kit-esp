/** Traducción cerrada de señales GTK a valores CLRS; no expone objetos nativos. */
export function createGuiEventsAdapter({ Gtk, gi, connect, observe, turnOf, read, fail, dispatch, reportFailure, isGuiValueInDomain }) {
    const subscriptions = new Map();
    const dirty = new Set();
    let mutationDepth = 0;
    const copy = value => Array.isArray(value) ? value.map(copy) : value;
    const modifiers = ["shift", "lock", "control", "alt", "button1", "button2", "button3", "button4", "button5", "super", "hyper", "meta"];
    const positions = { izquierda: Gtk.PositionType.LEFT, derecha: Gtk.PositionType.RIGHT,
        arriba: Gtk.PositionType.TOP, abajo: Gtk.PositionType.BOTTOM };
    let Gdk;
    // Lista cerrada: el catálogo elige una de estas formas, nunca una señal o miembro de GTK.
    const payloads = {
        none: () => [],
        properties: (_args, record, { payload }) => payload.properties.map(name => read(record, name)),
        pointer: ([x, y]) => [x, y],
        gesture: ([count, x, y], _record, _descriptor, controller) => [count, x, y, controller.getCurrentButton()],
        key([keyval, code, flags]) {
            Gdk ??= gi.require("Gdk", "4.0");
            return [Gdk.keyvalName(keyval) ?? null, code,
                modifiers.filter(key => (flags & Gdk.ModifierType[key.toUpperCase() + "_MASK"]) !== 0)];
        },
        edge: ([value]) => [Object.keys(positions).find(key => positions[key] === value)],
        "list-row": ([row]) => [row.getIndex()],
        // Índice elegido y texto de esa opción.
        "selected-option"(_args, record, { payload }) {
            const [index, options] = payload.properties.map(name => read(record, name));
            return [index, index === -1 ? null : options[index]];
        },
        // Una opción de menú, un elemento de una ruta o el nodo de un árbol, con el texto que tenía al elegirlo.
        option: ([index, text]) => [index, text],
        "model-row": ([index], record) => [index, read(record, "datos")[index]]
    };
    const release = record => {
        let failure;
        for (const subscription of subscriptions.get(record) ?? []) {
            dirty.delete(subscription);
            try { subscription.stop(); } catch (error) { failure ??= error; }
        }
        subscriptions.delete(record);
        if (failure) { throw failure; }
    };
    return {
        begin() { mutationDepth++; },
        // GTK no avisa de todo lo que cambia una operación: al terminar se repasan los
        // estados del componente que la recibió, y se cuentan los que ya no son iguales.
        end(record) {
            for (const subscription of subscriptions.get(record) ?? []) { if (subscription.state) { dirty.add(subscription); } }
            if (--mutationDepth !== 0) { return; }
            for (const entry of [...dirty]) { dirty.delete(entry); entry.send(); }
        },
        connect(record, reference, descriptor) {
            const immediate = descriptor.returnPolicy === "synchronous-boolean";
            if (immediate && !reference.synchronous) { fail("CLRS_GUI_CALLBACK_REQUIRES_SYNC"); }
            // Puede recibir menos: lo que no declara no le interesa.
            if (reference.callback.length > descriptor.parameters.length) { fail("CLRS_GUI_CALLBACK_PARAMETERS"); }
            const stops = [];
            let controller;
            let previous;
            const stateEvent = descriptor.notifies === "state";
            // Cada evento declara en el catálogo de dónde salen sus argumentos.
            const normalize = (...nativeArgs) => payloads[descriptor.payload.kind](nativeArgs, record, descriptor, controller);
            const signature = args => JSON.stringify([args, turnOf(record)]);
            const subscription = {
                state: stateEvent,
                stop() {
                    let failure;
                    for (const stop of stops.splice(0)) { try { stop(); } catch (error) { failure ??= error; } }
                    if (controller) {
                        try { record.native.removeController(controller); } catch (error) { failure ??= error; }
                        controller = null;
                    }
                    if (failure) { throw failure; }
                },
                send(...nativeArgs) {
                    if (!record.live) { return immediate ? false : undefined; }
                    try {
                        const args = normalize(...nativeArgs).map(copy);
                        if (args.length !== descriptor.parameters.length - 1 || args.some((value, index) =>
                            !isGuiValueInDomain(value, descriptor.parameters[index + 1].domain))) {
                            fail("CLRS_GUI_NATIVE_OPERATION_FAILED");
                        }
                        if (stateEvent) {
                            const current = signature(args);
                            if (current === previous) { return; }
                            previous = current;
                        }
                        const result = dispatch(reference, record, args, immediate);
                        return immediate ? result : undefined;
                    } catch (error) { reportFailure(error); return immediate ? true : undefined; }
                }
            };
            const changed = (...args) => {
                if (stateEvent && mutationDepth) { dirty.add(subscription); return; }
                return subscription.send(...args);
            };
            const wire = (object, signal, after = false) => { stops.push(connect(object, signal, changed, after)); };
            try {
                const kind = descriptor.backend.kind;
                if (kind === "event-controller-motion" || kind === "gesture-click" || kind === "event-controller-key") {
                    controller = kind === "event-controller-motion" ? new Gtk.EventControllerMotion()
                        : kind === "gesture-click" ? new Gtk.GestureClick() : new Gtk.EventControllerKey();
                    if (kind === "gesture-click") { controller.setButton(0); }
                    record.native.addController(controller);
                    wire(controller, descriptor.backend.members[0]);
                } else {
                    if (kind === "buffer-signal") { wire(record.native.getBuffer(), "changed"); }
                    else if (kind === "composite") { stops.push(observe(record, descriptor.backend.members[0], changed)); }
                    else if (kind === "selection-model-signal") {
                        let stopSelection;
                        const attach = () => {
                            stopSelection?.();
                            const model = record.native.getModel();
                            stopSelection = model ? connect(model, "selection-changed", changed) : null;
                            changed();
                        };
                        stops.push(() => stopSelection?.());
                        stops.push(connect(record.native, "notify::model", attach));
                        const model = record.native.getModel();
                        if (model) { stopSelection = connect(model, "selection-changed", changed); }
                    } else {
                        for (const signal of descriptor.backend.members) {
                            wire(record.native, kind === "notify" ? "notify::" + signal : signal,
                                kind === "synthesized-signals");
                        }
                    }
                    if (stateEvent) { previous = signature(normalize()); }
                }
                if (!subscriptions.has(record)) { subscriptions.set(record, new Set()); }
                subscriptions.get(record).add(subscription);
            } catch (error) { subscription.stop(); throw error; }
        },
        release,
        dispose() {
            let failure;
            for (const record of [...subscriptions.keys()]) {
                try { release(record); } catch (error) { failure ??= error; }
            }
            dirty.clear();
            if (failure) { throw failure; }
        }
    };
}
