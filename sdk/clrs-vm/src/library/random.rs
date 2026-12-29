//! Los números de `Aleatorio`.

use std::hash::{BuildHasher, RandomState};

/// De dónde salen los números.
pub(crate) enum Random {
    /// Siempre los mismos, para repetir un programa.
    Seeded(u32),
    /// Distintos cada vez.
    Free(u64),
}

impl Random {
    pub fn new(seed: Option<u32>) -> Self {
        // Cada proceso crea sus tablas con una clave al azar que da el sistema.
        seed.map_or_else(
            || Self::Free(RandomState::new().hash_one("Aleatorio")),
            Self::Seeded,
        )
    }

    /// Un número desde cero hasta uno, sin llegar.
    pub fn next(&mut self) -> f64 {
        match self {
            // Mulberry32, como en las pruebas de la 3.0.0.
            Self::Seeded(state) => {
                *state = state.wrapping_add(0x6d2b_79f5);

                let mut value = (*state ^ (*state >> 15)).wrapping_mul(*state | 1);

                value ^= value.wrapping_add((value ^ (value >> 7)).wrapping_mul(value | 61));
                f64::from(value ^ (value >> 14)) / 4_294_967_296.0
            }
            // SplitMix64, con las 53 cifras que caben en un número.
            Self::Free(state) => {
                *state = state.wrapping_add(0x9e37_79b9_7f4a_7c15);

                let mut value = *state;

                value = (value ^ (value >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
                value = (value ^ (value >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
                value ^= value >> 31;
                #[allow(clippy::cast_precision_loss, reason = "son 53 bits")]
                let digits = (value >> 11) as f64;

                digits / 9_007_199_254_740_992.0
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Random;

    #[test]
    fn the_same_seed_gives_the_same_numbers() {
        let mut random = Random::new(Some(1));

        assert_eq!(random.next(), 0.627_073_940_588_161_3);
        assert_eq!(random.next(), 0.002_735_721_180_215_478);
    }

    #[test]
    fn every_number_is_between_zero_and_one() {
        let mut random = Random::new(None);
        let numbers: Vec<_> = (0..10_000).map(|_| random.next()).collect();

        assert!(numbers.iter().all(|number| (0.0..1.0).contains(number)));
        for tenth in 0..10 {
            let tenth = f64::from(tenth) / 10.0;
            let count = numbers
                .iter()
                .filter(|&&number| number >= tenth && number < tenth + 0.1)
                .count();

            assert!((800..1200).contains(&count), "{tenth}: {count}");
        }
        assert_ne!(Random::new(None).next(), Random::new(None).next());
    }
}
