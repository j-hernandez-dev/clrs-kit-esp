//! Convierte en una imagen lo que se dibuja, sin tarjeta gráfica.

use std::collections::HashMap;
use std::path::Path;

use egui::epaint::textures::TexturesDelta;
use egui::epaint::{ClippedPrimitive, ImageData, Primitive, Vertex};
use egui::{Color32, Rgba, TextureId};

/// Una imagen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    /// Cuántos puntos tiene a lo ancho.
    pub width: usize,
    /// Cuántos tiene a lo alto.
    pub height: usize,
    /// Sus colores, de izquierda a derecha y de arriba abajo.
    pub pixels: Vec<Color32>,
}

/// Lo que se pega sobre los triángulos: las letras y las imágenes.
#[derive(Default)]
pub struct Textures(HashMap<TextureId, Picture>);

impl Textures {
    pub fn update(&mut self, mut delta: TexturesDelta) {
        for (&id, changes) in &delta.set {
            for change in changes {
                let ImageData::Color(image) = &change.image;
                let [width, height] = image.resolution();

                match change.pos {
                    None => {
                        self.0.insert(
                            id,
                            Picture {
                                width,
                                height,
                                pixels: image.pixels().to_vec(),
                            },
                        );
                    }
                    Some([left, top]) => {
                        if let Some(texture) = self.0.get_mut(&id) {
                            for row in 0..height {
                                let start = (top + row) * texture.width + left;

                                texture.pixels[start..start + width]
                                    .copy_from_slice(&image.pixels()[row * width..][..width]);
                            }
                        }
                    }
                }
            }
        }
        for id in &delta.free {
            self.0.remove(id);
        }
        // Ya está todo aquí.
        delta.clear();
    }
}

impl Picture {
    /// La guarda en un archivo PNG.
    pub fn save(&self, path: &Path) -> Result<(), String> {
        let bytes: Vec<u8> = self
            .pixels
            .iter()
            .flat_map(Color32::to_srgba_unmultiplied)
            .collect();
        let size = |side: usize| u32::try_from(side).map_err(|error| error.to_string());

        image::save_buffer(
            path,
            &bytes,
            size(self.width)?,
            size(self.height)?,
            image::ColorType::Rgba8,
        )
        .map_err(|error| format!("{}: {error}", path.display()))
    }

    /// Lee un archivo PNG.
    pub fn read(path: &Path) -> Result<Self, String> {
        let image = image::open(path)
            .map_err(|error| format!("{}: {error}", path.display()))?
            .into_rgba8();
        let side = |side: u32| usize::try_from(side).unwrap_or(usize::MAX);

        Ok(Self {
            width: side(image.width()),
            height: side(image.height()),
            pixels: image
                .pixels()
                .map(|pixel| {
                    let [red, green, blue, alpha] = pixel.0;

                    Color32::from_rgba_unmultiplied(red, green, blue, alpha)
                })
                .collect(),
        })
    }

    /// Cuántos puntos se ven distintos en otra. Nada, si no miden lo mismo.
    pub fn differences(&self, other: &Self) -> Option<usize> {
        // Un redondeo distinto no se ve.
        const TOLERANCE: u8 = 12;

        let is_same = |one: &Color32, other: &Color32| {
            one.to_array()
                .into_iter()
                .zip(other.to_array())
                .all(|(one, other)| one.abs_diff(other) <= TOLERANCE)
        };

        (self.width == other.width && self.height == other.height).then(|| {
            self.pixels
                .iter()
                .zip(&other.pixels)
                .filter(|(one, other)| !is_same(one, other))
                .count()
        })
    }

    /// Varias en una sola, una al lado de otra.
    pub fn beside(pictures: &[Self]) -> Self {
        const GAP: usize = 12;

        let width = pictures.iter().map(|picture| picture.width + GAP).sum();
        let height = pictures.iter().map(|picture| picture.height).max();
        let mut whole = Self {
            width,
            height: height.unwrap_or(0),
            pixels: vec![Color32::GRAY; width * height.unwrap_or(0)],
        };
        let mut left = 0;

        for picture in pictures {
            for (row, line) in picture.pixels.chunks_exact(picture.width).enumerate() {
                whole.pixels[row * width + left..][..picture.width].copy_from_slice(line);
            }
            left += picture.width + GAP;
        }
        whole
    }

    /// El color de un punto, de 0 a 1, mezclando los cuatro más cercanos.
    #[allow(
        clippy::cast_precision_loss,
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "son posiciones dentro de la imagen"
    )]
    fn sample(&self, u: f32, v: f32) -> Rgba {
        let x = u.mul_add(self.width as f32, -0.5).max(0.0);
        let y = v.mul_add(self.height as f32, -0.5).max(0.0);
        let (left, top) = (x as usize, y as usize);
        let (along, down) = (x.fract(), y.fract());
        let at = |x: usize, y: usize| {
            Rgba::from(self.pixels[y.min(self.height - 1) * self.width + x.min(self.width - 1)])
        };
        let mix = |one: Rgba, other: Rgba, how: f32| one * (1.0 - how) + other * how;

        mix(
            mix(at(left, top), at(left + 1, top), along),
            mix(at(left, top + 1), at(left + 1, top + 1), along),
            down,
        )
    }
}

