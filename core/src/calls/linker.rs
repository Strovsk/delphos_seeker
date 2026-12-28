use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use serde::Serialize;

use super::entries::EntryKind;
use super::php::{self, PhpModule};
use super::{CallKind, Export, Module, SymbolKind, Target, UnlinkedReason, NAMESPACE};

pub struct FileModule {
    pub path: PathBuf,
    pub module: Module,
    pub resolved: HashMap<String, PathBuf>,
    pub missing: HashSet<String>,
    pub php: Option<PhpModule>,
    pub is_test: bool,
}

pub struct Function {
    pub file: usize,
    pub name: String,
    pub kind: SymbolKind,
    pub line: usize,
}

pub struct Call {
    pub from: usize,
    pub to: usize,
    pub kind: CallKind,
    pub line: usize,
    pub text: String,
}

#[derive(Default, Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub linked: usize,
    pub unlinked: usize,
    pub outside_project: usize,
    pub through_variables: usize,
}

pub struct Unlinked {
    pub file: usize,
    pub function: String,
    pub text: String,
    pub line: usize,
    pub name: String,
    pub reason: UnlinkedReason,
}

pub struct PhpEntry {
    pub kind: EntryKind,
    pub label: String,
    pub file: usize,
    pub root: usize,
}

#[derive(Default)]
pub struct CallGraph {
    pub implementations: Vec<(usize, usize)>,
    pub php_entries: Vec<PhpEntry>,
    pub functions: Vec<Function>,
    pub calls: Vec<Call>,
    pub outgoing: Vec<Vec<usize>>,
    pub incoming: Vec<Vec<usize>>,
    pub coverage: Coverage,
    pub unlinked: Vec<Unlinked>,
    pub exports: Vec<HashMap<String, usize>>,
}

enum Found {
    Function(usize),
    MemberOf(usize),
    Namespace(usize),
    Outside,
}

struct Linker<'a> {
    files: &'a [FileModule],
    paths: HashMap<&'a PathBuf, usize>,
    ids: Vec<HashMap<&'a str, usize>>,
    functions: &'a [Function],
}

pub fn link(files: &[FileModule]) -> CallGraph {
    let mut graph = CallGraph::default();
    let mut functions = Vec::new();
    let mut ids = Vec::with_capacity(files.len());
    let mut offsets = Vec::with_capacity(files.len());
    for (file, item) in files.iter().enumerate() {
        offsets.push(functions.len());
        let mut names = HashMap::new();
        for symbol in &item.module.symbols {
            names.insert(symbol.name.as_str(), functions.len());
            functions.push(Function {
                file,
                name: symbol.name.clone(),
                kind: symbol.kind,
                line: symbol.line,
            });
        }
        ids.push(names);
    }

    let paths = files
        .iter()
        .enumerate()
        .map(|(index, file)| (&file.path, index))
        .collect();
    let linker = Linker {
        files,
        paths,
        ids,
        functions: &functions,
    };
    let mut calls = Vec::new();
    for (file, item) in files.iter().enumerate() {
        graph.coverage.outside_project += item.module.external_calls;
        graph.coverage.through_variables += item.module.variable_calls.len();
        for reference in &item.module.references {
            let is_call = matches!(reference.kind, CallKind::Call | CallKind::Render | CallKind::New);
            let from = linker.ids[file][item.module.symbols[reference.symbol].name.as_str()];
            let mut add = |to: usize, kind: CallKind| {
                if from != to && !is_module_note(&functions, from, to, kind) {
                    calls.push(Call {
                        from,
                        to,
                        kind,
                        line: reference.line,
                        text: reference.text.clone(),
                    });
                }
            };
            match linker.target(file, &reference.target) {
                Some(Found::Function(to)) => {
                    graph.coverage.linked += usize::from(is_call);
                    add(to, reference.kind);
                }
                Some(Found::MemberOf(to)) => {
                    graph.coverage.outside_project += usize::from(is_call);
                    add(to, CallKind::Reference);
                }
                Some(Found::Outside) => graph.coverage.outside_project += usize::from(is_call),
                Some(Found::Namespace(_)) => {}
                None if is_call => {
                    graph.coverage.unlinked += 1;
                    graph.unlinked.push(Unlinked {
                        file,
                        function: item.module.symbols[reference.symbol].name.clone(),
                        text: reference.text.clone(),
                        line: reference.line,
                        name: describe(&reference.target),
                        reason: UnlinkedReason::Missing,
                    });
                }
                None => {}
            }
        }
    }

    php::link(files, &offsets, &mut graph, &mut calls);
    graph.exports = (0..files.len()).map(|file| linker.exports(file)).collect();
    graph.calls = without_dead_ends(calls, &functions);
    graph.functions = functions;
    graph.outgoing = vec![Vec::new(); graph.functions.len()];
    graph.incoming = vec![Vec::new(); graph.functions.len()];
    for (index, call) in graph.calls.iter().enumerate() {
        graph.outgoing[call.from].push(index);
        graph.incoming[call.to].push(index);
    }
    graph
}

