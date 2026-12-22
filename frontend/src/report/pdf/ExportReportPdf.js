import { renderClrsFormula } from "../../math/RenderFormula.js";
import { measureFormula } from "./FormulaGeometry.js";
import { rasterizeCharacter } from "./RasterCharacter.js";
import { createReportPdf } from "./ReportPdf.js";
import { loadReportPdfAssets } from "./ReportPdfAssets.js";

/** Genera en la vista el PDF de una función. Devuelve el archivo en base64. */
export async function exportReportPdf({ report, item, source, product }) {
    const { katex, fonts, icon } = await loadReportPdfAssets();
    const pdf = await createReportPdf({
        report, item, source, product, icon, fonts,
        measureFormula: latex => measureFormula(value => renderClrsFormula(katex, value, true), latex),
        rasterize: rasterizeCharacter
    });

    return toBase64(pdf);
}

function toBase64(bytes) {
    const size = 0x8000;
    let text = "";

    for (let offset = 0; offset < bytes.length; offset += size) {
        text += String.fromCharCode(...bytes.subarray(offset, offset + size));
    }

    return btoa(text);
}
