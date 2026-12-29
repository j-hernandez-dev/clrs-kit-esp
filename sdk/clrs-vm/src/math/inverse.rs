//! Arcoseno y arcocoseno.

use std::f64::consts::{FRAC_PI_2, FRAC_PI_4, PI};

use super::{high, without_low};

/// Lo que le falta a π/2 para ser exacto.
const HALF_PI_LOW: f64 = f64::from_bits(0x3c91_a626_3314_5c07);

/// La parte que se corrige de `asin(x) = x + x * r`, para `t = x * x`.
fn ratio(t: f64) -> f64 {
    const P: [f64; 6] = [
        f64::from_bits(0x3fc5_5555_5555_5555),
        f64::from_bits(0xbfd4_d612_03eb_6f7d),
        f64::from_bits(0x3fc9_c155_0e88_4455),
        f64::from_bits(0xbfa4_8228_b568_8f3b),
        f64::from_bits(0x3f49_efe0_7501_b288),
        f64::from_bits(0x3f02_3de1_0dfd_f709),
    ];
    const Q: [f64; 4] = [
        f64::from_bits(0xc003_3a27_1c8a_2d4b),
        f64::from_bits(0x4000_2ae5_9c59_8ac8),
        f64::from_bits(0xbfe6_066c_1b8d_0159),
        f64::from_bits(0x3fb3_b8c5_b12e_9282),
    ];

    let p = t * (P[0] + t * (P[1] + t * (P[2] + t * (P[3] + t * (P[4] + t * P[5])))));
    let q = 1.0 + t * (Q[0] + t * (Q[1] + t * (Q[2] + t * Q[3])));

    p / q
}

/// El ángulo que tiene ese seno, en radianes.
pub(crate) fn arcsine(x: f64) -> f64 {
    let size = high(x) & 0x7fff_ffff;

    if x.abs() == 1.0 {
        return x * FRAC_PI_2 + x * HALF_PI_LOW;
    }
    if x.is_nan() || x.abs() > 1.0 {
        return f64::NAN;
    }
    if size < 0x3e40_0000 {
        return x;
    }
    if size < 0x3fe0_0000 {
        return x + x * ratio(x * x);
    }

    let t = (1.0 - x.abs()) * 0.5;
    let r = ratio(t);
    let s = t.sqrt();
    let angle = if size >= 0x3fef_3333 {
        FRAC_PI_2 - (2.0 * (s + s * r) - HALF_PI_LOW)
    } else {
        let w = without_low(s);
        let c = (t - w * w) / (s + w);
        let p = 2.0 * s * r - (HALF_PI_LOW - 2.0 * c);
        let q = FRAC_PI_4 - 2.0 * w;

        FRAC_PI_4 - (p - q)
    };

    if x > 0.0 { angle } else { -angle }
}

/// El ángulo que tiene ese coseno, en radianes.
pub(crate) fn arccosine(x: f64) -> f64 {
    let size = high(x) & 0x7fff_ffff;

    if x == 1.0 {
        return 0.0;
    }
    if x == -1.0 {
        return PI + 2.0 * HALF_PI_LOW;
    }
    if x.is_nan() || x.abs() > 1.0 {
        return f64::NAN;
    }
    if size < 0x3fe0_0000 {
        if size <= 0x3c60_0000 {
            return FRAC_PI_2 + HALF_PI_LOW;
        }
        return FRAC_PI_2 - (x - (HALF_PI_LOW - x * ratio(x * x)));
    }

    let z = (1.0 - x.abs()) * 0.5;
    let s = z.sqrt();
    let r = ratio(z);

    if x < 0.0 {
        let w = r * s - HALF_PI_LOW;

        return PI - 2.0 * (s + w);
    }

    let large = without_low(s);
    let c = (z - large * large) / (s + large);

    2.0 * (large + (r * s + c))
}

#[cfg(test)]
mod tests {
    use std::f64::consts::{FRAC_PI_2, PI};

    use super::{arccosine, arcsine};

    #[test]
    fn known_angles_are_exact() {
        assert_eq!((arcsine(1.0), arcsine(-1.0)), (FRAC_PI_2, -FRAC_PI_2));
        assert_eq!((arccosine(1.0), arccosine(-1.0)), (0.0, PI));
        assert_eq!((arcsine(0.0), arccosine(0.0)), (0.0, FRAC_PI_2));
        assert!(arcsine(1.5).is_nan() && arccosine(-1.5).is_nan());
        assert!(arcsine(f64::NAN).is_nan() && arccosine(f64::NAN).is_nan());
    }
}
