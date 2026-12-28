mod entries;
mod flows;
mod linker;
pub mod php;
mod project;
#[cfg(test)]
mod tests;
mod typescript;

use std::collections::HashMap;

use serde::Serialize;

pub use project::Project;
pub use typescript::extract;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SymbolKind {
    Module,
    Component,
    Hook,
    Function,
    Method,
    Class,
    Object,
    Value,
    Route,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CallKind {
    Call,
    Render,
    New,
    Reference,
    Contains,
    Dispatch,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Target {
    Symbol {
        name: String,
        member: Option<String>,
    },
    Import {
        specifier: String,
        name: String,
        member: Option<String>,
    },
}

#[derive(Debug)]
pub struct Symbol {
    pub name: String,
    pub kind: SymbolKind,
    pub line: usize,
}

#[derive(Debug)]
pub struct Reference {
    pub symbol: usize,
    pub target: Target,
    pub kind: CallKind,
    pub line: usize,
    pub text: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UnlinkedReason {
    Missing,
    Variable,
    Member,
}

#[derive(Debug)]
pub struct VariableCall {
    pub symbol: usize,
    pub name: String,
    pub reason: UnlinkedReason,
    pub line: usize,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Import {
    pub specifier: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Export {
    Symbol(String),
    From { specifier: String, name: String },
}

pub const NAMESPACE: &str = "*";
pub const DEFAULT: &str = "default";
pub const MODULE: &str = "";

#[derive(Default, Debug)]
pub struct Module {
    pub symbols: Vec<Symbol>,
    pub references: Vec<Reference>,
    pub imports: HashMap<String, Import>,
    pub exports: HashMap<String, Export>,
    pub export_all: Vec<String>,
    pub member_aliases: HashMap<String, String>,
    pub mounts_app: bool,
    pub variable_calls: Vec<VariableCall>,
    pub external_calls: usize,
}

impl Module {
    pub fn specifiers(&self) -> impl Iterator<Item = &str> {
        let references = self.references.iter().filter_map(|reference| match &reference.target {
            Target::Import { specifier, .. } => Some(specifier.as_str()),
            Target::Symbol { .. } => None,
        });
        let exports = self.exports.values().filter_map(|export| match export {
            Export::From { specifier, .. } => Some(specifier.as_str()),
            Export::Symbol(_) => None,
        });
        let imports = self.imports.values().map(|import| import.specifier.as_str());
        references
            .chain(imports)
            .chain(exports)
            .chain(self.export_all.iter().map(String::as_str))
    }
}
