use crate::models::{ReleaseHighlight, ReleaseNotes};
use serde_json::Value;

const EMBEDDED_PACKAGE_JSON: &str = include_str!("../../package.json");

/// Parse current version's embedded Release Notes straight from `package.json`.
/// This guarantees editing `package.json` for a new version updates both the app version
/// and its "Nouveautés" dialog automatically — impossible to forget!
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

/// Convert a GitHub Release Markdown body into a readable fallback `ReleaseNotes`
/// if a release did not ship `release-notes.json`.
pub fn fallback_from_markdown(version: &str, body: &str) -> ReleaseNotes {
    let mut highlights = Vec::new();
    let mut improvements = Vec::new();
    for line in body.lines() {
        let t = line.trim();
        if let Some(item) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            let clean = item.trim();
            if !clean.is_empty() {
                improvements.push(clean.to_string());
            }
        }
    }
    if highlights.is_empty() && !body.trim().is_empty() {
        highlights.push(ReleaseHighlight {
            tag: "Nouveau".to_string(),
            tag_type: "new".to_string(),
            icon: "fa-solid fa-sparkles".to_string(),
            title: format!("FlowDL v{version}"),
            description: "Consultez la liste des changements ci-dessous.".to_string(),
            image: String::new(),
        });
    }
    ReleaseNotes {
        version: version.to_string(),
        title: format!("Mise à jour FlowDL v{version}"),
        subtitle: "Une nouvelle version de FlowDL est disponible sur GitHub.".to_string(),
        date: String::new(),
        hero_image: String::new(),
        highlights,
        improvements,
        fixes: Vec::new(),
        markdown_fallback: (!body.trim().is_empty()).then(|| body.to_string()),
    }
}