/// Dibuja unos triángulos.
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss,
    reason = "son posiciones dentro de la imagen"
)]
pub fn paint(size: [f32; 2], shapes: &[ClippedPrimitive], textures: &Textures) -> Picture {
    let [width, height] = size.map(|side| side.ceil().max(1.0) as usize);
    let mut picture = Picture {
        width,
        height,
        pixels: vec![Color32::TRANSPARENT; width * height],
    };

    for shape in shapes {
        let Primitive::Mesh(mesh) = &shape.primitive else {
            continue;
        };
        let texture = textures.0.get(&mesh.texture_id);
        let clip = [
            shape.clip_rect.min.x.max(0.0).round() as usize,
            shape.clip_rect.min.y.max(0.0).round() as usize,
            (shape.clip_rect.max.x.max(0.0).round() as usize).min(width),
            (shape.clip_rect.max.y.max(0.0).round() as usize).min(height),
        ];

        for triangle in mesh.indices.as_chunks::<3>().0 {
            let corners = triangle.map(|corner| mesh.vertices[corner as usize]);

            fill(&mut picture, corners, clip, texture);
        }
    }
    picture
}

/// Rellena un triángulo.
#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss,
    reason = "son posiciones dentro de la imagen"
)]
fn fill(
    picture: &mut Picture,
    [one, mut two, mut three]: [Vertex; 3],
    [left, top, right, bottom]: [usize; 4],
    texture: Option<&Picture>,
) {
    let edge = |from: egui::Pos2, to: egui::Pos2, x: f32, y: f32| {
        (to.x - from.x).mul_add(y - from.y, -((to.y - from.y) * (x - from.x)))
    };
    let mut area = edge(one.pos, two.pos, three.pos.x, three.pos.y);

    if area == 0.0 {
        return;
    }
    // Siempre se recorre en el mismo sentido.
    if area < 0.0 {
        std::mem::swap(&mut two, &mut three);
        area = -area;
    }

    let xs = [one.pos.x, two.pos.x, three.pos.x];
    let ys = [one.pos.y, two.pos.y, three.pos.y];
    let least = |values: [f32; 3]| values.into_iter().fold(f32::INFINITY, f32::min).max(0.0);
    let most = |values: [f32; 3]| values.into_iter().fold(0.0, f32::max).ceil();
    let colors = [one, two, three].map(|corner| Rgba::from(corner.color));

    for y in (least(ys) as usize).max(top)..(most(ys) as usize).min(bottom) {
        for x in (least(xs) as usize).max(left)..(most(xs) as usize).min(right) {
            let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
            let weights = [
                edge(two.pos, three.pos, px, py) / area,
                edge(three.pos, one.pos, px, py) / area,
                edge(one.pos, two.pos, px, py) / area,
            ];
            // Un lado compartido es de un solo triángulo.
            let is_inside = weights
                .iter()
                .zip([(two, three), (three, one), (one, two)])
                .all(|(&weight, (from, to))| {
                    weight > 0.0
                        || (weight == 0.0
                            && (from.pos.y < to.pos.y
                                || (from.pos.y == to.pos.y && from.pos.x < to.pos.x)))
                });

            if !is_inside {
                continue;
            }

            let mix = |values: [f32; 3]| {
                values
                    .iter()
                    .zip(weights)
                    .map(|(value, weight)| value * weight)
                    .sum::<f32>()
            };
            let mut color =
                colors[0] * weights[0] + colors[1] * weights[1] + colors[2] * weights[2];

            if let Some(texture) = texture {
                let u = mix([one.uv.x, two.uv.x, three.uv.x]);
                let v = mix([one.uv.y, two.uv.y, three.uv.y]);

                color = multiply(color, texture.sample(u, v));
            }

            let below = &mut picture.pixels[y * picture.width + x];

            *below = blend(*below, color.into());
        }
    }
}

fn multiply(one: Rgba, other: Rgba) -> Rgba {
    Rgba::from_rgba_premultiplied(
        one.r() * other.r(),
        one.g() * other.g(),
        one.b() * other.b(),
        one.a() * other.a(),
    )
}

/// Pone un color encima de otro, como hace una tarjeta gráfica.
fn blend(below: Color32, above: Color32) -> Color32 {
    let rest = 255 - u16::from(above.a());
    let mix = |above: u8, below: u8| {
        u8::try_from((u16::from(above) + u16::from(below) * rest / 255).min(255)).unwrap_or(u8::MAX)
    };

    Color32::from_rgba_premultiplied(
        mix(above.r(), below.r()),
        mix(above.g(), below.g()),
        mix(above.b(), below.b()),
        mix(above.a(), below.a()),
    )
}
