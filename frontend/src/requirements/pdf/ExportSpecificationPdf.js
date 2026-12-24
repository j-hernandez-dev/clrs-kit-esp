import { loadPdfAssets } from "../../pdf/PdfAssets.js";
import { toBase64 } from "../../pdf/PdfEncoding.js";
import { rasterizeCharacter } from "../../pdf/RasterCharacter.js";
import { createSpecificationPdf } from "./SpecificationPdf.js";

/** Genera en la vista el PDF de la especificación. Devuelve el archivo en base64. */
export async function exportSpecificationPdf({ specification, product }) {
    const { fonts, icon } = await loadPdfAssets();

    return toBase64(await createSpecificationPdf({
        specification, product, icon, fonts, rasterize: rasterizeCharacter
    }));
}
