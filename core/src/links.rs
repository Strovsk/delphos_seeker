use std::sync::LazyLock;

use regex::Regex;
use url::Url;

use crate::source::{CodeRange, Source};

static URL_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?-u:\b)(?:https?|wss?|ftp)://[^\s\x{FEFF}'"`<>)\]]+"#).unwrap());
static PATH_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"/?[A-Za-z0-9_][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*){2,}/?").unwrap());

#[derive(Clone, Copy, PartialEq)]
pub enum MatchKind {
    Scheme,
    Path,
}

impl MatchKind {
    pub fn as_str(self) -> &'static str {
        match self {
            MatchKind::Scheme => "scheme",
            MatchKind::Path => "path",
        }
    }
}

pub struct DetectedLink {
    pub url: String,
    pub normalized: String,
    pub range: CodeRange,
    pub match_kind: MatchKind,
}

pub fn scan_links(source: &Source, mut claimed: Vec<CodeRange>) -> Vec<DetectedLink> {
    let mut links = Vec::new();
    for (pattern, match_kind) in [(&*URL_PATTERN, MatchKind::Scheme), (&*PATH_PATTERN, MatchKind::Path)] {
        for found in pattern.find_iter(&source.text) {
            let url = found.as_str().trim_end_matches(|c| ".,;:!?)]}'\"".contains(c));
            if url.is_empty() {
                continue;
            }
            let range = source.range(found.start(), found.start() + url.len());
            if claimed.iter().any(|other| range.overlaps(other)) {
                continue;
            }
            claimed.push(range);
            links.push(DetectedLink {
                url: url.to_string(),
                normalized: normalize(url),
                range,
                match_kind,
            });
        }
    }
    links
}

fn normalize(raw: &str) -> String {
    match Url::parse(raw) {
        Ok(parsed) => {
            let host = parsed.host_str().unwrap_or_default();
            let port = parsed.port().map(|port| format!(":{port}")).unwrap_or_default();
            let path = parsed.path().trim_end_matches('/');
            let path = if path.is_empty() { "/" } else { path };
            format!("{}://{host}{port}{path}", parsed.scheme())
        }
        Err(_) => match raw.trim_end_matches('/') {
            "" => raw.to_string(),
            trimmed => trimmed.to_string(),
        },
    }
}
