//! Seno y coseno.

use super::reduction::{Angle, reduce};
use super::{high, with_high};

/// `sin(angle + rest)`, entre -π/4 y π/4.
fn small_sine(angle: f64, rest: f64) -> f64 {
    const S: [f64; 6] = [
        f64::from_bits(0xbfc5_5555_5555_5549),
        f64::from_bits(0x3f81_1111_1110_f8a6),
        f64::from_bits(0xbf2a_01a0_19c1_61d5),
        f64::from_bits(0x3ec7_1de3_57b1_fe7d),
        f64::from_bits(0xbe5a_e5e6_8a2b_9ceb),
        f64::from_bits(0x3de5_d93a_5acf_d57c),
    ];

    if high(angle) & 0x7fff_ffff < 0x3e40_0000 {
        return angle;
    }

    let z = angle * angle;
    let v = z * angle;
    let r = S[1] + z * (S[2] + z * (S[3] + z * (S[4] + z * S[5])));

    if rest == 0.0 {
        angle + v * (S[0] + z * r)
    } else {
        angle - ((z * (0.5 * rest - v * r) - rest) - v * S[0])
    }
}

/// `cos(angle + rest)`, entre -π/4 y π/4.
fn small_cosine(angle: f64, rest: f64) -> f64 {
    const C: [f64; 6] = [
        f64::from_bits(0x3fa5_5555_5555_554c),
        f64::from_bits(0xbf56_c16c_16c1_5177),
        f64::from_bits(0x3efa_01a0_19cb_1590),
        f64::from_bits(0xbe92_7e4f_809c_52ad),
        f64::from_bits(0x3e21_ee9e_bdb4_b1c4),
        f64::from_bits(0xbda8_fae9_be88_38d4),
    ];

    let size = high(angle) & 0x7fff_ffff;

    if size < 0x3e40_0000 {
        return 1.0;
    }

    let z = angle * angle;
    let r = z * (C[0] + z * (C[1] + z * (C[2] + z * (C[3] + z * (C[4] + z * C[5])))));

    if size < 0x3fd3_3333 {
        return 1.0 - (0.5 * z - (z * r - angle * rest));
    }

    // Resta primero una parte que no pierde cifras.
    let part = if size > 0x3fe9_0000 {
        0.281_25
    } else {
        with_high(0.0, size - 0x0020_0000)
    };

    (1.0 - part) - ((0.5 * z - part) - (z * r - angle * rest))
}

/// Entre -π/4 y π/4, un ángulo ya es pequeño.
fn is_small(x: f64) -> bool {
    high(x) & 0x7fff_ffff <= 0x3fe9_21fb
}

/// El seno de un ángulo en radianes.
pub(crate) fn sine(x: f64) -> f64 {
    if is_small(x) {
        return small_sine(x, 0.0);
    }
    if !x.is_finite() {
        return f64::NAN;
    }

    let Angle {
        quadrant,
        angle,
        rest,
    } = reduce(x);

    turned(quadrant, angle, rest)
}

/// El coseno de un ángulo en radianes.
pub(crate) fn cosine(x: f64) -> f64 {
    if is_small(x) {
        return small_cosine(x, 0.0);
    }
    if !x.is_finite() {
        return f64::NAN;
    }

    let Angle {
        quadrant,
        angle,
        rest,
    } = reduce(x);

    // El coseno va un cuarto de vuelta por delante del seno.
    turned(quadrant + 1, angle, rest)
}

/// El seno después de girar esos cuartos de vuelta.
fn turned(quadrant: u32, angle: f64, rest: f64) -> f64 {
    match quadrant % 4 {
        0 => small_sine(angle, rest),
        1 => small_cosine(angle, rest),
        2 => -small_sine(angle, rest),
        _ => -small_cosine(angle, rest),
    }
}

#[cfg(test)]
mod tests {
    use super::{cosine, sine};

    #[test]
    fn known_angles_give_what_they_always_did() {
        use std::f64::consts::{FRAC_PI_2, PI};

        assert_eq!((sine(0.0), cosine(0.0)), (0.0, 1.0));
        assert_eq!((sine(FRAC_PI_2), cosine(PI)), (1.0, -1.0));
        assert_eq!(sine(PI), 1.224_646_799_147_353_2e-16);
        assert_eq!(cosine(FRAC_PI_2), 6.123_233_995_736_766e-17);
        assert_eq!(sine(1e22), -0.852_200_849_767_188_8);
        assert_eq!(cosine(1e22), 0.523_214_785_395_139);
        assert!(sine(f64::INFINITY).is_nan() && cosine(f64::NAN).is_nan());
    }
}
