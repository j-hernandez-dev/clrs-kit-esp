//! Los cuatro componentes que no tenía la 3.0.0: `SelectorColor`, `BotonMenu`, `BarraEstado` y `Medidor`.
//!
//! No hay con qué compararlos, así que se comprueban con lo que dice su diseño, `docs/sdk/componentes-nuevos.md`.

use clrs_vm::gui::{Callback, Datum, Model, Notice, Outcome, Problem};

fn text(text: &str) -> Datum {
    Datum::Text(text.to_owned())
}

fn model() -> Model {
    Model::new(None, [2000, 1, 1], false)
}

fn call(model: &mut Model, name: &str, arguments: &[Datum]) -> Result<Datum, Problem> {
    match model.perform(name, arguments)? {
        Outcome::Value(value) => Ok(value),
        other => panic!("{name} no da un valor, sino {other:?}"),
    }
}

fn get(model: &mut Model, id: &str, property: &str) -> Datum {
    call(model, "Obtener", &[text(id), text(property)]).expect("se puede consultar")
}

fn set(model: &mut Model, id: &str, property: &str, value: Datum) -> Result<Datum, Problem> {
    call(model, "Establecer", &[text(id), text(property), value])
}

/// De qué se avisó con la última función.
fn told(model: &mut Model) -> Vec<Vec<Datum>> {
    model
        .take_provoked()
        .into_iter()
        .filter_map(|notice| match notice {
            Notice::Event { values, .. } => Some(values),
            _ => None,
        })
        .collect()
}

const CALLBACK: Callback = Callback {
    id: 0,
    parameters: 1,
    can_wait: false,
};

#[test]
fn they_start_as_designed() {
    let mut model = model();
    let options = Datum::Array(vec![text("Uno")]);
    let number = Datum::Number;

    call(&mut model, "SelectorColor", &[text("color")]).unwrap();
    call(
        &mut model,
        "BotonMenu",
        &[text("menu"), text("Más"), options.clone()],
    )
    .unwrap();
    call(&mut model, "BarraEstado", &[text("estado")]).unwrap();
    call(
        &mut model,
        "Medidor",
        &[text("nivel"), number(5.0), number(20.0)],
    )
    .unwrap();

    for (id, property, value) in [
        ("color", "color", text("#000000")),
        ("menu", "texto", text("Más")),
        ("menu", "icono", Datum::Null),
        ("menu", "marco", Datum::Boolean(true)),
        ("menu", "opciones", options),
        ("estado", "texto", text("")),
        ("nivel", "valor", number(5.0)),
        ("nivel", "minimo", number(5.0)),
        ("nivel", "maximo", number(20.0)),
        ("nivel", "bajo", Datum::Null),
        ("nivel", "alto", Datum::Null),
        ("nivel", "optimo", Datum::Null),
        ("nivel", "nivel", text("normal")),
        ("nivel", "texto", Datum::Null),
        ("nivel", "mostrar_texto", Datum::Boolean(false)),
        ("nivel", "orientacion", text("horizontal")),
        // Y lo que tienen todos los que se ven.
        ("nivel", "visible", Datum::Boolean(true)),
        ("color", "enfocable", Datum::Boolean(true)),
        ("estado", "enfocable", Datum::Boolean(false)),
    ] {
        assert_eq!(get(&mut model, id, property), value, "{id}.{property}");
    }
    assert_eq!(
        set(&mut model, "nivel", "nivel", text("critico")),
        Err(Problem::ReadOnly)
    );
    // Un texto y un icono se sustituyen, como en `Boton`.
    set(&mut model, "menu", "icono", text("edit-copy")).unwrap();
    assert_eq!(get(&mut model, "menu", "texto"), text(""));
    set(&mut model, "menu", "texto", text("Otro")).unwrap();
    assert_eq!(get(&mut model, "menu", "icono"), Datum::Null);
}

#[test]
fn a_range_cannot_be_empty() {
    for (minimum, maximum) in [(1.0, 1.0), (2.0, 1.0)] {
        let arguments = [
            text("nivel"),
            Datum::Number(minimum),
            Datum::Number(maximum),
        ];

        assert_eq!(
            call(&mut model(), "Medidor", &arguments),
            Err(Problem::InvalidArgument)
        );
    }
}

#[test]
fn a_color_tells_when_it_changes() {
    let mut model = model();

    call(&mut model, "SelectorColor", &[text("color")]).unwrap();
    model
        .connect(&text("color"), &text("color_cambiado"), CALLBACK)
        .unwrap();
    for (color, tells) in [
        ("#1f6cc9", true),
        // El mismo, escrito de otra forma.
        ("#1F6CC9", false),
        ("#000000", true),
    ] {
        set(&mut model, "color", "color", text(color)).unwrap();

        let expected = tells.then(|| vec![text(&color.to_uppercase())]);

        assert_eq!(told(&mut model), Vec::from_iter(expected), "{color}");
    }
    for wrong in [text("rojo"), text("#12345"), text(""), Datum::Null] {
        assert_eq!(
            set(&mut model, "color", "color", wrong),
            Err(Problem::InvalidValue)
        );
    }
    assert_eq!(get(&mut model, "color", "color"), text("#000000"));
    assert_eq!(told(&mut model), Vec::<Vec<Datum>>::new());
}

