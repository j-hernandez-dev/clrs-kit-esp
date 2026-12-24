/** Filas comprimidas de un PNG RGB de 8 bits: un PDF las admite tal cual. */
export function readPng(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const parts = [];
    let size = null;

    for (let offset = 8; offset < bytes.length;) {
        const length = view.getUint32(offset);
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        const data = bytes.subarray(offset + 8, offset + 8 + length);
        if (type === "IHDR") {
            if (data[8] !== 8 || data[9] !== 2 || data[12] !== 0) { throw new Error("El icono debe ser un PNG RGB de 8 bits."); }
            size = { width: view.getUint32(offset + 8), height: view.getUint32(offset + 12) };
        } else if (type === "IDAT") {
            parts.push(data);
        }
        offset += 12 + length;
    }

    const data = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let position = 0;
    for (const part of parts) {
        data.set(part, position);
        position += part.length;
    }
    return { ...size, data, png: true };
}
