---
name: "Lenguaje CLRS Español"
description: "Sintaxis, semántica y bibliotecas públicas de CLRS Kit Español."
applyTo: "**/*.clrs"
---

# Especificación de CLRS para asistentes de IA

## Identidad de CLRS

CLRS es el lenguaje educativo en español implementado por CLRS Kit Español.
Cuando trabajes con un archivo `.clrs`, conserva CLRS: no lo conviertas a
JavaScript, Python, C#, Java, Pascal ni a otro pseudocódigo, salvo que el
usuario lo solicite expresamente. La sintaxis descrita aquí es normativa para
la asistencia de IA y procede de la implementación y las pruebas de CLRS Kit.

## Reglas fundamentales

- Cada instrucción ocupa su propia línea, sin punto y coma. Nunca escribas dos
  en la misma línea. Una expresión larga sólo sigue en otra línea entre
  paréntesis o corchetes.
- Los bloques se delimitan mediante sangría, normalmente cuatro espacios. No
  se escriben palabras de cierre.
- Una línea puede contener un comentario iniciado por `//`.
- Un comentario de bloque va entre `/*` y `*/` y puede ocupar varias líneas,
  sin asteriscos al principio de cada una. No se anida: termina en el primer `*/`. Sus líneas interiores no afectan la
  sangría. No escribas código después del `*/` que cierra un comentario de
  varias líneas; continúa en la línea siguiente.
- Los identificadores comienzan con una letra ASCII o `_` y continúan con
  letras ASCII, dígitos o `_`. Los nombres distinguen mayúsculas de minúsculas.
- Las palabras de control y E/S son minúsculas: `si`, `sino`, `mientras`,
  `para`, `hasta`, `bajahasta`, `paso`, `retornar`, `leer`, `escribir`,
  `incluir`, `y`, `o`, `no`. Son reservadas: no las uses como nombres de
  variables.
- Los literales lógicos y nulo son exactamente `VERDAD`, `FALSO` y `NULO`.
- Las funciones estándar y GUI usan sus nombres públicos en PascalCase, con
  palabras completas (`Longitud`, `CrearArchivo`, `EsNumero`); las únicas
  excepciones son las constantes `PI()` y `E()`. Para usarlas hay que incluir
  su biblioteca en la cabecera: `incluir "clrs.lib.std"` para las estándar e
  `incluir "clrs.lib.gui"` para las gráficas. `leer` y `escribir` son parte
  del lenguaje y no necesitan ninguna.
- Para las funciones nuevas del usuario, prefiere también PascalCase con
  palabras completas (`CalcularTotal`, `BuscarBinaria`). Es una recomendación,
  no una regla del lenguaje: respeta el estilo que ya use el archivo.
- No declares funciones de usuario con el nombre de una función de la
  biblioteca: el programa usaría la función propia y el editor lo advierte.
- No inventes declaraciones de tipos, llaves, dos puntos de bloque, palabras
  de inicio/fin ni terminadores de sentencia.

## Valores y literales

CLRS admite números enteros y decimales (`12`, `3.5`), notación científica
(`1e3`, `2.5E-2`), cadenas entre comillas dobles, lógicos (`VERDAD`, `FALSO`),
`NULO` y arreglos (`[]`, `[1, 2]`, `[[1, 2], [3, 4]]`). En cadenas están
definidos los escapes `\n`, `\t`, `\"`, `\r` y `\b`. Una cadena termina en la
línea donde empieza: para un salto de línea usa `\n`.

No uses `NULL`, `null`, `nil`, `NIL`, `verdadero` ni `falso` como sustitutos.

## Variables

La asignación usa `=` y crea o actualiza una variable; no existe una palabra
para declararla ni una anotación de tipo:

```clrs
nombre = NULO
contador = 0
activo = VERDAD
```

Una variable debe estar definida antes de leerse. También se puede asignar a
un elemento: `datos[i] = valor` o `matriz[fila][columna] = valor`.

Las variables tienen ámbito de bloque: existen desde su primera asignación
hasta el final del bloque donde se asignaron (programa, función, `si`,
`sino si`, `sino`, `mientras` o `para`). Asignar un nombre ya visible lo
reasigna. Para usar una variable después de un bloque, asígnala antes de él,
aunque todas las ramas de un `si` la asignen:

```clrs
mayor = 0
si a > b
    mayor = a
sino
    mayor = b
escribir mayor
```

La variable de control de un `para` sólo existe dentro del ciclo, salvo que ya
existiera antes; entonces el ciclo la reutiliza. Una función lee las variables
del programa, pero si asigna un nombre, ese nombre es local en toda la función
y no modifica la variable exterior: para cambiar un valor exterior, recíbelo
como parámetro y retorna el resultado.

## Entrada y salida

`escribir` recibe una o más expresiones separadas por comas. `leer` recibe uno
o más destinos existentes, también separados por comas.

```clrs
nombre = NULO
edad = NULO
escribir "Ingresa nombre y edad:"
leer nombre, edad
escribir "Hola ", nombre
```

No uses `WRITE`, `PRINT`, `READ`, `INPUT` ni paréntesis de llamada para estas
dos instrucciones.

## Operadores

- Aritméticos: `+`, `-`, `*`, `/`, `%`, `^`.
- Comparación: `==`, `!=`, `<`, `>`, `<=`, `>=`.
- Lógicos: `y`, `o`, `no`.
- Agrupación: `(expresión)`.

`=` asigna; `==` compara igualdad. No uses `&&`, `||`, `!`, `<>`, `:=` ni
`<-` en código CLRS.

