//! El comando `clrs`, ejecutado como lo haría una terminal.

use std::process::{Command, Output};

fn clrs(arguments: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_clrs"))
        .args(arguments)
        .output()
        .expect("clrs se puede ejecutar")
}

#[test]
fn version_names_the_command_and_the_bytecode() {
    let output = clrs(&["--version"]);
    let expected = format!(
        "clrs {} (bytecode {})\n",
        env!("CARGO_PKG_VERSION"),
        bytecode::FORMAT_VERSION
    );

    assert!(output.status.success());
    assert_eq!(String::from_utf8_lossy(&output.stdout), expected);
    assert!(output.stderr.is_empty());
}

#[test]
fn an_unknown_order_explains_how_to_use_it() {
    for arguments in [&[][..], &["--otra"], &["--version", "sobra"]] {
        let output = clrs(arguments);

        assert_eq!(output.status.code(), Some(2), "{arguments:?}");
        assert!(output.stdout.is_empty(), "{arguments:?}");
        assert_eq!(
            String::from_utf8_lossy(&output.stderr),
            "Uso: clrs --version\n",
            "{arguments:?}"
        );
    }
}
