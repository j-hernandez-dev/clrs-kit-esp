import { ASTNode } from "./ASTNode.js";
import { NodeTypes } from "./NodeTypes.js";

/**
 * Inclusión de otro archivo CLRS en la cabecera del programa:
 *
 *     incluir "./util.clrs"
 *
 * No es una instrucción: vive en `ProgramNode.includes`, fuera de
 * `statements`, y el enlazador la resuelve antes de ejecutar el programa.
 */
export class IncludeNode extends ASTNode {

    /**
     * @param {import("../expressions/LiteralNode.js").LiteralNode} path
     * Literal de cadena con la ruta tal como se escribió.
     * @param {any} location
     */
    constructor(path, location) {

        super(NodeTypes.INCLUDE, location);

        this.path = path;

    }

}

/**
 * Motivo por el que una ruta de `incluir` está mal formada, o null si su
 * forma es válida. No consulta el sistema de archivos: eso le toca al
 * resolutor de fuentes.
 *
 * - `./` y `../` parten de la carpeta del archivo; `/`, de la raíz de su unidad.
 * - Se rechazan la barra invertida, las letras de unidad (`C:`) y las rutas de red (`//`).
 * - La ruta debe terminar en `.clrs`.
 *
 * @param {string} path
 * @returns {"empty"|"backslash"|"drive"|"network"|"prefix"|"extension"|null}
 */
export function includePathProblem(path) {
    if (typeof path !== "string" || path.trim() === "") {
        return "empty";
    }

    if (path.includes("\\")) {
        return "backslash";
    }

    if (/^[A-Za-z]:/u.test(path)) {
        return "drive";
    }

    if (path.startsWith("//")) {
        return "network";
    }

    if (
        !path.startsWith("./") &&
        !path.startsWith("../") &&
        !path.startsWith("/")
    ) {
        return "prefix";
    }

    if (!path.endsWith(".clrs")) {
        return "extension";
    }

    return null;
}
