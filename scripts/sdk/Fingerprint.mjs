/** Huella de un texto en UTF-8: FNV-1a de 64 bits, igual que en `sdk/pruebas/src/lib.rs`. */
export function fingerprint(text) {
    let high = 0xcbf29ce4;
    let low = 0x84222325;

    for (const byte of Buffer.from(text, "utf8")) {
        low = (low ^ byte) >>> 0;

        // Se multiplica por 2^40 + 0x1b3 en dos mitades: 64 bits no caben en un número.
        const product = low * 0x1b3;

        high = (high * 0x1b3 + Math.floor(product / 0x100000000) + ((low << 8) >>> 0)) % 0x100000000;
        low = product % 0x100000000;
    }

    return high.toString(16).padStart(8, "0") + low.toString(16).padStart(8, "0");
}
