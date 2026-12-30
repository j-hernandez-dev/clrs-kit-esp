//! `CuadroLista` y `Tabla`.

use std::collections::BTreeSet;

use clrs_vm::gui::{Datum, List, Selection, SelectionMode, Table};
use egui::accesskit::Role;
use egui::{
    Align2, Color32, Context, Id, Key, Modifiers, Rect, Response, Sense, Stroke, Ui, UiBuilder,
    WidgetInfo, pos2, vec2,
};

use super::Drawing;
use super::pieces::{Arrows, keep_arrows, mark_selected, zone};
use crate::layout::Insets;
use crate::theme::{CONTROL, GROUP_CORNER, TABLE_ROW, TEXT, bold, normal};

/// Lo que hay entre el borde de una lista y sus filas.
pub const BORDER: f32 = 5.0;
/// Lo que se deja a los lados del texto de una celda.
const CELL: f32 = 10.0;
/// Lo más estrecha y lo más ancha que es una columna por su cuenta.
const COLUMN: [f32; 2] = [60.0, 280.0];

/// Lo que se deja alrededor del componente de una fila.
pub const fn row_insets(has_line: bool) -> Insets {
    Insets {
        start: [BORDER + 10.0, if has_line { 5.0 } else { 4.0 }],
        end: [BORDER + 10.0, 4.0],
    }
}

/// Lo que se ve en una celda: lo mismo que muestra `escribir`.
fn cell_text(value: &Datum) -> String {
    match value {
        Datum::Null | Datum::Array(_) => "NULO".to_owned(),
        Datum::Boolean(true) => "VERDAD".to_owned(),
        Datum::Boolean(false) => "FALSO".to_owned(),
        Datum::Number(number) => clrs_vm::gui::number_text(*number),
        Datum::Text(text) => text.clone(),
    }
}

/// El ancho natural de cada columna: el de su título y sus primeras filas.
fn column_widths(context: &Context, table: &Table) -> Vec<f32> {
    const LOOKED: usize = 50;

    let width = |text: String, font| {
        context.fonts_mut(|fonts| {
            fonts
                .layout_no_wrap(text, font, Color32::PLACEHOLDER)
                .size()
                .x
        })
    };

    table
        .columns
        .iter()
        .enumerate()
        .map(|(column, title)| {
            table
                .rows()
                .iter()
                .take(LOOKED)
                .map(|row| width(cell_text(&row[column]), normal(TEXT)))
                .fold(width(title.clone(), bold(TEXT)), f32::max)
        })
        .map(|own| (own.ceil() + 2.0 * CELL + 8.0).clamp(COLUMN[0], COLUMN[1]))
        .collect()
}

pub fn table_width(context: &Context, table: &Table) -> crate::layout::Size {
    let widths = column_widths(context, table);

    #[allow(clippy::cast_precision_loss, reason = "no hay tantas columnas")]
    crate::layout::Size::new(
        (COLUMN[0] * widths.len() as f32).clamp(COLUMN[0], 240.0) + 2.0,
        widths.iter().sum::<f32>().max(120.0) + 2.0,
    )
}

/// Lo que se elige al pulsar una fila, según las teclas que se mantienen.
fn picked(selection: &Selection, row: usize, anchor: usize, modifiers: Modifiers) -> Vec<usize> {
    let mut rows: BTreeSet<_> = selection.rows().clone();

    match selection.mode {
        SelectionMode::None => Vec::new(),
        // `Ctrl` quita la elegida.
        SelectionMode::Single if modifiers.command && rows.contains(&row) => Vec::new(),
        SelectionMode::Single | SelectionMode::Browse => vec![row],
        SelectionMode::Multiple if modifiers.shift => (anchor.min(row)..=anchor.max(row)).collect(),
        SelectionMode::Multiple if modifiers.command => {
            if !rows.remove(&row) {
                rows.insert(row);
            }
            rows.into_iter().collect()
        }
        SelectionMode::Multiple => vec![row],
    }
}

