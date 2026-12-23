/**
 * Ruta de navegación, barra de herramientas y barra de desplazamiento. Los botones de
 * la ruta, el control interno y su ajuste son privados.
 */
export function createGuiNavigationComposites({ Gtk, gi, fail, connect, useStyles, observable, track }) {
    const orientation = { horizontal: Gtk.Orientation.HORIZONTAL, vertical: Gtk.Orientation.VERTICAL };

    const createBreadcrumbs = args => {
        useStyles();
        const native = new Gtk.Box({ accessibleRole: Gtk.AccessibleRole.NAVIGATION });
        native.addCssClass("clrs-migas");
        // La ruta no recibe el foco: lo recibe su primer botón, si lo hay.
        const state = { ...observable(), route: [], buttons: [], stops: [], get focus() { return state.buttons[0]; } };
        showRoute({ native, state }, args[1]);
        return track({ native, state }, [() => stopButtons(state)]);
    };
    const stopButtons = state => { for (const stop of state.stops.splice(0)) { stop(); } };
    const showRoute = ({ native, state }, route) => {
        const { EllipsizeMode } = gi.require("Pango", "1.0");
        const previous = [];
        for (let piece = native.getFirstChild(); piece; piece = piece.getNextSibling()) { previous.push(piece); }
        const focused = state.buttons.findIndex(button => button.hasFocus());
        stopButtons(state);
        state.route = [...route];
        // El último elemento es el lugar actual: informa, pero no se elige.
        state.buttons = state.route.slice(0, -1).map((text, index) => {
            const button = new Gtk.Button({ label: text, hasFrame: false });
            // Con poco espacio se recorta cada texto, en vez de ensanchar la ventana.
            button.getChild().setEllipsize(EllipsizeMode.END);
            state.stops.push(connect(button, "clicked", () => state.send("activate", index, text)));
            native.append(button);
            native.append(new Gtk.Image({ iconName: "pan-end-symbolic", accessibleRole: Gtk.AccessibleRole.PRESENTATION }));
            return button;
        });
        if (state.route.length) { native.append(new Gtk.Label({ label: state.route.at(-1), ellipsize: EllipsizeMode.END })); }
        // El foco pasa a la ruta nueva antes de retirar la anterior: si no, saldría de ella.
        if (focused !== -1) { state.buttons[Math.min(focused, state.buttons.length - 1)]?.grabFocus(); }
        for (const piece of previous) { native.remove(piece); }
    };

    const createToolbar = () => {
        const native = new Gtk.Box({ spacing: 4, accessibleRole: Gtk.AccessibleRole.TOOLBAR });
        // Estilo de barra de herramientas del propio tema.
        native.addCssClass("toolbar");
        return { native, state: {} };
    };

    const createScrollbar = args => {
        useStyles();
        const adjustment = new Gtk.Adjustment(), native = Gtk.Scrollbar.new(orientation[args[1]], adjustment);
        native.addCssClass("clrs-desplazamiento");
        const signals = observable(), Gdk = gi.require("Gdk", "4.0"), { ScrollType } = Gtk;
        // GTK la usa junto a un contenido que ya se recorre con el teclado; sola, necesita el foco y las teclas.
        const range = native.getFirstChild(), keys = new Gtk.EventControllerKey();
        range.setFocusable(true);
        const moves = new Map(Object.entries({ Left: ScrollType.STEP_LEFT, Right: ScrollType.STEP_RIGHT,
            Up: ScrollType.STEP_UP, Down: ScrollType.STEP_DOWN, Page_Up: ScrollType.PAGE_UP, Page_Down: ScrollType.PAGE_DOWN,
            Home: ScrollType.START, End: ScrollType.END
        }).flatMap(([key, move]) => [[Gdk["KEY_" + key], move], [Gdk["KEY_KP_" + key], move]]));
        const { CONTROL_MASK, ALT_MASK } = Gdk.ModifierType;
        const stops = [connect(adjustment, "value-changed", () => signals.notify("value")),
            connect(keys, "key-pressed", (key, _code, modifiers) => {
                if (!moves.has(key) || (modifiers & (CONTROL_MASK | ALT_MASK)) !== 0) { return false; }
                range.emit("move-slider", moves.get(key));
                return true;
            })];
        native.addController(keys);
        const state = { ...signals, adjustment, focus: range, limits: { minimo: 0, maximo: 100, paso: 1, pagina: 10 } };
        configure(state);
        return track({ native, state }, stops);
    };
    const inside = ({ minimo, maximo }, value) => Math.min(Math.max(value, minimo), maximo);
    // En GTK el último valor alcanzable es el límite superior menos la página.
    const configure = ({ adjustment, limits }) => {
        const { minimo, maximo, paso, pagina } = limits;
        adjustment.configure(inside(limits, adjustment.getValue()), minimo, maximo + pagina, paso, pagina, pagina);
    };
    const limit = name => ({
        read: ({ state }) => state.limits[name],
        write({ state }, value) {
            const limits = { ...state.limits, [name]: value };
            if (limits.minimo > limits.maximo) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
            state.limits = limits;
            configure(state);
        }
    });
    const limits = Object.entries({ minimo: limit("minimo"), maximo: limit("maximo"), paso: limit("paso"), pagina: limit("pagina") });
    const limitAccess = access => Object.fromEntries(limits.map(([name, property]) => [name, property[access]]));
    return {
        Breadcrumbs: {
            create: createBreadcrumbs,
            read: { ruta: ({ state }) => [...state.route], actual: ({ state }) => state.route.at(-1) ?? null,
                enfocable: ({ native }) => native.getCanFocus() },
            write: { ruta: showRoute, enfocable({ native }, value) { native.setCanFocus(value); } }
        },
        Toolbar: { create: createToolbar },
        Scrollbar: {
            create: createScrollbar,
            read: { ...limitAccess("read"), enfocable: ({ state }) => state.focus.getFocusable(),
                // El cálculo de GTK puede pasarse del límite por redondeo.
                valor: ({ state }) => inside(state.limits, state.adjustment.getValue()) },
            write: { ...limitAccess("write"), enfocable({ state }, value) { state.focus.setFocusable(value); },
                valor({ state }, value) {
                    if (value !== inside(state.limits, value)) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                    state.adjustment.setValue(value);
                } }
        }
    };
}
