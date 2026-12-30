//! Lo que hace la persona en los componentes.
//!
//! Cada función cambia el componente con las mismas reglas que el programa y avisa de lo que ocurrió. Uno deshabilitado, o dentro
//! de otro que lo está, no hace nada.

use catalogo::gui::{Kind, Profile};

use super::choices::{SelectionMode, Side};
use super::component::Callback;
use super::content::{Content, WindowState};
use super::datum::{AsDatum, Datum};
use super::events::{DefaultAction, Notice, Request};
use super::model::Model;

/// Una tecla que se pulsa o se suelta.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Key {
    /// Su nombre. Nada, si no tiene ninguno.
    pub name: Option<String>,
    /// Su número en el teclado.
    pub code: i32,
    /// Las teclas que se mantienen pulsadas: `shift`, `control`…
    pub modifiers: Vec<String>,
}

/// Lo que hace el puntero sobre un componente. Los lugares se cuentan desde su esquina.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Pointer {
    /// Llega a él.
    Entered([f64; 2]),
    /// Sale de él.
    Left,
    /// Se mueve por encima.
    Moved([f64; 2]),
    /// Pulsa.
    Pressed(Press),
    /// Suelta.
    Released(Press),
}

/// Un botón del puntero.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Press {
    /// Cuántas veces seguidas se pulsó.
    pub count: u32,
    /// Dónde.
    pub at: [f64; 2],
    /// Qué botón: 1 es el izquierdo, 2 el del medio y 3 el derecho.
    pub button: i32,
}

impl Model {
    /// Si responde a la persona: ni él ni lo que lo contiene está deshabilitado.
    pub fn is_responsive(&self, index: usize) -> bool {
        self.at(index).is_alive
            && std::iter::successors(Some(index), |&at| self.at(at).parent)
                .all(|at| self.at(at).look.is_enabled)
    }

    /// Avisa de algo que ocurrió.
    fn emit(&mut self, index: usize, event: &str, values: &[Datum]) {
        for callback in self.at(index).callbacks(event) {
            self.notices.push_back(Notice::Event {
                component: index,
                callback,
                values: values.to_vec(),
            });
        }
    }

    /// Cambia un componente que responde, y avisa.
    fn change_by_hand(&mut self, index: usize, change: impl FnOnce(&mut Content)) {
        if self.is_responsive(index) {
            change(&mut self.at_mut(index).content);
            self.changed_by_hand(index);
        }
    }

    fn changed_by_hand(&mut self, index: usize) {
        self.change();
        self.touch(index);
        self.tell_changes();
    }

    // ---- Botones

    /// Pulsa un botón, un botón alternable o un enlace. `by_key`: si es con el teclado.
    pub fn press(&mut self, index: usize, by_key: bool) {
        if !self.is_responsive(index) {
            return;
        }
        if by_key {
            self.emit(index, "activar", &[]);
        }

        let component = self.at(index);

        match (&component.content, component.kind()) {
            (Content::Button(button), Kind::ToggleButton) => {
                self.set_active(index, !button.is_active);
                self.changed_by_hand(index);
            }
            (Content::Button(button), Kind::LinkButton) => {
                let address = button.link.as_ref().map(|link| link.address.clone());
                let callbacks = self.with_component(index, "activar_enlace");
                let request = Request {
                    callbacks,
                    values: vec![address.datum()],
                    default: DefaultAction::OpenLink(index),
                    is_from_program: false,
                };

                if request.callbacks.is_empty() {
                    self.finish_request(&request, false);
                } else {
                    self.requests.push_back(request);
                }
            }
            _ => {}
        }
        self.emit(index, "clic", &[]);
    }

    /// Las funciones que atienden un evento de un componente, con él.
    pub(super) fn with_component(&self, index: usize, event: &str) -> Vec<(usize, Callback)> {
        self.at(index)
            .callbacks(event)
            .into_iter()
            .map(|callback| (index, callback))
            .collect()
    }

