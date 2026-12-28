use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use serde::Serialize;

use super::entries::{find_entries, is_test, Entry, EntryKind};
use super::flows::{flows_of, FileFlows, FileUnlinked};
use super::linker::{link, CallGraph, Coverage, FileModule};
use super::{Module, UnlinkedReason};
use crate::frameworks::{classify, detect_framework, Roles};
use crate::indexer::{read_all, Report};
use crate::languages::{read_module, read_php, Language, Resolver};
use crate::paths::{relative, with_slashes};
use crate::scanner::scan;
use crate::source::read_text;

const EDITOR_HELPERS: [&str; 3] = ["_ide_helper.php", "_ide_helper_models.php", ".phpstorm.meta.php"];
const CONFIG_FILES: [&str; 3] = ["package.json", "composer.json", ".gitignore"];

pub struct Project {
    root: PathBuf,
    resolver: Resolver,
    modules: Vec<FileModule>,
    pub files: Vec<ProjectFile>,
    pub graph: CallGraph,
    pub entries: Vec<Entry>,
    framework: Option<&'static str>,
    unread_languages: BTreeSet<&'static str>,
}

pub struct ProjectFile {
    pub path: PathBuf,
    pub relative_path: String,
    pub roles: Roles,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary<'a> {
    detected_framework: Option<&'static str>,
    call_languages: BTreeSet<&'static str>,
    unread_languages: &'a BTreeSet<&'static str>,
    files: usize,
    functions: usize,
    calls: usize,
    entries: HashMap<EntryKind, usize>,
    coverage: &'a Coverage,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlinkedCall<'a> {
    file: &'a str,
    line: usize,
    name: &'a str,
}

impl Project {
    pub fn open(root: &Path, report: Report) -> Self {
        let resolver = Resolver::new(root);
        let sources = source_files(root);
        let (files, modules) = read_all(&sources, report, |file| read_file(file, root, &resolver))
            .into_iter()
            .flatten()
            .unzip();
        let mut project = Self {
            root: root.to_path_buf(),
            resolver,
            modules,
            files,
            graph: CallGraph::default(),
            entries: Vec::new(),
            framework: detect_framework(root, None),
            unread_languages: sources
                .iter()
                .filter_map(|file| Language::of(file))
                .filter(|language| !language.has_calls())
                .map(Language::name)
                .collect(),
        };
        project.relink();
        project
    }

    pub fn update(&mut self, changed: &[PathBuf], report: Report) {
        if changed.iter().any(|file| is_config(file)) {
            *self = Self::open(&self.root, report);
            return;
        }
        let known: HashMap<&PathBuf, usize> = self
            .files
            .iter()
            .enumerate()
            .map(|(index, file)| (&file.path, index))
            .collect();
        let same_files = changed
            .iter()
            .all(|file| file.is_file() && (known.contains_key(file) || Language::of(file).is_none()));
        if same_files {
            let positions: HashSet<usize> = changed.iter().filter_map(|file| known.get(file).copied()).collect();
            if positions.is_empty() {
                return;
            }
            for position in positions {
                if let Some((file, module)) = read_file(&self.files[position].path, &self.root, &self.resolver) {
                    self.files[position] = file;
                    self.modules[position] = module;
                }
            }
        } else {
            self.read_new_files(changed);
        }
        self.relink();
    }

    fn read_new_files(&mut self, changed: &[PathBuf]) {
        let changed: HashSet<&PathBuf> = changed.iter().collect();
        let mut current: HashMap<PathBuf, (ProjectFile, FileModule)> = std::mem::take(&mut self.files)
            .into_iter()
            .zip(std::mem::take(&mut self.modules))
            .map(|(file, module)| (file.path.clone(), (file, module)))
            .collect();
        let items: Vec<_> = source_files(&self.root)
            .into_iter()
            .map(|path| {
                let item = current.remove(&path).filter(|_| !changed.contains(&path));
                (path, item)
            })
            .collect();
        (self.files, self.modules) = items
            .into_par_iter()
            .filter_map(|(path, item)| match item {
                Some((file, module)) => Some((file, reresolve(module, &self.resolver)?)),
                None => read_file(&path, &self.root, &self.resolver),
            })
            .unzip();
    }

    fn relink(&mut self) {
        self.graph = link(&self.modules);
        self.entries = find_entries(&self.files, &self.modules, &self.graph, self.framework);
    }

