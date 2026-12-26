/** Doble de infraestructura: sólo el ensayo nativo verifica las firmas GI reales. */
export function fakeGtk() {
    const all = [];
    const apps = [];
    let token = 0;
    let writes = 0;
    const theme = new Proxy({ gtkThemeName: "Tema inicial", gtkApplicationPreferDarkTheme: false }, {
        set(target, key, value) { writes++; target[key] = value; return true; }
    });
    class Signals {
        signals = new Map();
        connect(name, callback) { const id = ++token; this.signals.set(id, [name, callback]); return id; }
        disconnect(id) { this.signals.delete(id); }
        emit(name, ...args) {
            for (const [signal, callback] of this.signals.values()) {
                if (signal === name && callback(...args) === true) { return true; }
            }
            return false;
        }
    }
    class Widget extends Signals {
        parent = null;
        children = [];
        visible = false;
        constructor(props = {}) { super(); Object.assign(this, props); all.push(this); }
        getParent() { return this.parent; }
        getFirstChild() { return this.children[0] ?? null; }
        getNextSibling() { return this.parent?.children[this.parent.children.indexOf(this) + 1] ?? null; }
        show() { this.visible = true; }
        hide() { this.visible = false; }
        getRoot() { let item = this; while (item && !(item instanceof Window)) { item = item.parent; } return item; }
        isAncestor(ancestor) { let item = this.parent; while (item && item !== ancestor) { item = item.parent; } return item !== null; }
        getMapped() { return !!this.getRoot()?.visible; }
        getNative() { return this.getRoot(); }
        computeBounds() { return [true, { getX: () => 0, getY: () => 0, getWidth: () => this.getWidth(), getHeight: () => this.getHeight() }]; }
        actionGroups = new Map();
        // Como GTK: la opacidad se guarda en ocho bits.
        alpha = 255;
        get opacity() { return this.alpha / 255; }
        set opacity(value) { this.alpha = Math.round(value * 255); }
        // Un cuadro por vuelta, hasta que el llamado devuelva false.
        addTickCallback(callback) { const frame = () => { if (callback()) { setImmediate(frame); } }; setImmediate(frame); }
        insertActionGroup(name, group) { if (group) { this.actionGroups.set(name, group); } else { this.actionGroups.delete(name); } }
        getWidth() { return 200; }
        getHeight() { return 20; }
        setSizeRequest(width, height) { this.sizeRequest = [width, height]; }
        getCanFocus() { return this.canFocus ?? true; }
        setCanFocus(value) { this.canFocus = value; }
        getFocusable() { return this.focusable ?? false; }
        setFocusable(value) { this.focusable = value; }
        hasFocus() { return this.getRoot()?.focused === this; }
        grabFocus() { const root = this.getRoot(); if (root) { root.focused = this; } return true; }
        controllers = new Set();
        addController(controller) { this.controllers.add(controller); }
        removeController(controller) { this.controllers.delete(controller); }
        updateProperty([property], [value]) { this.accessible = [property, value.int ?? value.string]; }
        setTooltipText(value) { this.tooltipText = value; }
        getTooltipText() { return this.tooltipText ?? null; }
        setHasTooltip(value) { this.hasTooltip = value; }
        cssClasses = new Set();
        addCssClass(name) { this.cssClasses.add(name); }
        removeCssClass(name) { this.cssClasses.delete(name); }
        setHalign(value) { this.halign = value; }
        setValign(value) { this.valign = value; }
        setVisible(value) { this.visible = value; }
        getCursor() { const name = this.cursorName ?? null; return name && { getName: () => name }; }
        setCursorFromName(name) {
            if (name === (this.cursorName ?? null)) { return; }
            this.cursorName = name; this.emit("notify::cursor");
        }
        append(child) { this.children.push(child); child.parent = this; }
        prepend(child) { this.children.unshift(child); child.parent = this; }
        // Como GTK: quien se retira pierde el foco.
        remove(child) {
            const root = this.getRoot(); if (root && (root.focused === child || root.focused?.isAncestor(child))) { root.focused = null; }
            this.children.splice(this.children.indexOf(child), 1); child.parent = null;
        }
        setChild(child) { for (const previous of [...this.children]) { this.remove(previous); } if (child) { this.append(child); } }
        attach(child, ...position) { this.append(child); child.position = position; }
    }
    class Application extends Signals {
        windows = [];
        holds = 0;
        quitCalled = false;
        constructor() { super(); apps.push(this); }
        run() { this.emit("activate"); }
        register() { return true; }
        hold() { this.holds++; }
        release() { this.holds--; }
        getWindows() { return [...this.windows]; }
        addWindow(window) { this.windows.push(window); window.app = this; }
        removeWindow(window) {
            this.windows.splice(this.windows.indexOf(window), 1); window.app = null;
            window.emit("notify::application"); this.emit("window-removed", window);
        }
        quit() { this.quitCalled = true; }
    }
    // Como GTK: al ocultarse, una ventana pierde primero la actividad.
    class Window extends Widget {
        surface = { owner: this };
        getSurface() { return this.surface; }
        getVisible() { return this.visible; }
        setVisible(visible) {
            if (visible === this.visible) { return; }
            if (!visible && this.active) { this.leaving = true; this.emit("notify::is-active"); this.leaving = false; }
            this.visible = visible;
            if (visible && this.active) { this.emit("notify::is-active"); }
            if (visible) { for (const widget of all) { if (widget instanceof ListView && widget.getRoot() === this) { widget.emit("map"); } } }
            this.emit("notify::visible");
        }
        realized = false;
        getRealized() { return this.realized; }
        show() { this.realized = true; this.setVisible(true); }
        hide() { this.setVisible(false); }
        setTransientFor(owner) { this.owner = owner; }
        presses(key) {
            for (const { shortcuts } of this.controllers) {
                const shortcut = shortcuts?.find(({ trigger }) => trigger === key);
                if (shortcut?.action === "window.close") { this.close(); return true; }
            }
            return false;
        }
        getApplication() { return this.app ?? null; }
        getTitle() { return this.title; }
        setTitle(title) { this.title = title; }
        setDefaultSize(width, height) { this.requestedSize = [width, height]; }
        presented = 0;
        present() { this.presented++; this.show(); }
        active = true;
        focused = null;
        static getToplevels() {
            const windows = all.filter(item => item instanceof Window && !item.destroyed);
            return { getNItems: () => windows.length, getItem: index => windows[index] };
        }
        getFocus() { return this.focused; }
        isActive() { return this.visible && this.active && !this.leaving; }
        setActive(active) { this.active = active; this.emit("notify::is-active"); }
        isMaximized() { return !!this.maximized; }
        isFullscreen() { return !!this.fullscreened; }
        // Como GTK: si nadie se opone, la ventana que se oculta al cerrar responde por sí misma.
        emit(name, ...args) {
            const handled = super.emit(name, ...args);
            if (name !== "close-request" || handled || !this.hideOnClose) { return handled; }
            this.hide();
            return true;
        }
        // Como GTK: no hace nada si la ventana nunca se mostró.
        close() { if (this.realized && !this.emit("close-request")) { this.destroy(); } }
        destroy() { this.app?.removeWindow(this); this.app = null; this.destroyed = true; }
        maximize() { this.maximized = true; }
        minimize() { this.minimized = true; }
        fullscreen() { this.fullscreened = true; }
        unmaximize() { this.maximized = false; }
        unminimize() { this.minimized = false; }
        unfullscreen() { this.fullscreened = false; }
    }
    class ApplicationWindow extends Window {}
    // Como GTK: al activar un miembro del grupo, primero se apaga el anterior.
    class CheckButton extends Widget {
        active = false;
        group = new Set([this]);
        getLabel() { return this.label; }
        setLabel(label) { this.label = label; }
        getActive() { return this.active; }
        setActive(active) {
            if (this.active === active) { return; }
            if (active) { for (const other of this.group) { other.setActive(false); } }
            this.active = active; this.emit("toggled");
        }
        setGroup(other) {
            this.group.delete(this);
            this.group = other ? other.group.add(this) : new Set([this]);
        }
    }
    class Switch extends Widget {
        active = false;
        getActive() { return this.active; }
        setActive(active) { if (this.active !== active) { this.active = active; this.emit("notify::active"); } }
    }
    class ScrolledWindow extends Widget {
        minContentWidth = -1; maxContentWidth = -1; minContentHeight = -1; maxContentHeight = -1;
        adjustment = new Adjustment();
        getVadjustment() { return this.adjustment; }
        setPolicy(horizontal, vertical) { this.policy = [horizontal, vertical]; }
    }
    // Como GTK: el último valor es el límite superior menos la página, y sólo avisa si cambia.
    class Adjustment extends Signals {
        value = 0; lower = 0; upper = 0; step = 0; page = 0; pageSize = 0;
        getValue() { return this.value; }
        getLower() { return this.lower; }
        getUpper() { return this.upper; }
        getPageSize() { return this.pageSize; }
        setValue(value) {
            const next = Math.max(this.lower, Math.min(value, this.upper - this.pageSize));
            if (next !== this.value) { this.value = next; this.emit("value-changed"); }
        }
        configure(value, lower, upper, step, page, pageSize) { Object.assign(this, { lower, upper, step, page, pageSize }); this.setValue(value); }
    }
    class Range extends Widget {
        emit(name, ...args) {
            if (name !== "move-slider") { return super.emit(name, ...args); }
            const { adjustment } = this, { value, lower, upper, step, page } = adjustment;
            adjustment.setValue({ less: value - step, more: value + step, pageLess: value - page, pageMore: value + page, start: lower, end: upper }[args[0]]);
        }
    }
    class Scrollbar extends Widget {
        static new(orientation, adjustment) {
            const bar = Object.assign(new Scrollbar(), { orientation });
            bar.append(new Range({ adjustment }));
            return bar;
        }
        getOrientation() { return this.orientation; }
        setOrientation(orientation) { this.orientation = orientation; }
    }
    class Scale extends Range {
        static newWithRange(orientation, lower, upper, step) {
            const adjustment = new Adjustment(), scale = new Scale({ orientation, adjustment });
            adjustment.configure(lower, lower, upper, step, step * 10, 0);
            adjustment.connect("value-changed", () => scale.emit("value-changed"));
            return scale;
        }
        getAdjustment() { return this.adjustment; }
        getValue() { return this.adjustment.getValue(); }
        setValue(value) { this.adjustment.setValue(value); }
    }
    class SpinButton extends Widget {
        value = 0; text = "";
        static newWithRange(minimum, maximum, step) { return Object.assign(new SpinButton(), { minimum, maximum, step }); }
        getAdjustment() { return { getLower: () => this.minimum, getUpper: () => this.maximum }; }
        getValue() { return this.value; }
        setNumeric() {} setWrap() {} setWidthChars() {} setMaxWidthChars() {}
        getText() { return this.text; }
        setText(text) { this.text = text; }
        getValueAsInt() { return Math.round(this.value); }
        update() { if (!this.emit("output")) { this.text = String(this.value); } }
        setValue(value) {
            const next = Math.max(this.minimum, Math.min(value, this.maximum));
            if (next !== this.value) { this.value = next; this.emit("value-changed"); this.update(); }
        }
    }
    // Como GTK: sustituir un texto avisa al borrar el anterior y al poner el nuevo.
    class Entry extends Widget {
        text = "";
        getText() { return this.text; }
        setText(text) {
            if (this.text) { this.text = ""; this.emit("changed"); }
            if (text) { this.text = text; this.emit("changed"); }
        }
        type(text) { this.text = text; this.emit("changed"); }
        // Como GTK: la alineación pierde precisión.
        getAlignment() { return this.alignment ?? 0; }
        setAlignment(value) { this.alignment = Math.fround(value); }
        getMaxLength() { return this.maxLength ?? 0; }
        setMaxLength(value) { this.maxLength = value; }
        getPlaceholderText() { return this.placeholder ?? null; }
        setPlaceholderText(text) { this.placeholder = text ?? ""; } // GTK no conserva null.
        setPosition(position) { this.position = position; }
        grabFocusWithoutSelecting() { return this.grabFocus(); }
        getDelegate() { return null; }
        // Como GTK: el menú adicional no se puede retirar.
        setExtraMenu(menu) { if (!menu) { throw new Error("setExtraMenu"); } this.extraMenu = menu; }
    }
    // Como GTK: el texto y el icono se sustituyen entre sí, y sin contenido no queda ninguno.
    class Button extends Widget {
        getLabel() { return this.label ?? null; }
        setLabel(label) { this.label = label; this.iconName = null; }
        getIconName() { return this.iconName ?? null; }
        setIconName(name) { this.iconName = name; this.label = null; }
        setChild(child) { super.setChild(child); this.label = this.iconName = null; }
        getChild() { return this.text ??= new Label({ label: this.label }); }
    }
    class ToggleButton extends Button {
        active = false;
        getActive() { return this.active; }
        setActive(active) { if (this.active !== active) { this.active = active; this.emit("toggled"); } }
        setGroup() {}
    }
    class Image extends Widget {
        static newFromFile(file) { return new Image({ file }); }
        setFromFile(file) { this.file = file; this.iconName = null; }
        getIconName() { return this.iconName ?? null; }
        setFromIconName(name) { this.iconName = name; this.file = null; }
        clear() { this.file = this.iconName = null; }
        getPixelSize() { return this.pixelSize ?? -1; }
        setPixelSize(size) { this.pixelSize = size; }
    }
    class ProgressBar extends Widget {
        fraction = 0;
        getFraction() { return this.fraction; }
        setFraction(fraction) { this.fraction = fraction; }
        pulse() {}
    }
    class Spinner extends Widget {
        spinning = false;
        getSpinning() { return this.spinning; }
        start() { this.spinning = true; }
        stop() { this.spinning = false; }
    }
    class Calendar extends Widget {
        date = GLib.DateTime.newLocal(2026, 1, 1);
        getDate() { return this.date; }
        // Como GTK: sólo avisa de lo que cambia, y «day-selected» no cuenta el mes ni el año.
        selectDay(date) {
            const parts = { year: "getYear", month: "getMonth", day: "getDayOfMonth" }, previous = this.date;
            this.date = date;
            for (const [part, read] of Object.entries(parts)) {
                if (previous[read]() === date[read]()) { continue; }
                this.emit("notify::" + part);
                if (part === "day") { this.emit("day-selected"); }
            }
        }
        markDay() {} unmarkDay() {} clearMarks() {}
    }
    class TextBuffer extends Signals {
        text = "";
        getBounds() { return [0, this.text.length]; }
        getText(start, end) { return this.text.slice(start, end); }
        setText(text) { this.text = text; this.emit("changed"); }
    }
    class TextView extends Widget {
        buffer = new TextBuffer();
        getBuffer() { return this.buffer; }
    }
    // Como GTK: un enlace trae el gesto que abre su propio menú.
    class LinkButton extends Button {
        own = new GestureClick({ button: 0 });
        static newWithLabel(uri, label) { return new LinkButton({ uri, label }); }
        observeControllers() { return { getNItems: () => 1, getItem: () => this.own }; }
    }
    class Popover extends Widget {
        surface = { owner: this };
        opened = false;
        setParent(parent) { this.parent = parent; }
        unparent() { this.parent = null; }
        popup() { this.opened = true; }
        popdown() { this.opened = false; }
        getSurface() { return this.surface; }
        getSurfaceTransform() { return [5, 5]; }
        // Cada fila mide 20 y ocupa todo el ancho.
        pick(_x, y) { return this.children[0].children[0].children.filter(row => row.visible)[Math.floor(y / 20)] ?? null; }
    }
    // Un modelo avisa a quien lo muestra; una opción nombra su acción y el índice que le entrega.
    class Menu extends Signals {
        items = [];
        change(edit) { edit(); this.emit("items-changed"); }
        append(label, action) { this.change(() => this.items.push({ label, action })); }
        appendSection(label, section) { this.change(() => this.items.push({ label, section })); }
        insertSubmenu(index, label, submenu) { this.change(() => this.items.splice(index, 0, { label, submenu })); }
        remove(index) { this.change(() => this.items.splice(index, 1)); }
        removeAll() { this.change(() => { this.items = []; }); }
    }
    class SimpleActionGroup {
        actions = new Map();
        addAction(action) { this.actions.set(action.name, action); }
    }
    class SimpleAction extends Signals {
        enabled = true;
        static new(name, parameter) { return Object.assign(new SimpleAction(), { name, parameter }); }
        setEnabled(enabled) { this.enabled = enabled; }
    }
    // Como GTK: la acción se busca desde quien muestra el menú hacia arriba, y apagada no hace nada.
    const activate = (widget, { action }) => {
        const [, group, name, index] = /^(.+)\.(\w+)\((\d+)\)$/u.exec(action);
        while (widget && !widget.actionGroups.has(group)) { widget = widget.parent; }
        const found = widget?.actionGroups.get(group).actions.get(name);
        if (found?.enabled) { found.emit("activate", { getInt32: () => Number(index) }); }
    };
    // Como GTK: un título por submenú; al cambiar uno, se sustituye por otro nuevo.
    class PopoverMenuBar extends Widget {
        static newFromModel(model) {
            const bar = Object.assign(new PopoverMenuBar(), { model });
            model.connect("items-changed", () => {
                const previous = new Map(bar.children.map(title => [title.item, title]));
                bar.children = model.items.map(item => previous.get(item) ?? new MenuTitle({ item, bar, parent: bar }));
                for (const [item, title] of previous) {
                    if (model.items.includes(item)) { continue; }
                    const root = bar.getRoot(); if (root?.focused === title) { root.focused = null; }
                    title.parent = null;
                }
            });
            return bar;
        }
        choose(title, index) { activate(this, this.model.items[title].submenu.items[index]); }
    }
    class MenuTitle extends Widget {
        sensitive = true;
        getSensitive() { return this.sensitive; }
        setSensitive(sensitive) { this.sensitive = sensitive; }
    }
    // Como GTK: avisa del cierre antes que de la opción elegida.
    class PopoverMenu extends Popover {
        static newFromModel(model) { return Object.assign(new PopoverMenu(), { model }); }
        setPointingTo({ x, y }) { this.point = [x, y]; }
        setHasArrow() {} setPosition() {}
        popdown() { super.popdown(); this.emit("closed"); }
        choose(index) { this.popdown(); activate(this, this.model.items[index]); }
    }
    // Como GTK: cada hijo va en una fila, y al moverse la fila elegida su índice cambia sin aviso.
    class ListBox extends Widget {
        mode = 1;
        chosen = new Set();
        get selected() { return this.getSelectedRow(); }
        place(child) { return child instanceof ListBoxRow ? child : Object.assign(new ListBoxRow(), { child }); }
        wrap(child) { const row = this.place(child); if (row !== child) { row.append(child); } return row; }
        append(child) { super.append(this.wrap(child)); }
        prepend(child) { super.prepend(this.wrap(child)); }
        remove(row) { super.remove(row); this.choose([...this.chosen].filter(item => item !== row)); }
        choose(rows) {
            if (rows.length === this.chosen.size && rows.every(row => this.chosen.has(row))) { return; }
            this.chosen = new Set(rows);
            this.emit("row-selected"); this.emit("selected-rows-changed");
        }
        getSelectionMode() { return this.mode; }
        setSelectionMode(mode) { this.mode = mode; if (mode === 0) { this.choose([]); } }
        getSelectedRows() { return this.children.filter(row => this.chosen.has(row)); }
        getSelectedRow() { return this.getSelectedRows()[0] ?? null; }
        getRowAtIndex(index) { return this.children[index] ?? null; }
        selectRow(row) { this.choose(this.mode === 3 ? [...this.chosen, row] : [row]); }
        unselectAll() { if (this.mode !== 2) { this.choose([]); } }
    }
    class ListBoxRow extends Widget {
        visible = true;
        getIndex() { return this.parent.children.indexOf(this); }
    }
    class Controller extends Signals {
        constructor(props = {}) { super(); Object.assign(this, props); }
        setPropagationPhase(phase) { this.phase = phase; }
        getButton() { return this.button; }
        setButton(button) { this.button = button; }
        setState(state) { this.state = state; }
        getCurrentEvent() { return this.event; }
        getUnit() { return this.unit ?? 0; }
    }
    class GestureClick extends Controller {
        getCurrentButton() { return this.current ?? 1; }
        press(surface = null, x = 0, y = 0, button = 1) {
            this.current = button;
            this.event = { getSurface: () => surface, getPosition: () => [true, x, y], triggersContextMenu: () => button === 3 };
            this.emit("pressed", 1, x, y); this.emit("released", 1, x, y);
        }
    }
    class ShortcutController extends Controller {
        shortcuts = [];
        addShortcut(shortcut) { this.shortcuts.push(shortcut); }
    }
    class Shortcut { constructor(props) { Object.assign(this, props); } }
    class EventControllerKey extends Controller {}
    class EventControllerFocus extends Controller {}
    class GestureLongPress extends Controller {}
    class EventControllerScroll extends Controller {}
    class Label extends Widget {
        getText() { return this.label; }
        setText(text) { this.label = text; }
        setEllipsize(mode) { this.ellipsize = mode; }
        getSelectable() { return this.selectable ?? false; }
        setSelectable(selectable) { this.selectable = selectable; }
        setExtraMenu(menu) { this.extraMenu = menu; }
    }
    // GTK distingue un título vacío de no tener título, y el constructor no acepta null.
    class Frame extends Widget {
        constructor(props = {}) { if (props.label === null) { throw new Error("label"); } super({ label: null, ...props }); }
        getLabel() { return this.label; }
        setLabel(label) { this.label = label; }
    }
    // Como GTK: un expansor cerrado saca a su hijo del árbol de widgets.
    class Expander extends Widget {
        expanded = false;
        child = null;
        getLabel() { return this.label; }
        setLabel(label) { this.label = label; }
        getExpanded() { return this.expanded; }
        setExpanded(expanded) {
            if (this.expanded === expanded) { return; }
            this.expanded = expanded;
            if (this.child) { this.child.parent = expanded ? this : null; }
            this.emit("notify::expanded");
        }
        setChild(child) {
            if (this.child) { this.child.parent = null; }
            this.child = child;
            if (child && this.expanded) { child.parent = this; }
        }
    }
    // Como GTK: quitar una página anterior cambia el índice sin avisar.
    class Notebook extends Widget {
        pages = [];
        page = -1;
        getNPages() { return this.pages.length; }
        getCurrentPage() { return this.page; }
        setCurrentPage(page) { if (page !== this.page) { this.page = page; this.emit("notify::page"); } }
        pageNum(child) { return this.pages.findIndex(page => page.child === child); }
        appendPage(child, label) {
            this.pages.push({ child, label }); this.append(child);
            if (this.page === -1) { this.setCurrentPage(0); }
        }
        removePage(index) {
            const [{ child }] = this.pages.splice(index, 1); this.children.splice(index, 1); child.parent = null;
            if (index < this.page) { this.page--; }
            else if (index === this.page) { this.page = Math.min(index, this.pages.length - 1); this.emit("notify::page"); }
        }
    }
    class StringList extends Signals {
        static new(values) { return Object.assign(new StringList(), { values }); }
        getNItems() { return this.values.length; }
        getString(index) { return this.values[index]; }
        splice(start, count, values) { this.values.splice(start, count, ...values); this.emit("items-changed", start, count, values.length); }
        append(value) { this.splice(this.values.length, 0, [value]); }
        remove(index) { this.splice(index, 1, []); }
    }
    class DropDown extends Widget {
        static new(model) { return new DropDown({ model, selected: 0 }); }
        getSelected() { return this.selected; }
        setSelected(index) { if (index !== this.selected) { this.selected = index; this.emit("notify::selected"); } }
    }
    class ColumnView extends Widget {
        columns = [];
        static new(model) { return new ColumnView({ model }); }
        getModel() { return this.model; }
        setModel(model) { this.model = model; this.emit("notify::model"); }
        appendColumn(column) { this.columns.push(column); }
        removeColumn(column) { this.columns.splice(this.columns.indexOf(column), 1); }
    }
    // Sólo existen las filas visibles. Como GTK: plegar una rama olvida las que tenía abiertas dentro.
    class TreeListRow {
        rows = []; expanded = false;
        constructor(tree, parent, text) {
            Object.assign(this, { tree, parent, depth: parent ? parent.depth + 1 : 0, item: { getString: () => text } });
            this.model = tree.childrenOf(this.item);
        }
        getItem() { return this.item; }
        getExpanded() { return this.expanded; }
        getPosition() { return this.tree.visible().indexOf(this); }
        getChildRow(index) { return this.rows[index] ?? null; }
        setExpanded(expanded) {
            if (this.expanded === expanded || !this.model) { return; }
            this.expanded = expanded;
            this.rows = expanded ? this.tree.rowsOf(this.model, this) : [];
            this.tree.emit("items-changed", this.getPosition() + 1);
        }
    }
    class TreeListModel extends Signals {
        static new(root, _passthrough, _autoexpand, childrenOf) {
            const tree = Object.assign(new TreeListModel(), { childrenOf });
            tree.rows = tree.rowsOf(root, null);
            return tree;
        }
        rowsOf(model, parent) { return model.values.map(text => new TreeListRow(this, parent, text)); }
        visible(rows = this.rows) { return rows.flatMap(row => [row, ...this.visible(row.rows)]); }
        getItem(position) { return this.visible()[position] ?? null; }
        getChildRow(index) { return this.rows[index] ?? null; }
    }
    // Como GTK: si desaparece la fila elegida, la selección se pierde sin avisar.
    class SingleSelection extends Signals {
        row = null;
        // Con una lista simple es la selección de una tabla.
        static new(list) { return list ? new ListSelection(list) : new SingleSelection(); }
        setAutoselect(value) { this.autoselect = value; }
        setCanUnselect(value) { this.canUnselect = value; }
        setModel(model) {
            this.model?.disconnect(this.stop); this.model = model; this.row = null;
            this.stop = model.connect("items-changed", () => {
                if (!model.visible().includes(this.row)) { this.row = null; }
                this.view.showRows();
            });
            this.view.showRows();
        }
        getSelectedItem() { return this.row; }
        getSelected() { return this.row ? this.row.getPosition() : 0xffffffff; }
        setSelected(position) {
            const row = this.model.getItem(position);
            if (row !== this.row) { this.row = row; this.emit("selection-changed"); }
        }
    }
    // Como GTK: al quitar o insertar filas la selección se mueve con la suya, sin «selection-changed».
    class ListSelection extends Signals {
        selected = 0xffffffff;
        constructor(list) {
            super(); this.list = list;
            list.connect("items-changed", (start, removed, added) => {
                this.move(index => index < start ? index : index < start + removed ? 0xffffffff : index - removed + added);
            });
        }
        move(place) { if (this.selected !== 0xffffffff) { this.selected = place(this.selected); } }
        getNItems() { return this.list.getNItems(); }
        setAutoselect() {} setCanUnselect() {}
        getSelected() { return this.selected; }
        setSelected(index) { if (index !== this.selected) { this.selected = index; this.emit("selection-changed"); } }
    }
    class MultiSelection extends ListSelection {
        rows = new Set();
        static new(list) { return new MultiSelection(list); }
        move(place) { this.rows = new Set([...this.rows].map(place).filter(index => index !== 0xffffffff)); }
        getSelection() { const chosen = [...this.rows].sort((a, b) => a - b); return { getSize: () => BigInt(chosen.length), getNth: position => chosen[position] }; }
        selectItem(index) { this.rows.add(index); this.emit("selection-changed"); }
        unselectAll() { this.rows.clear(); }
    }
    class SignalListItemFactory extends Signals {}
    class TreeExpander extends Widget {
        row = null;
        getChild() { return this.children[0]; }
        getListRow() { return this.row; }
        setListRow(row) { this.row = row; }
    }
    // Cada fila contiene un expansor, que es quien recibe el foco. Si desaparece la que lo tiene, sigue en ella un momento y después pasa a otra.
    class ListView extends Widget {
        place = null;
        static new(selection, factory) { return selection.view = Object.assign(new ListView(), { selection, factory }); }
        setModel(selection) { this.selection = selection; if (!selection) { this.children = []; } }
        setTabBehavior(behavior) { this.tabBehavior = behavior; }
        showRows() {
            if (!this.selection) { return; }
            const previous = new Map(this.children.map(row => [row.item.row, row])), root = this.getRoot(), within = root?.focused?.isAncestor(this);
            this.children = this.selection.model.visible().map(row => {
                if (previous.has(row)) { return previous.get(row); }
                const cell = Object.assign(new Widget(), { parent: this, grabFocus: () => { this.focusOn(row); return true; } });
                cell.item = { row, getItem: () => row, getChild: () => cell.children[0], setChild: child => cell.setChild(child) };
                this.factory.emit("setup", cell.item); this.factory.emit("bind", cell.item);
                return cell;
            });
            for (const [row, cell] of previous) { if (!this.children.includes(cell)) { this.factory.emit("unbind", cell.item); cell.parent = null; if (this.place === row) { this.place = null; } } }
            if (within) { setImmediate(() => { if (root.focused && !root.focused.getRoot()) { root.focused = this.children.at(-1)?.children[0] ?? null; } }); }
        }
        focusOn(row) { this.place = row; this.getRoot().focused = this.children.find(cell => cell.item.row === row).children[0]; }
        // Sin una fila anterior, el foco queda en la lista entera.
        grabFocus() { if (this.place) { this.focusOn(this.place); return true; } return super.grabFocus(); }
        scrollTo(position, flags) {
            this.scrolled.push(position);
            const row = this.selection.model.getItem(position), root = this.getRoot();
            if (flags & 1) { this.place = row; if (root?.focused === this || root?.focused?.isAncestor(this)) { this.focusOn(row); } }
        }
        scrolled = [];
        activateAction(name, position) { if (name === "list.scroll-to-item") { this.scrolled.push(position); } }
    }
    class Separator extends Widget {
        getOrientation() { return this.orientation; }
        setOrientation(orientation) { this.orientation = orientation; }
    }
    class Overlay extends Widget {
        overlays = [];
        measured = new Set();
        getChild() { return this.children[0] ?? null; }
        addOverlay(widget) { this.overlays.push(widget); widget.parent = this; }
        setMeasureOverlay(widget, measure) { if (measure) { this.measured.add(widget); } }
    }
    const styles = [];
    class CssProvider { loadFromData(css, length) { this.css = css; this.length = length; } }
    const StyleContext = {
        addProviderForDisplay: (display, provider, priority) => { styles.push([display, provider, priority]); },
        removeProviderForDisplay: (display, provider) => {
            styles.splice(styles.findIndex(entry => entry[0] === display && entry[1] === provider), 1);
        }
    };
    const display = {};
    const GLib = { VariantType: { new: type => type }, Variant: { newUint32: value => value },
        DateTime: { newLocal: (year, month, day) => ({ getYear: () => year, getMonth: () => month, getDayOfMonth: () => day }) },
        MainContext: { default: () => ({ iteration: () => false }) },
        MainLoop: { new: () => loop }, PRIORITY_DEFAULT_IDLE: 200, idleAdd(_priority, callback) { queueMicrotask(callback); } };
    const Gtk = { Application, Window, ApplicationWindow, Box: Widget, Grid: Widget, ScrolledWindow, CheckButton, Switch,
        Label, Frame, Expander, Notebook, StringList, TreeListModel, SingleSelection, MultiSelection, SignalListItemFactory, TreeExpander, ListView,
        ListScrollFlags: { FOCUS: 1 }, ListTabBehavior: { ITEM: 1 }, Separator, Overlay, ShortcutController, Shortcut,
        ShortcutTrigger: { parseString: text => text }, NamedAction: { new: name => name }, Native: { getForSurface: surface => surface?.owner ?? null },
        CssProvider, StyleContext, STYLE_PROVIDER_PRIORITY_APPLICATION: 600,
        SpinButton, Scale, Entry, PasswordEntry: Entry, TextView, ProgressBar, Spinner, Calendar, DropDown, ColumnView, ColumnViewColumn: { new: (title, factory) => ({ title, factory }) }, Button, ToggleButton, LinkButton, Image, Adjustment, Scrollbar, Popover, PopoverMenu, PopoverMenuBar, ListBox, ListBoxRow, GestureClick, GestureLongPress, EventControllerKey, EventControllerFocus, EventControllerScroll,
        EventControllerScrollFlags: { VERTICAL: 1 }, PropagationPhase: { NONE: 0, CAPTURE: 1, BUBBLE: 2 }, EventSequenceState: { CLAIMED: 1 }, PickFlags: { DEFAULT: 0 },
        AccessibleRole: { DIALOG: 13, HEADING: 19, NAVIGATION: 41, PRESENTATION: 47, TOOLBAR: 71 },
        ScrollType: { STEP_LEFT: "less", STEP_UP: "less", STEP_RIGHT: "more", STEP_DOWN: "more", PAGE_UP: "pageLess", PAGE_DOWN: "pageMore", START: "start", END: "end" }, AccessibleProperty: { LEVEL: 5, LABEL: 4 },
        Orientation: { HORIZONTAL: 0, VERTICAL: 1 }, Align: { START: 1, CENTER: 3, END: 2, FILL: 0 },
        PolicyType: { AUTOMATIC: 1, ALWAYS: 0, NEVER: 2 }, Settings: { getDefault: () => theme },
        WrapMode: { NONE: 0, CHAR: 1, WORD: 2, WORD_CHAR: 3 },
        Justification: { LEFT: 0, RIGHT: 1, CENTER: 2, FILL: 3 },
        PositionType: { LEFT: 0, RIGHT: 1, TOP: 2, BOTTOM: 3 },
        SelectionMode: { NONE: 0, SINGLE: 1, BROWSE: 2, MULTIPLE: 3 } };
    const loop = { run() {}, quit() { this.stopped = true; } };
    const namespaces = { Gtk, Gio: { Menu, SimpleActionGroup, SimpleAction, ApplicationFlags: { NON_UNIQUE: 32 },
        SettingsSchemaSource: { getDefault: () => ({ lookup: () => ({}) }) } }, GLib,
        Gdk: { Display: { getDefault: () => display }, ScrollUnit: { WHEEL: 0, SURFACE: 1 },
            KEY_Down: 65364, KEY_KP_Down: 65433, KEY_Up: 65362, KEY_KP_Up: 65431, KEY_Escape: 65307,
            KEY_Left: 65361, KEY_KP_Left: 65430, KEY_Right: 65363, KEY_KP_Right: 65432, KEY_Page_Up: 65365, KEY_KP_Page_Up: 65434,
            KEY_Page_Down: 65366, KEY_KP_Page_Down: 65435, KEY_Home: 65360, KEY_KP_Home: 65429, KEY_End: 65367, KEY_KP_End: 65436,
            KEY_Menu: 65383, KEY_F10: 65479, ModifierType: { SHIFT_MASK: 1, CONTROL_MASK: 4, ALT_MASK: 8 }, Rectangle: class {} },
        GObject: { typeFromName: name => name, Value: class { init(type) { this.type = type; } setInt(value) { this.int = value; } setString(value) { this.string = value; } } },
        Pango: { WrapMode: { WORD: 0, CHAR: 1, WORD_CHAR: 2 }, EllipsizeMode: { NONE: 0, START: 1, MIDDLE: 2, END: 3 } } };
    return { binding: { default: { require: name => namespaces[name] } }, Gtk, Gdk: namespaces.Gdk, apps, all, theme, loop, styles,
        get writes() { return writes; } };
}
