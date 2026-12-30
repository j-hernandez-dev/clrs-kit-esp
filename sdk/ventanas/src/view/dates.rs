//! `SelectorFecha` y `SelectorHora`.

use clrs_vm::gui::{Calendar, TimePicker};
use egui::accesskit::Role;
use egui::{Align2, Color32, Key, Modifiers, Rect, Sense, Ui, UiBuilder, WidgetInfo, pos2, vec2};

use super::Drawing;
use super::pieces::{Arrows, Change, Look, Number, keep_arrows};
use crate::theme::{CONTROL, GROUP_CORNER, SMALL_TEXT, TEXT, bold, normal};

const MONTHS: [&str; 12] = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
];
const DAYS: [&str; 7] = ["lu", "ma", "mi", "ju", "vi", "sá", "do"];

const PADDING: f32 = 8.0;
const DAY: f32 = 36.0;
const DAY_HEIGHT: f32 = 32.0;
const NAMES: f32 = 25.0;
/// Lo que ocupa el número de cada semana.
const WEEK: f32 = 30.0;
/// Los campos de una hora y lo que hay entre ellos.
const PART: f32 = 104.0;
const COLON: f32 = 14.0;

pub const fn width(calendar: &Calendar) -> f32 {
    7.0 * DAY
        + 2.0 * PADDING
        + if calendar.shows_week_numbers {
            WEEK
        } else {
            0.0
        }
}

pub const fn height(calendar: &Calendar) -> f32 {
    2.0 * PADDING
        + if calendar.shows_heading {
            CONTROL + 4.0
        } else {
            0.0
        }
        + if calendar.shows_day_names { NAMES } else { 0.0 }
        // Siempre seis semanas: así no cambia de tamaño al pasar de un mes a otro.
        + 6.0 * DAY_HEIGHT
}

pub const fn time_width(has_seconds: bool) -> f32 {
    if has_seconds {
        3.0 * PART + 2.0 * COLON
    } else {
        2.0 * PART + COLON
    }
}

