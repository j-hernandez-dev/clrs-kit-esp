//! Las ayudas de `clrs.lib.mem`.

use super::{Entry, entry};

pub(super) const ENTRIES: &[Entry] = &[
    entry(
        "Reservar",
        "Reserva un bloque de memoria y devuelve un puntero a su comienzo, o `NULO` \
         si no hay memoria. Sus elementos no tienen valor hasta que se les asigna \
         uno.\n\nEjemplo: `datos = Reservar(Entero32, 100)`. Se usa como un arreglo, \
         `datos[0] = 150`, y se libera con `Liberar(datos)`.",
    )
    .receiving(&[
        "Qué guarda cada elemento, como `Entero32`, o una estructura del programa.",
        "Cuántos elementos, no cuántos bytes. Sin ella, uno.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "ReservarEnCero",
        "Lo mismo que `Reservar`, con todos sus elementos en cero, `FALSO` o `NULO`.",
    )
    .receiving(&[
        "Qué guarda cada elemento, como `Entero32`, o una estructura del programa.",
        "Cuántos elementos, no cuántos bytes. Sin ella, uno.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "ReservarAlineado",
        "Lo mismo que `Reservar`, en una dirección múltiplo de `alineacion`.",
    )
    .receiving(&[
        "Qué guarda cada elemento, como `Entero32`, o una estructura del programa.",
        "Cuántos elementos, no cuántos bytes.",
        "Una potencia de dos, como `64`.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "Redimensionar",
        "Cambia el tamaño de un bloque y conserva los elementos que caben. Devuelve \
         otro puntero: los anteriores dejan de servir, aunque el bloque no se mueva. \
         Si no hay memoria devuelve `NULO` y el bloque sigue como estaba.",
    )
    .receiving(&[
        "El puntero que devolvió la reserva.",
        "Cuántos elementos tendrá.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "Liberar",
        "Libera un bloque. Después no se puede usar ningún puntero a él. Con `NULO` \
         no hace nada.",
    )
    .receiving(&["El puntero que devolvió la reserva."]),
    entry(
        "Direccion",
        "Devuelve un puntero a una posición de un bloque o a un campo.\n\nEjemplo: `p \
         = Direccion(datos[2])`. Después, `*p` es lo mismo que `datos[2]`, y `p + 1` \
         apunta a `datos[3]`.",
    )
    .receiving(&["Una posición de un bloque, como `datos[2]`, o un campo, como `nodo.clave`."])
    .returning("Puntero"),
    entry(
        "Tamano",
        "Los bytes que ocupa un tipo, una estructura o un bloque. Los de una \
         estructura incluyen los que quedan sin usar entre sus campos.",
    )
    .receiving(&["Un tipo, una estructura o el puntero que devolvió una reserva."]),
    entry(
        "Alineacion",
        "De qué número debe ser múltiplo la dirección de un tipo. La de una \
         estructura es la mayor de sus campos.",
    )
    .receiving(&["Qué guarda cada elemento, como `Entero32`, o una estructura del programa."]),
    entry(
        "Desplazamiento",
        "En qué byte de la estructura empieza un campo.",
    )
    .receiving(&["Una estructura y uno de sus campos, como `Nodo.siguiente`."]),
    entry(
        "CopiarMemoria",
        "Copia elementos de un bloque a otro del mismo tipo. Las dos zonas no pueden \
         pisarse: para eso está `MoverMemoria`.",
    )
    .receiving(&[
        "Un puntero al primer elemento que se escribe.",
        "Un puntero al primer elemento que se copia.",
        "Cuántos elementos, no cuántos bytes.",
    ]),
    entry(
        "MoverMemoria",
        "Copia elementos aunque las dos zonas se pisen, por ejemplo para desplazarlos \
         dentro de un bloque.",
    )
    .receiving(&[
        "Un puntero al primer elemento que se escribe.",
        "Un puntero al primer elemento que se copia.",
        "Cuántos elementos, no cuántos bytes.",
    ]),
    entry(
        "RellenarMemoria",
        "Guarda el mismo valor en varios elementos.",
    )
    .receiving(&[
        "Un puntero al primer elemento que se escribe.",
        "El valor que se guarda en cada elemento.",
        "Cuántos elementos, no cuántos bytes.",
    ]),
    entry(
        "CompararMemoria",
        "Compara elementos en orden: `0` si son iguales; si no, `-1` o `1` según cuál \
         es menor en la primera diferencia.",
    )
    .receiving(&[
        "Un puntero al comienzo de la primera zona.",
        "Un puntero al comienzo de la segunda.",
        "Cuántos elementos, no cuántos bytes.",
    ]),
    entry(
        "BuscarEnMemoria",
        "Busca un valor y devuelve un puntero al primer elemento que lo tiene, o \
         `NULO`.",
    )
    .receiving(&[
        "Un puntero al primer elemento donde se busca.",
        "El valor que se busca.",
        "Cuántos elementos, no cuántos bytes.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "ReservarConPropiedad",
        "Reserva un bloque con un dueño: la variable donde se guarda, o un campo o \
         una posición de otro bloque con propiedad. Se libera solo cuando su dueño \
         termina o recibe otro valor. Sus elementos no tienen valor hasta que se les \
         asigna uno. Si no hay memoria, el programa se detiene.\n\nEjemplo: `a = \
         ReservarConPropiedad(Entero32, 100)`. Con `b = a` tendría dos dueños y es un \
         error: se elige entre `b = Transferir(a)`, `b = Prestar(a)` y `b = \
         Clonar(a)`.",
    )
    .receiving(&[
        "Qué guarda cada elemento, como `Entero32`, o una estructura del programa.",
        "Cuántos elementos, no cuántos bytes. Sin ella, uno.",
    ])
    .returning("Puntero"),
    entry(
        "Transferir",
        "Pasa la propiedad de un bloque a quien recibe el resultado. Después, la \
         variable ya no se puede usar hasta que se le asigna otro valor; un campo o \
         una posición queda en `NULO`. Con `NULO` devuelve `NULO`.\n\nEjemplo: \
         `Guardar(Transferir(a))`.",
    )
    .receiving(&["La variable, el campo o la posición que tiene la propiedad."])
    .returning("Puntero o NULO"),
    entry(
        "Clonar",
        "Crea otro bloque con propiedad y el mismo contenido. También clona lo que el \
         bloque posee, como el resto de una lista. Con `NULO` devuelve `NULO`.",
    )
    .receiving(&["Un bloque con propiedad."])
    .returning("Puntero o NULO"),
    entry(
        "Prestar",
        "Presta un bloque para leerlo, sin que cambie de dueño. Puede haber varios a \
         la vez, y mientras duran nadie puede cambiarlo. Termina con la variable que \
         lo guarda. Con `NULO` devuelve `NULO`.\n\nEjemplo: \
         `MostrarLista(Prestar(a))`. Para recorrer una lista: `actual = \
         Prestar(actual.siguiente)`.",
    )
    .receiving(&["Un bloque con propiedad, algo que posee u otro préstamo."])
    .returning("Puntero o NULO"),
    entry(
        "PrestarMutable",
        "Presta un bloque para leerlo y cambiarlo. Es el único mientras dura: ni \
         siquiera su dueño puede usarlo. Termina con la variable que lo guarda. Con \
         `NULO` devuelve `NULO`.\n\nEjemplo: `OrdenarLista(PrestarMutable(a))`.",
    )
    .receiving(&["Un bloque con propiedad, algo que posee u otro préstamo."])
    .returning("Puntero o NULO"),
    entry(
        "FinalizarPrestamo",
        "Termina un préstamo antes que su variable, para que el dueño pueda volver a \
         usar el bloque. Con `NULO` no hace nada.",
    )
    .receiving(&["La variable que guarda el préstamo."]),
    entry(
        "ReservarCompartido",
        "Reserva un bloque que puede tener varios dueños. Se libera solo cuando \
         desaparece el último, y todos pueden leerlo y cambiarlo. Si no hay memoria, \
         el programa se detiene.\n\nEjemplo: `a = ReservarCompartido(Entero32)` y \
         después `b = Compartir(a)`.",
    )
    .receiving(&[
        "Qué guarda cada elemento, como `Entero32`, o una estructura del programa.",
        "Cuántos elementos, no cuántos bytes. Sin ella, uno.",
    ])
    .returning("Puntero"),
    entry(
        "Compartir",
        "Añade un dueño a un bloque compartido. Con `NULO` devuelve `NULO`.",
    )
    .receiving(&[
        "Un bloque de `ReservarCompartido`, por medio de un dueño, un préstamo o una \
         referencia débil.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "ContarReferencias",
        "Cuántos dueños tiene un bloque compartido. Las referencias débiles no \
         cuentan.",
    )
    .receiving(&[
        "Un bloque de `ReservarCompartido`, por medio de un dueño, un préstamo o una \
         referencia débil.",
    ]),
    entry(
        "ReferenciaDebil",
        "Apunta a un bloque compartido sin ser su dueño, para que dos bloques puedan \
         señalarse sin que ninguno se quede sin liberar. Se usa como un puntero y se \
         copia con `=`. Con `NULO` devuelve `NULO`.\n\nEjemplo: `hijo.padre = \
         ReferenciaDebil(padre)`.",
    )
    .receiving(&[
        "Un bloque de `ReservarCompartido`, por medio de un dueño, un préstamo o una \
         referencia débil.",
    ])
    .returning("Puntero o NULO"),
    entry(
        "EstaVigente",
        "`VERDAD` si el bloque al que apunta una referencia débil todavía existe. Con \
         `NULO` devuelve `FALSO`.",
    )
    .receiving(&["Una referencia débil."]),
    entry(
        "MemoriaEnUso",
        "Los bytes reservados y sin liberar en ese momento.",
    ),
    entry(
        "PicoMemoria",
        "El máximo de bytes sin liberar a la vez desde que empezó el programa.",
    ),
];
