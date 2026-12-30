//! La base de los ejecutables que no usan ventanas: CLRS VM y nada más.

use std::process::ExitCode;

use clrs::exported::{Base, run_own};

fn main() -> ExitCode {
    run_own(&Base {
        screen: None,
        today: [2000, 1, 1],
        notices: &[include_str!("../../avisos/base.txt")],
    })
}
