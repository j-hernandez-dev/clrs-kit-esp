//! Lo propio de cada componente: sus datos y cómo se leen y se cambian.

mod buttons;
mod choosers;
mod containers;
mod lists;
mod menus;
mod meter;
mod ranges;
mod sections;
mod texts;
mod tree;
mod windows;

use catalogo::gui::Kind;

pub use buttons::{Button, Check, Link, Switch};
pub use choosers::{Calendar, ColorPicker, ComboBox, DropDown, TimePicker};
pub use containers::{
    Grid, Image, ImageSource, MISSING_ICON, ScrollArea, Separator, Spinner, Stack, StatusBar,
    Titled,
};
pub use lists::{List, Selection, Table};
pub use menus::{Breadcrumbs, MenuButton, Options, Tooltip};
pub use meter::Meter;
pub use ranges::{NumberField, Progress, Scale, Scrollbar, Slider};
pub use sections::Sections;
pub use texts::{Badge, Entry, Heading, Label, TextArea};
pub use tree::{Node, Tree};
pub use windows::{Alert, FileDialog, Window, WindowState};

use super::choices::{BadgePlace, Orientation};
use super::datum::{Admitted, Datum};
use super::{Problem, Written};

/// Los datos que se leen y se cambian por su nombre. El catálogo ya comprobó que existan y que admitan ese valor.
pub(super) trait Properties {
    fn read(&self, property: &str) -> Datum;
    fn write(&mut self, property: &str, value: &Datum) -> Written;
}

