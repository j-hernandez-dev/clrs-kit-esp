/**
 * El documento al que se refiere una orden, o null para el que esté en uso. Lo
 * indican los botones del editor; la paleta, los atajos y el inicio guiado, no.
 *
 * @param {any} argument lo que VS Code pasa al comando
 */
export function targetUri(argument) {
    return typeof argument?.scheme === "string" && typeof argument.fsPath === "string" ? argument : null;
}

/**
 * Dónde abrir un archivo nuevo. Desde el inicio guiado, al lado, donde está el último programa: así la guía sigue a la vista.
 * En otro caso, donde está el foco.
 *
 * @param {any} editor el del último programa, si lo hay
 * @returns {number|undefined}
 */
export function columnForNewFile({ window }, editor) {
    const { activeTab } = window.tabGroups.activeTabGroup;

    // De una página propia de VS Code, como el inicio guiado, no se dice qué contiene.
    return activeTab != null && activeTab.input === undefined ? editor?.viewColumn : undefined;
}