/// A qué fila llevan las teclas.
fn row_by_keys(ui: &Ui, id: Id, row: usize, count: usize, page: usize) -> Option<usize> {
    keep_arrows(ui, id, Arrows::Vertical);

    let last = count.checked_sub(1)?;

    ui.input(|input| {
        [
            (Key::ArrowDown, (row + 1).min(last)),
            (Key::ArrowUp, row.saturating_sub(1)),
            (Key::PageDown, (row + page).min(last)),
            (Key::PageUp, row.saturating_sub(page)),
            (Key::Home, 0),
            (Key::End, last),
        ]
        .into_iter()
        .find(|(key, _)| input.key_pressed(*key))
        .map(|(_, row)| row)
    })
}

impl Drawing<'_> {
    /// Lo que hace la persona en una fila de una lista o de una tabla.
    fn row_answers(
        &mut self,
        ui: &Ui,
        index: usize,
        row: usize,
        response: &Response,
        selection: &Selection,
        activates_on_click: bool,
    ) {
        let modifiers = ui.input(|input| input.modifiers);
        let anchor = self.memory.anchors.get(&index).copied().unwrap_or(row);

        if response.clicked() {
            response.request_focus();
            if !modifiers.shift {
                self.memory.anchors.insert(index, row);
            }
            if selection.mode != SelectionMode::None {
                let rows = picked(selection, row, anchor, modifiers);

                self.act(move |model| model.select_rows(index, &rows));
            }
        }

        let is_entered = response.has_focus() && ui.input(|input| input.key_pressed(Key::Enter));
        let is_activated = if activates_on_click {
            response.clicked() && !modifiers.command && !modifiers.shift
        } else {
            response.double_clicked()
        };

        if is_activated
            || (is_entered && !response.clicked())
            || (is_entered && !activates_on_click)
        {
            self.act(move |model| model.activate_row(index, row));
        }
    }

    /// Pasa a otra fila con el teclado.
    fn go_to_row(&mut self, ui: &Ui, index: usize, selection: &Selection, row: usize, id: Id) {
        let modifiers = ui.input(|input| input.modifiers);
        let anchor = self.memory.anchors.get(&index).copied().unwrap_or(row);

        ui.memory_mut(|memory| memory.request_focus(id));
        if !modifiers.shift {
            self.memory.anchors.insert(index, row);
        }
        // Con `Ctrl` sólo se mueve el teclado.
        if selection.mode != SelectionMode::None && !modifiers.command {
            let rows = picked(selection, row, anchor, modifiers);

            self.act(move |model| model.select_rows(index, &rows));
        }
    }

    pub fn list(&mut self, ui: &mut Ui, index: usize, area: Rect, list: &List) {
        let id = Self::id(index).with("lista");
        let colors = self.colors;
        let Some(slots) = self.placed.items.get(&index).cloned() else {
            return;
        };
        let children = &self.model.at(index).children;
        let count = children.len();
        let mut inside = zone(ui, id, area, Role::ListBox, &self.model.at(index).id);
        // El teclado entra por la fila elegida o por la primera.
        let entrance = list.selection.rows().first().copied().unwrap_or(0);

        self.frame(ui, area, colors.surface, colors.line, GROUP_CORNER);
        for (row, &child) in children.iter().enumerate() {
            let [top, height] = slots[row + 1];

            if height <= 0.0 {
                continue;
            }

            let own = Rect::from_min_size(
                pos2(area.min.x + BORDER, top),
                vec2(area.width() - 2.0 * BORDER, height),
            );
            let row_id = id.with(("fila", child));
            let has_focus = inside.memory(|memory| memory.has_focus(row_id));
            let is_chosen = list.selection.contains(row);
            let sense = if row == entrance || has_focus {
                self.sense(index, Sense::click())
            } else {
                Sense::CLICK
            };
            let response = inside.interact(own, row_id, sense);

            if row == entrance {
                self.own(index, row_id);
            }
            self.memory.owners.insert(row_id, index);
            response.widget_info(|| {
                WidgetInfo::labeled(
                    Role::ListBoxOption,
                    ui.is_enabled(),
                    row_name(self.model, child),
                )
            });
            mark_selected(&inside, row_id, is_chosen);
            if list.has_separators && row > 0 {
                inside
                    .painter()
                    .hline(own.x_range(), top + 0.5, Stroke::new(1.0, colors.line));
            }
            inside.painter().rect_filled(
                own,
                3.0,
                if is_chosen {
                    colors.selected
                } else {
                    self.fill_of(&response, Color32::TRANSPARENT)
                },
            );
            self.focus_ring(&inside, own.shrink(2.0), &response, 3.0);
            self.component(&mut inside, child);
            self.row_answers(
                &inside,
                index,
                row,
                &response,
                &list.selection,
                list.activates_on_click,
            );
            if response.has_focus()
                && let Some(next) =
                    row_by_keys(&inside, row_id, row, count, 10).filter(|&next| next != row)
            {
                let next_id = id.with(("fila", children[next]));

                self.go_to_row(&inside, index, &list.selection, next, next_id);
                let [top, height] = slots[next + 1];

                inside.scroll_to_rect(
                    Rect::from_min_size(pos2(area.min.x, top), vec2(area.width(), height)),
                    None,
                );
            }
        }
    }

    pub fn table(&mut self, ui: &mut Ui, index: usize, area: Rect, table: &Table) {
        let id = Self::id(index).with("tabla");
        let colors = self.colors;
        let count = table.rows().len();
        let inner = area.shrink(1.0);

        self.frame(ui, area, colors.surface, colors.line, GROUP_CORNER);
        if table.columns.is_empty() {
            return;
        }

        // Lo que sobra se reparte entre las columnas; si falta, se desplaza a lo ancho.
        let mut widths = column_widths(ui.ctx(), table);
        let total: f32 = widths.iter().sum();

        #[allow(clippy::cast_precision_loss, reason = "no hay tantas columnas")]
        if total < inner.width() {
            let extra = (inner.width() - total) / widths.len() as f32;

            widths.iter_mut().for_each(|width| *width += extra);
        }

        let total: f32 = widths.iter().sum();
        let mut inside = zone(ui, id, inner, Role::Grid, &self.model.at(index).id);

        inside.set_clip_rect(inner.intersect(ui.clip_rect()));
        inside.ctx().accesskit_node_builder(id, |node| {
            node.set_row_count(count + 1);
            node.set_column_count(table.columns.len());
        });
        egui::ScrollArea::horizontal()
            .id_salt("a lo ancho")
            .auto_shrink(false)
            .show(&mut inside, |ui| {
                let (_, whole) = ui.allocate_space(vec2(total, inner.height()));
                let mut left = whole.min.x;
                // Dónde va cada columna, en el orden en que se ven.
                let places: Vec<_> = table
                    .order
                    .iter()
                    .map(|&column| {
                        let place = (column, left, widths[column]);

                        left += widths[column];
                        place
                    })
                    .collect();

                self.table_heading(ui, index, id, whole, table, &places);
                self.table_rows(ui, index, id, whole, table, &places);
            });
    }

    fn table_heading(
        &mut self,
        ui: &mut Ui,
        index: usize,
        id: Id,
        area: Rect,
        table: &Table,
        places: &[(usize, f32, f32)],
    ) {
        let colors = self.colors;
        let bar = Rect::from_min_size(area.min, vec2(area.width(), CONTROL));
        let mut inside = zone(ui, id.with("encabezado"), bar, Role::Row, "");
        let ui = &mut inside;
        let mut moved = None;

        for (place, &(column, left, width)) in places.iter().enumerate() {
            let own = Rect::from_min_size(pos2(left, area.min.y), vec2(width, CONTROL));
            let sense = if table.is_reorderable {
                Sense::DRAG
            } else {
                Sense::hover()
            };
            let response = ui.interact(own, id.with(("columna", column)), sense);
            let title = &table.columns[column];

            response.widget_info(|| WidgetInfo::labeled(Role::ColumnHeader, true, title));
            ui.ctx()
                .accesskit_node_builder(response.id, |node| node.set_column_index(place));

            let mut text_ui = ui.new_child(UiBuilder::new().max_rect(own));

            text_ui.set_clip_rect(own.shrink2(vec2(CELL / 2.0, 0.0)).intersect(ui.clip_rect()));
            self.write(
                &text_ui,
                own.left_center() + vec2(CELL, 0.0),
                Align2::LEFT_CENTER,
                title,
                bold(TEXT),
                colors.text,
            );
            if table.has_column_separators && place > 0 {
                ui.painter()
                    .vline(left + 0.5, own.y_range(), Stroke::new(1.0, colors.line));
            }
            // Arrastrar un título lo lleva a otro lugar.
            if response.dragged()
                && let Some(pointer) = response.interact_pointer_pos()
            {
                let to = places
                    .iter()
                    .rposition(|&(_, left, _)| pointer.x >= left)
                    .unwrap_or(0);

                ui.painter()
                    .rect_filled(own, 0.0, colors.pressed.gamma_multiply(0.6));
                ui.painter().vline(
                    if to > place {
                        places[to].1 + places[to].2
                    } else {
                        places[to].1
                    },
                    own.y_range(),
                    Stroke::new(2.0, colors.accent_text),
                );
            }
            if response.drag_stopped()
                && let Some(pointer) = response.interact_pointer_pos()
            {
                let to = places
                    .iter()
                    .rposition(|&(_, left, _)| pointer.x >= left)
                    .unwrap_or(0);

                moved = (to != place).then_some((place, to));
            }
        }
        ui.painter().hline(
            bar.x_range(),
            bar.max.y - 0.5,
            Stroke::new(1.0, colors.border),
        );
        if let Some((from, to)) = moved {
            self.act(move |model| model.move_column(index, from, to));
        }
    }

    fn table_rows(
        &mut self,
        ui: &mut Ui,
        index: usize,
        id: Id,
        area: Rect,
        table: &Table,
        places: &[(usize, f32, f32)],
    ) {
        let count = table.rows().len();
        let body = Rect::from_min_max(pos2(area.min.x, area.min.y + CONTROL), area.max);
        let mut inside = ui.new_child(UiBuilder::new().scope_id(id.with("filas")).max_rect(body));

        inside.set_clip_rect(body.intersect(ui.clip_rect()));
        inside.spacing_mut().item_spacing.y = 0.0;

        let row_id = |row: usize| id.with(("fila", row));
        let focused = inside
            .memory(egui::Memory::focused)
            .and_then(|focused| (0..count).find(|&row| row_id(row) == focused));
        let entrance = table
            .selection
            .rows()
            .first()
            .copied()
            .unwrap_or(0)
            .min(count.saturating_sub(1));
        let mut scroll = egui::ScrollArea::vertical()
            .id_salt("a lo alto")
            .auto_shrink(false);
        let mut target = None;

        if count > 0 {
            // Aunque su fila no se vea, por ahí entra el teclado.
            self.own(index, row_id(focused.unwrap_or(entrance)));
        }
        if let Some(row) = focused {
            #[allow(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "caben muy pocas"
            )]
            let page = (body.height() / TABLE_ROW).max(1.0) as usize;

            target =
                row_by_keys(&inside, row_id(row), row, count, page).filter(|&next| next != row);
        }
        if let Some(row) = target {
            let state_id = inside.make_persistent_id("a lo alto");
            let from = egui::scroll_area::State::load(inside.ctx(), state_id)
                .map_or(0.0, |state| state.clamped_offset().y);
            #[allow(clippy::cast_precision_loss, reason = "se pierde menos de un píxel")]
            let top = row as f32 * TABLE_ROW;

            scroll = scroll.vertical_scroll_offset(if top < from {
                top
            } else if top + TABLE_ROW > from + body.height() {
                top + TABLE_ROW - body.height()
            } else {
                from
            });
            self.go_to_row(&inside, index, &table.selection, row, row_id(row));
        }

        let mut dragged = None;

        // Sólo se dibujan las que se ven.
        scroll.show_rows(&mut inside, TABLE_ROW, count, |ui, shown| {
            for row in shown {
                let (_, own) = ui.allocate_space(vec2(area.width(), TABLE_ROW));
                let is_stop = focused.map_or(row == entrance, |focused| row == focused);
                let response =
                    self.table_row(ui, index, row_id(row), own, row, table, places, is_stop);

                if table.selects_by_dragging
                    && table.selection.mode == SelectionMode::Multiple
                    && ui.input(|input| input.pointer.primary_down())
                    && response.contains_pointer()
                {
                    dragged = Some(row);
                }
            }
        });
        // Arrastrando se eligen todas las que hay desde la primera que se pulsó.
        if let Some(row) = dragged {
            let is_start = ui.input(|input| input.pointer.primary_pressed());

            if is_start {
                self.memory.anchors.insert(index, row);
            } else if ui.input(|input| input.pointer.is_decidedly_dragging())
                && let Some(&anchor) = self.memory.anchors.get(&index)
            {
                let rows: Vec<_> = (anchor.min(row)..=anchor.max(row)).collect();

                self.act(move |model| model.select_rows(index, &rows));
            }
        }
    }

    #[allow(clippy::too_many_arguments, reason = "son los datos de una fila")]
    fn table_row(
        &mut self,
        ui: &mut Ui,
        index: usize,
        id: Id,
        area: Rect,
        row: usize,
        table: &Table,
        places: &[(usize, f32, f32)],
        is_stop: bool,
    ) -> Response {
        let colors = self.colors;
        let cells = &table.rows()[row];
        let is_chosen = table.selection.contains(row);
        // Como en la 3.0.0, recibe el teclado diga lo que diga `enfocable`.
        let sense = if is_stop || ui.memory(|memory| memory.has_focus(id)) {
            Sense::click()
        } else {
            Sense::CLICK
        };
        let response = ui.interact(area, id, sense);
        let texts: Vec<_> = places
            .iter()
            .map(|&(column, ..)| cell_text(&cells[column]))
            .collect();

        self.memory.owners.insert(id, index);
        response.widget_info(|| WidgetInfo::labeled(Role::Row, ui.is_enabled(), texts.join(", ")));
        mark_selected(ui, id, is_chosen);
        ui.ctx()
            .accesskit_node_builder(id, |node| node.set_row_index(row + 1));
        ui.painter().rect_filled(
            area,
            0.0,
            if is_chosen {
                colors.selected
            } else {
                self.fill_of(&response, Color32::TRANSPARENT)
            },
        );
        if table.has_row_separators {
            ui.painter().hline(
                area.x_range(),
                area.max.y - 0.5,
                Stroke::new(1.0, colors.line),
            );
        }

        let mut inside = ui.new_child(
            UiBuilder::new()
                .scope_id(id.with("celdas"))
                .max_rect(area)
                .accessibility_parent(id),
        );

        for (place, (&(_, left, width), text)) in places.iter().zip(&texts).enumerate() {
            let own = Rect::from_min_size(pos2(left, area.min.y), vec2(width, TABLE_ROW));
            let cell = inside.interact(own, id.with(("celda", place)), Sense::hover());

            // El lector de pantalla lee celda por celda.
            cell.widget_info(|| WidgetInfo::labeled(Role::GridCell, true, text));
            inside.ctx().accesskit_node_builder(cell.id, |node| {
                node.set_selected(is_chosen);
                node.set_row_index(row + 1);
                node.set_column_index(place);
            });
            if table.has_column_separators && place > 0 {
                inside
                    .painter()
                    .vline(left + 0.5, own.y_range(), Stroke::new(1.0, colors.line));
            }

            let clip = own.shrink2(vec2(CELL / 2.0, 0.0)).intersect(ui.clip_rect());

            inside.set_clip_rect(clip);
            self.write(
                &inside,
                own.left_center() + vec2(CELL, 0.0),
                Align2::LEFT_CENTER,
                text,
                normal(TEXT),
                colors.text,
            );
            inside.set_clip_rect(ui.clip_rect());
        }
        self.focus_ring(ui, area.shrink(3.0), &response, 0.0);
        self.row_answers(
            ui,
            index,
            row,
            &response,
            &table.selection,
            table.activates_on_click,
        );
        response
    }
}

/// Cómo se lee una fila de un cuadro de lista: lo que dice el primer texto que contiene o, si no hay, su identificador.
fn row_name(model: &clrs_vm::gui::Model, child: usize) -> String {
    use clrs_vm::gui::Content;

    let component = model.at(child);

    match &component.content {
        Content::Label(own) => own.text.clone(),
        Content::Heading(own) => own.text.clone(),
        Content::Button(own) if !own.text.is_empty() => own.text.clone(),
        Content::Check(own) => own.text.clone(),
        _ => component
            .children
            .first()
            .map_or_else(|| component.id.clone(), |&first| row_name(model, first)),
    }
}
