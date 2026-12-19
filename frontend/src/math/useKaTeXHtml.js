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
    const renderer = options.renderer;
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
                    renderer == null
                        ? renderClrsFormula(katex, source, displayMode)
                        : renderer(katex, source, displayMode)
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
        renderer,
        source,
        displayMode
    ]);

    return html;
}
