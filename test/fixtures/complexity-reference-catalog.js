/**
 * Catálogo de referencia del analizador de complejidad.
 *
 * Cada entrada describe un algoritmo CLRS con su orden ajustado (Θ) conocido
 * para el mejor y el peor caso, y generadores de entradas que realizan esos
 * casos. El catálogo es la métrica del plan de ampliación del analizador:
 * `test/complexity.reference.test.js` lo contrasta con el analizador y con el
 * oráculo empírico, y `test/fixtures/complexity-reference-baseline.json`
 * registra lo que el analizador produce hoy.
 *
 * Campos:
 * - `expected`: órdenes Θ en la notación de `test/support/AsymptoticNotation.js`.
 *   Las bases exponenciales usan el redondeo del analizador (`1.618034^n`).
 * - `inputs`: argumentos nuevos por ejecución. Con dos dimensiones se acepta
 *   tanto un tamaño (diagonal) como dos, en el orden de `dimensions`.
 * - `sizes`: tamaños medidos. Se eligen para que el trabajo constante no oculte
 *   el crecimiento y el presupuesto de pasos alcance.
 * - `variables`: valores de muestra, exclusivos del contraste empírico.
 * - `dimensions`: medidas independientes del dominio matemático.
 * - `definitions`: identidades afines justificadas por el problema; un índice
 *   auxiliar que no se cancele no se considera una dimensión de entrada.
 * - `targetBlock`: bloque del plan que debe llevar la entrada a Θ en ambos
 *   escenarios (0: ya lo logra la línea base).
 * - `knownUnsound`: campo histórico. El contrato de precisión no acepta
 *   excepciones en el catálogo; los controles negativos se prueban aparte.
 */

export const SIZES = Object.freeze({
    constant: Object.freeze([16, 128, 1024]),
    linear: Object.freeze([32, 64, 128, 256, 512, 1024]),
    quadratic: Object.freeze([8, 16, 32, 64, 128]),
    cubic: Object.freeze([8, 16, 32, 64]),
    logarithmicArray: Object.freeze([64, 4096, 262144]),
    logarithmic: Object.freeze([256, 65536, 2 ** 32]),
    doublyLogarithmic: Object.freeze([16, 256, 65536, 2 ** 32]),
    exponential: Object.freeze([6, 8, 10, 12, 14, 16]),
    factorial: Object.freeze([5, 6, 7, 8])
});

const n = size => ({ n: size });

