import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/** Autocontenida: se serializa, no captura módulos ni carga GTK en el Extension Host. */
export async function createGuiBaseRuntime(binding, options, contract) {
    const { GUI_COMPONENTS, GuiContractError, assertGuiArgumentDomains, assertGuiNewIdentifier,
        requireGuiProperty, assertGuiPropertyDomain, requireGuiEvent, requireGuiAction, isGuiValueInDomain } = contract;
    const runtimeError = code => {
        const error = new GuiContractError(code);
        error.name = "CLRSUserError";
        return error;
    };
    const fail = code => { throw runtimeError(code); };
    const gi = binding.default ?? binding;
    const Gtk = gi.require("Gtk", "4.0");
    const Gio = gi.require("Gio", "2.0");
    const GLib = gi.require("GLib", "2.0");
    let app = new Gtk.Application({ applicationId: "org.clrs.gui.runtime", flags: Gio.ApplicationFlags.NON_UNIQUE });
    let stopLoop;
    const records = new Map();
    const liveWindows = new Set();
    const connections = [];
    let disposed = false;
    let mainFinished = false;
    let held = false;
    let failure = null;
    let resolveIdle;
    let rejectIdle;
    let idlePromise;
    let themeMode = "sistema";
    let themeBaseline;
    let controls;
    let composites;
    let events;
    let dialogs;
    let windows;
    const pending = new Set();
    // De lo pendiente, lo que responde a un evento. Un diálogo abierto espera a una persona.
    const responses = new Set();
    const settings = () => Gtk.Settings.getDefault() ?? fail("CLRS_GUI_NATIVE_OPERATION_FAILED");
    const rememberTheme = () => {
        themeBaseline ??= { name: settings().gtkThemeName, dark: settings().gtkApplicationPreferDarkTheme };
    };
    const profileOf = record => GUI_COMPONENTS[record.type].profile;
    const isHiddenDialog = record => GUI_COMPONENTS[record.type].owner !== null && !record.native.getVisible();
    // Un diálogo oculto se puede volver a mostrar, pero no mantiene vivo el programa.
    const countWindows = () => app.getWindows().length - [...liveWindows].filter(isHiddenDialog).length;
    const checkIdle = () => {
        if (!mainFinished || !resolveIdle) { return; }
        if (failure) { rejectIdle(failure); }
        else if (disposed || (countWindows() === 0 && pending.size === 0)) { resolveIdle(); }
    };
    const reportFailure = error => {
        failure ??= error;
        // Desbloquear un Principal que estuviera esperando un diálogo cuando
        // falla otro callback. El primer error conserva su ubicación y prioridad.
        try { dialogs?.cancelAll(); } catch { /* Se conserva el error original. */ }
        checkIdle();
    };
    const track = (promise, background = false) => {
        pending.add(promise);
        // Adjuntar siempre ambos handlers: una señal GTK nunca deja un rechazo huérfano.
        promise.then(() => { pending.delete(promise); checkIdle(); }, error => {
            pending.delete(promise);
            if (background) { reportFailure(error); }
            checkIdle();
        });
        return promise;
    };
    const dispatch = (reference, record, args, immediate) => {
        if (disposed || failure || !record.live) { return immediate; }
        if (immediate) { return options.invokeCallback(reference, record.id, args, true); }
        const response = Promise.resolve().then(() => {
            if (!disposed && record.live && !failure) { return options.invokeCallback(reference, record.id, args, false); }
        });
        const answered = () => { responses.delete(response); };
        responses.add(response);
        track(response, true).then(answered, answered);
        return false;
    };
    const connect = (object, signal, callback, after = false) => {
        const token = object.connect(signal, callback, after);
        const entry = [object, token];
        connections.push(entry);
        return () => {
            const index = connections.indexOf(entry);
            if (index === -1) { return; }
            try { object.disconnect(token); } finally { connections.splice(index, 1); }
        };
    };
    const deactivate = record => {
        if (!record?.live) { return; }
        record.live = false;
        liveWindows.delete(record);
        record.stopWindow?.(); record.stopWindow = null;
        for (const target of record.cursor?.targets ?? []) { target.stop(); }
        record.cursor = null;
        try { events?.release(record); } catch { reportFailure(runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED")); }
        try { dialogs?.cancelParent(record); } catch { reportFailure(runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED")); }
        try { controls?.release(record); composites?.release(record); } catch { failure ??= runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED"); }
        for (const id of record.children) { deactivate(records.get(id)); }
        for (const anchored of record.anchored.values()) { deactivate(anchored); }
        record.anchored.clear();
        // GTK no cierra los diálogos de una ventana destruida.
        const dialogRecords = profileOf(record) === "window" ? [...liveWindows].filter(({ owner }) => owner === record.id) : [];
        for (const dialog of dialogRecords) {
            const { native } = dialog;
            deactivate(dialog);
            try { native.destroy(); } catch { failure ??= runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED"); }
        }
        record.children.clear(); record.native = null; record.state = null;
    };
    const sweepWindows = () => {
        if (disposed) { return; }
        // El depurador también recibe órdenes mientras CLRS espera eventos/diálogos.
        // En pausa no se itera GTK: no hay reentrada ni callbacks adelantados.
        try { options.pollDebug?.(); } catch (error) { reportFailure(error); }
        // El estado nativo es autoridad, sin depender de identidad de wrappers
        // ni del orden en que GTK notifica la retirada de una ventana.
        for (const record of liveWindows) {
            if (record.native.getApplication() == null) { deactivate(record); }
        }
        checkIdle();
    };
    const dispose = async () => {
        if (disposed) { return; }
        disposed = true;
        // Desconectar antes de destruir evita reentradas y permite cerrar aun si un callback veta el cierre.
        let cleanupError;
        const safely = action => { try { action(); } catch { cleanupError ??= runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED"); } };
        safely(() => events?.dispose());
        try { await dialogs?.dispose(); } catch { cleanupError ??= runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED"); }
        for (const [object, token] of connections.splice(0)) { safely(() => object.disconnect(token)); }
        safely(() => controls?.dispose());
        controls = null;
        safely(() => composites?.dispose());
        composites = null;
        for (const window of app.getWindows()) { safely(() => window.destroy()); }
        records.clear();
        liveWindows.clear();
        if (themeBaseline) {
            safely(() => { settings().gtkThemeName = themeBaseline.name; });
            safely(() => { settings().gtkApplicationPreferDarkTheme = themeBaseline.dark; });
        }
        themeBaseline = undefined;
        themeMode = "sistema";
        if (held) { held = false; safely(() => app.release()); }
        safely(() => stopLoop?.());
        safely(() => app.quit());
        checkIdle();
        app = null;
        pending.clear();
        responses.clear();
        if (cleanupError && !failure) { throw cleanupError; }
    };
    try {
        // register emite startup e inicializa GtkApplication. No anidar app.run/MainLoop:
        // en Windows ese patrón bloqueaba I/O de Node durante callbacks con await.
        if (!app.register(null)) { fail("CLRS_GUI_RUNTIME_NOT_READY"); }
        app.hold(); held = true;
        stopLoop = contract.createEventLoop(GLib, () => reportFailure(runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED")), sweepWindows);
    } catch (error) {
        failure = error;
        await dispose();
        throw error instanceof GuiContractError ? error : runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED");
    }

    const get = id => {
        const record = records.get(id);
        if (!record?.live) { fail("CLRS_GUI_COMPONENT_NOT_FOUND"); }
        return record;
    };
    const nativeInteger = value => {
        if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
            fail("CLRS_GUI_INVALID_ARGUMENT");
        }
        return value;
    };
    const orientation = { horizontal: Gtk.Orientation.HORIZONTAL, vertical: Gtk.Orientation.VERTICAL };
    const alignment = { inicio: Gtk.Align.START, centro: Gtk.Align.CENTER, fin: Gtk.Align.END, rellenar: Gtk.Align.FILL };
    const policy = { automatico: Gtk.PolicyType.AUTOMATIC, siempre: Gtk.PolicyType.ALWAYS, nunca: Gtk.PolicyType.NEVER };
    const enums = { orientacion: orientation, alineacion_horizontal: alignment, alineacion_vertical: alignment,
        politica_horizontal: policy, politica_vertical: policy };
    // Lista cerrada por componente: el mismo nombre puede tener otro sentido en otro
    // tipo, y nunca se transforma una propiedad recibida en una ruta arbitraria de GObject.
    const widgetProperties = {
        visible: "visible", habilitado: "sensitive", opacidad: "opacity", ancho_minimo: "widthRequest",
        alto_minimo: "heightRequest", expandir_horizontal: "hexpand", expandir_vertical: "vexpand",
        alineacion_horizontal: "halign", alineacion_vertical: "valign", margen_superior: "marginTop",
        margen_inferior: "marginBottom", margen_inicio: "marginStart", margen_fin: "marginEnd",
        enfocable: "focusable"
    };
    const windowProperties = {
        titulo: "title", redimensionable: "resizable", modal: "modal", decorada: "decorated",
        cerrable: "deletable", ocultar_al_cerrar: "hideOnClose",
        activa: "isActive", maximizada: "maximized", pantalla_completa: "fullscreened"
    };
    const ownProperties = {
        Window: windowProperties,
        ApplicationWindow: windowProperties,
        Dialog: windowProperties,
        Box: { orientacion: "orientation", separacion: "spacing", homogeneo: "homogeneous" },
        Toolbar: { orientacion: "orientation", separacion: "spacing" },
        Grid: { separacion_filas: "rowSpacing", separacion_columnas: "columnSpacing",
            filas_homogeneas: "rowHomogeneous", columnas_homogeneas: "columnHomogeneous" },
        ScrolledWindow: { politica_horizontal: "hscrollbarPolicy", politica_vertical: "vscrollbarPolicy",
            desplazamiento_cinetico: "kineticScrolling", desplazamiento_superpuesto: "overlayScrolling",
            marco: "hasFrame", ancho_contenido_minimo: "minContentWidth", alto_contenido_minimo: "minContentHeight",
            ancho_contenido_maximo: "maxContentWidth", alto_contenido_maximo: "maxContentHeight" }
    };
    const nativeProperty = (type, name) => {
        for (const table of [Object.hasOwn(ownProperties, type) ? ownProperties[type] : {}, widgetProperties]) {
            if (Object.hasOwn(table, name)) { return table[name]; }
        }
        return null;
    };
    const cursors = { normal: "default", puntero: "pointer", texto: "text", espera: "wait",
        cruz: "crosshair", mover: "move", prohibido: "not-allowed" };
    // GTK cambia por su cuenta el cursor de algunos controles, por ejemplo al escribir en
    // un campo o al deshabilitar una etiqueta. Se recuerda el suyo, para volver a él con
    // NULO, y mientras tanto se repone el que pidió el programa.
    const cursorProperty = (record, value, write) => {
        if (!write) { return record.cursor?.value ?? null; }
        const nameOf = widget => widget.getCursor()?.getName() ?? null;
        if (value === null) {
            for (const target of record.cursor?.targets ?? []) { target.stop(); target.widget.setCursorFromName(target.own); }
            record.cursor = null;
            return;
        }
        if (record.cursor) { record.cursor.value = value; }
        else {
            // Los campos de texto tienen dentro otro widget con cursor propio.
            const widgets = [...new Set([record.native, ...composites.cursorOwners(record).map(widget => widget.getDelegate?.())])].filter(Boolean);
            record.cursor = { value, targets: widgets.map(widget => {
                const own = nameOf(widget);
                // "none" es el puntero que GTK oculta mientras se escribe.
                const target = { widget, own: own === "none" ? "text" : own };
                target.stop = connect(widget, "notify::cursor", () => {
                    const name = nameOf(widget), wanted = cursors[record.cursor.value];
                    if (name === wanted || name === "none") { return; }
                    target.own = name;
                    widget.setCursorFromName(wanted);
                });
                return target;
            }) };
        }
        for (const { widget } of record.cursor.targets) { widget.setCursorFromName(cursors[value]); }
    };
    const factories = {
        Window: args => { const window = new Gtk.Window(); app.addWindow(window); window.setTitle(args[1]); return window; },
        ApplicationWindow: args => { const window = new Gtk.ApplicationWindow(); app.addWindow(window); window.setTitle(args[1]); return window; },
        Dialog(args, owner) {
            const dialog = windows.createDialog(args[1], owner?.native ?? null);
            app.addWindow(dialog);
            return dialog;
        },
        Box: args => new Gtk.Box({ orientation: orientation[args[1]], spacing: nativeInteger(args[2]) }),
        Grid: () => new Gtk.Grid(),
        ScrolledWindow: () => new Gtk.ScrolledWindow()
    };
    try {
        const guarded = (object, signal, callback) => connect(object, signal, (...args) => {
            try { return callback(...args); }
            catch (error) { failure ??= error instanceof GuiContractError ? error : runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED"); checkIdle(); }
        });
        windows = contract.createWindows({ Gtk, connect: guarded });
        composites = contract.createComposites({ Gtk, Gio, GLib, gi, fail, connect: guarded, createInputs: contract.createInputs,
            createSections: contract.createSections, createMenus: contract.createMenus, createNavigation: contract.createNavigation, createTrees: contract.createTrees });
        controls = contract.createControls({ Gtk, Gio, GLib, gi, get, fail, createModels: contract.createModels, connect: guarded });
    } catch (error) {
        failure = error;
        await dispose();
        throw error instanceof GuiContractError ? error : runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED");
    }
    const property = (record, name, value, write) => {
        const descriptor = requireGuiProperty(record.type, name, write ? "write" : "read");
        if (write) {
            assertGuiPropertyDomain(record.type, name, value);
            if (descriptor.domain.integer) { nativeInteger(value); }
        }
        const adapted = dialogs.property(record, name, value, write) ?? composites.property(record, name, value, write)
            ?? controls.property(record, name, value, write);
        if (adapted) {
            if (!write) { assertGuiPropertyDomain(record.type, name, adapted.value, "read"); }
            return adapted.value;
        }
        if (profileOf(record) === "window" && (name === "ancho" || name === "alto")) {
            const size = record.state;
            if (!write) { return size[name]; }
            record.native.setDefaultSize(name === "ancho" ? value : size.ancho, name === "alto" ? value : size.alto);
            size[name] = value;
            return;
        }
        if (name === "cursor") { return cursorProperty(record, value, write); }
        if (name === "padre") { return record.owner; }
        const nativeName = nativeProperty(record.type, name);
        if (!nativeName) { fail("CLRS_GUI_RUNTIME_UNSUPPORTED"); }
        const mapping = Object.hasOwn(enums, name) ? enums[name] : null;
        if (write) {
            if (record.type === "ScrolledWindow") {
                const limits = {
                    ancho_contenido_minimo: [value, record.native.maxContentWidth],
                    ancho_contenido_maximo: [record.native.minContentWidth, value],
                    alto_contenido_minimo: [value, record.native.maxContentHeight],
                    alto_contenido_maximo: [record.native.minContentHeight, value]
                };
                if (Object.hasOwn(limits, name)) {
                    const [minimum, maximum] = limits[name];
                    if (minimum !== -1 && maximum !== -1 && minimum > maximum) {
                        fail("CLRS_GUI_INVALID_PROPERTY_VALUE");
                    }
                }
            }
            record.native[nativeName] = mapping ? mapping[value] : value;
            return;
        }
        const stateGetters = { activa: "isActive", maximizada: "isMaximized", pantalla_completa: "isFullscreen" };
        let result = Object.hasOwn(stateGetters, name) ? record.native[stateGetters[name]]() : record.native[nativeName];
        if (mapping) { result = Object.keys(mapping).find(key => mapping[key] === result); }
        assertGuiPropertyDomain(record.type, name, result, "read");
        return result;
    };
    const contain = (name, parent, args) => {
        const child = get(args[name === GuiFunctionName.ADD_SECTION ? 2 : 1]);
        const { capacity, accepts } = GUI_COMPONENTS[parent.type].children;
        if (name === GuiFunctionName.REMOVE_CHILD) {
            if (child.parent !== parent.id) { fail("CLRS_GUI_CHILD_NOT_FOUND"); }
            if (capacity === "single") { parent.native.setChild(null); }
            else if (composites.removeChild(parent, child)) { /* Se retiró junto con su título. */ }
            else if (parent.type === "ListBox") { controls.detachListChild(parent, child); }
            else { parent.native.remove(child.native); }
            parent.children.delete(child.id); child.parent = null;
            composites.childrenChanged(parent);
            return;
        }
        if (accepts === "visual" ? profileOf(child) !== "visual" : !accepts.includes(child.type)) {
            fail("CLRS_GUI_WRONG_COMPONENT_TYPE");
        }
        // Un menú no es un widget: su único padre es la barra que lo muestra.
        if (child.parent !== null || (profileOf(child) === "visual" && child.native.getParent() !== null)
            || (capacity === "single" && parent.children.size)) {
            fail("CLRS_GUI_PARENT_CONFLICT");
        }
        for (let ancestor = parent; ancestor; ancestor = ancestor.parent === null ? null : get(ancestor.parent)) {
            if (ancestor === child) { fail("CLRS_GUI_PARENT_CONFLICT"); }
        }
        if (name === GuiFunctionName.CONTAIN) { parent.native.setChild(child.native); }
        else if (name === GuiFunctionName.APPEND_CHILD || name === GuiFunctionName.PREPEND_CHILD) {
            const first = name === GuiFunctionName.PREPEND_CHILD;
            if (!composites.insertChild(parent, child, first)) { parent.native[first ? "prepend" : "append"](child.native); }
        }
        else if (name === GuiFunctionName.ADD_SECTION) { composites.addSection(parent, args[1], child); }
        else {
            const position = args.slice(2).map(nativeInteger);
            nativeInteger(position[0] + position[2]); nativeInteger(position[1] + position[3]);
            parent.native.attach(child.native, ...position);
        }
        parent.children.add(child.id); child.parent = parent.id;
        composites.childrenChanged(parent);
    };
    // Anclar no cambia el padre del destino, y termina cuando el destino se cierra.
    const requireTarget = (type, id) => {
        const target = get(id);
        if (profileOf(target) === "resource") { fail("CLRS_GUI_WRONG_COMPONENT_TYPE"); }
        if (target.anchored.has(type)) { fail("CLRS_GUI_TARGET_CONFLICT"); }
        return target;
    };
    const requireOwner = id => {
        if (id === null) { return null; }
        const owner = get(id);
        if (profileOf(owner) !== "window") { fail("CLRS_GUI_WRONG_COMPONENT_TYPE"); }
        return owner;
    };
    const invoke = (name, args) => {
        if (failure) { throw failure; }
        if (disposed) { fail("CLRS_GUI_RUNTIME_CLOSED"); }
        const definition = assertGuiArgumentDomains(name, args, {
            isFunctionReference: value => value !== null && typeof value === "object"
                && typeof value.callback === "function" && typeof value.synchronous === "boolean"
        });
        if (definition.kind === "factory") {
            assertGuiNewIdentifier(args[0], records);
            const { anchor, owner: ownership } = GUI_COMPONENTS[definition.componentType];
            const target = anchor ? requireTarget(definition.componentType, args[anchor.argument]) : null;
            const owner = ownership ? requireOwner(args[ownership.argument]) : null;
            const created = Object.hasOwn(factories, definition.componentType)
                ? { native: factories[definition.componentType](args, owner), state: { ancho: -1, alto: -1 } }
                : dialogs.create(definition.componentType, args) ?? composites.create(definition.componentType, args, target)
                    ?? controls.create(definition.componentType, args);
            if (!created) { fail("CLRS_GUI_RUNTIME_UNSUPPORTED"); }
            const { native, state } = created;
            const record = { id: args[0], type: definition.componentType, native,
                state, live: true, parent: null, owner: owner?.id ?? null, children: new Set(), anchored: new Map(), cursor: null };
            records.set(args[0], record);
            target?.anchored.set(record.type, record);
            if (profileOf(record) === "window") {
                liveWindows.add(record);
                const stops = [connect(native, "notify::application", () => {
                    if (native.getApplication() == null) { deactivate(record); checkIdle(); }
                }), ...windows.watch(native, owner?.native ?? null)];
                record.stopWindow = () => { for (const stop of stops) { stop(); } };
            }
            return;
        }
        if (definition.kind === "theme") {
            if (name === GuiFunctionName.GET_THEME) { return settings().gtkThemeName; }
            if (name === GuiFunctionName.GET_THEME_MODE) { return themeMode; }
            rememberTheme();
            if (name === GuiFunctionName.SET_THEME) { settings().gtkThemeName = args[0]; }
            else {
                settings().gtkApplicationPreferDarkTheme = args[0] === "sistema" ? themeBaseline.dark : args[0] === "oscuro";
                themeMode = args[0];
            }
            return;
        }
        const record = get(args[0]);
        if (name === GuiFunctionName.SET || name === GuiFunctionName.GET) { return property(record, args[1], args[2], name === GuiFunctionName.SET); }
        if (name === GuiFunctionName.CONNECT) {
            events.connect(record, args[2], requireGuiEvent(record.type, args[1]));
            return;
        }
        requireGuiAction(record.type, name);
        const dialogResult = dialogs.action(record, name, args);
        if (dialogResult) { return dialogResult.value; }
        if ([GuiFunctionName.CONTAIN, GuiFunctionName.REMOVE_CHILD, GuiFunctionName.APPEND_CHILD, GuiFunctionName.PREPEND_CHILD, GuiFunctionName.PLACE, GuiFunctionName.ADD_SECTION].includes(name)) { return contain(name, record, args); }
        if (controls.action(record, name, args)) { return; }
        switch (name) {
            case GuiFunctionName.SHOW: if (profileOf(record) === "window") { record.native.present(); } else { record.native.show(); } return;
            case GuiFunctionName.HIDE: record.native.hide(); return;
            case GuiFunctionName.FOCUS: return composites.focusTarget(record).grabFocus();
            case GuiFunctionName.CLOSE:
                // GTK volvería a pedir el cierre de un diálogo que ya está oculto.
                if (isHiddenDialog(record)) { return; }
                record.native.close(); sweepWindows(); return;
            case GuiFunctionName.MAXIMIZE: record.native.maximize(); return;
            case GuiFunctionName.MINIMIZE: record.native.minimize(); return;
            case GuiFunctionName.FULLSCREEN: record.native.fullscreen(); return;
            case GuiFunctionName.RESTORE: record.native.unfullscreen(); record.native.unmaximize(); record.native.unminimize(); return;
            default: fail("CLRS_GUI_RUNTIME_UNSUPPORTED");
        }
    };
    try {
        dialogs = contract.createDialogs({ Gtk, Gio, gi, get, fail, track,
            isWindow: record => profileOf(record) === "window" });
        events = contract.createEvents({ Gtk, gi, connect, observe: (...args) => composites.observe(...args), turnOf: record => composites.turnOf(record), read: (record, name) => property(record, name, undefined, false),
            fail, dispatch, reportFailure, isGuiValueInDomain });
    } catch (error) { await dispose(); throw error; }
    return Object.freeze({
        invoke(name, args) {
            events.begin();
            try { return invoke(name, args); }
            catch (error) {
                if (error === failure) { throw error; }
                if (error instanceof GuiContractError) { error.name = "CLRSUserError"; throw error; }
                if (error.name === "CLRSUserError") { throw error; }
                throw runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED");
            }
            finally { events.end(); }
        },
        waitForIdle() {
            mainFinished = true;
            options.onWaitForIdle?.({ windows: countWindows(), pending: pending.size });
            idlePromise ??= new Promise((resolve, reject) => { resolveIdle = resolve; rejectIdle = reject; });
            checkIdle();
            return idlePromise;
        },
        // Espera a las respuestas de los eventos que ya ocurrieron, aunque haya ventanas abiertas.
        async settle() {
            while (responses.size > 0) { await Promise.allSettled([...responses]); }
            if (failure) { throw failure; }
        },
        dispose
    });
}
