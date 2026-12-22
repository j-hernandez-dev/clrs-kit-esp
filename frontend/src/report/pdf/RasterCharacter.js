/* global document */
const SIZE = 64;
const ASCENT = 1.1;
const DESCENT = 0.4;

/**
 * Dibuja con las fuentes del sistema un carácter que ninguna fuente del PDF
 * tiene, por ejemplo un ideograma o un emoji dentro de una cadena.
 */
export function rasterizeCharacter(character, { bold, code }) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const font = `${bold ? "bold " : ""}${SIZE}px ${code ? "monospace" : "sans-serif"}`;

    context.font = font;
    const width = Math.ceil(context.measureText(character).width);
    if (width === 0) { return null; }

    canvas.width = width;
    canvas.height = Math.ceil((ASCENT + DESCENT) * SIZE);
    // Cambiar el tamaño del lienzo descarta su estado.
    context.font = font;
    context.fillStyle = "#1c202d";
    context.fillText(character, 0, ASCENT * SIZE);

    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = canvas.width * canvas.height;
    const colors = new Uint8Array(pixels * 3);
    const mask = new Uint8Array(pixels);
    for (let index = 0; index < pixels; index += 1) {
        colors.set(data.subarray(index * 4, index * 4 + 3), index * 3);
        mask[index] = data[index * 4 + 3];
    }

    return {
        image: { width: canvas.width, height: canvas.height, data: colors, mask },
        advance: width / SIZE,
        ascent: ASCENT,
        descent: canvas.height / SIZE - ASCENT
    };
}
