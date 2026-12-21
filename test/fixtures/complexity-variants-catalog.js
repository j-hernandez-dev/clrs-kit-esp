/**
 * Corpus de variantes reservado.
 *
 * Cada entrada reescribe un algoritmo del catálogo de referencia de otra
 * forma equivalente: `mientras` en lugar de `para`, índices desde 1 como en
 * CLRS, recorridos descendentes, guardas invertidas, banderas en lugar de
 * `retornar`, funciones auxiliares o un punto medio calculado de otra manera.
 * El orden esperado es el del original.
 *
 * No cuenta para la métrica del plan: mide cuánto de lo que el analizador
 * acierta en el catálogo se conserva cuando el mismo algoritmo se escribe de
 * otro modo. Las mejoras del analizador no deben ajustarse a este corpus;
 * si una variante falla, la corrección debe ser general.
 *
 * Campos: los del catálogo de referencia, más `variantOf` (identificador del
 * original) y `rewrite` (qué cambia).
 */
import {
    SIZES,
    ascending,
    descending,
    filled,
    permutation,
    reference,
    squareMatrix
} from "./complexity-reference-catalog.js";

export const complexityVariantsCatalog = Object.freeze([
    // -----------------------------------------------------------------
    // Recorridos
    // -----------------------------------------------------------------
    variant({
        variantOf: "array-sum",
        rewrite: "mientras con índice explícito",
        source: `
SUMA_MIENTRAS(A[])
    total = 0
    i = 0
    mientras i < Longitud(A)
        total = total + A[i]
        i = i + 1
    retornar total`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "array-sum",
        rewrite: "recorrido descendente",
        source: `
SUMA_DESCENDENTE(A[])
    total = 0
    para i = Longitud(A) - 1 bajahasta 0
        total = total + A[i]
    retornar total`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "array-sum",
        rewrite: "índices desde 1 como en CLRS",
        source: `
SUMA_CLRS(A[])
    total = 0
    para i = 1 hasta Longitud(A)
        total = total + A[i - 1]
    retornar total`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "array-sum",
        rewrite: "longitud en una variable local con otro nombre",
        source: `
SUMA_LOCAL(A[])
    tam = Longitud(A)
    total = 0
    para i = 0 hasta tam - 1
        total = total + A[i]
    retornar total`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "maximum",
        rewrite: "mientras con la guarda invertida",
        source: `
MAXIMO_MIENTRAS(A[])
    m = A[0]
    i = 1
    mientras Longitud(A) > i
        si m < A[i]
            m = A[i]
        i = i + 1
    retornar m`,
        expected: { best: "n", worst: "n" },
        inputs: {
            best: size => [descending(size)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "reverse-in-place",
        rewrite: "para hasta la mitad con índice espejo",
        source: `
INVERTIR_PARA(A[])
    n = Longitud(A)
    para i = 0 hasta Piso(n / 2) - 1
        t = A[i]
        A[i] = A[n - 1 - i]
        A[n - 1 - i] = t
    retornar A`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "countdown",
        rewrite: "mientras con decremento",
        source: `
CUENTA_MIENTRAS(n)
    i = n
    mientras i >= 1
        escribir i
        i = i - 1`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "matrix-sum",
        rewrite: "dimensiones con Longitud de la matriz y de cada fila",
        source: `
SUMA_MATRIZ_LONG(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        para j = 0 hasta Longitud(M[i]) - 1
            s = s + M[i][j]
    retornar s`,
        expected: { best: "n^2", worst: "n^2" },
        // Sólo esta familia de entradas es cuadrada: m cuenta celdas, no columnas.
        definitions: { m: "n^2" },
        variables: n => ({ n, m: n * n }),
        input: size => [squareMatrix(size, (i, j) => i + j)],
        sizes: SIZES.quadratic
    }),

    // -----------------------------------------------------------------
    // Búsquedas con salida temprana
    // -----------------------------------------------------------------
    variant({
        variantOf: "linear-search",
        rewrite: "bandera en lugar de retornar",
        source: `
BUSCA_BANDERA(A[], x)
    encontrado = FALSO
    i = 0
    mientras i < Longitud(A) y no encontrado
        si A[i] == x
            encontrado = VERDAD
        sino
            i = i + 1
    retornar i`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size), 0],
            worst: size => [ascending(size), -1]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "linear-search",
        rewrite: "desde el final",
        source: `
BUSCA_DESDE_EL_FINAL(A[], x)
    para i = Longitud(A) - 1 bajahasta 0
        si A[i] == x
            retornar i
    retornar -1`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size), size - 1],
            worst: size => [ascending(size), -1]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "linear-search",
        rewrite: "mientras con retornar",
        source: `
BUSCA_MIENTRAS(A[], x)
    i = 0
    mientras i < Longitud(A)
        si A[i] == x
            retornar i
        i = i + 1
    retornar -1`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size), 0],
            worst: size => [ascending(size), -1]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "palindrome",
        rewrite: "para hasta la mitad con índice espejo",
        source: `
PALINDROMO_PARA(A[])
    n = Longitud(A)
    para i = 0 hasta Piso(n / 2) - 1
        si A[i] != A[n - 1 - i]
            retornar FALSO
    retornar VERDAD`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [filled(size, 4)]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "is-sorted",
        rewrite: "mientras y comparación invertida",
        source: `
ORDENADO_MIENTRAS(A[])
    i = 1
    mientras i < Longitud(A)
        si A[i] < A[i - 1]
            retornar FALSO
        i = i + 1
    retornar VERDAD`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [descending(size)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "has-duplicates",
        rewrite: "triángulo recorrido hacia atrás",
        source: `
DUPLICADOS_ATRAS(A[])
    n = Longitud(A)
    para i = 1 hasta n - 1
        para j = 0 hasta i - 1
            si A[i] == A[j]
                retornar VERDAD
    retornar FALSO`,
        expected: { best: "1", worst: "n^2" },
        inputs: {
            best: size => [filled(size, 3)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.quadratic
    }),

    // -----------------------------------------------------------------
    // Ordenamientos
    // -----------------------------------------------------------------
    variant({
        variantOf: "insertion-sort",
        rewrite: "índices desde 1 como en CLRS",
        source: `
INSERCION_CLRS(A[])
    para j = 2 hasta Longitud(A)
        clave = A[j - 1]
        i = j - 1
        mientras i > 0 y A[i - 1] > clave
            A[i] = A[i - 1]
            i = i - 1
        A[i] = clave
    retornar A`,
        expected: { best: "n", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic
    }),
    variant({
        variantOf: "insertion-sort",
        rewrite: "intercambios sucesivos",
        source: `
INSERCION_INTERCAMBIOS(A[])
    para j = 1 hasta Longitud(A) - 1
        i = j
        mientras i > 0 y A[i - 1] > A[i]
            t = A[i]
            A[i] = A[i - 1]
            A[i - 1] = t
            i = i - 1
    retornar A`,
        expected: { best: "n", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic
    }),
    variant({
        variantOf: "selection-sort",
        rewrite: "intercambio en una función auxiliar",
        source: `
INTERCAMBIA(A[], i, j)
    t = A[i]
    A[i] = A[j]
    A[j] = t

SELECCION_AUXILIAR(A[])
    n = Longitud(A)
    para i = 0 hasta n - 2
        m = i
        para j = i + 1 hasta n - 1
            si A[j] < A[m]
                m = j
        INTERCAMBIA(A, i, m)
    retornar A`,
        expected: { best: "n^2", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic
    }),
    variant({
        variantOf: "selection-sort",
        rewrite: "ciclos mientras",
        source: `
SELECCION_MIENTRAS(A[])
    n = Longitud(A)
    i = 0
    mientras i < n - 1
        m = i
        j = i + 1
        mientras j < n
            si A[j] < A[m]
                m = j
            j = j + 1
        t = A[i]
        A[i] = A[m]
        A[m] = t
        i = i + 1
    retornar A`,
        expected: { best: "n^2", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic
    }),
    variant({
        variantOf: "bubble-sort",
        rewrite: "ciclo externo descendente",
        source: `
BURBUJA_DESCENDENTE(A[])
    n = Longitud(A)
    para i = n - 1 bajahasta 1
        para j = 0 hasta i - 1
            si A[j] > A[j + 1]
                t = A[j]
                A[j] = A[j + 1]
                A[j + 1] = t
    retornar A`,
        expected: { best: "n^2", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic
    }),

    // -----------------------------------------------------------------
    // Logarítmicos
    // -----------------------------------------------------------------
    variant({
        variantOf: "halving-to-one",
        rewrite: "guarda i >= 2",
        source: `
MITADES_DOS(n)
    i = n
    mientras i >= 2
        i = Piso(i / 2)
    retornar i`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic
    }),
    variant({
        variantOf: "count-digits",
        rewrite: "copia local y guarda m >= 10",
        source: `
DIGITOS_COPIA(n)
    c = 1
    m = n
    mientras m >= 10
        m = Piso(m / 10)
        c = c + 1
    retornar c`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic
    }),
    variant({
        variantOf: "doubling-loop",
        rewrite: "producto con el factor a la izquierda",
        source: `
DUPLICA_IZQUIERDA(n)
    c = 0
    i = 1
    mientras i < n
        i = 2 * i
        c = c + 1
    retornar c`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic
    }),
    variant({
        variantOf: "binary-search",
        rewrite: "punto medio p + (r - p)/2",
        source: `
BINARIA_MEDIO(A[], x)
    p = 0
    r = Longitud(A) - 1
    mientras p <= r
        q = p + Piso((r - p) / 2)
        si A[q] == x
            retornar q
        sino si A[q] < x
            p = q + 1
        sino
            r = q - 1
    retornar -1`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [ascending(size), Math.floor((size - 1) / 2)],
            worst: size => [ascending(size), size]
        },
        sizes: SIZES.logarithmicArray
    }),
    variant({
        variantOf: "binary-search",
        rewrite: "intervalo semiabierto [p, r)",
        source: `
BINARIA_SEMIABIERTA(A[], x)
    p = 0
    r = Longitud(A)
    mientras p < r
        q = Piso((p + r) / 2)
        si A[q] == x
            retornar q
        sino si A[q] < x
            p = q + 1
        sino
            r = q
    retornar -1`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [ascending(size), Math.floor(size / 2)],
            worst: size => [ascending(size), size]
        },
        sizes: SIZES.logarithmicArray
    }),
    variant({
        variantOf: "iterative-fast-power",
        rewrite: "paso par o paso impar",
        source: `
POTENCIA_PASOS(x, n)
    resultado = 1
    mientras n > 0
        si n % 2 == 0
            x = x * x
            n = Piso(n / 2)
        sino
            resultado = resultado * x
            n = n - 1
    retornar resultado`,
        expected: { best: "log n", worst: "log n" },
        input: size => [1, size],
        sizes: SIZES.logarithmic
    }),

    // -----------------------------------------------------------------
    // Recursión
    // -----------------------------------------------------------------
    variant({
        variantOf: "recursive-factorial",
        rewrite: "guarda invertida",
        source: `
FACTORIAL_INVERTIDO(n)
    si n > 1
        retornar n * FACTORIAL_INVERTIDO(n - 1)
    retornar 1`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear
    }),
    variant({
        variantOf: "recursive-binary-search",
        rewrite: "punto medio p + (r - p)/2 y sino explícito",
        source: `
BINARIA_REC_MEDIO(A[], x, p, r)
    si p > r
        retornar -1
    q = p + Piso((r - p) / 2)
    si A[q] == x
        retornar q
    sino si A[q] < x
        retornar BINARIA_REC_MEDIO(A, x, q + 1, r)
    sino
        retornar BINARIA_REC_MEDIO(A, x, p, q - 1)`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [ascending(size), Math.floor((size - 1) / 2), 0, size - 1],
            worst: size => [ascending(size), size, 0, size - 1]
        },
        sizes: SIZES.logarithmicArray,
        variables: size => ({ n: size, p: 0, r: size - 1 })
    }),
    variant({
        variantOf: "towers-of-hanoi",
        rewrite: "caso base en n == 1",
        source: `
HANOI_UNO(n, a, b, c)
    si n == 1
        escribir a
        retornar 0
    HANOI_UNO(n - 1, a, c, b)
    escribir a
    HANOI_UNO(n - 1, c, b, a)
    retornar 0`,
        expected: { best: "2^n", worst: "2^n" },
        input: size => [size, 1, 2, 3],
        sizes: SIZES.exponential
    }),
    variant({
        variantOf: "recursive-fibonacci",
        rewrite: "dos casos base explícitos",
        source: `
FIB_DOS_BASES(n)
    si n == 0
        retornar 0
    si n == 1
        retornar 1
    retornar FIB_DOS_BASES(n - 1) + FIB_DOS_BASES(n - 2)`,
        expected: { best: "1.618034^n", worst: "1.618034^n" },
        input: size => [size],
        sizes: SIZES.exponential
    }),
    variant({
        variantOf: "merge-sort",
        rewrite: "punto medio p + (r - p)/2 y mezcla con centinelas de longitud",
        source: `
MEZCLA2(A[], p, q, r)
    L = []
    R = []
    para i = p hasta q
        L[i - p] = A[i]
    para j = q + 1 hasta r
        R[j - q - 1] = A[j]
    i = 0
    j = 0
    k = p
    mientras k <= r
        si j >= r - q o (i < q - p + 1 y L[i] <= R[j])
            A[k] = L[i]
            i = i + 1
        sino
            A[k] = R[j]
            j = j + 1
        k = k + 1

ORDENA_MEZCLA2(A[], p, r)
    si p < r
        q = p + Piso((r - p) / 2)
        ORDENA_MEZCLA2(A, p, q)
        ORDENA_MEZCLA2(A, q + 1, r)
        MEZCLA2(A, p, q, r)`,
        expected: { best: "n log n", worst: "n log n" },
        inputs: {
            best: size => [ascending(size), 0, size - 1],
            worst: size => [permutation(size, 31), 0, size - 1]
        },
        sizes: SIZES.linear,
        variables: size => ({ n: size, p: 0, r: size - 1 })
    })
]);

function variant({ variantOf, rewrite, ...entry }) {
    const base = reference({
        id: `${variantOf}--${slug(rewrite)}`,
        name: `${variantOf}: ${rewrite}`,
        family: "variante",
        targetBlock: 0,
        ...entry
    });

    return Object.freeze({ ...base, variantOf, rewrite });
}

function slug(text) {
    return text
        .normalize("NFD")
        .replace(/[̀-ͯ]/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/gu, "-")
        .replace(/^-|-$/gu, "");
}
