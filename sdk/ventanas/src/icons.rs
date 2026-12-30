//! Los dibujos: trazos en una cuadrícula de 16 × 16, con el color del texto que los rodea.
//!
//! Los programas los nombran como en la 3.0.0, con los nombres comunes de los iconos de un escritorio.

use egui::epaint::PathShape;
use egui::{Color32, Painter, Pos2, Shape, Stroke, vec2};

/// Lo que mide un icono normal.
pub const SIZE: f32 = 16.0;
/// El grosor de sus trazos.
const LINE: f32 = 1.25;
/// Cuántas rectas forman cada curva.
const STEPS: u8 = 8;

/// Dibuja un icono centrado en un punto. Con un nombre que no está, una figura neutra.
pub fn draw(painter: &Painter, name: &str, center: Pos2, size: f32, color: Color32) {
    let scale = size / SIZE;
    let stroke = Stroke::new(LINE * scale.max(1.0), color);
    let place = |[x, y]: [f32; 2]| center + vec2(x - 8.0, y - 8.0) * scale;

    for part in find(name).unwrap_or(UNKNOWN).split('|') {
        // Lo que empieza con `*` va relleno.
        let (path, is_filled) = part
            .strip_prefix('*')
            .map_or((part, false), |path| (path, true));

        for line in read(path) {
            let points: Vec<_> = line.points.into_iter().map(place).collect();

            painter.add(if is_filled {
                Shape::Path(PathShape::convex_polygon(points, color, Stroke::NONE))
            } else if line.is_closed {
                Shape::closed_line(points, stroke)
            } else {
                Shape::line(points, stroke)
            });
        }
    }
}

/// Si hay un icono con ese nombre.
pub fn exists(name: &str) -> bool {
    find(name).is_some()
}

/// Un trazo, como puntos.
struct Line {
    points: Vec<[f32; 2]>,
    is_closed: bool,
}

/// Lee un trazo escrito como en SVG: `M`, `L`, `H`, `V`, `C`, `S`, `A` y `Z`, con sus formas relativas. `O x y r` es un círculo.
fn read(path: &str) -> Vec<Line> {
    let mut lines: Vec<Line> = Vec::new();
    let mut numbers = Numbers(path);
    let mut command = 'M';
    let mut at = [0.0_f32; 2];
    // El último punto que guiaba una curva: la que la sigue con `S` continúa su dirección.
    let mut guide = None;

    while let Some(next) = numbers.command(command) {
        command = next;

        let is_relative = command.is_ascii_lowercase();
        let from = if is_relative { at } else { [0.0; 2] };
        let kind = command.to_ascii_uppercase();

        match kind {
            'O' => {
                let [x, y, radius] = numbers.take();

                lines.push(Line {
                    points: (0..24_u8)
                        .map(|step| {
                            let angle = f32::from(step) * std::f32::consts::TAU / 24.0;

                            [
                                angle.cos().mul_add(radius, x),
                                angle.sin().mul_add(radius, y),
                            ]
                        })
                        .collect(),
                    is_closed: true,
                });
                continue;
            }
            'Z' => {
                if let Some(line) = lines.last_mut() {
                    line.is_closed = true;
                    at = line.points[0];
                }
                continue;
            }
            'M' => {
                let [x, y] = numbers.take();

                at = [from[0] + x, from[1] + y];
                lines.push(Line {
                    points: vec![at],
                    is_closed: false,
                });
                // Lo que sigue a un movimiento son rectas.
                command = if is_relative { 'l' } else { 'L' };
                continue;
            }
            _ => {}
        }

        let start = at;
        let mut points = Vec::new();
        let last_guide = guide.take();

        match kind {
            'H' => points.push([from[0] + numbers.take::<1>()[0], at[1]]),
            'V' => points.push([at[0], from[1] + numbers.take::<1>()[0]]),
            'C' => {
                let [a, b, c, d, e, f] = numbers.take();
                let controls = [[a, b], [c, d], [e, f]].map(|[x, y]| [from[0] + x, from[1] + y]);

                points.extend(curve(start, controls));
                guide = Some(controls[1]);
            }
            'S' => {
                let [c, d, e, f] = numbers.take();
                let [two, end] = [[c, d], [e, f]].map(|[x, y]| [from[0] + x, from[1] + y]);
                let one = last_guide.map_or(start, |guide: [f32; 2]| {
                    [0, 1].map(|axis| 2.0_f32.mul_add(start[axis], -guide[axis]))
                });

                points.extend(curve(start, [one, two, end]));
                guide = Some(two);
            }
            'A' => {
                let [radius, _, _, is_large, is_clockwise, x, y] = numbers.take();

                points.extend(arc(
                    start,
                    [from[0] + x, from[1] + y],
                    radius,
                    is_large != 0.0,
                    is_clockwise != 0.0,
                ));
            }
            _ => {
                let [x, y] = numbers.take();

                points.push([from[0] + x, from[1] + y]);
            }
        }
        at = *points.last().expect("todos llevan a algún sitio");
        // Después de cerrar un trazo, otro empieza donde empezó.
        if lines.last().is_none_or(|line| line.is_closed) {
            lines.push(Line {
                points: vec![start],
                is_closed: false,
            });
        }
        if let Some(line) = lines.last_mut() {
            line.points.append(&mut points);
        }
    }
    lines
}

