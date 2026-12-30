//! Los colores, las medidas y la letra: lo que dice `docs/sdk/apariencia-gui.md`.

use std::sync::Arc;

use clrs_vm::gui::Theme as Wanted;
use egui::epaint::text::VariationCoords;
use egui::{
    Color32, Context, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Shadow, Stroke,
    Style, TextStyle, Theme, ThemePreference, vec2,
};

/// La letra de las ventanas. Es variable: el mismo archivo tiene todos sus grosores.
const LETTER: &[u8] = include_bytes!("../letras/Inter.ttf");

/// Los colores de un tema. Ningún componente usa otros.
#[derive(Debug, Clone, Copy)]
pub struct Colors {
    /// El fondo de la ventana.
    pub background: Color32,
    /// Botones, campos, listas y menús.
    pub surface: Color32,
    pub text: Color32,
    /// Texto secundario, marcadores e iconos de apoyo.
    pub soft: Color32,
    /// Separaciones y marcos de grupos.
    pub line: Color32,
    /// El borde de los controles.
    pub border: Color32,
    /// Un control señalado con el puntero.
    pub hovered: Color32,
    /// Un control pulsado, y el fondo de una barra de progreso.
    pub pressed: Color32,
    /// Lo que está elegido.
    pub selected: Color32,
    /// Lo que está activo.
    pub accent: Color32,
    pub accent_hovered: Color32,
    /// El foco, los enlaces y la pestaña activa.
    pub accent_text: Color32,
    /// Lo que va sobre el azul.
    pub on_accent: Color32,
    /// El nivel de atención de un medidor.
    pub attention: Color32,
    /// Su nivel crítico.
    pub critical: Color32,
    /// Lo que cubre una ventana mientras espera a un diálogo.
    pub veil: Color32,
}

const fn color(code: u32) -> Color32 {
    let [_, red, green, blue] = code.to_be_bytes();

    Color32::from_rgb(red, green, blue)
}

pub const LIGHT: Colors = Colors {
    background: color(0xFA_FAFA),
    surface: color(0xFF_FFFF),
    text: color(0x24_272C),
    soft: color(0x5C_626B),
    line: color(0xE2_E4E8),
    border: color(0x81_868F),
    hovered: color(0xEF_F0F2),
    pressed: color(0xE3_E5E8),
    selected: color(0xDB_E9FB),
    accent: color(0x0B_62C4),
    accent_hovered: color(0x0A_55AA),
    accent_text: color(0x0B_5CB8),
    on_accent: color(0xFF_FFFF),
    attention: color(0xB0_6A00),
    critical: color(0xB3_261E),
    veil: Color32::from_black_alpha(71),
};

pub const DARK: Colors = Colors {
    background: color(0x1F_1F1F),
    surface: color(0x29_2929),
    text: color(0xDE_DFE1),
    soft: color(0xA6_A8AC),
    line: color(0x3A_3A3B),
    border: color(0x7F_8185),
    hovered: color(0x33_3334),
    pressed: color(0x3F_3F41),
    selected: color(0x1D_3B5E),
    accent: color(0x1F_6CC9),
    accent_hovered: color(0x26_72D0),
    accent_text: color(0x6C_B0F7),
    on_accent: color(0xFF_FFFF),
    attention: color(0xE0_A23A),
    critical: color(0xF2_928B),
    veil: Color32::from_black_alpha(128),
};

/// Los del tema que se está usando.
pub fn colors(context: &Context) -> Colors {
    match context.theme() {
        Theme::Dark => DARK,
        Theme::Light => LIGHT,
    }
}