De mayor a menor precedencia: `^`, los signos `-` y `+`, `*` `/` `%`, `+` `-`,
las comparaciones, `no`, `y`, `o`. Así, `no a == b` niega la comparación y
`-a ^ 2` cambia el signo de la potencia. `^` asocia por la derecha y su
exponente puede llevar signo (`2 ^ -1`). Las comparaciones no se encadenan:
escribe `0 < x y x < 10`. `==` y `!=` distinguen el tipo.

## Condicionales

```clrs
si edad >= 18
    escribir "Mayor de edad"
sino si edad >= 13
    escribir "Adolescente"
sino
    escribir "Menor de edad"
```

No se escribe `entonces`, `endif`, `fin si`, llaves ni palabras equivalentes.

## Ciclos

```clrs
contador = 0
mientras contador < 3
    escribir contador
    contador = contador + 1

para i = 0 hasta 4
    escribir i

para i = 4 bajahasta 0
    escribir i

para i = 0 hasta 10 paso 2
    escribir i

para i = 10 bajahasta 0 paso 3
    escribir i
```

El `para` tiene las cuatro formas de CLRS: `hasta` (to), `bajahasta` (downto)
y la cláusula opcional `paso` (by) al final del encabezado. Los límites son
inclusivos y el límite sólo se visita si el paso lo alcanza. El paso es un
número mayor que cero: la dirección la da `hasta` o `bajahasta`, así que no
escribas un paso negativo (usa `bajahasta … paso 2`, no `hasta … paso -2`).
No existe `bajando`. No agregues `hacer`, `do`, `end while`, `fin para`,
`break`, `continue` ni recorridos `para cada`.

## Arreglos

Los literales usan corchetes y comas. Se permiten arreglos vacíos, expresiones
como elementos y arreglos anidados; no se permite una coma final.

```clrs
datos = [10, 20, 30]
datos[1] = 25
tabla = []

para i = 0 hasta 2
    tabla[i] = []

    para j = 0 hasta 2
        tabla[i][j] = i * j
```

Crea siempre el arreglo antes de escribir en sus posiciones, con `[]` o con un
literal: `datos[0] = 1` sin `datos = []` es un error. En una matriz, cada fila se
crea también. Un índice es un entero desde cero; para dividir usa `Piso`, como en
`datos[Piso(n / 2)]`. Una posición sin valor es `NULO`. Los caracteres de una
cadena se leen con `texto[i]`, pero no se cambian.

Asignar un arreglo a otra variable o pasarlo a una función no lo copia: es el
mismo arreglo. Por eso `datos[0] = 1` dentro de una función cambia el arreglo del
programa. Para uno independiente usa `Copiar(arreglo)`, de `clrs.lib.std`, que
copia también los arreglos que contiene.

Los índices públicos de arreglos y de la GUI comienzan en cero. En parámetros
de función, `datos[]` declara una dimensión y `matriz[][]` dos dimensiones.

## Funciones y `Principal`

Una declaración es un encabezado `Nombre(parámetros)` seguido de un bloque
sangrado. No usa las palabras `funcion` o `procedimiento`. Una llamada usa el
mismo nombre con argumentos, sin `CALL`: uno por cada parámetro, ni más ni menos.
No hay parámetros opcionales, valores por omisión ni varias funciones con el mismo
nombre. En las bibliotecas también van todos, como en `Subcadena(texto, 0, 3)`,
`Unir(datos, ", ")` o `Aleatorio(1, 6)`; sólo se omite la cantidad de `Reservar` y
de las que reservan como ella. `Principal` no tiene parámetros.

```clrs
incluir "clrs.lib.std"

Sumar(a, b)
    retornar a + b

Total(datos[])
    total = 0
    para i = 0 hasta Longitud(datos) - 1
        total = Sumar(total, datos[i])
    retornar total

resultado = Sumar(2, 3)
```

`retornar` sólo es válido dentro de una función y siempre lleva una expresión.
Los nombres de función no se pueden declarar dos veces y los parámetros de una
misma función no pueden repetirse. Las llamadas deben referirse a una función
de usuario o a una función de una biblioteca incluida.

La función de entrada reconocida es exactamente `Principal`. CLRS Kit la
invoca automáticamente; no escribas una segunda llamada manual sólo para
iniciar el programa.

```clrs
Principal()
    escribir "Hola"
```

CLRS también permite instrucciones globales. Conserva la organización elegida
por el programa existente y no introduzcas `Principal` si no hace falta para
la corrección solicitada.

## Inclusión de bibliotecas y archivos

`incluir` permite usar las funciones de una biblioteca de CLRS, o las funciones
y variables globales de otro archivo `.clrs`. Va en la cabecera, una por línea
y antes de cualquier otra instrucción; sólo puede haber comentarios y líneas
vacías entre ellas. Nunca la escribas dentro de una función o un bloque, ni
después de otra instrucción.

### Bibliotecas

```clrs
incluir "clrs.lib.std"

Principal()
    escribir Longitud([4, 8, 15])
```

- Sólo existen cuatro: `clrs.lib.std` (funciones estándar), `clrs.lib.gui`
  (interfaz gráfica), `clrs.lib.tst` (pruebas) y `clrs.lib.mem` (memoria). No
  inventes otras, como `clrs.lib.matematicas` o `clrs.lib.estandar`, ni las
  escribas con `./` o `.clrs`.
- Todas las funciones de biblioteca la necesitan, también `Longitud`. Sin ella,
  la llamada es un error: corrígelo agregando la línea a la cabecera, sin
  cambiar la llamada.
