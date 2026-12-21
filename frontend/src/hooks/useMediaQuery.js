import {
    useCallback,
    useSyncExternalStore
} from "react";

/** Sigue una consulta de medios, la misma que usan los estilos. */
export function useMediaQuery(query) {
    const subscribe = useCallback(listener => {
        const media = globalThis.matchMedia?.(query);

        media?.addEventListener("change", listener);

        return () => media?.removeEventListener("change", listener);
    }, [query]);
    const read = () => globalThis.matchMedia?.(query).matches === true;

    return useSyncExternalStore(subscribe, read, () => false);
}
