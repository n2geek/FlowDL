use regex::Regex;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

static RE_MULTI_SPACE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());
static RE_EDGE_TRIM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[\s._-]+|[\s._-]+$").unwrap());

fn is_emoji_or_symbol(c: char) -> bool {
    matches!(
        c as u32,
        0x1F600..=0x1F64F
            | 0x1F300..=0x1F5FF
            | 0x1F680..=0x1F6FF
            | 0x1F700..=0x1F77F
            | 0x1F780..=0x1F7FF
            | 0x1F800..=0x1F8FF
            | 0x1F900..=0x1F9FF
            | 0x1FA00..=0x1FA6F
            | 0x1FA70..=0x1FAFF
            | 0x2600..=0x26FF
            | 0x2700..=0x27BF
            | 0xFE00..=0xFE0F
            | 0x200D
    )
}

pub fn sanitize_filename(input: &str) -> String {
    if input.trim().is_empty() {
        return "fichier".to_string();
    }

    let cleaned: String = input
        .chars()
        .filter(|c| !is_emoji_or_symbol(*c))
        .flat_map(|c| c.nfd())
        .filter(|c| !is_combining_mark(*c))
        .filter(|c| !c.is_control())
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            other => other,
        })
        .collect();

    let collapsed = RE_MULTI_SPACE.replace_all(&cleaned, " ");
    let trimmed = RE_EDGE_TRIM.replace_all(collapsed.trim(), "");
    let result = trimmed.trim().to_string();
    if result.is_empty() {
        "fichier".to_string()
    } else {
        result.chars().take(180).collect()
    }
}

pub fn clean_path_string(p: &str) -> String {
    p.trim()
        .trim_matches(|c| c == '"' || c == '\'')
        .trim()
        .to_string()
}

pub fn normalize_for_cmp(p: &Path) -> String {
    p.to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

pub fn unique_file_path(
    dir: &Path,
    base_name: &str,
    ext: &str,
    clean_accents: bool,
    current_path: Option<&Path>,
) -> PathBuf {
    let base = if clean_accents {
        sanitize_filename(base_name)
    } else {
        base_name.trim().to_string()
    };
    let clean_ext = if ext.starts_with('.') {
        ext.to_string()
    } else {
        format!(".{ext}")
    };

    let current_norm = current_path.map(normalize_for_cmp);
    let mut candidate = dir.join(format!("{base}{clean_ext}"));
    let mut counter: u32 = 1;

    while candidate.exists() {
        if let Some(ref curr) = current_norm
            && normalize_for_cmp(&candidate) == *curr
        {
            break;
        }
        candidate = dir.join(format!("{base} ({counter}){clean_ext}"));
        counter += 1;
    }
    candidate
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let parse = |s: &str| -> Vec<u64> {
        s.trim()
            .trim_start_matches(['v', 'V'])
            .split(['.', '-', '+'])
            .take(3)
            .map(|p| p.parse::<u64>().unwrap_or(0))
            .collect()
    };
    let c = parse(current);
    let l = parse(latest);
    for i in 0..c.len().max(l.len()) {
        let cv = *c.get(i).unwrap_or(&0);
        let lv = *l.get(i).unwrap_or(&0);
        if lv > cv {
            return true;
        }
        if lv < cv {
            return false;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_filename_cleanly() {
        assert_eq!(sanitize_filename("Été 🔥 Musique: Track/Mix?"), "Ete Musique_ Track_Mix");
        assert_eq!(sanitize_filename(" ... "), "fichier");
    }

    #[test]
    fn compares_versions() {
        assert!(is_newer_version("1.3.2", "2.0.0"));
        assert!(is_newer_version("2.0.0", "v2.0.1"));
        assert!(!is_newer_version("2.0.0", "2.0.0"));
        assert!(!is_newer_version("2.1.0", "2.0.9"));
    }
}
