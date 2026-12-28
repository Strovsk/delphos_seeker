use std::collections::{HashMap, HashSet};

use tree_sitter::{Node, Tree};

use super::{
    CallKind, Export, Import, Module, Reference, Symbol, SymbolKind, Target, UnlinkedReason, VariableCall, DEFAULT,
    MODULE, NAMESPACE,
};

const MAX_TEXT: usize = 200;
const FUNCTION_KINDS: [&str; 3] = ["arrow_function", "function_expression", "generator_function"];
const TYPE_ONLY_KINDS: [&str; 10] = [
    "type_annotation",
    "type_arguments",
    "type_parameters",
    "type_query",
    "type_predicate_annotation",
    "nested_type_identifier",
    "interface_declaration",
    "type_alias_declaration",
    "ambient_declaration",
    "import_statement",
];
const APP_MOUNTS: [&str; 3] = ["createRoot", "hydrateRoot", "singleSpaReact"];

#[derive(Clone)]
enum Binding {
    Local,
    Function,
    Instance(String),
}

struct Extractor<'a> {
    source: &'a str,
    module: Module,
    index: HashMap<String, usize>,
    instances: HashMap<String, String>,
    scopes: Vec<HashMap<String, Binding>>,
    current: usize,
    class: Option<String>,
    seen: HashSet<(usize, usize)>,
}

pub fn extract(tree: &Tree, source: &str) -> Module {
    let mut extractor = Extractor {
        source,
        module: Module::default(),
        index: HashMap::new(),
        instances: HashMap::new(),
        scopes: Vec::new(),
        current: 0,
        class: None,
        seen: HashSet::new(),
    };
    extractor.run(tree.root_node());
    extractor.module
}

impl<'a> Extractor<'a> {
    fn run(&mut self, root: Node<'a>) {
        self.declare(MODULE, SymbolKind::Module, root);
        let statements = named_children(root);
        for statement in &statements {
            match statement.kind() {
                "import_statement" => self.read_import(*statement),
                "export_statement" => self.declare_export(*statement),
                _ => self.declare_statement(*statement, false),
            }
        }
        for statement in statements {
            match statement.kind() {
                "import_statement" => {}
                "export_statement" => self.visit_export(statement),
                _ => self.visit_top_level(statement),
            }
        }
    }

