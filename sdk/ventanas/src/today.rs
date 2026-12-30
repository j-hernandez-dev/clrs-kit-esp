//! La fecha de hoy, que es la que enseña un calendario si el programa no elige otra.

/// Hoy: año, mes y día.
#[cfg(windows)]
#[allow(unsafe_code, reason = "sólo pregunta la hora al sistema")]
pub fn today() -> [i32; 3] {
    // SAFETY: no recibe nada.
    let now = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };

    [now.wYear.into(), now.wMonth.into(), now.wDay.into()]
}

/// Hoy: año, mes y día.
#[cfg(not(windows))]
#[allow(unsafe_code, reason = "sólo pregunta la hora al sistema")]
pub fn today() -> [i32; 3] {
    // SAFETY: las dos funciones reciben lugares válidos donde escribir, que sólo se usan aquí.
    let now = unsafe {
        let seconds = libc::time(std::ptr::null_mut());
        let mut now = std::mem::zeroed::<libc::tm>();

        libc::localtime_r(&raw const seconds, &raw mut now);
        now
    };

    [now.tm_year + 1900, now.tm_mon + 1, now.tm_mday]
}

#[cfg(test)]
mod tests {
    #[test]
    fn today_is_a_date() {
        let [year, month, day] = super::today();

        assert!(year >= 2026);
        assert!((1..=12).contains(&month));
        assert!((1..=31).contains(&day));
    }
}
