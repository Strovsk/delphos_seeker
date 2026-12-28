mod extract;
mod linker;
mod names;
mod routes;
mod services;

use std::collections::HashMap;

use super::{CallKind, Symbol};

pub use extract::extract;
pub use linker::link;

pub type ExprId = usize;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TypeDecl {
    Unknown,
    External,
    SelfType,
    Class(String),
    List(Box<TypeDecl>),
    Union(Vec<TypeDecl>),
}

#[derive(Clone, Debug)]
pub enum ClassRef {
    Named(String),
    Own,
    Parent,
    Dynamic(ExprId),
}

#[derive(Debug)]
pub enum Expr {
    Unknown,
    External,
    This(Option<usize>),
    Typed(TypeDecl, Option<usize>),
    New(ClassRef, Option<usize>),
    ClassName(String),
    Property(ExprId, String),
    StaticProperty(ClassRef, Option<usize>, String),
    Call(ExprId, String, Option<ExprId>),
    StaticCall(ClassRef, Option<usize>, String, Option<ExprId>),
    Function(String),
    Invoke(ExprId),
    ElementOf(ExprId),
    PassedBy(ExprId, String),
    Constant(ClassRef, Option<usize>),
    List(Vec<ExprId>),
    Union(Vec<ExprId>),
    Closure(Option<ExprId>),
}

#[derive(Debug)]
pub enum Callee {
    Method(ExprId, String),
    Static(ClassRef, String),
    New(ClassRef),
    Function(String),
    Invoke(ExprId),
}

#[derive(Debug)]
pub struct PhpCall {
    pub symbol: usize,
    pub class: Option<usize>,
    pub callee: Callee,
    pub kind: CallKind,
    pub arguments: Vec<ExprId>,
    pub line: usize,
    pub text: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ClassKind {
    Class,
    Abstract,
    Interface,
    Trait,
    Enum,
}

#[derive(Debug)]
pub struct Class {
    pub name: String,
    pub kind: ClassKind,
    pub symbol: usize,
    pub parents: Vec<String>,
    pub interfaces: Vec<String>,
    pub traits: Vec<String>,
    pub methods: HashMap<String, Method>,
    pub properties: HashMap<String, Property>,
    pub label: Option<String>,
}

#[derive(Debug)]
pub struct Method {
    pub symbol: usize,
    pub has_body: bool,
    pub first_parameter: Option<TypeDecl>,
    pub returns: TypeDecl,
    pub returned: Vec<ExprId>,
}

#[derive(Debug, Default)]
pub struct Property {
    pub declared: Option<TypeDecl>,
    pub assigned: Option<ExprId>,
}

#[derive(Debug)]
pub enum Action {
    Closure(usize),
    Method { class: String, method: String },
}

#[derive(Debug)]
pub struct Route {
    pub verb: String,
    pub path: String,
    pub action: Action,
}

#[derive(Debug)]
pub struct Binding {
    pub consumers: Vec<String>,
    pub contract: String,
    pub concrete: String,
}

#[derive(Debug)]
pub struct Listener {
    pub event: String,
    pub class: String,
    pub method: String,
}

#[derive(Default, Debug)]
pub struct PhpModule {
    pub expressions: Vec<Expr>,
    pub classes: Vec<Class>,
    pub functions: HashMap<String, usize>,
    pub calls: Vec<PhpCall>,
    pub routes: Vec<Route>,
    pub route_files: Vec<(String, String)>,
    pub commands: Vec<(String, usize)>,
    pub bindings: Vec<Binding>,
    pub arguments: Vec<Binding>,
    pub listeners: Vec<Listener>,
}

pub struct Extracted {
    pub symbols: Vec<Symbol>,
    pub php: PhpModule,
}
