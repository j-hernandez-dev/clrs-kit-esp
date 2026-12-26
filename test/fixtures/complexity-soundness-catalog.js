/**
 * Programas pequeños cuyo costo es fácil de afirmar mal, agrupados por la razón.
 *
 * Cada uno llegó a tener una conclusión falsa. `complexity.extremes.test.js`
 * comprueba la que se espera ahora y la contrasta con la ejecución. `?` es «no
 * determinado»: el analizador no sabe demostrar esa cota y lo dice.
 *
 * `input` indica qué recibe `F`: `n`, `nm` (dos números) o `array` (`A` y `x`).
 */

const HASTA = `
HASTA(k)
    s = 0
    para j = 1 hasta k
        s = s + 1
    retornar s
`;

const RECORRER = `
RECORRER(A[])
    s = 0
    para i = 0 hasta Longitud(A) - 1
        s = s + 1
    retornar s
`;

const BUSCAR = `
BUSCAR(A[], x)
    para i = 0 hasta Longitud(A) - 1
        si A[i] == x
            retornar i
    retornar -1
`;

const catalog = {
    "un parámetro que se reasigna no pierde su valor de entrada": [
        ["una copia hecha antes de reducirlo sigue siendo n", "n", "Θ(n log n)", `
F(n)
    c = 0
    m = n
    mientras n > 1
        para j = 1 hasta m
            c = c + 1
        n = Piso(n / 2)
    retornar c`],
        ["después de reducirlo ya no vale n", "n", "Θ(log n)", `
F(n)
    c = 0
    mientras n > 1
        n = Piso(n / 2)
    para j = 1 hasta n
        c = c + 1
    retornar c`],
        ["el límite interno se reduce en cada vuelta", "nm", "?", `
F(n, m)
    c = 0
    para i = 1 hasta n
        para j = 1 hasta m
            c = c + 1
        m = Piso(m / 2)
    retornar c`],
        ["una rama lo eleva al cuadrado", "nm", "?", `
F(n, m)
    c = 0
    si n > 5
        m = m * m
    para i = 1 hasta m
        c = c + 1
    retornar c`],
        ["el algoritmo de Euclides", "nm", "Θ(1) │ Θ(log m)", `
F(n, m)
    mientras m > 0
        t = m
        m = n % m
        n = t
    retornar n`]
    ],
    "dos valores desconocidos no son el mismo": [
        ["la posición encontrada no mide lo mismo que el arreglo", "array", "O(n^2)", `
F(A[], x)
    i = 0
    mientras i < Longitud(A) y A[i] != x
        i = i + 1
    c = 0
    para j = 1 hasta i
        para k = 1 hasta i
            c = c + 1
    retornar c`],
        ["un valor de antes de la rama y otro de después", "array", "?", `
F(A[], x)
    n = Longitud(A)
    i = 0
    si A[0] == x
        i = n
    t = i
    si A[1] == x
        i = n
    c = 0
    para k = t hasta i
        para l = 1 hasta n
            c = c + 1
    retornar c`],
        ["dos momentos del mismo índice", "array", "?", `
F(A[], x)
    n = Longitud(A)
    i = 0
    mientras i < n y A[i] != x
        i = i + 1
    t = i
    mientras i < n
        i = i + 1
    c = 0
    para k = t hasta i
        para l = 1 hasta n
            c = c + 1
    retornar c`],
        ["una variable que se reutiliza en otro ciclo", "n", "?", `
F(n)
    c = 0
    k = 1
    para i = 1 hasta 20
        para j = 1 hasta k
            c = c + 1
        k = k + n
    k = 1
    mientras k < 100
        k = k + 1
    retornar c`],
        ["el acumulador de un ciclo que otro ciclo reutiliza", "n", "?", `
F(n)
    c = 0
    s = 0
    para i = 1 hasta n
        s = s + i
        para j = 1 hasta s
            c = c + 1
    para s = 1 hasta n
        c = c + 1
    retornar c`]
    ],
    "al salir de un ciclo sólo se conoce entre qué valores queda su variable": [
        ["una potencia de dos que pasa de n", "array", "O(n)", `
F(A[], x)
    n = Longitud(A)
    i = 1
    mientras i < n
        i = i * 2
    c = 0
    para k = n hasta i
        c = c + 1
    retornar c`],
        ["de tres en tres", "array", "Θ(n)", `
F(A[], x)
    n = Longitud(A)
    i = 0
    mientras i < n
        i = i + 3
    c = 0
    para k = n + 1 hasta i
        para l = 1 hasta n
            c = c + 1
    retornar c`],
        ["hasta la raíz", "array", "Θ(n)", `
F(A[], x)
    n = Longitud(A)
    i = 1
    mientras i * i < n
        i = i + 1
    c = 0
    para k = 1 hasta i * i
        c = c + 1
    retornar c`]
    ],
    "una variable llamada c no es la constante de costo": [
        ["el parámetro que limita el ciclo", "n", "Θ(c)", `
F(c)
    s = 0
    para i = 1 hasta c
        s = s + 1
    retornar s`],
        ["la medida de una recursión", "n", "Θ(n)", `
F(c)
    si c <= 0
        retornar 0
    retornar F(c - 1) + 1`],
        ["una local que crece con n", "n", "Θ(n^2)", `
F(n)
    c = n * n
    s = 0
    para i = 1 hasta c
        s = s + 1
    retornar s`]
    ],
    "el signo de un orden importa": [
        ["el valor absoluto de una resta", "n", "Θ(n)", `
F(n)
    c = 0
    para i = 1 hasta Absoluto(5 - n)
        c = c + 1
    retornar c`],
        ["un cociente que tiende a menos infinito", "n", "Θ(1) [5 - n != 0]", `
F(n)
    c = 0
    para i = 1 hasta n * n / (5 - n)
        c = c + 1
    retornar c`],
        ["un ciclo externo que no da vueltas", "nm", "Θ(1)", `
F(n, m)
    c = 0
    para i = 1 hasta 5 - m
        para j = 1 hasta n
            c = c + 1
    retornar c`]
    ],
    "un argumento negativo también es un argumento": [
        ["cuenta hacia arriba desde un número negativo", "n", "Θ(n)", `
DESDE(k)
    s = 0
    para j = k hasta 10
        s = s + 1
    retornar s

F(n)
    retornar DESDE(5 - n)`],
        ["el cuadrado de un negativo es grande", "n", "Θ(n^2)", `
CUADRADO(k)
    s = 0
    para j = 1 hasta k * k
        s = s + 1
    retornar s

F(n)
    retornar CUADRADO(5 - n)`],
        ["la recursión que recibe un negativo termina enseguida", "n", "O(n)", `
BAJAR(k)
    si k <= 0
        retornar 0
    retornar BAJAR(k - 1) + 1

F(n)
    retornar BAJAR(5 - n)`],
        ["un argumento constante no crece", "n", "Θ(1)", `
ENTRE(a, b)
    s = 0
    para j = a hasta b
        s = s + 1
    retornar s

F(n)
    retornar ENTRE(0, 7) + ENTRE(n, 0)`]
    ],
    "en una recursión, n puede no ser lo que decrece": [
        ["trabaja n en cada uno de los m niveles", "nm", "Θ(n m)", `
BAJAR(k, n)
    si k <= 0
        retornar 0
    s = 0
    para i = 1 hasta n
        s = s + 1
    retornar BAJAR(k - 1, n) + s

F(n, m)
    retornar BAJAR(m, n)`],
        ["parte la primera medida y trabaja la segunda", "nm", "Θ(m log n)", `
F(n, m)
    si n <= 1
        retornar 0
    s = 0
    para i = 1 hasta m
        s = s + 1
    retornar F(Piso(n / 2), m) + s`],
        ["dos mitades que trabajan la segunda medida", "nm", "Θ(n m)", `
F(n, m)
    si n <= 1
        retornar 0
    s = 0
    para i = 1 hasta m
        s = s + 1
    retornar F(Piso(n / 2), m) + F(Piso(n / 2), m) + s`],
        ["la segunda medida se duplica en cada nivel", "nm", "?", `
F(n, m)
    si n <= 0
        retornar 0
    s = 0
    para i = 1 hasta m
        s = s + 1
    retornar F(n - 1, 2 * m) + s`],
        ["la segunda medida se parte en cada nivel", "nm", "O(n m)", `
F(n, m)
    si n <= 0
        retornar 0
    s = 0
    para i = 1 hasta m
        s = s + 1
    retornar F(n - 1, Piso(m / 2)) + s`]
    ],
    "un arreglo que creció llega más largo a la función": [
        ["la función que lo duplica se llama varias veces", "array", "?", `
DUPLICAR(A[])
    n = Longitud(A)
    para i = 1 hasta n
        Agregar(A, 0)

F(A[], x)
    para i = 1 hasta Logaritmo2(Longitud(A))
        DUPLICAR(A)
    retornar 0`],
        ["se recorre mientras crece", "array", "?", `${RECORRER}
F(A[], x)
    n = Longitud(A)
    para i = 1 hasta n
        Agregar(A, 0)
        RECORRER(A)
    retornar 0`],
        ["la longitud de un arreglo propio no es una medida de la entrada", "n", "Ω(n) │ ?", `
F(n)
    B = []
    para i = 1 hasta n
        Agregar(B, i)
    c = 0
    para i = 0 hasta Longitud(B) - 1
        c = c + 1
    retornar c`]
    ],
    "el mejor y el peor caso de una función dependen de qué recibe": [
        ["el dato buscado se puso al principio", "array", "O(n)", `${BUSCAR}
F(A[], x)
    A[0] = x
    retornar BUSCAR(A, x)`],
        ["busca un elemento que está en el arreglo", "array", "O(n)", `${BUSCAR}
F(A[], x)
    retornar BUSCAR(A, A[0])`],
        ["dos funciones que piden lo contrario", "array", "O(n) │ Θ(n)", `${RECORRER}
IGUAL(A[], x)
    si A[0] == x
        retornar 0
    retornar RECORRER(A)

DISTINTO(A[], x)
    si A[0] != x
        retornar 0
    retornar RECORRER(A)

F(A[], x)
    retornar IGUAL(A, x) + DISTINTO(A, x)`],
        ["la misma función con una bandera y su contraria", "array", "O(n)", `${RECORRER}
SELECTOR(A[], todo)
    si todo
        retornar RECORRER(A)
    retornar 0

F(A[], x)
    retornar SELECTOR(A, x > 0) + SELECTOR(A, x <= 0)`],
        ["una rama propia y el auxiliar piden lo contrario", "array", "O(n) │ Θ(n)", `${RECORRER}
IGUAL(A[], x)
    si A[0] == x
        retornar 0
    retornar RECORRER(A)

F(A[], x)
    c = 0
    si A[0] == x
        c = RECORRER(A)
    retornar c + IGUAL(A, x)`],
        ["los datos pasan sin tocar y el caso se conserva", "array", "Θ(1) │ Θ(n)", `${BUSCAR}
F(A[], x)
    retornar BUSCAR(A, x)`],
        ["la función recorre lo que se le pide", "n", "Θ(n^2)", `${HASTA}
F(n)
    c = 0
    para i = 1 hasta n
        c = c + HASTA(n - i)
    retornar c`]
    ],
    "el mejor caso de una recursión no es el de su peor nivel": [
        ["la inserción recursiva no mueve nada si ya está ordenado", "array", "Θ(n) │ O(n^2)", `
INSERTAR(A[], n)
    si n <= 1
        retornar 0
    INSERTAR(A, n - 1)
    t = A[n - 1]
    i = n - 2
    mientras i >= 0 y A[i] > t
        A[i + 1] = A[i]
        i = i - 1
    A[i + 1] = t
    retornar 0

F(A[], x)
    retornar INSERTAR(A, Longitud(A))`],
        ["busca en cada nivel", "array", "Θ(n) │ Θ(n^2)", `
BUSCAR(A[], x, n)
    si n <= 0
        retornar 0
    c = BUSCAR(A, x, n - 1)
    i = 0
    mientras i < n y A[i] != x
        i = i + 1
    retornar c + i

F(A[], x)
    retornar BUSCAR(A, x, Longitud(A))`],
        ["la segunda llamada es opcional", "nm", "Θ(n) │ Θ(2^n)", `
F(n, m)
    si n <= 0
        retornar 0
    c = F(n - 1, m)
    si m > 0
        c = c + F(n - 1, m)
    retornar c + 1`],
        ["puede salir después de un ciclo", "array", "O(n^2)", `
SUMAR(A[], n)
    si n <= 1
        retornar 0
    s = 0
    para i = 0 hasta n - 1
        s = s + A[i]
    si s == 0
        retornar 0
    retornar SUMAR(A, n - 1)

F(A[], x)
    retornar SUMAR(A, Longitud(A))`],
        ["la selección recursiva cuesta siempre lo mismo", "array", "Θ(n^2)", `
SELECCIONAR(A[], i)
    si i >= Longitud(A) - 1
        retornar 0
    k = i
    para j = i + 1 hasta Longitud(A) - 1
        si A[j] < A[k]
            k = j
    t = A[i]
    A[i] = A[k]
    A[k] = t
    retornar SELECCIONAR(A, i + 1)

F(A[], x)
    retornar SELECCIONAR(A, 0)`]
    ],
    "cada nivel de una recursión puede recibir otra cosa": [
        ["la bandera sólo vale en el primer nivel", "nm", "O(n^2)", `
BAJAR(todo, n)
    si n <= 0
        retornar 0
    s = 0
    si todo
        para i = 1 hasta n
            s = s + 1
    retornar BAJAR(FALSO, n - 1) + s

F(n, m)
    retornar BAJAR(m > 0, n)`],
        ["un parámetro que se parte deja de cumplir la condición", "nm", "O(n^2)", `
F(n, m)
    si n <= 0
        retornar 0
    s = 0
    si m > 5
        para i = 1 hasta n
            s = s + 1
    retornar F(n - 1, Piso(m / 2)) + s`],
        ["la segunda llamada desaparece en el segundo nivel", "nm", "O(2^n)", `
F(n, m)
    si n <= 0
        retornar 0
    s = 0
    si m > 0
        s = F(n - 1, m)
    retornar F(n - 1, 0) + s`],
        ["un parámetro que baja de cero da cada vez más vueltas", "nm", "?", `
F(n, m)
    si n <= 0
        retornar 0
    c = 0
    para i = m hasta 10
        c = c + 1
    retornar F(n - 1, m - 1) + c`],
        ["con cero trabaja en todos los niveles menos el primero", "nm", "O(n^2)", `
F(n, m)
    si n <= 0
        retornar 0
    c = 0
    para i = m hasta 10
        para j = 1 hasta n
            c = c + 1
    retornar F(n - 1, 0) + c`],
        ["quien la llama fija una condición que no se cumple", "n", "O(n^2)", `
BAJAR(k, n)
    si n <= 0
        retornar 0
    s = 0
    si k > 5
        para i = 1 hasta n
            s = s + 1
    retornar BAJAR(k, n - 1) + s

F(n)
    retornar BAJAR(3, n)`],
        ["dos funciones que se turnan y restan", "nm", "?", `
F(n, m)
    si n <= 0
        retornar 0
    c = 0
    para i = m hasta 10
        c = c + 1
    retornar RESTAR(n - 1, m - n) + c

RESTAR(n, m)
    si n <= 0
        retornar 0
    retornar F(n - 1, m)`]
    ]
};

export const complexitySoundnessCatalog = Object.freeze(
    Object.entries(catalog).flatMap(([family, programs]) =>
        programs.map(([name, input, expected, source]) => Object.freeze({
            family, name, input, expected, source: source.trim()
        }))
    )
);
