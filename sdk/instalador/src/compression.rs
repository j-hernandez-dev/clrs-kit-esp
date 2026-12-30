//! Comprimir lo que lleva el instalador, con lo que trae Windows.
#![allow(
    unsafe_code,
    reason = "son llamadas al sistema con datos que no salen de aquí"
)]

use windows::Win32::Storage::Compression::{
    COMPRESS_ALGORITHM_LZMS, COMPRESS_INFORMATION_CLASS_BLOCK_SIZE, COMPRESSOR_HANDLE,
    CloseCompressor, CloseDecompressor, Compress, CreateCompressor, CreateDecompressor,
    DECOMPRESSOR_HANDLE, Decompress, SetCompressorInformation,
};
use windows::core::Result;

/// Cuánto se mira a la vez, lo más que se admite: los tres programas del SDK se parecen mucho.
static BLOCK: u32 = 64 << 20;

/// Comprime unos bytes. Delante va cuánto ocupaban.
pub fn compress(bytes: &[u8]) -> Result<Vec<u8>> {
    let mut handle = COMPRESSOR_HANDLE::default();
    let mut size = 0;
    // Lo que no se puede comprimir ocupa algo más.
    let mut packed = vec![0; bytes.len() + bytes.len() / 8 + 1024];

    // SAFETY: los tamaños son los de cada dato, y todos existen mientras dura cada llamada.
    unsafe {
        CreateCompressor(COMPRESS_ALGORITHM_LZMS, None, &raw mut handle)?;

        let result = SetCompressorInformation(
            handle,
            COMPRESS_INFORMATION_CLASS_BLOCK_SIZE,
            (&raw const BLOCK).cast(),
            size_of_val(&BLOCK),
        )
        .and_then(|()| {
            Compress(
                handle,
                Some(bytes.as_ptr().cast()),
                bytes.len(),
                Some(packed.as_mut_ptr().cast()),
                packed.len(),
                &raw mut size,
            )
        });

        CloseCompressor(handle)?;
        result?;
    }
    packed.truncate(size);

    let mut whole = (bytes.len() as u64).to_le_bytes().to_vec();

    whole.append(&mut packed);
    Ok(whole)
}

/// Lo contrario. Nada, si están dañados.
pub fn expand(packed: &[u8]) -> Option<Vec<u8>> {
    let (size, packed) = packed.split_first_chunk()?;
    let mut bytes = vec![0; usize::try_from(u64::from_le_bytes(*size)).ok()?];
    let mut handle = DECOMPRESSOR_HANDLE::default();
    let mut written = 0;

    // SAFETY: lo mismo que al comprimir.
    let result = unsafe {
        CreateDecompressor(COMPRESS_ALGORITHM_LZMS, None, &raw mut handle).ok()?;

        let result = Decompress(
            handle,
            Some(packed.as_ptr().cast()),
            packed.len(),
            Some(bytes.as_mut_ptr().cast()),
            bytes.len(),
            Some(&raw mut written),
        );

        CloseDecompressor(handle).ok()?;
        result
    };

    (result.is_ok() && written == bytes.len()).then_some(bytes)
}

#[cfg(test)]
mod tests {
    use super::{compress, expand};

    #[test]
    fn it_comes_back_the_same() {
        let long: Vec<_> = (0..300_000_u32)
            .flat_map(|number| (number % 1000).to_le_bytes())
            .collect();

        for bytes in [&b"hola"[..], &long] {
            let packed = compress(bytes).unwrap();

            assert_eq!(expand(&packed).as_deref(), Some(bytes));
            assert_eq!(expand(&packed[..packed.len() - 1]), None);
        }
        assert!(compress(&long).unwrap().len() < long.len() / 20);
        assert_eq!(expand(&[]), None);
    }
}