- Incluye sólo las que el programa usa. `clrs.lib.gui` convierte el programa
  en gráfico aunque no llame a sus funciones, y no incluye `clrs.lib.std`: un
  programa que usa varias escribe una línea por cada una.
- No repitas una biblioteca en la misma cabecera.

### Archivos

```clrs
incluir "./lib/figuras.clrs"
incluir "../comun/texto.clrs"

Principal()
    escribir AreaRectangulo(4, 3)
```

- La ruta es una cadena que termina en `.clrs` y usa `/`, también en Windows.
  Empieza con `./` (la carpeta de este archivo), `../` (la superior) o `/` (la
  raíz de su unidad). No son válidas `figuras.clrs` sin `./`, `D:/lib/x.clrs`
  ni rutas con `\`.
- Los archivos incluidos se ejecutan completos antes que éste, una sola vez,
  también su `Principal`. En todo el programa sólo puede haber un `Principal`:
  no lo declares en un archivo pensado para ser incluido.
- Un archivo usa los nombres de los archivos que incluye y los que éstos
  incluyen, también las funciones de sus bibliotecas. Un archivo incluido no
  puede usar los nombres ni las bibliotecas del que lo incluye: pásale los datos
  como parámetros e incluye en él las bibliotecas que use.
- No repitas un archivo en la misma cabecera ni formes ciclos. Si dos archivos
  se necesitan mutuamente, mueve lo común a un tercero.
- No declares en dos archivos del programa una función con el mismo nombre. Dos
  archivos que no se incluyen entre sí tampoco pueden compartir el nombre de
  una variable global.
- No inventes archivos: incluye sólo los que existan o los que se te pida crear.

## Requisitos en comentarios

Un programa puede documentar sus requisitos en comentarios de bloque. No
cambian la ejecución:

```clrs
/* #proyecto Ordenamiento de secuencias */

/*
#id RF-001
#requisito Ordenar una secuencia
#descripcion
    Ordena los enteros del arreglo de menor a mayor.

#titulo Verificación
#cabecera Criterio:Resultado esperado
    #criterio Para [3, 1, 2] se obtiene [1, 2, 3].
*/

/* #implementa RF-001 */
OrdenarPorInsercion(A)
    retornar A
```

- `#id`, `#requisito` y `#descripcion` son obligatorias. El identificador es
  `RF-` (funcional) o `RNF-` (no funcional) con tres dígitos, y es único.
- Escribe un requisito por comentario. La sangría delimita cada parte.
- `#titulo` empieza una tabla con un título libre. En la línea siguiente, a la
  misma altura, `#cabecera Uno:Dos` nombra sus dos columnas. Las filas van con
  más sangría.
- Todas las etiquetas empiezan con `#`, nunca con `@`, y los dos puntos separan
  dos partes.
- Las filas usan sólo estas etiquetas, en minúsculas y sin acentos: `#version`,
  `#estado`, `#responsable`, `#prioridad`, `#riesgo`, `#dificultad`,
  `#justificacion`, `#precondiciones`, `#entradas`, `#salidas`,
  `#postcondiciones`, `#fuente`, `#dependencias`, `#metodo` y `#criterio`. Para
  otra usa `#extra Nombre:valor`; una lista va debajo de
  `#extra Nombre:`, con más sangría.
- Sólo `#criterio` y `#extra` se repiten; para varios valores usa una lista con
  `-`. No numeres los criterios: el kit lo hace.
- `#implementa` y `#verifica` van en un comentario aparte, antes de la función,
  con una etiqueta por identificador. El resultado va después de dos
  puntos, como `#verifica RF-001:Aprobada`; escríbelo sólo si el usuario indica el resultado.

## Biblioteca estándar

Requiere `incluir "clrs.lib.std"`. Usa solamente nombres y cantidades de
argumentos documentados. Funciones principales disponibles, agrupadas por
dominio:

- Archivos: `LeerArchivo(ruta)`, `ExisteArchivo(ruta)`,
  `PesoArchivo(ruta)`, `CrearArchivo(ruta)` (si ya existe, lo vacía),
  `AnexarTexto(ruta, contenido)`, `SobrescribirArchivo(ruta, contenido)`,
  `EliminarArchivo(ruta)`, `UltimaModificacion(ruta)` (un texto como
  `"2026-12-31 14:50:24"`, o `NULO` si no existe), `MoverArchivo(origen, destino)`
  y `CopiarArchivo(origen, destino)` (fallan si el destino ya existe),
  `LeerBytes(ruta)` y `EscribirBytes(ruta, bytes)` (un arreglo con enteros de 0 a
  255).
- Matemáticas: `Absoluto(numero)`, `Minimo(a, b)`, `Maximo(a, b)`,
  `Redondear(numero)`, `Piso(numero)`, `Techo(numero)`, `Truncar(numero)`,
  `RaizCuadrada(numero)`, `RaizCubica(numero)`,
  `Exponencial(numero)`, `LogaritmoN(numero)`, `Logaritmo10(numero)`, `Logaritmo2(numero)`,
  `Seno(radianes)`, `Coseno(radianes)`, `Tangente(radianes)`, `Arcoseno(numero)`,
  `Arcocoseno(numero)`, `Arcotangente(numero)`, `Arcotangente2(y, x)`,
  `SenoHiperbolico(numero)`, `CosenoHiperbolico(numero)`, `TangenteHiperbolica(numero)`,
  `ArcosenoHiperbolico(numero)`, `ArcocosenoHiperbolico(numero)`,
  `ArcotangenteHiperbolica(numero)`, `ARadianes(grados)`, `AGrados(radianes)`, `PI()`, `E()`,
  `Aleatorio(minimo, maximo)`.