pub const fn days_in(year: i32, month: i32) -> i32 {
    match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Los días que hay desde el 1 de enero del año 1, que fue lunes, hasta una fecha.
const fn day_number([year, month, day]: [i32; 3]) -> i32 {
    let before = year - 1;
    let mut days = before * 365 + before / 4 - before / 100 + before / 400;
    let mut own = 1;

    while own < month {
        days += days_in(year, own);
        own += 1;
    }
    days + day - 1
}

/// La fecha que está a unos días de otra.
fn moved_by_days([mut year, mut month, day]: [i32; 3], days: i32) -> [i32; 3] {
    let mut day = day + days;

    while day < 1 {
        (year, month) = previous_month(year, month);
        day += days_in(year, month);
    }
    while day > days_in(year, month) {
        day -= days_in(year, month);
        month += 1;
        if month > 12 {
            (year, month) = (year + 1, 1);
        }
    }
    [year, month, day]
}

const fn previous_month(year: i32, month: i32) -> (i32, i32) {
    if month == 1 {
        (year - 1, 12)
    } else {
        (year, month - 1)
    }
}

/// La misma fecha de otro mes. Si no tiene ese día, su último.
fn moved_by_months([year, month, day]: [i32; 3], months: i32) -> [i32; 3] {
    let total = year * 12 + month - 1 + months;
    let (year, month) = (total.div_euclid(12), total.rem_euclid(12) + 1);

    [year, month, day.min(days_in(year, month))]
}

/// El número de la semana de una fecha: la primera del año es la que tiene su primer jueves.
fn week_number(date: [i32; 3]) -> i32 {
    let weekday = day_number(date).rem_euclid(7);
    let thursday = moved_by_days(date, 3 - weekday);

    (day_number(thursday) - day_number([thursday[0], 1, 1])) / 7 + 1
}

impl Drawing<'_> {
    pub fn calendar(&mut self, ui: &mut Ui, index: usize, area: Rect, calendar: &Calendar) {
        let id = Self::id(index).with("fecha");
        let colors = self.colors;
        // Si le sobra sitio, va en medio y con su tamaño.
        let body = Rect::from_center_size(
            area.center(),
            vec2(width(calendar), height(calendar)).min(area.size()),
        );
        let sense = self.sense(index, Sense::focusable_noninteractive());
        // Es una sola parada del tabulador: dentro se mueve con las flechas.
        let response = ui.interact(body, id, sense);
        let [year, month, day] = calendar.date;
        let mut picked = None;

        self.own(index, id);
        response.widget_info(|| {
            WidgetInfo::labeled(
                Role::Group,
                ui.is_enabled(),
                format!(
                    "{}: {day} de {} de {year}",
                    self.model.at(index).id,
                    month_name(month)
                ),
            )
        });
        self.frame(ui, body, colors.surface, colors.line, GROUP_CORNER);

        let inside = body.shrink(PADDING);
        let mut top = inside.min.y;

        if calendar.shows_heading {
            picked = self.calendar_heading(ui, id, inside, calendar.date);
            top += CONTROL + 4.0;
        }

        let left = inside.min.x
            + if calendar.shows_week_numbers {
                WEEK
            } else {
                0.0
            };

        if calendar.shows_day_names {
            for (column, name) in (0_u8..).zip(DAYS) {
                self.write(
                    ui,
                    pos2(
                        DAY.mul_add(f32::from(column) + 0.5, left),
                        top + NAMES / 2.0,
                    ),
                    Align2::CENTER_CENTER,
                    name,
                    normal(SMALL_TEXT),
                    colors.soft,
                );
            }
            top += NAMES;
        }

        let first = [year, month, 1];
        let start = moved_by_days(first, -day_number(first).rem_euclid(7));
        let mut grid = ui.new_child(UiBuilder::new().scope_id(id.with("días")).max_rect(body));

        for place in 0..42_u8 {
            let date = moved_by_days(start, i32::from(place));
            let (row, column) = (place / 7, place % 7);
            let cell = Rect::from_min_size(
                pos2(
                    DAY.mul_add(f32::from(column), left),
                    DAY_HEIGHT.mul_add(f32::from(row), top),
                ),
                vec2(DAY, DAY_HEIGHT),
            );

            if column == 0 && calendar.shows_week_numbers {
                self.write(
                    ui,
                    pos2(inside.min.x + WEEK / 2.0 - 4.0, cell.center().y),
                    Align2::CENTER_CENTER,
                    &week_number(date).to_string(),
                    normal(SMALL_TEXT),
                    colors.soft,
                );
            }
            if (1..=9999).contains(&date[0])
                && self.calendar_day(&mut grid, id, cell, date, calendar)
            {
                picked = Some(date);
                response.request_focus();
            }
        }
        if response.has_focus() {
            self.focus_ring(ui, body, &response, GROUP_CORNER);
            picked = picked.or_else(|| moved_by_keys(ui, id, calendar.date));
        }
        if let Some(date) = picked {
            self.act(move |model| model.pick_date(index, date));
        }
    }

    /// El mes y el año, con sus flechas. Da la fecha a la que se pasa.
    fn calendar_heading(
        &self,
        ui: &Ui,
        id: egui::Id,
        area: Rect,
        date: [i32; 3],
    ) -> Option<[i32; 3]> {
        const BUTTON: f32 = 28.0;

        let mut picked = None;
        let y = area.min.y + CONTROL / 2.0;

        self.write(
            ui,
            pos2(area.center().x, y),
            Align2::CENTER_CENTER,
            &format!("{} de {}", month_name(date[1]), date[0]),
            bold(TEXT),
            self.colors.text,
        );
        for (icon, name, x, months) in [
            ("go-first", "Año anterior", area.min.x, -12),
            ("pan-start", "Mes anterior", area.min.x + BUTTON, -1),
            ("pan-end", "Mes siguiente", area.max.x - 2.0 * BUTTON, 1),
            ("go-last", "Año siguiente", area.max.x - BUTTON, 12),
        ] {
            let place = Rect::from_min_size(pos2(x, y - BUTTON / 2.0), vec2(BUTTON, BUTTON));

            // Con el teclado se cambian con las teclas de página.
            if self
                .push_button(
                    ui,
                    id.with(icon),
                    place,
                    Sense::CLICK,
                    &Look::icon(icon, name),
                )
                .clicked()
            {
                picked = Some(moved_by_months(date, months));
            }
        }
        picked
    }

    /// Un día. Dice si se pulsó.
    fn calendar_day(
        &self,
        ui: &mut Ui,
        id: egui::Id,
        cell: Rect,
        date: [i32; 3],
        calendar: &Calendar,
    ) -> bool {
        let colors = self.colors;
        let [year, month, day] = date;
        let is_chosen = date == calendar.date;
        let is_here = month == calendar.date[1];
        let body = cell.shrink2(vec2(1.0, 0.0));
        let response = ui.interact(cell, id.with(date), Sense::CLICK);

        response.widget_info(|| {
            WidgetInfo::selected(
                Role::Button,
                ui.is_enabled(),
                is_chosen,
                format!("{day} de {} de {year}", month_name(month)),
            )
        });

        let fill = if is_chosen {
            colors.accent
        } else {
            self.fill_of(&response, Color32::TRANSPARENT)
        };
        let text = if is_chosen {
            colors.on_accent
        } else if is_here {
            colors.text
        } else {
            colors.soft
        };

        ui.painter().rect_filled(body, 4.0, fill);
        self.write(
            ui,
            body.center(),
            Align2::CENTER_CENTER,
            &day.to_string(),
            normal(TEXT),
            text,
        );
        // Un día marcado lleva un punto debajo.
        if is_here && calendar.marks.contains(&day) {
            ui.painter().circle_filled(
                pos2(body.center().x, body.max.y - 4.0),
                2.0,
                if is_chosen {
                    colors.on_accent
                } else {
                    colors.accent_text
                },
            );
        }
        response.clicked()
    }

    pub fn time_picker(&mut self, ui: &mut Ui, index: usize, area: Rect, picker: TimePicker) {
        let names = ["Hora", "Minuto", "Segundo"];
        let limits = [23, 59, 59];
        let mut left = area.min.x;

        for (part, name) in names.into_iter().enumerate().take(picker.parts().len()) {
            if part > 0 {
                self.write(
                    ui,
                    pos2(left - COLON / 2.0, area.center().y),
                    Align2::CENTER_CENTER,
                    ":",
                    bold(TEXT),
                    self.colors.text,
                );
            }

            let own = Rect::from_min_size(
                pos2(left, area.center().y - CONTROL / 2.0),
                vec2(PART, CONTROL),
            );
            let value = picker.time[part];
            let limit = limits[part];
            let number = Number {
                name,
                // Siempre con dos cifras.
                text: format!("{value:02}"),
                value: f64::from(value),
                range: [0.0, f64::from(limit)],
                is_numeric: true,
            };
            let id = Self::id(index).with(name);

            for change in self.number(ui, index, id, own, &number) {
                let next = match change {
                    // Después del último sigue el primero.
                    #[allow(clippy::cast_possible_truncation, reason = "son pocos pasos")]
                    Change::Steps(steps) => (value + steps as i32).rem_euclid(limit + 1),
                    Change::Typed { value: typed, .. } => typed.map_or(value, |typed| {
                        #[allow(clippy::cast_possible_truncation, reason = "ya tiene límites")]
                        (typed.clamp(0.0, f64::from(limit)).trunc() as i32)
                    }),
                };
                let mut time = picker.time;

                time[part] = next;
                self.act(move |model| model.pick_time(index, time));
            }
            left += PART + COLON;
        }
    }
}

