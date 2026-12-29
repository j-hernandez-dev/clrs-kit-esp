//! Exponencial, logaritmos y raíz cúbica.

use super::{high, power_of_two, with_high, without_low};

const TWO_54: f64 = 18_014_398_509_481_984.0;
const LN2_HIGH: f64 = f64::from_bits(0x3fe6_2e42_fee0_0000);
const LN2_LOW: f64 = f64::from_bits(0x3dea_39ef_3579_3c76);

/// `e ^ x`
pub(crate) fn exponential(x: f64) -> f64 {
    const INVERSE_LN2: f64 = f64::from_bits(0x3ff7_1547_652b_82fe);
    const P: [f64; 5] = [
        f64::from_bits(0x3fc5_5555_5555_553e),
        f64::from_bits(0xbf66_c16c_16be_bd93),
        f64::from_bits(0x3f11_566a_af25_de2c),
        f64::from_bits(0xbebb_bd41_c5d2_6bf1),
        f64::from_bits(0x3e66_3769_72be_a4d0),
    ];

    let size = high(x) & 0x7fff_ffff;

    if x.is_nan() {
        return x;
    }
    if x > 709.782_712_893_384 {
        return f64::INFINITY;
    }
    if x < -745.133_219_101_941_1 {
        return 0.0;
    }

    // Deja x entre -ln2/2 y ln2/2, y apunta cuántas veces hay que doblar el resultado.
    let mut turns = 0;
    let (mut large, mut small) = (x, 0.0);

    if size > 0x3fd6_2e42 {
        if size < 0x3ff0_a2b2 {
            // El cálculo fallaría en la última cifra.
            if x == 1.0 {
                return std::f64::consts::E;
            }
            turns = if x < 0.0 { -1 } else { 1 };
        } else {
            #[allow(clippy::cast_possible_truncation, reason = "es menor que 1100")]
            let nearest = (INVERSE_LN2 * x + 0.5_f64.copysign(x)) as i32;

            turns = nearest;
        }
        large = x - f64::from(turns) * LN2_HIGH;
        small = f64::from(turns) * LN2_LOW;
    } else if size < 0x3e30_0000 {
        return 1.0 + x;
    }

    let x = large - small;
    let t = x * x;
    let c = x - t * (P[0] + t * (P[1] + t * (P[2] + t * (P[3] + t * P[4]))));

    if turns == 0 {
        return 1.0 - ((x * c) / (c - 2.0) - x);
    }

    let y = 1.0 - ((small - (x * c) / (2.0 - c)) - large);

    match turns {
        1024 => y * 2.0 * power_of_two(1023),
        -1021.. => y * power_of_two(turns),
        // Le faltarán bits.
        _ => y * power_of_two(turns + 1000) * power_of_two(-1000),
    }
}

/// Un número positivo como `m * 2 ^ k`, con `m` cerca de uno.
struct Split {
    /// Los bits altos de las cifras, sin el exponente.
    digits: u32,
    exponent: i32,
    x: f64,
}

/// Prepara un logaritmo. Si no hay nada que calcular, da ya el resultado.
fn split(x: f64) -> Result<Split, f64> {
    if x == 0.0 {
        return Err(f64::NEG_INFINITY);
    }
    if x < 0.0 {
        return Err(f64::NAN);
    }
    if !x.is_finite() {
        return Err(x);
    }

    let (x, exponent) = if high(x) < 0x0010_0000 {
        (x * TWO_54, -54)
    } else {
        (x, 0)
    };
    let high = high(x);

    #[allow(clippy::cast_possible_wrap, reason = "es un exponente")]
    let own = (high >> 20) as i32 - 1023;

    Ok(Split {
        digits: high & 0x000f_ffff,
        exponent: exponent + own,
        x,
    })
}

impl Split {
    /// Deja `x` entre √2/2 y √2.
    fn center(mut self) -> Self {
        let carry = (self.digits + 0x9_5f64) & 0x10_0000;

        self.x = with_high(self.x, self.digits | (carry ^ 0x3ff0_0000));
        if carry > 0 {
            self.exponent += 1;
        }
        self
    }
}

/// Las dos mitades de la serie de `log(1 + f)`, sumadas.
fn series(z: f64) -> f64 {
    const L: [f64; 7] = [
        f64::from_bits(0x3fe5_5555_5555_5593),
        f64::from_bits(0x3fd9_9999_9997_fa04),
        f64::from_bits(0x3fd2_4924_9422_9359),
        f64::from_bits(0x3fcc_71c5_1d8e_78af),
        f64::from_bits(0x3fc7_4664_96cb_03de),
        f64::from_bits(0x3fc3_9a09_d078_c69f),
        f64::from_bits(0x3fc2_f112_df3e_5244),
    ];

    let w = z * z;
    let even = w * (L[1] + w * (L[3] + w * L[5]));
    let odd = z * (L[0] + w * (L[2] + w * (L[4] + w * L[6])));

    odd + even
}