- Cadenas: `Longitud(estructura)`, `CaracterEn(cadena, posicion)`,
  `Subcadena(cadena, inicio, fin)`, `AMayusculas(cadena)`, `AMinusculas(cadena)`,
  `Recortar(cadena)`, `RecortarInicio(cadena)`, `RecortarFin(cadena)`,
  `Reemplazar(cadena, viejo, nuevo)`, `ReemplazarPrimero(cadena, viejo, nuevo)`,
  `Dividir(cadena, separador)`, `Lineas(cadena)`, `Comparar(a, b)`, que da `-1`,
  `0` o `1` por orden alfabético, `Repetir(cadena, veces)`,
  `RellenarInicio(cadena, ancho, relleno)`, `RellenarFin(cadena, ancho, relleno)`,
  `Formatear(numero, decimales)`, `EsCadenaNumerica(cadena)`, `EsVacia(cadena)`,
  `EmpiezaCon(cadena, texto)`, `TerminaCon(cadena, texto)`.
- Arreglos: `Agregar(arreglo, valor)`, `Eliminar(arreglo, indice)`,
  `Insertar(arreglo, indice, valor)`, `IndiceDe(arreglo, valor)`,
  `Contiene(arreglo, valor)`, `Ordenar(arreglo)`, `Invertir(arreglo)`,
  `Copiar(arreglo)`, `Unir(arreglo, separador)`, `UltimoIndiceDe(arreglo, valor)`,
  `Ultimo(arreglo)`, `ExtraerUltimo(arreglo)`, que lo quita y lo da (en los dos, `NULO`
  si está vacío), `Rellenar(arreglo, valor, cantidad)`, que pone el valor en las
  primeras posiciones y alarga el arreglo si hace falta (`Rellenar([], 0, n)` da `n`
  ceros; si el valor es un arreglo, cada posición recibe su copia), y
  `BuscarBinario(arreglo, valor)`, que necesita el arreglo ordenado.
- Arreglos con una función, que se pasa por su nombre, sin paréntesis:
  `Mapear(arreglo, funcion)`, `Filtrar(arreglo, funcion)`,
  `Reducir(arreglo, funcion, inicial)`, `Alguno(arreglo, funcion)`,
  `Todos(arreglo, funcion)` e `IndiceSi(arreglo, funcion)`. La función recibe el
  elemento; en `Reducir`, lo acumulado y el elemento. En `Filtrar`, `Alguno`,
  `Todos` e `IndiceSi` tiene que devolver `VERDAD` o `FALSO`. No hay funciones sin
  nombre: decláralas antes.
- Tipos: `TipoDe(valor)`, que da `"numero"`, `"cadena"`, `"logico"`, `"nulo"`,
  `"arreglo"`, `"funcion"` o `"puntero"`; `EsNumero(valor)`, `EsCadena(valor)`,
  `EsLogico(valor)`, `EsArreglo(valor)`, `EsEntero(valor)`, `EsFinito(valor)`,
  `ANumero(valor)`, `ACadena(valor)`, `ALogico(valor)`, `CodigoDeCaracter(caracter)`,
  `CaracterDeCodigo(codigo)`, `ACadenaEnBase(numero, base)`,
  `LeerEnteroEnBase(texto, base)`, `CodificarUTF8(cadena)`, `DecodificarUTF8(bytes)`.
- Errores: `LanzarError(mensaje)` produce uno y `Asegurar(condicion, mensaje)`, si
  la condición es `FALSO`; tiene que ser `VERDAD` o `FALSO`. No hay `try` ni
  `catch`: `Intentar(funcion, argumentos)` llama a la función, que se pasa por su
  nombre, con los argumentos en un arreglo, y da lo que devuelve. Si falla, da
  `NULO` y el programa sigue. `ObtenerError()` da el mensaje del último
  `Intentar`, o `NULO` si no falló: consúltalo justo después.
- Terminar y avisar: `TerminarPrograma(codigo)`, con un entero de 0 a 255, y
  `EscribirError(mensaje)`, que escribe en la salida de errores y no detiene nada.

```clrs
incluir "clrs.lib.std"

Retirar(saldo, monto)
    Asegurar(monto > 0, "El monto debe ser positivo")
    si monto > saldo
        LanzarError("Saldo insuficiente")
    retornar saldo - monto

nuevo = Intentar(Retirar, [100, 500])
si ObtenerError() != NULO
    escribir "No se pudo: " + ObtenerError()
```

No inventes variantes traducidas como `LENGTH`, `RANDOM`, `PUSH` o `THROW`.

## Biblioteca gráfica pública

Requiere `incluir "clrs.lib.gui"`. La GUI es procedural. Cada factory
registra un componente bajo un identificador de cadena único y no devuelve
nada. Existen exactamente estas 48 factories:

- Ventanas y texto: `Ventana(id, titulo)`,
  `VentanaAplicacion(id, titulo)`, `Etiqueta(id, texto)`, `CampoEntrada(id)`,
  `CampoContrasena(id)`, `AreaTexto(id)`, `Encabezado(id, texto)`.