    pub fn summary(&self) -> Summary<'_> {
        let mut entries = HashMap::new();
        for entry in &self.entries {
            *entries.entry(entry.kind).or_default() += 1;
        }
        Summary {
            detected_framework: self.framework,
            call_languages: self
                .files
                .iter()
                .filter_map(|file| Language::of(&file.path))
                .map(Language::name)
                .collect(),
            unread_languages: &self.unread_languages,
            files: self.files.len(),
            functions: self.graph.functions.len(),
            calls: self.graph.calls.len(),
            entries,
            coverage: &self.graph.coverage,
        }
    }

    pub fn unlinked(&self, file: Option<&Path>) -> Vec<UnlinkedCall<'_>> {
        let unlinked = self.graph.unlinked.iter();
        unlinked
            .filter(|call| call.reason == UnlinkedReason::Missing)
            .filter(|call| file.is_none_or(|file| self.files[call.file].path == file))
            .map(|call| UnlinkedCall {
                file: &self.files[call.file].relative_path,
                line: call.line,
                name: &call.name,
            })
            .collect()
    }

    pub fn unlinked_in(&self, file: usize, function: Option<&str>) -> Vec<FileUnlinked<'_>> {
        let missing = self.graph.unlinked.iter().filter(|call| call.file == file);
        let missing = missing.map(|call| FileUnlinked {
            function: &call.function,
            name: &call.name,
            reason: call.reason,
            line: call.line,
            text: &call.text,
        });
        let module = &self.modules[file].module;
        let variables = module.variable_calls.iter().map(|call| FileUnlinked {
            function: &module.symbols[call.symbol].name,
            name: &call.name,
            reason: call.reason,
            line: call.line,
            text: &call.text,
        });
        let mut calls: Vec<_> = missing
            .chain(variables)
            .filter(|call| function.is_none_or(|name| call.function == name))
            .collect();
        calls.sort_by_key(|call| call.line);
        calls
    }

    pub fn flows(&self, file: &Path, function: Option<&str>) -> Result<FileFlows<'_>, String> {
        let position = self
            .files
            .iter()
            .position(|item| item.path == file)
            .ok_or_else(|| format!("file outside the call reading: {}", file.display()))?;
        Ok(flows_of(self, position, function))
    }
}

fn source_files(root: &Path) -> Vec<PathBuf> {
    let mut files = scan(root);
    files.retain(|file| Language::of(file).is_some() && !EDITOR_HELPERS.iter().any(|helper| file.ends_with(helper)));
    files
}

fn is_config(file: &Path) -> bool {
    file.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| CONFIG_FILES.contains(&name) || (name.starts_with("tsconfig") && name.ends_with(".json")))
}

fn read_file(file: &Path, root: &Path, resolver: &Resolver) -> Option<(ProjectFile, FileModule)> {
    let text = read_text(file)?;
    let language = Language::of(file)?;
    let relative_path = with_slashes(&relative(root, file));
    let roles = classify(&relative_path, &text);
    let (module, php) = match language {
        Language::Php => {
            let extracted = read_php(&text)?;
            let module = Module {
                symbols: extracted.symbols,
                ..Default::default()
            };
            (module, Some(extracted.php))
        }
        _ => (read_module(language, &text)?, None),
    };
    let mut module = resolve_module(file.to_path_buf(), module, resolver)?;
    module.php = php;
    module.is_test = is_test(&relative_path);
    Some((
        ProjectFile {
            path: file.to_path_buf(),
            relative_path,
            roles,
        },
        module,
    ))
}

fn reresolve(module: FileModule, resolver: &Resolver) -> Option<FileModule> {
    if module.php.is_some() {
        return Some(module);
    }
    resolve_module(module.path, module.module, resolver)
}

fn resolve_module(path: PathBuf, module: Module, resolver: &Resolver) -> Option<FileModule> {
    let language = Language::of(&path)?;
    let mut resolved = HashMap::new();
    let mut missing = HashSet::new();
    for specifier in module.specifiers() {
        if resolved.contains_key(specifier) || missing.contains(specifier) {
            continue;
        }
        match resolver.resolve(language, specifier, &path) {
            Some(target) => {
                resolved.insert(specifier.to_string(), target);
            }
            None if resolver.belongs_to_project(specifier) => {
                missing.insert(specifier.to_string());
            }
            None => {}
        }
    }
    Some(FileModule {
        path,
        module,
        resolved,
        missing,
        php: None,
        is_test: false,
    })
}
