/* global document */
import { loadKaTeX } from "../../math/useKaTeXHtml.js";
import { loadOnce } from "../../pdf/LoadOnce.js";
import { loadFonts, loadPdfAssets } from "../../pdf/PdfAssets.js";

/** Las demás fuentes de KaTeX que usan las fórmulas del informe. */
const FORMULA_FONT_FILES = Object.freeze({
    "Caligraphic-Regular": () => import("katex/dist/fonts/KaTeX_Caligraphic-Regular.ttf?inline"),
    "Size1-Regular": () => import("katex/dist/fonts/KaTeX_Size1-Regular.ttf?inline"),
    "Size2-Regular": () => import("katex/dist/fonts/KaTeX_Size2-Regular.ttf?inline"),
    "Size3-Regular": () => import("katex/dist/fonts/KaTeX_Size3-Regular.ttf?inline"),
    "Size4-Regular": () => import("katex/dist/fonts/KaTeX_Size4-Regular.ttf?inline")
});

/** Todo lo que el PDF incrusta, y KaTeX listo para medir fórmulas. */
export const loadReportPdfAssets = loadOnce(async () => {
    const [katex, common, formulaFonts] = await Promise.all([
        loadKaTeX(), loadPdfAssets(), loadFonts(FORMULA_FONT_FILES)
    ]);
    const fonts = new Map([...common.fonts, ...formulaFonts]);

    await loadBrowserFonts([...fonts.keys()]);

    return { katex, fonts, icon: common.icon };
});

/** Las mismas fuentes en el navegador: sin ellas las fórmulas se medirían mal. */
async function loadBrowserFonts(names) {
    await Promise.all(names.map(name => {
        const [family, variant] = name.split("-");
        return document.fonts.load(`${variant === "Italic" ? "italic " : ""}16px KaTeX_${family}`);
    }));
}
