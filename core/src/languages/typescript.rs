use std::fs;
use std::path::{Path, PathBuf, MAIN_SEPARATOR_STR};

use serde_json::Value;

use crate::paths::{append, normalize};

pub const QUERY: &str = include_str!("../../queries/typescript.scm");

const MAX_CONFIG_DEPTH: usize = 5;

struct Alias {
    pattern: String,
    base: PathBuf,
    targets: Vec<String>,
}

pub struct Aliases {
    aliases: Vec<Alias>,
}

impl Aliases {
    pub fn load(root: &Path) -> Self {
        let mut aliases = Vec::new();
        read_aliases(&root.join("tsconfig.json"), &mut aliases, 0);
        Self { aliases }
    }

    pub fn matches(&self, specifier: &str) -> bool {
        self.candidates(specifier).next().is_some()
    }

    fn candidates<'a>(&'a self, specifier: &'a str) -> impl Iterator<Item = PathBuf> + 'a {
        self.aliases.iter().flat_map(move |alias| {
            let rest = match alias.pattern.strip_suffix('*') {
                Some(prefix) => specifier.strip_prefix(prefix),
                None => (specifier == alias.pattern).then_some("*"),
            };
            rest.into_iter().flat_map(move |rest| {
                alias.targets.iter().map(move |target| {
                    let target = match target.strip_suffix('*') {
                        Some(prefix) => format!("{prefix}{rest}"),
                        None => target.clone(),
                    };
                    normalize(&alias.base.join(target))
                })
            })
        })
    }
}

fn read_aliases(file: &Path, aliases: &mut Vec<Alias>, depth: usize) {
    let Some(directory) = file.parent().filter(|_| depth < MAX_CONFIG_DEPTH) else {
        return;
    };
    let Some(config) = fs::read_to_string(file)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
    else {
        return;
    };
    let options = &config["compilerOptions"];
    if let Some(paths) = options["paths"].as_object() {
        let base = normalize(&directory.join(options["baseUrl"].as_str().unwrap_or_default()));
        aliases.extend(paths.iter().map(|(pattern, targets)| Alias {
            pattern: pattern.clone(),
            base: base.clone(),
            targets: strings(targets),
        }));
    } else {
        for parent in strings(&config["extends"])
            .iter()
            .filter(|parent| parent.starts_with('.'))
        {
            read_aliases(&config_file(directory, parent), aliases, depth + 1);
        }
    }
    for reference in config["references"].as_array().into_iter().flatten() {
        if let Some(path) = reference["path"].as_str() {
            read_aliases(&config_file(directory, path), aliases, depth + 1);
        }
    }
}

fn strings(value: &Value) -> Vec<String> {
    match value {
        Value::String(text) => vec![text.clone()],
        Value::Array(items) => items.iter().filter_map(Value::as_str).map(String::from).collect(),
        _ => Vec::new(),
    }
}

fn config_file(directory: &Path, path: &str) -> PathBuf {
    let path = normalize(&directory.join(path));
    if path.is_dir() {
        path.join("tsconfig.json")
    } else if path.extension().is_some_and(|extension| extension == "json") {
        path
    } else {
        append(&path, ".json")
    }
}

pub fn resolve(specifier: &str, from: &Path, aliases: &Aliases) -> Option<PathBuf> {
    if specifier.starts_with('.') {
        return with_extension(&normalize(&from.parent()?.join(specifier)));
    }
    aliases
        .candidates(specifier)
        .find_map(|candidate| with_extension(&candidate))
}

fn with_extension(base: &Path) -> Option<PathBuf> {
    if base.is_file() {
        return Some(base.to_path_buf());
    }
    let index = |extension: &str| format!("{MAIN_SEPARATOR_STR}index.{extension}");
    [".ts".into(), ".tsx".into(), ".d.ts".into(), index("ts"), index("tsx")]
        .iter()
        .map(|suffix: &String| append(base, suffix))
        .find(|candidate| candidate.is_file())
}