    /// Marca o desmarca una casilla o un interruptor, o elige una opción. `by_key`: si es con el teclado.
    pub fn toggle(&mut self, index: usize, by_key: bool) {
        if !self.is_responsive(index) {
            return;
        }
        match &mut self.at_mut(index).content {
            Content::Check(check) if check.group.is_some() => {
                // Pulsar la elegida no la quita.
                if !check.is_active {
                    self.set_active(index, true);
                }
            }
            Content::Check(check) => {
                check.is_active = !check.is_active;
                check.is_undecided = false;
            }
            Content::Switch(switch) => switch.is_active = !switch.is_active,
            _ => return,
        }
        self.changed_by_hand(index);
        if by_key {
            self.emit(index, "activar", &[]);
        }
    }

    /// Abre o cierra un `Expandible`.
    pub fn toggle_title(&mut self, index: usize) {
        self.change_by_hand(index, |content| {
            if let Content::Titled(titled) = content {
                titled.is_open = !titled.is_open;
            }
        });
    }

    // ---- Textos y números

    /// Cambia lo escrito en un campo.
    pub fn type_text(&mut self, index: usize, text: &str) {
        self.change_by_hand(index, |content| match content {
            Content::Entry(entry) => entry.set_text(text),
            Content::TextArea(area) => text.clone_into(&mut area.text),
            Content::ComboBox(combo) => combo.set_text(text),
            _ => {}
        });
    }

    /// Da por bueno lo escrito en un campo, con `Entrar`.
    pub fn confirm(&mut self, index: usize) {
        if !self.is_responsive(index) {
            return;
        }

        let value = match &self.at(index).content {
            Content::Entry(entry) => Some(entry.text().datum()),
            Content::ComboBox(combo) => Some(combo.text().datum()),
            Content::NumberField(field) => Some(field.scale.value().datum()),
            _ => None,
        };

        self.emit(index, "activar", value.as_slice());
    }

    /// Lleva un número lo más cerca que pueda de otro.
    pub fn move_to(&mut self, index: usize, value: f64) {
        self.change_by_hand(index, |content| match content {
            Content::NumberField(field) => {
                let value = if field.snaps {
                    field.snapped(value)
                } else {
                    value
                };

                field.scale.move_to(value);
            }
            Content::Slider(slider) => slider.scale.move_to(value),
            Content::Scrollbar(bar) => bar.move_to(value),
            _ => {}
        });
    }

    /// Avanza o retrocede un `CampoNumerico` unos pasos.
    pub fn step(&mut self, index: usize, steps: f64) {
        let Content::NumberField(field) = &self.at(index).content else {
            return;
        };
        let scale = field.scale;
        let value = steps.mul_add(scale.step, scale.value());
        // Después del máximo sigue el mínimo, pero antes hay que llegar a él.
        let value = if !field.wraps {
            value
        } else if steps > 0.0 && scale.value() >= scale.maximum() {
            scale.minimum()
        } else if steps < 0.0 && scale.value() <= scale.minimum() {
            scale.maximum()
        } else {
            value
        };

        self.move_to(index, value);
    }

    // ---- Opciones

    /// Elige una opción de una lista desplegable o de un cuadro combinado.
    pub fn choose(&mut self, index: usize, option: usize) {
        if !self.is_responsive(index) {
            return;
        }

        let is_combo = match &mut self.at_mut(index).content {
            Content::DropDown(list) if option < list.options.len() => {
                list.selected = Some(option);
                false
            }
            Content::ComboBox(combo) if option < combo.options().len() => {
                combo.select(Some(option));
                true
            }
            _ => return,
        };

        self.changed_by_hand(index);
        if is_combo {
            self.confirm(index);
        }
    }

    /// Abre con el teclado las opciones de una lista desplegable.
    pub fn activate_list(&mut self, index: usize) {
        if self.is_responsive(index) {
            self.emit(index, "activar", &[]);
        }
    }

    /// Elige una página de unas pestañas, o abre una sección de un acordeón. Nada, si las cierra todas.
    pub fn open_section(&mut self, index: usize, section: Option<usize>) {
        self.change_by_hand(index, |content| {
            if let Content::Sections(sections) = content {
                sections.selected = section.filter(|&section| section < sections.titles.len());
            }
        });
    }

