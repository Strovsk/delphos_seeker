use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use serde::Serialize;

use super::entries::EntryKind;
use super::project::Project;
use super::{CallKind, SymbolKind, UnlinkedReason, MODULE};
use crate::frameworks::Roles;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileFlows<'a> {
    functions: Vec<FlowFunction<'a>>,
    calls: Vec<FlowCall<'a>>,
    flows: Vec<Flow<'a>>,
    unlinked: Vec<FileUnlinked<'a>>,
}

#[derive(Serialize)]
pub struct FileUnlinked<'a> {
    pub function: &'a str,
    pub name: &'a str,
    pub reason: UnlinkedReason,
    pub line: usize,
    pub text: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FlowFunction<'a> {
    file_path: &'a Path,
    label: &'a str,
    name: &'a str,
    kind: SymbolKind,
    line: usize,
    framework_roles: &'a Roles,
}

#[derive(Serialize)]
struct FlowCall<'a> {
    from: usize,
    to: usize,
    kind: CallKind,
    line: usize,
    text: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Flow<'a> {
    kind: EntryKind,
    label: &'a str,
    entry_file: &'a Path,
    roots: Vec<usize>,
    targets: Vec<usize>,
    calls: Vec<usize>,
}

type Visited = Vec<bool>;

pub fn flows_of<'a>(project: &'a Project, file: usize, function: Option<&str>) -> FileFlows<'a> {
    let graph = &project.graph;
    let targets: Vec<usize> = (0..graph.functions.len())
        .filter(|&id| graph.functions[id].file == file && function.is_none_or(|name| graph.functions[id].name == name))
        .collect();
    let implementations = graph.implementations.iter();
    let implemented: Vec<usize> = implementations
        .filter(|(contract, _)| targets.contains(contract))
        .map(|&(_, function)| function)
        .collect();
    let targets = [targets, implemented].concat();
    let above = reach(
        &targets,
        |id| graph.incoming[id].iter().map(|&call| graph.calls[call].from),
        graph.functions.len(),
    );

    let mut covered = vec![false; graph.functions.len()];
    let mut selected = Vec::new();
    for entry in &project.entries {
        let roots: Vec<usize> = entry.roots.iter().copied().filter(|&root| above[root]).collect();
        if roots.is_empty() {
            continue;
        }
        let path = path_between(project, &roots, &targets, &above);
        path.reached.iter().for_each(|&target| covered[target] = true);
        selected.push((entry.kind, entry.label.as_str(), entry.file, path));
    }

    let is_plain_value = |id: usize| {
        let function = &graph.functions[id];
        let has_no_use = matches!(
            function.kind,
            SymbolKind::Value | SymbolKind::Object | SymbolKind::Module | SymbolKind::Class
        ) || function.name.ends_with("::__construct");
        has_no_use && graph.incoming[id].is_empty() && graph.outgoing[id].is_empty()
    };
    let is_contract = |id: usize| graph.implementations.iter().any(|(contract, _)| *contract == id);
    for &target in targets
        .iter()
        .filter(|&&target| !covered[target] && !is_plain_value(target) && !is_contract(target))
    {
        let above = reach(
            &[target],
            |id| graph.incoming[id].iter().map(|&call| graph.calls[call].from),
            above.len(),
        );
        let origins: Vec<usize> = (0..above.len())
            .filter(|&id| above[id] && graph.incoming[id].is_empty())
            .collect();
        for root in if origins.is_empty() { vec![target] } else { origins } {
            let origin = &graph.functions[root];
            let label = match origin.name.as_str() {
                MODULE => project.files[origin.file].relative_path.as_str(),
                name => name,
            };
            let path = path_between(project, &[root], &[target], &above);
            selected.push((EntryKind::Unknown, label, origin.file, path));
        }
    }

    let mut output = Output {
        project,
        functions: HashMap::new(),
        calls: HashMap::new(),
        flows: FileFlows::empty(),
    };
    for (kind, label, entry_file, path) in selected {
        let flow = Flow {
            kind,
            label,
            entry_file: &project.files[entry_file].path,
            roots: path.roots.iter().map(|&id| output.function(id)).collect(),
            targets: path.reached.iter().map(|&id| output.function(id)).collect(),
            calls: path.calls.iter().map(|&call| output.call(call)).collect(),
        };
        output.flows.flows.push(flow);
    }
    output.flows.unlinked = project.unlinked_in(file, function);
    output.flows
}

struct EntryPath {
    roots: Vec<usize>,
    reached: Vec<usize>,
    calls: BTreeSet<usize>,
}

fn path_between(project: &Project, roots: &[usize], targets: &[usize], above: &Visited) -> EntryPath {
    let graph = &project.graph;
    let outgoing = |id: usize| graph.outgoing[id].iter().copied();
    let to = |call: usize| graph.calls[call].to;

    let before = reach(
        roots,
        |id| outgoing(id).map(to).filter(|&next| above[next]),
        above.len(),
    );
    let reached: Vec<usize> = targets.iter().copied().filter(|&target| before[target]).collect();
    let after = reach(&reached, |id| outgoing(id).map(to), above.len());

    let mut calls = BTreeSet::new();
    for id in 0..above.len() {
        if before[id] {
            calls.extend(outgoing(id).filter(|&call| above[to(call)]));
        }
        if after[id] {
            calls.extend(outgoing(id));
        }
    }
    EntryPath {
        roots: roots.to_vec(),
        reached,
        calls,
    }
}

fn reach<I: Iterator<Item = usize>>(starts: &[usize], next: impl Fn(usize) -> I, size: usize) -> Visited {
    let mut visited = vec![false; size];
    let mut pending = starts.to_vec();
    while let Some(id) = pending.pop() {
        if !std::mem::replace(&mut visited[id], true) {
            pending.extend(next(id));
        }
    }
    visited
}

struct Output<'a> {
    project: &'a Project,
    functions: HashMap<usize, usize>,
    calls: HashMap<usize, usize>,
    flows: FileFlows<'a>,
}

impl FileFlows<'_> {
    fn empty() -> Self {
        Self {
            functions: Vec::new(),
            calls: Vec::new(),
            flows: Vec::new(),
            unlinked: Vec::new(),
        }
    }
}

impl Output<'_> {
    fn function(&mut self, id: usize) -> usize {
        let next = self.functions.len();
        let index = *self.functions.entry(id).or_insert(next);
        if index == next {
            let function = &self.project.graph.functions[id];
            let file = &self.project.files[function.file];
            self.flows.functions.push(FlowFunction {
                file_path: &file.path,
                label: &file.relative_path,
                name: &function.name,
                kind: function.kind,
                line: function.line,
                framework_roles: &file.roles,
            });
        }
        index
    }

    fn call(&mut self, id: usize) -> usize {
        if let Some(&index) = self.calls.get(&id) {
            return index;
        }
        let call = &self.project.graph.calls[id];
        let (from, to) = (self.function(call.from), self.function(call.to));
        let index = self.flows.calls.len();
        self.calls.insert(id, index);
        self.flows.calls.push(FlowCall {
            from,
            to,
            kind: call.kind,
            line: call.line,
            text: &call.text,
        });
        index
    }
}
