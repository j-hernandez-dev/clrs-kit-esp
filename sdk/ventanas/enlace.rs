// Lo comparten los programas que abren ventanas: cada `build.rs` lo incluye y llama a `delay_graphics`.

/// Hace que Windows no cargue las bibliotecas gráficas hasta que se abre una ventana.
///
/// Sin esto se cargan siempre, y un programa que sólo escribe en la terminal tarda seis veces más en empezar.
///
/// `user32.dll` y `gdi32.dll` no pueden estar: entre todas las dependencias las nombran de dos formas, con mayúsculas y con
/// minúsculas, y así el enlazador deja mal una de las dos. Se cargan enseguida.
fn delay_graphics() {
    const LIBRARIES: [&str; 15] = [
        "advapi32.dll",
        "api-ms-win-core-winrt-error-l1-1-0.dll",
        "combase.dll",
        "dwmapi.dll",
        "dwrite.dll",
        "dxgi.dll",
        "imm32.dll",
        "ole32.dll",
        "oleaut32.dll",
        "opengl32.dll",
        "setupapi.dll",
        "shell32.dll",
        "shlwapi.dll",
        "uiautomationcore.dll",
        "uxtheme.dll",
    ];

    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../ventanas/enlace.rs");
    // Sólo sabe hacerlo el enlazador de Microsoft.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        return;
    }
    // También en las pruebas: así se comprueba que las ventanas abren igual.
    for kind in ["bins", "tests"] {
        println!("cargo:rustc-link-arg-{kind}=delayimp.lib");
        // Una prueba que no abre ventanas no usa ninguna, y el enlazador avisaría.
        println!("cargo:rustc-link-arg-{kind}=/IGNORE:4199");
        for library in LIBRARIES {
            println!("cargo:rustc-link-arg-{kind}=/DELAYLOAD:{library}");
        }
    }
}
