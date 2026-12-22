import {
    useEffect,
    useState
} from "react";

/** Lo que dura `diagram-editor-disappear` en los estilos. */
export const EXIT_DURATION_MS = 130;

/**
 * Conserva montado un elemento que se cierra mientras termina su animación
 * de salida. `closing` es cierto sólo durante ese tiempo.
 */
export function useExitPresence(present) {
    const [mounted, setMounted] = useState(present);

    useEffect(() => {
        if (present) {
            setMounted(true);
            return undefined;
        }

        if (!mounted) {
            return undefined;
        }

        const timeout = globalThis.setTimeout(
            () => setMounted(false),
            EXIT_DURATION_MS
        );

        return () =>
            globalThis.clearTimeout(timeout);
    }, [present, mounted]);

    return {
        mounted: present || mounted,
        closing: !present && mounted
    };
}
