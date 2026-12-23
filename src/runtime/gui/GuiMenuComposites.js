/**
 * Menús. El programa ve una lista de textos y recibe el índice y el texto elegidos: el
 * modelo, las acciones, los gestos y la lista emergente de GTK son privados.
 */
export function createGuiMenuComposites({ Gtk, Gio, GLib, gi, connect, observable, track }) {
    // GTK toma el guion bajo como marca de atajo; doble, se muestra tal cual.
    const literal = text => text.replaceAll("_", "__");
    let created = 0;
    const createChoices = options => {
        const state = { ...observable(), name: "clrs-menu-" + ++created, options: [], enabled: true, changed() {},
            model: new Gio.Menu(), group: new Gio.SimpleActionGroup(),
            // Una sola acción con el índice como dato: cambiar las opciones no deja otras anteriores.
            action: Gio.SimpleAction.new("elegir", GLib.VariantType.new("i")) };
        state.group.addAction(state.action);
        writeOptions(state, options);
        return { state, stop: connect(state.action, "activate", choice => {
            const index = choice.getInt32();
            state.send("activate", index, state.options[index]);
        }) };
    };
    const writeOptions = (state, options) => {
        state.options = [...options];
        state.model.removeAll();
        state.options.forEach((option, index) => state.model.append(literal(option), `${state.name}.elegir(${index})`));
    };
    const usable = state => state.enabled && state.options.length > 0;
    const choices = {
        read: { opciones: ({ state }) => [...state.options], habilitado: ({ state }) => state.enabled },
        write: {
            opciones({ state }, value) { writeOptions(state, value); state.changed(); },
            habilitado({ state }, value) { state.enabled = value; state.action.setEnabled(value); state.changed(); }
        }
    };

    const createMenu = args => {
        const { state, stop } = createChoices(args[2]);
        Object.assign(state, { title: args[1], bar: null, changed() { if (state.bar) { showUsable(state.bar); } } });
        return track({ native: state.model, state }, [stop]);
    };
    // GTK crea un título por menú, en el mismo orden.
    const titlesOf = native => {
        const titles = [];
        for (let title = native.getFirstChild(); title; title = title.getNextSibling()) { titles.push(title); }
        return titles;
    };
    const showUsable = ({ native, state }) => {
        const titles = titlesOf(native);
        state.menus.forEach((menu, index) => titles[index].setSensitive(usable(menu)));
    };
    const holdsFocus = title => {
        const focus = title.getRoot()?.getFocus();
        return focus === title || focus?.isAncestor(title) === true;
    };
    const showTitle = (bar, index) => {
        const menu = bar.state.menus[index];
        bar.state.model.insertSubmenu(index, literal(menu.title), menu.model);
        showUsable(bar);
    };
    const createBar = () => {
        const model = new Gio.Menu(), native = Gtk.PopoverMenuBar.newFromModel(model);
        // La barra no recibe el foco: lo recibe un título que se pueda abrir.
        const state = { model, menus: [], get focus() { return titlesOf(native).find(title => title.getSensitive()); } };
        return track({ native, state }, [() => { for (const menu of [...state.menus]) { unlink({ native, state }, menu); } }]);
    };
    // El menú no es un widget: la barra muestra su modelo y usa sus acciones.
    const link = (bar, menu, index) => {
        bar.state.menus.splice(index, 0, menu); menu.bar = bar;
        bar.native.insertActionGroup(menu.name, menu.group);
        showTitle(bar, index);
    };
    const unlink = ({ native, state }, menu) => {
        const index = state.menus.indexOf(menu);
        state.menus.splice(index, 1); menu.bar = null;
        state.model.remove(index);
        native.insertActionGroup(menu.name, null);
    };

    const createContextMenu = (args, target) => {
        const { state, stop } = createChoices(args[2]);
        const { native } = target, Gdk = gi.require("Gdk", "4.0");
        let opened = null;
        const close = () => {
            if (!opened) { return; }
            const { popover, stopClosed } = opened;
            opened = null; stopClosed();
            if (popover.getParent()) { popover.unparent(); }
        };
        const open = (x, y) => {
            close();
            const popover = Gtk.PopoverMenu.newFromModel(state.model), point = new Gdk.Rectangle();
            Object.assign(point, { x: Math.round(x), y: Math.round(y), width: 1, height: 1 });
            popover.setParent(native); popover.setPointingTo(point);
            popover.setHasArrow(false); popover.setHalign(Gtk.Align.START); popover.setPosition(Gtk.PositionType.BOTTOM);
            // GTK avisa del cierre antes que de la opción elegida: la lista se retira después de ambos.
            opened = { popover, stopClosed: connect(popover, "closed", () => setImmediate(() => {
                if (opened?.popover === popover) { close(); }
            })) };
            popover.popup();
        };
        // Los campos y las etiquetas seleccionables tienen un menú de edición: las opciones se le suman.
        const texts = (target.state.cursorOwners ?? [native])
            .map(widget => [widget, widget.getDelegate?.()].find(text => text?.setExtraMenu)).filter(Boolean);
        // Su menú adicional no se cambia: se llena o se vacía, porque Entry no admite retirarlo.
        const extra = new Gio.Menu();
        for (const text of texts) { text.setExtraMenu(extra); }
        const editing = () => texts.includes(native) && (native.getSelectable?.() ?? !native.getDelegate);
        const opens = () => usable(state) && !editing();

        const press = new Gtk.GestureClick();
        press.setButton(0);
        const pressed = connect(press, "pressed", (_count, x, y) => {
            const event = press.getCurrentEvent();
            // Una lista abierta también es descendiente del destino, pero tiene su propia superficie.
            if (opens() && event.triggersContextMenu() && event.getSurface() === native.getNative().getSurface()) { open(x, y); }
        });
        const hold = new Gtk.GestureLongPress({ touchOnly: true });
        const held = connect(hold, "pressed", (x, y) => {
            if (texts.length || !opens()) { return; }
            hold.setState(Gtk.EventSequenceState.CLAIMED);
            open(x, y);
        });
        const keys = new Gtk.EventControllerKey();
        const asked = connect(keys, "key-pressed", (key, _code, modifiers) => {
            const asks = key === Gdk.KEY_Menu || (key === Gdk.KEY_F10 && (modifiers & Gdk.ModifierType.SHIFT_MASK) !== 0);
            if (!asks || !opens()) { return false; }
            // Aparece junto a lo que tiene el foco, que puede ser algo dentro del destino.
            const focus = native.getRoot().getFocus();
            const [, area] = (focus?.isAncestor(native) ? focus : native).computeBounds(native);
            open(area.getX() + area.getWidth() / 2, area.getY() + area.getHeight() / 2);
            return true;
        });
        for (const controller of [press, hold, keys]) { native.addController(controller); }
        native.insertActionGroup(state.name, state.group);
        const offer = shown => {
            extra.removeAll();
            if (shown) { extra.appendSection(null, state.model); }
            // El de un enlace sólo copia su dirección y se abriría encima.
            target.state.ownMenu?.setPropagationPhase(shown ? Gtk.PropagationPhase.NONE : Gtk.PropagationPhase.BUBBLE);
            if (!shown) { close(); }
        };
        Object.assign(state, { target: target.id, changed() { offer(usable(state)); } });
        state.changed();
        return track({ native, state }, [stop, pressed, held, asked, () => {
            offer(false);
            for (const controller of [press, hold, keys]) { native.removeController(controller); }
            native.insertActionGroup(state.name, null);
        }]);
    };
    return {
        Menu: {
            create: createMenu,
            read: { ...choices.read, titulo: ({ state }) => state.title },
            write: { ...choices.write,
                titulo({ state }, value) {
                    if (value === state.title) { return; }
                    state.title = value;
                    if (!state.bar) { return; }
                    // GTK sustituye el título por otro: si tenía el foco, pasa al nuevo.
                    const { bar } = state, index = bar.state.menus.indexOf(state);
                    const focused = holdsFocus(titlesOf(bar.native)[index]);
                    bar.state.model.remove(index);
                    showTitle(bar, index);
                    if (focused) { titlesOf(bar.native)[index].grabFocus(); }
                } }
        },
        MenuBar: {
            create: createBar,
            insertChild(record, child, first) { link(record, child.state, first ? 0 : record.state.menus.length); },
            removeChild(record, child) { unlink(record, child.state); },
            read: { cantidad: ({ state }) => state.menus.length, enfocable: ({ native }) => native.getCanFocus() },
            write: { enfocable({ native }, value) { native.setCanFocus(value); } }
        },
        ContextMenu: {
            create: createContextMenu,
            read: { ...choices.read, destino: ({ state }) => state.target }, write: choices.write
        }
    };
}
