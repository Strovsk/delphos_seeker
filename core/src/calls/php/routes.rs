use tree_sitter::Node;

use super::extract::{children, Extractor};
use super::names::last_segment;
use super::{Action, Route};
use crate::calls::SymbolKind;

const VERBS: [&str; 8] = ["get", "post", "put", "patch", "delete", "options", "any", "match"];
const RESOURCE_ACTIONS: [(&str, &str, &str, bool); 7] = [
    ("index", "GET", "", true),
    ("create", "GET", "/create", false),
    ("store", "POST", "", true),
    ("show", "GET", "/{id}", true),
    ("edit", "GET", "/{id}/edit", false),
    ("update", "PUT", "/{id}", true),
    ("destroy", "DELETE", "/{id}", true),
];

#[derive(Default, Clone)]
pub struct Group {
    prefix: String,
    namespace: Option<String>,
    controller: Option<String>,
}

struct Step<'a> {
    name: &'a str,
    call: Node<'a>,
    arguments: Vec<Node<'a>>,
}

pub fn join(prefix: &str, path: &str) -> String {
    let parts: Vec<_> = [prefix, path]
        .into_iter()
        .map(|part| part.trim_matches('/'))
        .filter(|part| !part.is_empty())
        .collect();
    parts.join("/")
}

impl<'a> Extractor<'a> {
    pub fn visit_route(&mut self, node: Node<'a>) -> bool {
        let Some(steps) = self.route_steps(node) else {
            return false;
        };
        let mut group = self.groups.last().cloned().unwrap_or_default();
        let verbs = VERBS.iter().chain(&["resource", "apiResource", "ApiResource", "group"]);
        let last = steps
            .iter()
            .position(|step| verbs.clone().any(|verb| *verb == step.name));
        for step in &steps[..last.unwrap_or(steps.len())] {
            self.read_group_step(step, &mut group);
        }
        let Some(position) = last else {
            for step in &steps {
                self.visit_arguments(step.call, None);
            }
            return true;
        };
        let step = &steps[position];
        match step.name {
            "group" => self.visit_group(step, group),
            "resource" | "apiResource" | "ApiResource" => self.read_resource(step, &steps[position + 1..], &group),
            _ => {
                for later in &steps[position + 1..] {
                    if later.name == "prefix" {
                        self.read_group_step(later, &mut group);
                    }
                }
                self.read_verb(step, &group);
            }
        }
        true
    }

