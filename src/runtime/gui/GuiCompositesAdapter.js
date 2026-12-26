/**
 * Componentes con piezas, estilo o destino privados. El programa sólo conoce el
 * componente: las piezas no tienen identificador, eventos ni foco propios.
 */
export function createGuiCompositesAdapter({ Gtk, Gio, GLib, gi, fail, connect, createInputs, createSections, createMenus, createNavigation, createTrees }) {
    // Estilo cerrado: funciona con cualquier tema y no expone CSS al programa.
    const css = `
        .clrs-encabezado-1 { font-size: 1.8em; font-weight: 700; }
        .clrs-encabezado-2 { font-size: 1.4em; font-weight: 700; }
        .clrs-encabezado-3 { font-size: 1.15em; font-weight: 700; }
        .clrs-distintivo { background-color: #1a5fb4; color: #ffffff; border-radius: 10px;
            min-width: 10px; padding: 1px 5px; font-size: 0.8em; font-weight: 700; }
        .clrs-distintivo:disabled { opacity: 0.5; }
        .clrs-insignia-inicio { padding: 8px 0 0 8px; }
        .clrs-insignia-fin { padding: 8px 8px 0 0; }
        .clrs-insignia-inicio > .clrs-distintivo { margin: -8px 0 0 -8px; }
        .clrs-insignia-fin > .clrs-distintivo { margin: -8px -8px 0 0; }
        .clrs-sugerencias > contents { padding: 0; }
        .clrs-sugerencias row { padding: 4px 8px; }
        .clrs-migas > label { min-height: 24px; padding: 5px 17px; font-weight: 700; }
        .clrs-desplazamiento > range:focus-visible > trough { outline: 2px solid currentColor; outline-offset: -1px; }
        .clrs-arbol > row:focus-visible { outline: 1px solid currentColor; outline-offset: -2px; }`;
    let styles = null;
    const useStyles = () => {
        if (styles) { return; }
        const display = gi.require("Gdk", "4.0").Display.getDefault();
        const provider = new Gtk.CssProvider();
        // loadFromString es posterior a GTK 4.10.
        provider.loadFromData(css, -1);
        Gtk.StyleContext.addProviderForDisplay(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        styles = { display, provider };
    };
    const setClass = (widget, name, wanted) => {
        if (wanted) { widget.addCssClass(name); } else { widget.removeCssClass(name); }
    };
    const showLevel = ({ native, state }) => {
        for (const level of [1, 2, 3]) { setClass(native, "clrs-encabezado-" + level, level === state.level); }
        const GObject = gi.require("GObject", "2.0");
        const value = new GObject.Value();
        value.init(GObject.typeFromName("gint")); value.setInt(state.level);
        native.updateProperty([Gtk.AccessibleProperty.LEVEL], [value]);
    };
    // Sola, la insignia va centrada como una etiqueta. Con un hijo ocupa su esquina, y
    // el margen reservado evita que tape el contenido o que lo mueva al vaciarse.
    const arrangeBadge = ({ native, state }) => {
        const alone = native.getChild() === null;
        state.label.setHalign(alone ? Gtk.Align.CENTER : state.position === "inicio" ? Gtk.Align.START : Gtk.Align.END);
        state.label.setValign(alone ? Gtk.Align.CENTER : Gtk.Align.START);
        for (const position of ["inicio", "fin"]) {
            setClass(native, "clrs-insignia-" + position, !alone && position === state.position);
        }
    };
    const showTooltip = ({ native, state }) => { native.setHasTooltip(state.enabled && state.text !== ""); };
    // Avisa siempre en el mismo orden, sin depender de cuál evento se conectó primero.
    const observable = () => {
        const observers = new Map();
        const send = (member, ...values) => { for (const callback of [...observers.get(member) ?? []]) { callback(...values); } };
        return {
            send,
            observe(member, callback) {
                if (!observers.has(member)) { observers.set(member, new Set()); }
                observers.get(member).add(callback);
                return () => observers.get(member).delete(callback);
            },
            notify(...members) { for (const member of members) { send(member); } }
        };
    };
    const live = new Set();
    const track = (created, stops) => {
        const entry = { stop() { live.delete(entry); for (const stop of stops.splice(0)) { stop(); } } };
        live.add(entry); created.state.release = entry.stop;
        return created;
    };
    const composites = {
        ...createInputs({ Gtk, gi, fail, connect, useStyles, observable, track }),
        ...createSections({ Gtk, fail, connect, observable, track }),
        ...createMenus({ Gtk, Gio, GLib, gi, connect, observable, track }),
        ...createNavigation({ Gtk, gi, fail, connect, useStyles, observable, track }),
        ...createTrees({ Gtk, GLib, gi, fail, connect, useStyles, observable, track }),
        Heading: {
            create(args) {
                useStyles();
                const native = new Gtk.Label({ label: args[1], wrap: true, accessibleRole: Gtk.AccessibleRole.HEADING });
                const created = { native, state: { level: 1 } };
                showLevel(created);
                return created;
            },
            read: { texto: ({ native }) => native.getText(), nivel: ({ state }) => state.level },
            write: {
                texto({ native }, value) { native.setText(value); },
                nivel(record, value) { record.state.level = value; showLevel(record); }
            }
        },
        Badge: {
            create(args) {
                useStyles();
                // El distintivo no recibe el puntero ni el foco: son del control que contiene.
                const label = new Gtk.Label({ label: args[1], visible: args[1] !== "", canTarget: false, canFocus: false });
                label.addCssClass("clrs-distintivo");
                const native = new Gtk.Overlay();
                native.addOverlay(label); native.setMeasureOverlay(label, true);
                const created = { native, state: { label, position: "fin" } };
                arrangeBadge(created);
                return created;
            },
            arrange: arrangeBadge,
            read: { texto: ({ state }) => state.label.getText(), posicion: ({ state }) => state.position },
            write: {
                texto({ state }, value) { state.label.setText(value); state.label.setVisible(value !== ""); },
                posicion(record, value) { record.state.position = value; arrangeBadge(record); }
            }
        },
        // Su objeto nativo es el del destino, que GTK consulta para mostrar la ayuda.
        Tooltip: {
            create(args, target) {
                const created = { native: target.native, state: { target: target.id, text: args[2], enabled: true } };
                created.native.setTooltipText(args[2]);
                showTooltip(created);
                return created;
            },
            read: { destino: ({ state }) => state.target, texto: ({ state }) => state.text, habilitado: ({ state }) => state.enabled },
            write: {
                texto(record, value) { record.state.text = value; record.native.setTooltipText(value); showTooltip(record); },
                habilitado(record, value) { record.state.enabled = value; showTooltip(record); }
            }
        }
    };
    const compositeOf = type => Object.hasOwn(composites, type) ? composites[type] : null;
    return {
        create(type, args, { target }) { return compositeOf(type)?.create(args, target) ?? null; },
        property(record, name, value, write) {
            const table = compositeOf(record.type)?.[write ? "write" : "read"];
            if (!table || !Object.hasOwn(table, name)) { return null; }
            return { value: table[name](record, value) };
        },
        childrenChanged(record) { compositeOf(record.type)?.arrange?.(record); },
        addSection(record, title, child) { compositeOf(record.type).addSection(record, title, child); },
        // Falso si el hijo va directamente en el objeto nativo.
        insertChild(record, child, first) {
            const insert = compositeOf(record.type)?.insertChild;
            insert?.(record, child, first);
            return insert !== undefined;
        },
        removeChild(record, child) {
            const remove = compositeOf(record.type)?.removeChild;
            remove?.(record, child);
            return remove !== undefined;
        },
        // Avisos propios de un componente formado por varias piezas, no de una señal de GTK.
        observe(record, member, callback) { return record.state.observe(member, callback); },
        // Distingue dos estados con el mismo valor público, como dos páginas que ocupan el mismo índice.
        turnOf(record) { return record.state?.turn ?? 0; },
        // Pieza que recibe el foco y piezas que cambian solas el cursor, si no es el propio objeto nativo.
        focusTarget(record) { return record.state.focus ?? record.native; },
        cursorOwners(record) { return record.state.cursorOwners ?? [record.native]; },
        release(record) { record.state?.release?.(); },
        dispose() {
            for (const entry of [...live]) { entry.stop(); }
            if (styles) { Gtk.StyleContext.removeProviderForDisplay(styles.display, styles.provider); }
            styles = null;
        }
    };
}
