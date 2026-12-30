//! Todos los componentes de un programa, y lo que hace con ellos cada función de `clrs.lib.gui`.

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;

use catalogo::gui::{self as catalogue, Child, Kind, Moment, Profile, SET_THEME};
use catalogo::{Accepts, find_function};

use super::choices::Theme;
use super::component::{Callback, Cell, Component, State, Subscription};
use super::content::{Content, ImageSource, MISSING_ICON};
use super::datum::{Admitted, AsDatum, Datum, choice_datum};
use super::dialogs::{FileAction, OpenDialog};
use super::events::{DefaultAction, Notice, Request};
use super::{Problem, Written, images};

/// Todos los componentes de un programa.
#[derive(Debug)]
pub struct Model {
    components: Vec<Component>,
    /// Dónde está cada uno. Un identificador no se puede volver a usar, ni después de cerrarlo.
    places: HashMap<String, usize>,
    /// Los colores que pidió el programa.
    pub theme: Theme,
    /// La carpeta de donde parten las rutas de sus imágenes. Nada, si es la del proceso.
    folder: Option<PathBuf>,
    today: [i32; 3],
    /// Si hay alguien que muestre las ventanas.
    has_screen: bool,
    /// Los botones alternables de los que sólo puede haber uno activado, por grupos.
    toggle_groups: Vec<Vec<usize>>,
    /// Los que pudieron cambiar en la operación en curso.
    touched: Vec<usize>,
    /// Lo que hizo la persona y falta atender.
    pub(super) notices: VecDeque<Notice>,
    /// Lo que provocó el mismo programa con la última función que llamó.
    provoked: Vec<Notice>,
    /// Cuántas llamadas a `Cerrar` esperan a que el programa decida.
    pub(super) open_calls: u32,
    pub(super) requests: VecDeque<Request>,
    /// Lo que respondió el programa a cada pregunta de quien muestra las ventanas, y si se opuso.
    pub(super) replies: Vec<(u64, bool)>,
    pub(super) dialogs: Vec<OpenDialog>,
    /// Las direcciones que hay que abrir en el navegador.
    pub(super) links: Vec<String>,
    pub(super) last_operation: u64,
    /// A qué componente hay que dar el teclado.
    pub(super) focus_wish: Option<usize>,
    /// Cambia cada vez que puede haber algo distinto que mostrar.
    revision: u64,
    /// Si ocurrió algo desde la última vez que lo miró el programa.
    pub(super) is_awake: bool,
    /// Por qué no se pudo abrir una ventana.
    pub(super) failure: Option<String>,
}

/// Lo que da una función.
#[derive(Debug)]
pub enum Outcome {
    /// Su resultado.
    Value(Datum),
    /// Hay que esperar a que se cierre un diálogo. Su respuesta llega con ese número.
    Wait(u64),
    /// Antes, el programa tiene que decidir algo.
    Ask(Request),
}

impl Outcome {
    const NOTHING: Self = Self::Value(Datum::Null);
}

impl Model {
    /// Los de un programa que empieza. `today` es la fecha de hoy.
    pub fn new(folder: Option<PathBuf>, today: [i32; 3], has_screen: bool) -> Self {
        Self {
            components: Vec::new(),
            places: HashMap::new(),
            theme: Theme::System,
            folder,
            today,
            has_screen,
            toggle_groups: Vec::new(),
            touched: Vec::new(),
            notices: VecDeque::new(),
            provoked: Vec::new(),
            open_calls: 0,
            requests: VecDeque::new(),
            replies: Vec::new(),
            dialogs: Vec::new(),
            links: Vec::new(),
            last_operation: 0,
            focus_wish: None,
            revision: 0,
            is_awake: false,
            failure: None,
        }
    }

    /// Todos los componentes, también los que ya se cerraron.
    pub fn components(&self) -> &[Component] {
        &self.components
    }

    /// Uno, por su posición.
    pub fn at(&self, index: usize) -> &Component {
        &self.components[index]
    }

