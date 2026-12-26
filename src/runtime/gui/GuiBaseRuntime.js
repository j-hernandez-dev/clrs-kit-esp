import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/**
 * Sesión gráfica de un programa: registra sus componentes, reparte cada operación entre los
 * adaptadores y decide cuándo termina. Autocontenida: se serializa, no captura módulos ni
 * carga GTK en el Extension Host.
 */
export async function createGuiBaseRuntime(binding, options, contract) {
    const { GUI_COMPONENTS, GuiContractError, assertGuiArgumentDomains, assertGuiNewIdentifier,
        requireGuiProperty, assertGuiPropertyDomain, requireGuiEvent, requireGuiAction, isGuiValueInDomain } = contract;
    const runtimeError = code => {
        const error = new GuiContractError(code);
        error.name = "CLRSUserError";
        return error;
    };
    const fail = code => { throw runtimeError(code); };
    const nativeFailure = error => error instanceof GuiContractError ? error : runtimeError("CLRS_GUI_NATIVE_OPERATION_FAILED");
    const gi = binding.default ?? binding;
    const Gtk = gi.require("Gtk", "4.0");
    const Gio = gi.require("Gio", "2.0");
    const GLib = gi.require("GLib", "2.0");
    const app = new Gtk.Application({ applicationId: "org.clrs.gui.runtime", flags: Gio.ApplicationFlags.NON_UNIQUE });
    const records = new Map();
    const liveWindows = new Set();
    const connections = new Set();
    const pending = new Set();
    let stopLoop;
    let held = false;
    let disposed = false;
    let mainFinished = false;
    let failure = null;
    let idle = null;
    // Cada uno conoce unos componentes. Se pregunta en este orden, y el primero que sabe responde.
    let adapters = [];
    let composites, dialogs, events, relations, theme, windows;

    // Un diálogo oculto se puede volver a mostrar, pero no mantiene vivo el programa.
    const countWindows = () => app.getWindows().length - [...liveWindows].filter(windows.isHidden).length;
    const checkIdle = () => {
        if (!mainFinished || !idle) { return; }
        if (failure) { idle.reject(failure); }
        else if (disposed || (countWindows() === 0 && pending.size === 0)) { idle.resolve(); }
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
    const connect = (object, signal, callback, after = false) => {
        const token = object.connect(signal, callback, after);
        const stop = () => { if (connections.delete(stop)) { object.disconnect(token); } };
        connections.add(stop);
        return stop;
    };
    // Un fallo dentro de una señal de las piezas internas termina el programa, no se pierde en GTK.
    const connectPiece = (object, signal, callback) => connect(object, signal, (...args) => {
        try { return callback(...args); } catch (error) { reportFailure(nativeFailure(error)); }
    });
    const deactivate = record => {
        if (!record?.live) { return; }
        record.live = false;
        liveWindows.delete(record);
        const attempt = action => { try { action(); } catch { reportFailure(nativeFailure()); } };
        for (const stop of record.stops.splice(0)) { attempt(stop); }
        attempt(() => events.release(record));
        attempt(() => dialogs.cancelParent(record));
        for (const adapter of adapters) { attempt(() => adapter.release?.(record)); }
        for (const id of record.children) { deactivate(records.get(id)); }
        for (const anchored of record.anchored.values()) { deactivate(anchored); }
        // GTK no cierra los diálogos de una ventana destruida.
        for (const dialog of [...liveWindows].filter(({ owner }) => owner === record.id)) {
            const { native } = dialog;
            deactivate(dialog);
            attempt(() => native.destroy());
        }
        record.anchored.clear(); record.children.clear(); record.native = null; record.state = null;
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
        let cleanupError;
        const safely = action => { try { action(); } catch { cleanupError ??= nativeFailure(); } };
        // Desconectar antes de destruir evita reentradas y permite cerrar aun si un callback veta el cierre.
        safely(() => events?.dispose());
        try { await dialogs?.cancelAndWait(); } catch { cleanupError ??= nativeFailure(); }
        for (const stop of connections) { safely(stop); }
        for (const adapter of adapters) { safely(() => adapter.dispose?.()); }
        for (const window of app.getWindows()) { safely(() => window.destroy()); }
        records.clear(); liveWindows.clear();
        safely(() => theme?.dispose());
        if (held) { held = false; safely(() => app.release()); }
        safely(() => stopLoop?.());
        safely(() => app.quit());
        checkIdle();
        pending.clear();
        if (cleanupError && !failure) { throw cleanupError; }
    };

    const get = id => {
        const record = records.get(id);
        if (!record?.live) { fail("CLRS_GUI_COMPONENT_NOT_FOUND"); }
        return record;
    };
    const nativeInteger = value => {
        if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) { fail("CLRS_GUI_INVALID_ARGUMENT"); }
        return value;
    };
    const ask = (method, ...args) => {
        for (const adapter of adapters) {
            const answer = adapter[method]?.(...args);
            if (answer) { return answer; }
        }
        return fail("CLRS_GUI_RUNTIME_UNSUPPORTED");
    };
    const write = (record, name, value) => {
        const { domain } = requireGuiProperty(record.type, name, "write");
        assertGuiPropertyDomain(record.type, name, value);
        if (domain.integer) { nativeInteger(value); }
        ask("property", record, name, value, true);
    };
    const read = (record, name) => {
        requireGuiProperty(record.type, name, "read");
        const { value } = ask("property", record, name, undefined, false);
        assertGuiPropertyDomain(record.type, name, value, "read");
        return value;
    };
    const create = (type, args) => {
        assertGuiNewIdentifier(args[0], records);
        const { anchor, owner: ownership, profile } = GUI_COMPONENTS[type];
        const target = anchor ? relations.requireTarget(type, args[anchor.argument]) : null;
        const owner = ownership ? relations.requireOwner(args[ownership.argument]) : null;
        const { native, state } = ask("create", type, args, { target, owner });
        const record = { id: args[0], type, native, state, live: true, parent: null, owner: owner?.id ?? null,
            children: new Set(), anchored: new Map(), stops: [] };
        records.set(record.id, record);
        target?.anchored.set(type, record);
        if (profile !== "window") { return; }
        liveWindows.add(record);
        record.stops.push(connect(native, "notify::application", () => {
            if (native.getApplication() == null) { deactivate(record); checkIdle(); }
        }), ...windows.watch(native, owner?.native ?? null));
    };
    const invoke = (name, args) => {
        if (failure) { throw failure; }
        if (disposed) { fail("CLRS_GUI_RUNTIME_CLOSED"); }
        const { kind, componentType } = assertGuiArgumentDomains(name, args, {
            isFunctionReference: value => value !== null && typeof value === "object"
                && typeof value.callback === "function" && typeof value.synchronous === "boolean"
        });
        if (kind === "factory") { return create(componentType, args); }
        if (kind === "theme") { return theme.invoke(name, args); }
        const record = get(args[0]);
        if (name === GuiFunctionName.GET) { return read(record, args[1]); }
        if (name === GuiFunctionName.SET) { return write(record, args[1], args[2]); }
        if (name === GuiFunctionName.CONNECT) { return events.connect(record, args[2], requireGuiEvent(record.type, args[1])); }
        requireGuiAction(record.type, name);
        const { value } = ask("action", record, name, args);
        if (name === GuiFunctionName.CLOSE) { sweepWindows(); }
        return value;
    };
    // Las que no cambian el estado de un componente.
    const queries = new Set([GuiFunctionName.GET, GuiFunctionName.CONNECT]);

    const responses = contract.createResponses({ invokeCallback: (...args) => options.invokeCallback(...args),
        canAnswer: record => !disposed && !failure && record.live, track: response => track(response, true) });
    try {
        // register emite startup e inicializa GtkApplication. No anidar app.run/MainLoop:
        // en Windows ese patrón bloqueaba I/O de Node durante callbacks con await.
        if (!app.register(null)) { fail("CLRS_GUI_RUNTIME_NOT_READY"); }
        app.hold(); held = true;
        stopLoop = contract.createEventLoop(GLib, () => reportFailure(nativeFailure()), sweepWindows);
        const toolkit = { Gtk, Gio, GLib, gi, fail, nativeInteger };
        theme = contract.createTheme(toolkit);
        dialogs = contract.createDialogs({ ...toolkit, get, track, isWindow: record => GUI_COMPONENTS[record.type].profile === "window" });
        windows = contract.createWindows({ ...toolkit, connect: connectPiece, addWindow: window => app.addWindow(window) });
        composites = contract.createComposites({ ...toolkit, connect: connectPiece, createInputs: contract.createInputs,
            createSections: contract.createSections, createMenus: contract.createMenus, createNavigation: contract.createNavigation, createTrees: contract.createTrees });
        const controls = contract.createControls({ ...toolkit, get, connect: connectPiece, createModels: contract.createModels });
        relations = contract.createRelations({ GUI_COMPONENTS, get, fail, nativeInteger, composites, detachListChild: controls.detachListChild });
        const widgets = contract.createWidgets({ ...toolkit, connect,
            cursorOwners: composites.cursorOwners, focusTarget: composites.focusTarget });
        adapters = [dialogs, relations, windows, composites, controls, widgets];
        events = contract.createEvents({ Gtk, gi, fail, connect, observe: composites.observe, turnOf: composites.turnOf, read,
            dispatch: responses.dispatch, reportFailure, isGuiValueInDomain });
    } catch (error) {
        failure = error;
        await dispose();
        throw nativeFailure(error);
    }
    return Object.freeze({
        invoke(name, args) {
            events.begin();
            try { return invoke(name, args); }
            catch (error) {
                if (error === failure) { throw error; }
                if (error instanceof GuiContractError) { error.name = "CLRSUserError"; throw error; }
                if (error.name === "CLRSUserError") { throw error; }
                throw nativeFailure();
            }
            finally { events.end(queries.has(name) ? null : records.get(args[0])); }
        },
        waitForIdle() {
            mainFinished = true;
            options.onWaitForIdle?.({ windows: countWindows(), pending: pending.size });
            idle ??= Promise.withResolvers();
            checkIdle();
            return idle.promise;
        },
        // Espera a las respuestas de los eventos que ya ocurrieron, aunque haya ventanas abiertas.
        async settle() {
            await responses.settle();
            if (failure) { throw failure; }
        },
        whileWaiting: responses.whileWaiting,
        dispose
    });
}
