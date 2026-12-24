import { useEffect, useRef } from "react";

/** Cuánto se mueve la selección con cada tecla, a partir de la posición actual. */
const KEY_MOVES = Object.freeze({
    ArrowDown: index => index + 1,
    ArrowUp: index => index - 1,
    Home: () => 0,
    End: (_, last) => last
});

/**
 * Panel lateral de una vista de documento: su nombre, un buscador y la lista de
 * lo que contiene. `children` va entre el buscador y la lista.
 *
 * @param {{
 *   id: string, isOpen: boolean, mark: string, title: string, subtitle: string, listName: string,
 *   search: { value: string, placeholder: string, title: string, onChange: (text: string) => void },
 *   items: { key: string, name: string, title: string, detail?: any }[], currentKey: string|null,
 *   onSelect: (key: string, options?: { focus?: boolean }) => void, children?: any, footer?: any
 * }} props
 *   `items` son los que cumplen la búsqueda: quien usa el panel decide cuáles.
 */
export default function DocumentSidebar({
    id, isOpen, mark, title, subtitle, listName, search, items, currentKey, onSelect, children = null, footer = null
}) {
    const listRef = useRef(null);
    const current = items.findIndex(({ key }) => key === currentKey);

    // Al desplazar el documento, la lista acompaña a lo que se lee.
    useEffect(() => {
        listRef.current?.children[current]?.scrollIntoView({ block: "nearest" });
    }, [current]);

    const choose = index => {
        listRef.current.children[index].focus({ preventScroll: true });
        onSelect(items[index].key);
    };
    // La lista es una sola parada del tabulador; dentro se usan las flechas.
    const handleListKeyDown = event => {
        const last = items.length - 1;
        const next = KEY_MOVES[event.key]?.(current, last);

        if (next == null || event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }

        event.preventDefault();
        choose(Math.min(Math.max(next, 0), last));
    };
    // Del buscador se pasa a los resultados sin soltar el teclado.
    const handleSearchKeyDown = event => {
        if (event.key === "Escape" && search.value !== "") {
            event.preventDefault();
            search.onChange("");
        } else if (["ArrowDown", "Enter"].includes(event.key) && items.length > 0) {
            event.preventDefault();
            choose(Math.max(current, 0));
        }
    };

    return (
        <aside id={id} className="report-sidebar" hidden={!isOpen}>
            <div className="report-brand">
                <span className="brand-mark">{mark}</span>
                <div>
                    <strong>{title}</strong>
                    <small>{subtitle}</small>
                </div>
            </div>

            <input
                type="search"
                className="sidebar-search"
                value={search.value}
                placeholder={search.placeholder}
                aria-label={search.title}
                title={search.title}
                spellCheck="false"
                onChange={event => search.onChange(event.target.value)}
                onKeyDown={handleSearchKeyDown}
            />

            {children}

            {items.length === 0
                ? <p className="report-list-empty" role="status">Sin resultados</p>
                : (
                    <nav className="report-list" aria-label={listName} ref={listRef} onKeyDown={handleListKeyDown}>
                        {items.map(({ key, name, title: itemTitle, detail }, index) => {
                            const isCurrent = index === current;

                            return (
                                <button
                                    key={key}
                                    type="button"
                                    className={isCurrent ? "report-item selected" : "report-item"}
                                    aria-current={isCurrent ? "true" : undefined}
                                    tabIndex={index === Math.max(current, 0) ? 0 : -1}
                                    title={itemTitle}
                                    // Con el teclado (`detail` 0), Entrar pasa a leer lo elegido.
                                    onClick={event => onSelect(key, { focus: event.detail === 0 })}
                                >
                                    <span className="report-item-name">{name}</span>
                                    {detail}
                                </button>
                            );
                        })}
                    </nav>
                )}

            {footer}
        </aside>
    );
}