fn is_module_note(functions: &[Function], from: usize, to: usize, kind: CallKind) -> bool {
    functions[from].kind == SymbolKind::Module
        && functions[from].file == functions[to].file
        && kind == CallKind::Reference
}

fn without_dead_ends(calls: Vec<Call>, functions: &[Function]) -> Vec<Call> {
    let is_optional = |call: &Call| match call.kind {
        CallKind::Contains => true,
        CallKind::Reference => matches!(functions[call.to].kind, SymbolKind::Value | SymbolKind::Object),
        CallKind::Call | CallKind::Render | CallKind::New | CallKind::Dispatch => false,
    };
    let mut incoming: HashMap<usize, Vec<usize>> = HashMap::new();
    let mut useful = vec![false; functions.len()];
    let mut pending = Vec::new();
    for call in &calls {
        if is_optional(call) {
            incoming.entry(call.to).or_default().push(call.from);
        } else if !std::mem::replace(&mut useful[call.from], true) {
            pending.push(call.from);
        }
    }
    while let Some(id) = pending.pop() {
        for &from in incoming.get(&id).into_iter().flatten() {
            if !std::mem::replace(&mut useful[from], true) {
                pending.push(from);
            }
        }
    }
    calls
        .into_iter()
        .filter(|call| !is_optional(call) || useful[call.to])
        .collect()
}

fn describe(target: &Target) -> String {
    let (name, member) = match target {
        Target::Symbol { name, member } | Target::Import { name, member, .. } => (name, member),
    };
    member
        .as_ref()
        .map_or_else(|| name.clone(), |member| format!("{name}.{member}"))
}

impl Linker<'_> {
    fn exports(&self, file: usize) -> HashMap<String, usize> {
        let names = self.files[file].module.exports.keys();
        names
            .filter_map(|name| match self.export(file, name, &mut HashSet::new())? {
                Found::Function(id) => Some((name.clone(), id)),
                Found::MemberOf(_) | Found::Namespace(_) | Found::Outside => None,
            })
            .collect()
    }

    fn target(&self, file: usize, target: &Target) -> Option<Found> {
        let (found, member) = match target {
            Target::Symbol { name, member } => (self.symbol(file, name, &mut HashSet::new()), member),
            Target::Import {
                specifier,
                name,
                member,
            } => (self.import(file, specifier, name, &mut HashSet::new()), member),
        };
        match (found?, member) {
            (Found::Function(id), Some(member)) => Some(self.member(id, member)),
            (Found::Namespace(file), Some(member)) => self.export(file, member, &mut HashSet::new()),
            (found, _) => Some(found),
        }
    }

    fn member(&self, id: usize, member: &str) -> Found {
        let function = &self.functions[id];
        let name = format!("{}.{member}", function.name);
        if let Some(&found) = self.ids[function.file].get(name.as_str()) {
            return Found::Function(found);
        }
        self.files[function.file]
            .module
            .member_aliases
            .get(&name)
            .and_then(|alias| self.symbol(function.file, alias, &mut HashSet::new()))
            .unwrap_or(Found::MemberOf(id))
    }

    fn symbol(&self, file: usize, name: &str, seen: &mut HashSet<(usize, String)>) -> Option<Found> {
        if let Some(id) = self.ids[file].get(name) {
            return Some(Found::Function(*id));
        }
        let import = self.files[file].module.imports.get(name)?;
        self.import(file, &import.specifier, &import.name, seen)
    }

    fn import(&self, file: usize, specifier: &str, name: &str, seen: &mut HashSet<(usize, String)>) -> Option<Found> {
        let Some(path) = self.files[file].resolved.get(specifier) else {
            return (!self.files[file].missing.contains(specifier)).then_some(Found::Outside);
        };
        let Some(&target) = self.paths.get(path) else {
            return Some(Found::Outside);
        };
        if name == NAMESPACE {
            return Some(Found::Namespace(target));
        }
        self.export(target, name, seen)
    }

    fn export(&self, file: usize, name: &str, seen: &mut HashSet<(usize, String)>) -> Option<Found> {
        if !seen.insert((file, name.to_string())) {
            return None;
        }
        let module = &self.files[file].module;
        match module.exports.get(name) {
            Some(Export::Symbol(local)) => self.symbol(file, local, seen),
            Some(Export::From { specifier, name }) => self.import(file, specifier, name, seen),
            None => {
                let mut outside = None;
                for specifier in &module.export_all {
                    match self.import(file, specifier, name, seen) {
                        Some(Found::Outside) => outside = Some(Found::Outside),
                        Some(found) => return Some(found),
                        None => {}
                    }
                }
                outside
            }
        }
    }
}
