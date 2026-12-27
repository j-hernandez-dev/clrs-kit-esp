/**
 * El documento al que se refiere una orden, o null para el que esté en uso. Lo
 * indican los botones del editor; la paleta, los atajos y el inicio guiado, no.
 *
 * @param {any} argument lo que VS Code pasa al comando
 */
export function targetUri(argument) {
    return typeof argument?.scheme === "string" && typeof argument.fsPath === "string" ? argument : null;
}