    /// Elige una fecha.
    pub fn pick_date(&mut self, index: usize, date: [i32; 3]) {
        self.change_by_hand(index, |content| {
            if let Content::Calendar(calendar) = content
                && (1..=9999).contains(&date[0])
            {
                calendar.date = date;
            }
        });
    }

    /// Elige una hora.
    pub fn pick_time(&mut self, index: usize, time: [i32; 3]) {
        self.change_by_hand(index, |content| {
            if let Content::TimePicker(picker) = content {
                picker.time = time;
            }
        });
    }

    /// Elige un color.
    pub fn pick_color(&mut self, index: usize, color: [u8; 3]) {
        self.change_by_hand(index, |content| {
            if let Content::ColorPicker(picker) = content {
                picker.color = color;
            }
        });
    }

    /// Elige una opción de un menú o de un `BotonMenu`.
    pub fn choose_option(&mut self, menu: usize, option: usize) {
        // Un `Menu` lo muestra su barra, que ya no deja abrirlo si está deshabilitada.
        let is_blocked = self.at(menu).kind() == Kind::MenuButton && !self.is_responsive(menu);

        if is_blocked || !self.is_usable(menu) {
            return;
        }
        if let Some(text) = self.options(menu).get(option) {
            let values = [option.datum(), text.datum()];

            self.emit(menu, "opcion_activada", &values);
        }
    }

    /// Va a un elemento anterior de unas migas de pan.
    pub fn choose_step(&mut self, index: usize, step: usize) {
        if !self.is_responsive(index) {
            return;
        }
        if let Content::Breadcrumbs(own) = &self.at(index).content
            && step + 1 < own.route.len()
        {
            let values = [step.datum(), own.route[step].datum()];

            self.emit(index, "elemento_activado", &values);
        }
    }

    // ---- Filas

    /// Elige unas filas de un cuadro de lista o de una tabla.
    pub fn select_rows(&mut self, index: usize, rows: &[usize]) {
        self.change_by_hand(index, |content| {
            let selection = match content {
                Content::List(list) => &mut list.selection,
                Content::Table(table) => &mut table.selection,
                _ => return,
            };
            // De `explorar` no se puede quitar la última.
            let is_kept = selection.mode == SelectionMode::Browse && rows.is_empty();

            if !is_kept {
                selection.set(rows.iter().copied());
            }
        });
    }

    /// Activa una fila.
    pub fn activate_row(&mut self, index: usize, row: usize) {
        if !self.is_responsive(index) {
            return;
        }

        let mut values = vec![row.datum()];

        if let Content::Table(table) = &self.at(index).content {
            let Some(cells) = table.rows().get(row) else {
                return;
            };

            values.push(Datum::Array(cells.clone()));
        }
        self.emit(index, "fila_activada", &values);
    }

    /// Cambia de lugar una columna de una tabla.
    pub fn move_column(&mut self, index: usize, from: usize, to: usize) {
        self.change_by_hand(index, |content| {
            if let Content::Table(table) = content
                && table.is_reorderable
                && from < table.order.len()
                && to < table.order.len()
            {
                let column = table.order.remove(from);

                table.order.insert(to, column);
            }
        });
    }

    /// Elige un elemento de una lista jerárquica. Nada, si quita la elección.
    pub fn select_node(&mut self, index: usize, node: Option<usize>) {
        self.change_by_hand(index, |content| {
            if let Content::Tree(tree) = content {
                tree.select(node);
            }
        });
    }

    /// Abre o pliega una rama.
    pub fn set_branch(&mut self, index: usize, node: usize, is_open: bool) {
        self.change_by_hand(index, |content| {
            if let Content::Tree(tree) = content {
                tree.set_open(node, is_open);
            }
        });
    }

    /// Activa un elemento.
    pub fn activate_node(&mut self, index: usize, node: usize) {
        if !self.is_responsive(index) {
            return;
        }
        if let Content::Tree(tree) = &self.at(index).content
            && let Some(node) = tree.nodes().get(node)
        {
            let values = [node.key.datum(), node.text.datum()];

            self.emit(index, "elemento_activado", &values);
        }
    }

    // ---- Lo común

