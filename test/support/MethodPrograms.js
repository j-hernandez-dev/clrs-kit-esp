import { pick } from "./RandomPrograms.js";

/**
 * Programas al azar con funciones que reciben una estructura y se llaman de todas las formas
 * que se pueden escribir. Escriben lo que calculan: al convertir una función en método, o al
 * revés, deben seguir escribiendo lo mismo.
 */

const HEADER = `incluir "clrs.lib.mem"

Cuenta
    saldo: Entero32
    socia: Puntero

Otra
    saldo: Entero32

Crear(n)
    nueva = Reservar(Cuenta)
    nueva.saldo = n
    nueva.socia = nueva
    retornar nueva
`;

export const STRUCTURE = "Cuenta";

/** @returns {{ source: string, names: string[] }} `names`: las funciones que se pueden enlazar */
export function createMethodProgram(random) {
    const integer = limit => Math.floor(random() * limit);
    const chance = probability => random() < probability;
    const functions = [];
    const comment = () => chance(0.2) ? ` // ${pick(random, ["una nota", "cuenta", "F1(a)"])}` : "";

    /** Un puntero a una cuenta, con lo que hay en ese sitio. */
    function account(own, depth = 0) {
        const plain = own === null
            ? ["a", "a.socia", "A[1]", "*q", "Direccion(v[1])", "v + 1", "p[0]", "(a)"]
            : [own, `${own}.socia`, `${own}.socia.socia`];
        const giver = functions.filter(({ gives, takes }) => gives && takes);

        return depth < 2 && giver.length > 0 && chance(0.3) ? call(pick(random, giver), own, depth + 1)
            : depth < 2 && chance(0.1) ? `Crear(${number(own, depth + 1)})` : pick(random, plain);
    }

    function number(own, depth = 0) {
        const kind = integer(5);

        return kind < 2 ? `${own ?? "a"}.saldo`
            : kind === 2 && depth < 2 && functions.some(({ gives }) => !gives)
                ? call(pick(random, functions.filter(({ gives }) => !gives)), own, depth + 1) : String(integer(9));
    }

    const call = ({ name, takes, extra }, own, depth = 0) =>
        `${name}(${[...takes ? [account(own, depth)] : [], ...Array.from({ length: extra }, () => number(own, depth))].join(pick(random, [", ", ",", ",  "]))})`;

    for (let index = 0; index < 3 + integer(3); index += 1) {
        const takes = chance(0.8);
        const extra = integer(3);
        const gives = takes && chance(0.4);
        const own = takes ? "cuenta" : null;
        const parameters = [...takes ? ["cuenta"] : [], ...["n", "m"].slice(0, extra)];
        // Algunas reciben la cuenta y no la usan.
        const uses = takes && chance(0.85);
        const value = () => !uses ? String(integer(9)) : extra > 0 && chance(0.5) ? "n" : number(own);
        const lines = [
            ...uses ? [`cuenta.saldo = (cuenta.saldo + ${value()}) % 1000${comment()}`] : [],
            ...uses && chance(0.5) ? [`si cuenta.saldo > ${integer(500)}`, `    escribir "${index}", cuenta.saldo${comment()}`] : [],
            ...uses && functions.length > 0 && chance(0.7) ? [`t = ${call(pick(random, functions), own)}`] : [],
            `retornar ${gives ? uses ? account(own) : "cuenta" : value()}`
        ];
        const name = `F${index}`;

        functions.push({ name, takes, extra, gives, text: `${name}(${parameters.join(", ")})${comment()}\n${lines.map(line => `    ${line}`).join("\n")}\n` });
    }

    const body = ["a = Crear(1)", "v = Reservar(Cuenta, 2)", "v[0].saldo = 2", "v[1].saldo = 3", "v[0].socia = a", "v[1].socia = v",
        "A = [a, Crear(4)]", "p = Reservar(Puntero, 2)", "p[0] = a", "q = Direccion(a.socia)",
        ...Array.from({ length: 5 + integer(5) }, () => {
            const called = pick(random, functions);

            return called.gives ? `escribir ${call(called, null)}.saldo${comment()}` : pick(random, [`escribir ${call(called, null)}`, `x = ${call(called, null)}${comment()}`, call(called, null)]);
        }),
        "escribir a.saldo, v[0].saldo, v[1].saldo, A[1].saldo"];

    return {
        source: `${HEADER}\n${functions.map(({ text }) => text).join("\n")}\nPrincipal()\n${body.map(line => `    ${line}`).join("\n")}\n`,
        names: functions.map(({ name }) => name)
    };
}
