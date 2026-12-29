//! Lleva un ángulo a uno pequeño, entre -π/4 y π/4, sin perder cifras.

use std::f64::consts::FRAC_PI_2;

use super::{high, power_of_two, with_high};

/// Un ángulo como `cuadrante * π/2 + ángulo`.
pub(super) struct Angle {
    /// Entre 0 y 3.
    pub(super) quadrant: u32,
    pub(super) angle: f64,
    /// Lo que se perdió al redondear el ángulo.
    pub(super) rest: f64,
}

/// `π/2` en tres trozos de 33 bits, y lo que falta después de cada uno.
const PIECES: [(f64, f64); 3] = [
    (
        f64::from_bits(0x3ff9_21fb_5440_0000),
        f64::from_bits(0x3dd0_b461_1a62_6331),
    ),
    (
        f64::from_bits(0x3dd0_b461_1a60_0000),
        f64::from_bits(0x3ba3_198a_2e03_7073),
    ),
    (
        f64::from_bits(0x3ba3_198a_2e00_0000),
        f64::from_bits(0x397b_839a_2520_49c1),
    ),
];

/// `x` es un número finito, fuera de -π/4 y π/4.
pub(super) fn reduce(x: f64) -> Angle {
    let size = high(x) & 0x7fff_ffff;
    let Angle {
        quadrant,
        angle,
        rest,
    } = if size < 0x4002_d97c {
        first_turn(x.abs(), size)
    } else if size <= 0x4139_21fb {
        medium(x.abs(), size)
    } else {
        large(x.abs())
    };

    if x < 0.0 {
        Angle {
            quadrant: quadrant.wrapping_neg() % 4,
            angle: -angle,
            rest: -rest,
        }
    } else {
        Angle {
            quadrant: quadrant % 4,
            angle,
            rest,
        }
    }
}

/// Hasta 3π/4.
fn first_turn(x: f64, size: u32) -> Angle {
    let near = x - PIECES[0].0;
    // Muy cerca de π/2 hacen falta más cifras.
    let (near, tail) = if size == 0x3ff9_21fb {
        (near - PIECES[1].0, PIECES[1].1)
    } else {
        (near, PIECES[0].1)
    };
    let angle = near - tail;

    Angle {
        quadrant: 1,
        angle,
        rest: (near - angle) - tail,
    }
}

/// Hasta medio millón de cuartos de vuelta.
fn medium(x: f64, size: u32) -> Angle {
    const TURNS: f64 = f64::from_bits(0x3fe4_5f30_6dc9_c883);

    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "es menor que un millón"
    )]
    let quadrant = (x * TURNS + 0.5) as u32;
    let turns = f64::from(quadrant);
    let mut near = x - turns * PIECES[0].0;
    let mut tail = turns * PIECES[0].1;
    let mut angle = near - tail;

    if quadrant >= 32 || size == high(turns * FRAC_PI_2) {
        // Cuántos bits se han perdido al restar: si son muchos, se usa el trozo siguiente de π/2.
        let lost = |angle: f64| (size >> 20).saturating_sub((high(angle) >> 20) & 0x7ff);

        for (allowed, (piece, after)) in [16, 49].into_iter().zip([PIECES[1], PIECES[2]]) {
            if lost(angle) <= allowed {
                break;
            }
            let before = near;

            tail = turns * piece;
            near = before - tail;
            tail = turns * after - ((before - near) - tail);
            angle = near - tail;
        }
    }
    Angle {
        quadrant,
        angle,
        rest: (near - angle) - tail,
    }
}

/// Los primeros 1584 bits de `2/π`, de 24 en 24.
#[rustfmt::skip]
const TWO_OVER_PI: [i32; 66] = [
    0xa2_f983, 0x6e_4e44, 0x15_29fc, 0x27_57d1, 0xf5_34dd, 0xc0_db62,
    0x95_993c, 0x43_9041, 0xfe_5163, 0xab_debb, 0xc5_61b7, 0x24_6e3a,
    0x42_4dd2, 0xe0_0649, 0x2e_ea09, 0xd1_921c, 0xfe_1deb, 0x1c_b129,
    0xa7_3ee8, 0x82_35f5, 0x2e_bb44, 0x84_e99c, 0x70_26b4, 0x5f_7e41,
    0x39_91d6, 0x39_8353, 0x39_f49c, 0x84_5f8b, 0xbd_f928, 0x3b_1ff8,
    0x97_ffde, 0x05_980f, 0xef_2f11, 0x8b_5a0a, 0x6d_1f6d, 0x36_7ecf,
    0x27_cb09, 0xb7_4f46, 0x3f_669e, 0x5f_ea2d, 0x75_27ba, 0xc7_ebe5,
    0xf1_7b3d, 0x07_39f7, 0x8a_5292, 0xea_6bfb, 0x5f_b11f, 0x8d_5d08,
    0x56_0330, 0x46_fc7b, 0x6b_abf0, 0xcf_bc20, 0x9a_f436, 0x1d_a9e3,
    0x91_615e, 0xe6_1b08, 0x65_9985, 0x5f_14a0, 0x68_408d, 0xff_d880,
    0x4d_7327, 0x31_0606, 0x15_56ca, 0x73_a8c9, 0x60_e27b, 0xc0_8c6b,
];

/// `π/2` en trozos de 24 bits.
const HALF_PI: [f64; 5] = [
    f64::from_bits(0x3ff9_21fb_4000_0000),
    f64::from_bits(0x3e74_442d_0000_0000),
    f64::from_bits(0x3cf8_4698_8000_0000),
    f64::from_bits(0x3b78_cc51_6000_0000),
    f64::from_bits(0x39f0_1b83_8000_0000),
];