    pub(super) fn at_mut(&mut self, index: usize) -> &mut Component {
        &mut self.components[index]
    }

    /// Dónde está el que se llama así, si no se ha cerrado.
    pub fn find(&self, id: &str) -> Option<usize> {
        self.places
            .get(id)
            .copied()
            .filter(|&index| self.components[index].is_alive)
    }

    fn get(&self, id: &Datum) -> Result<usize, Problem> {
        self.find(&id.text()).ok_or(Problem::NotFound)
    }

    /// Cambia cada vez que puede haber algo distinto que mostrar.
    pub const fn revision(&self) -> u64 {
        self.revision
    }

    pub(super) const fn change(&mut self) {
        self.revision += 1;
    }

    /// Las ventanas que existen, se vean o no.
    pub fn windows(&self) -> impl Iterator<Item = usize> + '_ {
        (0..self.components.len()).filter(|&index| {
            let component = &self.components[index];

            component.is_alive && component.definition.profile == Profile::Window
        })
    }

    /// Si el programa sigue: le queda alguna ventana, aunque no se haya mostrado, o algún diálogo abierto. Un `Dialogo`
    /// oculto no cuenta: se puede volver a mostrar, pero nadie lo ve.
    pub fn is_running(&self) -> bool {
        !self.dialogs.is_empty()
            || self.windows().any(|index| {
                let component = &self.components[index];

                component.look.is_visible || component.kind() != Kind::Dialog
            })
    }

    // ---- Las funciones

    /// Hace lo que pide una función, menos `Conectar`.
    pub fn perform(&mut self, name: &str, arguments: &[Datum]) -> Result<Outcome, Problem> {
        check_arguments(name, arguments)?;
        self.change();

        let result = self.call(name, arguments);
        // Aunque falle, pudo cambiar algo de quien la recibió.
        let subject = arguments.first().and_then(|id| self.get(id).ok());

        if !matches!(name, catalogue::GET) {
            self.touched.extend(subject);
        }

        if matches!(&result, Ok(Outcome::Ask(_))) {
            self.open_calls += 1;
        }
        self.tell_provoked();
        result
    }

    /// Avisa de lo que cambió el programa. Lo que cambia mientras decide si se cierra una ventana cuenta al terminar de cerrarla.
    pub(super) fn tell_provoked(&mut self) {
        if self.open_calls > 0 {
            return;
        }

        // Lo que ya estaba lo hizo la persona, y se atiende después.
        let outside = std::mem::take(&mut self.notices);

        self.tell_changes();
        self.provoked
            .extend(std::mem::replace(&mut self.notices, outside));
    }

    /// Lo que provocó el programa con la última función que llamó.
    pub fn take_provoked(&mut self) -> Vec<Notice> {
        std::mem::take(&mut self.provoked)
    }

    fn call(&mut self, name: &str, arguments: &[Datum]) -> Result<Outcome, Problem> {
        if let Some(definition) = catalogue::Component::from_name(name) {
            return self
                .create(definition, arguments)
                .map(|()| Outcome::NOTHING);
        }
        match name {
            catalogue::SET_THEME => {
                self.theme = arguments[0].choice();
                return Ok(Outcome::NOTHING);
            }
            catalogue::GET_THEME => return Ok(Outcome::Value(choice_datum(self.theme))),
            _ => {}
        }

        let index = self.get(&arguments[0])?;

        match name {
            catalogue::GET => self.read(index, &arguments[1].text()).map(Outcome::Value),
            catalogue::SET => self
                .write(index, &arguments[1].text(), &arguments[2])
                .map(|()| Outcome::NOTHING),
            _ if !self.at(index).definition.has_action(name) => Err(Problem::NoAction),
            _ => self.act(index, name, &arguments[1..]),
        }
    }

    fn create(
        &mut self,
        definition: &'static catalogue::Component,
        arguments: &[Datum],
    ) -> Written {
        let id = arguments[0].text();

        if self.places.contains_key(&id) {
            return Err(Problem::DuplicateId);
        }

        let kind = definition.kind;
        let target = if matches!(kind, Kind::ContextMenu | Kind::Tooltip) {
            Some(self.free_target(kind, &arguments[1])?)
        } else {
            None
        };
        let owner = match (kind, arguments.get(2)) {
            (Kind::Dialog, Some(owner)) if *owner != Datum::Null => Some(self.window(owner)?),
            _ => None,
        };
        let mut content = Content::new(kind, &arguments[1..], self.today)?;

        if let Content::Image(image) = &mut content {
            image.source = self.open_image(&arguments[1].text());
        }

        let index = self.components.len();
        let mut component = Component::new(id.clone(), definition, content);

        component.target = target;
        component.owner = owner;
        self.components.push(component);
        self.places.insert(id, index);
        if let Some(target) = target {
            self.at_mut(target).companions.push(index);
        }
        Ok(())
    }

    /// El componente al que va a acompañar otro. Sólo admite uno de cada tipo.
    fn free_target(&self, kind: Kind, id: &Datum) -> Result<usize, Problem> {
        let target = self.get(id)?;
        let component = self.at(target);

        if !component.definition.is_widget() {
            return Err(Problem::WrongType);
        }
        if component
            .companions
            .iter()
            .any(|&companion| self.at(companion).kind() == kind)
        {
            return Err(Problem::TargetConflict);
        }
        Ok(target)
    }

    fn window(&self, id: &Datum) -> Result<usize, Problem> {
        let window = self.get(id)?;

        if self.at(window).definition.profile == Profile::Window {
            Ok(window)
        } else {
            Err(Problem::WrongType)
        }
    }

    /// Lo que muestra una imagen. Una que no se puede abrir enseña el icono de que falta.
    fn open_image(&self, path: &str) -> ImageSource {
        let path = self
            .folder
            .as_ref()
            .map_or_else(|| PathBuf::from(path), |folder| folder.join(path));

        if images::is_image(&path) {
            ImageSource::File(path)
        } else {
            ImageSource::Icon(MISSING_ICON.to_owned())
        }
    }

    // ---- Propiedades

    /// Lo que vale una propiedad.
    pub fn read(&self, index: usize, name: &str) -> Result<Datum, Problem> {
        let component = self.at(index);
        let property = component
            .definition
            .property(name)
            .ok_or(Problem::NoProperty)?;

        if !property.is_readable {
            return Err(Problem::WriteOnly);
        }

        let id_of = |index: Option<usize>| index.map(|index| self.at(index).id.clone()).datum();

        Ok(match (component.kind(), name) {
            (Kind::MenuBar, "cantidad") => component.children.len().datum(),
            (Kind::Dialog, "padre") => id_of(component.owner),
            (_, "destino") => id_of(component.target),
            (Kind::ToggleButton, "grupo") => id_of(
                self.toggle_group(index)
                    .iter()
                    .copied()
                    .find(|&other| other != index),
            ),
            // Cómo está en la pantalla sólo se sabe si está en ella.
            (_, "maximizada" | "pantalla_completa" | "activa") => {
                (component.look.is_visible && component.read(name).boolean()).datum()
            }
            _ => component.read(name),
        })
    }

    fn write(&mut self, index: usize, name: &str, value: &Datum) -> Written {
        let component = self.at(index);
        let kind = component.kind();
        let property = component
            .definition
            .property(name)
            .ok_or(Problem::NoProperty)?;

        if !property.is_writable {
            return Err(Problem::ReadOnly);
        }
        if !property.accepts.admits(value) {
            return Err(Problem::InvalidValue);
        }
        match (kind, name) {
            (Kind::Window | Kind::ApplicationWindow | Kind::Dialog, "visible") => {
                if value.boolean() {
                    self.show_window(index);
                } else {
                    self.hide_window(index);
                }
            }
            (Kind::Image, "archivo") => {
                let source = self.open_image(&value.text());

                if let Content::Image(image) = &mut self.at_mut(index).content {
                    image.source = source;
                }
            }
            (Kind::ToggleButton | Kind::RadioButton, "activo") => {
                self.set_active(index, value.boolean());
            }
            (Kind::ToggleButton, "grupo") => self.join_toggle_group(index, value)?,
            // Un texto que se puede seleccionar recibe el teclado, para copiarlo.
            (Kind::Label, "seleccionable") => {
                let label = self.at_mut(index);

                if label.read(name) != *value {
                    label.look.is_focusable = value.boolean();
                }
                label.write(name, value)?;
            }
            _ => self.at_mut(index).write(name, value)?,
        }
        Ok(())
    }

    /// Los que comparten grupo con un botón alternable, también él.
    fn toggle_group(&self, index: usize) -> &[usize] {
        self.toggle_groups
            .iter()
            .find(|group| group.contains(&index))
            .map_or(&[], Vec::as_slice)
    }

    fn leave_toggle_group(&mut self, index: usize) {
        for group in &mut self.toggle_groups {
            group.retain(|&member| member != index);
        }
        self.toggle_groups.retain(|group| !group.is_empty());
    }

    fn join_toggle_group(&mut self, index: usize, value: &Datum) -> Written {
        let target = if *value == Datum::Null {
            None
        } else {
            Some(self.get(value)?)
        };

        if let Some(target) = target {
            if self.at(target).kind() != Kind::ToggleButton {
                return Err(Problem::WrongType);
            }
            if target == index {
                return Err(Problem::InvalidValue);
            }
        }
        self.leave_toggle_group(index);
        if let Some(target) = target {
            match self
                .toggle_groups
                .iter_mut()
                .find(|group| group.contains(&target))
            {
                Some(group) => group.push(index),
                None => self.toggle_groups.push(vec![target, index]),
            }
        }
        Ok(())
    }

    /// Activa o desactiva un botón alternable o de radio. De su grupo sólo puede quedar uno activado.
    pub(super) fn set_active(&mut self, index: usize, is_active: bool) {
        if self.at(index).read("activo").boolean() == is_active {
            return;
        }
        if is_active {
            let others: Vec<_> = match &self.at(index).content {
                Content::Check(check) => (0..self.components.len())
                    .filter(|&other| self.is_in_radio_group(other, check.group.as_deref()))
                    .collect(),
                _ => self.toggle_group(index).to_vec(),
            };

            for other in others.into_iter().filter(|&other| other != index) {
                self.mark_active(other, false);
            }
        }
        self.mark_active(index, is_active);
    }

    fn is_in_radio_group(&self, index: usize, group: Option<&str>) -> bool {
        let component = self.at(index);

        component.is_alive
            && matches!(&component.content, Content::Check(check) if check.group.is_some() && check.group.as_deref() == group)
    }

    fn mark_active(&mut self, index: usize, is_active: bool) {
        match &mut self.at_mut(index).content {
            Content::Button(button) => button.is_active = is_active,
            Content::Check(check) => check.is_active = is_active,
            _ => {}
        }
        self.touch(index);
    }

    // ---- Acciones

    fn act(&mut self, index: usize, name: &str, arguments: &[Datum]) -> Result<Outcome, Problem> {
        let is_window = self.at(index).definition.profile == Profile::Window;

        match name {
            "Mostrar" if is_window => self.show_window(index),
            "Ocultar" if is_window => self.hide_window(index),
            "Mostrar" => self.at_mut(index).look.is_visible = true,
            "Ocultar" => self.at_mut(index).look.is_visible = false,
            "Enfocar" => return Ok(Outcome::Value(self.focus(index).datum())),
            "Contener" | "Anexar" | "Preponer" => {
                let child = self.get(&arguments[0])?;
                let at = if name == "Preponer" {
                    0
                } else {
                    self.at(index).children.len()
                };

                self.attach(index, child, at)?;
            }
            "Colocar" => self.place(index, arguments)?,
            "AgregarSeccion" => {
                let child = self.get(&arguments[1])?;
                let at = self.at(index).children.len();

                self.attach(index, child, at)?;
                if let Content::Sections(sections) = &mut self.at_mut(index).content {
                    sections.add(arguments[0].text());
                }
            }
            "Quitar" => {
                let child = self.get(&arguments[0])?;

                self.detach(index, child)?;
            }
            "Cerrar" => {
                if let Some(request) = self.close(index) {
                    return Ok(Outcome::Ask(Request {
                        is_from_program: true,
                        ..request
                    }));
                }
            }
            "MostrarAlerta" | "ElegirAlerta" | "AbrirArchivo" | "AbrirArchivos"
            | "GuardarArchivo" | "ElegirCarpeta" | "ElegirCarpetas" => {
                return self.open_dialog(index, name, &arguments[0]);
            }
            _ => self.act_on_content(index, name, arguments.first())?,
        }
        Ok(Outcome::NOTHING)
    }

    /// Lo que sólo cambia los datos de un componente.
    fn act_on_content(&mut self, index: usize, name: &str, argument: Option<&Datum>) -> Written {
        let day = argument.map_or(0, |day| day.number() as i32);

        match (&mut self.at_mut(index).content, name, argument) {
            (Content::Window(window), "Maximizar", _) => window.state.is_maximized = true,
            (Content::Window(window), "Minimizar", _) => window.state.is_minimized = true,
            (Content::Window(window), "PantallaCompleta", _) => window.state.is_fullscreen = true,
            (Content::Window(window), _, _) => {
                window.state.is_maximized = false;
                window.state.is_minimized = false;
                window.state.is_fullscreen = false;
            }
            (Content::Progress(progress), _, _) => {
                progress.pulses = Some(progress.pulses.map_or(0, |pulses| pulses.wrapping_add(1)));
            }
            (Content::Spinner(spinner), name, _) => spinner.is_active = name == "Iniciar",
            (Content::Calendar(calendar), "MarcarDia", _) => {
                calendar.marks.insert(day);
            }
            (Content::Calendar(calendar), "DesmarcarDia", _) => {
                calendar.marks.remove(&day);
            }
            (Content::Calendar(calendar), _, _) => calendar.marks.clear(),
            (Content::Image(image), _, _) => image.source = ImageSource::Empty,
            (Content::Table(table), "AnexarFila", Some(row)) => return table.add_row(row),
            (Content::Table(table), "QuitarFila", Some(row)) => return table.remove_row(row),
            (Content::Table(table), _, _) => table.clear(),
            _ => {}
        }
        Ok(())
    }

    // ---- Relaciones

    /// Comprueba que un componente pueda estar dentro de otro.
    fn check_attachable(&self, parent: usize, child: usize) -> Written {
        let children = self
            .at(parent)
            .definition
            .children
            .ok_or(Problem::NoAction)?;
        let candidate = self.at(child);
        let is_accepted = match children.accepts {
            Child::Visual => candidate.definition.profile == Profile::Visual,
            Child::Menu => candidate.kind() == Kind::Menu,
            Child::Tool => matches!(
                candidate.kind(),
                Kind::Button
                    | Kind::ToggleButton
                    | Kind::LinkButton
                    | Kind::MenuButton
                    | Kind::Separator
            ),
            Child::Status => matches!(
                candidate.kind(),
                Kind::Label | Kind::ProgressBar | Kind::Spinner | Kind::Meter | Kind::Separator
            ),
        };

        if !is_accepted {
            return Err(Problem::WrongType);
        }

        let has_parent = candidate.parent.is_some();
        let is_full = children.is_single && !self.at(parent).children.is_empty();
        // Nada puede estar dentro de sí mismo.
        let is_inside = std::iter::successors(Some(parent), |&above| self.at(above).parent)
            .any(|above| above == child);

        if has_parent || is_full || is_inside {
            return Err(Problem::ParentConflict);
        }
        Ok(())
    }

    fn attach(&mut self, parent: usize, child: usize, at: usize) -> Written {
        self.check_attachable(parent, child)?;
        self.at_mut(child).parent = Some(parent);

        let component = self.at_mut(parent);

        component.children.insert(at, child);
        if let Content::List(list) = &mut component.content {
            list.insert(at);
        }
        Ok(())
    }

    fn place(&mut self, grid: usize, arguments: &[Datum]) -> Written {
        let child = self.get(&arguments[0])?;

        self.check_attachable(grid, child)?;

        let [column, row, width, height] = [1, 2, 3, 4].map(|at| arguments[at].integer());
        let cell = Cell {
            start: [column?, row?],
            size: [width?, height?],
        };

        for axis in 0..2 {
            cell.start[axis]
                .checked_add(cell.size[axis])
                .ok_or(Problem::InvalidArgument)?;
        }

        let at = self.at(grid).children.len();

        self.attach(grid, child, at)?;
        self.at_mut(child).cell = cell;
        Ok(())
    }

    fn detach(&mut self, parent: usize, child: usize) -> Written {
        if self.at(child).parent != Some(parent) {
            return Err(Problem::NotAChild);
        }

        let component = self.at_mut(parent);
        let at = component
            .children
            .iter()
            .position(|&own| own == child)
            .expect("es uno de sus hijos");

        component.children.remove(at);
        match &mut component.content {
            Content::List(list) => list.remove(at),
            Content::Sections(sections) => sections.remove(at),
            _ => {}
        }
        self.at_mut(child).parent = None;
        Ok(())
    }

    // ---- Ventanas

    fn show_window(&mut self, index: usize) {
        let component = self.at_mut(index);

        component.look.is_visible = true;
        if let Content::Window(window) = &mut component.content {
            window.presented = window.presented.wrapping_add(1);
        }
    }

    /// Oculta una ventana y los diálogos que dependen de ella, que solos no harían nada.
    pub(super) fn hide_window(&mut self, index: usize) {
        self.at_mut(index).look.is_visible = false;

        let owned: Vec<_> = self
            .windows()
            .filter(|&dialog| self.at(dialog).owner == Some(index))
            .collect();

        for dialog in owned {
            self.hide_window(dialog);
        }
    }

    /// Cierra una ventana. Si el programa atiende el evento, antes hay que preguntarle.
    pub(super) fn close(&mut self, index: usize) -> Option<Request> {
        let component = self.at_mut(index);
        let is_hidden_dialog = component.kind() == Kind::Dialog && !component.look.is_visible;

        // Cerrarla mientras decide si se cierra no cambia nada.
        if is_hidden_dialog || component.is_closing {
            return None;
        }
        if component.listens("cerrar") {
            component.is_closing = true;

            return Some(Request {
                callbacks: self.with_component(index, "cerrar"),
                values: Vec::new(),
                default: DefaultAction::Close(index),
                is_from_program: false,
            });
        }
        self.finish_closing(index);
        None
    }

    /// Cierra una ventana a la que nadie se opuso, o la oculta si es lo que pidió el programa.
    pub(super) fn finish_closing(&mut self, index: usize) {
        self.change();

        let component = self.at_mut(index);

        component.is_closing = false;
        if matches!(&component.content, Content::Window(window) if window.hides_on_close) {
            self.hide_window(index);
        } else {
            self.release(index);
        }
    }

    /// Termina un componente con todo lo que depende de él.
    fn release(&mut self, index: usize) {
        let component = self.at_mut(index);

        if !component.is_alive {
            return;
        }
        component.is_alive = false;
        component.subscriptions.clear();

        let mut dependents = std::mem::take(&mut component.children);

        dependents.append(&mut component.companions);
        self.cancel_dialogs_of(index);
        self.leave_toggle_group(index);
        dependents.extend(
            self.windows()
                .filter(|&dialog| self.at(dialog).owner == Some(index)),
        );
        for dependent in dependents {
            self.release(dependent);
        }
    }

    // ---- El teclado

    /// Si un componente puede recibir el teclado. Uno oculto lo recibirá cuando se vea.
    pub fn can_focus(&self, index: usize) -> bool {
        let component = self.at(index);
        let is_focusable = component.look.is_focusable;
        let accepts = match &component.content {
            Content::Window(_) | Content::Heading(_) => false,
            Content::Label(label) => label.is_selectable,
            // La recibe una pieza suya, diga lo que diga el componente.
            Content::Entry(_)
            | Content::NumberField(_)
            | Content::DropDown(_)
            | Content::Table(_) => true,
            Content::MenuBar(_) => {
                is_focusable && component.children.iter().any(|&menu| self.is_usable(menu))
            }
            Content::Breadcrumbs(own) => is_focusable && own.route.len() > 1,
            Content::MenuButton(_) => is_focusable && self.is_usable(index),
            _ => is_focusable,
        };
        let above = std::iter::successors(Some(index), |&at| self.at(at).parent);
        let is_enabled = above.clone().all(|at| self.at(at).look.is_enabled);

        accepts
            && is_enabled
            && !self.is_folded(index)
            && above
                .last()
                .is_some_and(|top| self.at(top).definition.profile == Profile::Window)
    }

    /// Si está dentro de una sección cerrada.
    fn is_folded(&self, index: usize) -> bool {
        std::iter::successors(Some(index), |&at| self.at(at).parent).any(|child| {
            let Some(parent) = self.at(child).parent else {
                return false;
            };

            match &self.at(parent).content {
                Content::Titled(titled) => !titled.is_open,
                Content::Sections(sections) if !sections.is_tabbed => {
                    let place = self
                        .at(parent)
                        .children
                        .iter()
                        .position(|&own| own == child);

                    sections.selected != place
                }
                _ => false,
            }
        })
    }

    /// Las opciones de un menú o de un `BotonMenu`.
    pub fn options(&self, menu: usize) -> &[String] {
        match &self.at(menu).content {
            Content::Options(own) => &own.options,
            Content::MenuButton(own) => &own.options,
            _ => &[],
        }
    }

    /// Si un menú se puede abrir.
    pub fn is_usable(&self, menu: usize) -> bool {
        self.at(menu).look.is_enabled && !self.options(menu).is_empty()
    }

    fn focus(&mut self, index: usize) -> bool {
        let can = self.can_focus(index);

        if can {
            self.focus_wish = Some(index);
        }
        can
    }

    // ---- Eventos

    /// Une un evento de un componente con la función que lo atiende.
    pub fn connect(&mut self, id: &Datum, event: &Datum, callback: Callback) -> Written {
        let index = self.get(id)?;
        let event = self
            .at(index)
            .definition
            .event(&event.text())
            .ok_or(Problem::NoEvent)?;

        if event.moment == Moment::Response && callback.can_wait {
            return Err(Problem::CallbackWaits);
        }
        // Puede recibir menos: lo que no declara no le interesa.
        if callback.parameters > event.gives.len() + 1 {
            return Err(Problem::CallbackParameters);
        }

        let known = (event.moment == Moment::State).then(|| self.state_of(index, event.name));

        self.at_mut(index).subscriptions.push(Subscription {
            event,
            callback,
            known,
        });
        Ok(())
    }

    /// Lo que cuenta un evento que avisa de cómo está algo.
    fn state_of(&self, index: usize, event: &str) -> State {
        let component = self.at(index);
        let read = |name: &str| component.read(name);
        let values = match (event, &component.content) {
            ("cambio", _) => vec![read("texto")],
            ("alternado", Content::Titled(_)) => vec![read("expandido")],
            ("alternado", _) => vec![read("activo")],
            ("fecha_cambiada", _) => vec![read("fecha")],
            ("color_cambiado", _) => vec![read("color")],
            ("expansion_cambiada", _) => vec![read("expandidos")],
            ("seleccion_cambiada", Content::DropDown(_)) => vec![read("seleccion"), read("valor")],
            ("seleccion_cambiada", Content::ComboBox(own)) => {
                let option = own.selected().map(|index| own.options()[index].clone());

                vec![read("seleccion"), option.datum()]
            }
            ("seleccion_cambiada", _) => vec![read("seleccion")],
            _ => vec![read("valor")],
        };
        let turn = match &component.content {
            Content::Sections(sections) => sections.turn,
            _ => 0,
        };

        State { values, turn }
    }

    /// Un componente pudo cambiar.
    pub(super) fn touch(&mut self, index: usize) {
        self.touched.push(index);
    }

    /// Avisa de lo que quedó distinto. Si un componente tiene varios eventos, van en el orden del catálogo.
    pub(super) fn tell_changes(&mut self) {
        for index in std::mem::take(&mut self.touched) {
            let component = self.at(index);

            if !component.is_alive {
                continue;
            }

            let mut changed: Vec<_> = component
                .subscriptions
                .iter()
                .enumerate()
                .filter(|(_, subscription)| subscription.known.is_some())
                .map(|(at, subscription)| (at, subscription.event.name))
                .collect();

            changed.sort_by_key(|(_, name)| {
                component
                    .definition
                    .events
                    .iter()
                    .position(|event| event.name == *name)
            });
            for (at, name) in changed {
                let state = self.state_of(index, name);
                let subscription = &mut self.at_mut(index).subscriptions[at];

                if subscription.known.as_ref() == Some(&state) {
                    continue;
                }
                subscription.known = Some(state.clone());

                let callback = subscription.callback;

                self.notices.push_back(Notice::Event {
                    component: index,
                    callback,
                    values: state.values,
                });
            }
        }
    }

    // ---- Diálogos

    fn open_dialog(
        &mut self,
        index: usize,
        name: &str,
        parent: &Datum,
    ) -> Result<Outcome, Problem> {
        let parent = if *parent == Datum::Null {
            None
        } else {
            Some(self.window(parent)?)
        };

        if !self.has_screen {
            return Err(Problem::NoScreen);
        }
        self.last_operation += 1;
        self.dialogs.push(OpenDialog {
            operation: self.last_operation,
            parent,
            content: self.at(index).content.clone(),
            action: FileAction::of(name),
            is_awaited: name != "MostrarAlerta",
        });
        Ok(if name == "MostrarAlerta" {
            Outcome::NOTHING
        } else {
            Outcome::Wait(self.last_operation)
        })
    }
}