/// Declara lo que puede ser un componente.
macro_rules! contents {
    ($($(#[$note:meta])* $name:ident($kind:ty),)*) => {
        /// Lo propio de un componente.
        #[derive(Debug, Clone)]
        pub enum Content {
            $($(#[$note])* $name($kind),)*
        }

        impl Content {
            pub(super) fn properties(&self) -> &dyn Properties {
                match self {
                    $(Self::$name(content) => content,)*
                }
            }

            pub(super) fn properties_mut(&mut self) -> &mut dyn Properties {
                match self {
                    $(Self::$name(content) => content,)*
                }
            }
        }
    };
}

contents! {
    /// `Ventana`, `VentanaAplicacion` o `Dialogo`.
    Window(Window),
    /// `Etiqueta`.
    Label(Label),
    /// `Encabezado`.
    Heading(Heading),
    /// `Insignia`.
    Badge(Badge),
    /// `CampoEntrada` o `CampoContrasena`.
    Entry(Entry),
    /// `AreaTexto`.
    TextArea(TextArea),
    /// `Boton`, `BotonAlternable` o `Enlace`.
    Button(Button),
    /// `Casilla` o `BotonRadio`.
    Check(Check),
    /// `Interruptor`.
    Switch(Switch),
    /// `CampoNumerico`.
    NumberField(NumberField),
    /// `Deslizador`.
    Slider(Slider),
    /// `BarraDesplazamiento`.
    Scrollbar(Scrollbar),
    /// `BarraProgreso`.
    Progress(Progress),
    /// `IndicadorCarga`.
    Spinner(Spinner),
    /// `ListaDesplegable`.
    DropDown(DropDown),
    /// `CuadroCombinado`.
    ComboBox(ComboBox),
    /// `SelectorFecha`.
    Calendar(Calendar),
    /// `SelectorHora`.
    TimePicker(TimePicker),
    /// `Imagen`.
    Image(Image),
    /// `Caja` o `BarraHerramientas`.
    Stack(Stack),
    /// `Cuadricula`.
    Grid(Grid),
    /// `ContenedorDesplazable`.
    ScrollArea(ScrollArea),
    /// `Grupo` o `Expandible`.
    Titled(Titled),
    /// `Separador`.
    Separator(Separator),
    /// `Pestanas` o `Acordeon`.
    Sections(Sections),
    /// `CuadroLista`.
    List(List),
    /// `Tabla`.
    Table(Table),
    /// `ListaJerarquica`.
    Tree(Tree),
    /// `Menu` o `MenuContextual`.
    Options(Options),
    /// `BarraMenu`. Sus menús son sus hijos.
    MenuBar(MenuBar),
    /// `MigasPan`.
    Breadcrumbs(Breadcrumbs),
    /// `AyudaEmergente`.
    Tooltip(Tooltip),
    /// `DialogoAlerta`.
    Alert(Alert),
    /// `DialogoArchivo`.
    FileDialog(FileDialog),
    /// `SelectorColor`.
    ColorPicker(ColorPicker),
    /// `BotonMenu`.
    MenuButton(MenuButton),
    /// `BarraEstado`.
    StatusBar(StatusBar),
    /// `Medidor`.
    Meter(Meter),
}

/// Una `BarraMenu`, que no tiene nada propio.
#[derive(Debug, Clone, Copy)]
pub struct MenuBar;

impl Properties for MenuBar {
    fn read(&self, _: &str) -> Datum {
        Datum::Null
    }

    fn write(&mut self, _: &str, _: &Datum) -> Written {
        Err(Problem::ReadOnly)
    }
}

impl Content {
    /// El de un componente nuevo. `arguments` es lo que recibe la función que lo crea, después de su identificador.
    pub(super) fn new(kind: Kind, arguments: &[Datum], today: [i32; 3]) -> Result<Self, Problem> {
        let text = |at: usize| arguments[at].text();
        let number = |at: usize| arguments[at].number();

        Ok(match kind {
            Kind::Window | Kind::ApplicationWindow => Self::Window(Window::new(text(0), false)),
            Kind::Dialog => Self::Window(Window::new(text(0), true)),
            Kind::Label => Self::Label(Label::new(text(0))),
            Kind::Heading => Self::Heading(Heading {
                text: text(0),
                level: 1,
            }),
            Kind::Badge => Self::Badge(Badge {
                text: text(0),
                place: BadgePlace::End,
            }),
            Kind::Entry => Self::Entry(Entry::new(false)),
            Kind::PasswordEntry => Self::Entry(Entry::new(true)),
            Kind::TextView => Self::TextArea(TextArea::new()),
            Kind::Button | Kind::ToggleButton => Self::Button(Button::new(text(0), None)),
            Kind::LinkButton => Self::Button(Button::new(
                text(1),
                Some(Link {
                    address: text(0),
                    is_visited: false,
                }),
            )),
            Kind::CheckButton => Self::Check(Check::new(text(0), None)),
            Kind::RadioButton => Self::Check(Check::new(text(0), Some(text(1)))),
            Kind::Switch => Self::Switch(Switch::default()),
            Kind::SpinButton => {
                Self::NumberField(NumberField::new(number(0), number(1), number(2)))
            }
            Kind::Scale => Self::Slider(Slider::new(
                arguments[0].choice(),
                number(1),
                number(2),
                number(3),
            )),
            Kind::Scrollbar => Self::Scrollbar(Scrollbar::new(arguments[0].choice())),
            Kind::ProgressBar => Self::Progress(Progress::new()),
            Kind::Spinner => Self::Spinner(Spinner::default()),
            Kind::DropDown => Self::DropDown(DropDown::new(arguments[0].texts())),
            Kind::ComboBox => Self::ComboBox(ComboBox::new(arguments[0].texts())),
            Kind::Calendar => Self::Calendar(Calendar::new(today)),
            Kind::TimePicker => Self::TimePicker(TimePicker::default()),
            // Su archivo lo abre el modelo, que sabe en qué carpeta está el programa.
            Kind::Image => Self::Image(Image {
                source: ImageSource::Empty,
                size: -1,
            }),
            Kind::Box => Self::Stack(Stack {
                orientation: arguments[0].choice(),
                spacing: arguments[1].integer()?,
                is_homogeneous: false,
            }),
            Kind::Toolbar => Self::Stack(Stack {
                orientation: Orientation::Horizontal,
                spacing: 4,
                is_homogeneous: false,
            }),
            Kind::Grid => Self::Grid(Grid::default()),
            Kind::ScrolledWindow => Self::ScrollArea(ScrollArea::new()),
            Kind::Group => Self::Titled(Titled {
                title: text(0),
                is_open: true,
            }),
            Kind::Expander => Self::Titled(Titled {
                title: text(0),
                is_open: false,
            }),
            Kind::Separator => Self::Separator(Separator {
                orientation: arguments[0].choice(),
            }),
            Kind::Tabs => Self::Sections(Sections::new(true)),
            Kind::Accordion => Self::Sections(Sections::new(false)),
            Kind::ListBox => Self::List(List::new()),
            Kind::ColumnView => Self::Table(Table::new(arguments[0].texts())),
            Kind::Tree => Self::Tree(Tree::default()),
            Kind::Menu | Kind::ContextMenu => Self::Options(Options {
                title: text(0),
                options: arguments[1].texts(),
            }),
            Kind::MenuBar => Self::MenuBar(MenuBar),
            Kind::Breadcrumbs => Self::Breadcrumbs(Breadcrumbs {
                route: arguments[0].texts(),
            }),
            Kind::Tooltip => Self::Tooltip(Tooltip { text: text(1) }),
            Kind::AlertDialog => Self::Alert(Alert::new(text(0))),
            Kind::FileDialog => Self::FileDialog(FileDialog {
                is_modal: true,
                ..FileDialog::default()
            }),
            Kind::ColorPicker => Self::ColorPicker(ColorPicker::default()),
            Kind::MenuButton => Self::MenuButton(MenuButton {
                face: Button::new(text(0), None),
                options: arguments[1].texts(),
            }),
            Kind::StatusBar => Self::StatusBar(StatusBar::default()),
            Kind::Meter => Self::Meter(Meter::new(number(0), number(1))),
        })
    }
}
