/**
 * Punta de las flechas, apuntando a la derecha: esquinas suaves y base cóncava.
 * Es algo más corta que el tramo recto que la distribución deja ante cada figura.
 */
export const ARROW_TIP = Object.freeze({
    width: 11, height: 9,
    path: "M11 4.5L1.5 8.85Q0.2 9.3 0.55 7.95L1.95 4.95Q2.15 4.5 1.95 4.05L0.55 1.05Q0.2 -0.3 1.5 0.15Z"
});

/**
 * La línea termina dentro de la punta, a esta distancia de la figura. Si llegara
 * hasta el final, al engrosarse asomaría a los lados del vértice.
 */
export const ARROW_REACH = 7.5;

// Final recto de una curva, ya dentro de la punta.
const AIM = 1.5;

const between = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * El mismo recorrido, sin el tramo que ocupa la punta. Una punta gira con el
 * final de su línea: para que el vértice dé en el contacto, una curva acaba en un
 * tramo mínimo que mira hacia él. Lo demás no cambia de forma.
 */
export function shortenForTip(points, curved) {
    const contact = points.at(-1);
    const start = points.at(curved ? -4 : -2);
    const distance = point => Math.hypot(contact.x - point.x, contact.y - point.y);
    const straight = Math.abs((contact.x - start.x) * (points.at(-2).y - start.y) - (contact.y - start.y) * (points.at(-2).x - start.x)) < 1e-6 &&
        (!curved || Math.abs((contact.x - start.x) * (points.at(-3).y - start.y) - (contact.y - start.y) * (points.at(-3).x - start.x)) < 1e-6);
    if (straight || distance(start) <= ARROW_REACH + AIM) {
        const end = between(contact, start, ARROW_REACH / distance(start));
        return curved ? [...points.slice(0, -3), between(start, end, 1 / 3), between(start, end, 2 / 3), end] : [...points.slice(0, -1), end];
    }

    const [, first, second] = points.slice(-4);
    const split = t => {
        const a = between(start, first, t), b = between(first, second, t), c = between(second, contact, t);
        const d = between(a, b, t), e = between(b, c, t);
        return [a, d, between(d, e, t)];
    };
    let low = 0, high = 1;
    for (let i = 0; i < 18; i++) {
        const middle = (low + high) / 2;
        if (distance(split(middle)[2]) > ARROW_REACH + AIM) { low = middle; }
        else { high = middle; }
    }
    const kept = split(low);
    const end = between(contact, kept[2], ARROW_REACH / distance(kept[2]));
    return [...points.slice(0, -3), ...kept, between(kept[2], end, 1 / 3), between(kept[2], end, 2 / 3), end];
}