- Controles: `Boton(id, texto)`, `Casilla(id, texto)`,
  `BotonRadio(id, texto, grupo)`, `Interruptor(id)`,
  `BotonAlternable(id, texto)`, `Enlace(id, uri, texto)`,
  `CampoNumerico(id, minimo, maximo, incremento)`,
  `Deslizador(id, orientacion, minimo, maximo, incremento)`,
  `BarraProgreso(id)`, `IndicadorCarga(id)`,
  `ListaDesplegable(id, opciones)`, `CuadroCombinado(id, opciones)`,
  `SelectorFecha(id)`, `SelectorHora(id)`, `Imagen(id, archivo)`,
  `SelectorColor(id)`, `Separador(id, orientacion)`, `Insignia(id, texto)`,
  `Medidor(id, minimo, maximo)`, `BarraEstado(id)`,
  `AyudaEmergente(id, destino, texto)`.
- Contenedores y datos: `Caja(id, orientacion, separacion)`,
  `Cuadricula(id)`, `ContenedorDesplazable(id)`, `CuadroLista(id)`,
  `Tabla(id, columnas)`, `Grupo(id, titulo)`, `Expandible(id, titulo)`,
  `Pestanas(id)`, `Acordeon(id)`, `ListaJerarquica(id)`.
- Menús: `Menu(id, titulo, opciones)`, `BarraMenu(id)`,
  `MenuContextual(id, destino, opciones)`, `BotonMenu(id, texto, opciones)`.
- Navegación: `MigasPan(id, ruta)`, `BarraHerramientas(id)`,
  `BarraDesplazamiento(id, orientacion)`.
- Diálogos: `Dialogo(id, titulo, padre)`, `DialogoAlerta(id, mensaje)`,
  `DialogoArchivo(id)`.

Funciones generales: `Establecer(componente, propiedad, dato)`,
`Obtener(componente, propiedad)` y `Conectar(componente, evento, Funcion)`.
El tercer argumento de `Conectar` es el identificador de una función CLRS, no
una cadena. El callback recibe primero el id público del componente; puede
declarar menos parámetros de los que da el evento, pero no más.

Acciones públicas: `Mostrar`, `Ocultar`, `Enfocar`, `Contener`, `Quitar`,
`Anexar`, `Preponer`, `Colocar`, `AgregarSeccion`, `Cerrar`, `Maximizar`, `Minimizar`,
`PantallaCompleta`, `Restaurar`, `PulsarProgreso`, `Iniciar`, `Parar`,
`MarcarDia`, `DesmarcarDia`, `LimpiarMarcas`, `LimpiarImagen`,
`AnexarFila`, `QuitarFila`, `LimpiarFilas`, `MostrarAlerta`,
`ElegirAlerta`, `ElegirArchivo`, `ElegirArchivos`, `GuardarArchivo`,
`ElegirCarpeta` y `ElegirCarpetas`. Cada acción comienza con el id del
componente; las de `DialogoAlerta` y `DialogoArchivo` reciben después la ventana
padre o `NULO`.
En `Colocar(cuadricula, componente, columna, fila, ancho, alto)`, `columna` y
`fila` empiezan en 0. El `valor` de `CampoNumerico` y `Deslizador` debe estar
entre `minimo` y `maximo`; fuera de ese intervalo es un error. Lo mismo vale para
`BarraDesplazamiento`, que además tiene `paso` y `pagina` y empieza en 0, de 0 a 100;
sólo maneja un número: para desplazar contenido usa `ContenedorDesplazable`.
Para elegir una sola opción usa varios `BotonRadio` con el mismo `grupo`, un
texto que no es el id de ningún componente. `Casilla` no tiene `grupo`.
`Grupo`, `Expandible` e `Insignia` admiten un solo hijo con `Contener`; para
varios, usa una `Caja` dentro. La propiedad `ayuda` no existe: usa
`AyudaEmergente`, una por destino, sin anexarla a ningún contenedor.
`Pestanas` y `Acordeon` se llenan sólo con
`AgregarSeccion(contenedor, titulo, contenido)`, un componente por sección y un
título no vacío. Su `seleccion` es el índice de la página visible o de la sección
abierta, -1 si no hay ninguna.
`opciones` de los menús es un arreglo de textos no vacíos, sin submenús. Cada
`Menu` se agrega con `Anexar(barra, menu)` a una `BarraMenu`, que es la que va en
la interfaz; una `BarraMenu` no admite otros hijos. `MenuContextual`, uno por
destino, no se anexa. Conecta `opcion_activada` al `Menu` o al `MenuContextual`,
nunca a la barra: `Funcion(id, indice, texto)`.
`ruta` de `MigasPan` es un arreglo de textos no vacíos desde la raíz y `actual`, de
sólo lectura, el último. `elemento_activado`, `Funcion(id, indice, texto)`, ocurre
al elegir un elemento anterior y no cambia la ruta: hazlo con `Establecer`.
`BarraHerramientas` sólo admite `Boton`, `BotonAlternable`, `Enlace` y `Separador`,
con `Anexar` o `Preponer`; conecta los eventos a cada uno, no a la barra.
`datos` de `ListaJerarquica` es un arreglo de `[clave, padre, texto]`: claves únicas
no vacías y `padre`, la clave de un elemento anterior o `NULO`. `seleccion` es una
clave o `NULO`, nunca un índice, y `expandidos`, las claves de las ramas abiertas.
Sus eventos son `seleccion_cambiada`, `Funcion(id, clave)`, donde `clave` puede ser
`NULO`; `expansion_cambiada`, `Funcion(id, expandidos)`; y `elemento_activado`,
`Funcion(id, clave, texto)`. Para agregar o quitar elementos asigna `datos` de nuevo.
`Dialogo` es una ventana oculta hasta `Mostrar`; `padre` es el id de una ventana,
de otro `Dialogo` o `NULO`. No espera respuesta ni devuelve valores: usa los
eventos de sus componentes y `Cerrar`, que lo oculta sin borrar su contenido.
`nivel` de `Encabezado` es 1, 2 o 3; `posicion` de `Insignia`, `"inicio"` o
`"fin"`; `expandido` de `Expandible`, lógico.
El `valor` de `SelectorHora` es `[hora, minuto]` o `[hora, minuto, segundo]`.
`CuadroCombinado` admite texto libre: su `texto` es lo escrito y su `seleccion`,
el índice en `opciones` o -1 si no coincide con ninguna. `ListaDesplegable` no
tiene `texto`.
`cursor` admite `"normal"`, `"puntero"`, `"texto"`, `"espera"`, `"cruz"`,
`"mover"`, `"prohibido"` o `NULO`.