fn month_name(month: i32) -> &'static str {
    usize::try_from(month - 1)
        .ok()
        .and_then(|month| MONTHS.get(month))
        .copied()
        .unwrap_or_default()
}

/// La fecha a la que llevan las flechas y las teclas de página.
fn moved_by_keys(ui: &Ui, id: egui::Id, date: [i32; 3]) -> Option<[i32; 3]> {
    keep_arrows(ui, id, Arrows::Both);

    let weekday = day_number(date).rem_euclid(7);

    ui.input_mut(|input| {
        let mut key = |modifiers, key| input.consume_key(modifiers, key);

        if key(Modifiers::CTRL, Key::PageUp) {
            Some(moved_by_months(date, -12))
        } else if key(Modifiers::CTRL, Key::PageDown) {
            Some(moved_by_months(date, 12))
        } else if key(Modifiers::NONE, Key::PageUp) {
            Some(moved_by_months(date, -1))
        } else if key(Modifiers::NONE, Key::PageDown) {
            Some(moved_by_months(date, 1))
        } else {
            [
                (Key::ArrowLeft, -1),
                (Key::ArrowRight, 1),
                (Key::ArrowUp, -7),
                (Key::ArrowDown, 7),
                (Key::Home, -weekday),
                (Key::End, 6 - weekday),
            ]
            .into_iter()
            .find(|(own, _)| key(Modifiers::NONE, *own))
            .map(|(_, days)| moved_by_days(date, days))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_move_across_months_and_years() {
        assert_eq!(moved_by_days([2024, 2, 28], 1), [2024, 2, 29]);
        assert_eq!(moved_by_days([2023, 2, 28], 1), [2023, 3, 1]);
        assert_eq!(moved_by_days([2026, 1, 1], -1), [2025, 12, 31]);
        assert_eq!(moved_by_months([2026, 1, 31], 1), [2026, 2, 28]);
        assert_eq!(moved_by_months([2026, 1, 15], -1), [2025, 12, 15]);
    }

    #[test]
    fn weeks_start_on_monday() {
        // 29 de diciembre de 2026: martes, en la semana 53.
        assert_eq!(day_number([2026, 12, 29]).rem_euclid(7), 1);
        assert_eq!(week_number([2026, 12, 29]), 53);
        assert_eq!(week_number([2027, 1, 4]), 1);
        assert_eq!(week_number([2025, 12, 29]), 1);
    }
}
