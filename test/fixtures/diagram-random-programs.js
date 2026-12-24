/** Enteros pseudoaleatorios repetibles: la misma semilla da el mismo programa. */
export function createRandom(seed) {
    return limit => {
        seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0;
        return (seed >>> 0) % limit;
    };
}

/**
 * Función con decisiones, ciclos y retornos anidados al azar. Incluye lo que un
 * programa cuidado evita: decisiones sin `sino`, cadenas largas, ramas que
 * retornan todas e instrucciones inalcanzables después de `retornar`.
 */
export function createRandomProgram(seed, budget = 24) {
    const random = createRandom(seed);
    const lines = ["Azar(a, b)"];
    let left = budget;

    function statement(pad) {
        left--;
        const width = random(5) === 0 ? 40 + random(60) : 1 + random(12);
        switch (random(6)) {
            case 0: lines.push(`${pad}escribir "${"x".repeat(width)}"`); break;
            case 1: lines.push(`${pad}retornar a + ${width}`); break;
            case 2: lines.push(`${pad}leer a`); break;
            case 3: lines.push(`${pad}Azar(a, ${width})`); break;
            default: lines.push(`${pad}a = ${"b + ".repeat(random(8))}${width}`);
        }
    }
    function block(depth) {
        const pad = "    ".repeat(depth);
        for (let count = 1 + random(4); count > 0; count--) {
            const choice = depth < 6 && left > 2 ? random(9) : 9;
            if (choice < 2) {
                left -= 2;
                lines.push(`${pad}si a > ${random(1000)}`);
                block(depth + 1);
                for (let chain = random(3) === 0 ? random(4) : 0; chain > 0 && left > 1; chain--) {
                    left -= 1;
                    lines.push(`${pad}sino si a == ${random(100)}`);
                    block(depth + 1);
                }
                if (random(2)) {
                    lines.push(`${pad}sino`);
                    block(depth + 1);
                }
            } else if (choice === 2) {
                left -= 1;
                lines.push(`${pad}mientras a < ${"b + ".repeat(random(4))}${random(1000)}`);
                block(depth + 1);
            } else if (choice === 3) {
                left -= 2;
                lines.push(`${pad}para i = 1 ${random(2) ? "hasta" : "bajahasta"} b${random(3) ? "" : " paso 2"}`);
                block(depth + 1);
            } else { statement(pad); }
        }
    }
    while (left > 0) { block(1); }
    return lines.join("\n");
}
