use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use serde_json::Value;

const WORKSPACE_DIRS: [&str; 2] = ["apps", "packages"];

pub fn detect_framework(root: &Path, entry: Option<&Path>) -> Option<&'static str> {
    entry
        .into_iter()
        .flat_map(|file| file.ancestors().skip(1))
        .take_while(|directory| directory.starts_with(root) && *directory != root)
        .find_map(detect_in_directory)
        .or_else(|| detect_in_directory(root))
        .or_else(|| detect_in_workspaces(root))
}

fn detect_in_directory(directory: &Path) -> Option<&'static str> {
    let composer = read_manifest(&directory.join("composer.json"));
    if has_package(&composer["require"], "laravel/framework") {
        if directory.join("Modules").exists() {
            return Some("laravel-modular");
        }
        if directory.join("app").join("Core").exists() {
            return Some("laravel-hexagonal");
        }
        return Some("laravel");
    }

    let manifest = read_manifest(&directory.join("package.json"));
    [("@nestjs/core", "nestjs"), ("next", "nextjs"), ("react", "react")]
        .into_iter()
        .find(|(package, _)| {
            ["dependencies", "devDependencies", "peerDependencies"]
                .iter()
                .any(|section| has_package(&manifest[section], package))
        })
        .map(|(_, framework)| framework)
}

fn detect_in_workspaces(root: &Path) -> Option<&'static str> {
    let found: BTreeSet<_> = WORKSPACE_DIRS
        .iter()
        .filter_map(|name| fs::read_dir(root.join(name)).ok())
        .flat_map(|entries| entries.flatten())
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| detect_in_directory(&entry.path()))
        .collect();
    if found.len() == 1 {
        found.into_iter().next()
    } else {
        None
    }
}

fn has_package(section: &Value, package: &str) -> bool {
    section[package].as_str().is_some_and(|version| !version.is_empty())
}

fn read_manifest(path: &Path) -> Value {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}
