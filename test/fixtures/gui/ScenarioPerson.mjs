// Hace de persona en los escenarios que esperan una: mira la ventana, la usa y la cierra.
// Se carga con --import antes del programa y sirve igual con GTK real o con el doble:
// lo que ve se escribe en la salida, junto a lo que escribe el programa.
const { default: gi } = await import(process.env.CLRS_GUI_SCENARIO_BINDING);
const Gtk = gi.require("Gtk", "4.0");
const frame = () => new Promise(resolve => setTimeout(resolve, 20));
const say = (...what) => console.log("persona:", ...what);

function pieces(widget) {
    const found = [];
    for (let child = widget.getFirstChild(); child; child = child.getNextSibling()) { found.push(child, ...pieces(child)); }
    return found;
}
async function until(what, look) {
    for (const deadline = Date.now() + 8000; Date.now() < deadline; await frame()) {
        const seen = look();
        if (seen) { return seen; }
    }
    say("no aparece", what);
    process.exit(1);
}
const openWindow = title => {
    const windows = Gtk.Window.getToplevels();
    for (let index = 0; index < windows.getNItems(); index++) {
        const window = windows.getItem(index);
        if (window.getVisible() && window.getTitle() === title) { return window; }
    }
    return null;
};
const all = (window, type) => pieces(window).filter(widget => widget instanceof type);
const texts = window => all(window, Gtk.Label).map(label => label.getText());
const button = (window, label) => all(window, Gtk.Button).find(widget => widget.getLabel() === label);
const chosen = window => all(window, Gtk.CheckButton).filter(radio => radio.getActive()).map(radio => radio.getLabel());

/** Elige una opción de un menú de la barra; el doble no construye sus botones. */
function choose(bar, title, option) {
    if (bar.choose) { bar.choose(title, option); return; }
    const titles = pieces(bar).filter(widget => widget.constructor.name === "GtkPopoverMenuBarItem");
    pieces(titles[title]).filter(widget => widget.constructor.name === "GtkModelButton")[option].activate();
}

const scenarios = {
    async "first-interface"() {
        const window = await until("la ventana", () => openWindow("Mi primera interfaz"));
        await frame(); // Abrir no ejecuta nada por su cuenta.
        say("lee", texts(window)[0]);
        for (let turn = 0; turn < 2; turn++) { button(window, "Saludar").emit("clicked"); await frame(); }
        say("lee", texts(window)[0]);
        return window;
    },
    async "reservation-form"() {
        const window = await until("la ventana", () => openWindow("Reservas"));
        const confirm = button(window, "Confirmar"), form = confirm.getParent();
        say("ve la hora", all(form, Gtk.SpinButton).slice(0, 2).map(piece => piece.getText()).join(":"));
        say("ve marcado", chosen(window).join(", "));
        let rows = 0;
        for (let row = form.getFirstChild(); row; row = row.getNextSibling()) { rows++; }
        say("cuenta", rows, "filas y lee la ayuda:", confirm.getTooltipText());
        all(window, Gtk.CheckButton).find(radio => radio.getLabel() === "En línea").setActive(true); await frame();
        say("ve marcado", chosen(window).join(", "));
        all(window, Gtk.Entry)[0].setText("Ana");
        confirm.emit("clicked"); await frame();
        say("lee", texts(form).at(-1));
        return window;
    },
    async "course-navigation"() {
        const window = await until("la ventana", () => openWindow("Curso"));
        const [book] = all(window, Gtk.Notebook), [bar] = all(window, Gtk.PopoverMenuBar);
        const page = number => until(`la página ${number}`, () => book.getCurrentPage() === number);
        const names = () => all(window, Gtk.TreeExpander).map(row => row.getChild().getText());
        choose(bar, 0, 1); await page(1); say("elige Temario");
        const [unit] = await until("el temario", () => { const rows = all(window, Gtk.TreeExpander); return rows.length ? rows : null; });
        say("ve", names().join(", "));
        unit.getListRow().setExpanded(true);
        await until("la rama abierta", () => names().length === 2); say("abre la unidad y ve", names().join(", "));
        choose(bar, 0, 0); await page(0);
        say("vuelve a Grupo y ve", all(window, Gtk.ColumnView)[0].getModel().getNItems(), "alumno");
        return window;
    }
};

const scenario = scenarios[process.env.CLRS_GUI_SCENARIO];
if (scenario) { scenario().then(window => { say("cierra"); window.close(); }, error => { console.error(error); process.exit(1); }); }
