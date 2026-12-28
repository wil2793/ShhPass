use rand::rngs::OsRng;
use rand::seq::SliceRandom;
use rand::Rng;
use serde::Deserialize;

const UPPER: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER: &str = "abcdefghijklmnopqrstuvwxyz";
const DIGITS: &str = "0123456789";
const SYMBOLS: &str = "!@#$%^&*()-_=+[]{}<>?";

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GenOpts {
    pub length: usize,
    pub upper: bool,
    pub lower: bool,
    pub digits: bool,
    pub symbols: bool,
}

/// Genera una contraseña con el generador del sistema operativo (OsRng).
/// Garantiza al menos un carácter de cada grupo seleccionado.
pub fn generate(o: &GenOpts) -> String {
    let sets: Vec<Vec<char>> = [
        (o.upper, UPPER),
        (o.lower, LOWER),
        (o.digits, DIGITS),
        (o.symbols, SYMBOLS),
    ]
    .iter()
    .filter(|(on, _)| *on)
    .map(|(_, s)| s.chars().collect())
    .collect();
    if sets.is_empty() {
        return String::new();
    }
    let len = o.length.clamp(sets.len().max(4), 256);
    let pool: Vec<char> = sets.iter().flatten().copied().collect();
    let mut rng = OsRng;
    let mut out: Vec<char> = sets
        .iter()
        .map(|s| s[rng.gen_range(0..s.len())])
        .collect();
    while out.len() < len {
        out.push(pool[rng.gen_range(0..pool.len())]);
    }
    out.shuffle(&mut rng);
    out.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn respeta_longitud_y_clases() {
        let o = GenOpts { length: 20, upper: true, lower: true, digits: true, symbols: true };
        for _ in 0..200 {
            let p = generate(&o);
            assert_eq!(p.chars().count(), 20);
            assert!(p.chars().any(|c| c.is_ascii_uppercase()));
            assert!(p.chars().any(|c| c.is_ascii_lowercase()));
            assert!(p.chars().any(|c| c.is_ascii_digit()));
            assert!(p.chars().any(|c| SYMBOLS.contains(c)));
        }
    }

    #[test]
    fn solo_digitos() {
        let o = GenOpts { length: 12, upper: false, lower: false, digits: true, symbols: false };
        assert!(generate(&o).chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn sin_clases_devuelve_vacio() {
        let o = GenOpts { length: 12, upper: false, lower: false, digits: false, symbols: false };
        assert!(generate(&o).is_empty());
    }
}