#[test]
fn each_one_goes_where_it_can() {
    let mut model = model();
    let options = || Datum::Array(vec![text("Uno")]);
    let number = Datum::Number;

    for (name, id, others) in [
        ("BarraEstado", "estado", vec![]),
        ("BarraHerramientas", "barra", vec![]),
        ("BarraMenu", "menus", vec![]),
        ("Etiqueta", "etiqueta", vec![text("")]),
        ("BarraProgreso", "progreso", vec![]),
        ("IndicadorCarga", "carga", vec![]),
        ("Medidor", "medidor", vec![number(0.0), number(1.0)]),
        ("Separador", "linea", vec![text("vertical")]),
        ("Boton", "boton", vec![text("")]),
        ("CampoEntrada", "campo", vec![]),
        ("SelectorColor", "color", vec![]),
        ("BotonMenu", "boton_menu", vec![text(""), options()]),
        ("BarraEstado", "otra", vec![]),
    ] {
        call(&mut model, name, &[&[text(id)], others.as_slice()].concat()).unwrap();
    }

    let mut append = |parent: &str, child: &str| {
        call(&mut model, "Anexar", &[text(parent), text(child)]).map(drop)
    };

    // Una barra de estado sólo informa.
    for child in ["etiqueta", "progreso", "carga", "medidor", "linea"] {
        assert_eq!(append("estado", child), Ok(()), "{child}");
    }
    for child in ["boton", "campo", "color", "boton_menu", "otra"] {
        assert_eq!(append("estado", child), Err(Problem::WrongType), "{child}");
    }
    assert_eq!(append("barra", "boton_menu"), Ok(()));
    assert_eq!(append("barra", "color"), Err(Problem::WrongType));
    assert_eq!(append("menus", "boton_menu"), Err(Problem::WrongType));
    assert_eq!(append("estado", "etiqueta"), Err(Problem::ParentConflict));
}

/// Números al azar que siempre son los mismos.
struct Dice(u64);

impl Dice {
    fn below(&mut self, limit: u64) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) % limit
    }
}

/// Lo que dice el diseño de un medidor, escrito de otra forma: con listas y no con distancias.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Design {
    value: i64,
    range: (i64, i64),
    low: Option<i64>,
    high: Option<i64>,
    best: Option<i64>,
}

impl Design {
    fn is_valid(&self) -> bool {
        let mut order = vec![self.range.0];

        order.extend(self.low);
        order.extend(self.high);
        order.push(self.range.1);
        self.range.0 != self.range.1
            && order.is_sorted()
            && self
                .best
                .is_none_or(|best| (self.range.0..=self.range.1).contains(&best))
    }

    fn zone(&self, value: i64) -> &'static str {
        if self.low.is_some_and(|low| value < low) {
            "baja"
        } else if self.high.is_some_and(|high| value > high) {
            "alta"
        } else {
            "media"
        }
    }

    fn level(&self) -> &'static str {
        if self.low.is_none() && self.high.is_none() {
            return "normal";
        }
        match (
            self.zone(self.value),
            self.best.map_or("media", |best| self.zone(best)),
        ) {
            (own, good) if own == good => "normal",
            ("baja", "alta") | ("alta", "baja") => "critico",
            _ => "atencion",
        }
    }
}

#[test]
fn a_meter_follows_its_design() {
    let mut dice = Dice(12);
    let mut levels = [0; 3];
    let mut rejected = 0;

    for _ in 0..200 {
        let mut model = model();
        let mut design = Design {
            value: 0,
            range: (0, 10),
            low: None,
            high: None,
            best: None,
        };

        call(
            &mut model,
            "Medidor",
            &[text("m"), Datum::Number(0.0), Datum::Number(10.0)],
        )
        .unwrap();
        for _ in 0..60 {
            let number = i64::try_from(dice.below(18)).unwrap() - 3;
            let optional = (dice.below(5) > 0).then_some(number);
            let mut next = design;
            let (property, given) = match dice.below(6) {
                0 => {
                    next.value = number;
                    ("valor", Some(number))
                }
                1 => {
                    next.range.0 = number;
                    ("minimo", Some(number))
                }
                2 => {
                    next.range.1 = number;
                    ("maximo", Some(number))
                }
                3 => {
                    next.low = optional;
                    ("bajo", optional)
                }
                4 => {
                    next.high = optional;
                    ("alto", optional)
                }
                _ => {
                    next.best = optional;
                    ("optimo", optional)
                }
            };
            let is_outside =
                property == "valor" && !(next.range.0..=next.range.1).contains(&next.value);
            #[allow(clippy::cast_precision_loss, reason = "son números pequeños")]
            let datum =
                |value: Option<i64>| value.map_or(Datum::Null, |value| Datum::Number(value as f64));
            let result = set(&mut model, "m", property, datum(given));

            if next.is_valid() && !is_outside {
                next.value = next.value.clamp(next.range.0, next.range.1);
                design = next;
                assert_eq!(
                    result,
                    Ok(Datum::Null),
                    "{property} = {given:?}: {design:?}"
                );
            } else {
                rejected += 1;
                assert_eq!(
                    result,
                    Err(Problem::InvalidValue),
                    "{property} = {given:?}: {design:?}"
                );
            }
            // Lo que falla no cambia nada, y lo que no, cambia sólo lo suyo.
            for (property, value) in [
                ("valor", Some(design.value)),
                ("minimo", Some(design.range.0)),
                ("maximo", Some(design.range.1)),
                ("bajo", design.low),
                ("alto", design.high),
                ("optimo", design.best),
            ] {
                assert_eq!(get(&mut model, "m", property), datum(value), "{design:?}");
            }
            assert_eq!(
                get(&mut model, "m", "nivel"),
                text(design.level()),
                "{design:?}"
            );
            levels[["normal", "atencion", "critico"]
                .iter()
                .position(|&level| level == design.level())
                .unwrap()] += 1;
        }
    }
    // Se probó de todo.
    assert!(levels.iter().all(|&count| count > 200), "{levels:?}");
    assert!(rejected > 1000, "{rejected}");
}