    /// Un contenedor desplazable llegó a un borde o, si `is_beyond`, intentó pasarlo.
    pub fn reach_edge(&mut self, index: usize, side: Side, is_beyond: bool) {
        let event = if is_beyond {
            "borde_excedido"
        } else {
            "borde_alcanzado"
        };

        self.emit(index, event, &[super::datum::choice_datum(side)]);
    }

    /// El puntero hace algo sobre un componente.
    pub fn point(&mut self, index: usize, pointer: Pointer) {
        let at = |[x, y]: [f64; 2]| vec![x.datum(), y.datum()];
        let press = |press: Press| {
            let mut values = vec![Datum::Number(f64::from(press.count))];

            values.extend(at(press.at));
            values.push(press.button.datum());
            values
        };
        let (event, values) = match pointer {
            Pointer::Entered(place) => ("puntero_entro", at(place)),
            Pointer::Left => ("puntero_salio", Vec::new()),
            Pointer::Moved(place) => ("puntero_movido", at(place)),
            Pointer::Pressed(own) => ("presionado", press(own)),
            Pointer::Released(own) => ("liberado", press(own)),
        };

        self.emit(index, event, &values);
    }

    /// Se pulsa una tecla. `focused` es quien la recibe, y `is_used` dice si le sirve para algo: entonces no llega a lo que lo
    /// contiene. Si alguien puede impedirlo, da un número: la respuesta llega con él.
    pub fn press_key(&mut self, focused: usize, key: &Key, is_used: bool) -> Option<u64> {
        let callbacks: Vec<_> = std::iter::successors(Some(focused), |&at| self.at(at).parent)
            .take(if is_used { 1 } else { usize::MAX })
            .flat_map(|at| self.with_component(at, "tecla_presionada"))
            .collect();

        if callbacks.is_empty() {
            return None;
        }
        self.last_operation += 1;
        self.requests.push_back(Request {
            callbacks,
            values: key.values(),
            default: DefaultAction::Reply(self.last_operation),
            is_from_program: false,
        });
        Some(self.last_operation)
    }

    /// Se suelta una tecla.
    pub fn release_key(&mut self, focused: usize, key: &Key) {
        let chain: Vec<_> =
            std::iter::successors(Some(focused), |&at| self.at(at).parent).collect();

        for index in chain {
            self.emit(index, "tecla_liberada", &key.values());
        }
    }

    /// Lo que respondió el programa a una pregunta: si se opuso. Nada, si todavía no respondió.
    pub fn take_reply(&mut self, question: u64) -> Option<bool> {
        let place = self.replies.iter().position(|(own, _)| *own == question)?;

        Some(self.replies.remove(place).1)
    }

    /// Las direcciones que hay que abrir en el navegador.
    pub fn take_links(&mut self) -> Vec<String> {
        std::mem::take(&mut self.links)
    }

    /// A qué componente de una ventana hay que dar el teclado, si lo pidió el programa.
    pub fn take_focus_wish(&mut self, window: usize) -> Option<usize> {
        let wish = self.focus_wish?;

        (self.window_of(wish) == Some(window)).then(|| {
            self.focus_wish = None;
            wish
        })
    }

    // ---- Ventanas

    /// La persona pide cerrar una ventana.
    pub fn ask_to_close(&mut self, index: usize) {
        self.change();
        if let Some(request) = self.close(index) {
            self.requests.push_back(request);
        }
    }

    /// El sistema cambió cómo está una ventana.
    pub fn set_window_state(&mut self, index: usize, state: WindowState) {
        if let Content::Window(window) = &mut self.at_mut(index).content
            && window.state != state
        {
            window.state = state;
        }
    }

    /// La ventana que contiene a un componente, si está en alguna.
    pub fn window_of(&self, index: usize) -> Option<usize> {
        std::iter::successors(Some(index), |&at| self.at(at).parent)
            .last()
            .filter(|&top| self.at(top).definition.profile == Profile::Window)
    }
}

impl Key {
    fn values(&self) -> Vec<Datum> {
        vec![self.name.datum(), self.code.datum(), self.modifiers.datum()]
    }
}
