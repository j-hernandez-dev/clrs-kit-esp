/**
 * Lista de nodos con ramas. La clave, la expansión y la selección viven aquí; el modelo
 * de GTK sólo muestra las filas visibles y olvida las ramas internas al plegar.
 */
export function createGuiTreeComposites({ Gtk, GLib, gi, fail, connect, useStyles, observable, track }) {
    const invalid = Gtk.INVALID_LIST_POSITION ?? 0xffffffff;
    // Cada nodo conoce su padre, sus hijos y su lugar entre los hermanos.
    const buildNodes = data => {
        const nodes = [], roots = [], byKey = new Map();
        for (const [key, parentKey, text] of data) {
            const parent = parentKey === null ? null : byKey.get(parentKey), siblings = parent ? parent.children : roots;
            const node = { key, parent, text, index: nodes.length, place: siblings.length, children: [] };
            siblings.push(node); nodes.push(node); byKey.set(key, node);
        }
        return { nodes, roots, byKey };
    };
    const nodeOf = (state, row) => row ? state.nodes[Number(row.getItem().getString())] : null;
    const openAncestors = (state, node) => { for (let above = node?.parent; above; above = above.parent) { state.expanded.add(above.key); } };
    // El propio nodo o, si no se ve, la rama plegada que lo oculta.
    const shownNode = (state, node) => {
        let shown = node;
        for (let above = node?.parent; above; above = above.parent) { if (!state.expanded.has(above.key)) { shown = above; } }
        return shown;
    };
    // Sólo para nodos visibles: baja desde la raíz abriendo camino por sus antecesores.
    const rowOf = (state, node) => {
        const path = [];
        for (let step = node; step; step = step.parent) { path.unshift(step.place); }
        let row = state.tree.getChildRow(path[0]);
        for (const place of path.slice(1)) { row = row.getChildRow(place); }
        return row;
    };
    // Lleva a GTK la expansión guardada, desde las ramas indicadas hacia dentro.
    const arrange = (state, branches) => {
        while (branches.length) {
            const [node, row] = branches.pop(), wanted = state.expanded.has(node.key);
            if (row.getExpanded() !== wanted) { row.setExpanded(wanted); }
            if (!wanted) { continue; }
            for (const child of node.children) { if (child.children.length) { branches.push([child, row.getChildRow(child.place)]); } }
        }
    };
    const rootBranches = state => state.roots.filter(node => node.children.length).map(node => [node, state.tree.getChildRow(node.place)]);
    const selectedNode = state => state.selected === null ? null : state.byKey.get(state.selected);

    const create = () => {
        useStyles();
        const signals = observable(), stops = [], Gdk = gi.require("Gdk", "4.0");
        const factory = new Gtk.SignalListItemFactory(), selection = Gtk.SingleSelection.new(null);
        selection.setAutoselect(false); selection.setCanUnselect(true);
        const native = Gtk.ListView.new(selection, factory);
        native.addCssClass("clrs-arbol");
        // Tabulador sale de la lista, no recorre sus filas. Es posterior a GTK 4.10.
        native.setTabBehavior?.(Gtk.ListTabBehavior.ITEM);
        const state = { ...signals, ...buildNodes([]), tree: null, stopTree() {}, expanded: new Set(), selected: null, busy: false, target: null };

        stops.push(connect(factory, "setup", item => {
            const expander = new Gtk.TreeExpander();
            expander.setChild(new Gtk.Label({ xalign: 0 })); item.setChild(expander);
        }));
        stops.push(connect(factory, "bind", item => {
            const expander = item.getChild(), row = item.getItem();
            expander.setListRow(row); expander.getChild().setText(nodeOf(state, row).text);
        }));
        stops.push(connect(factory, "unbind", item => { item.getChild().setListRow(null); }));

        const holdsFocus = () => { const focus = native.getRoot()?.getFocus(); return focus === native || focus?.isAncestor(native) === true; };
        // Según la versión de GTK, el foco está en la fila o en el expansor que contiene.
        const focusedRow = () => {
            if (!holdsFocus()) { return null; }
            let widget = native.getRoot().getFocus();
            while (widget !== native && !(widget instanceof Gtk.TreeExpander) && widget.getParent() !== native) { widget = widget.getParent(); }
            const expander = widget instanceof Gtk.TreeExpander ? widget : widget === native ? null : widget.getFirstChild();
            return expander?.getListRow() ?? null;
        };
        // Pone una fila a la vista y la deja lista para recibir el foco; sólo lo mueve si ya estaba en la lista.
        const reach = (node, focused = holdsFocus()) => {
            state.target = { key: node.key };
            settle(state.target);
            scroll(node, focused);
        };
        const scroll = (node, focused) => {
            const position = rowOf(state, node).getPosition();
            if (native.scrollTo) {
                native.scrollTo(position, Gtk.ListScrollFlags.FOCUS, null);
                if (focused && !holdsFocus()) { native.grabFocus(); }
                return;
            }
            // GTK 4.10 no tiene scrollTo.
            native.activateAction("list.scroll-to-item", GLib.Variant.newUint32(position));
            if (!focused) { return; }
            for (let row = native.getFirstChild(); row; row = row.getNextSibling()) {
                if (row.getFirstChild()?.getListRow?.()?.getPosition() === position) { row.grabFocus(); return; }
            }
        };
        // GTK desplaza con medidas estimadas, o no puede si la lista aún no se ve: se repite cuando
        // ya hay medidas, en el segundo cuadro o después de aparecer.
        const settle = target => {
            let frames = 0;
            native.addTickCallback(() => {
                if (state.target !== target || !native.getMapped()) { return false; }
                if (++frames < 2) { return true; }
                state.target = null;
                const node = state.byKey.get(target.key);
                if (node && shownNode(state, node) === node) { scroll(node, holdsFocus()); }
                return false;
            });
        };
        stops.push(connect(native, "map", () => { if (state.target) { settle(state.target); } }), () => { state.target = null; });
        // Al entrar con el tabulador, GTK no desplaza la lista hasta la fila que recibe el foco.
        const focus = new Gtk.EventControllerFocus();
        // El aviso llega antes de que la ventana anote dónde está el foco.
        stops.push(connect(focus, "enter", () => setImmediate(() => {
            const node = nodeOf(state, focusedRow());
            if (node) { scroll(node, true); }
        })));
        native.addController(focus);
        state.focus = { grabFocus() {
            const done = native.grabFocus();
            // Sin una fila previa, el foco quedaría en la lista entera, donde no se ve.
            const node = selectedNode(state) ?? (focusedRow() ? null : state.roots[0]);
            if (done && node) { reach(node); }
            return done;
        } };

        // Aplica un cambio a la lista y a GTK, cuyos avisos intermedios no cuentan. Si el foco
        // estaba en una fila que desaparece, pasa a la rama que la oculta o a la selección.
        const apply = (change, { rebuilt = false, reveal = false, within = holdsFocus(), from = nodeOf(state, focusedRow())?.key } = {}) => {
            state.busy = true;
            try {
                change();
                const node = selectedNode(state);
                selection.setSelected(node ? rowOf(state, node).getPosition() : invalid);
            } finally { state.busy = false; }
            const focused = state.byKey.get(from), shown = shownNode(state, focused);
            if (within && (rebuilt || shown !== focused)) {
                const node = shown ?? selectedNode(state) ?? state.roots[0];
                if (node) { reach(node, true); } else { native.grabFocus(); }
            } else if (reveal && state.selected !== null) { reach(selectedNode(state)); }
            state.notify("expansion", "selection");
        };
        const openTree = () => {
            const listOf = nodes => Gtk.StringList.new(nodes.map(node => String(node.index)));
            const { nodes, roots } = state;
            state.stopTree();
            state.tree = Gtk.TreeListModel.new(listOf(roots), false, false, item => {
                const { children } = nodes[Number(item.getString())];
                return children.length ? listOf(children) : null;
            });
            arrange(state, rootBranches(state));
            selection.setModel(state.tree);
            // Se conecta después de la selección: al avisar, GTK ya terminó con ese cambio.
            state.stopTree = connect(state.tree, "items-changed", position => {
                if (state.busy) { return; }
                // El programa cambia los datos por otra vía: aquí la persona abrió o plegó la fila anterior.
                const row = state.tree.getItem(position - 1), node = nodeOf(state, row);
                if (row.getExpanded()) { state.expanded.add(node.key); } else { state.expanded.delete(node.key); }
                const chosen = selectedNode(state), shown = shownNode(state, chosen);
                // GTK deja un momento el foco en la fila que acaba de quitar, ya fuera de la ventana.
                const focus = native.getRoot()?.getFocus(), lost = !!focus && !focus.getRoot();
                apply(() => {
                    state.selected = shown?.key ?? null;
                    arrange(state, [[node, row]]);
                }, lost || shown !== chosen ? { within: lost || holdsFocus(), from: node.children[0].key } : {});
            });
        };
        stops.push(() => state.stopTree());
        openTree();
        stops.push(connect(selection, "selection-changed", () => {
            if (state.busy) { return; }
            state.selected = nodeOf(state, selection.getSelectedItem())?.key ?? null;
            state.notify("selection");
        }));
        stops.push(connect(native, "activate", position => {
            const node = nodeOf(state, state.tree.getItem(position));
            state.send("activate", node.key, node.text);
        }));
        const right = [Gdk.KEY_Right, Gdk.KEY_KP_Right], left = [Gdk.KEY_Left, Gdk.KEY_KP_Left];
        const { SHIFT_MASK, CONTROL_MASK, ALT_MASK } = Gdk.ModifierType;
        const keys = new Gtk.EventControllerKey();
        stops.push(connect(keys, "key-pressed", (key, _code, modifiers) => {
            if ((!right.includes(key) && !left.includes(key)) || modifiers & (SHIFT_MASK | CONTROL_MASK | ALT_MASK)) { return false; }
            const row = focusedRow(), node = nodeOf(state, row);
            if (!node) { return false; }
            const expanded = row.getExpanded(), forward = right.includes(key);
            if (node.children.length && expanded !== forward) { row.setExpanded(forward); return true; }
            // Una rama abierta lleva a su primer hijo; lo demás, a su rama.
            const next = forward ? node.children[0] : node.parent;
            if (!next) { return false; }
            selection.setSelected(rowOf(state, next).getPosition()); reach(next);
            return true;
        }));
        native.addController(keys);
        Object.assign(state, { apply, openTree });
        return track({ native, state }, [() => native.setModel(null), ...stops]);
    };
    return {
        Tree: {
            create,
            read: {
                datos: ({ state }) => state.nodes.map(({ key, parent, text }) => [key, parent?.key ?? null, text]),
                seleccion: ({ state }) => state.selected,
                expandidos: ({ state }) => state.nodes.filter(({ key }) => state.expanded.has(key)).map(({ key }) => key),
                enfocable: ({ native }) => native.getCanFocus()
            },
            write: {
                datos({ state }, value) {
                    state.apply(() => {
                        Object.assign(state, buildNodes(value));
                        state.expanded = new Set([...state.expanded].filter(key => state.byKey.get(key)?.children.length));
                        if (!state.byKey.has(state.selected)) { state.selected = null; }
                        openAncestors(state, selectedNode(state));
                        state.openTree();
                    }, { rebuilt: true });
                },
                seleccion({ state }, value) {
                    const node = value === null ? null : state.byKey.get(value) ?? fail("CLRS_GUI_INVALID_PROPERTY_VALUE");
                    state.apply(() => {
                        const closed = shownNode(state, node);
                        openAncestors(state, node); state.selected = value;
                        if (closed !== node) { arrange(state, [[closed, rowOf(state, closed)]]); }
                    }, { reveal: true });
                },
                // Sólo ramas y sin repetir. Una rama interna queda anotada aunque la que la contiene esté plegada.
                expandidos({ state }, value) {
                    const wanted = new Set(value);
                    if (wanted.size !== value.length || value.some(key => !state.byKey.get(key)?.children.length)) { fail("CLRS_GUI_INVALID_PROPERTY_VALUE"); }
                    // Abrir ramas una a una en una lista visible es lento: con muchas, se rehace el modelo.
                    const rebuilt = value.filter(key => !state.expanded.has(key)).length > 64;
                    state.apply(() => {
                        state.expanded = wanted;
                        state.selected = shownNode(state, selectedNode(state))?.key ?? null;
                        if (rebuilt) { state.openTree(); } else { arrange(state, rootBranches(state)); }
                    }, { rebuilt });
                },
                enfocable({ native }, value) { native.setCanFocus(value); }
            }
        }
    };
}
