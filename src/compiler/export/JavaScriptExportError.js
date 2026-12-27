import { LanguageError } from "../../errors/LanguageError.js";
import { PORTABLE_PACKAGING_CONTRACT } from "./PortablePackagingContract.js";

const nodeVersions = new Intl.ListFormat("es", { type: "disjunction" }).format(PORTABLE_PACKAGING_CONTRACT.node.supportedMajors.map(String));
const messages = {
    INVALID_TARGET: "El destino del proyecto JavaScript no es válido o contiene enlaces no seguros.",
    WRITE_FAILED: "No fue posible escribir el proyecto JavaScript temporal.",
    NODE_NOT_FOUND: `Para generar el proyecto JavaScript hace falta Node.js ${nodeVersions}, con npm. Instálalo o comprueba que esté en el PATH.`,
    LOCK_FAILED: "No fue posible resolver las dependencias del proyecto JavaScript. Comprueba la conexión y la configuración de npm para generar package-lock.json.",
    LOCK_INVALID: "El package-lock.json generado no coincide con el contrato del proyecto JavaScript.",
    PUBLISH_FAILED: "No fue posible publicar el proyecto JavaScript. La exportación anterior se conserva en el destino o en su copia de respaldo.",
    TARGET_BUSY: "Otro programa está usando la carpeta del proyecto exportado. Cierra las terminales y los archivos abiertos en ella y vuelve a intentarlo. La exportación anterior no cambió.",
    CANCELLED: "Exportación cancelada. No se creó ni se cambió ningún proyecto.",
    INVALID_PROFILE: "No fue posible determinar un perfil válido para la exportación JavaScript.",
    PRIVATE_PATH_LEAK: "La exportación contiene una dependencia de la instalación privada de CLRS y no puede publicarse."
};
export class JavaScriptExportError extends LanguageError {
    constructor(reason, cause) {
        super(messages[reason], "JavaScriptExportError", null, {
            phase: "io", code: `CLRS_JS_EXPORT_${reason}`, cause
        });
    }
}
export function checkExportCancellation(signal) {
    if (signal?.aborted) { throw new JavaScriptExportError("CANCELLED"); }
}
