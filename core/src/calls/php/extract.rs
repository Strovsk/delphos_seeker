use std::collections::HashMap;

use tree_sitter::{Node, Tree};

use super::names::{last_segment, prefer_documented, Names};
use super::routes::Group;
use super::{
    Callee, Class, ClassKind, ClassRef, Expr, ExprId, Extracted, Method, PhpCall, PhpModule, Property, TypeDecl,
};
use crate::calls::{CallKind, Symbol, SymbolKind, MODULE};

const MAX_TEXT: usize = 200;
const DISPATCHERS: [&str; 24] = [
    "event",
    "broadcast",
    "dispatch",
    "dispatch_sync",
    "dispatchSync",
    "dispatchNow",
    "dispatchToQueue",
    "dispatchAfterResponse",
    "dispatchAfterCommit",
    "dispatchIf",
    "dispatchUnless",
    "chain",
    "batch",
    "push",
    "pushOn",
    "later",
    "laterOn",
    "bulk",
    "notify",
    "notifyNow",
    "send",
    "sendNow",
    "queue",
    "job",
];
const CONTAINER_MAKERS: [&str; 5] = ["app", "resolve", "make", "makeWith", "get"];

pub struct Extractor<'a> {
    pub source: &'a str,
    pub names: Names,
    pub symbols: Vec<Symbol>,
    pub php: PhpModule,
    pub groups: Vec<Group>,
    pub current: usize,
    pub class: Option<usize>,
    variables: HashMap<String, ExprId>,
    typed: HashMap<usize, ExprId>,
    returned: Vec<ExprId>,
    depth: usize,
}

pub fn extract(tree: &Tree, source: &str) -> Extracted {
    let mut extractor = Extractor {
        source,
        names: Names::default(),
        symbols: vec![Symbol {
            name: MODULE.to_string(),
            kind: SymbolKind::Module,
            line: 0,
        }],
        php: PhpModule {
            expressions: vec![Expr::Unknown, Expr::External],
            ..Default::default()
        },
        groups: vec![Group::default()],
        current: 0,
        class: None,
        variables: HashMap::new(),
        typed: HashMap::new(),
        returned: Vec::new(),
        depth: 0,
    };
    extractor.visit_children(tree.root_node());
    Extracted {
        symbols: extractor.symbols,
        php: extractor.php,
    }
}

pub const UNKNOWN: ExprId = 0;
pub const EXTERNAL: ExprId = 1;

pub fn children(node: Node) -> Vec<Node> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

fn previous_comment<'a>(node: Node, source: &'a str) -> &'a str {
    node.prev_named_sibling()
        .filter(|previous| previous.kind() == "comment")
        .map_or("", |comment| &source[comment.byte_range()])
}

