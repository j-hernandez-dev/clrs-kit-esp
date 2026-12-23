/**
 * Contenedores de secciones con título. El programa identifica cada sección por su
 * contenido; las pestañas y las cabeceras son piezas privadas.
 */
export function createGuiSectionComposites({ Gtk, fail, connect, observable, track }) {
    const createTabs = () => {
        const native = new Gtk.Notebook({ scrollable: true });
        const state = { ...observable(), pages: new Map(), turn: 0 };
        return track({ native, state }, [connect(native, "notify::page", () => state.notify("selection"))]);
    };
    const tabActions = {
        // El contenido va dentro de una pieza fija: ocultarlo no retira su pestaña ni cambia la elegida.
        addSection({ native, state }, title, child) {
            const page = new Gtk.Overlay();
            page.setChild(child.native);
            native.appendPage(page, new Gtk.Label({ label: title }));
            state.pages.set(child.id, page);
            state.notify("selection");
        },
        removeChild({ native, state }, child) {
            const page = state.pages.get(child.id), index = native.pageNum(page);
            // La página que ocupa su lugar puede tener el mismo índice, y también es un cambio.
            if (index === native.getCurrentPage()) { state.turn++; }
            state.pages.delete(child.id);
            native.removePage(index); page.setChild(null);
            state.notify("selection");
        }
    };

    const createAccordion = () => {
        const native = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
        const state = { ...observable(), sections: new Map(), open: null, position: -1, added: 0 };
        return track({ native, state }, [() => { for (const section of state.sections.values()) { section.stop(); } }]);
    };
    const holdsFocus = ({ expander, content }) => {
        const focus = expander.getRoot()?.getFocus();
        return focus === content || focus?.isAncestor(content) === true;
    };
    // Se anota el estado final antes de mover las piezas: sus avisos intermedios no cuentan.
    const openSection = (state, section, position) => {
        const previous = state.open;
        state.open = section; state.position = position;
        if (previous && previous !== section) {
            // Al cerrarse, su contenido sale de la ventana: antes, el foco que tuviera pasa a la cabecera.
            if (holdsFocus(previous)) { (section ?? previous).expander.grabFocus(); }
            previous.expander.setExpanded(false);
        }
        section?.expander.setExpanded(true);
        state.notify("selection");
    };
    const accordionActions = {
        addSection({ native, state }, title, child) {
            const expander = new Gtk.Expander({ label: title });
            const section = { expander, content: child.native, order: state.added++ };
            section.stop = connect(expander, "notify::expanded", () => {
                const expanded = expander.getExpanded();
                if (expanded === (state.open === section)) { return; }
                openSection(state, expanded ? section : null, expanded ? [...state.sections.values()].indexOf(section) : -1);
            });
            expander.setChild(child.native); native.append(expander);
            state.sections.set(child.id, section);
        },
        removeChild({ native, state }, child) {
            const section = state.sections.get(child.id);
            section.stop();
            state.sections.delete(child.id);
            section.expander.setChild(null); native.remove(section.expander);
            if (state.open === section) { state.open = null; state.position = -1; }
            else if (state.open && section.order < state.open.order) { state.position--; }
            state.notify("selection");
        }
    };
    return {
        Tabs: {
            create: createTabs, ...tabActions,
            read: { cantidad: ({ native }) => native.getNPages(), seleccion: ({ native }) => native.getCurrentPage() },
            write: {
                // Con páginas siempre hay una elegida.
                seleccion({ native }, value) {
                    const count = native.getNPages();
                    if (value >= count || (value === -1 && count > 0)) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                    if (value !== -1) { native.setCurrentPage(value); }
                }
            }
        },
        Accordion: {
            create: createAccordion, ...accordionActions,
            read: { cantidad: ({ state }) => state.sections.size, seleccion: ({ state }) => state.position },
            write: {
                seleccion({ state }, value) {
                    if (value >= state.sections.size) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                    openSection(state, value === -1 ? null : [...state.sections.values()][value], value);
                }
            }
        }
    };
}
