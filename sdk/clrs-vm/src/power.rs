//! La potencia de dos números.
//!
//! La función de cada sistema a veces falla en la última cifra: en Windows, `123456789 ^ 2` da 15241578750190522, y lo más
//! cercano al resultado es 15241578750190520. Con un exponente entero, que es lo normal, aquí se multiplica con el doble de
//! cifras y se redondea una sola vez. Así el resultado es el mejor posible, y el mismo en todos los sistemas.

/// El mayor exponente entero que se calcula multiplicando.
const MAXIMUM_EXPONENT: f64 = 1024.0;

/// Entre estos dos números no se pierde ninguna cifra al multiplicar.
const SAFE_RANGE: std::ops::Range<f64> = 1e-280..1e280;

/// `x ^ y`. Uno elevado a infinito, o a algo que no es un número, tampoco es un número.
pub(crate) fn power(x: f64, y: f64) -> f64 {
    if y == 2.0 {
        return x * x;
    }
    if y == 0.5 && x > 0.0 {
        return x.sqrt();
    }
    if y.is_nan() || (y.is_infinite() && x.abs() == 1.0) {
        return f64::NAN;
    }
    if y.fract() == 0.0 && y.abs() <= MAXIMUM_EXPONENT {
        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "es un entero pequeño"
        )]
        let result = whole_power(Double(x, 0.0), y.abs() as u32);

        if let Some(result) = result {
            return if y < 0.0 { result.inverse() } else { result.0 };
        }
    }
    x.powf(y)
}

/// Un número con el doble de cifras: lo que vale es la suma de los dos.
#[derive(Clone, Copy)]
struct Double(f64, f64);

impl Double {
    /// Dos números que se suman sin perder nada.
    fn sum(large: f64, small: f64) -> Self {
        let sum = large + small;

        Self(sum, small - (sum - large))
    }

    fn times(self, other: Self) -> Self {
        let Self(product, rest) = multiply(self.0, other.0);

        Self::sum(product, rest + (self.0 * other.1 + self.1 * other.0))
    }

    /// Uno entre este número, ya redondeado.
    fn inverse(self) -> f64 {
        let quotient = 1.0 / self.0;
        let Self(product, rest) = multiply(quotient, self.0);

        quotient + ((1.0 - product) - rest - quotient * self.1) / self.0
    }
}

/// El producto de dos números y lo que se pierde al redondearlo.
fn multiply(x: f64, y: f64) -> Double {
    // Cada número, en dos mitades que se multiplican sin redondear.
    let halves = |number: f64| {
        let shifted = 134_217_729.0 * number;
        let high = shifted - (shifted - number);

        (high, number - high)
    };
    let ((x_high, x_low), (y_high, y_low)) = (halves(x), halves(y));
    let product = x * y;

    Double(
        product,
        ((x_high * y_high - product) + x_high * y_low + x_low * y_high) + x_low * y_low,
    )
}

/// Multiplica un número por sí mismo. Nada, si por el camino hay alguno demasiado grande o demasiado pequeño.
fn whole_power(base: Double, exponent: u32) -> Option<Double> {
    let mut result = Double(1.0, 0.0);
    let mut square = base;
    let mut left = exponent;

    while left > 0 {
        if !SAFE_RANGE.contains(&square.0.abs()) {
            return None;
        }
        if left % 2 == 1 {
            result = result.times(square);
        }
        left /= 2;
        if left > 0 {
            square = square.times(square);
        }
    }
    SAFE_RANGE.contains(&result.0.abs()).then_some(result)
}

#[cfg(test)]
mod tests {
    use super::power;

    #[test]
    fn a_whole_power_that_fits_is_exact() {
        for base in 2..=1000_u64 {
            let mut exact = 1_u64;
            let mut exponent = 0.0;

            while let Some(next) = exact.checked_mul(base).filter(|&next| next < 1 << 53) {
                exact = next;
                exponent += 1.0;
                #[allow(clippy::cast_precision_loss, reason = "son menores que 2^53")]
                let (base, exact) = (base as f64, exact as f64);

                assert_eq!(power(base, exponent), exact, "{base} ^ {exponent}");
            }
        }
        for (x, y, result) in [
            (-2.0, 3.0, -8.0),
            (9.0, 0.5, 3.0),
            (2.0, -1074.0, 5e-324),
            (4.0, -0.5, 0.5),
            (0.0, 5.0, 0.0),
            (7.0, 0.0, 1.0),
            (123_456_789.0, 2.0, 15_241_578_750_190_520.0),
            (31.0, 31.0, 1.706_917_413_072_323_6e46),
            (3.0, 34.0, 16_677_181_699_666_568.0),
            (10.0, -3.0, 0.001),
            (3.0, -1.0, 1.0 / 3.0),
            (1e200, 2.0, f64::INFINITY),
            (1e-200, 3.0, 0.0),
        ] {
            assert_eq!(power(x, y), result, "{x} ^ {y}");
        }
    }

    #[test]
    fn special_powers_are_those_of_the_language() {
        let infinity = f64::INFINITY;

        for (x, y) in [
            (1.0, infinity),
            (-1.0, -infinity),
            (1.0, f64::NAN),
            (-8.0, 1.0 / 3.0),
            (f64::NAN, 1.0),
        ] {
            assert!(power(x, y).is_nan(), "{x} ^ {y}");
        }
        assert_eq!(power(f64::NAN, 0.0), 1.0);
        assert_eq!(power(0.0, -1.0), infinity);
        assert_eq!(power(-0.0, -3.0), -infinity);
        assert_eq!(power(10.0, 400.0), infinity);
        assert_eq!(power(0.5, infinity), 0.0);
    }
}
