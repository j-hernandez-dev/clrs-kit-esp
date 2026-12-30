//! `clrs.lib.std`: archivos, matemáticas, cadenas y arreglos.

use crate::functions::{Function, Returns, any, function};

/// La función que da cuántos elementos tiene un arreglo, o cuántas letras una cadena.
pub const LENGTH: &str = "Longitud";

/// La función que quita los decimales de un número.
pub const FLOOR: &str = "Piso";

/// La función que añade un elemento al final de un arreglo.
pub const APPEND: &str = "Agregar";

/// La función que añade un elemento en una posición de un arreglo.
pub const INSERT: &str = "Insertar";

/// Las que cambian un arreglo o el disco, dan algo distinto cada vez o detienen el programa.
pub(crate) const WITH_EFFECTS: [&str; 13] = [
    "LeerArchivo",
    "ExisteArchivo",
    "PesoArchivo",
    "CrearArchivo",
    "EscribirArchivo",
    "EliminarArchivo",
    "Aleatorio",
    "Agregar",
    "Eliminar",
    "Insertar",
    "Ordenar",
    "Invertir",
    "LanzarError",
];

pub(crate) const FUNCTIONS: &[Function] = &[
    function("LeerArchivo", &[any("ruta")], Returns::Text).waiting(),
    function("ExisteArchivo", &[any("ruta")], Returns::Boolean).waiting(),
    function("PesoArchivo", &[any("ruta")], Returns::Number).waiting(),
    function("CrearArchivo", &[any("ruta")], Returns::Nothing).waiting(),
    function(
        "EscribirArchivo",
        &[any("ruta"), any("contenido")],
        Returns::Nothing,
    )
    .waiting(),
    function("EliminarArchivo", &[any("ruta")], Returns::Nothing).waiting(),
    function("Absoluto", &[any("numero")], Returns::Number),
    function("Minimo", &[any("a"), any("b")], Returns::Number),
    function("Maximo", &[any("a"), any("b")], Returns::Number),
    function("Redondear", &[any("numero")], Returns::Number),
    function("Piso", &[any("numero")], Returns::Number),
    function("RaizCuadrada", &[any("numero")], Returns::Number),
    function("RaizCubica", &[any("numero")], Returns::Number),
    function("Exponencial", &[any("numero")], Returns::Number),
    function("LogaritmoN", &[any("numero")], Returns::Number),
    function("Logaritmo10", &[any("numero")], Returns::Number),
    function("Logaritmo2", &[any("numero")], Returns::Number),
    function("Seno", &[any("radianes")], Returns::Number),
    function("Coseno", &[any("radianes")], Returns::Number),
    function("Tangente", &[any("radianes")], Returns::Number),
    function("Arcoseno", &[any("numero")], Returns::Number),
    function("Arcocoseno", &[any("numero")], Returns::Number),
    function("ARadianes", &[any("grados")], Returns::Number),
    function("AGrados", &[any("radianes")], Returns::Number),
    function("PI", &[], Returns::Number),
    function("E", &[], Returns::Number),
    function(
        "Aleatorio",
        &[any("minimo"), any("maximo")],
        Returns::Number,
    ),
    function("Promedio", &[any("arreglo")], Returns::Number),
    function("Suma", &[any("arreglo")], Returns::Number),
    function("Mediana", &[any("arreglo")], Returns::Number),
    function("Varianza", &[any("arreglo")], Returns::Number),
    function("Longitud", &[any("estructura")], Returns::Number),
    function(
        "CaracterEn",
        &[any("cadena"), any("posicion")],
        Returns::Text,
    ),
    function(
        "Subcadena",
        &[any("cadena"), any("inicio"), any("fin")],
        Returns::Text,
    ),
    function("AMayusculas", &[any("cadena")], Returns::Text),
    function("AMinusculas", &[any("cadena")], Returns::Text),
    function("Recortar", &[any("cadena")], Returns::Text),
    function(
        "Reemplazar",
        &[any("cadena"), any("viejo"), any("nuevo")],
        Returns::Text,
    ),
    function(
        "Dividir",
        &[any("cadena"), any("separador")],
        Returns::Array,
    ),
    function("EsCadenaNumerica", &[any("cadena")], Returns::Boolean),
    function("EsVacia", &[any("cadena")], Returns::Boolean),
    function(
        "EmpiezaCon",
        &[any("cadena"), any("texto")],
        Returns::Boolean,
    ),
    function(
        "TerminaCon",
        &[any("cadena"), any("texto")],
        Returns::Boolean,
    ),
    function("Agregar", &[any("arreglo"), any("valor")], Returns::Array),
    function("Eliminar", &[any("arreglo"), any("indice")], Returns::Array),
    function(
        "Insertar",
        &[any("arreglo"), any("indice"), any("valor")],
        Returns::Array,
    ),
    function("IndiceDe", &[any("arreglo"), any("valor")], Returns::Number),
    function(
        "Contiene",
        &[any("arreglo"), any("valor")],
        Returns::Boolean,
    ),
    function("Ordenar", &[any("arreglo")], Returns::Array),
    function("Invertir", &[any("arreglo")], Returns::Array),
    function("Copiar", &[any("arreglo")], Returns::Array),
    function("Unir", &[any("arreglo"), any("separador")], Returns::Text),
    function("EsNumero", &[any("valor")], Returns::Boolean),
    function("EsCadena", &[any("valor")], Returns::Boolean),
    function("EsLogico", &[any("valor")], Returns::Boolean),
    function("ANumero", &[any("valor")], Returns::Number),
    function("ACadena", &[any("valor")], Returns::Text),
    function("ALogico", &[any("valor")], Returns::Boolean),
    function("LanzarError", &[any("mensaje")], Returns::Never),
];
