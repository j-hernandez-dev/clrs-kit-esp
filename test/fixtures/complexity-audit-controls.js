import { ascending, reference } from "./complexity-reference-catalog.js";

// Controles negativos fuera de los dos catálogos. expected es la matemática,
// nunca la salida equivocada. Validamos que NO se pueda certificar el error.
const controls = [
    {
        id: "alias", order: "n^2",
        source: `F(A[])
    n = Longitud(A)
    B = A
    i = 0
    mientras i < Longitud(A)
        B[n * n - 1] = 0
        i = i + 1
    retornar i`
    },
    ...["FALSO y", "VERDAD o"].map((guard, index) => ({
        id: index === 0 ? "cortocircuito-y" : "cortocircuito-o",
        order: "1",
        source: `COSTOSA(A[])
    s = 0
    para i = 1 hasta Longitud(A)
        s = s + 1
    retornar s
F(A[])
    si ${guard} COSTOSA(A) > 0
        retornar 1
    retornar 2`
    })),
    {
        id: "sum-literal", order: "n",
        source: `F(A[])
    s = 0
    para i = 1 hasta Longitud(A)
        s = s + Longitud(Copiar([1, 2, 3]))
    retornar s`
    }
];

export const complexityAuditControls = Object.freeze(controls.map(({ id, source, order }) => ({
    entry: reference({
        id, source,
        expected: { best: order, worst: order },
        sizes: [16, 32, 64, 128],
        input: size => [ascending(size)]
    })
})));
