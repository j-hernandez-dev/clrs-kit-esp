//! Los archivos de imagen: cuánto miden y cómo se convierten en algo que se puede dibujar.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use clrs_vm::gui::{Image, ImageSource};
use egui::{ColorImage, Context, Id, TextureHandle, TextureId, TextureOptions, Vec2};
use resvg::{tiny_skia, usvg};

use super::measure::pixels;
use crate::icons;

/// Lo más grande que se guarda de una imagen, en cada dirección.
const LARGEST: f32 = 4096.0;

/// Las imágenes que ya se abrieron.
#[derive(Default)]
pub struct Pictures(HashMap<PathBuf, Loaded>);

struct Loaded {
    /// De cuándo es el archivo: si cambia, se vuelve a abrir.
    modified: Option<SystemTime>,
    /// Para qué tamaño se preparó. Sólo importa en un SVG.
    size: [usize; 2],
    texture: Option<TextureHandle>,
}

/// Lo que mide un archivo, y de cuándo es.
type Measured = Option<(Option<SystemTime>, [f32; 2])>;

/// Lo que mide una `Imagen`: lo suyo o, si el programa pidió un tamaño, cabe en un cuadrado de ese lado.
pub fn size(context: &Context, image: &Image) -> [f32; 2] {
    let wanted = pixels(image.size);

    match &image.source {
        ImageSource::Empty => [wanted; 2],
        ImageSource::Icon(_) => [if wanted > 0.0 { wanted } else { icons::SIZE }; 2],
        ImageSource::File(path) => {
            let own = measured(context, path).unwrap_or([icons::SIZE; 2]);
            let longest = own[0].max(own[1]);

            if wanted > 0.0 && longest > 0.0 {
                own.map(|side| (side * wanted / longest).round().max(1.0))
            } else {
                own
            }
        }
    }
}

/// Lo que mide un archivo, sin abrirlo cada vez.
fn measured(context: &Context, path: &Path) -> Option<[f32; 2]> {
    let key = Id::unique(("medida", path));
    let modified = modified(path);
    let known: Option<Measured> = context.data(|data| data.get_temp(key));

    if let Some(Some((when, size))) = known
        && when == modified
    {
        return Some(size);
    }

    let size = read_size(path);

    context.data_mut(|data| data.insert_temp(key, size.map(|size| (modified, size))));
    size
}

fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).ok()?.modified().ok()
}

fn read_size(path: &Path) -> Option<[f32; 2]> {
    if let Ok((width, height)) = image::image_dimensions(path) {
        #[allow(clippy::cast_precision_loss, reason = "ninguna imagen es tan grande")]
        return Some([width as f32, height as f32]);
    }

    let size = read_drawing(path)?.size();

    Some([size.width().ceil(), size.height().ceil()])
}

/// Un SVG. No busca otros archivos: sólo dibuja lo que contiene.
fn read_drawing(path: &Path) -> Option<usvg::Tree> {
    let data = std::fs::read(path).ok()?;

    usvg::Tree::from_data(&data, &usvg::Options::default()).ok()
}

fn read(path: &Path, size: [usize; 2]) -> Option<ColorImage> {
    if let Ok(picture) = image::open(path) {
        let largest = LARGEST as u32;
        let picture = if picture.width().max(picture.height()) > largest {
            picture.thumbnail(largest, largest)
        } else {
            picture
        }
        .to_rgba8();

        return Some(ColorImage::from_rgba_unmultiplied(
            [picture.width() as usize, picture.height() as usize],
            picture.as_raw(),
        ));
    }

    let drawing = read_drawing(path)?;
    let [width, height] = size;
    let mut canvas =
        tiny_skia::Pixmap::new(u32::try_from(width).ok()?, u32::try_from(height).ok()?)?;

    #[allow(clippy::cast_precision_loss, reason = "ninguna imagen es tan grande")]
    let scale = tiny_skia::Transform::from_scale(
        width as f32 / drawing.size().width(),
        height as f32 / drawing.size().height(),
    );

    resvg::render(&drawing, scale, &mut canvas.as_mut());
    Some(ColorImage::from_rgba_premultiplied(size, canvas.data()))
}

impl Pictures {
    /// Una imagen lista para dibujarse con ese tamaño. Nada, si no se pudo abrir.
    pub fn get(&mut self, context: &Context, path: &Path, size: Vec2) -> Option<TextureId> {
        let scale = context.pixels_per_point();
        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "es positivo y tiene un máximo"
        )]
        let size = [size.x, size.y].map(|side| (side * scale).clamp(1.0, LARGEST).ceil() as usize);
        let modified = modified(path);
        let is_known = self.0.get(path).is_some_and(|known| {
            known.modified == modified
                && (known.size == size || path.extension().is_none_or(|own| own != "svg"))
        });

        if !is_known {
            let texture = read(path, size).map(|picture| {
                context.load_texture(
                    path.to_string_lossy(),
                    Arc::new(picture),
                    TextureOptions::LINEAR,
                )
            });

            self.0.insert(
                path.to_owned(),
                Loaded {
                    modified,
                    size,
                    texture,
                },
            );
        }
        self.0
            .get(path)
            .and_then(|known| known.texture.as_ref())
            .map(TextureHandle::id)
    }
}