impl<'a> Extractor<'a> {
    pub fn text(&self, node: Node) -> &'a str {
        &self.source[node.byte_range()]
    }

    fn field_text(&self, node: Node, field: &str) -> &'a str {
        node.child_by_field_name(field).map_or("", |child| self.text(child))
    }

    pub fn string(&self, node: Node) -> Option<String> {
        match node.kind() {
            "string" | "encapsed_string" => Some(
                children(node)
                    .iter()
                    .map(|part| match part.kind() {
                        "string_content" | "escape_sequence" => self.text(*part).to_string(),
                        _ => format!("{{{}}}", self.text(*part).trim_matches(['{', '}', '$'])),
                    })
                    .collect(),
            ),
            "argument" => self.string(node.named_child(node.named_child_count().checked_sub(1)?)?),
            _ => None,
        }
    }

    pub fn class_name(&self, node: Node) -> Option<String> {
        match node.kind() {
            "class_constant_access_expression" => {
                let parts = children(node);
                let is_name = parts.len() == 2 && self.text(parts[1]) == "class";
                is_name.then(|| self.class_reference(parts[0]))?
            }
            "string" => self
                .string(node)
                .filter(|name| name.contains('\\'))
                .map(|name| name.replace("\\\\", "\\").trim_start_matches('\\').to_string()),
            "argument" => self.class_name(node.named_child(node.named_child_count().checked_sub(1)?)?),
            _ => None,
        }
    }

    fn class_reference(&self, node: Node) -> Option<String> {
        match node.kind() {
            "name" | "qualified_name" => Some(self.names.class(self.text(node))),
            "relative_scope" => self.class.map(|class| self.php.classes[class].name.clone()),
            _ => None,
        }
    }

    pub fn arguments(&self, call: Node<'a>) -> Vec<Node<'a>> {
        let list = call
            .child_by_field_name("arguments")
            .or_else(|| children(call).into_iter().find(|child| child.kind() == "arguments"));
        let values = list.map(children).unwrap_or_default().into_iter();
        values
            .filter(|argument| argument.kind() == "argument")
            .filter_map(|argument| argument.named_child(argument.named_child_count().checked_sub(1)?))
            .collect()
    }

    pub fn add_symbol(&mut self, name: String, kind: SymbolKind, node: Node) -> usize {
        self.symbols.push(Symbol {
            name,
            kind,
            line: node.start_position().row,
        });
        self.symbols.len() - 1
    }

    fn add(&mut self, expression: Expr) -> ExprId {
        self.php.expressions.push(expression);
        self.php.expressions.len() - 1
    }

    pub fn visit_children(&mut self, node: Node<'a>) {
        for child in children(node) {
            self.visit(child);
        }
    }

    fn visit_nested(&mut self, node: Node<'a>) {
        self.depth += 1;
        self.visit_children(node);
        self.depth -= 1;
    }

    pub fn visit(&mut self, node: Node<'a>) {
        match node.kind() {
            "namespace_definition" => {
                self.names.namespace = self.field_text(node, "name").to_string();
                if let Some(body) = node.child_by_field_name("body") {
                    self.visit_children(body);
                }
            }
            "namespace_use_declaration" => self.read_use(node),
            "class_declaration" | "interface_declaration" | "trait_declaration" | "enum_declaration" => {
                let name = self.names.in_namespace(self.field_text(node, "name"));
                let short = self.field_text(node, "name").to_string();
                self.declare_class(node, name, short);
            }
            "function_definition" => self.visit_function(node),
            "anonymous_function" | "arrow_function" => {
                let is_list_item = node
                    .parent()
                    .is_some_and(|parent| parent.kind() == "array_element_initializer");
                self.visit_closure(node, is_list_item.then_some(EXTERNAL));
            }
            "comment" => self.read_variable_note(node),
            "assignment_expression" | "reference_assignment_expression" => self.visit_assignment(node),
            "foreach_statement" => self.visit_foreach(node),
            "catch_clause" => self.visit_catch(node),
            "return_statement" => {
                self.visit_children(node);
                if let Some(value) = node.named_child(0) {
                    let value = self.expression(value);
                    self.returned.push(value);
                }
            }
            "if_statement"
            | "while_statement"
            | "for_statement"
            | "do_statement"
            | "switch_statement"
            | "try_statement"
            | "match_expression"
            | "conditional_expression" => self.visit_nested(node),
            "member_call_expression" | "nullsafe_member_call_expression" => {
                if !self.visit_route(node) {
                    self.visit_method_call(node);
                }
            }
            "scoped_call_expression" => {
                if !self.visit_route(node) && !self.visit_console_command(node) {
                    self.visit_static_call(node);
                }
            }
            "function_call_expression" => self.visit_function_call(node),
            "object_creation_expression" => self.visit_new(node),
            "array_creation_expression" => {
                self.visit_children(node);
                self.visit_callable_pair(node);
            }
            "include_expression" | "include_once_expression" | "require_expression" | "require_once_expression" => {
                self.include_routes(node);
                self.visit_children(node);
            }
            _ => self.visit_children(node),
        }
    }

    fn read_use(&mut self, node: Node<'a>) {
        let prefix = children(node)
            .iter()
            .find(|child| child.kind() == "namespace_name")
            .map(|name| self.text(*name).trim_start_matches('\\').to_string());
        let is_function = |node: Node| {
            let mut cursor = node.walk();
            let found = node.children(&mut cursor).any(|child| child.kind() == "function");
            found
        };
        let group_is_function = is_function(node);
        let body = node.child_by_field_name("body").unwrap_or(node);
        for clause in children(body) {
            if clause.kind() != "namespace_use_clause" {
                continue;
            }
            let Some(name) = clause.named_child(0) else { continue };
            let name = self.text(name).trim_start_matches('\\');
            let full = prefix
                .as_ref()
                .map_or_else(|| name.to_string(), |prefix| format!("{prefix}\\{name}"));
            let alias = match self.field_text(clause, "alias") {
                "" => last_segment(name).to_string(),
                alias => alias.to_string(),
            };
            if group_is_function || is_function(clause) {
                self.names.functions.insert(alias, full);
            } else {
                self.names.classes.insert(alias, full);
            }
        }
    }

    fn declare_class(&mut self, node: Node<'a>, name: String, short: String) -> usize {
        let kind = match node.kind() {
            "interface_declaration" => ClassKind::Interface,
            "trait_declaration" => ClassKind::Trait,
            "enum_declaration" => ClassKind::Enum,
            _ if children(node).iter().any(|child| child.kind() == "abstract_modifier") => ClassKind::Abstract,
            _ => ClassKind::Class,
        };
        let symbol = self.add_symbol(short.clone(), SymbolKind::Class, node);
        let index = self.php.classes.len();
        self.php.classes.push(Class {
            name,
            kind,
            symbol,
            parents: Vec::new(),
            interfaces: Vec::new(),
            traits: Vec::new(),
            methods: HashMap::new(),
            properties: HashMap::new(),
            label: None,
        });
        let outer_class = self.class.replace(index);
        let outer_symbol = std::mem::replace(&mut self.current, symbol);
        let mut body = node.child_by_field_name("body");
        for child in children(node) {
            let listed = |this: &Self| -> Vec<String> {
                children(child)
                    .into_iter()
                    .map(|name| this.names.class(this.text(name)))
                    .collect()
            };
            match child.kind() {
                "base_clause" => {
                    let names = listed(self);
                    self.php.classes[index].parents = names;
                }
                "class_interface_clause" => {
                    let names = listed(self);
                    self.php.classes[index].interfaces = names;
                }
                "attribute_list" => self.read_attributes(child, index),
                "declaration_list" | "enum_declaration_list" => body = Some(child),
                _ => {}
            }
        }
        let members = body.map(children).unwrap_or_default();
        for member in &members {
            match member.kind() {
                "use_declaration" => {
                    let traits: Vec<_> = children(*member)
                        .into_iter()
                        .filter(|name| matches!(name.kind(), "name" | "qualified_name"))
                        .map(|name| self.names.class(self.text(name)))
                        .collect();
                    self.php.classes[index].traits.extend(traits);
                }
                "property_declaration" => self.declare_property(*member, index),
                "method_declaration" => self.declare_method(*member, index, &short),
                _ => {}
            }
        }
        for member in members {
            if member.kind() == "method_declaration" {
                self.visit_method(member, index);
            }
        }
        self.class = outer_class;
        self.current = outer_symbol;
        index
    }

    fn read_attributes(&mut self, list: Node<'a>, class: usize) {
        for attribute in children(list).into_iter().flat_map(children) {
            let name = attribute.named_child(0).map_or("", |name| self.text(name));
            if last_segment(name) != "AsCommand" {
                continue;
            }
            let label = attribute
                .child_by_field_name("parameters")
                .and_then(|parameters| parameters.named_child(0))
                .and_then(|argument| self.string(argument));
            self.php.classes[class].label = label;
        }
    }

    fn declare_property(&mut self, node: Node<'a>, class: usize) {
        let declared = node
            .child_by_field_name("type")
            .map_or(TypeDecl::Unknown, |kind| self.names.declared(self.text(kind)));
        let documented = self.names.documented(previous_comment(node, self.source), "@var", None);
        let declared = prefer_documented(declared, documented);
        for element in children(node) {
            if element.kind() != "property_element" {
                continue;
            }
            let name = self.field_text(element, "name").trim_start_matches('$').to_string();
            if let Some(value) = element.child_by_field_name("default_value") {
                if matches!(name.as_str(), "signature" | "name") && self.php.classes[class].label.is_none() {
                    self.php.classes[class].label = self
                        .string(value)
                        .and_then(|text| text.split_whitespace().next().map(String::from));
                }
                self.read_provider_property(&name, value);
            }
            let declared = Some(declared.clone()).filter(|declared| *declared != TypeDecl::Unknown);
            let properties = &mut self.php.classes[class].properties;
            properties.insert(
                name,
                Property {
                    declared,
                    assigned: None,
                },
            );
        }
    }

    fn parameters(&self, node: Node<'a>, comment: &str) -> Vec<(Node<'a>, String, TypeDecl)> {
        let list = node.child_by_field_name("parameters").map(children).unwrap_or_default();
        list.into_iter()
            .filter(|parameter| parameter.kind() != "comment")
            .map(|parameter| {
                let name = self
                    .field_text(parameter, "name")
                    .trim_start_matches(['&', '$'])
                    .to_string();
                let declared = parameter
                    .child_by_field_name("type")
                    .map_or(TypeDecl::Unknown, |kind| self.names.declared(self.text(kind)));
                let documented = self.names.documented(comment, "@param", Some(&name));
                let mut declared = prefer_documented(declared, documented);
                if parameter.kind() == "variadic_parameter" {
                    declared = TypeDecl::List(Box::new(declared));
                }
                (parameter, name, declared)
            })
            .collect()
    }

    fn declare_method(&mut self, node: Node<'a>, class: usize, short: &str) {
        let name = self.field_text(node, "name");
        let comment = previous_comment(node, self.source);
        let symbol = self.add_symbol(format!("{short}::{name}"), SymbolKind::Method, node);
        let parameters = self.parameters(node, comment);
        if name == "__construct" {
            for (parameter, name, declared) in &parameters {
                if parameter.kind() == "property_promotion_parameter" {
                    self.php.classes[class].properties.insert(
                        name.clone(),
                        Property {
                            declared: Some(declared.clone()),
                            assigned: None,
                        },
                    );
                }
            }
        }
        let returns = self.return_type(node, comment);
        self.php.classes[class].methods.insert(
            name.to_ascii_lowercase(),
            Method {
                symbol,
                has_body: node.child_by_field_name("body").is_some(),
                first_parameter: parameters.into_iter().next().map(|(_, _, declared)| declared),
                returns,
                returned: Vec::new(),
            },
        );
    }

    fn return_type(&self, node: Node<'a>, comment: &str) -> TypeDecl {
        let declared = node
            .child_by_field_name("return_type")
            .map_or(TypeDecl::Unknown, |kind| self.names.declared(self.text(kind)));
        prefer_documented(declared, self.names.documented(comment, "@return", None))
    }

    fn visit_method(&mut self, node: Node<'a>, class: usize) {
        let key = self.field_text(node, "name").to_ascii_lowercase();
        let symbol = self.php.classes[class].methods[&key].symbol;
        let returned = self.visit_body(node, symbol);
        if let Some(method) = self.php.classes[class].methods.get_mut(&key) {
            method.returned = returned;
        }
    }

    fn visit_function(&mut self, node: Node<'a>) {
        let name = self.field_text(node, "name").to_string();
        let symbol = self.add_symbol(name.clone(), SymbolKind::Function, node);
        let outer_class = self.class.take();
        let returned = self.visit_body(node, symbol);
        self.class = outer_class;
        let returns = self.return_type(node, previous_comment(node, self.source));
        let class = self.php.classes.len();
        let full = self.names.in_namespace(&name);
        self.php.classes.push(Class {
            name: format!("function {full}"),
            kind: ClassKind::Class,
            symbol,
            parents: Vec::new(),
            interfaces: Vec::new(),
            traits: Vec::new(),
            methods: HashMap::from([(
                "__invoke".to_string(),
                Method {
                    symbol,
                    has_body: true,
                    first_parameter: None,
                    returns,
                    returned,
                },
            )]),
            properties: HashMap::new(),
            label: None,
        });
        self.php.functions.insert(full, class);
    }

    fn visit_body(&mut self, node: Node<'a>, symbol: usize) -> Vec<ExprId> {
        let outer_symbol = std::mem::replace(&mut self.current, symbol);
        let outer_variables = std::mem::take(&mut self.variables);
        let outer_returned = std::mem::take(&mut self.returned);
        let outer_depth = std::mem::replace(&mut self.depth, 0);
        self.bind_parameters(node, None);
        if let Some(body) = node.child_by_field_name("body") {
            self.visit_children(body);
        }
        self.current = outer_symbol;
        self.variables = outer_variables;
        self.depth = outer_depth;
        std::mem::replace(&mut self.returned, outer_returned)
    }

    fn bind_parameters(&mut self, node: Node<'a>, hint: Option<ExprId>) {
        let comment = previous_comment(node, self.source);
        for (index, (_, name, declared)) in self.parameters(node, comment).into_iter().enumerate() {
            let value = match (declared, hint) {
                (TypeDecl::Unknown, Some(hint)) if index == 0 => hint,
                (declared, _) => self.add(Expr::Typed(declared, self.class)),
            };
            self.variables.insert(name, value);
        }
    }

    pub fn visit_closure(&mut self, node: Node<'a>, hint: Option<ExprId>) {
        let outer_variables = self.variables.clone();
        let outer_returned = std::mem::take(&mut self.returned);
        let outer_depth = std::mem::replace(&mut self.depth, 0);
        self.bind_parameters(node, hint);
        if let Some(body) = node.child_by_field_name("body") {
            if node.kind() == "arrow_function" {
                self.visit(body);
                let value = self.expression(body);
                self.returned.push(value);
            } else {
                self.visit_children(body);
            }
        }
        self.variables = outer_variables;
        self.depth = outer_depth;
        let returned = std::mem::replace(&mut self.returned, outer_returned);
        let returned = (!returned.is_empty()).then(|| self.add(Expr::Union(returned)));
        let closure = self.add(Expr::Closure(returned));
        self.typed.insert(node.id(), closure);
    }

    fn read_variable_note(&mut self, node: Node<'a>) {
        let comment = self.text(node);
        for line in comment.lines().filter(|line| line.contains("@var")) {
            let Some(name) = line
                .split_whitespace()
                .find_map(|word| word.strip_prefix('$'))
                .map(|name| name.trim_end_matches("*/"))
            else {
                continue;
            };
            if let Some(declared) = self.names.documented(line, "@var", Some(name)) {
                let value = self.add(Expr::Typed(declared, self.class));
                self.variables.insert(name.to_string(), value);
            }
        }
    }

    fn assign(&mut self, name: &str, value: ExprId) {
        let value = match self.variables.get(name) {
            Some(&previous) if self.depth > 0 => self.add(Expr::Union(vec![previous, value])),
            _ => value,
        };
        self.variables.insert(name.to_string(), value);
    }

    fn visit_assignment(&mut self, node: Node<'a>) {
        let (Some(left), Some(right)) = (node.child_by_field_name("left"), node.child_by_field_name("right")) else {
            return self.visit_children(node);
        };
        self.visit(right);
        let value = self.expression(right);
        match left.kind() {
            "variable_name" => {
                let name = self.text(left).trim_start_matches('$');
                let comment = node.parent().map_or("", |parent| previous_comment(parent, self.source));
                let documented = self.names.documented(comment, "@var", Some(name));
                let value = match documented {
                    Some(declared) => self.add(Expr::Typed(declared, self.class)),
                    None => value,
                };
                self.assign(name, value);
            }
            "member_access_expression" if self.field_text(left, "object") == "$this" => {
                let name = self.field_text(left, "name").to_string();
                if let Some(class) = self.class {
                    let property = self.php.classes[class].properties.entry(name).or_default();
                    property.assigned.get_or_insert(value);
                }
            }
            "list_literal" | "array_creation_expression" => {
                let element = self.add(Expr::ElementOf(value));
                self.assign_pattern(left, element);
            }
            _ => self.visit(left),
        }
    }

    fn assign_pattern(&mut self, node: Node<'a>, value: ExprId) {
        for child in children(node) {
            match child.kind() {
                "variable_name" => self.assign(self.text(child).trim_start_matches('$'), value),
                "array_element_initializer" | "by_ref" | "pair" | "list_literal" => self.assign_pattern(child, value),
                _ => {}
            }
        }
    }

    fn visit_foreach(&mut self, node: Node<'a>) {
        let parts = children(node);
        let Some(subject) = parts.first().copied() else { return };
        self.visit(subject);
        let subject = self.expression(subject);
        let element = self.add(Expr::ElementOf(subject));
        if let Some(target) = parts.get(1).copied() {
            let value = if target.kind() == "pair" {
                target.named_child(1).unwrap_or(target)
            } else {
                target
            };
            if value.kind() == "variable_name" {
                let name = self.text(value).trim_start_matches('$').to_string();
                self.variables.insert(name, element);
            } else {
                let inner = self.add(Expr::ElementOf(element));
                self.assign_pattern(value, inner);
            }
        }
        self.depth += 1;
        for part in parts.into_iter().skip(2) {
            self.visit(part);
        }
        self.depth -= 1;
    }

    fn visit_catch(&mut self, node: Node<'a>) {
        let declared = self.names.declared(self.field_text(node, "type"));
        let name = self.field_text(node, "name").trim_start_matches('$').to_string();
        let value = self.add(Expr::Typed(declared, self.class));
        self.variables.insert(name, value);
        if let Some(body) = node.child_by_field_name("body") {
            self.visit_children(body);
        }
    }

    pub fn visit_arguments(&mut self, call: Node<'a>, receiver: Option<ExprId>) {
        let name = self.field_text(call, "name").to_string();
        let arguments = self.arguments(call);
        for (index, argument) in arguments.iter().enumerate() {
            if !matches!(argument.kind(), "anonymous_function" | "arrow_function") {
                self.visit(*argument);
                continue;
            }
            let hint = match receiver {
                Some(receiver) => Some(self.add(Expr::PassedBy(receiver, name.clone()))),
                None => arguments
                    .get(if index == 0 { 1 } else { 0 })
                    .filter(|other| other.kind() != argument.kind())
                    .map(|other| self.expression(*other))
                    .map(|list| self.add(Expr::ElementOf(list))),
            };
            self.visit_closure(*argument, hint);
        }
    }

    fn visit_method_call(&mut self, node: Node<'a>) {
        let (Some(object), Some(name)) = (node.child_by_field_name("object"), node.child_by_field_name("name")) else {
            return;
        };
        self.visit(object);
        let receiver = self.expression(object);
        self.visit_arguments(node, Some(receiver));
        self.read_service_call(node);
        if name.kind() == "name" {
            let method = self.text(name).to_string();
            self.record(node, name, Callee::Method(receiver, method.clone()), &method);
        } else {
            self.visit(name);
        }
    }

    fn visit_static_call(&mut self, node: Node<'a>) {
        let (Some(scope), Some(name)) = (node.child_by_field_name("scope"), node.child_by_field_name("name")) else {
            return;
        };
        let class = self.class_ref(scope);
        let receiver = self.add(Expr::New(class.clone(), self.class));
        self.visit_arguments(node, Some(receiver));
        self.read_service_call(node);
        if name.kind() == "name" {
            let method = self.text(name).to_string();
            self.record(node, name, Callee::Static(class, method.clone()), &method);
        }
    }

    fn visit_function_call(&mut self, node: Node<'a>) {
        let Some(function) = node.child_by_field_name("function") else {
            return;
        };
        self.visit_arguments(node, None);
        if matches!(function.kind(), "name" | "qualified_name") {
            let name = self.text(function).to_string();
            let callee = Callee::Function(self.names.function(&name));
            self.record(node, function, callee, last_segment(&name));
        } else {
            self.visit(function);
            let target = self.expression(function);
            self.record(node, function, Callee::Invoke(target), "__invoke");
        }
    }

    fn visit_new(&mut self, node: Node<'a>) {
        let Some(class) = node.named_child(0) else { return };
        self.visit_arguments(node, None);
        if class.kind() == "anonymous_class" {
            let name = format!("class@anonymous:{}", node.start_position().row + 1);
            let short = "class@anonymous".to_string();
            for child in children(class).into_iter().filter(|child| child.kind() == "arguments") {
                self.visit(child);
            }
            let outer_variables = self.variables.clone();
            let index = self.declare_class(class, name, short);
            self.variables = outer_variables;
            let value = self.add(Expr::This(Some(index)));
            self.typed.insert(node.id(), value);
            return;
        }
        let reference = self.class_ref(class);
        self.record(node, class, Callee::New(reference), "new");
    }

    fn visit_callable_pair(&mut self, node: Node<'a>) {
        let items = children(node);
        let [first, second] = items[..] else { return };
        let (Some(object), Some(method)) = (first.named_child(0), second.named_child(0)) else {
            return;
        };
        if first.named_child_count() != 1 || second.named_child_count() != 1 {
            return;
        }
        let Some(method) = self.string(method) else { return };
        let callee = match self.class_name(object) {
            Some(class) => Callee::Static(ClassRef::Named(class), method),
            None if self.text(object) == "$this" => Callee::Method(self.expression(object), method),
            None => return,
        };
        self.push_call(node, callee, CallKind::Reference, Vec::new());
    }

    fn record(&mut self, call: Node<'a>, place: Node<'a>, callee: Callee, name: &str) {
        let arguments = if DISPATCHERS.contains(&name) {
            self.arguments(call)
                .into_iter()
                .map(|argument| self.expression(argument))
                .collect()
        } else {
            Vec::new()
        };
        let kind = if matches!(callee, Callee::New(_)) {
            CallKind::New
        } else {
            CallKind::Call
        };
        self.push_call(place, callee, kind, arguments);
    }

    pub fn push_call(&mut self, place: Node<'a>, callee: Callee, kind: CallKind, arguments: Vec<ExprId>) {
        let start = self.source[..place.start_byte()]
            .rfind('\n')
            .map_or(0, |index| index + 1);
        let line = self.source[start..].lines().next().unwrap_or_default();
        self.php.calls.push(PhpCall {
            symbol: self.current,
            class: self.class,
            callee,
            kind,
            arguments,
            line: place.start_position().row,
            text: line.trim().chars().take(MAX_TEXT).collect(),
        });
    }

    fn class_ref(&mut self, node: Node<'a>) -> ClassRef {
        match node.kind() {
            "name" | "qualified_name" => match self.text(node) {
                "self" | "static" => ClassRef::Own,
                "parent" => ClassRef::Parent,
                name => ClassRef::Named(self.names.class(name)),
            },
            "relative_scope" if self.text(node) == "parent" => ClassRef::Parent,
            "relative_scope" => ClassRef::Own,
            _ => ClassRef::Dynamic(self.expression(node)),
        }
    }

    fn first_argument(&mut self, call: Node<'a>) -> Option<ExprId> {
        let argument = *self.arguments(call).first()?;
        let is_useful = self.class_name(argument).is_some()
            || matches!(
                argument.kind(),
                "anonymous_function" | "arrow_function" | "variable_name"
            );
        is_useful.then(|| self.expression(argument))
    }

    pub fn expression(&mut self, node: Node<'a>) -> ExprId {
        if let Some(&known) = self.typed.get(&node.id()) {
            return known;
        }
        let value = self.read_expression(node);
        self.typed.insert(node.id(), value);
        value
    }

    fn read_expression(&mut self, node: Node<'a>) -> ExprId {
        if let Some(class) = self.class_name(node).filter(|_| node.kind() != "string") {
            return self.add(Expr::ClassName(class));
        }
        match node.kind() {
            "variable_name" => match self.text(node) {
                "$this" => self.add(Expr::This(self.class)),
                name => self
                    .variables
                    .get(name.trim_start_matches('$'))
                    .copied()
                    .unwrap_or(UNKNOWN),
            },
            "member_access_expression" | "nullsafe_member_access_expression" => {
                let Some(object) = node.child_by_field_name("object") else {
                    return UNKNOWN;
                };
                let object = self.expression(object);
                let name = self.field_text(node, "name").to_string();
                self.add(Expr::Property(object, name))
            }
            "scoped_property_access_expression" => {
                let Some(scope) = node.child_by_field_name("scope") else {
                    return UNKNOWN;
                };
                let class = self.class_ref(scope);
                let name = self.field_text(node, "name").trim_start_matches('$').to_string();
                self.add(Expr::StaticProperty(class, self.class, name))
            }
            "member_call_expression" | "nullsafe_member_call_expression" => {
                let Some(object) = node.child_by_field_name("object") else {
                    return UNKNOWN;
                };
                let name = self.field_text(node, "name").to_string();
                if let Some(made) = self.made_class(node, &name) {
                    return made;
                }
                let object = self.expression(object);
                let first = self.first_argument(node);
                self.add(Expr::Call(object, name, first))
            }
            "scoped_call_expression" => {
                let Some(scope) = node.child_by_field_name("scope") else {
                    return UNKNOWN;
                };
                let name = self.field_text(node, "name").to_string();
                if let Some(made) = self.made_class(node, &name) {
                    return made;
                }
                let class = self.class_ref(scope);
                let first = self.first_argument(node);
                self.add(Expr::StaticCall(class, self.class, name, first))
            }
            "function_call_expression" => {
                let Some(function) = node.child_by_field_name("function") else {
                    return UNKNOWN;
                };
                if !matches!(function.kind(), "name" | "qualified_name") {
                    let target = self.expression(function);
                    return self.add(Expr::Invoke(target));
                }
                let name = self.text(function).to_string();
                if let Some(made) = self.made_class(node, &name) {
                    return made;
                }
                self.function_result(node, &name)
            }
            "object_creation_expression" => {
                let Some(class) = node.named_child(0) else {
                    return UNKNOWN;
                };
                let class = self.class_ref(class);
                self.add(Expr::New(class, self.class))
            }
            "clone_expression" | "parenthesized_expression" | "error_suppression_expression" | "by_ref" => {
                node.named_child(0).map_or(UNKNOWN, |inner| self.expression(inner))
            }
            "assignment_expression" => node
                .child_by_field_name("right")
                .map_or(UNKNOWN, |right| self.expression(right)),
            "conditional_expression" => {
                let branches = ["body", "alternative"]
                    .iter()
                    .filter_map(|field| node.child_by_field_name(field))
                    .chain(
                        node.child_by_field_name("condition")
                            .filter(|_| node.child_by_field_name("body").is_none()),
                    )
                    .collect();
                self.union(branches)
            }
            "binary_expression" if self.source[node.byte_range()].contains("??") => {
                let sides = ["left", "right"]
                    .iter()
                    .filter_map(|field| node.child_by_field_name(field))
                    .collect();
                self.union(sides)
            }
            "match_expression" => {
                let arms = node.child_by_field_name("body").map(children).unwrap_or_default();
                let results = arms
                    .iter()
                    .filter_map(|arm| arm.child_by_field_name("return_expression"))
                    .collect();
                self.union(results)
            }
            "array_creation_expression" => {
                let values: Vec<_> = children(node)
                    .into_iter()
                    .filter_map(|item| item.named_child(item.named_child_count().checked_sub(1)?))
                    .collect();
                let values = values.into_iter().map(|value| self.expression(value)).collect();
                self.add(Expr::List(values))
            }
            "subscript_expression" => {
                let list = node.named_child(0).map_or(UNKNOWN, |list| self.expression(list));
                self.add(Expr::ElementOf(list))
            }
            "anonymous_function" | "arrow_function" => self.add(Expr::Closure(None)),
            "class_constant_access_expression" => {
                let Some(class) = node.named_child(0) else {
                    return EXTERNAL;
                };
                let class = self.class_ref(class);
                self.add(Expr::Constant(class, self.class))
            }
            "throw_expression"
            | "null"
            | "string"
            | "encapsed_string"
            | "integer"
            | "float"
            | "boolean"
            | "cast_expression"
            | "unary_op_expression"
            | "binary_expression"
            | "heredoc" => EXTERNAL,
            _ => UNKNOWN,
        }
    }

    fn union(&mut self, nodes: Vec<Node<'a>>) -> ExprId {
        let values = nodes.into_iter().map(|node| self.expression(node)).collect();
        self.add(Expr::Union(values))
    }

    fn made_class(&mut self, call: Node<'a>, name: &str) -> Option<ExprId> {
        if !CONTAINER_MAKERS.contains(&name) {
            return None;
        }
        let class = self.class_name(*self.arguments(call).first()?)?;
        Some(self.add(Expr::Typed(TypeDecl::Class(class), self.class)))
    }

    fn function_result(&mut self, node: Node<'a>, name: &str) -> ExprId {
        let position = match name {
            "tap" | "array_filter" | "array_values" | "array_reverse" | "array_slice" | "array_unique"
            | "array_merge" | "collect" | "iterator_to_array" => Some(0),
            _ => None,
        };
        let arguments = self.arguments(node);
        if let Some(argument) = position.and_then(|position| arguments.get(position)) {
            return self.expression(*argument);
        }
        let element = matches!(
            name,
            "end" | "reset" | "current" | "array_pop" | "array_shift" | "head" | "last" | "next"
        );
        if let Some(argument) = arguments.first().filter(|_| element) {
            let list = self.expression(*argument);
            return self.add(Expr::ElementOf(list));
        }
        if let Some(argument) = arguments.first().filter(|_| name == "array_map") {
            let callback = self.expression(*argument);
            let value = self.add(Expr::Invoke(callback));
            return self.add(Expr::List(vec![value]));
        }
        let full = self.names.function(name);
        self.add(Expr::Function(full))
    }
}
