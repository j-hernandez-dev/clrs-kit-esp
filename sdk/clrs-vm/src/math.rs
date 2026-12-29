//! Las funciones matemáticas de `clrs.lib.std`.
//!
//! La biblioteca de cada sistema puede dar otra última cifra. Éstas son los mismos cálculos que usaba la 3.0.0 por medio
//! de Node.js, que son públicos: un programa escribe lo mismo que antes, en Windows y en Linux. La raíz cuadrada y
//! redondear son exactas en todas partes, y no hace falta escribirlas aquí.
//!
//! Son los de fdlibm, salvo la reducción de los ángulos enormes:
//!
//! > Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved. Developed at SunPro, a Sun Microsystems, Inc.
//! > business. Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice
//! > is preserved.

mod exponential;
mod inverse;
mod reduction;
mod sine;
mod tangent;

pub(crate) use exponential::{cube_root, exponential, logarithm, logarithm_2, logarithm_10};
pub(crate) use inverse::{arccosine, arcsine};
pub(crate) use sine::{cosine, sine};
pub(crate) use tangent::tangent;

/// Los 32 bits altos de un número: su signo, su exponente y sus primeras cifras.
#[allow(clippy::cast_possible_truncation, reason = "son los 32 bits altos")]
const fn high(x: f64) -> u32 {
    (x.to_bits() >> 32) as u32
}

/// Los 32 bits bajos.
#[allow(clippy::cast_possible_truncation, reason = "son los 32 bits bajos")]
const fn low(x: f64) -> u32 {
    x.to_bits() as u32
}

/// El mismo número con otros 32 bits altos.
const fn with_high(x: f64, high: u32) -> f64 {
    f64::from_bits((high as u64) << 32 | low(x) as u64)
}

/// El mismo número sin sus 32 bits bajos.
const fn without_low(x: f64) -> f64 {
    f64::from_bits(x.to_bits() & 0xffff_ffff_0000_0000)
}

/// `2 ^ exponent`, para un exponente que cabe.
fn power_of_two(exponent: i32) -> f64 {
    let biased = u64::try_from(exponent + 1023).expect("el exponente cabe");

    f64::from_bits(biased << 52)
}

#[cfg(test)]
mod tests {
    use super::{
        arccosine, arcsine, cosine, cube_root, exponential, logarithm, logarithm_2, logarithm_10,
        sine, tangent,
    };

    /// Un número a partir de unos bits al azar: pequeño, entero, grande o cualquiera.
    fn number(index: u32, bits: u64) -> f64 {
        #[allow(clippy::cast_precision_loss, reason = "son 53 bits")]
        let unit = (bits >> 11) as f64 / 9_007_199_254_740_992.0;

        match index % 4 {
            0 => unit * 2.0 - 1.0,
            1 => (unit * 2000.0).trunc() - 1000.0,
            2 => (unit - 0.5) * 2_000_000.0,
            _ => f64::from_bits(bits),
        }
    }

    /// La huella de lo que da una función con los mismos 20 000 números: FNV-1a, con ocho bytes cada vez.
    fn fingerprint(function: fn(f64) -> f64) -> u64 {
        let mut state = 0_u64;

        (0..20_000).fold(0xcbf2_9ce4_8422_2325, |hash, index| {
            // SplitMix64.
            state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);

            let mut bits = state;

            bits = (bits ^ (bits >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            bits = (bits ^ (bits >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            bits ^= bits >> 31;

            let result = function(number(index, bits));
            let bits = if result.is_nan() { 0 } else { result.to_bits() };

            (hash ^ bits).wrapping_mul(0x0100_0000_01b3)
        })
    }

    #[test]
    fn every_digit_is_the_one_of_the_3_0_0() {
        // Las mismas huellas, calculadas con `Math` de Node.js 24.
        for (name, function, expected) in [
            ("sine", sine as fn(f64) -> f64, 0xb044_5d11_96ba_ff36),
            ("cosine", cosine, 0x05ca_cd01_f786_2907),
            ("tangent", tangent, 0xb551_6b25_33a5_d460),
            ("arcsine", arcsine, 0x1722_90f1_4d3a_ba56),
            ("arccosine", arccosine, 0x107f_e502_63fe_78fa),
            ("exponential", exponential, 0xc538_aed9_5fa7_9342),
            ("logarithm", logarithm, 0xe2a0_2a49_2b45_83a7),
            ("logarithm_2", logarithm_2, 0xdf6e_21f5_e871_0985),
            ("logarithm_10", logarithm_10, 0x7de4_b864_644b_d234),
            ("cube_root", cube_root, 0xde4d_b012_6341_c97f),
        ] {
            assert_eq!(fingerprint(function), expected, "{name}");
        }
    }
}
