import { useEffect, useMemo, useState } from "react";

let loaded = null;
let loading = null;

/** KaTeX se carga la primera vez que hace falta. Si falla, la siguiente lo reintenta. */
export function loadKaTeX() {
    loading ??= Promise.all([
        import("katex"),
        import("katex/dist/katex.min.css")
    ]).then(([module]) => {
        loaded = module.default ?? module;

        return loaded;
    }).catch(error => {
        loading = null;
        throw error;
    });

    return loading;
}

/**
 * HTML de una fórmula, o null mientras KaTeX se carga y si no la puede dibujar. Una
 * vez cargado, la fórmula sale en el mismo dibujo que el resto de la vista.
 *
 * @param {string} latex
 * @param {(katex: object, latex: string, displayMode: boolean) => string|null} render
 */
export function useKaTeXHtml(latex, render, displayMode) {
    const [katex, setKaTeX] = useState(loaded);

    useEffect(() => {
        let isActive = true;

        if (katex == null) {
            loadKaTeX().then(module => { if (isActive) { setKaTeX(module); } }, () => {});
        }

        return () => { isActive = false; };
    }, [katex]);

    return useMemo(
        () => katex == null ? null : render(katex, latex, displayMode),
        [katex, latex, render, displayMode]
    );
}
