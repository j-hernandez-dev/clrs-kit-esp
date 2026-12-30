//! Las ayudas de `clrs.lib.tst`.

use super::{Entry, entry};

pub(super) const ENTRIES: &[Entry] = &[
    entry(
        "AfirmarIgual",
        "Afirma que los dos valores son iguales. En los arreglos compara todo el \
         contenido, también el de los anidados.",
    )
    .receiving(&[
        "El valor correcto. Va primero.",
        "El valor que produjo el código que se prueba.",
    ]),
    entry(
        "AfirmarDistinto",
        "Afirma que los dos valores son distintos. En los arreglos compara todo el \
         contenido, también el de los anidados.",
    )
    .receiving(&[
        "El valor que no debe aparecer. Va primero.",
        "El valor que produjo el código que se prueba.",
    ]),
    entry("AfirmarVerdadero", "Afirma que la condición es `VERDAD`.").receiving(&[
        "Una comparación, una variable lógica o una llamada que devuelve un valor \
         lógico.",
    ]),
    entry("AfirmarFalso", "Afirma que la condición es `FALSO`.").receiving(&[
        "Una comparación, una variable lógica o una llamada que devuelve un valor \
         lógico.",
    ]),
    entry(
        "AfirmarAproximado",
        "Afirma que la diferencia entre dos números no supera la tolerancia. Es para \
         números con decimales, que rara vez son exactamente iguales: `0.1 + 0.2` no \
         es `0.3`.",
    )
    .receiving(&[
        "El valor correcto. Va primero.",
        "El valor que produjo el código que se prueba.",
        "La diferencia máxima que se admite, por ejemplo `0.001`.",
    ]),
    entry(
        "AfirmarContiene",
        "Afirma que un arreglo tiene el elemento, o que una cadena tiene el texto.",
    )
    .receiving(&[
        "El elemento del arreglo o el texto de la cadena.",
        "El arreglo o la cadena donde se busca.",
    ]),
    entry(
        "AfirmarError",
        "Llama a la función y afirma que se produce un error. Devuelve el mensaje del \
         error.\n\nEjemplo: `AfirmarError(Retirar, [100, 500])`.",
    )
    .receiving(&[
        "El nombre de la función, sin paréntesis.",
        "Un arreglo con sus argumentos; vacío si no recibe ninguno.",
    ]),
    entry(
        "FallarPrueba",
        "Hace fallar la prueba con un mensaje. Es para los lugares a los que no se \
         debe llegar.",
    )
    .receiving(&["Por qué falla la prueba."]),
    entry(
        "OmitirPrueba",
        "Termina la prueba sin aprobarla ni fallarla.",
    )
    .receiving(&["Por qué se omite la prueba."]),
    entry(
        "PrepararEntrada",
        "Prepara lo que recibirán los siguientes `leer`, en lugar de pedirlo en la \
         terminal. Sustituye a la preparación anterior.\n\nEjemplo: \
         `PrepararEntrada([\"Ana\", 30])`.",
    )
    .receiving(&[
        "Un arreglo con un elemento por cada dato, en el orden en que se leen: \
         cadenas, números o valores lógicos.",
    ]),
    entry(
        "ObtenerSalida",
        "Obtiene las líneas escritas con `escribir` hasta ese momento, en un arreglo \
         de cadenas.",
    ),
];
