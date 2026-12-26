import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/** Listas y tablas, con los modelos reales de GTK. Reciben y entregan copias de los valores del programa. */
export function createGuiModelsAdapter({ Gtk, fail, connect, direct }) {
    const invalid = Gtk.INVALID_LIST_POSITION ?? 0xffffffff;
    const invalidValue = () => fail("CLRS_GUI_INVALID_PROPERTY_VALUE");
    const modes = { ninguno: Gtk.SelectionMode.NONE, unica: Gtk.SelectionMode.SINGLE,
        explorar: Gtk.SelectionMode.BROWSE, multiple: Gtk.SelectionMode.MULTIPLE };

    // Selección: una lista y una tabla la guardan de forma distinta y la muestran igual.
    const listSelection = {
        mode: ({ native }) => Object.keys(modes).find(key => modes[key] === native.getSelectionMode()),
        count: record => record.children.size,
        one: ({ native }) => native.getSelectedRow()?.getIndex() ?? -1,
        many: ({ native }) => native.getSelectedRows().map(row => row.getIndex()).sort((a, b) => a - b),
        write({ native }, mode, indices) {
            // GTK no deja vaciar la selección en el modo «explorar».
            const emptied = mode === "explorar" && indices.length === 0;
            if (emptied) { native.setSelectionMode(modes.unica); }
            native.unselectAll();
            for (const index of indices) { native.selectRow(native.getRowAtIndex(index)); }
            if (emptied) { native.setSelectionMode(modes.explorar); }
        },
        setMode({ native }, mode) { native.setSelectionMode(modes[mode]); }
    };
    const tableSelection = {
        mode: ({ state }) => state.mode,
        count: ({ state }) => state.model.getNItems(),
        one({ state }) { const index = state.selection.getSelected(); return index === invalid ? -1 : index; },
        // El conjunto de GTK ya está en orden y sólo contiene las filas elegidas.
        many({ state }) {
            const chosen = state.selection.getSelection();
            return Array.from({ length: Number(chosen.getSize()) }, (_, position) => chosen.getNth(position));
        },
        write({ state }, mode, indices) {
            if (mode !== "multiple") { state.selection.setSelected(indices[0] ?? invalid); return; }
            state.selection.unselectAll();
            for (const index of indices) { state.selection.selectItem(index, false); }
        },
        setMode({ native, state }, mode) {
            const selection = buildSelection(state.model, mode);
            native.setModel(selection); state.selection = selection; state.mode = mode;
        }
    };
    const buildSelection = (model, mode) => {
        if (mode === "ninguno") { return Gtk.NoSelection.new(model); }
        if (mode === "multiple") { return Gtk.MultiSelection.new(model); }
        const selection = Gtk.SingleSelection.new(model);
        selection.setAutoselect(false);
        selection.setCanUnselect(true); // El contrato CLRS acepta -1 también en explorar.
        if (mode === "unica") { selection.setSelected(invalid); }
        return selection;
    };
    const readSelection = (selection, record) => {
        const mode = selection.mode(record);
        return mode === "ninguno" ? null : mode === "multiple" ? selection.many(record) : selection.one(record);
    };
    const writeSelection = (selection, record, value) => {
        const mode = selection.mode(record);
        if (mode === "ninguno") { fail("CLRS_GUI_ACTION_NOT_SUPPORTED"); }
        if (mode === "multiple" ? !Array.isArray(value) : !Number.isInteger(value)) { invalidValue(); }
        const indices = mode === "multiple" ? [...new Set(value)] : value === -1 ? [] : [value];
        if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= selection.count(record))) { invalidValue(); }
        selection.write(record, mode, indices);
    };
    // Tras un cambio, sigue elegido lo que estaba y todavía existe.
    const keepSelection = (selection, record, previous) => {
        const mode = selection.mode(record);
        if (mode === "ninguno") { return; }
        const kept = [previous ?? []].flat().filter(index => index !== -1 && index < selection.count(record));
        writeSelection(selection, record, mode === "multiple" ? kept : kept[0] ?? -1);
    };
    const selectionProperties = selection => ({
        seleccion: {
            read: record => readSelection(selection, record),
            write(record, value) { writeSelection(selection, record, value); }
        },
        modo_seleccion: {
            read: record => selection.mode(record),
            write(record, value) {
                const previous = readSelection(selection, record);
                selection.setMode(record, value);
                keepSelection(selection, record, previous);
            }
        }
    });

    // Filas de una tabla: cada una se guarda como texto en el modelo.
    const tables = new Set();
    const requireWidth = (rows, width) => { if (rows.some(row => row.length !== width)) { invalidValue(); } };
    const rowsOf = ({ model }) => Array.from({ length: model.getNItems() }, (_, index) => JSON.parse(model.getString(index)));
    // El mismo texto que muestra `escribir`, sin interpretar marcas.
    const cellText = value => value === null ? "NULO" : value === true ? "VERDAD" : value === false ? "FALSO" : String(value);
    const releaseColumns = state => { for (const { stops } of state.columns) { stops.forEach(stop => stop()); } };
    const showColumns = (state, titles) => {
        const next = titles.map((title, index) => {
            const factory = new Gtk.SignalListItemFactory();
            const stops = [
                connect(factory, "setup", item => item.setChild(new Gtk.Label())),
                connect(factory, "bind", item => { item.getChild().setText(cellText(JSON.parse(item.getItem().getString())[index])); })
            ];
            return { column: Gtk.ColumnViewColumn.new(title, factory), stops };
        });
        for (const { column } of state.columns) { state.native.removeColumn(column); }
        releaseColumns(state);
        for (const { column } of next) { state.native.appendColumn(column); }
        state.columns = next; state.titles = [...titles];
    };
    const createTable = args => {
        const model = Gtk.StringList.new([]), selection = buildSelection(model, "unica");
        const native = Gtk.ColumnView.new(selection);
        const state = { model, selection, native, mode: "unica", columns: [], titles: [] };
        tables.add(state);
        showColumns(state, args[1]);
        return { native, state };
    };
    const releaseTable = state => {
        if (!tables.delete(state)) { return; }
        state.native.setModel(null);
        releaseColumns(state);
        state.columns = []; state.model = null; state.selection = null;
    };
    const rowActions = {
        [GuiFunctionName.APPEND_ROW](state, row) { requireWidth([row], state.titles.length); state.model.append(JSON.stringify(row)); },
        [GuiFunctionName.REMOVE_ROW](state, index) {
            if (index >= state.model.getNItems()) { fail("CLRS_GUI_INVALID_ARGUMENT"); }
            state.model.remove(index);
        },
        [GuiFunctionName.CLEAR_ROWS](state) { state.model.splice(0, state.model.getNItems(), []); }
    };

    // GtkDropDown no permite deseleccionar su SingleSelection interno en GTK 4.22. La primera
    // fila, vacía y privada, ofrece ese estado sin alterar las opciones ni sus índices.
    const createDropDown = args => {
        const model = Gtk.StringList.new(["", ...args[1]]), native = Gtk.DropDown.new(model, null);
        native.setSelected(args[1].length ? 1 : 0);
        return { native, state: { model } };
    };
    const chosen = ({ native }) => native.getSelected() === invalid ? 0 : native.getSelected();
    const catalog = {
        DropDown: {
            create: createDropDown,
            properties: {
                opciones: {
                    read: ({ state: { model } }) => Array.from({ length: model.getNItems() - 1 }, (_, index) => model.getString(index + 1)),
                    write({ native, state: { model } }, value) {
                        const previous = native.getSelected();
                        model.splice(0, model.getNItems(), ["", ...value]);
                        native.setSelected(previous <= value.length ? previous : 0);
                    }
                },
                seleccion: {
                    read: record => chosen(record) - 1,
                    write({ native, state }, value) {
                        if (value < -1 || value >= state.model.getNItems() - 1) { invalidValue(); }
                        native.setSelected(value + 1);
                    }
                },
                valor: { read(record) { const index = chosen(record); return index === 0 ? null : record.state.model.getString(index); } },
                busqueda: direct("getEnableSearch", "setEnableSearch"), mostrar_flecha: direct("getShowArrow", "setShowArrow")
            }
        },
        ListBox: {
            create: () => ({ native: new Gtk.ListBox(), state: {} }),
            properties: {
                ...selectionProperties(listSelection), activar_un_clic: direct("getActivateOnSingleClick", "setActivateOnSingleClick"),
                separadores: direct("getShowSeparators", "setShowSeparators")
            }
        },
        ColumnView: {
            create: createTable,
            properties: {
                ...selectionProperties(tableSelection),
                columnas: {
                    read: ({ state }) => [...state.titles],
                    write({ state }, value) { requireWidth(rowsOf(state), value.length); showColumns(state, value); }
                },
                datos: {
                    read: ({ state }) => rowsOf(state),
                    write(record, value) {
                        const { model, titles } = record.state;
                        requireWidth(value, titles.length);
                        const previous = readSelection(tableSelection, record);
                        model.splice(0, model.getNItems(), value.map(row => JSON.stringify(row)));
                        keepSelection(tableSelection, record, previous);
                    }
                },
                reordenable: direct("getReorderable", "setReorderable"), separadores_filas: direct("getShowRowSeparators", "setShowRowSeparators"),
                separadores_columnas: direct("getShowColumnSeparators", "setShowColumnSeparators"),
                activar_un_clic: direct("getSingleClickActivate", "setSingleClickActivate"),
                seleccion_arrastre: direct("getEnableRubberband", "setEnableRubberband")
            }
        }
    };
    const componentOf = type => Object.hasOwn(catalog, type) ? catalog[type] : null;
    return {
        create(type, args) { return componentOf(type)?.create(args) ?? null; },
        property(record, name, value, write) {
            const property = componentOf(record.type)?.properties;
            if (!property || !Object.hasOwn(property, name)) { return null; }
            return { value: property[name][write ? "write" : "read"](record, value) };
        },
        action(record, name, args) {
            if (record.type !== "ColumnView" || !Object.hasOwn(rowActions, name)) { return null; }
            return { value: rowActions[name](record.state, args[1]) };
        },
        detachListChild(parent, child) {
            // GtkListBoxRow se retira primero; después se libera su hijo para poder reanexarlo.
            const row = child.native.getParent();
            parent.native.remove(row);
            row.setChild(null);
        },
        release(record) { if (record.type === "ColumnView") { releaseTable(record.state); } },
        dispose() { for (const state of [...tables]) { releaseTable(state); } }
    };
}
