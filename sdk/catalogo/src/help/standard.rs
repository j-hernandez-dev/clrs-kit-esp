//! Las ayudas de `clrs.lib.std`. Las que no dicen cuánto cuestan cuestan siempre lo mismo.

use super::{Entry, entry};

pub(super) const ENTRIES: &[Entry] = &[
    entry("LeerArchivo", "Lee el contenido de un archivo.").costing("O(n)"),
    entry("ExisteArchivo", "Determina si un archivo existe."),
    entry("PesoArchivo", "Obtiene el tamaño de un archivo en bytes."),
    entry("CrearArchivo", "Crea un archivo vacío."),
    entry(
        "EscribirArchivo",
        "Agrega contenido al final de un archivo.",
    )
    .costing("O(m)"),
    entry("EliminarArchivo", "Elimina un archivo."),
    entry("Absoluto", "Obtiene el valor absoluto de un número."),
    entry("Minimo", "Obtiene el menor de dos números."),
    entry("Maximo", "Obtiene el mayor de dos números."),
    entry("Redondear", "Redondea un número al entero más cercano."),
    entry("Piso", "Obtiene el entero inferior de un número."),
    entry("RaizCuadrada", "Calcula la raíz cuadrada de un número."),
    entry("RaizCubica", "Calcula la raíz cúbica de un número."),
    entry(
        "Exponencial",
        "Calcula el número de Euler elevado al valor indicado.",
    ),
    entry("LogaritmoN", "Calcula el logaritmo natural."),
    entry("Logaritmo10", "Calcula el logaritmo en base 10."),
    entry("Logaritmo2", "Calcula el logaritmo en base 2."),
    entry("Seno", "Calcula el seno de un ángulo en radianes."),
    entry("Coseno", "Calcula el coseno de un ángulo en radianes."),
    entry("Tangente", "Calcula la tangente de un ángulo en radianes."),
    entry("Arcoseno", "Calcula el arcoseno."),
    entry("Arcocoseno", "Calcula el arcocoseno."),
    entry("ARadianes", "Convierte grados a radianes."),
    entry("AGrados", "Convierte radianes a grados."),
    entry("PI", "Obtiene el valor de π."),
    entry("E", "Obtiene el número de Euler."),
    entry("Aleatorio", "Genera un número aleatorio entre dos límites."),
    entry("Promedio", "Calcula el promedio de un arreglo de números.").costing("O(n)"),
    entry("Suma", "Calcula la suma de un arreglo de números.").costing("O(n)"),
    entry("Mediana", "Calcula la mediana de un arreglo de números.").costing("O(n log n)"),
    entry("Varianza", "Calcula la varianza de un arreglo de números.").costing("O(n)"),
    entry(
        "Longitud",
        "Obtiene la longitud de una cadena o un arreglo.",
    ),
    entry("CaracterEn", "Obtiene el carácter ubicado en una posición."),
    entry("Subcadena", "Obtiene una subcadena dentro de un rango.").costing("O(k)"),
    entry("AMayusculas", "Convierte una cadena a mayúsculas.").costing("O(n)"),
    entry("AMinusculas", "Convierte una cadena a minúsculas.").costing("O(n)"),
    entry("Recortar", "Elimina los espacios al inicio y al final.").costing("O(n)"),
    entry("Reemplazar", "Reemplaza todas las apariciones de un texto.").costing("O(n)"),
    entry("Dividir", "Divide una cadena utilizando un separador.").costing("O(n)"),
    entry(
        "EsCadenaNumerica",
        "Determina si una cadena representa un número.",
    )
    .costing("O(n)"),
    entry("EsVacia", "Determina si una cadena está vacía."),
    entry(
        "EmpiezaCon",
        "Determina si una cadena comienza con otro texto.",
    )
    .costing("O(m)"),
    entry(
        "TerminaCon",
        "Determina si una cadena termina con otro texto.",
    )
    .costing("O(m)"),
    entry("Agregar", "Agrega un elemento al final de un arreglo."),
    entry("Eliminar", "Elimina el elemento ubicado en un índice.").costing("O(n)"),
    entry("Insertar", "Inserta un elemento en un índice determinado.").costing("O(n)"),
    entry(
        "IndiceDe",
        "Obtiene el índice de un elemento en un arreglo.",
    )
    .costing("O(n)"),
    entry("Contiene", "Determina si un arreglo contiene un elemento.").costing("O(n)"),
    entry("Ordenar", "Ordena un arreglo de forma ascendente.").costing("O(n log n)"),
    entry(
        "Invertir",
        "Invierte el orden de los elementos de un arreglo.",
    )
    .costing("O(n)"),
    entry(
        "Copiar",
        "Crea una copia independiente de un arreglo y de todos los que contiene.",
    )
    .costing("O(n)"),
    entry(
        "Unir",
        "Une los elementos de un arreglo mediante un separador.",
    )
    .costing("O(n)"),
    entry("EsNumero", "Determina si un valor es de tipo número."),
    entry("EsCadena", "Determina si un valor es de tipo cadena."),
    entry("EsLogico", "Determina si un valor es de tipo lógico."),
    entry("ANumero", "Convierte un valor a número."),
    entry("ACadena", "Convierte un valor a cadena."),
    entry("ALogico", "Convierte un valor a lógico."),
    entry(
        "LanzarError",
        "Interrumpe el programa con un error definido por el usuario.",
    ),
];