    fn text(&self, node: Node) -> &'a str {
        &self.source[node.byte_range()]
    }

    fn declare(&mut self, name: &str, kind: SymbolKind, node: Node) -> usize {
        if let Some(index) = self.index.get(name) {
            return *index;
        }
        let index = self.module.symbols.len();
        self.module.symbols.push(Symbol {
            name: name.to_string(),
            kind,
            line: node.start_position().row,
        });
        self.index.insert(name.to_string(), index);
        index
    }

    fn read_import(&mut self, statement: Node<'a>) {
        let Some(source) = statement.child_by_field_name("source") else {
            return;
        };
        if has_token(statement, "type") {
            return;
        }
        let specifier = string_value(self.text(source));
        let mut add = |local: &str, name: &str| {
            let import = Import {
                specifier: specifier.clone(),
                name: name.to_string(),
            };
            self.module.imports.insert(local.to_string(), import);
        };
        let clause = named_children(statement)
            .into_iter()
            .find(|child| child.kind() == "import_clause");
        for child in clause.into_iter().flat_map(named_children) {
            match child.kind() {
                "identifier" => add(&self.source[child.byte_range()], DEFAULT),
                "namespace_import" => {
                    if let Some(name) = child.named_child(0) {
                        add(&self.source[name.byte_range()], NAMESPACE);
                    }
                }
                "named_imports" => {
                    for item in named_children(child) {
                        let Some(name) = item.child_by_field_name("name") else {
                            continue;
                        };
                        if has_token(item, "type") {
                            continue;
                        }
                        let local = item.child_by_field_name("alias").unwrap_or(name);
                        let name = string_value(&self.source[name.byte_range()]);
                        add(&self.source[local.byte_range()], &name);
                    }
                }
                _ => {}
            }
        }
    }

    fn declare_export(&mut self, statement: Node<'a>) {
        if has_token(statement, "type") {
            return;
        }
        let specifier = statement
            .child_by_field_name("source")
            .map(|source| string_value(self.text(source)));
        let is_default = has_token(statement, DEFAULT);

        if let Some(declaration) = statement.child_by_field_name("declaration") {
            if is_default {
                let name = declaration
                    .child_by_field_name("name")
                    .map_or(DEFAULT, |name| self.text(name));
                self.module.exports.insert(DEFAULT.into(), Export::Symbol(name.into()));
                self.declare_named(declaration, name);
            } else {
                self.declare_statement(declaration, true);
            }
            return;
        }
        if let Some(value) = statement.child_by_field_name("value") {
            let value = unwrap(value);
            let name = if value.kind() == "identifier" {
                self.text(value)
            } else {
                DEFAULT
            };
            if name == DEFAULT {
                self.declare_value(DEFAULT, value);
            }
            self.module.exports.insert(DEFAULT.into(), Export::Symbol(name.into()));
            return;
        }
        if let (true, Some(specifier)) = (has_token(statement, "*"), &specifier) {
            self.module.export_all.push(specifier.clone());
            return;
        }
        for child in named_children(statement) {
            match (child.kind(), &specifier) {
                ("namespace_export", Some(specifier)) => {
                    if let Some(name) = child.named_child(0) {
                        let export = Export::From {
                            specifier: specifier.clone(),
                            name: NAMESPACE.into(),
                        };
                        self.module.exports.insert(string_value(self.text(name)), export);
                    }
                }
                ("export_clause", _) => {
                    for item in named_children(child) {
                        let Some(name) = item.child_by_field_name("name") else {
                            continue;
                        };
                        if has_token(item, "type") {
                            continue;
                        }
                        let exported = item.child_by_field_name("alias").unwrap_or(name);
                        let name = string_value(self.text(name));
                        let export = match &specifier {
                            Some(specifier) => Export::From {
                                specifier: specifier.clone(),
                                name,
                            },
                            None => Export::Symbol(name),
                        };
                        self.module.exports.insert(string_value(self.text(exported)), export);
                    }
                }
                _ => {}
            }
        }
    }

    fn declare_statement(&mut self, statement: Node<'a>, exported: bool) {
        let mut names = Vec::new();
        match statement.kind() {
            "function_declaration"
            | "generator_function_declaration"
            | "class_declaration"
            | "abstract_class_declaration"
            | "enum_declaration" => {
                if let Some(name) = statement.child_by_field_name("name") {
                    let name = self.text(name);
                    self.declare_named(statement, name);
                    names.push(name);
                }
            }
            "lexical_declaration" | "variable_declaration" => {
                for declarator in declarators(statement) {
                    let Some(name) = declarator.child_by_field_name("name") else {
                        continue;
                    };
                    if name.kind() == "identifier" {
                        let name = self.text(name);
                        match declarator.child_by_field_name("value") {
                            Some(value) => self.declare_value(name, unwrap(value)),
                            None => {
                                self.declare(name, SymbolKind::Value, declarator);
                            }
                        }
                        names.push(name);
                    } else {
                        for name in pattern_names(name, self.source) {
                            self.declare(name, SymbolKind::Value, declarator);
                            names.push(name);
                        }
                    }
                }
            }
            "expression_statement" => self.declare_member_assignment(statement),
            _ => {}
        }
        if exported {
            for name in names {
                self.module.exports.insert(name.into(), Export::Symbol(name.into()));
            }
        }
    }

    fn declare_member_assignment(&mut self, statement: Node<'a>) {
        let assignment = statement
            .named_child(0)
            .filter(|node| node.kind() == "assignment_expression");
        let Some(assignment) = assignment else { return };
        let (Some(left), Some(right)) = (
            assignment.child_by_field_name("left"),
            assignment.child_by_field_name("right"),
        ) else {
            return;
        };
        if left.kind() == "member_expression" && right.kind() == "identifier" {
            self.module
                .member_aliases
                .insert(self.text(left).to_string(), self.text(right).to_string());
        }
    }

    fn declare_named(&mut self, declaration: Node<'a>, name: &str) {
        if declaration.kind().contains("class") {
            self.declare(name, SymbolKind::Class, declaration);
            for (member, node) in self.members(declaration) {
                self.declare(&format!("{name}.{member}"), SymbolKind::Method, node);
            }
        } else if declaration.kind().contains("function") {
            self.declare(name, function_kind(name), declaration);
        } else {
            self.declare(name, SymbolKind::Value, declaration);
        }
    }

    fn declare_value(&mut self, name: &str, value: Node<'a>) {
        if FUNCTION_KINDS.contains(&value.kind()) {
            self.declare(name, function_kind(name), value);
        } else if value.kind() == "object" {
            self.declare(name, SymbolKind::Object, value);
            for (member, node) in self.members(value) {
                self.declare(&format!("{name}.{member}"), SymbolKind::Method, node);
            }
            for child in named_children(value) {
                let alias = match child.kind() {
                    "shorthand_property_identifier" => Some((child, child)),
                    "pair" => child.child_by_field_name("key").zip(child.child_by_field_name("value")),
                    _ => None,
                };
                if let Some((member, target)) = alias.filter(|(_, target)| target.kind().ends_with("identifier")) {
                    let member = format!("{name}.{}", self.text(member));
                    self.module.member_aliases.insert(member, self.text(target).to_string());
                }
            }
        } else if value.kind() == "class" {
            self.declare_named(value, name);
        } else {
            if let Some(class) = self.instantiated_class(value) {
                self.instances.insert(name.to_string(), class);
            }
            let is_wrapped_component = value.kind() == "call_expression"
                && name != name.to_uppercase()
                && function_kind(name) == SymbolKind::Component;
            let kind = if is_wrapped_component {
                SymbolKind::Component
            } else {
                SymbolKind::Value
            };
            self.declare(name, kind, value);
        }
    }

    fn instantiated_class(&self, value: Node<'a>) -> Option<String> {
        let constructor = value.child_by_field_name("constructor")?;
        (value.kind() == "new_expression" && constructor.kind() == "identifier")
            .then(|| self.text(constructor).to_string())
    }

    fn members(&self, node: Node<'a>) -> Vec<(&'a str, Node<'a>)> {
        let body = node.child_by_field_name("body").unwrap_or(node);
        named_children(body)
            .into_iter()
            .filter_map(|member| {
                let name = match member.kind() {
                    "method_definition" => member.child_by_field_name("name")?,
                    "public_field_definition" if is_function(member.child_by_field_name("value")?) => {
                        member.child_by_field_name("name")?
                    }
                    "pair" if is_function(member.child_by_field_name("value")?) => member.child_by_field_name("key")?,
                    _ => return None,
                };
                matches!(name.kind(), "property_identifier" | "private_property_identifier")
                    .then(|| (self.text(name), member))
            })
            .collect()
    }

    fn visit_export(&mut self, statement: Node<'a>) {
        if has_token(statement, "type") || statement.child_by_field_name("source").is_some() {
            return;
        }
        if let Some(declaration) = statement.child_by_field_name("declaration") {
            if has_token(statement, DEFAULT) {
                let name = declaration
                    .child_by_field_name("name")
                    .map_or(DEFAULT, |name| self.text(name));
                self.visit_owned(name, declaration);
            } else {
                self.visit_top_level(declaration);
            }
        } else if let Some(value) = statement.child_by_field_name("value") {
            let value = unwrap(value);
            if value.kind() != "identifier" {
                self.visit_owned(DEFAULT, value);
            }
        }
    }

    fn visit_top_level(&mut self, statement: Node<'a>) {
        match statement.kind() {
            "function_declaration"
            | "generator_function_declaration"
            | "class_declaration"
            | "abstract_class_declaration" => {
                if let Some(name) = statement.child_by_field_name("name") {
                    self.visit_owned(self.text(name), statement);
                }
            }
            "lexical_declaration" | "variable_declaration" => {
                for declarator in declarators(statement) {
                    let (Some(name), Some(value)) = (
                        declarator.child_by_field_name("name"),
                        declarator.child_by_field_name("value"),
                    ) else {
                        continue;
                    };
                    if name.kind() == "identifier" {
                        self.visit_owned(self.text(name), unwrap(value));
                    } else {
                        for name in pattern_names(name, self.source) {
                            self.visit_owned(name, value);
                        }
                    }
                }
            }
            _ => self.visit(statement),
        }
    }

    fn visit_owned(&mut self, name: &str, node: Node<'a>) {
        let Some(&symbol) = self.index.get(name) else {
            return self.visit(node);
        };
        let previous = std::mem::replace(&mut self.current, symbol);
        if node.kind().contains("class") || node.kind() == "object" {
            let class = self.class.replace(name.to_string());
            let members: HashMap<usize, &str> = self
                .members(node)
                .into_iter()
                .map(|(member, node)| (node.id(), member))
                .collect();
            let body = node.child_by_field_name("body").unwrap_or(node);
            for child in named_children(node)
                .into_iter()
                .filter(|child| child.kind() == "class_heritage")
            {
                self.visit(child);
            }
            for child in named_children(body) {
                match members.get(&child.id()) {
                    Some(member) => {
                        self.contain(&format!("{name}.{member}"), child);
                        self.visit_member(&format!("{name}.{member}"), child);
                    }
                    None => self.visit(child),
                }
            }
            self.class = class;
        } else {
            self.visit(node);
        }
        self.current = previous;
    }

    fn contain(&mut self, member: &str, node: Node<'a>) {
        let target = Target::Symbol {
            name: member.to_string(),
            member: None,
        };
        self.push(target, CallKind::Contains, node);
    }

    fn visit_member(&mut self, name: &str, node: Node<'a>) {
        let previous = std::mem::replace(&mut self.current, self.index[name]);
        self.visit(node);
        self.current = previous;
    }

    fn visit(&mut self, node: Node<'a>) {
        let kind = node.kind();
        if TYPE_ONLY_KINDS.contains(&kind) {
            return;
        }
        match kind {
            "identifier" | "shorthand_property_identifier" => self.refer(node, CallKind::Reference),
            "call_expression" => self.visit_call(node),
            "new_expression" => {
                if let Some(constructor) = node.child_by_field_name("constructor") {
                    self.visit_callee(constructor, CallKind::New);
                }
                self.visit_field(node, "arguments");
            }
            "member_expression" => self.visit_callee(node, CallKind::Reference),
            "jsx_element" => self.visit_jsx_element(node),
            "jsx_self_closing_element" => self.visit_jsx_tag(node),
            "as_expression" | "satisfies_expression" => {
                if let Some(value) = node.named_child(0) {
                    self.visit(value);
                }
            }
            "variable_declarator" => {
                if let Some(name) = node
                    .child_by_field_name("name")
                    .filter(|name| name.kind() != "identifier")
                {
                    self.visit(name);
                }
                self.visit_field(node, "value");
            }
            "function_declaration"
            | "generator_function_declaration"
            | "arrow_function"
            | "function_expression"
            | "generator_function"
            | "method_definition" => self.visit_function(node),
            "statement_block" | "switch_body" => self.with_scope(block_bindings(node, self.source), node),
            "for_statement" | "for_in_statement" => {
                let mut bindings = HashMap::new();
                if let Some(left) = node.child_by_field_name("left") {
                    bind_pattern(left, self.source, &mut bindings);
                }
                if let Some(initializer) = node.child_by_field_name("initializer") {
                    bind_declaration(initializer, self.source, &mut bindings);
                }
                self.with_scope(bindings, node);
            }
            "catch_clause" => {
                let mut bindings = HashMap::new();
                if let Some(parameter) = node.child_by_field_name("parameter") {
                    bind_pattern(parameter, self.source, &mut bindings);
                }
                self.with_scope(bindings, node);
            }
            _ => self.visit_children(node),
        }
    }

    fn visit_children(&mut self, node: Node<'a>) {
        for child in named_children(node) {
            self.visit(child);
        }
    }

    fn visit_field(&mut self, node: Node<'a>, field: &str) {
        if let Some(child) = node.child_by_field_name(field) {
            self.visit(child);
        }
    }

    fn with_scope(&mut self, bindings: HashMap<String, Binding>, node: Node<'a>) {
        self.scopes.push(bindings);
        self.visit_children(node);
        self.scopes.pop();
    }

    fn visit_function(&mut self, node: Node<'a>) {
        let mut bindings = HashMap::new();
        if let Some(name) = node
            .child_by_field_name("name")
            .filter(|_| node.kind() == "function_expression")
        {
            bindings.insert(self.text(name).to_string(), Binding::Local);
        }
        for field in ["parameters", "parameter"] {
            if let Some(parameters) = node.child_by_field_name(field) {
                bind_pattern(parameters, self.source, &mut bindings);
            }
        }
        self.scopes.push(bindings);
        for field in ["parameters", "body"] {
            self.visit_field(node, field);
        }
        self.scopes.pop();
    }

    fn visit_call(&mut self, node: Node<'a>) {
        let Some(function) = node.child_by_field_name("function") else {
            return self.visit_children(node);
        };
        if function.kind() == "import" {
            self.visit_dynamic_import(node);
        } else {
            self.visit_callee(function, CallKind::Call);
        }
        self.visit_field(node, "arguments");
    }

    fn visit_dynamic_import(&mut self, node: Node<'a>) {
        let argument = node
            .child_by_field_name("arguments")
            .and_then(|arguments| arguments.named_child(0));
        let Some(argument) = argument.filter(|argument| argument.kind() == "string") else {
            return;
        };
        let specifier = string_value(self.text(argument));
        let names = self.picked_exports(node);
        for name in names {
            let target = Target::Import {
                specifier: specifier.clone(),
                name,
                member: None,
            };
            self.push(target, CallKind::Reference, node);
        }
    }

    fn picked_exports(&self, import: Node<'a>) -> Vec<String> {
        let mut outer = import.parent();
        while let Some(node) =
            outer.filter(|node| matches!(node.kind(), "await_expression" | "parenthesized_expression"))
        {
            outer = node.parent();
        }
        let Some(parent) = outer else {
            return vec![DEFAULT.into()];
        };
        if parent.kind() == "variable_declarator" {
            if let Some(pattern) = parent
                .child_by_field_name("name")
                .filter(|name| name.kind() == "object_pattern")
            {
                return named_children(pattern)
                    .into_iter()
                    .filter_map(|item| match item.kind() {
                        "pair_pattern" => item.child_by_field_name("key"),
                        "shorthand_property_identifier_pattern" => Some(item),
                        _ => None,
                    })
                    .map(|name| self.text(name).to_string())
                    .collect();
            }
        }
        if parent.kind() == "member_expression" {
            let property = parent
                .child_by_field_name("property")
                .map(|property| self.text(property));
            if property == Some("then") {
                let callback = parent.parent().and_then(|call| call.child_by_field_name("arguments"));
                let picked = callback
                    .map(|callback| self.properties_of_parameter(callback))
                    .unwrap_or_default();
                if !picked.is_empty() {
                    return picked;
                }
            } else if let Some(property) = property {
                return vec![property.to_string()];
            }
        }
        vec![DEFAULT.into()]
    }

    fn properties_of_parameter(&self, arguments: Node<'a>) -> Vec<String> {
        let Some(callback) = arguments.named_child(0).filter(|node| node.kind() == "arrow_function") else {
            return Vec::new();
        };
        let mut bindings = HashMap::new();
        for field in ["parameters", "parameter"] {
            if let Some(parameters) = callback.child_by_field_name(field) {
                bind_pattern(parameters, self.source, &mut bindings);
            }
        }
        let mut found = Vec::new();
        let mut pending = callback.child_by_field_name("body").into_iter().collect::<Vec<_>>();
        while let Some(node) = pending.pop() {
            if let ("member_expression", Some(object), Some(property)) = (
                node.kind(),
                node.child_by_field_name("object"),
                node.child_by_field_name("property"),
            ) {
                if bindings.contains_key(self.text(object)) {
                    found.push(self.text(property).to_string());
                }
            }
            pending.extend(named_children(node));
        }
        found
    }

    fn visit_callee(&mut self, node: Node<'a>, kind: CallKind) {
        let node = unwrap(node);
        match node.kind() {
            "identifier" => self.refer(node, kind),
            "member_expression" => {
                let (Some(object), Some(property)) =
                    (node.child_by_field_name("object"), node.child_by_field_name("property"))
                else {
                    return;
                };
                let object = unwrap(object);
                match object.kind() {
                    "identifier" => self.refer_member(object, self.text(property), kind),
                    "this" => self.refer_this(object, self.text(property), kind),
                    _ => {
                        if kind == CallKind::Call {
                            self.note_variable_call(node);
                        }
                        self.visit(object);
                    }
                }
            }
            _ => self.visit(node),
        }
    }

    fn visit_jsx_element(&mut self, node: Node<'a>) {
        for child in named_children(node) {
            match child.kind() {
                "jsx_opening_element" => self.visit_jsx_tag(child),
                "jsx_closing_element" => {}
                _ => self.visit(child),
            }
        }
    }

    fn visit_jsx_tag(&mut self, tag: Node<'a>) {
        let name = tag.child_by_field_name("name");
        let route = name.and_then(|name| self.route_path(tag, name));
        let previous = self.current;
        if let Some(path) = route {
            self.current = self.declare(&format!("route:{path}"), SymbolKind::Route, tag);
        }
        if let Some(name) = name {
            match name.kind() {
                "identifier" if !self.text(name).starts_with(|c: char| c.is_ascii_lowercase()) => {
                    self.refer(name, CallKind::Render)
                }
                "member_expression" => self.visit_callee(name, CallKind::Render),
                _ => {}
            }
        }
        for child in named_children(tag)
            .into_iter()
            .filter(|child| Some(child.id()) != name.map(|name| name.id()))
        {
            self.visit(child);
        }
        self.current = previous;
    }

    fn route_path(&self, tag: Node<'a>, name: Node<'a>) -> Option<String> {
        let import = self.module.imports.get(self.text(name))?;
        if import.name != "Route" || !import.specifier.starts_with("react-router") {
            return None;
        }
        named_children(tag)
            .into_iter()
            .filter(|child| child.kind() == "jsx_attribute")
            .find_map(|attribute| {
                let value = attribute.named_child(1)?;
                (self.text(attribute.named_child(0)?) == "path").then(|| string_value(self.text(value)))
            })
    }

    fn lookup(&self, name: &str) -> Option<&Binding> {
        self.scopes.iter().rev().find_map(|scope| scope.get(name))
    }

    fn refer(&mut self, node: Node<'a>, kind: CallKind) {
        self.resolve(node, self.text(node), None, kind);
    }

    fn refer_member(&mut self, object: Node<'a>, member: &str, kind: CallKind) {
        let name = self.text(object);
        let class = match self.lookup(name) {
            Some(Binding::Instance(class)) => Some(class.clone()),
            Some(Binding::Local | Binding::Function) => None,
            None => self.instances.get(name).cloned(),
        };
        self.resolve(object, class.as_deref().unwrap_or(name), Some(member), kind);
    }

    fn refer_this(&mut self, node: Node<'a>, member: &str, kind: CallKind) {
        let name = self.class.as_ref().map(|class| format!("{class}.{member}"));
        match name.filter(|name| self.index.contains_key(name)) {
            Some(name) => self.push(Target::Symbol { name, member: None }, kind, node),
            None if kind == CallKind::Call => self.note_variable_call(node.parent().unwrap_or(node)),
            None => {}
        }
    }

    fn resolve(&mut self, node: Node<'a>, name: &str, member: Option<&str>, kind: CallKind) {
        if let Some(binding) = self.lookup(name) {
            let is_inner_function = matches!(binding, Binding::Function) && member.is_none();
            if kind != CallKind::Reference && !is_inner_function {
                self.note_variable_call(if member.is_some() {
                    node.parent().unwrap_or(node)
                } else {
                    node
                });
            }
            return;
        }
        let member = member.map(String::from);
        if let Some(import) = self.module.imports.get(name).cloned() {
            if APP_MOUNTS.contains(&import.name.as_str()) || (name == "singleSpaReact" && kind == CallKind::Call) {
                self.module.mounts_app = true;
            }
            let target = match (import.name.as_str(), member) {
                (NAMESPACE, Some(member)) => Target::Import {
                    specifier: import.specifier,
                    name: member,
                    member: None,
                },
                (_, member) => Target::Import {
                    specifier: import.specifier,
                    name: import.name,
                    member,
                },
            };
            self.push(target, kind, node);
        } else if self.index.contains_key(name) {
            self.push(
                Target::Symbol {
                    name: name.to_string(),
                    member,
                },
                kind,
                node,
            );
        } else {
            self.module.external_calls += usize::from(kind != CallKind::Reference);
        }
    }

    fn push(&mut self, target: Target, kind: CallKind, node: Node<'a>) {
        if !self.seen.insert((self.current, node.start_byte())) && kind != CallKind::Contains {
            return;
        }
        self.module.references.push(Reference {
            symbol: self.current,
            target,
            kind,
            line: node.start_position().row,
            text: self.line_text(node),
        });
    }

    fn note_variable_call(&mut self, callee: Node<'a>) {
        let place = callee.child_by_field_name("property").unwrap_or(callee);
        let is_member = place != callee;
        self.module.variable_calls.push(VariableCall {
            symbol: self.current,
            name: self.text(place).to_string(),
            reason: if is_member {
                UnlinkedReason::Member
            } else {
                UnlinkedReason::Variable
            },
            line: place.start_position().row,
            text: self.line_text(place),
        });
    }

    fn line_text(&self, node: Node<'a>) -> String {
        let start = self.source[..node.start_byte()]
            .rfind('\n')
            .map_or(0, |index| index + 1);
        let line = self.source[start..].lines().next().unwrap_or_default();
        line.trim().chars().take(MAX_TEXT).collect()
    }
}