/// Los números de un trazo.
struct Numbers<'a>(&'a str);

impl Numbers<'_> {
    fn skip(&mut self) {
        self.0 = self.0.trim_start_matches([' ', ',']);
    }

    /// La letra siguiente. Sin ninguna, se repite la anterior.
    fn command(&mut self, last: char) -> Option<char> {
        self.skip();

        let next = self.0.chars().next()?;

        if next.is_ascii_alphabetic() {
            self.0 = &self.0[1..];
            Some(next)
        } else {
            Some(last)
        }
    }

    fn take<const COUNT: usize>(&mut self) -> [f32; COUNT] {
        [(); COUNT].map(|()| {
            self.skip();

            let mut has_point = false;
            let end = self
                .0
                .char_indices()
                .find(|&(at, character)| match character {
                    '-' => at > 0,
                    '.' => std::mem::replace(&mut has_point, true),
                    other => !other.is_ascii_digit(),
                })
                .map_or(self.0.len(), |(at, _)| at);
            let (number, rest) = self.0.split_at(end);

            self.0 = rest;
            number.parse().unwrap_or(0.0)
        })
    }
}

fn curve(start: [f32; 2], [one, two, end]: [[f32; 2]; 3]) -> impl Iterator<Item = [f32; 2]> {
    (1..=STEPS).map(move |step| {
        let t = f32::from(step) / f32::from(STEPS);
        let left = 1.0 - t;
        let weights = [
            left.powi(3),
            3.0 * left.powi(2) * t,
            3.0 * left * t.powi(2),
            t.powi(3),
        ];

        [0, 1].map(|axis| {
            [start, one, two, end]
                .iter()
                .zip(weights)
                .map(|(point, weight)| point[axis] * weight)
                .sum()
        })
    })
}

/// Un arco de circunferencia.
fn arc(
    start: [f32; 2],
    end: [f32; 2],
    radius: f32,
    is_large: bool,
    is_clockwise: bool,
) -> impl Iterator<Item = [f32; 2]> {
    let half = [0, 1].map(|axis| (end[axis] - start[axis]) / 2.0);
    let distance = half[0].hypot(half[1]);
    let radius = radius.max(distance);
    let height = radius
        .mul_add(radius, -(distance * distance))
        .max(0.0)
        .sqrt();
    let side = if is_large == is_clockwise { -1.0 } else { 1.0 };
    // El centro está a un lado del punto medio.
    let across = if distance > 0.0 {
        [-half[1] / distance, half[0] / distance]
    } else {
        [0.0; 2]
    };
    let center = [0, 1].map(|axis| (side * height).mul_add(across[axis], start[axis] + half[axis]));
    let angle_of = |point: [f32; 2]| (point[1] - center[1]).atan2(point[0] - center[0]);
    let (from, to) = (angle_of(start), angle_of(end));
    let mut turn = to - from;

    if is_clockwise && turn < 0.0 {
        turn += std::f32::consts::TAU;
    } else if !is_clockwise && turn > 0.0 {
        turn -= std::f32::consts::TAU;
    }
    (1..=STEPS).map(move |step| {
        let angle = (turn * f32::from(step) / f32::from(STEPS)).mul_add(1.0, from);

        [
            angle.cos().mul_add(radius, center[0]),
            angle.sin().mul_add(radius, center[1]),
        ]
    })
}

