//! Cómo se escriben y se leen los números.

/// El texto más corto que identifica un número: `3`, `0.1`, `1e+21` o `1.5e-7`.
///
/// Usa notación científica desde 10²¹ y por debajo de 10⁻⁶.
pub fn number_text(value: f64) -> String {
    if value == 0.0 {
        return "0".to_owned();
    }
    if !value.is_finite() {
        return match value {
            _ if value.is_nan() => "NaN",
            _ if value > 0.0 => "Infinity",
            _ => "-Infinity",
        }
        .to_owned();
    }

    // Rust da las mismas cifras, las mínimas que distinguen al número, siempre como «d.ddde±n».
    let scientific = format!("{:e}", value.abs());
    let (mantissa, exponent) = scientific.split_once('e').expect("lleva exponente");
    let digits = mantissa.replace('.', "");
    let exponent: i32 = exponent.parse().expect("el exponente es un entero");
    let sign = if value < 0.0 { "-" } else { "" };
    let count = i32::try_from(digits.len()).expect("son como mucho 17 cifras");
    // Cuántas cifras van antes del punto.
    let whole = exponent + 1;

    let text = if (count..=21).contains(&whole) {
        digits + &"0".repeat(offset(whole - count))
    } else if (1..=21).contains(&whole) {
        let (integer, fraction) = digits.split_at(offset(whole));
        format!("{integer}.{fraction}")
    } else if (-5..=0).contains(&whole) {
        format!("0.{}{digits}", "0".repeat(offset(-whole)))
    } else {
        let direction = if exponent < 0 { '-' } else { '+' };
        format!("{mantissa}e{direction}{}", exponent.abs())
    };

    format!("{sign}{text}")
}

/// El número que hay escrito en un texto, o nada si tiene algo más. Los espacios de los lados no cuentan,
/// y un texto vacío es cero.
///
/// Además de las formas del lenguaje admite `.5`, `5.`, signos y `0x1F`, `0o17` o `0b101`.
pub fn read_number(text: &str) -> Option<f64> {
    let text = text.trim_matches(is_space);

    if text.is_empty() {
        return Some(0.0);
    }

    let prefix = text.get(..2).map(str::to_ascii_lowercase);
    let radix = match prefix.as_deref() {
        Some("0x") => 16,
        Some("0o") => 8,
        Some("0b") => 2,
        _ => {
            if matches!(text, "Infinity" | "+Infinity") {
                return Some(f64::INFINITY);
            }
            if text == "-Infinity" {
                return Some(f64::NEG_INFINITY);
            }

            // Rust también leería `inf` y `nan`.
            let is_decimal = text
                .bytes()
                .all(|byte| byte.is_ascii_digit() || b"+-.eE".contains(&byte));

            return is_decimal.then(|| text.parse().ok()).flatten();
        }
    };
    let digits = &text[2..];

    // Cifra a cifra, para admitir los que no caben en un entero.
    (!digits.is_empty())
        .then(|| {
            digits.chars().try_fold(0.0, |value, digit| {
                Some(value * f64::from(radix) + f64::from(digit.to_digit(radix)?))
            })
        })
        .flatten()
}

/// Si una letra es un espacio o un salto de línea, de los que no cuentan a los lados de un número.
pub const fn is_space(character: char) -> bool {
    matches!(
        character,
        '\t'..='\r'
            | ' '
            | '\u{a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
            | '\u{feff}'
    )
}

/// Una cantidad de cifras que ya se sabe que no es negativa.
fn offset(count: i32) -> usize {
    usize::try_from(count).expect("no es negativa")
}

#[cfg(test)]
mod tests {
    use super::{number_text, read_number};

    #[test]
    fn numbers_use_the_shortest_text() {
        for (value, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (3.0, "3"),
            (-42.5, "-42.5"),
            (0.1 + 0.2, "0.30000000000000004"),
            (1.0 / 3.0, "0.3333333333333333"),
            (100.0, "100"),
            (123_456_789_012_345_680_000.0, "123456789012345680000"),
            (1e21, "1e+21"),
            (1.234_567_890_123_456_8e29, "1.2345678901234568e+29"),
            (0.000_001, "0.000001"),
            (0.000_000_15, "1.5e-7"),
            (5e-324, "5e-324"),
            (f64::MAX, "1.7976931348623157e+308"),
            (f64::INFINITY, "Infinity"),
            (f64::NEG_INFINITY, "-Infinity"),
            (f64::NAN, "NaN"),
        ] {
            assert_eq!(number_text(value), text);
        }
    }

    #[test]
    fn a_text_is_read_whole_or_not_at_all() {
        for (text, number) in [
            ("3", 3.0),
            ("  -2.5\n", -2.5),
            ("+1e3", 1000.0),
            (".5", 0.5),
            ("5.", 5.0),
            ("", 0.0),
            ("0x1F", 31.0),
            ("0b101", 5.0),
            ("\u{a0}-Infinity", f64::NEG_INFINITY),
        ] {
            assert_eq!(read_number(text), Some(number), "{text}");
        }
        for text in ["3a", "1 2", "inf", "NaN", "e5", "-", "0x", "0xG", "1,5"] {
            assert_eq!(read_number(text), None, "{text}");
        }
    }
}