fn named_children(node: Node) -> Vec<Node> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

fn declarators(statement: Node) -> impl Iterator<Item = Node> {
    named_children(statement)
        .into_iter()
        .filter(|child| child.kind() == "variable_declarator")
}

fn has_token(node: Node, token: &str) -> bool {
    let mut cursor = node.walk();
    let found = node
        .children(&mut cursor)
        .any(|child| !child.is_named() && child.kind() == token);
    found
}

fn unwrap(node: Node) -> Node {
    let mut node = node;
    while matches!(
        node.kind(),
        "parenthesized_expression" | "as_expression" | "satisfies_expression" | "non_null_expression"
    ) {
        match node.named_child(0) {
            Some(inner) => node = inner,
            None => break,
        }
    }
    node
}

fn is_function(node: Node) -> bool {
    FUNCTION_KINDS.contains(&unwrap(node).kind())
}

fn is_callback(node: Node, source: &str) -> bool {
    let node = unwrap(node);
    let callee = node.child_by_field_name("function");
    node.kind() == "call_expression"
        && callee.is_some_and(|callee| source[callee.byte_range()].trim_start_matches("React.") == "useCallback")
}

fn function_kind(name: &str) -> SymbolKind {
    let is_hook = name
        .strip_prefix("use")
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_uppercase()));
    if is_hook {
        SymbolKind::Hook
    } else if name.starts_with(|c: char| c.is_ascii_uppercase()) {
        SymbolKind::Component
    } else {
        SymbolKind::Function
    }
}

