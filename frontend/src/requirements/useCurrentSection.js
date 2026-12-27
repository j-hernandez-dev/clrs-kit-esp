import { useCallback, useEffect, useRef, useState } from "react";

// Margen bajo el borde superior en que una ficha ya se considera la actual.
const READING_LINE = 80;

/**
 * Relaciona la posición de un contenedor con la ficha que se lee. Las fichas
 * llevan `data-section` con su clave.
 *
 * @param {string[]} keys
 */
export function useCurrentSection(keys) {
    const containerRef = useRef(null);
    const [currentKey, setCurrentKey] = useState(null);
    // Desplazar hasta una ficha también emite `scroll`: mientras no se mueva de
    // ahí manda la elegida, aunque esté tan al final que no llegue arriba.
    const shownAt = useRef(null);
    const signature = keys.join("\n");

    const readCurrent = useCallback(() => {
        const container = containerRef.current;

        if (container == null) {
            return;
        }

        const { top } = container.getBoundingClientRect();
        const topOf = section => section.getBoundingClientRect().top - top;
        const sections = findSections(container);
        const current = sections.findLast(section => topOf(section) <= READING_LINE) ?? sections[0];
        const isAtEnd = container.scrollTop + container.clientHeight >= container.scrollHeight - 1;

        setCurrentKey(previous => {
            const chosen = sections.find(section => section.dataset.section === previous);

            // Al final del documento, la ficha elegida puede no llegar arriba.
            return isAtEnd && chosen != null && topOf(chosen) >= 0 && topOf(chosen) < container.clientHeight
                ? previous
                : current?.dataset.section ?? null;
        });
    }, []);

    useEffect(() => {
        const container = containerRef.current;

        if (container == null) {
            return undefined;
        }

        const onScroll = () => {
            if (container.scrollTop !== shownAt.current) {
                shownAt.current = null;
                readCurrent();
            }
        };

        container.addEventListener("scroll", onScroll, { passive: true });

        return () => container.removeEventListener("scroll", onScroll);
        // El contenedor no existe hasta que hay algo que mostrar.
    }, [readCurrent, signature]);

    // Al actualizarse el proyecto se conserva la ficha que se leía, si sigue ahí.
    useEffect(() => {
        if (!keys.includes(currentKey)) {
            readCurrent();
        }
    }, [readCurrent, signature]);

    /** Lleva a una ficha; con `focus`, el teclado continúa en ella. */
    const showSection = useCallback((key, { focus = false } = {}) => {
        const container = containerRef.current;
        const section = findSections(container).find(element => element.dataset.section === key);

        if (section == null) {
            return;
        }

        section.scrollIntoView({ block: "start" });
        shownAt.current = container.scrollTop;
        setCurrentKey(key);

        if (focus) {
            section.focus({ preventScroll: true });
        }
    }, []);

    /** Cambia lo que se muestra sin perder la ficha que se leía; si ya no está, empieza por la primera. */
    const keepSection = useCallback(change => {
        const container = containerRef.current;
        const findTop = () => findSections(container)
            .find(section => section.dataset.section === currentKey)?.getBoundingClientRect().top ?? null;
        const before = findTop();

        change();

        const after = findTop();

        if (after == null) {
            container?.scrollTo({ top: 0 });
        } else if (before - container.getBoundingClientRect().top <= READING_LINE) {
            container.scrollTop += after - before;
            shownAt.current = container.scrollTop;
        } else if (after !== before) {
            showSection(currentKey);
        }
    }, [currentKey, showSection]);

    return { containerRef, currentKey, showSection, keepSection };
}

function findSections(container) {
    return [...container?.querySelectorAll("[data-section]") ?? []];
}
