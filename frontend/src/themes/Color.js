// Colores literales, sin DOM ni variables CSS: los mismos valores sirven para
// pintar el lienzo, comprobar su contraste y guardar un SVG autónomo.
const HEX = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu;
const RGB = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/iu;
const BLACK = Object.freeze({ red: 0, green: 0, blue: 0, alpha: 255 });
const WHITE = Object.freeze({ red: 255, green: 255, blue: 255, alpha: 255 });

/** Contrastes mínimos de WCAG 2 AA para texto y para trazos con significado. */
export const TEXT_CONTRAST = 4.5;
export const GRAPHIC_CONTRAST = 3;

function parseColor(color) {
    const value = String(color ?? "").trim();
    const hex = value.match(HEX)?.[1];
    if (hex) {
        const digits = hex.length < 6 ? hex.replace(/./gu, "$&$&") : hex;
        const [red, green, blue, alpha = 255] = digits.match(/../gu).map(pair => Number.parseInt(pair, 16));
        return { red, green, blue, alpha };
    }
    const rgb = value.match(RGB);
    return rgb && {
        red: Number(rgb[1]), green: Number(rgb[2]), blue: Number(rgb[3]),
        alpha: rgb[4] === undefined ? 255 : Math.round(Number(rgb[4]) * 255)
    };
}

function toHex({ red, green, blue, alpha }) {
    const channels = alpha < 255 ? [red, green, blue, alpha] : [red, green, blue];
    return "#" + channels.map(channel => Math.max(0, Math.min(255, Math.round(channel)))
        .toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Hexadecimal en mayúsculas, con alfa sólo si hace falta, o null. */
export function normalizeColor(color) {
    const parsed = parseColor(color);
    return parsed ? toHex(parsed) : null;
}

function mix(from, to, amount) {
    const blend = key => from[key] + (to[key] - from[key]) * amount;
    return { red: blend("red"), green: blend("green"), blue: blend("blue"), alpha: 255 };
}

// Un color translúcido se ve sobre lo que tiene debajo, no por sí solo.
function over(color, background) {
    return color.alpha === 255 ? color : mix({ ...background, alpha: 255 }, color, color.alpha / 255);
}

function luminance(color) {
    const [red, green, blue] = [color.red, color.green, color.blue].map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function ratio(a, b) {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

/** Color opaco que resulta de pintar uno sobre otro. */
export function flattenColor(color, background) {
    return toHex(over(parseColor(color), parseColor(background)));
}

/** Contraste entre 1 y 21 de un color visto sobre un fondo opaco. */
export function contrastRatio(color, background) {
    const surface = parseColor(background);
    return ratio(over(parseColor(color), surface), surface);
}

/**
 * Devuelve el mismo color si se distingue sobre todos los fondos. Si no, lo
 * acerca al blanco o al negro lo mínimo necesario, para conservar su tono.
 */
export function ensureContrast(color, backgrounds, minimum) {
    const surfaces = [backgrounds].flat().map(parseColor);
    const original = parseColor(color);
    const score = candidate => Math.min(...surfaces.map(surface => ratio(over(candidate, surface), surface)));
    if (score(original) >= minimum) { return toHex(original); }
    const limit = score(BLACK) >= score(WHITE) ? BLACK : WHITE;
    const base = over(original, surfaces[0]);
    for (let step = 1; step < 50; step++) {
        const candidate = parseColor(toHex(mix(base, limit, step / 50)));
        if (score(candidate) >= minimum) { return toHex(candidate); }
    }
    return toHex(limit);
}

export function getColorAppearance(color) {
    const parsed = parseColor(color);
    if (!parsed) { return "dark"; }
    const brightness = (0.2126 * parsed.red + 0.7152 * parsed.green + 0.0722 * parsed.blue) / 255;
    return brightness < 0.5 ? "dark" : "light";
}
