/** Diálogos con contenido propio y la relación entre una ventana y la que depende de ella. */
export function createGuiWindowsAdapter({ Gtk, connect }) {
    // GTK entrega a la ventana modal las pulsaciones hechas en las que bloquea. Al caer fuera
    // de ella, las tomaría como un arrastre de su borde y cambiaría de tamaño.
    const ignoreOutsidePresses = window => {
        const press = new Gtk.GestureClick();
        press.setButton(0); press.setPropagationPhase(Gtk.PropagationPhase.CAPTURE);
        const stop = connect(press, "pressed", () => {
            const pressed = Gtk.Native.getForSurface(press.getCurrentEvent().getSurface());
            if (pressed?.getRoot() !== window) { press.setState(Gtk.EventSequenceState.CLAIMED); }
        });
        window.addController(press);
        return stop;
    };
    const followOwner = (dialog, owner) => {
        // Al ocultarse, el diálogo pierde primero la actividad y enseguida deja de estar visible.
        let leaving = false;
        return [
            // Si la ventana se oculta, su diálogo no queda solo ni bloquea las demás.
            connect(owner, "notify::visible", () => { if (!owner.getVisible()) { dialog.setVisible(false); } }),
            connect(dialog, "notify::is-active", () => {
                leaving = !dialog.isActive();
                if (leaving) { setImmediate(() => { leaving = false; }); }
            }),
            // Windows puede activar otra aplicación en lugar de la ventana de la que dependía.
            connect(dialog, "notify::visible", () => {
                if (!dialog.getVisible() && leaving && owner.getVisible()) { owner.present(); }
            })
        ];
    };
    return {
        createDialog(title, owner) {
            const dialog = new Gtk.Window({ title, modal: true, hideOnClose: true, accessibleRole: Gtk.AccessibleRole.DIALOG });
            if (owner) { dialog.setTransientFor(owner); }
            // Escape pide el cierre; un control abierto dentro del diálogo la recibe antes.
            const keys = new Gtk.ShortcutController();
            keys.addShortcut(new Gtk.Shortcut({ trigger: Gtk.ShortcutTrigger.parseString("Escape"), action: Gtk.NamedAction.new("window.close") }));
            dialog.addController(keys);
            return dialog;
        },
        /** Devuelve lo que hay que desconectar cuando la ventana se cierra. */
        watch(window, owner) { return [ignoreOutsidePresses(window), ...(owner ? followOwner(window, owner) : [])]; }
    };
}
