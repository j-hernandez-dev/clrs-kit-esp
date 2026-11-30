import {
    useEffect,
    useState
} from "react";
import { renderClrsFormula } from "./RenderFormula.js";

let katexLoader = null;

export function loadKaTeX() {
    katexLoader ??= Promise.all([
        import("katex"),
        import("katex/dist/katex.min.css")
    ]).then(([module]) =>
        module.default ?? module
    );

    return katexLoader;
}

export function useKaTeXHtml(
    latex,
    options = {}
) {
    const source =
        latex ?? "\\text{?}";
    const displayMode =
        options.displayMode !== false;
    const [html, setHtml] = useState(null);

    useEffect(() => {
        let active = true;

        setHtml(null);

        void loadKaTeX()
            .then(katex => {
                if (!active) {
                    return;
                }

                setHtml(
                    renderClrsFormula(katex, source, displayMode)
                );
            })
            .catch(() => {
                if (active) {
                    setHtml(null);
                }
            });

        return () => {
            active = false;
        };
    }, [
        source,
        displayMode
    ]);

    return html;
}
