//! El aviso de lo que quedó sin liberar al terminar un programa.

use std::collections::{HashMap, HashSet};

use bytecode::Line;
use catalogo::memory::{RELEASE, WEAKEN};

use super::Memory;
use super::pointers::Holder;
use crate::value::BlockRef;

/// Cuántas líneas se nombran.
const MAXIMUM_LINES: usize = 10;

/// Los bloques que se reservaron en la misma línea.
#[derive(Debug, Clone, Copy)]
struct Group {
    line: Option<Line>,
    /// En qué orden se reservó el primero.
    first: u32,
    blocks: usize,
    bytes: u64,
}

impl Group {
    fn describe(self) -> String {
        describe(self.blocks, self.bytes)
    }
}

/// «2 bloques, 20 bytes»
fn describe(blocks: usize, bytes: u64) -> String {
    let count = |amount: String, one: &str, many: &str| {
        if amount == "1" {
            format!("1 {one}")
        } else {
            format!("{amount} {many}")
        }
    };

    format!(
        "{}, {}",
        count(blocks.to_string(), "bloque", "bloques"),
        count(bytes.to_string(), "byte", "bytes")
    )
}

impl Memory {
    /// De los bloques sin liberar, los compartidos que se poseen entre sí y lo que sólo cuelga de ellos. Se descartan los
    /// que tienen algún dueño que no es otro de esos bloques.
    fn cycles(&self) -> HashSet<BlockRef> {
        if !self
            .blocks
            .iter()
            .any(|(_, record)| self.blocks.origin(record.origin).is_shared)
        {
            return HashSet::new();
        }

        // Cuántos de los dueños de cada uno son otros bloques. Los de la memoria manual ni poseen ni tienen dueño.
        let mut known: HashMap<BlockRef, u32> = self
            .blocks
            .iter()
            .filter(|(_, record)| self.blocks.origin(record.origin).is_owned)
            .map(|(block, _)| (block, 0))
            .collect();

        for block in known.keys().copied().collect::<Vec<_>>() {
            for inner in self.owned_blocks(block) {
                if let Some(owners) = known.get_mut(&inner) {
                    *owners += 1;
                }
            }
        }

        let mut pending: Vec<_> = known
            .iter()
            .filter(|&(&block, &owners)| {
                if self.blocks.origin_of(block).is_shared {
                    owners < self.blocks.owners(block)
                } else {
                    self.blocks.holder(block) == Holder::Nobody
                }
            })
            .map(|(&block, _)| block)
            .collect();

        while let Some(block) = pending.pop() {
            if known.remove(&block).is_some() {
                pending.extend(self.owned_blocks(block));
            }
        }
        known.into_keys().collect()
    }

    /// Lo que quedó sin liberar, o nada. Los bloques compartidos que se poseen entre sí van aparte, porque su solución es
    /// otra.
    pub fn describe_unreleased(&self) -> Option<String> {
        let cycles = self.cycles();
        let groups = |in_cycle: bool| {
            let mut groups: HashMap<Option<Line>, Group> = HashMap::new();

            for (block, record) in self.blocks.iter() {
                if cycles.contains(&block) != in_cycle {
                    continue;
                }

                let line = self.blocks.origin(record.origin).line;
                let group = groups.entry(line).or_insert(Group {
                    line,
                    first: record.serial,
                    blocks: 0,
                    bytes: 0,
                });

                // El orden puede dar la vuelta: se compara por su diferencia.
                if is_before(record.serial, group.first) {
                    group.first = record.serial;
                }
                group.blocks += 1;
                group.bytes += u64::from(self.blocks.size_of(block));
            }
            groups.into_values().collect::<Vec<_>>()
        };
        let (what, verb) = if cycles.len() == 1 {
            ("Un bloque compartido se posee a sí mismo", "se queda")
        } else {
            (
                "Son bloques compartidos que se poseen entre sí",
                "se quedan",
            )
        };
        let notices: Vec<_> = [
            (
                groups(false),
                "",
                format!("«{RELEASE}» libera un bloque cuando ya no se necesita."),
            ),
            (
                groups(true),
                " en un ciclo",
                format!(
                    "{what}, y nunca {verb} sin dueños. \
                     «{WEAKEN}» apunta a un bloque sin ser su dueño."
                ),
            ),
        ]
        .into_iter()
        .filter(|(groups, ..)| !groups.is_empty())
        .map(|(groups, reason, advice)| self.describe_groups(groups, reason, &advice))
        .collect();

        (!notices.is_empty()).then(|| notices.join("\n\n"))
    }

    /// Las líneas van en el orden en que se reservó lo primero que queda de cada una.
    fn describe_groups(&self, mut groups: Vec<Group>, reason: &str, advice: &str) -> String {
        groups.sort_by(|left, right| {
            is_before(right.first, left.first).cmp(&is_before(left.first, right.first))
        });

        let total = describe(
            groups.iter().map(|group| group.blocks).sum(),
            groups.iter().map(|group| group.bytes).sum(),
        );
        let mut lines = vec![format!("⚠ Quedó memoria sin liberar{reason}: {total}.")];

        for group in groups.iter().take(MAXIMUM_LINES) {
            let place = self.describe_line(group.line);
            let place = place.strip_prefix("la ").unwrap_or(&place);
            let mut letters = place.chars();
            let first: String = letters
                .next()
                .into_iter()
                .flat_map(char::to_uppercase)
                .collect();

            lines.push(format!(
                "  {first}{}: {}",
                letters.as_str(),
                group.describe()
            ));
        }
        if groups.len() > MAXIMUM_LINES {
            let rest = groups.len() - MAXIMUM_LINES;
            let noun = if rest == 1 {
                "línea más"
            } else {
                "líneas más"
            };

            lines.push(format!("  Y en {rest} {noun}."));
        }
        lines.push(format!("  {advice}"));
        lines.join("\n")
    }
}

/// Si una reserva se hizo antes que otra.
const fn is_before(left: u32, right: u32) -> bool {
    left.wrapping_sub(right).cast_signed() < 0
}