/// Comprueba lo que recibe una función.
pub fn check_arguments(name: &str, arguments: &[Datum]) -> Written {
    let function = find_function(name).ok_or(Problem::NoAction)?;

    if function.parameters.len() != arguments.len() {
        return Err(Problem::InvalidArgument);
    }
    for (parameter, argument) in function.parameters.iter().zip(arguments) {
        if parameter.accepts != Accepts::Function && !parameter.accepts.admits(argument) {
            return Err(argument_problem(name, parameter.accepts));
        }
    }

    // Dónde está su rango, y si puede tener un solo número.
    let range = match name {
        "CampoNumerico" => Some((1, true)),
        "Deslizador" => Some((2, true)),
        catalogue::METER => Some((1, false)),
        _ => None,
    };

    if let Some((at, can_be_one)) = range {
        let [minimum, maximum] = [at, at + 1].map(|at| arguments[at].number());

        if minimum > maximum || (minimum == maximum && !can_be_one) {
            return Err(Problem::InvalidArgument);
        }
    }
    Ok(())
}

/// Lo que se dice de un argumento que una función no admite.
pub fn argument_problem(function: &str, accepts: Accepts) -> Problem {
    match accepts {
        Accepts::Component => Problem::InvalidId,
        Accepts::Function => Problem::InvalidCallback,
        _ if function == SET_THEME => Problem::InvalidTheme,
        _ => Problem::InvalidArgument,
    }
}
