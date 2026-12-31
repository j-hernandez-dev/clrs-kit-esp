import { ascending, filled, reference, SIZES } from "./complexity-reference-catalog.js";

// Transferencia fuera del catálogo histórico. Cada caso especifica su
// dominio, la razón del orden y las entradas, sin consultar al analizador.
// Los tamaños son positivos. No son pares de variantes ni semillas.
const vector = n => [ascending(n)];
const integer = n => [n];
const grid = n => Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => Number((i + j) % 3 === 0)));
const square = n => [grid(n), n];
const axes = { dimensions: ["n", "m"], variables: n => ({ n, m: n }) };
const pair = (n, m = n) => [ascending(n), ascending(m)];
const table = (n, m = n) => [n, m];

function example(family, id, order, notes, source, input, sizes, domain = {}) {
    const expected = typeof order === "string" ? { best: order, worst: order } : order;
    return reference({
        family, id, name: id, notes, source, expected, sizes,
        ...(typeof input === "function" ? { input } : { inputs: input }), ...domain
    });
}

export const complexityTransferCatalog = Object.freeze([
    example("grafos", "in-degrees", "n^2",
        "Cada vértice recibe la suma de una columna de n celdas.",
        `GRADOS(G[][], n)
    D = []
    para j = 0 hasta n - 1
        D[j] = 0
        para i = 0 hasta n - 1
            D[j] = D[j] + G[i][j]
    retornar D`, square, SIZES.quadratic),
    example("grafos", "closed-walks", "n^3",
        "Cada terna ordenada aporta el producto de sus tres aristas.",
        `PASEOS(G[][], n)
    t = 0
    para i = 0 hasta n - 1
        para j = 0 hasta n - 1
            para k = 0 hasta n - 1
                t = t + G[i][j] * G[j][k] * G[k][i]
    retornar t`, square, SIZES.cubic),
    example("grafos", "reflexive-closure", "n",
        "Se escribe la diagonal de una matriz cuadrada, no las n² celdas.",
        `REFLEXIVA(G[][], n)
    para v = 0 hasta n - 1
        G[v][v] = 1
    retornar G`, square, [16, 32, 64, 128, 256]),
    example("grafos", "undirected-disagreements", "n^2",
        "Se comparan los n(n−1)/2 pares de aristas opuestas.",
        `ASIMETRIAS(G[][], n)
    t = 0
    para i = 0 hasta n - 1
        para j = i + 1 hasta n - 1
            si G[i][j] != G[j][i]
                t = t + 1
    retornar t`, square, SIZES.quadratic),

    example("tablas", "pascal-row", "n^2",
        "La fila i actualiza i entradas en orden inverso. La suma es triangular.",
        `PASCAL(n)
    C = []
    para j = 0 hasta n
        C[j] = 0
    C[0] = 1
    para i = 1 hasta n
        para j = i bajahasta 1
            C[j] = C[j] + C[j - 1]
    retornar C`, integer, [16, 32, 64, 128, 256]),
    example("tablas", "lattice-paths", "n m",
        "La fila móvil se inicializa una vez y se actualizan n por m estados.",
        `CAMINOS(n, m)
    T = []
    para j = 0 hasta m
        T[j] = 1
    para i = 1 hasta n
        para j = 1 hasta m
            T[j] = T[j] + T[j - 1]
    retornar T[m]`, table, SIZES.quadratic, axes),
    example("tablas", "edit-distance", "n m",
        "Dos bordes lineales y n por m mínimos de tres alternativas constantes.",
        `DISTANCIA(A[], B[])
    n = Longitud(A)
    m = Longitud(B)
    D = []
    para i = 0 hasta n
        D[i] = []
        D[i][0] = i
    para j = 1 hasta m
        D[0][j] = j
    para i = 1 hasta n
        para j = 1 hasta m
            c = 1
            si A[i - 1] == B[j - 1]
                c = 0
            D[i][j] = Minimo(Minimo(D[i - 1][j], D[i][j - 1]) + 1, D[i - 1][j - 1] + c)
    retornar D[n][m]`, pair, SIZES.quadratic, axes),
    example("tablas", "path-independent-set", "n",
        "En un camino ponderado sólo se consultan los dos óptimos previos.",
        `INDEPENDIENTE(A[])
    anterior = 0
    actual = 0
    para i = 0 hasta Longitud(A) - 1
        mejor = Maximo(actual, anterior + A[i])
        anterior = actual
        actual = mejor
    retornar actual`, vector, SIZES.linear),

    example("testigos", "first-zero-pair", { best: "1", worst: "n^2" },
        "Dos ceros bastan para salir en el primer par; con unos se prueban todos.",
        `PAR_CERO(A[])
    para i = 0 hasta Longitud(A) - 1
        para j = i + 1 hasta Longitud(A) - 1
            si A[i] + A[j] == 0
                retornar VERDAD
    retornar FALSO`, { best: n => [filled(n, 0)], worst: n => [filled(n, 1)] }, SIZES.quadratic),
    example("testigos", "leftmost-peak", { best: "1", worst: "n" },
        "Un pico en el segundo elemento da salida inmediata; el arreglo creciente no tiene pico interior.",
        `PICO(A[])
    para i = 1 hasta Longitud(A) - 2
        si A[i] > A[i - 1] y A[i] > A[i + 1]
            retornar i
    retornar -1`, { best: n => [[0, 1, ...filled(n - 2, 0)]], worst: vector }, SIZES.linear),
    example("testigos", "filter-positive-rows", { best: "n", worst: "n^2" },
        "El barrido visita n marcas. Una marca positiva añade otra pasada completa.",
        `PRODUCTOS(A[])
    s = 0
    para i = 0 hasta Longitud(A) - 1
        si A[i] > 0
            para j = 0 hasta Longitud(A) - 1
                s = s + A[i] * A[j]
    retornar s`, { best: n => [filled(n, 0)], worst: n => [filled(n, 1)] }, SIZES.quadratic),
    example("testigos", "guarded-reduction", { best: "1", worst: "n" },
        "La bandera falsa omite la suma; la verdadera exige recorrer la entrada.",
        `TOTAL(X[])
    t = 0
    para k = 0 hasta Longitud(X) - 1
        t = t + X[k]
    retornar t
POSITIVA(A[], habilitar)
    retornar habilitar y TOTAL(A) > 0`,
        { best: n => [ascending(n), false], worst: n => [ascending(n), true] }, SIZES.linear),

    example("composición", "two-masses", "n + m",
        "Se leen ambos arreglos completos una sola vez mediante una función auxiliar.",
        `TOTAL(X[])
    t = 0
    para k = 0 hasta Longitud(X) - 1
        t = t + X[k]
    retornar t
BALANCE(A[], B[])
    retornar TOTAL(A) - TOTAL(B)`, pair, SIZES.linear, axes),
    example("composición", "weighted-distances", "n m",
        "Cada uno de los n puntos origina un recorrido de las m referencias.",
        `DISTANCIAS(B[], x)
    t = 0
    para j = 0 hasta Longitud(B) - 1
        t = t + (B[j] - x) ^ 2
    retornar t
ENERGIA(A[], B[])
    s = 0
    para i = 0 hasta Longitud(A) - 1
        s = s + DISTANCIAS(B, A[i])
    retornar s`, pair, SIZES.quadratic, axes),
    example("composición", "fixed-window-copy", "n",
        "La suma de tres muestras vecinas es constante; la ventana avanza n−2 veces.",
        `SUAVIZAR(A[])
    B = []
    para i = 1 hasta Longitud(A) - 2
        B[i - 1] = (A[i - 1] + A[i] + A[i + 1]) / 3
    retornar B`, vector, SIZES.linear),
    example("composición", "alias-centering", "n",
        "El centro se calcula una vez; las escrituras por alias no amplían el arreglo.",
        `TOTAL(X[])
    t = 0
    para k = 0 hasta Longitud(X) - 1
        t = t + X[k]
    retornar t
CENTRAR(A[])
    B = A
    media = TOTAL(A) / Longitud(A)
    para i = 0 hasta Longitud(A) - 1
        B[i] = B[i] - media
    retornar A`, vector, SIZES.linear),

    example("aritmética", "binary-weight", "log n",
        "Se elimina un dígito binario por paso hasta agotar el entero positivo.",
        `PESO_BINARIO(n)
    unos = 0
    mientras n > 0
        unos = unos + n % 2
        n = Piso(n / 2)
    retornar unos`, integer, SIZES.logarithmic),
    example("aritmética", "divisor-totals", "n log n",
        "Cada divisor i visita ⌊n/i⌋ múltiplos; la suma de todos es armónica.",
        `DIVISORES(n)
    t = 0
    para i = 1 hasta n
        j = i
        mientras j <= n
            t = t + 1
            j = j + i
    retornar t`, integer, [64, 128, 256, 512, 1024]),
    example("aritmética", "total-bit-length", "n log n",
        "Σ log i tiene el techo n log n y la mitad superior de los enteros ya lo alcanza.",
        `BITS(n)
    total = 0
    para i = 1 hasta n
        valor = i
        mientras valor > 0
            total = total + 1
            valor = Piso(valor / 2)
    retornar total`, integer, SIZES.linear),
    example("aritmética", "dyadic-products", "log n log m",
        "Los factores crecen por duplicación en ejes independientes y se recorren todos los pares.",
        `ESCALAS(n, m)
    s = 0
    i = 1
    mientras i <= n
        j = 1
        mientras j <= m
            s = s + i * j
            j = j * 2
        i = i * 2
    retornar s`, table, [256, 1024, 4096, 65536], axes),
    example("recursión", "ternary-leaves", "3^n",
        "Tres alternativas por nivel, profundidad n, trabajo constante por hoja.",
        `TERNAS(n)
    si n == 0
        escribir 1
    sino
        para i = 1 hasta 3
            TERNAS(n - 1)`, integer, [4, 5, 6, 7, 8]),
    example("recursión", "ordered-choices", "n!",
        "En profundidad restante j se prueban j opciones; la visita de la hoja es constante.",
        `ORDENES(n)
    si n == 0
        escribir 1
    sino
        para i = 0 hasta n - 1
            ORDENES(n - 1)`, integer, SIZES.factorial),
    example("recursión", "binary-codebook", "n 2^n",
        "Se emiten n posiciones de cada palabra binaria de longitud n, desde k = 0.",
        `PALABRAS(A[], k, n)
    si k == n
        para j = 1 hasta n
            escribir A[j - 1]
    sino
        para bit = 0 hasta 1
            A[k] = bit
            PALABRAS(A, k + 1, n)`, n => [[], 0, n], [5, 7, 9, 11, 13],
        { definitions: { k: "0" }, variables: n => ({ n, k: 0 }) }),
    example("recursión", "recursive-odd-sums", "n^2",
        "Cada prefijo de longitud j aporta una pasada de j iteraciones al desenrollar.",
        `IMPARES(n)
    si n == 0
        retornar 0
    s = IMPARES(n - 1)
    para i = 1 hasta n
        s = s + 2 * i - 1
    retornar s`, integer, SIZES.quadratic)
]);
