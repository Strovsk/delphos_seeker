use std::sync::LazyLock;

use regex::Regex;
use serde::Serialize;

use super::linker::{CallGraph, FileModule};
use super::project::ProjectFile;
use super::SymbolKind;

static TEST: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\.(spec|test|stories)\.(ts|tsx)$|(^|/)__tests__/|(^|/)[Tt]ests?/.*\.php$").unwrap());
static APP_ROUTER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?:^|/)app/(?:(.*)/)?(page|layout|template|route|loading|error|global-error|",
        r"not-found|unauthorized|forbidden|default)\.tsx?$"
    ))
    .unwrap()
});
static PAGES_ROUTER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:src/)?pages/(.*)\.tsx?$").unwrap());
static NEXT_SERVER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:src/)?(proxy|middleware|instrumentation(?:-client)?)\.ts$").unwrap());

const HTTP_METHODS: [&str; 7] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

#[derive(Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    Page,
    Layout,
    Route,
    Server,
    App,
    Command,
    Job,
    Test,
    Unknown,
}

pub struct Entry {
    pub kind: EntryKind,
    pub label: String,
    pub file: usize,
    pub roots: Vec<usize>,
}

pub fn find_entries(
    files: &[ProjectFile],
    modules: &[FileModule],
    graph: &CallGraph,
    framework: Option<&str>,
) -> Vec<Entry> {
    let mut functions = vec![Vec::new(); files.len()];
    for (id, function) in graph.functions.iter().enumerate() {
        functions[function.file].push(id);
    }

    let mut entries = Vec::new();
    for (file, item) in files.iter().enumerate() {
        let path = item.relative_path.as_str();
        let name = path.rsplit('/').next().unwrap_or(path).to_string();
        let mut add = |kind, label, roots| {
            entries.push(Entry {
                kind,
                label,
                file,
                roots,
            })
        };

        if is_test(path) {
            add(EntryKind::Test, name, functions[file].clone());
            continue;
        }
        if modules[file].php.is_some() {
            continue;
        }
        if modules[file].module.mounts_app {
            add(EntryKind::App, path.to_string(), functions[file].clone());
        }
        for &id in functions[file]
            .iter()
            .filter(|id| graph.functions[**id].kind == SymbolKind::Route)
        {
            add(
                EntryKind::Route,
                graph.functions[id].name.trim_start_matches("route:").to_string(),
                vec![id],
            );
        }
        if framework != Some("nextjs") {
            continue;
        }

        let exports = &graph.exports[file];
        let exported = || exports.values().copied().collect::<Vec<_>>();
        if let Some(found) = APP_ROUTER.captures(path) {
            let route = route_label(found.get(1).map_or("", |group| group.as_str()));
            match &found[2] {
                "page" => add(EntryKind::Page, route, exported()),
                "route" => {
                    for method in HTTP_METHODS {
                        if let Some(&id) = exports.get(method) {
                            add(EntryKind::Route, format!("{method} {route}"), vec![id]);
                        }
                    }
                }
                part => add(EntryKind::Layout, format!("{route} ({part})"), exported()),
            }
        } else if let Some(found) = PAGES_ROUTER.captures(path) {
            let route = route_label(found[1].trim_end_matches("index"));
            let kind = if found[1].starts_with("api/") {
                EntryKind::Route
            } else {
                EntryKind::Page
            };
            add(kind, route, exported());
        } else if NEXT_SERVER.is_match(path) {
            add(EntryKind::Server, name, exported());
        }
    }
    entries.extend(graph.php_entries.iter().map(|entry| Entry {
        kind: entry.kind,
        label: entry.label.clone(),
        file: entry.file,
        roots: vec![entry.root],
    }));
    entries
}

pub fn is_test(path: &str) -> bool {
    TEST.is_match(path)
}

fn route_label(directories: &str) -> String {
    let parts = directories
        .split('/')
        .filter(|part| !part.is_empty() && !part.starts_with('@') && !(part.starts_with('(') && part.ends_with(')')))
        .collect::<Vec<_>>();
    format!("/{}", parts.join("/"))
}