Temas: `EstablecerTema(nombre)` y `ObtenerTema()`. El nombre es `"sistema"`,
`"claro"` u `"oscuro"`. `EstablecerModoTema` y `ObtenerModoTema` no existen.
Icono del programa: `EstablecerIconoAplicacion(archivo)`, con la ruta de una imagen
PNG, JPEG, GIF, BMP, ICO o SVG, o `NULO` para el de CLRS. Escribe la ruta directamente
en la llamada: así lo lleva también el ejecutable. `ObtenerIconoAplicacion()` devuelve
la ruta, o `NULO` si el programa tiene el de CLRS.
`color` de `SelectorColor` es un texto `"#RRGGBB"`, y su evento, `color_cambiado`,
`Funcion(id, color)`. A la derecha de `BarraEstado` se anexan `Etiqueta`,
`BarraProgreso`, `IndicadorCarga`, `Medidor` y `Separador`. `Medidor` tiene además
`valor`, `bajo`, `alto`, `optimo` y `nivel`, de sólo lectura.

Eventos catalogados incluyen `clic`, `activar`, `cambio`, `alternado`,
`cerrar`, `valor_cambiado`, `seleccion_cambiada`, `fecha_cambiada`,
`fila_activada`, `opcion_activada`, `elemento_activado`, `expansion_cambiada`, eventos de puntero y teclado. No inventes otros: usa sólo nombres públicos de CLRS mediante
`Establecer`, `Obtener` y `Conectar`.

Ejemplo GUI válido:

```clrs
incluir "clrs.lib.gui"

AlPulsar(componente)
    Establecer("mensaje", "texto", "¡Hola desde CLRS!")

Principal()
    Ventana("ventana", "Ejemplo")
    Caja("contenido", "vertical", 8)
    Etiqueta("mensaje", "Pulsa el botón")
    Boton("saludar", "Saludar")
    Anexar("contenido", "mensaje")
    Anexar("contenido", "saludar")
    Contener("ventana", "contenido")
    Conectar("saludar", "clic", AlPulsar)
    Mostrar("ventana")
```

`VIDEO` no forma parte de la API pública de CLRS.

## Biblioteca de pruebas

Requiere `incluir "clrs.lib.tst"`. Existen exactamente estas 11 funciones:

- Afirmaciones: `AfirmarIgual(esperado, obtenido)`,
  `AfirmarDistinto(noEsperado, obtenido)`, `AfirmarVerdadero(condicion)`,
  `AfirmarFalso(condicion)`,
  `AfirmarAproximado(esperado, obtenido, tolerancia)`,
  `AfirmarContiene(elemento, coleccion)`, `AfirmarError(funcion, argumentos)`.
- Control: `FallarPrueba(mensaje)`, `OmitirPrueba(motivo)`.
- Entrada y salida: `PrepararEntrada(lineas)`, `ObtenerSalida()`.

Lo esperado siempre va primero. `AfirmarIgual` compara el contenido de los
arreglos; `==` no. Usa `AfirmarAproximado` con decimales. `AfirmarError` recibe
la función sin paréntesis y sus argumentos en un arreglo, como
`AfirmarError(Retirar, [100, 500])`, y devuelve el mensaje.

Las pruebas van en un archivo `nombre.prueba.clrs` que incluye la biblioteca y
el programa que prueba:

- Cada prueba es una función `Probar…` sin parámetros.
- Si tiene parámetros, una función `Casos…` con el mismo nombre retorna un
  arreglo con una fila por caso. Cada fila tiene un valor por parámetro, y el
  primero es el nombre del caso.
- No escribas `Principal` ni llames a las pruebas: se ejecutan solas, cada una
  desde cero.
- Para probar un programa con `leer` y `escribir`: `PrepararEntrada`, después
  `Principal()` y al final compara `ObtenerSalida()`, que es un arreglo de
  líneas.
- Las etiquetas son opcionales y libres, en un comentario justo antes de la
  función: `/* @etiquetas unitaria, examen */`.

```clrs
incluir "clrs.lib.tst"
incluir "./orden.clrs"

ProbarConRepetidos()
    AfirmarIgual([1, 3, 3], OrdenarPorInsercion([3, 1, 3]))

ProbarOrdenar(caso, entrada, esperado)
    AfirmarIgual(esperado, OrdenarPorInsercion(entrada))

CasosOrdenar()
    retornar [
        ["vacío", [], []],
        ["invertido", [3, 2, 1], [1, 2, 3]]
    ]
```

## Biblioteca de memoria

Requiere `incluir "clrs.lib.mem"`. Úsala sólo si se pide gestionar memoria: las
variables y los arreglos normales no la necesitan. Existen exactamente estas 27
funciones:

- Bloques: `Reservar(tipo, cantidad)`, `ReservarEnCero(tipo, cantidad)`,
  `ReservarAlineado(tipo, cantidad, alineacion)`,
  `Redimensionar(bloque, cantidad)`, `Liberar(bloque)`.
- Punteros: `Direccion(posicion)`, como en `Direccion(datos[2])`.
- Zonas: `CopiarMemoria(destino, origen, cantidad)`,
  `MoverMemoria(destino, origen, cantidad)`,
  `RellenarMemoria(destino, valor, cantidad)`,
  `CompararMemoria(a, b, cantidad)`,
  `BuscarEnMemoria(origen, valor, cantidad)`.
- Propiedad: `ReservarConPropiedad(tipo, cantidad)`, `Transferir(bloque)`,
  `Clonar(bloque)`.
- Préstamos: `Prestar(bloque)`, `PrestarMutable(bloque)`,
  `FinalizarPrestamo(prestamo)`.
- Propiedad compartida: `ReservarCompartido(tipo, cantidad)`,
  `Compartir(bloque)`, `ContarReferencias(bloque)`,
  `ReferenciaDebil(bloque)`, `EstaVigente(referencia)`.
- Consultas: `Tamano(algo)`, `Alineacion(tipo)`,
  `Desplazamiento(Nodo.campo)`, `MemoriaEnUso()`, `PicoMemoria()`.

Los tipos son `Entero8`, `Entero16`, `Entero32`, `Natural8`, `Natural16`,
`Natural32`, `Real32`, `Real64`, `Logico`, `Caracter` y `Puntero`. Sólo se
escriben como argumento de esas funciones o en un campo: no se guardan en
variables.

- Un bloque se usa como un arreglo: `datos[0] = 5`. No es un arreglo: no tiene
  `Longitud` ni admite `Ordenar` o `Agregar`. Guarda la cantidad en una variable.
- `Reservar` recibe una sola cantidad. Una matriz es un bloque de
  `filas * columnas`, y su elemento, `datos[i * columnas + j]`.
- `Reservar` no da valor a los elementos ni a los campos: asígnalos todos antes de
  leerlos, también los punteros con `NULO`, o usa `ReservarEnCero`.
- Guarda lo que devuelve `Redimensionar`: el puntero anterior deja de servir.
- Libera cada bloque una sola vez y no lo uses después. Al liberar una lista, lee
  antes `x.siguiente`.
- `*p` lee el elemento al que apunta `p`, y `*p = 5` lo cambia. `p + 1` avanza
  un elemento, y `p - q` y `p < q` son sólo para el mismo bloque.
- Un puntero puede quedar justo después del último elemento, pero no antes del
  primero. En un intervalo usa `inicio` y `fin`, con `fin` después del último.
- `Direccion` recibe una posición de un bloque o un campo, nunca una variable.
- Una estructura es su nombre solo en una línea y, debajo con sangría, sus
  campos `nombre: Tipo`. Va en el nivel principal del archivo, sin palabra
  reservada ni paréntesis. Nada más puede llamarse como ella.
- `x.clave` usa un campo a través del puntero `x`, y se puede encadenar:
  `x.siguiente.clave`. En un bloque de varias, `nodos[2].clave`.
- Un campo no puede ser otra estructura ni un arreglo: guarda un `Puntero`.
- Un método es una función con el nombre de su estructura delante, como
  `Persona.CumplirAnios()`, en el mismo archivo y en el nivel principal. Se llama
  con un puntero: `p.CumplirAnios()`. Dentro, `este` es ese puntero: no se escribe
  entre los parámetros ni se le asigna nada. Para llamar a otro método de la misma
  se escribe `este.Otro()`, nunca `Otro()`.
- No hay constructores: para crear una estructura escribe una función que la
  reserve, dé valor a todos sus campos y la retorne.
- No escribas `Persona.CumplirAnios(p)`, ni uses un método sin paréntesis para
  guardarlo o pasarlo a otra función.
- No existen `&`, `->`, `struct`, `new` ni variables con tipo.

Un bloque de `ReservarConPropiedad` tiene un solo dueño, que es donde se guarda:
una variable, o un campo o una posición de otro bloque con propiedad. Se libera
solo con él. Úsalo sólo si se pide
propiedad o memoria que se libere sola:

- No escribas `b = a` ni `F(a)`: usa `F(Prestar(a))` si sólo lo lee,
  `F(PrestarMutable(a))` si lo cambia, `Transferir(a)` si se lo queda, y después
  no uses `a`, o `Clonar(a)`. `retornar a` ya entrega el bloque.
- `Transferir` recibe una variable, un campo o una posición, nunca una llamada:
  `lista = Anteponer(Transferir(lista), 5)`.
- Al recibir otro valor, el dueño libera lo que tenía. Para recorrer una lista y
  liberarla a la vez: `lista = Transferir(lista.siguiente)`.
- No lo guardes en un arreglo normal ni en un bloque de `Reservar`, ni uses con él `Direccion`, `p + 1` ni
  `para p = a`: usa índices.
- No hace falta `Liberar`.
- Para llamar a un método no se presta ni se transfiere: `a.CumplirAnios()`.
- Para quitar el nodo que sigue a `x`: `x.siguiente = Transferir(x.siguiente.siguiente)`.
- Un préstamo termina con su variable. Mientras dura uno de lectura nadie cambia
  el bloque, y mientras dura uno de escritura nadie más lo usa. Si el dueño lo
  necesita antes, usa `FinalizarPrestamo(p)`.
