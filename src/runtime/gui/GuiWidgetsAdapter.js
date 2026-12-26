import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/**
 * Lo común a los componentes que se ven, y los contenedores que sólo reparten el espacio.
 * Cada nombre público lleva a una propiedad concreta de GTK: nunca se transforma un nombre
 * recibido en una ruta arbitraria.
 */
export function createGuiWidgetsAdapter({ Gtk, fail, connect, nativeInteger, cursorOwners, focusTarget }) {
    const orientation = { horizontal: Gtk.Orientation.HORIZONTAL, vertical: Gtk.Orientation.VERTICAL };
    const alignment = { inicio: Gtk.Align.START, centro: Gtk.Align.CENTER, fin: Gtk.Align.END, rellenar: Gtk.Align.FILL };
    const policy = { automatico: Gtk.PolicyType.AUTOMATIC, siempre: Gtk.PolicyType.ALWAYS, nunca: Gtk.PolicyType.NEVER };
    const choices = { orientacion: orientation, alineacion_horizontal: alignment, alineacion_vertical: alignment,
        politica_horizontal: policy, politica_vertical: policy };
    const common = {
        visible: "visible", habilitado: "sensitive", ancho_minimo: "widthRequest", alto_minimo: "heightRequest",
        expandir_horizontal: "hexpand", expandir_vertical: "vexpand", alineacion_horizontal: "halign", alineacion_vertical: "valign",
        margen_superior: "marginTop", margen_inferior: "marginBottom", margen_inicio: "marginStart", margen_fin: "marginEnd",
        enfocable: "focusable"
    };
    // El mismo nombre puede tener otro sentido en otro tipo.
    const own = {
        Box: { orientacion: "orientation", separacion: "spacing", homogeneo: "homogeneous" },
        Toolbar: { orientacion: "orientation", separacion: "spacing" },
        Grid: { separacion_filas: "rowSpacing", separacion_columnas: "columnSpacing",
            filas_homogeneas: "rowHomogeneous", columnas_homogeneas: "columnHomogeneous" },
        ScrolledWindow: { politica_horizontal: "hscrollbarPolicy", politica_vertical: "vscrollbarPolicy",
            desplazamiento_cinetico: "kineticScrolling", desplazamiento_superpuesto: "overlayScrolling",
            marco: "hasFrame", ancho_contenido_minimo: "minContentWidth", alto_contenido_minimo: "minContentHeight",
            ancho_contenido_maximo: "maxContentWidth", alto_contenido_maximo: "maxContentHeight" }
    };
    const factories = {
        Box: args => new Gtk.Box({ orientation: orientation[args[1]], spacing: nativeInteger(args[2]) }),
        Grid: () => new Gtk.Grid(),
        ScrolledWindow: () => new Gtk.ScrolledWindow()
    };
    const nativeName = (type, name) => {
        const table = Object.hasOwn(own, type) && Object.hasOwn(own[type], name) ? own[type] : common;
        return Object.hasOwn(table, name) ? table[name] : null;
    };
    // Con cuál se compara cada medida; -1 es «sin límite».
    const opposite = { ancho_contenido_minimo: "maxContentWidth", ancho_contenido_maximo: "minContentWidth",
        alto_contenido_minimo: "maxContentHeight", alto_contenido_maximo: "minContentHeight" };
    const requireOrder = (native, name, value) => {
        const other = native[opposite[name]];
        if (value === -1 || other === -1) { return; }
        if (name.endsWith("_minimo") ? value > other : value < other) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
    };

    const cursors = { normal: "default", puntero: "pointer", texto: "text", espera: "wait",
        cruz: "crosshair", mover: "move", prohibido: "not-allowed" };
    const cursorName = widget => widget.getCursor()?.getName() ?? null;
    // GTK cambia por su cuenta el cursor de algunos controles, por ejemplo al escribir en
    // un campo o al deshabilitar una etiqueta. Se recuerda el suyo, para volver a él con
    // NULO, y mientras tanto se repone el que pidió el programa.
    const watchCursor = (record, widget) => {
        const name = cursorName(widget);
        // "none" es el puntero que GTK oculta mientras se escribe.
        const target = { widget, own: name === "none" ? "text" : name };
        target.stop = connect(widget, "notify::cursor", () => {
            const current = cursorName(widget), wanted = cursors[record.cursor.value];
            if (current === wanted || current === "none") { return; }
            target.own = current;
            widget.setCursorFromName(wanted);
        });
        return target;
    };
    const writeCursor = (record, value) => {
        if (value === null) {
            for (const target of record.cursor?.targets ?? []) { target.stop(); target.widget.setCursorFromName(target.own); }
            record.cursor = null;
            return;
        }
        if (record.cursor) { record.cursor.value = value; }
        else {
            // Los campos de texto tienen dentro otro widget con cursor propio.
            const widgets = [...new Set([record.native, ...cursorOwners(record).map(widget => widget.getDelegate?.())])].filter(Boolean);
            record.cursor = { value };
            record.cursor.targets = widgets.map(widget => watchCursor(record, widget));
        }
        for (const { widget } of record.cursor.targets) { widget.setCursorFromName(cursors[value]); }
    };
    const special = {
        cursor: { read: record => record.cursor?.value ?? null, write: writeCursor },
        // GTK la guarda en ocho bits: mientras conserve la que escribió el programa, se lee esa.
        opacidad: {
            read: ({ native, opacity }) => Math.round(opacity * 255) / 255 === native.opacity ? opacity : native.opacity,
            write(record, value) { record.native.opacity = value; record.opacity = value; }
        }
    };
    return {
        create(type, args) { return Object.hasOwn(factories, type) ? { native: factories[type](args), state: {} } : null; },
        property(record, name, value, write) {
            if (Object.hasOwn(special, name)) { return { value: special[name][write ? "write" : "read"](record, value) }; }
            const property = nativeName(record.type, name);
            if (!property) { return null; }
            const values = Object.hasOwn(choices, name) ? choices[name] : null;
            if (!write) {
                const result = record.native[property];
                return { value: values ? Object.keys(values).find(key => values[key] === result) : result };
            }
            if (Object.hasOwn(opposite, name)) { requireOrder(record.native, name, value); }
            record.native[property] = values ? values[value] : value;
            return { value: undefined };
        },
        action(record, name) {
            switch (name) {
                case GuiFunctionName.SHOW: record.native.show(); break;
                case GuiFunctionName.HIDE: record.native.hide(); break;
                case GuiFunctionName.FOCUS: return { value: focusTarget(record).grabFocus() };
                default: return null;
            }
            return { value: undefined };
        },
        release(record) {
            for (const target of record.cursor?.targets ?? []) { target.stop(); }
            record.cursor = null;
        }
    };
}