fn string_value(text: &str) -> String {
    text.trim_matches(['"', '\'', '`']).to_string()
}

fn pattern_names<'a>(pattern: Node, source: &'a str) -> Vec<&'a str> {
    let mut names = Vec::new();
    collect_pattern(pattern, source, &mut names);
    names
}

fn collect_pattern<'a>(node: Node, source: &'a str, names: &mut Vec<&'a str>) {
    match node.kind() {
        "identifier" | "shorthand_property_identifier_pattern" => names.push(&source[node.byte_range()]),
        "pair_pattern" => {
            if let Some(value) = node.child_by_field_name("value") {
                collect_pattern(value, source, names);
            }
        }
        "assignment_pattern" | "object_assignment_pattern" => {
            if let Some(left) = node.child_by_field_name("left") {
                collect_pattern(left, source, names);
            }
        }
        "required_parameter" | "optional_parameter" => {
            if let Some(pattern) = node.child_by_field_name("pattern") {
                collect_pattern(pattern, source, names);
            }
        }
        "formal_parameters" | "object_pattern" | "array_pattern" | "rest_pattern" => {
            for child in named_children(node) {
                collect_pattern(child, source, names);
            }
        }
        _ => {}
    }
}

fn bind_pattern(node: Node, source: &str, bindings: &mut HashMap<String, Binding>) {
    for name in pattern_names(node, source) {
        bindings.insert(name.to_string(), Binding::Local);
    }
}

