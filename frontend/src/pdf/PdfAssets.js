import icon from "./extension-icon.png?inline";
import { loadOnce } from "./LoadOnce.js";
import { readDataUri } from "./PdfEncoding.js";
import { readPng } from "./PngImage.js";
import { TrueTypeFont } from "./TrueTypeFont.js";

/**
 * Fuentes con los símbolos que faltan en las estándar del formato. Van dentro
 * del código de la vista: su CSP no permite descargar nada, ni de la propia
 * extensión.
 */
const SYMBOL_FONT_FILES = Object.freeze({
    "Main-Regular": () => import("katex/dist/fonts/KaTeX_Main-Regular.ttf?inline"),
    "Math-Italic": () => import("katex/dist/fonts/KaTeX_Math-Italic.ttf?inline"),
    "AMS-Regular": () => import("katex/dist/fonts/KaTeX_AMS-Regular.ttf?inline")
});

/** Lo que incrusta cualquier PDF: las fuentes de símbolos y el icono. */
export const loadPdfAssets = loadOnce(async () => ({
    fonts: await loadFonts(SYMBOL_FONT_FILES),
    icon: readPng(readDataUri(icon))
}));

/**
 * @param {Readonly<Record<string, () => Promise<{ default: string }>>>} files
 * @returns {Promise<Map<string, TrueTypeFont>>}
 */
export async function loadFonts(files) {
    return new Map(await Promise.all(Object.entries(files).map(async ([name, load]) =>
        [name, new TrueTypeFont(readDataUri((await load()).default), `KaTeX_${name}`)])));
}
