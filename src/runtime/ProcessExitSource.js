/**
 * Función que termina el proceso cuando ya se entregó todo lo que escribió.
 *
 * En Linux y macOS, si quien lee va más lento, lo escrito queda en espera:
 * salir de inmediato perdería el final de la salida.
 *
 * @param {string} name nombre de la función emitida
 */
export function buildProcessExit(name) {
    return `// Lo escrito puede seguir en camino: salir sin esperar perdería el final.
async function ${name}(code) {
    await Promise.all([process.stdout, process.stderr]
        .filter(stream => stream.writableLength > 0)
        .map(stream => new Promise(resolve => {
            stream.once("error", resolve);
            stream.write("", resolve);
        })));
    process.exit(code);
}
`;
}
