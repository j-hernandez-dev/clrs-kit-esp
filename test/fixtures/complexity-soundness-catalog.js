/**
 * Programas pequeños cuyo costo es fácil de afirmar mal, agrupados por la razón.
 *
 * Cada uno llegó a tener una conclusión falsa. `complexity.extremes.test.js`
 * comprueba la que se espera ahora y la contrasta con la ejecución. `?` es «no
 * determinado»: el analizador no sabe demostrar esa cota y lo dice.
 *
 * `input` indica qué recibe `F`: `n`, `nm` (dos números), `array` (`A` y `x`) o `matrix` (`M`, sus columnas y `x`).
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
    "lo que da una función puede cambiar de una llamada a otra": [
        ["el mayor antes y después de escribir en el arreglo", "array", "?", `
F(A[], x)
    c = 0
    a = Maximo(A[0], 0)
    A[0] = A[0] + Longitud(A)
    b = Maximo(A[0], 0)
    para i = a hasta b
        para j = 1 hasta Longitud(A)
            c = c + 1
    retornar c`],
        ["lo mismo con una función del programa", "array", "?", `
TOTAL(A[])
    s = 0
    para i = 0 hasta Longitud(A) - 1
        s = s + A[i]
    retornar s

F(A[], x)
    c = 0
    a = TOTAL(A)
    A[0] = A[0] + Longitud(A)
    b = TOTAL(A)
    para i = a hasta b
        para j = 1 hasta Longitud(A)
            c = c + 1
    retornar c`]
    ],
    "un arreglo puede tener varios nombres": [
        ["se llena con uno y se busca con otro", "array", "O(n^2)", `
F(A[], x)
    q = A
    para i = 0 hasta Longitud(A) - 1
        q[i] = x + 1
    para i = 0 hasta Longitud(A) - 1
        para j = 0 hasta Longitud(A) - 1
            si A[j] == x
                retornar i
    retornar -1`],
        ["se llega a él por una posición de otro", "array", "O(n^2)", `
F(A[], x)
    B = [A]
    para i = 0 hasta Longitud(A) - 1
        B[0][i] = x + 1
    para i = 0 hasta Longitud(A) - 1
        para j = 0 hasta Longitud(A) - 1
            si A[j] == x
                retornar i
    retornar -1`],
        ["lo llena una función que recibe el otro nombre", "array", "O(n^2)", `
LLENAR(X[], v)
    para i = 0 hasta Longitud(X) - 1
        X[i] = v
    retornar 0

F(A[], x)
    q = A
    LLENAR(q, x + 1)
    para i = 0 hasta Longitud(A) - 1
        para j = 0 hasta Longitud(A) - 1
            si A[j] == x
                retornar i
    retornar -1`],
        // El lenguaje no comprueba los corchetes que se declaran.
        ["es la fila de una matriz que se declaró con un solo corchete", "matrix", "O(n^2)", `
F(M[], n, x)
    q = M[0]
    para i = 0 hasta n - 1
        q[i] = x + 1
    para i = 1 hasta n
        para j = 0 hasta n - 1
            si M[0][j] == x
                retornar i
    retornar -1`],
        ["la fila la da una función", "matrix", "O(n^2)", `
FILA(P[])
    retornar P[0]

F(M[][], n, x)
    q = FILA(M)
    para i = 0 hasta n - 1
        q[i] = x + 1
    para i = 1 hasta n
        para j = 0 hasta n - 1
            si M[0][j] == x
                retornar i
    retornar -1`],
        ["la matriz se pasa a otra función después de cambiar una fila", "matrix", "O(n^2)", `
BUSCAR(P[][], n, x)
    para i = 1 hasta n
        para j = 0 hasta n - 1
            si P[0][j] == x
                retornar i
    retornar -1

F(M[][], n, x)
    q = M[0]
    para i = 0 hasta n - 1
        q[i] = x + 1
    retornar BUSCAR(M, n, x)`]
    ],
    "lo que se calcula dentro de un índice también tiene efectos": [
        ["una llamada que alarga el arreglo", "array", "O(n)", `
CRECER(X[])
    Agregar(X, 1)
    retornar 0

F(A[], x)
    c = 0
    n = Longitud(A)
    B = [0]
    B[CRECER(A)] = 0
    si Longitud(A) == n
        retornar c
    para i = 1 hasta n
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
    ],
    "un valor que cambia de una vuelta a otra no es una medida": [
        ["una variable que baja de cero da cada vez más vueltas", "nm", "Ω(m) │ ?", `
F(n, m)
    c = 0
    para i = 1 hasta m
        para j = n hasta 10
            c = c + 1
        n = n - 1
    retornar c`],
        ["también en la función que la recibe", "nm", "Ω(m) │ ?", `
DESDE(k)
    s = 0
    para j = k hasta 10
        s = s + 1
    retornar s

F(n, m)
    c = 0
    para i = 1 hasta m
        c = c + DESDE(2 * n)
        n = n - 1
    retornar c`],
        ["un contador que puede quedarse en cero no ahorra trabajo", "array", "Ω(n) │ ?", `
F(A[], x)
    c = 0
    t = 0
    para i = 0 hasta Longitud(A) - 1
        para j = t hasta 10
            para k = 1 hasta Longitud(A)
                c = c + 1
        si A[i] == x
            t = t + 1
    retornar c`],
        ["ni lo garantiza dentro de un mínimo", "array", "O(n^2)", `
F(A[], x)
    c = 0
    t = 0
    para i = 0 hasta Longitud(A) - 1
        para j = 1 hasta Minimo(t, 5)
            para k = 1 hasta Longitud(A)
                c = c + 1
        si A[i] == x
            t = t + 1
    retornar c`]
    ],
    "una recursión llamada en un ciclo cuesta distinto en cada vuelta": [
        ["al duplicar, la suma vale lo que la última vuelta", "nm", "Θ(n m)", `${HASTA}
BAJAR(k, t)
    si k <= 0
        retornar 0
    retornar BAJAR(k - 1, t) + HASTA(t)

F(n, m)
    c = 0
    w = 1
    mientras w < n
        c = c + BAJAR(m, w)
        w = w * 2
    retornar c`],
        ["y con una exponencial también al avanzar de uno en uno", "n", "?", `
SUBCONJUNTOS(k)
    si k <= 0
        retornar 1
    retornar SUBCONJUNTOS(k - 1) + SUBCONJUNTOS(k - 1)

F(n)
    c = 0
    para i = 1 hasta Piso(n / 20)
        c = c + SUBCONJUNTOS(i)
    retornar c`]
    ],
    "las primeras vueltas también cuentan": [
        ["un ciclo de i a 5 trabaja al principio", "nm", "O(n m)", `
F(n, m)
    c = 0
    para i = 1 hasta n
        para j = i hasta 5
            para k = 1 hasta m
                c = c + 1
    retornar c`],
        ["aunque el trabajo sea lo que más cuesta", "n", "O(n^4)", `
F(n)
    c = 0
    para i = n bajahasta 1
        para j = 1 hasta 5 - i
            para k = 1 hasta n * n
                c = c + 1
    retornar c`],
        ["una función que recibe el índice", "nm", "O(n m)", `
POCAS(i, m)
    s = 0
    para j = 1 hasta 5 - i
        para k = 1 hasta m
            s = s + 1
    retornar s

F(n, m)
    c = 0
    para i = 1 hasta n
        c = c + POCAS(i, m)
    retornar c`],
        ["una recursión que recibe el índice", "nm", "O(n^2 m)", `
NIVELES(k, i, m)
    si k <= 0
        retornar 0
    s = 0
    para j = i hasta 5
        para h = 1 hasta m
            s = s + 1
    retornar NIVELES(k - 1, i, m) + s

F(n, m)
    c = 0
    para i = 1 hasta n
        c = c + NIVELES(n, i, m)
    retornar c`],
        ["si dentro el trabajo es constante, no cambian el orden", "n", "Θ(n)", `
F(n)
    c = 0
    para i = 1 hasta n
        para j = i hasta 5
            c = c + 1
    retornar c`]
    ],
    "el caso base cuesta en cada final de la recursión": [
        ["con dos llamadas hay tantos como hojas", "nm", "Θ(n m)", `${HASTA}
DIVIDIR(k, m)
    si k <= 1
        retornar HASTA(m)
    retornar DIVIDIR(Piso(k / 2), m) + DIVIDIR(Piso(k / 2), m)

F(n, m)
    retornar DIVIDIR(n, m)`],
        ["con una hay uno solo", "nm", "Θ(log n + m)", `${HASTA}
DIVIDIR(k, m)
    si k <= 1
        retornar HASTA(m)
    retornar DIVIDIR(Piso(k / 2), m) + 1

F(n, m)
    retornar DIVIDIR(n, m)`],
        ["ahí la medida ya es pequeña", "n", "Θ(log n)", `${HASTA}
F(n)
    si n <= 1
        retornar HASTA(n * n)
    retornar F(Piso(n / 2)) + 1`],
        ["recibe el parámetro que creció por el camino", "nm", "?", `${HASTA}
DOBLAR(k, m)
    si k <= 0
        retornar HASTA(m)
    retornar DOBLAR(k - 1, 2 * m) + 1

F(n, m)
    retornar DOBLAR(Piso(n / 60), m)`],
        ["cuál se alcanza puede depender de la paridad", "nm", "O(n + m)", `${HASTA}
PAR(k, m)
    si k <= 0
        retornar HASTA(m)
    retornar IMPAR(k - 1, m) + 1

IMPAR(k, m)
    si k <= 0
        retornar 0
    retornar PAR(k - 1, m) + 1

F(n, m)
    retornar PAR(n, m)`]
    ],
    "los últimos niveles pueden tomar otras ramas": [
        ["una rama que sólo se toma en uno", "nm", "O(n + m) │ O(n m)", `
BAJAR(k, m)
    si k <= 0
        retornar 0
    s = 0
    si k == 1
        para h = 1 hasta m
            s = s + 1
    retornar BAJAR(k - 1, m) + s

F(n, m)
    retornar BAJAR(n, m)`],
        ["escrita de otra manera", "nm", "O(n + m) │ O(n m)", `
BAJAR(k, m)
    si k <= 0
        retornar 0
    s = 0
    t = k
    si no (t > 4) y m > 0
        para h = 1 hasta m
            s = s + 1
    retornar BAJAR(k - 1, m) + s

F(n, m)
    retornar BAJAR(n, m)`],
        ["un ciclo de k a 5", "nm", "O(n + m)", `
BAJAR(k, m)
    si k <= 0
        retornar 0
    s = 0
    para j = k hasta 5
        para h = 1 hasta m
            s = s + 1
    retornar BAJAR(k - 1, m) + s

F(n, m)
    retornar BAJAR(n, m)`],
        ["dentro de una función auxiliar", "nm", "O(n m)", `
AL_FINAL(k, m)
    s = 0
    si k < 5
        para h = 1 hasta m
            s = s + 1
    retornar s

BAJAR(k, m)
    si k <= 0
        retornar 0
    retornar BAJAR(k - 1, m) + AL_FINAL(k, m)

F(n, m)
    retornar BAJAR(n, m)`],
        ["dos funciones que se turnan", "nm", "? │ O(n m)", `
PAR(k, m)
    si k <= 0
        retornar 0
    s = 0
    si k < 5
        para h = 1 hasta m
            s = s + 1
    retornar IMPAR(k - 1, m) + s

IMPAR(k, m)
    si k <= 0
        retornar 0
    retornar PAR(k - 1, m) + 1

F(n, m)
    retornar PAR(n, m)`]
    ],
    "lo que cuesta al menos una recursión no es su mejor caso conocido": [
        ["un auxiliar puede ahorrarse el trabajo", "array", "O(n^2)", `
SI_HACE_FALTA(A[], m)
    si A[0] * A[1] == 35
        retornar 0
    s = 0
    para j = 1 hasta m
        s = s + 1
    retornar s

NIVELES(A[], k, m)
    si k <= 0
        retornar 0
    retornar NIVELES(A, k - 1, m) + SI_HACE_FALTA(A, m)

F(A[], x)
    retornar NIVELES(A, Longitud(A), Longitud(A))`]
    ],
    "un argumento no siempre es grande ni deja sitio a los ciclos": [
        ["de un elemento del arreglo no se sabe nada", "array", "?", `
G(a, b)
    s = 0
    para j = a hasta 5
        para h = 1 hasta b
            s = s + 1
    retornar s

F(A[], x)
    retornar G(A[0], Longitud(A))`],
        ["ni aunque otra llamada le pase el índice", "array", "Ω(n) │ ?", `
G(a, b)
    s = 0
    para j = a hasta 5
        para h = 1 hasta b
            s = s + 1
    retornar s

F(A[], x)
    c = 0
    para i = 1 hasta Longitud(A)
        c = c + G(i, 3)
    retornar c + G(A[0], Longitud(A))`],
        ["un mínimo con una constante no crece", "nm", "O(m)", `
G(a, b)
    s = 0
    para j = a hasta 5
        para h = 1 hasta b
            s = s + 1
    retornar s

F(n, m)
    retornar G(Minimo(n, 4), m)`],
        ["una constante también dentro de la rama que elige", "n", "O(n)", `
G(a, b)
    s = 0
    si a < 5
        para j = 1 hasta 5 - a
            para h = 1 hasta b
                s = s + 1
    retornar s

F(n)
    retornar G(3, n)`],
        ["una condición que el índice cumple una vez", "nm", "O(n m + n^2)", `
G(a, b)
    s = 0
    si a == 1
        para j = a hasta b
            s = s + 1
    retornar s

F(n, m)
    c = 0
    para i = 1 hasta n
        c = c + G(n - i, m)
    retornar c`],
        ["una condición que un argumento negativo no cumple", "nm", "O(n + m)", `
G(a, b)
    s = 0
    si a > 5
        para j = a hasta b
            s = s + 1
    retornar s

F(n, m)
    retornar G(5 - n, Maximo(n, m))`],
        ["con dos iguales, de a - b no queda nada", "nm", "Θ(n)", `
G(a, b)
    s = 0
    para j = 1 hasta a
        para h = 1 hasta a - b
            s = s + 1
    retornar s

F(n, m)
    retornar G(n, n)`],
        ["un segmento negativo está vacío, también dos veces", "nm", "Θ(1)", `
G(a, b)
    s = 0
    para j = a hasta b
        para h = a hasta b
            s = s + 1
    retornar s

F(n, m)
    retornar G(n + m, m)`]
    ]
};

export const complexitySoundnessCatalog = Object.freeze(
    Object.entries(catalog).flatMap(([family, programs]) =>
        programs.map(([name, input, expected, source]) => Object.freeze({
            family, name, input, expected, source: source.trim()
        }))
    )
);
