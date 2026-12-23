use crate::models::{ReleaseHighlight, ReleaseNotes};
use crate::sanitize::is_newer_version;
use serde_json::Value;

const EMBEDDED_PACKAGE_JSON: &str = include_str!("../../package.json");

fn compare_versions_desc(a: &str, b: &str) -> std::cmp::Ordering {
    if is_newer_version(a, b) {
        std::cmp::Ordering::Greater
    } else if is_newer_version(b, a) {
        std::cmp::Ordering::Less
    } else {
        std::cmp::Ordering::Equal
    }
}

/// Parse current version's embedded Release Notes straight from `package.json`.
pub fn embedded_release_notes() -> ReleaseNotes {
    let Ok(val) = serde_json::from_str::<Value>(EMBEDDED_PACKAGE_JSON) else {
        return ReleaseNotes::default();
    };
    let version = val
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or(env!("CARGO_PKG_VERSION"))
        .to_string();

    if let Some(rn) = val.get("releaseNotes")
        && let Ok(mut parsed) = serde_json::from_value::<ReleaseNotes>(rn.clone())
    {
        if parsed.version.is_empty() {
            parsed.version = version;
        }
        return parsed;
    }

    ReleaseNotes {
        version,
        ..Default::default()
    }
}

/// Return full embedded release history sorted from newest to oldest.
pub fn embedded_release_history() -> Vec<ReleaseNotes> {
    let mut items = Vec::<ReleaseNotes>::new();
    let current = embedded_release_notes();
    if !current.version.is_empty() {
        items.push(current);
    }

    if let Ok(val) = serde_json::from_str::<Value>(EMBEDDED_PACKAGE_JSON)
        && let Some(arr) = val.get("releaseHistory").and_then(|v| v.as_array())
    {
        for entry in arr {
            if let Ok(parsed) = serde_json::from_value::<ReleaseNotes>(entry.clone())
                && !parsed.version.trim().is_empty()
                && !items.iter().any(|existing| existing.version == parsed.version)
            {
                items.push(parsed);
            }
        }
    }

    items.sort_by(|a, b| compare_versions_desc(&a.version, &b.version));
    items
}

/// Return release notes strictly newer than `last_seen` (or full history on first launch).
pub fn embedded_release_notes_since(last_seen: Option<&str>) -> Vec<ReleaseNotes> {
    let all = embedded_release_history();
    let Some(seen) = last_seen.map(str::trim).filter(|s| !s.is_empty()) else {
        return all;
    };
    let missed: Vec<ReleaseNotes> = all
        .iter()
        .filter(|rn| is_newer_version(seen, &rn.version))
        .cloned()
        .collect();
    if missed.is_empty() {
        all.into_iter().take(1).collect()
    } else {
        missed
    }
}

/// Convert a GitHub Release Markdown body into a readable fallback `ReleaseNotes`
/// if a release did not ship `release-notes.json`.
pub fn fallback_from_markdown(version: &str, body: &str) -> ReleaseNotes {
    let mut highlights = Vec::new();
    let mut improvements = Vec::new();
    for line in body.lines() {
        let t = line.trim();
        if let Some(item) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            let clean = item.trim();
            if !clean.is_empty() && !clean.starts_with('[') {
                improvements.push(clean.to_string());
            }
        }
    }
    if highlights.is_empty() && improvements.is_empty() && !body.trim().is_empty() {
        highlights.push(ReleaseHighlight {
            tag: "Nouveau".to_string(),
            tag_type: "new".to_string(),
            icon: "sparkles".to_string(),
            title: format!("FlowDL v{version}"),
            description: "Consultez les changements de cette version.".to_string(),
            image: String::new(),
        });
    }
    ReleaseNotes {
        version: version.to_string(),
        title: format!("FlowDL v{version}"),
        subtitle: String::new(),
        date: String::new(),
        hero_image: String::new(),
        highlights,
        improvements,
        fixes: Vec::new(),
        markdown_fallback: (!body.trim().is_empty()).then(|| body.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_history_is_sorted_newest_first() {
        let hist = embedded_release_history();
        assert!(hist.len() >= 3);
        assert_eq!(hist[0].version, env!("CARGO_PKG_VERSION"));
        assert!(is_newer_version(&hist[1].version, &hist[0].version));
        assert!(is_newer_version(&hist[2].version, &hist[1].version));
    }

    #[test]
    fn release_notes_since_returns_all_missed() {
        let missed = embedded_release_notes_since(Some("2.0.0"));
        let versions: Vec<&str> = missed.iter().map(|r| r.version.as_str()).collect();
        assert_eq!(versions[0], env!("CARGO_PKG_VERSION"));
        assert!(versions.contains(&"2.1.1"));
        assert!(versions.contains(&"2.1.0"));
        assert!(!versions.contains(&"2.0.0"));
        let first_launch = embedded_release_notes_since(None);
        assert!(first_launch.len() >= 4);
    }
}
