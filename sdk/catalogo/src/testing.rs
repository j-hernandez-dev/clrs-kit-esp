//! `clrs.lib.tst`: las pruebas de un programa.

use crate::functions::{Function, Returns, any, function};

/// Comprueba que una función falla. La recibe con sus argumentos en un arreglo.
pub const ASSERT_ERROR: &str = "AfirmarError";

pub(crate) const FUNCTIONS: &[Function] = &[
    function(
        "AfirmarIgual",
        &[any("esperado"), any("obtenido")],
        Returns::Nothing,
    ),
    function(
        "AfirmarDistinto",
        &[any("noEsperado"), any("obtenido")],
        Returns::Nothing,
    ),
    function("AfirmarVerdadero", &[any("condicion")], Returns::Nothing),
    function("AfirmarFalso", &[any("condicion")], Returns::Nothing),
    function(
        "AfirmarAproximado",
        &[any("esperado"), any("obtenido"), any("tolerancia")],
        Returns::Nothing,
    ),
    function(
        "AfirmarContiene",
        &[any("elemento"), any("coleccion")],
        Returns::Nothing,
    ),
    function(
        "AfirmarError",
        &[any("funcion"), any("argumentos")],
        Returns::Text,
    )
    .waiting(),
    function("FallarPrueba", &[any("mensaje")], Returns::Never),
    function("OmitirPrueba", &[any("motivo")], Returns::Never),
    function("PrepararEntrada", &[any("lineas")], Returns::Nothing),
    function("ObtenerSalida", &[], Returns::Array),
];
