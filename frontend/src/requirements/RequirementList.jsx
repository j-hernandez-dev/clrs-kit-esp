import { useEffect, useRef } from "react";

import { titleOf } from "../../../src/api/shared/requirements.js";
import Select from "../controls/Select.jsx";

/** Cuánto se mueve la selección con cada tecla, a partir de la posición actual. */
const KEY_MOVES = Object.freeze({
    ArrowDown: index => index + 1,
    ArrowUp: index => index - 1,
    Home: () => 0,
    End: (_, last) => last
});

/**
 * Los requisitos con su archivo, en una lista desplegable y en un índice. En
 * una ventana estrecha queda sólo la primera.
 */
export default function RequirementList({ requirements, currentKey, onSelect }) {
    const listRef = useRef(null);
    const current = Math.max(0, requirements.findIndex(({ key }) => key === currentKey));

    // Al desplazar el documento, el índice acompaña al requisito que se lee.
    useEffect(() => {
        listRef.current?.children[current]?.scrollIntoView({ block: "nearest" });
    }, [current]);

    // El índice es una sola parada del tabulador; dentro se usan las flechas.
    const handleKeyDown = event => {
        const last = requirements.length - 1;
        const next = KEY_MOVES[event.key]?.(current, last);

        if (next == null || event.altKey || event.ctrlKey || event.metaKey) {
            return;
        }

        event.preventDefault();
        const index = Math.min(Math.max(next, 0), last);
        listRef.current.children[index].focus({ preventScroll: true });
        onSelect(requirements[index].key);
    };

    return (
        <>
            <label htmlFor="requirement-selector">Requisito</label>
            <Select
                id="requirement-selector"
                value={requirements[current].key}
                title={titleOf(requirements[current])}
                options={requirements.map(requirement => ({
                    value: requirement.key,
                    label: `${titleOf(requirement)} — ${requirement.fileName}`
                }))}
                onChange={key => onSelect(key)}
            />

            <nav
                className="report-list requirement-list"
                aria-label="Requisitos"
                ref={listRef}
                onKeyDown={handleKeyDown}
            >
                {requirements.map((requirement, index) => {
                    const { key, fileName } = requirement;
                    const isCurrent = index === current;
                    const title = titleOf(requirement);

                    return (
                        <button
                            key={key}
                            type="button"
                            className={isCurrent ? "report-item selected" : "report-item"}
                            aria-current={isCurrent ? "true" : undefined}
                            tabIndex={isCurrent ? 0 : -1}
                            title={`${title} — ${fileName}`}
                            // Con el teclado (`detail` 0), Entrar pasa a leer la ficha.
                            onClick={event => onSelect(key, { focus: event.detail === 0 })}
                        >
                            <span className="report-item-name">{title}</span>
                            <span className="report-item-file">{fileName}</span>
                        </button>
                    );
                })}
            </nav>
        </>
    );
}