fn bind_declaration(node: Node, source: &str, bindings: &mut HashMap<String, Binding>) {
    match node.kind() {
        "lexical_declaration" | "variable_declaration" => {
            for declarator in declarators(node) {
                let Some(name) = declarator.child_by_field_name("name") else {
                    continue;
                };
                bind_pattern(name, source, bindings);
                let constructor = declarator
                    .child_by_field_name("value")
                    .map(unwrap)
                    .filter(|value| value.kind() == "new_expression" && name.kind() == "identifier")
                    .and_then(|value| value.child_by_field_name("constructor"))
                    .filter(|constructor| constructor.kind() == "identifier");
                if let Some(constructor) = constructor {
                    let class = source[constructor.byte_range()].to_string();
                    bindings.insert(source[name.byte_range()].to_string(), Binding::Instance(class));
                }
                let holds_function = declarator
                    .child_by_field_name("value")
                    .is_some_and(|value| is_function(value) || is_callback(value, source));
                if holds_function && name.kind() == "identifier" {
                    bindings.insert(source[name.byte_range()].to_string(), Binding::Function);
                }
            }
        }
        "function_declaration" | "generator_function_declaration" | "class_declaration" => {
            if let Some(name) = node.child_by_field_name("name") {
                bindings.insert(source[name.byte_range()].to_string(), Binding::Function);
            }
        }
        _ => {}
    }
}

fn block_bindings(block: Node, source: &str) -> HashMap<String, Binding> {
    let mut bindings = HashMap::new();
    for statement in named_children(block) {
        if matches!(statement.kind(), "switch_case" | "switch_default") {
            for child in named_children(statement) {
                bind_declaration(child, source, &mut bindings);
            }
        } else {
            bind_declaration(statement, source, &mut bindings);
        }
    }
    bindings
}