- Para recorrer una lista sin perderla: `actual = Prestar(actual.siguiente)`.
- Una función que recibe un préstamo `p` lo pasa a otra tal cual, `G(p)`. De lo que
  posee presta la parte que hace falta: `Altura(Prestar(p.izquierdo))`.
- No guardes un préstamo en un campo ni en un arreglo, ni devuelvas uno de una
  variable de la propia función.

Un bloque de `ReservarCompartido` puede tener varios dueños. Úsalo sólo si de
verdad los necesita, como un nodo al que llegan dos listas:

- Cada dueño nuevo se crea con `Compartir(a)`: tampoco se escribe `b = a`.
- Si dos bloques se señalan, uno de los dos sentidos es una referencia débil:
  `padre.hijo = Compartir(hijo)` y `hijo.padre = ReferenciaDebil(padre)`. Si no,
  nunca se liberan.
- Una referencia débil se usa como un puntero y se copia con `=`. Antes de
  usarla, comprueba `EstaVigente(d)` si el bloque puede haber terminado.

```clrs
incluir "clrs.lib.mem"

Principal()
    n = 4
    datos = Reservar(Entero32, n)

    para i = 0 hasta n - 1
        datos[i] = i * i

    escribir datos[n - 1]
    Liberar(datos)
```

```clrs
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Anteponer(lista, clave)
    x = Reservar(Nodo)
    x.clave = clave
    x.siguiente = lista
    retornar x

LiberarLista(lista)
    mientras lista != NULO
        siguiente = lista.siguiente
        Liberar(lista)
        lista = siguiente

Principal()
    lista = NULO

    para i = 1 hasta 3
        lista = Anteponer(lista, i)

    escribir lista.clave, lista.siguiente.clave
    LiberarLista(lista)
```

La misma lista con propiedad, en la que cada nodo es dueño del siguiente:

```clrs
incluir "clrs.lib.mem"

Nodo
    clave: Entero32
    siguiente: Puntero

Anteponer(lista, clave)
    x = ReservarConPropiedad(Nodo)
    x.clave = clave
    x.siguiente = Transferir(lista)
    retornar x

Sumar(lista)
    suma = 0

    mientras lista != NULO
        suma = suma + lista.clave
        lista = Prestar(lista.siguiente)

    retornar suma

Duplicar(lista)
    mientras lista != NULO
        lista.clave = lista.clave * 2
        lista = PrestarMutable(lista.siguiente)

Principal()
    lista = NULO

    para i = 1 hasta 3
        lista = Anteponer(Transferir(lista), i)

    Duplicar(PrestarMutable(lista))
    escribir Sumar(Prestar(lista))
```

Al corregir un programa con memoria, cambia sólo lo que causa el error:

- «… apunta a un bloque que se liberó…»: lee lo que falte antes de `Liberar`, o
  libera después del último uso. No quites `Liberar`.
- «… tiene la propiedad de su bloque…»: elige `Prestar`, `PrestarMutable`,
  `Transferir` o `Clonar` según lo que haga quien lo recibe.
- «… está prestado…»: termina antes el préstamo, con `FinalizarPrestamo` o con su
  ámbito. No cambies la propiedad por memoria manual.
- «… vale NULO…»: comprueba `x != NULO` antes de usar sus campos.
- «… no tiene ningún valor todavía…»: da valor a ese campo o elemento al crearlo.
- «Quedó memoria sin liberar…»: añade `Liberar` donde ya no se use cada bloque que
  indica. Si es un ciclo de bloques compartidos, uno de los dos sentidos debe ser
  `ReferenciaDebil`.
- En una prueba, `AfirmarIgual(0, MemoriaEnUso())` comprueba que no queda nada.

## Corrección de errores

Cuando se solicite corregir un archivo CLRS:

1. Atiende primero el diagnóstico concreto y su ubicación.
2. Realiza el cambio mínimo que lo resuelva y conserva la intención original.
3. No reestructures código válido no relacionado.
4. Conserva nombres, comentarios, orden y estilo que no causen el problema.
5. Usa exclusivamente construcciones válidas de esta especificación.
6. No ocultes un error eliminando funcionalidad solicitada.
7. Si falta contexto para decidir entre correcciones distintas, pregunta.

Ejemplo: ante `nombre = NUL`, corrige sólo el literal:

```clrs
nombre = NULO
```

No cambies por ello la E/S, las funciones ni la estructura del programa.

Ante «La función «Longitud» es de «clrs.lib.std»…», agrega sólo la línea
`incluir "clrs.lib.std"` a la cabecera, después de los `incluir` que ya haya.

## Sintaxis que no pertenece a CLRS

No generes ni recomiendes como CLRS:

```text
PROCEDURE        END PROCEDURE
FUNCTION         END FUNCTION
CALL             WRITE             READ
NIL              NULL              BEGIN             END
THEN             ENDIF             WEND
var              let               const
{ }              ;                 :=                <-
```

Tampoco uses `import`, `require` ni `#include` (para usar una biblioteca u
otro archivo existe `incluir`), clases, tipos, promesas, `async`/`await`, APIs
de Node.js ni bibliotecas gráficas de otros lenguajes dentro del código CLRS.

## Ejemplo completo válido

```clrs
incluir "clrs.lib.std"

CalcularPromedio(datos[])
    suma = 0
    para i = 0 hasta Longitud(datos) - 1
        suma = suma + datos[i]
    retornar suma / Longitud(datos)

Principal()
    valores = [8, 9, 10]
    resultado = CalcularPromedio(valores)
    si resultado >= 9
        escribir "Promedio alto: ", resultado
    sino
        escribir "Promedio: ", resultado
```