    fn route_steps(&self, node: Node<'a>) -> Option<Vec<Step<'a>>> {
        let mut steps = Vec::new();
        let mut call = node;
        loop {
            steps.push(Step {
                name: self.text(call.child_by_field_name("name")?),
                call,
                arguments: self.arguments(call),
            });
            if call.kind() == "scoped_call_expression" {
                let scope = self.text(call.child_by_field_name("scope")?);
                let is_console = last_segment(scope) == "Artisan" && steps.last()?.name == "command";
                if is_console || last_segment(scope) != "Route" {
                    return None;
                }
                break;
            }
            let object = call.child_by_field_name("object")?;
            match object.kind() {
                "member_call_expression" | "scoped_call_expression" => call = object,
                "variable_name" if self.text(object) == "$router" => break,
                _ => return None,
            }
        }
        steps.reverse();
        Some(steps)
    }

    fn read_group_step(&self, step: &Step<'a>, group: &mut Group) {
        let Some(argument) = step.arguments.first() else { return };
        match step.name {
            "prefix" => group.prefix = join(&group.prefix, &self.string(*argument).unwrap_or_default()),
            "controller" => group.controller = self.class_name(*argument),
            "namespace" => self.enter_namespace(self.string(*argument), group),
            _ => {}
        }
    }

    fn enter_namespace(&self, namespace: Option<String>, group: &mut Group) {
        if let Some(namespace) = namespace.filter(|namespace| !namespace.is_empty()) {
            let namespace = namespace.replace("\\\\", "\\");
            group.namespace = Some(match &group.namespace {
                Some(outer) => format!("{outer}\\{namespace}"),
                None => namespace,
            });
        }
    }

    fn visit_group(&mut self, step: &Step<'a>, mut group: Group) {
        for argument in &step.arguments {
            match argument.kind() {
                "array_creation_expression" => {
                    for item in children(*argument) {
                        let (Some(key), Some(value)) = (item.named_child(0), item.named_child(1)) else {
                            continue;
                        };
                        match self.string(key).as_deref() {
                            Some("prefix") => {
                                group.prefix = join(&group.prefix, &self.string(value).unwrap_or_default());
                            }
                            Some("namespace") => self.enter_namespace(self.string(value), &mut group),
                            Some("controller") => group.controller = self.class_name(value),
                            _ => {}
                        }
                    }
                }
                "anonymous_function" | "arrow_function" => {
                    self.groups.push(group.clone());
                    self.visit_closure(*argument, None);
                    self.groups.pop();
                }
                _ => self.add_route_file(*argument, &group.prefix),
            }
        }
    }

    pub fn include_routes(&mut self, node: Node<'a>) {
        let prefix = self.groups.last().map(|group| group.prefix.clone()).unwrap_or_default();
        self.add_route_file(node, &prefix);
    }

    fn add_route_file(&mut self, node: Node<'a>, prefix: &str) {
        let mut parts = Vec::new();
        let mut pending = vec![node];
        while let Some(node) = pending.pop() {
            if let Some(text) = self.string(node) {
                parts.push(text);
            } else {
                pending.extend(children(node).into_iter().rev());
            }
        }
        let path = parts.concat();
        let file = path
            .split('/')
            .filter(|part| !matches!(*part, "" | "." | ".."))
            .collect::<Vec<_>>()
            .join("/");
        if file.ends_with(".php") {
            self.php.route_files.push((prefix.to_string(), file));
        }
    }

    fn read_verb(&mut self, step: &Step<'a>, group: &Group) {
        let (verb, arguments) = if step.name == "match" {
            let Some((verbs, rest)) = step.arguments.split_first() else {
                return;
            };
            let verbs: Vec<_> = children(*verbs)
                .into_iter()
                .filter_map(|item| self.string(item.named_child(0)?))
                .map(|verb| verb.to_ascii_uppercase())
                .collect();
            (verbs.join("|"), rest)
        } else {
            (step.name.to_ascii_uppercase(), &step.arguments[..])
        };
        let (Some(path), Some(action)) = (arguments.first(), arguments.get(1)) else {
            return;
        };
        let path = join(&group.prefix, &self.string(*path).unwrap_or_default());
        let action = match action.kind() {
            "anonymous_function" | "arrow_function" => {
                let symbol = self.add_symbol(format!("route:{verb} /{path}"), SymbolKind::Route, *action);
                let outer = std::mem::replace(&mut self.current, symbol);
                self.visit_closure(*action, None);
                self.current = outer;
                Some(Action::Closure(symbol))
            }
            _ => self.action(*action, group),
        };
        if let Some(action) = action {
            self.php.routes.push(Route { verb, path, action });
        }
    }

    fn action(&self, node: Node<'a>, group: &Group) -> Option<Action> {
        if node.kind() == "array_creation_expression" {
            let items = children(node);
            if let Some(uses) = items
                .iter()
                .find(|item| item.named_child(0).and_then(|key| self.string(key)).as_deref() == Some("uses"))
            {
                return self.action(uses.named_child(1)?, group);
            }
            let class = self.class_name(items.first()?.named_child(0)?)?;
            let method = items
                .get(1)
                .and_then(|item| self.string(item.named_child(0)?))
                .unwrap_or_else(|| "__invoke".to_string());
            return Some(Action::Method { class, method });
        }
        if let Some(class) = self.class_name(node).filter(|_| node.kind() != "string") {
            return Some(Action::Method {
                class,
                method: "__invoke".to_string(),
            });
        }
        let text = self.string(node)?.replace("\\\\", "\\");
        if let Some(class) = group.controller.clone().filter(|_| !text.contains('@')) {
            return Some(Action::Method { class, method: text });
        }
        let (class, method) = text.split_once('@').unwrap_or((&text, "__invoke"));
        let class = match &group.namespace {
            Some(namespace) if !class.starts_with('\\') => format!("{namespace}\\{class}"),
            _ => class.trim_start_matches('\\').to_string(),
        };
        Some(Action::Method {
            class,
            method: method.to_string(),
        })
    }

    fn read_resource(&mut self, step: &Step<'a>, later: &[Step<'a>], group: &Group) {
        let (Some(path), Some(action)) = (step.arguments.first(), step.arguments.get(1)) else {
            return;
        };
        let path = join(
            &group.prefix,
            &self.string(*path).unwrap_or_default().replace('.', "/{id}/"),
        );
        let Some(Action::Method { class, .. }) = self.action(*action, group) else {
            return;
        };
        let mut only = self.resource_filter(later, "only");
        let mut except = self.resource_filter(later, "except");
        for item in step.arguments.get(2).map(|node| children(*node)).unwrap_or_default() {
            let (Some(key), Some(value)) = (item.named_child(0), item.named_child(1)) else {
                continue;
            };
            match self.string(key).as_deref() {
                Some("only") => only = Some(self.strings(value)),
                Some("except") => except = Some(self.strings(value)),
                _ => {}
            }
        }
        for (method, verb, suffix, in_api) in RESOURCE_ACTIONS {
            let is_listed = |list: &Vec<String>| list.iter().any(|item| item == method);
            let is_included = only.as_ref().is_none_or(is_listed) && !except.as_ref().is_some_and(is_listed);
            if is_included && (in_api || step.name == "resource") {
                self.php.routes.push(Route {
                    verb: verb.to_string(),
                    path: format!("{path}{suffix}"),
                    action: Action::Method {
                        class: class.clone(),
                        method: method.to_string(),
                    },
                });
            }
        }
    }

    fn resource_filter(&self, later: &[Step<'a>], name: &str) -> Option<Vec<String>> {
        let step = later.iter().find(|step| step.name == name)?;
        Some(
            step.arguments
                .iter()
                .flat_map(|argument| self.strings(*argument))
                .collect(),
        )
    }

    fn strings(&self, node: Node<'a>) -> Vec<String> {
        match self.string(node) {
            Some(text) => vec![text],
            None => children(node)
                .into_iter()
                .filter_map(|item| self.string(item.named_child(0)?))
                .collect(),
        }
    }

    pub fn visit_console_command(&mut self, node: Node<'a>) -> bool {
        let is_command = node
            .child_by_field_name("scope")
            .is_some_and(|scope| last_segment(self.text(scope)) == "Artisan")
            && node
                .child_by_field_name("name")
                .is_some_and(|name| self.text(name) == "command");
        let arguments = self.arguments(node);
        let [signature, action, ..] = arguments[..] else {
            return false;
        };
        let Some(signature) = self.string(signature).filter(|_| is_command) else {
            return false;
        };
        let label = signature.split_whitespace().next().unwrap_or_default().to_string();
        let symbol = self.add_symbol(format!("command:{label}"), SymbolKind::Route, action);
        let outer = std::mem::replace(&mut self.current, symbol);
        self.visit_closure(action, None);
        self.current = outer;
        self.php.commands.push((label, symbol));
        true
    }
}
