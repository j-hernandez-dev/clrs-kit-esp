import { ASTNode } from "./ASTNode.js";
import { NodeTypes } from "./NodeTypes.js";

// Un nombre sin carpetas ni extensión `.clrs`, como «clrs.lib.std».
const LIBRARY_NAME = /^[\p{L}_](?!.*\.clrs$)[\p{L}\p{N}_.-]*$/iu;

/**
 * Inclusión de otro archivo CLRS o de una biblioteca en la cabecera:
 *
 *     incluir "./util.clrs"
 *     incluir "clrs.lib.std"
 *
 * No es una instrucción: vive en `ProgramNode.includes`, fuera de
 * `statements`, y el enlazador la resuelve antes de ejecutar el programa.
 */
export class IncludeNode extends ASTNode {

    /**
     * @param {import("../expressions/LiteralNode.js").LiteralNode} path
     * Literal de cadena con la ruta o la biblioteca, tal como se escribió.
     * @param {any} location
     */
    constructor(path, location) {

        super(NodeTypes.INCLUDE, location);

        this.path = path;

    }

}

/**
 * Indica si lo escrito nombra una biblioteca y no un archivo, exista o no.
 * No se confunden: la ruta de un archivo siempre empieza con `./`, `../` o `/`.
 *
 * @param {string} path
 */
export function isLibraryPath(path) {
    return typeof path === "string" && LIBRARY_NAME.test(path);
}

/**
 * Indica si el programa incluye archivos. Las bibliotecas son parte de CLRS:
 * no se leen del disco y no hace falta enlazar ni haber guardado el programa.
 *
 * @param {{ includes?: ReadonlyArray<IncludeNode> }|null|undefined} program
 */
export function includesFiles(program) {
    return firstFileInclude(program) != null;
}

export function firstFileInclude(program) {
    return (program?.includes ?? [])
        .find(include => !isLibraryPath(include.path?.value)) ?? null;
}

/**
 * Motivo por el que una ruta de `incluir` está mal formada, o null si su
 * forma es válida. No consulta el sistema de archivos: eso le toca al
 * resolutor de fuentes.
 *
 * - `./` y `../` parten de la carpeta del archivo; `/`, de la raíz de su unidad.
 * - Se rechazan la barra invertida, las letras de unidad (`C:`) y las rutas de red (`//`).
 * - La ruta debe terminar en `.clrs`.
 * - El nombre de una biblioteca es válido; si existe lo decide `includeProblem`.
 *
 * @param {string} path
 * @returns {"empty"|"backslash"|"drive"|"network"|"prefix"|"extension"|null}
 */
export function includePathProblem(path) {
    if (typeof path !== "string" || path.trim() === "") {
        return "empty";
    }

    if (isLibraryPath(path)) {
        return null;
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