/// El logaritmo natural.
pub(crate) fn logarithm(x: f64) -> f64 {
    let split = match split(x) {
        Ok(split) => split,
        Err(result) => return result,
    };
    let digits = split.digits;
    let Split { exponent, x, .. } = split.center();
    let turns = f64::from(exponent);
    let f = x - 1.0;

    if (0x000f_ffff & (2 + digits)) < 3 {
        // Muy cerca de una potencia de dos.
        if f == 0.0 {
            return turns * LN2_HIGH + turns * LN2_LOW;
        }

        let r = f * f * (0.5 - 0.333_333_333_333_333_3 * f);

        return if exponent == 0 {
            f - r
        } else {
            turns * LN2_HIGH - ((r - turns * LN2_LOW) - f)
        };
    }

    let s = f / (2.0 + f);
    let r = series(s * s);

    if (0x6_147a..=0x6_b851).contains(&digits) && digits != 0x6_147a {
        let half = 0.5 * f * f;

        return if exponent == 0 {
            f - (half - s * (half + r))
        } else {
            turns * LN2_HIGH - ((half - (s * (half + r) + turns * LN2_LOW)) - f)
        };
    }
    if exponent == 0 {
        f - s * (f - r)
    } else {
        turns * LN2_HIGH - ((s * (f - r) - turns * LN2_LOW) - f)
    }
}

/// El logaritmo en base dos.
pub(crate) fn logarithm_2(x: f64) -> f64 {
    const INVERSE_HIGH: f64 = f64::from_bits(0x3ff7_1547_6520_0000);
    const INVERSE_LOW: f64 = f64::from_bits(0x3de7_05fc_2eef_a200);

    if x == 1.0 {
        return 0.0;
    }

    let Split { exponent, x, .. } = match split(x) {
        Ok(split) => split.center(),
        Err(result) => return result,
    };
    let y = f64::from(exponent);
    let f = x - 1.0;
    let half = 0.5 * f * f;
    let s = f / (2.0 + f);
    let r = s * (half + series(s * s));
    let large = without_low(f - half);
    let small = (f - large) - half + r;
    let high = large * INVERSE_HIGH;
    let low = (small + large) * INVERSE_LOW + small * INVERSE_HIGH;
    let sum = y + high;

    (low + ((y - sum) + high)) + sum
}

/// El logaritmo en base diez.
pub(crate) fn logarithm_10(x: f64) -> f64 {
    const INVERSE_LN10: f64 = f64::from_bits(0x3fdb_cb7b_1526_e50e);
    const LOG10_2_HIGH: f64 = f64::from_bits(0x3fd3_4413_509f_6000);
    const LOG10_2_LOW: f64 = f64::from_bits(0x3d59_fef3_11f1_2b36);

    let Split {
        digits,
        exponent,
        x,
    } = match split(x) {
        Ok(split) => split,
        Err(result) => return result,
    };
    let is_small = exponent < 0;
    let y = f64::from(exponent + i32::from(is_small));
    let x = with_high(x, digits | (0x3ff - u32::from(is_small)) << 20);
    let z = y * LOG10_2_LOW + INVERSE_LN10 * logarithm(x);

    z + y * LOG10_2_HIGH
}

/// La raíz cúbica.
pub(crate) fn cube_root(x: f64) -> f64 {
    const P: [f64; 5] = [
        f64::from_bits(0x3ffe_03e6_0f61_e692),
        f64::from_bits(0xbffe_28e0_92f0_2420),
        f64::from_bits(0x3ff9_f160_4a49_d6c2),
        f64::from_bits(0xbfe8_44cb_bee7_51d9),
        f64::from_bits(0x3fc2_b000_d4e4_edd7),
    ];

    if x == 0.0 || !x.is_finite() {
        return x;
    }

    let sign = high(x) & 0x8000_0000;
    let size = high(x) & 0x7fff_ffff;
    // Dividir el exponente entre tres da una primera aproximación.
    let start = if size < 0x0010_0000 {
        (high(x * TWO_54) & 0x7fff_ffff) / 3 + 696_219_795
    } else {
        size / 3 + 715_094_163
    };
    let t = with_high(0.0, sign | start);
    let r = (t * t) * (t / x);
    let t = t * ((P[0] + r * (P[1] + r * P[2])) + ((r * r) * r) * (P[3] + r * P[4]));
    let t = f64::from_bits((t.to_bits() + 0x8000_0000) & 0xffff_ffff_c000_0000);
    let r = x / (t * t);

    t + t * ((r - t) / ((t + t) + r))
}

#[cfg(test)]
mod tests {
    use super::{cube_root, exponential, logarithm, logarithm_2, logarithm_10};

    #[test]
    fn exact_results_are_exact() {
        for exponent in 0..=300 {
            let number = f64::from(exponent);

            assert_eq!(logarithm_2(2_f64.powi(exponent)), number);
        }
        for (exponent, power) in [(0.0, 1.0), (1.0, 10.0), (3.0, 1000.0), (15.0, 1e15)] {
            assert_eq!(logarithm_10(power), exponent);
        }
        for base in -200..=200 {
            let number = f64::from(base);

            assert_eq!(cube_root(number * number * number), number);
        }
        assert_eq!(exponential(0.0), 1.0);
        assert_eq!(exponential(1.0), std::f64::consts::E);
        assert_eq!(logarithm(std::f64::consts::E), 1.0);
    }

    #[test]
    fn what_has_no_result_is_infinite_or_not_a_number() {
        for function in [logarithm, logarithm_2, logarithm_10] {
            assert_eq!(function(0.0), f64::NEG_INFINITY);
            assert_eq!(function(f64::INFINITY), f64::INFINITY);
            assert!(function(-1.0).is_nan() && function(f64::NAN).is_nan());
        }
        assert_eq!(exponential(710.0), f64::INFINITY);
        assert_eq!(exponential(-746.0), 0.0);
        assert_eq!(exponential(-745.0), 5e-324);
        assert!(cube_root(f64::NAN).is_nan());
    }
}
