import Icon from "../icons/Icon.jsx";

/** Barra del documento con el botón que oculta o muestra el panel lateral. */
export default function SidebarToggle({ sidebarId, listName, isOpen, onToggle }) {
    const label = isOpen ? `Ocultar ${listName}` : `Mostrar ${listName}`;

    return (
        <div className="report-toolbar">
            <button
                type="button"
                className="sidebar-toggle"
                title={label}
                aria-label={label}
                aria-expanded={isOpen}
                aria-controls={sidebarId}
                onClick={onToggle}
            >
                <Icon name="sidebar-left" />
            </button>
        </div>
    );
}
