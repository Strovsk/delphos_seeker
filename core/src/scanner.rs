use std::fs;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use regex::Regex;

use crate::paths::{relative, with_slashes};

const ALWAYS_IGNORED: [&str; 4] = [".git", "node_modules", "vendor", ".vscode-test"];

enum Matcher {
    Exact(String),
    Glob(Regex),
}

struct IgnoreRule {
    matcher: Matcher,
    directories_only: bool,
}

impl IgnoreRule {
    fn parse(line: &str) -> Option<Self> {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            return None;
        }
        let pattern = line.strip_suffix('/').unwrap_or(line);
        let matcher = if pattern.contains('*') {
            let expression = pattern.split('*').map(regex::escape).collect::<Vec<_>>().join(".*");
            Matcher::Glob(Regex::new(&format!("^{expression}$")).ok()?)
        } else {
            Matcher::Exact(pattern.to_string())
        };
        Some(Self {
            matcher,
            directories_only: line.ends_with('/'),
        })
    }

    fn matches(&self, relative_path: &str, name: &str, is_directory: bool) -> bool {
        if self.directories_only && !is_directory {
            return false;
        }
        match &self.matcher {
            Matcher::Exact(pattern) => pattern == relative_path || pattern == name,
            Matcher::Glob(regex) => regex.is_match(relative_path) || regex.is_match(name),
        }
    }
}

pub fn scan(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    walk(root, root, &[], &mut files);
    files
}

fn walk(directory: &Path, root: &Path, inherited: &[Rc<IgnoreRule>], files: &mut Vec<PathBuf>) {
    let mut rules = inherited.to_vec();
    if let Ok(gitignore) = fs::read_to_string(directory.join(".gitignore")) {
        rules.extend(gitignore.lines().filter_map(IgnoreRule::parse).map(Rc::new));
    }

    let Ok(entries) = fs::read_dir(directory) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|entry| entry.file_name());

    for entry in entries {
        let Ok(file_type) = entry.file_type() else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        if ALWAYS_IGNORED.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        let relative_path = with_slashes(&relative(root, &path));
        if rules
            .iter()
            .any(|rule| rule.matches(&relative_path, &name, file_type.is_dir()))
        {
            continue;
        }
        if file_type.is_dir() {
            walk(&path, root, &rules, files);
        } else if file_type.is_file() {
            files.push(path);
        }
    }
}