/// Un icono que no está: un marco con una línea.
const UNKNOWN: &str =
    "M3.5 2.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z|M5.5 8h5";

/// Los trazos de un icono. Da igual que su nombre termine en `-symbolic`: todos son de un solo color.
fn find(name: &str) -> Option<&'static str> {
    let name = name.strip_suffix("-symbolic").unwrap_or(name);

    ICONS
        .iter()
        .find(|(names, _)| names.split(' ').any(|own| own == name))
        .map(|(_, path)| *path)
}

/// Los nombres de cada icono y sus trazos, separados por `|`.
const ICONS: &[(&str, &str)] = &[
    // Archivos
    (
        "document-new",
        "M9 1.5H4.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5ZM9 1.5V5h3.5M8 7.5v5M5.5 10h5",
    ),
    (
        "document-open folder-open",
        "M1.5 12.5v-9a1 1 0 0 1 1-1h3.5l1.5 2h5a1 1 0 0 1 1 1V7M1.5 12.5 3.5 7h11l-2 6h-10a1 1 0 0 1-1-.5",
    ),
    (
        "document-save",
        "M3.5 2.5h7.1l2.9 2.9v7.1a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM5.5 2.5V5h4V2.5M4.5 13.5v-5h7v5",
    ),
    (
        "document-save-as",
        "M9 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h7.1l2.9 2.9V7M5.5 2.5V5h4V2.5M4.5 13.5v-5h4.5M10.5 14.5l.4-1.9 3-3 1.5 1.5-3 3Z",
    ),
    (
        "document-print printer",
        "M4.5 6V2.5h7V6M4.5 11.5h-2a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-2M4.5 9.5h7v4h-7Z",
    ),
    (
        "document-properties document-edit",
        "M12.5 8V5L9 1.5H4.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1H7M9 1.5V5h3.5M9 14.5l.5-2 4-4 1.5 1.5-4 4Z",
    ),
    (
        "text-x-generic document text-x-script",
        "M9 1.5H4.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5ZM9 1.5V5h3.5M5.5 8h5M5.5 10.5h5",
    ),
    (
        "folder",
        "M1.5 12.5v-9a1 1 0 0 1 1-1h3.5l1.5 2h6a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z",
    ),
    (
        "folder-new",
        "M8 13.5H2.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3.5l1.5 2h6a1 1 0 0 1 1 1V8M12 9.5v5M9.5 12h5",
    ),
    // Edición
    (
        "edit-copy",
        "M5.5 5.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM4.5 10.5h-1a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v1",
    ),
    (
        "edit-cut",
        "O4.5 12 2|O11.5 12 2|M5.7 10.4 11.5 2M10.3 10.4 4.5 2",
    ),
    (
        "edit-paste",
        "M5.5 3h-2a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-2M5.5 1.5h5v3h-5ZM5 8h6M5 11h6",
    ),
    (
        "edit-delete user-trash edit-clear-all",
        "M2.5 4.5h11M6 4.5v-1a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1M3.8 4.5l.7 8.1a1 1 0 0 0 1 .9h5a1 1 0 0 0 1-.9l.7-8.1M6.75 7v4M9.25 7v4",
    ),
    (
        "edit-undo",
        "M5.5 2.5 2.5 5.5l3 3M2.5 5.5H10a3.5 3.5 0 0 1 0 7H6",
    ),
    (
        "edit-redo",
        "M10.5 2.5l3 3-3 3M13.5 5.5H6a3.5 3.5 0 0 0 0 7h4",
    ),
    ("edit-find system-search", "O7 7 4.5|M10.25 10.25 14 14"),
    (
        "edit-find-replace",
        "O6.5 6.5 4|M9.4 9.4 11 11M8.5 14.5l.4-1.9 4-4 1.5 1.5-4 4Z",
    ),
    (
        "edit-clear",
        "M6 3.5h7.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6L1.5 8ZM8 6.25l3.5 3.5M11.5 6.25 8 9.75",
    ),
    (
        "edit-select-all",
        "M2.5 5V3.5a1 1 0 0 1 1-1H5M11 2.5h1.5a1 1 0 0 1 1 1V5M13.5 11v1.5a1 1 0 0 1-1 1H11M5 13.5H3.5a1 1 0 0 1-1-1V11M5.5 5.5h5v5h-5Z",
    ),
    (
        "edit document-edit-symbolic text-editor",
        "M2.5 13.5 3.25 10.5 10.75 3 13 5.25 5.5 12.75ZM9.25 4.5l2.25 2.25",
    ),
    (
        "insert-link",
        "M6.75 9.25l2.5-2.5M7.5 4.5l1.25-1.25a2.8 2.8 0 0 1 4 4L11.5 8.5M8.5 11.5l-1.25 1.25a2.8 2.8 0 0 1-4-4L4.5 7.5",
    ),
    (
        "insert-image image-x-generic",
        "M2.5 2.5h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z|O5.25 6 1.25|M1.5 11.5 5 8.5l2.5 2 3-3.5 4 4",
    ),
    (
        "image-missing",
        "M8 13.5H2.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1V7|O5.25 6 1.25|M1.5 11.5 5 8.5l2 1.75M10.5 10.5l3.5 3.5M14 10.5l-3.5 3.5",
    ),
    // Listas y movimiento
    ("list-add add", "M8 2.5v11M2.5 8h11"),
    ("list-remove remove", "M2.5 8h11"),
    (
        "go-home user-home",
        "M2 7.5 8 2l6 5.5M3.5 6.25V13.5h3.25v-4h2.5v4h3.25V6.25",
    ),
    ("go-previous", "M13.5 8h-11M7 3.5 2.5 8 7 12.5"),
    ("go-next", "M2.5 8h11M9 3.5 13.5 8 9 12.5"),
    ("go-up", "M8 13.5v-11M3.5 7 8 2.5 12.5 7"),
    ("go-down", "M8 2.5v11M3.5 9 8 13.5 12.5 9"),
    ("go-first go-top", "M3 3v10M13.5 8H5.5M9.5 4l-4 4 4 4"),
    ("go-last go-bottom", "M13 3v10M2.5 8h8M6.5 4l4 4-4 4"),
    ("pan-down", "M3.5 6 8 10.5 12.5 6"),
    ("pan-up", "M3.5 10 8 5.5 12.5 10"),
    ("pan-start", "M10 3.5 5.5 8 10 12.5"),
    ("pan-end", "M6 3.5 10.5 8 6 12.5"),
    ("open-menu", "M2.5 4h11M2.5 8h11M2.5 12h11"),
    ("view-more", "*O8 3.5 1|*O8 8 1|*O8 12.5 1"),
    // Vista
    (
        "view-refresh",
        "M13.5 2.5v3.25h-3.25M13.2 5.75A5.75 5.75 0 1 0 13.75 8.5",
    ),
    (
        "view-list view-list-bullet",
        "M5.5 4h8M5.5 8h8M5.5 12h8|*O2.75 4 .8|*O2.75 8 .8|*O2.75 12 .8",
    ),
    (
        "view-grid view-app-grid",
        "M2.5 2.5h4v4h-4ZM9.5 2.5h4v4h-4ZM2.5 9.5h4v4h-4ZM9.5 9.5h4v4h-4Z",
    ),
    (
        "view-fullscreen",
        "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10",
    ),
    (
        "view-restore",
        "M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5",
    ),
    (
        "view-reveal eye-open",
        "M1.5 8c1.5-2.8 3.8-4.25 6.5-4.25s5 1.45 6.5 4.25c-1.5 2.8-3.8 4.25-6.5 4.25S3 10.8 1.5 8Z|O8 8 2",
    ),
    (
        "view-conceal eye-closed",
        "M1.5 8c1.5-2.8 3.8-4.25 6.5-4.25s5 1.45 6.5 4.25c-1.5 2.8-3.8 4.25-6.5 4.25S3 10.8 1.5 8Z|O8 8 2|M3 13.5l10-11",
    ),
    ("zoom-in", "O7 7 4.5|M10.25 10.25 14 14M7 5v4M5 7h4"),
    ("zoom-out", "O7 7 4.5|M10.25 10.25 14 14M5 7h4"),
    (
        "zoom-original zoom-fit-best",
        "M2.5 5V3.5a1 1 0 0 1 1-1H5M11 2.5h1.5a1 1 0 0 1 1 1V5M13.5 11v1.5a1 1 0 0 1-1 1H11M5 13.5H3.5a1 1 0 0 1-1-1V11|O8 8 2",
    ),
    // Sonido y vídeo
    ("media-playback-start", "M4.5 2.75v10.5L13 8Z"),
    ("media-playback-pause", "M5.5 3.5v9M10.5 3.5v9"),
    (
        "media-playback-stop",
        "M4.5 3.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z",
    ),
    ("media-record", "*O8 8 4"),
    ("media-skip-backward", "M4 3v10M13 3.5 6.5 8 13 12.5Z"),
    ("media-skip-forward", "M12 3v10M3 3.5 9.5 8 3 12.5Z"),
    ("media-seek-backward", "M8 4 3 8l5 4ZM13.5 4l-5 4 5 4Z"),
    ("media-seek-forward", "M8 4l5 4-5 4ZM2.5 4l5 4-5 4Z"),
    (
        "audio-volume-high audio-volume-medium audio-speakers",
        "M2.5 6v4H5l3.5 3V3L5 6ZM10.5 6a2.8 2.8 0 0 1 0 4M12.25 4a5.6 5.6 0 0 1 0 8",
    ),
    (
        "audio-volume-muted",
        "M2.5 6v4H5l3.5 3V3L5 6ZM10.75 6.25l3.5 3.5M14.25 6.25l-3.5 3.5",
    ),
    (
        "audio-input-microphone",
        "M6 4a2 2 0 0 1 4 0v4a2 2 0 0 1-4 0ZM3.5 8a4.5 4.5 0 0 0 9 0M8 12.5v2M5.5 14.5h5",
    ),
    (
        "camera-photo",
        "M2.5 4.5h2.25l1.25-2h4l1.25 2h2.25a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z|O8 8.75 2.5",
    ),
    // Avisos
    (
        "dialog-information help-about",
        "O8 8 6.5|M8 7.25v4|*O8 4.9 .8",
    ),
    (
        "dialog-warning",
        "M8 2 14.5 13.5h-13ZM8 6.25v3.5|*O8 11.6 .75",
    ),
    (
        "dialog-error dialog-critical",
        "O8 8 6.5|M8 4.5V9|*O8 11.25 .75",
    ),
    (
        "dialog-question help-browser help-contents help",
        "O8 8 6.5|M6.25 6.25a1.75 1.75 0 1 1 2.6 1.55c-.5.3-.85.65-.85 1.2|*O8 11.25 .75",
    ),
    (
        "dialog-password changes-prevent system-lock-screen",
        "M4 7h8a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM5 7V5a3 3 0 0 1 6 0v2",
    ),
    (
        "changes-allow",
        "M4 7h8a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM5 7V5a3 3 0 0 1 5.8-1",
    ),
    (
        "object-select emblem-ok emblem-default",
        "M2.5 8.5 6 12l7.5-7.5",
    ),
    ("window-close process-stop", "M3.5 3.5l9 9M12.5 3.5l-9 9"),
    ("window-minimize", "M3 8.5h10"),
    ("window-maximize", "M3.5 3.5h9v9h-9Z"),
    ("window-restore", "M3.5 5.5h7v7h-7ZM5.5 5.5v-2h7v7h-2"),
    ("emblem-important", "M8 3v6.5|*O8 12.5 .9"),
    (
        "starred emblem-favorite",
        "*M8 1.75l1.9 4 4.35.55-3.2 3 .85 4.3L8 11.45 4.1 13.6l.85-4.3-3.2-3 4.35-.55Z",
    ),
    (
        "non-starred bookmark-new",
        "M8 1.75l1.9 4 4.35.55-3.2 3 .85 4.3L8 11.45 4.1 13.6l.85-4.3-3.2-3 4.35-.55Z",
    ),
    // Personas y cosas
    (
        "avatar-default user-info system-users contact-new",
        "O8 5.25 2.75|M2.5 14a5.5 4.5 0 0 1 11 0",
    ),
    (
        "mail-send mail-unread mail-message-new",
        "M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM1.75 4.25 8 9l6.25-4.75",
    ),
    (
        "x-office-calendar",
        "M3.5 3h9a1 1 0 0 1 1 1v8.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM2.5 6.5h11M5.5 1.5v3M10.5 1.5v3",
    ),
    (
        "preferences-system-time alarm appointment-new",
        "O8 8 6.5|M8 4v4l2.75 1.75",
    ),
    (
        "preferences-system emblem-system applications-system",
        "O8 8 2.25|M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
    ),
    (
        "system-run",
        "M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM4 6.25 6 8 4 9.75M7.5 10H11",
    ),
    (
        "system-shutdown application-exit",
        "M8 1.75v5.5M4.7 3.9a5.25 5.25 0 1 0 6.6 0",
    ),
    (
        "network-wireless",
        "M1.75 6.5a9 9 0 0 1 12.5 0M4 9a5.75 5.75 0 0 1 8 0M6.25 11.25a2.5 2.5 0 0 1 3.5 0|*O8 13 .8",
    ),
    (
        "network-server",
        "M2.5 2.5h11v4h-11ZM2.5 9.5h11v4h-11Z|*O5 4.5 .7|*O5 11.5 .7",
    ),
    (
        "web-browser applications-internet",
        "O8 8 6.5|M1.5 8h13M8 1.5c-4 4-4 9 0 13M8 1.5c4 4 4 9 0 13",
    ),
    (
        "send-to document-send",
        "M2 8 14 2.5 10.5 13.5 7.5 9ZM7.5 9 14 2.5",
    ),
    (
        "weather-clear",
        "O8 8 3|M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1",
    ),
    (
        "weather-clear-night",
        "M13.5 9.5A6 6 0 1 1 6.5 2.5a5 5 0 0 0 7 7Z",
    ),
    // Texto
    (
        "format-text-bold",
        "M4.5 2.5h4a2.6 2.6 0 0 1 0 5.2h-4ZM4.5 7.7h4.75a2.9 2.9 0 0 1 0 5.8H4.5Z",
    ),
    ("format-text-italic", "M6.5 2.5H12M4 13.5h5.5M9.5 2.5l-3 11"),
    (
        "format-text-underline",
        "M4.5 2.5v5a3.5 3.5 0 0 0 7 0v-5M3.5 14h9",
    ),
    (
        "format-justify-left",
        "M2.5 3.5h11M2.5 6.5h7M2.5 9.5h11M2.5 12.5h7",
    ),
    (
        "format-justify-center",
        "M2.5 3.5h11M4.5 6.5h7M2.5 9.5h11M4.5 12.5h7",
    ),
    (
        "format-justify-right",
        "M2.5 3.5h11M6.5 6.5h7M2.5 9.5h11M6.5 12.5h7",
    ),
    (
        "format-justify-fill",
        "M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11",
    ),
];

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn every_drawing_stays_in_its_grid() {
        let mut known = HashSet::new();

        for (names, paths) in ICONS.iter().chain([&("", UNKNOWN)]) {
            for name in names.split(' ') {
                assert!(known.insert(name), "«{name}» está dos veces");
            }
            for part in paths.split('|') {
                let lines = read(part.trim_start_matches('*'));

                assert!(!lines.is_empty(), "{names}");
                for [x, y] in lines.into_iter().flat_map(|line| line.points) {
                    assert!(
                        (0.5..=15.5).contains(&x) && (0.5..=15.5).contains(&y),
                        "{names}: {x}, {y}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_symbolic_name_is_the_same_drawing() {
        assert!(exists("edit-copy-symbolic") && exists("edit-copy"));
        assert!(!exists("no-existe"));
    }
}