const TWO_24: f64 = 16_777_216.0;

/// Cuántas cifras de 24 bits se calculan al principio, además de la primera. Casi siempre bastan.
const FIRST_DIGITS: usize = 4;

/// Lo que queda de un ángulo, contado en cuartos de vuelta: `(digits[0] + digits[1] / 2^24 + …) * 2 ^ scale`.
struct Turns {
    quadrant: i32,
    /// La primera es la más alta.
    digits: Vec<i32>,
    scale: i32,
    /// Lo que queda es lo que falta para el cuadrante siguiente.
    is_past: bool,
}

/// Un ángulo enorme: se multiplica por `2/π`, y sólo por los bits que cuentan.
///
/// Es una multiplicación como las que se hacen a mano, con cifras de 24 bits.
fn large(x: f64) -> Angle {
    let turns = turns(x);
    // Vuelve a radianes, cifra por cifra.
    let mut scale = power_of_two(turns.scale);
    let digits: Vec<f64> = turns
        .digits
        .iter()
        .map(|&digit| {
            let value = scale * f64::from(digit);

            scale /= TWO_24;
            value
        })
        .collect();
    let columns: Vec<f64> = (0..digits.len())
        .map(|column| {
            HALF_PI
                .iter()
                .zip(digits[..=column].iter().rev())
                .fold(0.0, |sum, (part, digit)| sum + part * digit)
        })
        .collect();
    let angle = columns.iter().rev().fold(0.0, |sum, column| sum + column);
    let rest = columns[1..]
        .iter()
        .fold(columns[0] - angle, |sum, column| sum + column);
    let sign = if turns.is_past { -1.0 } else { 1.0 };

    Angle {
        quadrant: turns.quadrant.cast_unsigned() % 8,
        angle: sign * angle,
        rest: sign * rest,
    }
}

#[allow(
    clippy::cast_possible_truncation,
    reason = "cada cifra es un entero de 24 bits"
)]
fn turns(x: f64) -> Turns {
    // Las tres cifras del número, de 24 bits.
    let exponent = (high(x) >> 20).cast_signed() - 1046;
    let mut left = with_high(x, high(x).wrapping_sub(exponent.cast_unsigned() << 20));
    let number = [(); 3].map(|()| {
        let digit = left.trunc();

        left = (left - digit) * TWO_24;
        digit
    });
    // Los trozos anteriores a `first` sólo dan vueltas completas.
    let first = (exponent - 3) / 24;
    let scale = exponent - 24 * (first + 1);
    let first = usize::try_from(first).expect("el ángulo es enorme");
    let column = |index: usize| {
        number.iter().enumerate().fold(0.0, |sum, (place, digit)| {
            let chunk = (first + index).checked_sub(place);

            sum + digit * chunk.map_or(0.0, |chunk| f64::from(TWO_OVER_PI[chunk]))
        })
    };
    let mut last = FIRST_DIGITS;

    loop {
        // Se lleva de cada columna a la anterior.
        let mut above = column(last);
        let mut digits: Vec<i32> = (0..last)
            .rev()
            .map(|index| {
                let carry = (above / TWO_24).trunc();
                let digit = (above - TWO_24 * carry) as i32;

                above = column(index) + carry;
                digit
            })
            .collect();

        digits.reverse();

        // De la parte entera sólo cuentan los tres últimos bits.
        let above = above * power_of_two(scale);
        let above = above - 8.0 * (above / 8.0).floor();
        let mut quadrant = above as i32;
        let mut above = above - f64::from(quadrant);
        let is_past = if scale >= 0 {
            // Una parte de los enteros está en la primera cifra.
            let whole = digits[0] >> (24 - scale);

            quadrant += whole;
            digits[0] -= whole << (24 - scale);
            digits[0] >> (23 - scale) > 0
        } else {
            above >= 0.5
        };

        if is_past {
            quadrant += 1;
            let is_changed = complement(&mut digits);

            if scale > 0 {
                digits[0] &= (1 << (24 - scale)) - 1;
            } else if scale < 0 {
                above = 1.0 - above;
                if is_changed {
                    above -= power_of_two(scale);
                }
            }
        }

        if above != 0.0 {
            let whole = above * power_of_two(-scale);
            let carry = (whole / TWO_24).trunc();
            let mut scale = scale;

            digits.insert(0, (whole - TWO_24 * carry) as i32);
            if whole >= TWO_24 {
                digits.insert(0, carry as i32);
                scale += 24;
            }
            return Turns {
                quadrant,
                digits,
                scale,
                is_past,
            };
        }

        let zeros = digits.iter().take_while(|&&digit| digit == 0).count();

        if zeros + FIRST_DIGITS < last {
            digits.drain(..zeros);
            return Turns {
                quadrant,
                digits,
                scale: scale - 24 * (i32::try_from(zeros).expect("son pocas") + 1),
                is_past,
            };
        }
        // Se perdieron cifras al restar: hacen falta tantas más como ceros hay.
        last = zeros + FIRST_DIGITS + 1;
    }
}

/// Uno menos ese número, cuyas cifras van todas después de la coma. Dice si era distinto de cero.
fn complement(digits: &mut [i32]) -> bool {
    let mut is_changed = false;

    for digit in digits.iter_mut().rev() {
        if is_changed {
            *digit = 0x00ff_ffff - *digit;
        } else if *digit != 0 {
            is_changed = true;
            *digit = 0x0100_0000 - *digit;
        }
    }
    is_changed
}
