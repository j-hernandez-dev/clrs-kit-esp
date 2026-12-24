/** Conversiones entre bytes y base64, que es como viajan los archivos por la vista. */

/** @param {Uint8Array} bytes */
export function toBase64(bytes) {
    const size = 0x8000;
    let text = "";

    for (let offset = 0; offset < bytes.length; offset += size) {
        text += String.fromCharCode(...bytes.subarray(offset, offset + size));
    }

    return btoa(text);
}

/** @param {string} uri un recurso incluido en el código como `data:` */
export function readDataUri(uri) {
    return Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), character => character.charCodeAt(0));
}