export const complexityReferenceCatalog = Object.freeze([
    // -----------------------------------------------------------------
    // Costo constante
    // -----------------------------------------------------------------
    reference({
        id: "first-and-last",
        name: "primer y último elemento",
        family: "constante",
        source: `
PRIMERO_Y_ULTIMO(A[])
    retornar A[0] + A[Longitud(A) - 1]`,
        expected: { best: "1", worst: "1" },
        input: size => [ascending(size)],
        sizes: SIZES.constant,
        targetBlock: 0
    }),
    reference({
        id: "swap",
        name: "intercambio de dos posiciones",
        family: "constante",
        source: `
INTERCAMBIAR(A[], i, j)
    t = A[i]
    A[i] = A[j]
    A[j] = t`,
        expected: { best: "1", worst: "1" },
        input: size => [ascending(size), 0, size - 1],
        sizes: SIZES.constant,
        targetBlock: 0
    }),

    // -----------------------------------------------------------------
    // Recorridos lineales sin salida temprana
    // -----------------------------------------------------------------
    reference({
        id: "array-sum",
        name: "suma de un arreglo",
        family: "recorrido",
        source: `
SUMA_ARREGLO(A[])
    total = 0
    para i = 0 hasta Longitud(A) - 1
        total = total + A[i]
    retornar total`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "maximum",
        name: "máximo de un arreglo",
        family: "recorrido",
        source: `
MAXIMO(A[])
    m = A[0]
    para i = 1 hasta Longitud(A) - 1
        si A[i] > m
            m = A[i]
    retornar m`,
        expected: { best: "n", worst: "n" },
        inputs: {
            best: size => [descending(size)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "prefix-sums",
        name: "sumas prefijas",
        family: "recorrido",
        source: `
PREFIJOS(A[])
    P = []
    P[0] = A[0]
    para i = 1 hasta Longitud(A) - 1
        P[i] = P[i - 1] + A[i]
    retornar P`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "reverse-in-place",
        name: "invertir un arreglo con dos índices",
        family: "dos punteros",
        source: `
INVERTIR(A[])
    i = 0
    j = Longitud(A) - 1
    mientras i < j
        t = A[i]
        A[i] = A[j]
        A[j] = t
        i = i + 1
        j = j - 1
    retornar A`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "horner",
        name: "evaluación de Horner",
        family: "recorrido",
        source: `
HORNER(C[], x)
    r = 0
    para i = Longitud(C) - 1 bajahasta 0
        r = r * x + C[i]
    retornar r`,
        expected: { best: "n", worst: "n" },
        input: size => [filled(size, 1), 1],
        sizes: SIZES.linear,
        variables: size => ({ n: size, x: 1 }),
        targetBlock: 0
    }),
    reference({
        id: "step-two",
        name: "ciclo con paso dos",
        family: "ciclos",
        source: `
PASO_DOS(n)
    i = 0
    mientras i < n
        i = i + 2
    retornar i`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "countdown",
        name: "cuenta regresiva descendente",
        family: "ciclos",
        source: `
CUENTA_REGRESIVA(n)
    para i = n bajahasta 1
        escribir i`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "iterative-factorial",
        name: "factorial iterativo",
        family: "ciclos",
        source: `
FACTORIAL_ITERATIVO(n)
    f = 1
    para i = 2 hasta n
        f = f * i
    retornar f`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "iterative-fibonacci",
        name: "Fibonacci iterativo",
        family: "ciclos",
        source: `
FIBONACCI_ITERATIVO(n)
    a = 0
    b = 1
    para i = 1 hasta n
        t = a + b
        a = b
        b = t
    retornar a`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "kadane",
        name: "subarreglo máximo de Kadane",
        family: "programación dinámica",
        source: `
KADANE(A[])
    mejor = A[0]
    actual = 0
    para i = 0 hasta Longitud(A) - 1
        actual = actual + A[i]
        si actual > mejor
            mejor = actual
        si actual < 0
            actual = 0
    retornar mejor`,
        expected: { best: "n", worst: "n" },
        input: size => [randomIntegers(size, -5, 5, 11)],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "majority-vote",
        name: "elemento mayoritario de Boyer-Moore",
        family: "recorrido",
        source: `
MAYORITARIO(A[])
    candidato = A[0]
    cuenta = 0
    para i = 0 hasta Longitud(A) - 1
        si cuenta == 0
            candidato = A[i]
            cuenta = 1
        sino si A[i] == candidato
            cuenta = cuenta + 1
        sino
            cuenta = cuenta - 1
    retornar candidato`,
        expected: { best: "n", worst: "n" },
        input: size => [randomIntegers(size, 0, 3, 5)],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "counting",
        name: "conteo de frecuencias",
        family: "ordenamiento lineal",
        source: `
CONTEO(A[], k)
    C = []
    para i = 0 hasta k
        C[i] = 0
    para j = 0 hasta Longitud(A) - 1
        C[A[j]] = C[A[j]] + 1
    retornar C`,
        expected: { best: "n + k", worst: "n + k" },
        dimensions: ["n", "k"],
        input: (n, k = n) => [randomIntegers(n, 0, k, 3), k],
        sizes: SIZES.linear,
        variables: size => ({ n: size, k: size }),
        targetBlock: 0
    }),
    reference({
        id: "two-pointers",
        name: "dos punteros sobre un arreglo ordenado",
        family: "dos punteros",
        source: `
DOS_PUNTEROS(A[], objetivo)
    i = 0
    j = Longitud(A) - 1
    mientras i < j
        si A[i] + A[j] > objetivo
            j = j - 1
        sino
            i = i + 1
    retornar i`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size), size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "merge-two-sorted",
        name: "mezcla de dos arreglos ordenados",
        family: "ordenamiento",
        source: `
MEZCLAR_ORDENADOS(A[], B[])
    C = []
    i = 0
    j = 0
    k = 0
    mientras i < Longitud(A) y j < Longitud(B)
        si A[i] <= B[j]
            C[k] = A[i]
            i = i + 1
        sino
            C[k] = B[j]
            j = j + 1
        k = k + 1
    mientras i < Longitud(A)
        C[k] = A[i]
        i = i + 1
        k = k + 1
    mientras j < Longitud(B)
        C[k] = B[j]
        j = j + 1
        k = k + 1
    retornar C`,
        expected: { best: "n + m", worst: "n + m" },
        dimensions: ["n", "m"],
        input: (n, m = n) => [evens(n), odds(m)],
        sizes: SIZES.linear,
        variables: size => ({ n: size, m: size }),
        targetBlock: 4,
        notes: "La suma de holguras acota el primer ciclo; i + j cuenta sus vueltas y los valores de salida de i y j cierran los restos."
    }),
    reference({
        id: "stairs-dp",
        name: "escaleras con programación dinámica",
        family: "programación dinámica",
        source: `
ESCALERAS(n)
    F = []
    F[0] = 1
    F[1] = 1
    para i = 2 hasta n
        F[i] = F[i - 1] + F[i - 2]
    retornar F[n]`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),

    // -----------------------------------------------------------------
    // Recorridos lineales con salida temprana (mejor caso constante)
    // -----------------------------------------------------------------
    reference({
        id: "linear-search",
        name: "búsqueda lineal con retorno temprano",
        family: "búsqueda",
        source: `
BUSQUEDA_LINEAL(A[], x)
    para i = 0 hasta Longitud(A) - 1
        si A[i] == x
            retornar i
    retornar -1`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size), 0],
            worst: size => [ascending(size), -1]
        },
        sizes: SIZES.linear,
        targetBlock: 3
    }),
    reference({
        id: "sentinel-search",
        name: "búsqueda lineal con guarda compuesta",
        family: "búsqueda",
        source: `
BUSQUEDA_COMPUESTA(A[], x)
    i = 0
    mientras i < Longitud(A) y A[i] != x
        i = i + 1
    retornar i`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size), 0],
            worst: size => [ascending(size), -1]
        },
        sizes: SIZES.linear,
        targetBlock: 3
    }),
    reference({
        id: "palindrome",
        name: "comprobación de palíndromo",
        family: "dos punteros",
        source: `
ES_PALINDROMO(A[])
    i = 0
    j = Longitud(A) - 1
    mientras i < j
        si A[i] != A[j]
            retornar FALSO
        i = i + 1
        j = j - 1
    retornar VERDAD`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [filled(size, 4)]
        },
        sizes: SIZES.linear,
        targetBlock: 3,
        notes: "El mejor caso usa un testigo ordenado y la guarda i < j para afirmar A[i] != A[j]."
    }),
    reference({
        id: "is-sorted",
        name: "comprobación de orden",
        family: "recorrido",
        source: `
ESTA_ORDENADO(A[])
    para i = 1 hasta Longitud(A) - 1
        si A[i - 1] > A[i]
            retornar FALSO
    retornar VERDAD`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [descending(size)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.linear,
        targetBlock: 3,
        notes: "El mejor caso usa el testigo descendente: A[i - 1] > A[i] en la primera vuelta."
    }),

    // -----------------------------------------------------------------
    // Ordenamientos y ciclos cuadráticos
    // -----------------------------------------------------------------
    reference({
        id: "insertion-sort",
        name: "ordenamiento por inserción",
        family: "ordenamiento",
        source: `
INSERCION(A[])
    para j = 1 hasta Longitud(A) - 1
        clave = A[j]
        i = j - 1
        mientras i >= 0 y A[i] > clave
            A[i + 1] = A[i]
            i = i - 1
        A[i + 1] = clave
    retornar A`,
        expected: { best: "n", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic,
        targetBlock: 3,
        notes: "El peor caso usa el testigo descendente y el invariante del prefijo: ∀x ∈ [0, j - 1], origen(A[x]) ≤ j - 1 < origen(clave)."
    }),
    reference({
        id: "selection-sort",
        name: "ordenamiento por selección",
        family: "ordenamiento",
        source: `
SELECCION(A[])
    n = Longitud(A)
    para i = 0 hasta n - 2
        m = i
        para j = i + 1 hasta n - 1
            si A[j] < A[m]
                m = j
        t = A[i]
        A[i] = A[m]
        A[m] = t
    retornar A`,
        expected: { best: "n^2", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic,
        targetBlock: 2
    }),
    reference({
        id: "bubble-sort",
        name: "ordenamiento burbuja",
        family: "ordenamiento",
        source: `
BURBUJA(A[])
    n = Longitud(A)
    para i = 0 hasta n - 2
        para j = 0 hasta n - i - 2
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
        sizes: SIZES.quadratic,
        targetBlock: 2
    }),
    reference({
        id: "bubble-sort-flag",
        name: "ordenamiento burbuja con bandera",
        family: "ordenamiento",
        source: `
BURBUJA_BANDERA(A[])
    n = Longitud(A)
    cambio = VERDAD
    mientras cambio
        cambio = FALSO
        para j = 0 hasta n - 2
            si A[j] > A[j + 1]
                t = A[j]
                A[j] = A[j + 1]
                A[j + 1] = t
                cambio = VERDAD
    retornar A`,
        expected: { best: "n", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic,
        targetBlock: 3,
        notes: "El peor caso requiere acotar el número de pasadas: que cada pasada fije un elemento es un argumento de corrección del ordenamiento, fuera del alcance de las regiones de orígenes."
    }),
    reference({
        id: "triangular-loops",
        name: "ciclos triangulares",
        family: "ciclos",
        source: `
TRIANGULAR(n)
    para i = 1 hasta n
        para j = 1 hasta i
            escribir j`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [size],
        sizes: SIZES.quadratic,
        targetBlock: 0
    }),
    reference({
        id: "inversions-brute-force",
        name: "conteo de inversiones por fuerza bruta",
        family: "ciclos",
        source: `
CONTAR_INVERSIONES(A[])
    c = 0
    n = Longitud(A)
    para i = 0 hasta n - 1
        para j = i + 1 hasta n - 1
            si A[i] > A[j]
                c = c + 1
    retornar c`,
        expected: { best: "n^2", worst: "n^2" },
        inputs: {
            best: size => [ascending(size)],
            worst: size => [descending(size)]
        },
        sizes: SIZES.quadratic,
        targetBlock: 2
    }),
    reference({
        id: "has-duplicates",
        name: "detección de duplicados con retorno temprano",
        family: "búsqueda",
        source: `
HAY_DUPLICADOS(A[])
    n = Longitud(A)
    para i = 0 hasta n - 1
        para j = i + 1 hasta n - 1
            si A[i] == A[j]
                retornar VERDAD
    retornar FALSO`,
        expected: { best: "1", worst: "n^2" },
        inputs: {
            best: size => [filled(size, 3)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.quadratic,
        targetBlock: 3,
        notes: "El mejor caso especializa la primera vuelta del ciclo externo; el peor usa un testigo ascendente con j >= i + 1."
    }),
    reference({
        id: "matrix-sum",
        name: "suma de los elementos de una matriz",
        family: "matrices",
        source: `
SUMA_MATRIZ(M[][], n)
    s = 0
    para i = 0 hasta n - 1
        para j = 0 hasta n - 1
            s = s + M[i][j]
    retornar s`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [squareMatrix(size, (i, j) => i + j), size],
        sizes: SIZES.quadratic,
        targetBlock: 0
    }),
    reference({
        id: "transpose",
        name: "transposición en el lugar",
        family: "matrices",
        source: `
TRANSPONER(M[][], n)
    para i = 0 hasta n - 1
        para j = i + 1 hasta n - 1
            t = M[i][j]
            M[i][j] = M[j][i]
            M[j][i] = t
    retornar M`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [squareMatrix(size, (i, j) => i * size + j), size],
        sizes: SIZES.quadratic,
        targetBlock: 0
    }),
    reference({
        id: "rotate-one-by-one",
        name: "rotación de k posiciones una a una",
        family: "ciclos",
        source: `
ROTAR(A[], k)
    n = Longitud(A)
    para r = 1 hasta k
        t = A[n - 1]
        para i = n - 1 bajahasta 1
            A[i] = A[i - 1]
        A[0] = t
    retornar A`,
        expected: { best: "n k", worst: "n k" },
        dimensions: ["n", "k"],
        input: (n, k = n) => [ascending(n), k],
        sizes: SIZES.quadratic,
        variables: size => ({ n: size, k: size }),
        targetBlock: 0
    }),
    reference({
        id: "maximum-subarray-quadratic",
        name: "subarreglo máximo cuadrático",
        family: "ciclos",
        source: `
SUBARREGLO_CUADRATICO(A[])
    n = Longitud(A)
    mejor = A[0]
    para i = 0 hasta n - 1
        s = 0
        para j = i hasta n - 1
            s = s + A[j]
            si s > mejor
                mejor = s
    retornar mejor`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [randomIntegers(size, -5, 5, 17)],
        sizes: SIZES.quadratic,
        targetBlock: 2
    }),
    reference({
        id: "loop-calling-linear",
        name: "ciclo que llama a un recorrido lineal",
        family: "llamadas",
        source: `
RECORRER(A[])
    para i = 0 hasta Longitud(A) - 1
        escribir A[i]

RECORRER_DOBLE(A[])
    para i = 0 hasta Longitud(A) - 1
        RECORRER(A)`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [ascending(size)],
        sizes: SIZES.quadratic,
        targetBlock: 0
    }),
    reference({
        id: "bfs-adjacency-matrix",
        name: "búsqueda en anchura sobre matriz de adyacencia",
        family: "grafos",
        source: `
BFS(G[][], n, s)
    visitado = []
    para v = 0 hasta n - 1
        visitado[v] = FALSO
    cola = []
    cola[0] = s
    cabeza = 0
    final = 1
    visitado[s] = VERDAD
    mientras cabeza < final
        u = cola[cabeza]
        cabeza = cabeza + 1
        para v = 0 hasta n - 1
            si G[u][v] == 1 y no visitado[v]
                visitado[v] = VERDAD
                cola[final] = v
                final = final + 1
    retornar visitado`,
        expected: { best: "n", worst: "n^2" },
        inputs: {
            best: size => [squareMatrix(size, () => 0), size, 0],
            worst: size => [squareMatrix(size, () => 1), size, 0]
        },
        sizes: SIZES.quadratic,
        variables: size => ({ n: size, s: 0 }),
        targetBlock: 4,
        notes: "Cada incremento marca una casilla nueva. Sin aristas se examina una fila; con la matriz llena la primera fila descubre los demás vértices y se examinan las n filas."
    }),
    reference({
        id: "staircase-search",
        name: "búsqueda en escalera sobre matriz ordenada",
        family: "búsqueda",
        source: `
BUSCAR_ESCALERA(M[][], n, x)
    i = 0
    j = n - 1
    mientras i < n y j >= 0
        si M[i][j] == x
            retornar VERDAD
        si M[i][j] > x
            j = j - 1
        sino
            i = i + 1
    retornar FALSO`,
        expected: { best: "1", worst: "n" },
        inputs: {
            best: size => [squareMatrix(size, (i, j) => i + j), size, size - 1],
            worst: size => [squareMatrix(size, (i, j) => i + j), size, -1]
        },
        sizes: SIZES.quadratic,
        targetBlock: 4
    }),
    reference({
        id: "knapsack-01",
        name: "mochila 0/1 con tabla unidimensional",
        family: "programación dinámica",
        source: `
MOCHILA(P[], V[], W)
    n = Longitud(P)
    T = []
    para w = 0 hasta W
        T[w] = 0
    para i = 0 hasta n - 1
        para w = W bajahasta P[i]
            si T[w - P[i]] + V[i] > T[w]
                T[w] = T[w - P[i]] + V[i]
    retornar T[W]`,
        expected: { best: "n + W", worst: "n W" },
        dimensions: ["n", "W"],
        inputs: {
            best: (n, W = n) => [filled(n, W + 1), filled(n, 1), W],
            worst: (n, W = n) => [filled(n, 1), filled(n, 1), W]
        },
        sizes: SIZES.quadratic,
        variables: size => ({ n: size, W: size }),
        targetBlock: 3,
        notes: "Con P[i] = W + 1 sólo se inicializa la tabla y se leen los pesos. Para el peor caso clásico se requieren pesos no negativos; aquí el código no comprueba esa precondición."
    }),
    reference({
        id: "longest-common-subsequence",
        name: "subsecuencia común más larga",
        family: "programación dinámica",
        source: `
LCS(X[], Y[])
    n = Longitud(X)
    m = Longitud(Y)
    T = []
    para i = 0 hasta n
        T[i] = []
        para j = 0 hasta m
            T[i][j] = 0
    para i = 1 hasta n
        para j = 1 hasta m
            si X[i - 1] == Y[j - 1]
                T[i][j] = T[i - 1][j - 1] + 1
            sino si T[i - 1][j] >= T[i][j - 1]
                T[i][j] = T[i - 1][j]
            sino
                T[i][j] = T[i][j - 1]
    retornar T[n][m]`,
        expected: { best: "n m", worst: "n m" },
        dimensions: ["n", "m"],
        input: (n, m = n) => [ascending(n), descending(m)],
        sizes: SIZES.quadratic,
        variables: size => ({ n: size, m: size }),
        targetBlock: 2
    }),

    // -----------------------------------------------------------------
    // Ciclos cúbicos y n² log n
    // -----------------------------------------------------------------
    reference({
        id: "matrix-multiplication",
        name: "multiplicación de matrices",
        family: "matrices",
        source: `
MULTIPLICAR_MATRICES(A[][], B[][], n)
    C = []
    para i = 0 hasta n - 1
        C[i] = []
        para j = 0 hasta n - 1
            C[i][j] = 0
            para k = 0 hasta n - 1
                C[i][j] = C[i][j] + A[i][k] * B[k][j]
    retornar C`,
        expected: { best: "n^3", worst: "n^3" },
        input: size => [
            squareMatrix(size, (i, j) => i + j),
            squareMatrix(size, (i, j) => i - j),
            size
        ],
        sizes: SIZES.cubic,
        targetBlock: 0
    }),
    reference({
        id: "ordered-triples",
        name: "tríos ordenados i < j < k",
        family: "ciclos",
        source: `
TRIOS(n)
    c = 0
    para i = 1 hasta n
        para j = i + 1 hasta n
            para k = j + 1 hasta n
                c = c + 1
    retornar c`,
        expected: { best: "n^3", worst: "n^3" },
        input: size => [size],
        sizes: Object.freeze([8, 16, 32, 64]),
        targetBlock: 5,
        notes: "Forma cerrada de Faulhaber sobre rangos triangulares: n(n - 1)(n - 2)/6."
    }),
    reference({
        id: "maximum-subarray-cubic",
        name: "subarreglo máximo cúbico",
        family: "ciclos",
        source: `
SUBARREGLO_CUBICO(A[])
    n = Longitud(A)
    mejor = A[0]
    para i = 0 hasta n - 1
        para j = i hasta n - 1
            s = 0
            para k = i hasta j
                s = s + A[k]
            si s > mejor
                mejor = s
    retornar mejor`,
        expected: { best: "n^3", worst: "n^3" },
        input: size => [randomIntegers(size, -5, 5, 23)],
        // El trabajo cuadrático por par (i, j) pesa más que el cúbico en
        // tamaños pequeños; se mide desde 16.
        sizes: Object.freeze([16, 32, 64, 128]),
        targetBlock: 2
    }),
    reference({
        id: "floyd-warshall",
        name: "Floyd-Warshall",
        family: "grafos",
        source: `
FLOYD_WARSHALL(D[][], n)
    para k = 0 hasta n - 1
        para i = 0 hasta n - 1
            para j = 0 hasta n - 1
                si D[i][k] + D[k][j] < D[i][j]
                    D[i][j] = D[i][k] + D[k][j]
    retornar D`,
        expected: { best: "n^3", worst: "n^3" },
        input: size => [
            squareMatrix(size, (i, j) => (i === j ? 0 : ((i * 7 + j * 13) % 29) + 1)),
            size
        ],
        sizes: SIZES.cubic,
        targetBlock: 2
    }),
    reference({
        id: "quadratic-with-logarithmic-inner",
        name: "ciclos cuadráticos con interno logarítmico",
        family: "ciclos",
        source: `
CUADRATICO_LOG(n)
    c = 0
    para i = 1 hasta n
        para j = 1 hasta n
            k = n
            mientras k > 1
                k = Piso(k / 2)
                c = c + 1
    retornar c`,
        expected: { best: "n^2 log n", worst: "n^2 log n" },
        input: size => [size],
        sizes: Object.freeze([8, 16, 32, 64, 128]),
        targetBlock: 8,
        notes: "k = n se toma como valor de entrada del ciclo interno: Θ(n² log n); la condición n > 1 vale a escala."
    }),

    // -----------------------------------------------------------------
    // Ciclos logarítmicos y sublineales
    // -----------------------------------------------------------------
    reference({
        id: "doubling-loop",
        name: "ciclo por duplicación",
        family: "ciclos",
        source: `
DUPLICACION(n)
    i = 1
    c = 0
    mientras i < n
        i = i * 2
        c = c + 1
    retornar c`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "tripling-loop",
        name: "ciclo por triplicación",
        family: "ciclos",
        source: `
TRIPLICACION(n)
    i = 1
    mientras i < n
        i = i * 3
    retornar i`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "halving-to-one",
        name: "división entera hasta uno",
        family: "ciclos",
        source: `
MITADES(n)
    i = n
    mientras i > 1
        i = Piso(i / 2)
    retornar i`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "halving-to-zero",
        name: "división entera hasta cero",
        family: "ciclos",
        source: `
MITADES_HASTA_CERO(n)
    i = n
    mientras i > 0
        i = Piso(i / 2)
    retornar i`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "count-digits",
        name: "conteo de dígitos decimales",
        family: "ciclos",
        source: `
CONTAR_DIGITOS(n)
    c = 0
    mientras n > 0
        n = Piso(n / 10)
        c = c + 1
    retornar c`,
        expected: { best: "log n", worst: "log n" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "binary-search",
        name: "búsqueda binaria iterativa",
        family: "búsqueda",
        source: `
BUSQUEDA_BINARIA(A[], x)
    p = 0
    r = Longitud(A) - 1
    mientras p <= r
        q = Piso((p + r) / 2)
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
        sizes: SIZES.logarithmicArray,
        targetBlock: 8,
        notes: "Función de rango por mitades y testigo sin coincidencia: Θ(1)/Θ(log n); Longitud(A) + 1 > 1 vale a escala."
    }),
    reference({
        id: "lower-bound-search",
        name: "límite inferior por búsqueda binaria",
        family: "búsqueda",
        source: `
LIMITE_INFERIOR(A[], x)
    p = 0
    r = Longitud(A)
    mientras p < r
        q = Piso((p + r) / 2)
        si A[q] < x
            p = q + 1
        sino
            r = q
    retornar p`,
        expected: { best: "log n", worst: "log n" },
        input: size => [ascending(size), size],
        sizes: SIZES.logarithmicArray,
        targetBlock: 8,
        notes: "Toda ejecución reduce el intervalo entre m/2 - 1 y m/2: Θ(log n) en ambos casos; Longitud(A) + 1 > 1 vale a escala."
    }),
    reference({
        id: "iterative-fast-power",
        name: "exponenciación rápida iterativa",
        family: "aritmética",
        source: `
POTENCIA_ITERATIVA(x, n)
    resultado = 1
    mientras n > 0
        si n % 2 == 1
            resultado = resultado * x
        x = x * x
        n = Piso(n / 2)
    retornar resultado`,
        expected: { best: "log n", worst: "log n" },
        input: size => [1, size],
        sizes: SIZES.logarithmic,
        targetBlock: 8
    }),
    reference({
        id: "iterative-sift-down",
        name: "hundimiento iterativo en un montículo",
        family: "montículos",
        source: `
HUNDIR(A[], n)
    i = 0
    mientras 2 * i + 1 < n
        c = 2 * i + 1
        si c + 1 < n y A[c + 1] > A[c]
            c = c + 1
        si A[i] >= A[c]
            retornar i
        t = A[i]
        A[i] = A[c]
        A[c] = t
        i = c
    retornar i`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [descending(size), size],
            worst: size => [rootAtBottom(size), size]
        },
        sizes: SIZES.logarithmicArray,
        targetBlock: 4,
        notes: "i + 1 se duplica hacia n/2: O(log n). La cota inferior del peor caso necesita un testigo que conserve el orden de montículo a través de los intercambios."
    }),
    reference({
        id: "log-squared",
        name: "ciclos logarítmicos anidados",
        family: "ciclos",
        source: `
LOG_CUADRADO(n)
    c = 0
    i = 1
    mientras i < n
        j = 1
        mientras j < n
            j = j * 2
            c = c + 1
        i = i * 2
    retornar c`,
        expected: { best: "(log n)^2", worst: "(log n)^2" },
        input: size => [size],
        sizes: SIZES.logarithmic,
        targetBlock: 8,
        notes: "j = 1 se toma como valor de entrada del ciclo interno: Θ((log n)²); la condición n > 1 vale a escala."
    }),
    reference({
        id: "integer-square-root",
        name: "raíz entera por incrementos",
        family: "ciclos",
        source: `
RAIZ_ENTERA(n)
    i = 0
    mientras i * i < n
        i = i + 1
    retornar i`,
        expected: { best: "n^0.5", worst: "n^0.5" },
        input: size => [size],
        sizes: Object.freeze([256, 4096, 65536, 1048576]),
        targetBlock: 8
    }),
    reference({
        id: "repeated-squaring",
        name: "elevación repetida al cuadrado",
        family: "ciclos",
        source: `
CUADRADOS(n)
    i = 2
    c = 0
    mientras i < n
        i = i ^ 2
        c = c + 1
    retornar c`,
        expected: { best: "log log n", worst: "log log n" },
        input: size => [size],
        sizes: SIZES.doublyLogarithmic,
        targetBlock: 8
    }),

    // -----------------------------------------------------------------
    // Ciclos n log n, sumatorias y trayectorias
    // -----------------------------------------------------------------
    reference({
        id: "linear-times-halving",
        name: "ciclo lineal con interno logarítmico",
        family: "sumatorias",
        source: `
N_LOG_N(A[])
    n = Longitud(A)
    c = 0
    para i = 0 hasta n - 1
        j = n
        mientras j > 1
            j = Piso(j / 2)
            c = c + 1
    retornar c`,
        expected: { best: "n log n", worst: "n log n" },
        input: size => [ascending(size)],
        sizes: SIZES.linear,
        targetBlock: 8,
        notes: "j = n se toma como valor de entrada del ciclo interno: Θ(n log n); la condición n > 1 vale a escala."
    }),
    reference({
        id: "harmonic-sum",
        name: "sumatoria armónica",
        family: "sumatorias",
        source: `
ARMONICA(n)
    c = 0
    para i = 1 hasta n
        para j = 1 hasta n / i
            c = c + 1
    retornar c`,
        expected: { best: "n log n", worst: "n log n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 0
    }),
    reference({
        id: "geometric-outer-linear-inner",
        name: "ciclo geométrico con interno lineal",
        family: "sumatorias",
        source: `
GEOMETRICA(n)
    c = 0
    i = 1
    mientras i < n
        para j = 1 hasta i
            c = c + 1
        i = i * 2
    retornar c`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 8
    }),
    reference({
        id: "two-phase-trajectory",
        name: "trayectoria en dos fases",
        family: "sumatorias",
        source: `
DOS_FASES(n)
    i = 1
    mientras i < n
        i = i * 2
    mientras i > 1
        i = i - 1
    retornar i`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 8
    }),
    reference({
        id: "sieve-of-eratosthenes",
        name: "criba de Eratóstenes",
        family: "sumatorias",
        source: `
CRIBA(n)
    P = []
    para i = 0 hasta n
        P[i] = VERDAD
    para i = 2 hasta n
        si P[i]
            j = i * i
            mientras j <= n
                P[j] = FALSO
                j = j + i
    retornar P`,
        expected: { best: "n log log n", worst: "n log log n" },
        input: size => [size],
        sizes: Object.freeze([64, 256, 1024, 4096]),
        targetBlock: 5,
        notes: "La tabla privada selecciona exactamente los primos; la suma de los múltiplos marcados es Θ(n log log n)."
    }),

    // -----------------------------------------------------------------
    // Algoritmo de Euclides
    // -----------------------------------------------------------------
    reference({
        id: "iterative-gcd",
        name: "máximo común divisor iterativo",
        family: "aritmética",
        source: `
MCD_ITERATIVO(a, b)
    mientras b != 0
        r = a % b
        a = b
        b = r
    retornar a`,
        expected: { best: "1", worst: "log b" },
        inputs: {
            best: size => [2 * size, size],
            worst: size => fibonacciPairUpTo(size)
        },
        sizes: SIZES.logarithmic,
        variables: size => ({ a: 1.618034 * size, b: size }),
        dimensions: ["b"],
        targetBlock: 8,
        notes: "Divisibilidad para el mejor caso y reducción de Euclides con cocientes unitarios para el peor caso."
    }),
    reference({
        id: "recursive-gcd",
        name: "máximo común divisor recursivo",
        family: "aritmética",
        source: `
MCD_RECURSIVO(a, b)
    si b == 0
        retornar a
    retornar MCD_RECURSIVO(b, a % b)`,
        expected: { best: "1", worst: "log b" },
        inputs: {
            best: size => [2 * size, size],
            worst: size => fibonacciPairUpTo(size)
        },
        sizes: SIZES.logarithmic,
        // La notación de una recursión llama n a su medida (aquí, b).
        dimensions: ["b"],
        definitions: { n: "b" },
        variables: size => ({ a: 1.618034 * size, b: size, n: size }),
        targetBlock: 7,
        notes: "Los mismos testigos del algoritmo iterativo; la medida recursiva n coincide con b."
    }),

    // -----------------------------------------------------------------
    // Recursión lineal
    // -----------------------------------------------------------------
    reference({
        id: "recursive-factorial",
        name: "factorial recursivo",
        family: "recursión",
        source: `
FACTORIAL_RECURSIVO(n)
    si n <= 1
        retornar 1
    retornar n * FACTORIAL_RECURSIVO(n - 1)`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "recursive-array-sum",
        name: "suma recursiva por índice",
        family: "recursión",
        source: `
SUMA_RECURSIVA(A[], i)
    si i >= Longitud(A)
        retornar 0
    retornar A[i] + SUMA_RECURSIVA(A, i + 1)`,
        expected: { best: "n", worst: "n" },
        input: size => [ascending(size), 0],
        sizes: SIZES.linear,
        variables: size => ({ n: size, i: 0 }),
        targetBlock: 7,
        notes: "Medida Longitud(A) - i (lo que falta del arreglo): A conserva su longitud y la guarda i >= Longitud(A) es la frontera."
    }),
    reference({
        id: "naive-power",
        name: "potencia recursiva ingenua",
        family: "recursión",
        source: `
POTENCIA_INGENUA(x, n)
    si n == 0
        retornar 1
    retornar x * POTENCIA_INGENUA(x, n - 1)`,
        expected: { best: "n", worst: "n" },
        input: size => [1, size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "decreasing-recursion-linear-work",
        name: "recursión T(n − 1) + n",
        family: "recursión",
        source: `
RECURSION_CUADRATICA(n)
    si n > 0
        para i = 1 hasta n
            escribir i
        RECURSION_CUADRATICA(n - 1)`,
        expected: { best: "n^2", worst: "n^2" },
        input: size => [size],
        sizes: SIZES.quadratic,
        targetBlock: 2
    }),
    reference({
        id: "recursive-binary-search",
        name: "búsqueda binaria recursiva",
        family: "búsqueda",
        source: `
BUSQUEDA_BINARIA_RECURSIVA(A[], x, p, r)
    si p > r
        retornar -1
    q = Piso((p + r) / 2)
    si A[q] == x
        retornar q
    si A[q] < x
        retornar BUSQUEDA_BINARIA_RECURSIVA(A, x, q + 1, r)
    retornar BUSQUEDA_BINARIA_RECURSIVA(A, x, p, q - 1)`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [ascending(size), Math.floor((size - 1) / 2), 0, size - 1],
            worst: size => [ascending(size), size, 0, size - 1]
        },
        sizes: SIZES.logarithmicArray,
        variables: size => ({ n: size, p: 0, r: size - 1 }),
        targetBlock: 7
    }),
    reference({
        id: "recursive-fast-power",
        name: "exponenciación rápida recursiva",
        family: "divide y vencerás",
        source: `
POTENCIA_RAPIDA(x, n)
    si n == 0
        retornar 1
    z = POTENCIA_RAPIDA(x, Piso(n / 2))
    si n % 2 == 0
        retornar z * z
    retornar x * z * z`,
        expected: { best: "log n", worst: "log n" },
        input: size => [1, size],
        sizes: SIZES.logarithmic,
        targetBlock: 7
    }),
    reference({
        id: "recursive-sift-down",
        name: "hundimiento recursivo en un montículo",
        family: "montículos",
        source: `
HUNDIR_RECURSIVO(A[], i, n)
    l = 2 * i + 1
    r = 2 * i + 2
    m = i
    si l < n y A[l] > A[m]
        m = l
    si r < n y A[r] > A[m]
        m = r
    si m != i
        t = A[i]
        A[i] = A[m]
        A[m] = t
        HUNDIR_RECURSIVO(A, m, n)`,
        expected: { best: "1", worst: "log n" },
        inputs: {
            best: size => [descending(size), 0, size],
            worst: size => [rootAtBottom(size), 0, size]
        },
        sizes: SIZES.logarithmicArray,
        variables: size => ({ n: size, i: 0 }),
        targetBlock: 7,
        notes: "Medida de crecimiento (n + 1)/(i + 1): cada camino a la llamada da m ∈ {2i + 1, 2i + 2} con m < n. El peor caso es O(log n); la cota inferior necesita un montículo testigo que sobreviva a los intercambios, como en la versión iterativa."
    }),

    // -----------------------------------------------------------------
    // Divide y vencerás
    // -----------------------------------------------------------------
    reference({
        id: "two-halves-constant",
        name: "recurrencia 2T(n/2) + 1",
        family: "divide y vencerás",
        source: `
DIVIDE(n)
    si n > 1
        retornar DIVIDE(Piso(n / 2)) + DIVIDE(Piso(n / 2))
    retornar 0`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "half-plus-linear",
        name: "recurrencia T(n/2) + n",
        family: "divide y vencerás",
        source: `
MITAD_LINEAL(n)
    si n > 1
        para i = 1 hasta n
            escribir i
        MITAD_LINEAL(Piso(n / 2))`,
        expected: { best: "n", worst: "n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "abstract-merge-sort",
        name: "recurrencia 2T(n/2) + n",
        family: "divide y vencerás",
        source: `
MEZCLA_ABSTRACTA(n)
    si n > 1
        MEZCLA_ABSTRACTA(Piso(n / 2))
        MEZCLA_ABSTRACTA(n - Piso(n / 2))
        para i = 1 hasta n
            escribir i`,
        expected: { best: "n log n", worst: "n log n" },
        input: size => [size],
        sizes: SIZES.linear,
        targetBlock: 2
    }),
    reference({
        id: "merge",
        name: "mezcla de dos mitades ordenadas",
        family: "ordenamiento",
        source: MERGE_SOURCE(),
        functionName: "MEZCLA",
        expected: { best: "n", worst: "n" },
        input: size => [sortedHalves(size), 0, Math.floor((size - 1) / 2), size - 1],
        definitions: { r: "p + n - 1" },
        sizes: SIZES.linear,
        variables: size => ({
            n: size,
            p: 0,
            q: Math.floor((size - 1) / 2),
            r: size - 1
        }),
        targetBlock: 4,
        notes: "Con medidas de segmento el costo es Θ((q - p) + (r - q)); los valores de salida de i y j cierran los ciclos de resto."
    }),
    reference({
        id: "merge-sort",
        name: "ordenamiento por mezcla",
        family: "ordenamiento",
        source: `${MERGE_SOURCE()}

ORDENA_MEZCLA(A[], p, r)
    si p < r
        q = Piso((p + r) / 2)
        ORDENA_MEZCLA(A, p, q)
        ORDENA_MEZCLA(A, q + 1, r)
        MEZCLA(A, p, q, r)`,
        expected: { best: "n log n", worst: "n log n" },
        inputs: {
            best: size => [ascending(size), 0, size - 1],
            worst: size => [permutation(size, 31), 0, size - 1]
        },
        sizes: SIZES.linear,
        variables: size => ({ n: size, p: 0, r: size - 1 }),
        targetBlock: 4,
        notes: "Depende de MEZCLA."
    }),
    reference({
        id: "partition",
        name: "partición de Lomuto",
        family: "ordenamiento",
        source: PARTITION_SOURCE(),
        definitions: { r: "p + n - 1" },
        expected: { best: "n", worst: "n" },
        inputs: {
            best: size => [descending(size), 0, size - 1],
            worst: size => [ascending(size), 0, size - 1]
        },
        sizes: SIZES.linear,
        variables: size => ({ n: size, p: 0, r: size - 1 }),
        targetBlock: 4
    }),
    reference({
        id: "quicksort",
        name: "ordenamiento rápido",
        family: "ordenamiento",
        source: `${PARTITION_SOURCE()}

QUICKSORT(A[], p, r)
    si p < r
        q = PARTICION(A, p, r)
        QUICKSORT(A, p, q - 1)
        QUICKSORT(A, q + 1, r)`,
        expected: { best: "n log n", worst: "n^2" },
        inputs: {
            // Una permutación pseudoaleatoria fija tiene, como el mejor caso,
            // orden n log n; basta para validar el orden esperado.
            best: size => [permutation(size, 97), 0, size - 1],
            worst: size => [ascending(size), 0, size - 1]
        },
        sizes: Object.freeze([16, 32, 64, 128, 256]),
        variables: size => ({ n: size, p: 0, r: size - 1 }),
        targetBlock: 7,
        notes: "El mejor caso se mide con una permutación pseudoaleatoria fija. Con el rango [p, r] de PARTICION, la partición variable da O(n²) para toda ejecución y Ω(n log n) para toda ejecución; afirmar Θ exige demostrar que existen pivotes extremos y equilibrados."
    }),
    reference({
        id: "karatsuba-shape",
        name: "recurrencia 3T(n/2) + n",
        family: "divide y vencerás",
        source: `
KARATSUBA_ABSTRACTO(n)
    si n > 1
        KARATSUBA_ABSTRACTO(Piso(n / 2))
        KARATSUBA_ABSTRACTO(Piso(n / 2))
        KARATSUBA_ABSTRACTO(Piso(n / 2))
        para i = 1 hasta n
            escribir i`,
        expected: { best: "n^1.584963", worst: "n^1.584963" },
        input: size => [size],
        sizes: Object.freeze([8, 16, 32, 64, 128, 256]),
        targetBlock: 2
    }),
    reference({
        id: "strassen-shape",
        name: "recurrencia 7T(n/2) + n²",
        family: "divide y vencerás",
        source: `
STRASSEN_ABSTRACTO(n)
    si n > 1
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        STRASSEN_ABSTRACTO(Piso(n / 2))
        para i = 1 hasta n
            para j = 1 hasta n
                escribir j`,
        expected: { best: "n^2.807355", worst: "n^2.807355" },
        input: size => [size],
        sizes: Object.freeze([4, 8, 16, 32, 64]),
        targetBlock: 2
    }),
    reference({
        id: "integer-square-root-recursion",
        name: "recurrencia T(⌊√n⌋) + 1",
        family: "recursión",
        source: `
RAIZ_RECURSIVA(n)
    si n > 1
        retornar RAIZ_RECURSIVA(Piso(RaizCuadrada(n))) + 1
    retornar 0`,
        expected: { best: "log log n", worst: "log log n" },
        input: size => [size],
        sizes: SIZES.doublyLogarithmic,
        targetBlock: 8
    }),
    reference({
        id: "heapsort",
        name: "ordenamiento por montículos",
        family: "montículos",
        source: `
HUNDIR_EN(A[], i, n)
    mientras 2 * i + 1 < n
        c = 2 * i + 1
        si c + 1 < n y A[c + 1] > A[c]
            c = c + 1
        si A[i] >= A[c]
            retornar i
        t = A[i]
        A[i] = A[c]
        A[c] = t
        i = c
    retornar i

HEAPSORT(A[])
    n = Longitud(A)
    para i = Piso(n / 2) - 1 bajahasta 0
        HUNDIR_EN(A, i, n)
    para fin = n - 1 bajahasta 1
        t = A[0]
        A[0] = A[fin]
        A[fin] = t
        HUNDIR_EN(A, 0, fin)
    retornar A`,
        expected: { best: "n", worst: "n log n" },
        inputs: {
            best: size => [filled(size, 5)],
            worst: size => [ascending(size)]
        },
        sizes: SIZES.linear,
        targetBlock: 5,
        notes: "Σ log(n/(i + 1)) se acota con O(n log n) y Σ log fin es Θ(n log n): O(n log n). La cota inferior del peor caso necesita un testigo que conserve el orden de montículo."
    }),

    // -----------------------------------------------------------------
    // Recursión exponencial y factorial
    // -----------------------------------------------------------------
    reference({
        id: "recursive-fibonacci",
        name: "Fibonacci recursivo",
        family: "recursión",
        source: `
FIBONACCI(n)
    si n <= 1
        retornar n
    retornar FIBONACCI(n - 1) + FIBONACCI(n - 2)`,
        expected: { best: "1.618034^n", worst: "1.618034^n" },
        input: size => [size],
        sizes: SIZES.exponential,
        targetBlock: 2
    }),
    reference({
        id: "towers-of-hanoi",
        name: "torres de Hanói",
        family: "recursión",
        source: `
HANOI(n, a, b, c)
    si n > 0
        HANOI(n - 1, a, c, b)
        escribir a
        HANOI(n - 1, c, b, a)`,
        expected: { best: "2^n", worst: "2^n" },
        input: size => [size, 1, 2, 3],
        sizes: SIZES.exponential,
        targetBlock: 2
    }),
    reference({
        id: "subset-enumeration",
        name: "enumeración de subconjuntos",
        family: "recursión",
        source: `
SUBCONJUNTOS(n)
    si n == 0
        retornar 1
    retornar SUBCONJUNTOS(n - 1) + SUBCONJUNTOS(n - 1)`,
        expected: { best: "2^n", worst: "2^n" },
        input: size => [size],
        sizes: SIZES.exponential,
        targetBlock: 2
    }),
    reference({
        id: "permutations",
        name: "generación de permutaciones",
        family: "recursión",
        source: `
PERMUTACIONES(A[], k, n)
    si k == n
        para i = 0 hasta n - 1
            escribir A[i]
    sino
        para i = k hasta n - 1
            t = A[k]
            A[k] = A[i]
            A[i] = t
            PERMUTACIONES(A, k + 1, n)
            t = A[k]
            A[k] = A[i]
            A[i] = t`,
        expected: { best: "n n!", worst: "n n!" },
        input: size => [ascending(size), 0, size],
        sizes: SIZES.factorial,
        // El generador inicia siempre en k = 0; la fórmula general depende de n - k.
        definitions: { k: "0" },
        variables: size => ({ n: size, k: 0 }),
        targetBlock: 7,
        notes: "Cada nivel elige una posición pendiente. Hay (n - k)! hojas de coste Θ(n) cada una."
    })
]);

// ---------------------------------------------------------------------------
// Fuentes compartidas
// ---------------------------------------------------------------------------

function MERGE_SOURCE() {
    return `
MEZCLA(A[], p, q, r)
    L = []
    R = []
    n1 = q - p + 1
    n2 = r - q
    para i = 0 hasta n1 - 1
        L[i] = A[p + i]
    para j = 0 hasta n2 - 1
        R[j] = A[q + j + 1]
    i = 0
    j = 0
    k = p
    mientras i < n1 y j < n2
        si L[i] <= R[j]
            A[k] = L[i]
            i = i + 1
        sino
            A[k] = R[j]
            j = j + 1
        k = k + 1
    mientras i < n1
        A[k] = L[i]
        i = i + 1
        k = k + 1
    mientras j < n2
        A[k] = R[j]
        j = j + 1
        k = k + 1`;
}

function PARTITION_SOURCE() {
    return `
PARTICION(A[], p, r)
    x = A[r]
    i = p - 1
    para j = p hasta r - 1
        si A[j] <= x
            i = i + 1
            t = A[i]
            A[i] = A[j]
            A[j] = t
    t = A[i + 1]
    A[i + 1] = A[r]
    A[r] = t
    retornar i + 1`;
}

// ---------------------------------------------------------------------------
// Construcción de entradas
// ---------------------------------------------------------------------------

export function reference({
    id,
    name,
    family,
    source,
    functionName = null,
    expected,
    input = null,
    inputs = null,
    sizes,
    variables = n,
    dimensions = ["n"],
    definitions = {},
    targetBlock,
    knownUnsound = null,
    notes = null
}) {
    const program = String(source).replace(/^\s*\n/u, "").trimEnd();
    const resolvedInputs = inputs ?? { best: input, worst: input };

    return Object.freeze({
        id,
        name,
        family,
        source: program,
        functionName: functionName ?? lastDeclaredFunction(program),
        expected: Object.freeze({ ...expected }),
        inputs: Object.freeze({ ...resolvedInputs }),
        sizes: Object.freeze([...sizes]),
        variables,
        domain: Object.freeze({
            dimensions: Object.freeze([...dimensions]),
            definitions: Object.freeze({ ...definitions })
        }),
        targetBlock,
        knownUnsound:
            knownUnsound == null
                ? null
                : Object.freeze({
                    ...knownUnsound,
                    scenarios: Object.freeze([...knownUnsound.scenarios])
                }),
        notes
    });
}

function lastDeclaredFunction(source) {
    return source
        .split(/\r?\n/u)
        .reverse()
        .map(line => /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/u.exec(line))
        .find(Boolean)?.[1] ?? null;
}

export function ascending(size) {
    return Array.from({ length: size }, (_, index) => index);
}

export function descending(size) {
    return Array.from({ length: size }, (_, index) => size - index);
}

export function filled(size, value) {
    return Array.from({ length: size }, () => value);
}

function evens(size) {
    return Array.from({ length: size }, (_, index) => 2 * index);
}

function odds(size) {
    return Array.from({ length: size }, (_, index) => 2 * index + 1);
}

/** Dos mitades ordenadas que se intercalan por completo al mezclarse. */
function sortedHalves(size) {
    const middle = Math.floor((size - 1) / 2) + 1;

    return [
        ...Array.from({ length: middle }, (_, index) => 2 * index),
        ...Array.from({ length: size - middle }, (_, index) => 2 * index + 1)
    ];
}

/** Montículo máximo cuya raíz es el menor valor: desciende hasta una hoja. */
function rootAtBottom(size) {
    return [0, ...Array.from({ length: size - 1 }, (_, index) => size - 1 - index)];
}

export function squareMatrix(size, cell) {
    return Array.from({ length: size }, (_, row) =>
        Array.from({ length: size }, (_, column) => cell(row, column))
    );
}

/** Generador congruencial determinista: las entradas no dependen de Math.random. */
function pseudoRandom(seed) {
    let state = seed >>> 0;

    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

        return state / 2 ** 32;
    };
}

export function permutation(size, seed) {
    const values = ascending(size);
    const random = pseudoRandom(seed);

    for (let index = size - 1; index > 0; index -= 1) {
        const other = Math.floor(random() * (index + 1));

        [values[index], values[other]] = [values[other], values[index]];
    }

    return values;
}

function randomIntegers(size, low, high, seed) {
    const random = pseudoRandom(seed);

    return Array.from({ length: size }, () =>
        low + Math.floor(random() * (high - low + 1))
    );
}

/** Par de Fibonacci consecutivos (F(k+1), F(k)) con F(k) <= limit. */
function fibonacciPairUpTo(limit) {
    let smaller = 1;
    let larger = 2;

    while (smaller + larger <= limit) {
        [smaller, larger] = [larger, smaller + larger];
    }

    return [smaller + larger, larger];
}
