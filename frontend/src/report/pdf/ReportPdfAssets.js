/* global document */
import { loadKaTeX } from "../../math/useKaTeXHtml.js";
import icon from "./extension-icon.png?inline";
import { readPng } from "./PngImage.js";
import { TrueTypeFont } from "./TrueTypeFont.js";

/**
 * Fuentes de KaTeX que usan las fórmulas del informe. Van dentro del código
 * de la vista: su CSP no permite descargar nada, ni de la propia extensión.
 */
const FONT_FILES = Object.freeze({
    "Main-Regular": () => import("katex/dist/fonts/KaTeX_Main-Regular.ttf?inline"),
    "Math-Italic": () => import("katex/dist/fonts/KaTeX_Math-Italic.ttf?inline"),
    "AMS-Regular": () => import("katex/dist/fonts/KaTeX_AMS-Regular.ttf?inline"),
    "Caligraphic-Regular": () => import("katex/dist/fonts/KaTeX_Caligraphic-Regular.ttf?inline"),
    "Size1-Regular": () => import("katex/dist/fonts/KaTeX_Size1-Regular.ttf?inline"),
    "Size2-Regular": () => import("katex/dist/fonts/KaTeX_Size2-Regular.ttf?inline"),
    "Size3-Regular": () => import("katex/dist/fonts/KaTeX_Size3-Regular.ttf?inline"),
    "Size4-Regular": () => import("katex/dist/fonts/KaTeX_Size4-Regular.ttf?inline")
});

let assets = null;

/** Todo lo que el PDF incrusta, y KaTeX listo para medir fórmulas. */
export function loadReportPdfAssets() {
    assets ??= Promise.all([loadKaTeX(), loadFonts()])
        .then(async ([katex, fonts]) => {
            await loadBrowserFonts();
            return { katex, fonts, icon: readPng(readDataUri(icon)) };
        })
        .catch(error => {
            assets = null;
            throw error;
        });

    return assets;
}

async function loadFonts() {
    return new Map(await Promise.all(Object.entries(FONT_FILES).map(async ([name, load]) =>
        [name, new TrueTypeFont(readDataUri((await load()).default), `KaTeX_${name}`)])));
}

/** Las mismas fuentes en el navegador: sin ellas las fórmulas se medirían mal. */
async function loadBrowserFonts() {
    await Promise.all(Object.keys(FONT_FILES).map(name => {
        const [family, variant] = name.split("-");
        return document.fonts.load(`${variant === "Italic" ? "italic " : ""}16px KaTeX_${family}`);
    }));
}

function readDataUri(uri) {
    return Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), character => character.charCodeAt(0));
}
