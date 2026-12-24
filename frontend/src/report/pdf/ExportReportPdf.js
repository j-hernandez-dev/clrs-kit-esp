import { renderClrsFormula } from "../../math/RenderFormula.js";
import { toBase64 } from "../../pdf/PdfEncoding.js";
import { rasterizeCharacter } from "../../pdf/RasterCharacter.js";
import { measureFormula } from "./FormulaGeometry.js";
import { createReportPdf } from "./ReportPdf.js";
import { loadReportPdfAssets } from "./ReportPdfAssets.js";

/** Genera en la vista el PDF de una función. Devuelve el archivo en base64. */
export async function exportReportPdf({ report, item, source, product }) {
    const { katex, fonts, icon } = await loadReportPdfAssets();

    return toBase64(await createReportPdf({
        report, item, source, product, icon, fonts,
        measureFormula: latex => measureFormula(value => renderClrsFormula(katex, value, true), latex),
        rasterize: rasterizeCharacter
    }));
}
