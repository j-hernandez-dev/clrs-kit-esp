import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/**
 * Controles de GTK. De cada uno se declara aquí cómo se crea y cómo se lee y se escribe cada
 * una de sus propiedades; las comunes a todos están en el adaptador de componentes.
 */
export function createGuiControlsAdapter({ Gtk, GLib, gi, fail, get, connect, createModels }) {
    const Pango = gi.require("Pango", "1.0");
    const orientation = { horizontal: Gtk.Orientation.HORIZONTAL, vertical: Gtk.Orientation.VERTICAL };
    const justification = { izquierda: Gtk.Justification.LEFT, derecha: Gtk.Justification.RIGHT,
        centro: Gtk.Justification.CENTER, rellenar: Gtk.Justification.FILL };
    const ellipsis = { ninguno: Pango.EllipsizeMode.NONE, inicio: Pango.EllipsizeMode.START,
        medio: Pango.EllipsizeMode.MIDDLE, fin: Pango.EllipsizeMode.END };
    const position = { izquierda: Gtk.PositionType.LEFT, derecha: Gtk.PositionType.RIGHT,
        arriba: Gtk.PositionType.TOP, abajo: Gtk.PositionType.BOTTOM };
    const wrap = { ninguno: Gtk.WrapMode.NONE, caracter: Gtk.WrapMode.CHAR,
        palabra: Gtk.WrapMode.WORD, palabra_caracter: Gtk.WrapMode.WORD_CHAR };
    const labelWrap = { caracter: Pango.WrapMode.CHAR, palabra: Pango.WrapMode.WORD, palabra_caracter: Pango.WrapMode.WORD_CHAR };

    // Una propiedad con su par de métodos de GTK y, si sus valores son una lista cerrada, cuáles son.
    const direct = (getter, setter, values = null) => ({
        read({ native }) {
            const value = native[getter]();
            return values ? Object.keys(values).find(key => values[key] === value) : value;
        },
        write({ native }, value) { native[setter](values ? values[value] : value); }
    });
    // GTK devuelve NULL si un botón muestra un icono, y si un marco no tiene leyenda.
    const text = (getter, setter) => ({ ...direct(getter, setter), read: ({ native }) => native[getter]() ?? "" });
    // GTK convierte la ausencia de texto en un texto vacío: se recuerda cuál de los dos pidió el programa.
    const optionalText = (key, setText) => ({
        read: ({ state }) => state[key] ?? null,
        write({ native, state }, value) { setText(native, value); state[key] = value; }
    });
    // Sin icono no hay nada que quitar: se conserva el texto o el archivo que se ve.
    const icon = (setter, clear) => ({
        read: ({ native }) => native.getIconName(),
        write({ native }, value) {
            if (value !== null) { native[setter](value); }
            else if (native.getIconName() !== null) { clear(native); }
        }
    });

    const limit = (read, change = null) => ({
        read: ({ native }) => read(native.getAdjustment()),
        write({ native }, value) {
            const adjustment = native.getAdjustment(), [lower, upper] = change(value, adjustment.getLower(), adjustment.getUpper());
            if (lower > upper) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
            native.setRange(lower, upper);
        }
    });
    const range = maximumDigits => ({
        valor: {
            read: ({ native }) => native.getValue(),
            write({ native }, value) {
                const adjustment = native.getAdjustment();
                // GTK recorta en silencio; el contrato exige un valor dentro del intervalo.
                if (value < adjustment.getLower() || value > adjustment.getUpper()) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                native.setValue(value);
            }
        },
        minimo: limit(adjustment => adjustment.getLower(), (value, _lower, upper) => [value, upper]),
        maximo: limit(adjustment => adjustment.getUpper(), (value, lower) => [lower, value]),
        paso: {
            read: ({ native }) => native.getAdjustment().getStepIncrement(),
            write({ native }, value) { native.setIncrements(value, native.getAdjustment().getPageIncrement()); }
        },
        decimales: {
            read: ({ native }) => native.getDigits(),
            write({ native }, value) {
                if (value > maximumDigits) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                native.setDigits(value);
            }
        }
    });

    const groups = new Map();
    const toggleGroup = {
        read: record => [...groups.get(record.id) ?? []].find(id => id !== record.id) ?? null,
        write(record, value) {
            const target = value === null ? null : get(value);
            if (target && target.type !== record.type) { fail("CLRS_GUI_WRONG_COMPONENT_TYPE"); }
            if (target === record) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
            record.native.setGroup(target?.native ?? null);
            leaveToggleGroup(record);
            const group = target ? groups.get(target.id) ?? new Set([target.id]) : new Set();
            group.add(record.id); groups.set(record.id, group);
            if (target) { groups.set(target.id, group); }
        }
    };
    const leaveToggleGroup = record => { groups.get(record.id)?.delete(record.id); groups.delete(record.id); };
    // GTK dibuja como casilla un botón sin grupo: cada grupo de radios conserva uno
    // oculto, que además evita depender de cuál se creó primero.
    const radioGroups = new Map();
    const joinRadioGroup = (native, key) => {
        const group = radioGroups.get(key) ?? { anchor: new Gtk.CheckButton(), members: 0 };
        native.setGroup(group.anchor); group.members++;
        radioGroups.set(key, group);
    };
    const leaveRadioGroup = ({ native, state }) => {
        const group = radioGroups.get(state.group);
        native.setGroup(null);
        if (group && --group.members === 0) { radioGroups.delete(state.group); }
    };
    // Un enlace trae su propio menú contextual; se recuerda su gesto antes de que haya otros.
    const ownMenuOf = native => {
        const controllers = native.observeControllers();
        for (let index = 0; index < controllers.getNItems(); index++) {
            const controller = controllers.getItem(index);
            if (controller instanceof Gtk.GestureClick && controller.getButton() === 0) { return controller; }
        }
        return null;
    };

    const editable = { texto: direct("getText", "setText"), editable: direct("getEditable", "setEditable") };
    const button = { texto: text("getLabel", "setLabel"), icono: icon("setIconName", native => native.setChild(null)),
        marco: direct("getHasFrame", "setHasFrame") };
    const active = direct("getActive", "setActive");
    const lineOrientation = direct("getOrientation", "setOrientation", orientation);
    const catalog = {
        Label: {
            create: args => new Gtk.Label({ label: args[1] }),
            properties: {
                texto: direct("getText", "setText"), seleccionable: direct("getSelectable", "setSelectable"), ajuste_linea: direct("getWrap", "setWrap"),
                modo_ajuste: {
                    read: ({ native }) => native.getWrap() ? Object.keys(labelWrap).find(key => labelWrap[key] === native.getWrapMode()) : "ninguno",
                    write({ native }, value) {
                        native.setWrap(value !== "ninguno");
                        if (value !== "ninguno") { native.setWrapMode(labelWrap[value]); }
                    }
                },
                justificacion: direct("getJustify", "setJustify", justification), elipsis: direct("getEllipsize", "setEllipsize", ellipsis),
                ancho_caracteres: direct("getWidthChars", "setWidthChars")
            }
        },
        Entry: {
            create: () => new Gtk.Entry(),
            properties: {
                ...editable, marcador: optionalText("placeholder", (native, value) => native.setPlaceholderText(value)),
                longitud_maxima: direct("getMaxLength", "setMaxLength"), ancho_caracteres: direct("getWidthChars", "setWidthChars"),
                // GTK la guarda con menos precisión: mientras conserve la que escribió el programa, se lee esa.
                alineacion_texto: {
                    read: ({ native, state }) => Math.fround(state.alignment) === native.getAlignment() ? state.alignment : native.getAlignment(),
                    write({ native, state }, value) { native.setAlignment(value); state.alignment = value; }
                },
                marco: direct("getHasFrame", "setHasFrame")
            }
        },
        PasswordEntry: {
            create: () => new Gtk.PasswordEntry(),
            properties: {
                // Su propio marcador no admite NULO; el del texto que contiene, sí.
                ...editable, marcador: optionalText("placeholder", (native, value) => native.getDelegate().setPlaceholderText(value)),
                mostrar_revelar: direct("getShowPeekIcon", "setShowPeekIcon"),
                activar_predeterminado: { read: ({ native }) => native.activatesDefault, write({ native }, value) { native.activatesDefault = value; } }
            }
        },
        TextView: {
            create: () => new Gtk.TextView(),
            properties: {
                texto: {
                    read({ native }) { const buffer = native.getBuffer(), [start, end] = buffer.getBounds(); return buffer.getText(start, end, true); },
                    write({ native }, value) { native.getBuffer().setText(value, -1); }
                },
                editable: direct("getEditable", "setEditable"), modo_ajuste: direct("getWrapMode", "setWrapMode", wrap),
                monoespaciado: direct("getMonospace", "setMonospace"), acepta_tabulador: direct("getAcceptsTab", "setAcceptsTab"),
                cursor_visible: direct("getCursorVisible", "setCursorVisible"), sobrescritura: direct("getOverwrite", "setOverwrite")
            }
        },
        Button: { create: args => new Gtk.Button({ label: args[1] }), properties: button },
        CheckButton: {
            create: args => new Gtk.CheckButton({ label: args[1] }),
            properties: { texto: text("getLabel", "setLabel"), activo: active, indeterminado: direct("getInconsistent", "setInconsistent") }
        },
        RadioButton: {
            create(args) { const native = new Gtk.CheckButton({ label: args[1] }); joinRadioGroup(native, args[2]); return native; },
            state: (_native, args) => ({ group: args[2] }),
            properties: { texto: text("getLabel", "setLabel"), activo: active, grupo: { read: ({ state }) => state.group } },
            release: leaveRadioGroup
        },
        // Rellenar el espacio, como hace GTK por defecto, deforma el interruptor.
        Switch: { create: () => new Gtk.Switch({ halign: Gtk.Align.START, valign: Gtk.Align.CENTER }), properties: { activo: active } },
        ToggleButton: {
            create: args => new Gtk.ToggleButton({ label: args[1] }),
            properties: { ...button, activo: active, grupo: toggleGroup },
            release(record) { record.native.setGroup(null); leaveToggleGroup(record); }
        },
        LinkButton: {
            create: args => Gtk.LinkButton.newWithLabel(args[1], args[2]),
            state: native => ({ ownMenu: ownMenuOf(native) }),
            properties: { ...button, uri: direct("getUri", "setUri"), visitado: direct("getVisited", "setVisited") }
        },
        SpinButton: {
            create: args => Gtk.SpinButton.newWithRange(args[1], args[2], args[3]),
            properties: { ...range(20), solo_numeros: direct("getNumeric", "setNumeric"), ajustar_saltos: direct("getSnapToTicks", "setSnapToTicks"),
                ciclico: direct("getWrap", "setWrap") }
        },
        Scale: {
            create: args => args[2] === args[3]
                ? Gtk.Scale.new(orientation[args[1]], Gtk.Adjustment.new(args[2], args[2], args[3], args[4], args[4], 0))
                : Gtk.Scale.newWithRange(orientation[args[1]], args[2], args[3], args[4]),
            properties: { ...range(64), orientacion: lineOrientation, mostrar_valor: direct("getDrawValue", "setDrawValue"),
                posicion_valor: direct("getValuePos", "setValuePos", position), mostrar_origen: direct("getHasOrigin", "setHasOrigin"),
                invertido: direct("getInverted", "setInverted") }
        },
        ProgressBar: {
            create: () => new Gtk.ProgressBar(),
            properties: { orientacion: lineOrientation, progreso: direct("getFraction", "setFraction"),
                texto: optionalText("text", (native, value) => native.setText(value)), mostrar_texto: direct("getShowText", "setShowText"),
                invertido: direct("getInverted", "setInverted"), paso_pulso: direct("getPulseStep", "setPulseStep") }
        },
        Spinner: { create: () => new Gtk.Spinner(), properties: { activo: direct("getSpinning") } },
        Calendar: {
            create: () => new Gtk.Calendar(),
            properties: {
                fecha: {
                    read({ native }) { const date = native.getDate(); return [date.getYear(), date.getMonth(), date.getDayOfMonth()]; },
                    write({ native }, value) { native.selectDay(GLib.DateTime.newLocal(...value, 12, 0, 0)); }
                },
                mostrar_dias_semana: direct("getShowDayNames", "setShowDayNames"), mostrar_encabezado: direct("getShowHeading", "setShowHeading"),
                mostrar_numeros_semana: direct("getShowWeekNumbers", "setShowWeekNumbers")
            }
        },
        Image: {
            create: args => Gtk.Image.newFromFile(args[1]),
            properties: { archivo: { write({ native }, value) { native.setFromFile(value); } }, icono: icon("setFromIconName", native => native.clear()),
                tamano_pixel: direct("getPixelSize", "setPixelSize") }
        },
        Group: {
            // Un título vacío no reserva sitio para la leyenda del marco.
            create: args => new Gtk.Frame(args[1] === "" ? {} : { label: args[1] }),
            properties: { titulo: { ...text("getLabel", "setLabel"), write({ native }, value) { native.setLabel(value === "" ? null : value); } } }
        },
        Expander: {
            create: args => new Gtk.Expander({ label: args[1] }),
            properties: { titulo: text("getLabel", "setLabel"), expandido: direct("getExpanded", "setExpanded") }
        },
        Separator: { create: args => new Gtk.Separator({ orientation: orientation[args[1]] }), properties: { orientacion: lineOrientation } },
        // Se crea junto a los demás componentes de navegación.
        Scrollbar: { properties: { orientacion: lineOrientation } }
    };
    const models = createModels({ Gtk, fail, connect, direct });
    const actions = {
        [GuiFunctionName.PULSE_PROGRESS]: native => { native.pulse(); },
        [GuiFunctionName.START]: native => { native.start(); },
        [GuiFunctionName.STOP]: native => { native.stop(); },
        [GuiFunctionName.MARK_DAY]: (native, day) => { native.markDay(day); },
        [GuiFunctionName.UNMARK_DAY]: (native, day) => { native.unmarkDay(day); },
        [GuiFunctionName.CLEAR_MARKS]: native => { native.clearMarks(); },
        [GuiFunctionName.CLEAR_IMAGE]: native => { native.clear(); }
    };
    const componentOf = type => Object.hasOwn(catalog, type) ? catalog[type] : null;
    return {
        create(type, args) {
            const component = componentOf(type);
            if (!component?.create) { return models.create(type, args); }
            const native = component.create(args);
            return { native, state: component.state?.(native, args) ?? {} };
        },
        property(record, name, value, write) {
            const component = componentOf(record.type);
            if (!component) { return models.property(record, name, value, write); }
            if (!Object.hasOwn(component.properties, name)) { return null; }
            return { value: component.properties[name][write ? "write" : "read"](record, value) };
        },
        action(record, name, args) {
            if (!Object.hasOwn(actions, name)) { return models.action(record, name, args); }
            return { value: actions[name](record.native, ...args.slice(1)) };
        },
        detachListChild: models.detachListChild,
        release(record) { componentOf(record.type)?.release?.(record); models.release(record); },
        dispose() { models.dispose(); groups.clear(); radioGroups.clear(); }
    };
}
