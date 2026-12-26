import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/** Ventanas y diálogos con contenido propio, y la relación entre una y la que depende de ella. */
export function createGuiWindowsAdapter({ Gtk, connect, addWindow }) {
    const properties = {
        titulo: "title", redimensionable: "resizable", modal: "modal", decorada: "decorated",
        cerrable: "deletable", ocultar_al_cerrar: "hideOnClose"
    };
    const states = { activa: "isActive", maximizada: "isMaximized", pantalla_completa: "isFullscreen" };
    const createDialog = (title, owner) => {
        const dialog = new Gtk.Window({ title, modal: true, hideOnClose: true, accessibleRole: Gtk.AccessibleRole.DIALOG });
        if (owner) { dialog.setTransientFor(owner); }
        // Escape pide el cierre; un control abierto dentro del diálogo la recibe antes.
        const keys = new Gtk.ShortcutController();
        keys.addShortcut(new Gtk.Shortcut({ trigger: Gtk.ShortcutTrigger.parseString("Escape"), action: Gtk.NamedAction.new("window.close") }));
        dialog.addController(keys);
        return dialog;
    };
    const factories = {
        Window: title => new Gtk.Window({ title }),
        ApplicationWindow: title => new Gtk.ApplicationWindow({ title }),
        Dialog: createDialog
    };
    // GTK entrega a la ventana modal las pulsaciones hechas en las que bloquea. Al caer fuera
    // de ella, las tomaría como un arrastre de su borde y cambiaría de tamaño.
    const ignoreOutsidePresses = window => {
        const press = new Gtk.GestureClick();
        press.setButton(0); press.setPropagationPhase(Gtk.PropagationPhase.CAPTURE);
        const stop = connect(press, "pressed", () => {
            const pressed = Gtk.Native.getForSurface(press.getCurrentEvent().getSurface());
            if (pressed?.getRoot() !== window) { press.setState(Gtk.EventSequenceState.CLAIMED); }
        });
        window.addController(press);
        return stop;
    };
    const followOwner = (dialog, owner) => {
        // Al ocultarse, el diálogo pierde primero la actividad y enseguida deja de estar visible.
        let leaving = false;
        return [
            // Si la ventana se oculta, su diálogo no queda solo ni bloquea las demás.
            connect(owner, "notify::visible", () => { if (!owner.getVisible()) { dialog.setVisible(false); } }),
            connect(dialog, "notify::is-active", () => {
                leaving = !dialog.isActive();
                if (leaving) { setImmediate(() => { leaving = false; }); }
            }),
            // Windows puede activar otra aplicación en lugar de la ventana de la que dependía.
            connect(dialog, "notify::visible", () => {
                if (!dialog.getVisible() && leaving && owner.getVisible()) { owner.present(); }
            })
        ];
    };
    const isHidden = ({ type, native }) => type === "Dialog" && !native.getVisible();
    const close = record => {
        // GTK volvería a pedir el cierre de un diálogo que ya está oculto.
        if (isHidden(record)) { return; }
        const { native } = record;
        // Y no hace caso a una ventana que nunca se mostró: se le pide como lo haría él.
        if (native.getRealized()) { native.close(); }
        else if (!native.emit("close-request")) { native.destroy(); }
    };
    const actions = {
        [GuiFunctionName.SHOW]: ({ native }) => { native.present(); },
        [GuiFunctionName.CLOSE]: close,
        [GuiFunctionName.MAXIMIZE]: ({ native }) => { native.maximize(); },
        [GuiFunctionName.MINIMIZE]: ({ native }) => { native.minimize(); },
        [GuiFunctionName.FULLSCREEN]: ({ native }) => { native.fullscreen(); },
        [GuiFunctionName.RESTORE]: ({ native }) => { native.unfullscreen(); native.unmaximize(); native.unminimize(); }
    };
    return {
        create(type, args, { owner }) {
            if (!Object.hasOwn(factories, type)) { return null; }
            const native = factories[type](args[1], owner?.native ?? null);
            addWindow(native);
            return { native, state: { ancho: -1, alto: -1 } };
        },
        property(record, name, value, write) {
            const { type, native, state } = record;
            if (!Object.hasOwn(factories, type)) { return null; }
            if (name === "padre") { return { value: record.owner }; }
            if (Object.hasOwn(states, name)) { return { value: native[states[name]]() }; }
            // El tamaño que se pidió, no el que asigna el sistema de ventanas.
            if (name === "ancho" || name === "alto") {
                if (!write) { return { value: state[name] }; }
                const size = { ...state, [name]: value };
                native.setDefaultSize(size.ancho, size.alto);
                Object.assign(state, size);
                return { value: undefined };
            }
            if (!Object.hasOwn(properties, name)) { return null; }
            if (!write) { return { value: native[properties[name]] }; }
            native[properties[name]] = value;
            return { value: undefined };
        },
        action(record, name) {
            if (!Object.hasOwn(factories, record.type) || !Object.hasOwn(actions, name)) { return null; }
            return { value: actions[name](record) };
        },
        isHidden,
        /** Devuelve lo que hay que desconectar cuando la ventana se cierra. */
        watch(window, owner) { return [ignoreOutsidePresses(window), ...(owner ? followOwner(window, owner) : [])]; }
    };
}
