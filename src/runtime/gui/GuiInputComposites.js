/**
 * Campos formados por varias piezas de GTK. El programa ve un solo componente con un
 * solo valor: ninguna pieza tiene identificador ni avisa por su cuenta.
 */
export function createGuiInputComposites({ Gtk, gi, fail, connect, useStyles, observable, track }) {
    const describe = (widget, text) => {
        const GObject = gi.require("GObject", "2.0");
        const value = new GObject.Value();
        value.init(GObject.typeFromName("gchararray")); value.setString(text);
        widget.updateProperty([Gtk.AccessibleProperty.LABEL], [value]);
    };

    const createTimePicker = () => {
        const native = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 4 });
        const signals = observable(), stops = [];
        const field = (name, maximum) => {
            const spin = Gtk.SpinButton.newWithRange(0, maximum, 1);
            spin.setNumeric(true); spin.setWrap(true); spin.setWidthChars(2); spin.setMaxWidthChars(2);
            stops.push(connect(spin, "output", () => {
                const text = String(spin.getValueAsInt()).padStart(2, "0");
                if (spin.getText() !== text) { spin.setText(text); }
                return true;
            }));
            stops.push(connect(spin, "value-changed", () => signals.notify("value")));
            spin.update(); describe(spin, name);
            return spin;
        };
        const separator = () => new Gtk.Label({ label: ":" });
        const fields = [field("Hora", 23), field("Minuto", 59), field("Segundo", 59)];
        const secondsMark = separator();
        for (const piece of [fields[0], separator(), fields[1], secondsMark, fields[2]]) { native.append(piece); }
        const state = { ...signals, fields, secondsMark, seconds: false, focus: fields[0], cursorOwners: fields };
        showSeconds(state, false);
        return track({ native, state }, stops);
    };
    const showSeconds = (state, shown) => {
        state.seconds = shown; state.secondsMark.setVisible(shown); state.fields[2].setVisible(shown);
    };

    const createComboBox = args => {
        useStyles();
        const native = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL });
        const entry = new Gtk.Entry({ hexpand: true });
        // El teclado abre la lista con la flecha abajo: el botón no es otra parada del tabulador.
        const arrow = new Gtk.Button({ iconName: "pan-down-symbolic", focusOnClick: false, canFocus: false });
        const popover = new Gtk.Popover({ autohide: false, hasArrow: false, canFocus: false });
        const list = new Gtk.ListBox();
        const scroller = new Gtk.ScrolledWindow({ propagateNaturalHeight: true, maxContentHeight: 240 });
        native.addCssClass("linked"); popover.addCssClass("clrs-sugerencias");
        native.append(entry); native.append(arrow);
        scroller.setChild(list); popover.setChild(scroller); popover.setParent(native);
        describe(arrow, "Mostrar opciones");
        const signals = observable(), stops = [() => state.close()];
        const state = { ...signals, entry, popover, list, focus: entry, cursorOwners: [entry],
            options: [], positions: null, placeholder: null, selected: -1, rows: null, shown: [], highlighted: -1, open: false, busy: false };
        setComboOptions(state, args[1]);
        const adjustment = scroller.getVadjustment(), Gdk = gi.require("Gdk", "4.0");

        const highlight = index => {
            state.highlighted = index;
            if (index === -1) { list.unselectAll(); adjustment.setValue(0); return; }
            list.selectRow(state.rows[index]);
            reveal();
        };
        // Las filas no reciben el foco, así que GTK no desplaza la lista por su cuenta. Todas
        // miden lo mismo; al cambiar las medidas se repite, ya fuera del cálculo de GTK.
        const reveal = () => {
            if (!state.open || state.highlighted === -1) { return; }
            const position = state.shown.indexOf(state.highlighted), height = adjustment.getUpper() / state.shown.length;
            const top = position * height, view = adjustment.getPageSize();
            if (top < adjustment.getValue()) { adjustment.setValue(top); }
            else if (top + height > adjustment.getValue() + view) { adjustment.setValue(top + height - view); }
        };
        const close = () => {
            if (!state.open) { return; }
            state.open = false; state.highlighted = -1;
            state.unwatch(); popover.popdown();
        };
        // Una lista que capturara la entrada quitaría el foco al campo mientras se escribe. Por
        // eso se vigila la ventana: pulsar en otro sitio o cambiar de ventana cierra la lista,
        // y la rueda la desplaza, porque Windows se la entrega a la ventana y no a la lista.
        const watchWindow = () => {
            const root = native.getRoot();
            const capture = (widget, controller, handlers) => {
                controller.setPropagationPhase(Gtk.PropagationPhase.CAPTURE);
                const connected = Object.entries(handlers).map(([signal, callback]) => connect(controller, signal, callback));
                widget.addController(controller);
                return () => { for (const stop of connected) { stop(); } widget.removeController(controller); };
            };
            const anyButton = () => { const click = new Gtk.GestureClick(); click.setButton(0); return click; };
            const wheel = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
            const presses = anyButton();
            let inside = false, inactive = null, pressed = null;
            const watching = [
                capture(root, presses, {
                    pressed() {
                        const event = presses.getCurrentEvent();
                        inside = event.getSurface() === popover.getSurface();
                        if (!inside) { setImmediate(() => { if (!inside) { close(); } }); return; }
                        // Si el puntero llega de golpe a la lista, como al tocar la pantalla, GTK entrega
                        // la pulsación a la ventana: se resuelve aquí y no alcanza lo que hay detrás.
                        const [, x, y] = event.getPosition(), [left, top] = popover.getSurfaceTransform();
                        pressed = presses.getCurrentButton() === 1 ? popover.pick(x - left, y - top, Gtk.PickFlags.DEFAULT) : null;
                        presses.setState(Gtk.EventSequenceState.CLAIMED);
                    },
                    released() {
                        const index = pressed ? state.rows.findIndex(row => pressed === row || pressed.isAncestor(row)) : -1;
                        pressed = null;
                        if (index !== -1) { setImmediate(() => { if (state.open) { choose(index); } }); }
                    }
                }),
                capture(native, anyButton(), { pressed() { inside = true; } }),
                capture(root, wheel, { scroll(_x, amount) {
                    const step = wheel.getUnit() === Gdk.ScrollUnit.WHEEL ? adjustment.getPageSize() ** (2 / 3) : 1;
                    adjustment.setValue(adjustment.getValue() + amount * step);
                    return true;
                } }),
                // Pulsar en la lista desactiva la ventana sólo un instante.
                connect(root, "notify::is-active", () => {
                    clearTimeout(inactive);
                    if (!root.isActive()) { inactive = setTimeout(close, 100); }
                }),
                () => clearTimeout(inactive)
            ];
            return () => { for (const stop of watching.splice(0)) { stop(); } };
        };
        const buildRows = () => {
            if (state.rows) { return; }
            state.rows = state.options.map(option => {
                const row = new Gtk.ListBoxRow();
                row.setChild(new Gtk.Label({ label: option, xalign: 0, singleLineMode: true }));
                list.append(row);
                return row;
            });
            state.shown = state.options.map((_, index) => index);
        };
        const open = filter => {
            buildRows();
            const wanted = filter.toLowerCase();
            const shown = state.options.flatMap((option, index) => option.toLowerCase().includes(wanted) ? [index] : []);
            if (!shown.length || !native.getMapped()) { close(); return; }
            const visible = new Set(shown), before = new Set(state.shown);
            state.rows.forEach((row, index) => { if (visible.has(index) !== before.has(index)) { row.setVisible(visible.has(index)); } });
            state.shown = shown;
            // La barra de desplazamiento exige un alto mínimo, que sobra con pocas opciones.
            scroller.setPolicy(Gtk.PolicyType.NEVER, shown.length > 5 ? Gtk.PolicyType.AUTOMATIC : Gtk.PolicyType.NEVER);
            scroller.setSizeRequest(native.getWidth(), -1);
            if (!state.open) { state.open = true; state.unwatch = watchWindow(); popover.popup(); }
            highlight(wanted === "" ? state.selected : -1);
        };
        const choose = index => {
            writeComboText(state, state.options[index]);
            state.selected = index;
            close(); entry.setPosition(-1);
            signals.notify("text", "selection", "activate");
        };
        state.close = close;
        state.clearRows = () => {
            close();
            for (const row of state.rows ?? []) { list.remove(row); }
            state.rows = null; state.shown = [];
        };

        stops.push(connect(entry, "changed", () => {
            if (state.busy) { return; }
            matchComboText(state);
            if (entry.getText() === "") { close(); } else { open(entry.getText()); }
            signals.notify("text", "selection");
        }));
        stops.push(connect(entry, "activate", () => {
            if (state.open && state.highlighted !== -1) { choose(state.highlighted); return; }
            close(); signals.notify("activate");
        }));
        stops.push(connect(list, "row-activated", row => choose(row.getIndex())));
        stops.push(connect(arrow, "clicked", () => {
            if (state.open) { close(); return; }
            entry.grabFocusWithoutSelecting(); open("");
        }));
        stops.push(connect(adjustment, "changed", () => setImmediate(reveal)));
        // Flechas para recorrer la lista y Escape para cerrarla, sin quitar el foco al campo.
        const keys = new Gtk.EventControllerKey();
        keys.setPropagationPhase(Gtk.PropagationPhase.CAPTURE);
        stops.push(connect(keys, "key-pressed", key => {
            const down = key === Gdk.KEY_Down || key === Gdk.KEY_KP_Down, up = key === Gdk.KEY_Up || key === Gdk.KEY_KP_Up;
            if (!state.open) { if (down) { open(""); } return down; }
            if (key === Gdk.KEY_Escape) { close(); return true; }
            if (!down && !up) { return false; }
            const position = state.shown.indexOf(state.highlighted) + (down ? 1 : -1);
            // Subir desde la primera vuelve a lo escrito, sin sugerencia elegida.
            if (position < state.shown.length) { highlight(position < 0 ? -1 : state.shown[position]); }
            return true;
        }));
        entry.addController(keys);
        const focus = new Gtk.EventControllerFocus();
        // También avisa cuando es la ventana la que pierde el foco; el campo aún lo conserva en ella.
        stops.push(connect(focus, "leave", () => { if (!native.getRoot()?.getFocus()?.isAncestor(native)) { close(); } }));
        native.addController(focus);
        stops.push(connect(native, "unmap", close));
        stops.push(() => { if (popover.getParent()) { popover.unparent(); } });
        return track({ native, state }, stops);
    };
    // GTK avisa dos veces al sustituir un texto: al borrar el anterior y al poner el nuevo.
    const writeComboText = (state, text) => {
        state.busy = true;
        try { state.entry.setText(text); } finally { state.busy = false; }
    };
    // El índice evita recorrer las opciones cada vez que cambia el texto. Guarda la primera de cada texto.
    const setComboOptions = (state, options) => {
        state.options = [...options]; state.positions = new Map();
        state.options.forEach((option, index) => { if (!state.positions.has(option)) { state.positions.set(option, index); } });
    };
    // Con textos repetidos conserva el índice elegido mientras siga teniendo ese texto.
    const matchComboText = state => {
        const text = state.entry.getText();
        if (state.selected === -1 || state.options[state.selected] !== text) { state.selected = state.positions.get(text) ?? -1; }
    };

    // Una pieza del campo recibe el foco; quitarlo a la caja lo quita a todas.
    const focusable = {
        read: { enfocable: ({ native }) => native.getCanFocus() },
        write: { enfocable({ native }, value) { native.setCanFocus(value); } }
    };
    return {
        TimePicker: {
            create: createTimePicker,
            read: { ...focusable.read,
                valor: ({ state }) => state.fields.slice(0, state.seconds ? 3 : 2).map(field => field.getValueAsInt()) },
            write: { ...focusable.write,
                valor({ state }, value) {
                    state.fields.forEach((field, index) => field.setValue(value[index] ?? 0));
                    showSeconds(state, value.length === 3);
                    state.notify("value");
                } }
        },
        ComboBox: {
            create: createComboBox,
            read: { ...focusable.read, opciones: ({ state }) => [...state.options], texto: ({ state }) => state.entry.getText(),
                marcador: ({ state }) => state.placeholder, seleccion: ({ state }) => state.selected },
            write: { ...focusable.write,
                opciones({ state }, value) { state.clearRows(); setComboOptions(state, value); matchComboText(state); state.notify("selection"); },
                texto({ state }, value) { writeComboText(state, value); state.close(); matchComboText(state); state.notify("text", "selection"); },
                // GTK convierte la ausencia de marcador en un texto vacío.
                marcador({ state }, value) { state.entry.setPlaceholderText(value); state.placeholder = value; },
                seleccion({ state }, value) {
                    if (value >= state.options.length) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                    if (value !== -1) { writeComboText(state, state.options[value]); }
                    state.selected = value; state.close(); state.notify("text", "selection");
                } }
        }
    };
}
