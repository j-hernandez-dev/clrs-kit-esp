//! Tangente.

use std::f64::consts::FRAC_PI_4;

use super::reduction::{Angle, reduce};
use super::{high, without_low};

/// La tangente de un ángulo en radianes.
pub(crate) fn tangent(x: f64) -> f64 {
    if high(x) & 0x7fff_ffff <= 0x3fe9_21fb {
        return small_tangent(x, 0.0, false);
    }
    if !x.is_finite() {
        return f64::NAN;
    }

    let Angle {
        quadrant,
        angle,
        rest,
    } = reduce(x);

    small_tangent(angle, rest, quadrant % 2 == 1)
}

/// `tan(angle + rest)`, entre -π/4 y π/4, o `-1 / tan(angle + rest)`.
fn small_tangent(angle: f64, rest: f64, is_inverse: bool) -> f64 {
    const T: [f64; 13] = [
        f64::from_bits(0x3fd5_5555_5555_5563),
        f64::from_bits(0x3fc1_1111_1110_fe7a),
        f64::from_bits(0x3fab_a1ba_1bb3_41fe),
        f64::from_bits(0x3f96_64f4_8406_d637),
        f64::from_bits(0x3f82_26e3_e96e_8493),
        f64::from_bits(0x3f6d_6d22_c956_0328),
        f64::from_bits(0x3f57_dbc8_fee0_8315),
        f64::from_bits(0x3f43_44d8_f2f2_6501),
        f64::from_bits(0x3f30_26f7_1a8d_1068),
        f64::from_bits(0x3f14_7e88_a037_92a6),
        f64::from_bits(0x3f12_b80f_32f0_a7e9),
        f64::from_bits(0xbef3_75cb_db60_5373),
        f64::from_bits(0x3efb_2a70_74bf_7ad4),
    ];
    const FRAC_PI_4_LOW: f64 = f64::from_bits(0x3c81_a626_3314_5c07);

    let size = high(angle) & 0x7fff_ffff;

    if size < 0x3e30_0000 {
        return if is_inverse {
            inverse(angle, rest, angle + rest)
        } else {
            angle
        };
    }

    // Cerca de π/4, se calcula lo que falta para llegar.
    let is_near = size >= 0x3fe5_9428;
    let (x, y) = if is_near {
        let (angle, rest) = if angle < 0.0 {
            (-angle, -rest)
        } else {
            (angle, rest)
        };

        ((FRAC_PI_4 - angle) + (FRAC_PI_4_LOW - rest), 0.0)
    } else {
        (angle, rest)
    };
    let z = x * x;
    let w = z * z;
    let odd = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))));
    let even = z * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))));
    let s = z * x;
    let r = y + z * (s * (odd + even) + y) + T[0] * s;
    let w = x + r;

    if is_near {
        let v = if is_inverse { -1.0 } else { 1.0 };
        let result = v - 2.0 * (x - (w * w / (w + v) - r));

        if angle < 0.0 { -result } else { result }
    } else if is_inverse {
        inverse(x, r, w)
    } else {
        w
    }
}

/// `-1 / (x + rest)`, sin perder cifras. `sum` es esa suma, ya redondeada.
fn inverse(x: f64, rest: f64, sum: f64) -> f64 {
    let z = without_low(sum);
    let v = rest - (z - x);
    let quotient = -1.0 / sum;
    let t = without_low(quotient);
    let s = 1.0 + t * z;

    t + quotient * (s + t * v)
}

#[cfg(test)]
mod tests {
    use super::tangent;

    #[test]
    fn known_angles_give_what_they_always_did() {
        use std::f64::consts::{FRAC_PI_2, FRAC_PI_4, PI};

        assert_eq!(tangent(0.0), 0.0);
        assert_eq!(tangent(FRAC_PI_4), 0.999_999_999_999_999_9);
        assert_eq!(tangent(FRAC_PI_2), 16_331_239_353_195_370.0);
        assert_eq!(tangent(PI), -1.224_646_799_147_353_2e-16);
        assert!(tangent(f64::NEG_INFINITY).is_nan());
    }
}