/// El alto de botones, campos y listas desplegables.
pub const CONTROL: f32 = 32.0;
/// El de una fila de lista, de árbol o de menú.
pub const ROW: f32 = 28.0;
/// El de una fila de tabla.
pub const TABLE_ROW: f32 = 30.0;
/// El texto normal y el pequeño.
pub const TEXT: f32 = 14.0;
pub const SMALL_TEXT: f32 = 12.0;
/// Una casilla o un radio.
pub const CHECK: f32 = 17.0;
/// El margen interior de una ventana.
pub const WINDOW_MARGIN: f32 = 16.0;
/// La sangría de cada nivel de un árbol.
pub const INDENT: f32 = 20.0;
/// Las esquinas de los controles, y las de grupos, listas y menús.
pub const CONTROL_CORNER: f32 = 4.0;
pub const GROUP_CORNER: f32 = 6.0;
/// Lo que dura una animación, en segundos.
pub const MOVEMENT: f32 = 0.12;
/// Lo que se ve de algo deshabilitado.
pub const DISABLED: f32 = 0.45;

pub fn normal(size: f32) -> FontId {
    FontId::new(size, FontFamily::Proportional)
}

pub fn bold(size: f32) -> FontId {
    FontId::new(size, FontFamily::Name("seminegrita".into()))
}

pub fn monospace() -> FontId {
    FontId::new(13.0, FontFamily::Monospace)
}

/// La letra de un encabezado, según su nivel.
pub fn heading(level: i32) -> FontId {
    bold(match level {
        1 => 22.0,
        2 => 18.0,
        _ => 15.0,
    })
}

/// Prepara una ventana para usar todo esto.
pub fn prepare(context: &Context) {
    context.set_style_of(Theme::Light, style(LIGHT, Theme::Light));
    context.set_style_of(Theme::Dark, style(DARK, Theme::Dark));
    // Sin saber cuál usa el sistema, el oscuro.
    context.options_mut(|options| options.fallback_theme = Theme::Dark);
    context.set_fonts(fonts());
}

/// Quita o pone las animaciones.
pub fn set_calm(context: &Context, is_calm: bool) {
    let time = if is_calm { 0.0 } else { MOVEMENT };

    if context.global_style().animation_time != time {
        context.all_styles_mut(|style| style.animation_time = time);
    }
}

/// Usa los colores que pidió el programa.
pub fn choose(context: &Context, wanted: Wanted) {
    let preference = match wanted {
        Wanted::System => ThemePreference::System,
        Wanted::Light => ThemePreference::Light,
        Wanted::Dark => ThemePreference::Dark,
    };

    if context.options(|options| options.theme_preference) != preference {
        context.set_theme(preference);
    }
}

fn fonts() -> FontDefinitions {
    let letter = |weight: f32| {
        let mut data = FontData::from_static(LETTER);

        data.tweak.coords = VariationCoords::new([(b"wght", weight), (b"opsz", 14.0)]);
        Arc::new(data)
    };
    let code = Arc::new(FontData::from_static(epaint_default_fonts::HACK_REGULAR));
    let mut fonts = FontDefinitions::empty();

    fonts.font_data.insert("normal".into(), letter(400.0));
    fonts.font_data.insert("seminegrita".into(), letter(600.0));
    fonts.font_data.insert("codigo".into(), code);
    for (family, names) in [
        (FontFamily::Proportional, ["normal", "codigo"]),
        (
            FontFamily::Name("seminegrita".into()),
            ["seminegrita", "codigo"],
        ),
        (FontFamily::Monospace, ["codigo", "normal"]),
    ] {
        fonts
            .families
            .insert(family, names.map(str::to_owned).to_vec());
    }
    fonts
}

