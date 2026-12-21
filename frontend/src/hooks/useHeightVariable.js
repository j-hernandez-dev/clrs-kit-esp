import { useEffect, useRef } from "react";

/**
 * Publica la altura de un elemento en una variable CSS mientras existe, para
 * que los estilos coloquen otros junto a él. Con `fromTop` publica su borde
 * inferior. Devuelve la referencia que debe llevar el elemento.
 *
 * La variable va en `.flow-app`, no en la página: VS Code anuncia un cambio de
 * tema en los estilos de la página, y tocarlos redibujaría el diagrama.
 */
export function useHeightVariable(name, { fromTop = false } = {}) {
    const elementRef = useRef(null);

    useEffect(() => {
        const element = elementRef.current;
        const view = element?.ownerDocument.defaultView;
        const style = element?.closest(".flow-app")?.style;

        if (!view?.ResizeObserver || !style) {
            return undefined;
        }

        const observer = new view.ResizeObserver(() => {
            const top = fromTop ? element.offsetTop : 0;
            style.setProperty(name, `${top + element.offsetHeight}px`);
        });

        observer.observe(element);

        return () => {
            observer.disconnect();
            style.removeProperty(name);
        };
    }, [name, fromTop]);

    return elementRef;
}