fn style(colors: Colors, theme: Theme) -> Style {
    let mut style = theme.default_style();

    style.text_styles = [
        (TextStyle::Body, normal(TEXT)),
        (TextStyle::Button, normal(TEXT)),
        (TextStyle::Small, normal(SMALL_TEXT)),
        (TextStyle::Heading, heading(1)),
        (TextStyle::Monospace, monospace()),
    ]
    .into();
    style.animation_time = MOVEMENT;
    style.spacing.item_spacing = vec2(8.0, 8.0);
    style.spacing.menu_margin = 4.into();
    style.spacing.interact_size = vec2(CONTROL, ROW);

    let visuals = &mut style.visuals;

    visuals.override_text_color = Some(colors.text);
    visuals.weak_text_color = Some(colors.soft);
    visuals.panel_fill = colors.background;
    visuals.window_fill = colors.surface;
    visuals.extreme_bg_color = colors.surface;
    visuals.text_edit_bg_color = Some(colors.surface);
    visuals.hyperlink_color = colors.accent_text;
    visuals.selection.bg_fill = colors.selected;
    visuals.selection.stroke = Stroke::new(1.0, colors.accent_text);
    visuals.window_stroke = Stroke::new(1.0, colors.line);
    visuals.menu_corner_radius = CornerRadius::same(6);
    visuals.window_corner_radius = CornerRadius::same(8);
    // Sólo tiene sombra lo que flota.
    visuals.popup_shadow = Shadow {
        offset: [0, 4],
        blur: 14,
        spread: 0,
        color: Color32::from_black_alpha(if theme == Theme::Dark { 128 } else { 41 }),
    };
    visuals.window_shadow = visuals.popup_shadow;
    for (widget, fill) in [
        (&mut visuals.widgets.noninteractive, colors.surface),
        (&mut visuals.widgets.inactive, colors.surface),
        (&mut visuals.widgets.hovered, colors.hovered),
        (&mut visuals.widgets.active, colors.pressed),
        (&mut visuals.widgets.open, colors.hovered),
    ] {
        widget.bg_fill = fill;
        widget.weak_bg_fill = fill;
        widget.bg_stroke = Stroke::new(1.0, colors.border);
        widget.fg_stroke = Stroke::new(1.0, colors.text);
        widget.corner_radius = CornerRadius::same(4);
        widget.expansion = 0.0;
    }
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, colors.line);
    style
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Cuánto se distinguen dos colores, de 1 a 21, según las pautas de accesibilidad para la web.
    fn contrast(one: Color32, other: Color32) -> f32 {
        let light = |color: Color32| {
            let [red, green, blue] = [color.r(), color.g(), color.b()].map(|part| {
                let part = f32::from(part) / 255.0;

                if part <= 0.039_28 {
                    part / 12.92
                } else {
                    ((part + 0.055) / 1.055).powf(2.4)
                }
            });

            0.2126_f32.mul_add(red, 0.7152_f32.mul_add(green, 0.0722 * blue)) + 0.05
        };
        let (one, other) = (light(one), light(other));

        one.max(other) / one.min(other)
    }

    #[test]
    fn everything_can_be_read_in_both_themes() {
        for colors in [LIGHT, DARK] {
            let texts = [
                (colors.text, colors.background),
                (colors.text, colors.surface),
                (colors.text, colors.hovered),
                (colors.text, colors.pressed),
                (colors.text, colors.selected),
                (colors.soft, colors.background),
                (colors.soft, colors.surface),
                (colors.accent_text, colors.background),
                (colors.accent_text, colors.surface),
                (colors.on_accent, colors.accent),
                (colors.on_accent, colors.accent_hovered),
            ];

            for (text, background) in texts {
                let contrast = contrast(text, background);

                assert!(contrast >= 4.5, "{text:?} sobre {background:?}: {contrast}");
            }
            for background in [colors.background, colors.surface] {
                let contrast = contrast(colors.border, background);

                assert!(contrast >= 3.0, "el borde sobre {background:?}: {contrast}");
            }
            // El aviso de un medidor, y su barra sobre el hueco que queda.
            for level in [colors.attention, colors.critical] {
                for background in [colors.background, colors.surface, colors.pressed] {
                    let contrast = contrast(level, background);

                    assert!(
                        contrast >= 3.0,
                        "{level:?} sobre {background:?}: {contrast}"
                    );
                }
            }
        }
    }
}
