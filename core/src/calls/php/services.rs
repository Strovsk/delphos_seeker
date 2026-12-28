use tree_sitter::Node;

use super::extract::{children, Extractor};
use super::{Binding, Listener};

const BINDERS: [&str; 6] = ["bind", "bindIf", "singleton", "singletonIf", "scoped", "instance"];

impl<'a> Extractor<'a> {
    pub fn read_service_call(&mut self, call: Node<'a>) {
        let name = call.child_by_field_name("name").map_or("", |name| self.text(name));
        let arguments = self.arguments(call);
        match name {
            _ if BINDERS.contains(&name) && !arguments.is_empty() => self.read_binding(call, &arguments),
            "give" => self.read_contextual_binding(call, &arguments),
            "make" | "makeWith" => self.read_named_arguments(&arguments),
            "listen" => {
                if let (Some(event), Some(listener)) = (
                    arguments.first().and_then(|event| self.class_name(*event)),
                    arguments.get(1),
                ) {
                    self.read_listener(&event, *listener);
                }
            }
            _ => {}
        }
    }

    fn is_only_for_tests(&self, call: Node<'a>) -> bool {
        let mut inner = call;
        while let Some(outer) = inner.parent() {
            let is_guarded = outer.kind() == "if_statement" && outer.child_by_field_name("body") == Some(inner);
            let condition = outer.child_by_field_name("condition").filter(|_| is_guarded);
            if condition.is_some_and(|condition| {
                let text = self.text(condition);
                !text.contains('!') && (text.contains("testing") || text.contains("runningUnitTests"))
            }) {
                return true;
            }
            inner = outer;
        }
        false
    }

    fn read_binding(&mut self, call: Node<'a>, arguments: &[Node<'a>]) {
        if self.is_only_for_tests(call) {
            return;
        }
        let Some(contract) = self.class_name(arguments[0]) else {
            if arguments[0].kind() == "variable_name" {
                self.read_binding_pairs(call);
            }
            return;
        };
        let concrete = match arguments.get(1) {
            Some(argument) => self.concrete(*argument),
            None => Some(contract.clone()),
        };
        self.bind(Vec::new(), contract, concrete);
    }

    fn bind(&mut self, consumers: Vec<String>, contract: String, concrete: Option<String>) {
        if let Some(concrete) = concrete.filter(|concrete| *concrete != contract) {
            self.php.bindings.push(Binding {
                consumers,
                contract,
                concrete,
            });
        }
    }

    fn read_binding_pairs(&mut self, call: Node<'a>) {
        let mut scope = call;
        while let Some(parent) = scope.parent() {
            scope = parent;
            if scope.kind() == "method_declaration" {
                break;
            }
        }
        let mut pending = vec![scope];
        while let Some(node) = pending.pop() {
            if node.kind() == "array_creation_expression" {
                self.read_pairs(node);
            }
            pending.extend(children(node));
        }
    }

    fn read_pairs(&mut self, array: Node<'a>) {
        let items = children(array);
        for item in &items {
            if let (Some(contract), Some(concrete)) = (item.named_child(0), item.named_child(1)) {
                if let Some(contract) = self.class_name(contract) {
                    let concrete = self.concrete(concrete);
                    self.bind(Vec::new(), contract, concrete);
                }
            }
        }
        if let [contract, concrete] = items[..] {
            let single = |item: Node<'a>| item.named_child(0).filter(|_| item.named_child_count() == 1);
            let (contract, concrete) = (single(contract), single(concrete));
            if let (Some(contract), Some(concrete)) = (
                contract.and_then(|node| self.class_name(node)),
                concrete.and_then(|node| self.class_name(node)),
            ) {
                self.bind(Vec::new(), contract, Some(concrete));
            }
        }
    }

    fn read_contextual_binding(&mut self, give: Node<'a>, arguments: &[Node<'a>]) {
        let Some(needs) = give.child_by_field_name("object") else {
            return;
        };
        let Some(when) = needs.child_by_field_name("object") else {
            return;
        };
        let (Some(contract), Some(consumer), Some(concrete)) = (
            self.arguments(needs).first().copied(),
            self.arguments(when).first().copied(),
            arguments.first().and_then(|argument| self.concrete(*argument)),
        ) else {
            return;
        };
        let consumers = match self.class_name(consumer) {
            Some(consumer) => vec![consumer],
            None => children(consumer)
                .into_iter()
                .filter_map(|item| self.class_name(item.named_child(0)?))
                .collect(),
        };
        match self.class_name(contract) {
            Some(contract) => self.php.bindings.push(Binding {
                consumers,
                contract,
                concrete,
            }),
            None => {
                let parameter = self.string(contract).unwrap_or_default();
                self.php.arguments.push(Binding {
                    consumers,
                    contract: parameter.trim_start_matches('$').to_string(),
                    concrete,
                });
            }
        }
    }

    fn read_named_arguments(&mut self, arguments: &[Node<'a>]) {
        let [class, values, ..] = arguments else { return };
        let Some(class) = self.class_name(*class) else { return };
        for item in children(*values) {
            let (Some(name), Some(value)) = (item.named_child(0), item.named_child(1)) else {
                continue;
            };
            if let (Some(parameter), Some(concrete)) = (self.string(name), self.concrete(value)) {
                self.php.arguments.push(Binding {
                    consumers: vec![class.clone()],
                    contract: parameter,
                    concrete,
                });
            }
        }
    }

    fn concrete(&self, node: Node<'a>) -> Option<String> {
        if let Some(class) = self.class_name(node) {
            return Some(class);
        }
        match node.kind() {
            "arrow_function" => self.concrete(node.child_by_field_name("body")?),
            "anonymous_function" => {
                let mut pending = vec![node.child_by_field_name("body")?];
                let mut returned = None;
                while let Some(node) = pending.pop() {
                    if node.kind() == "return_statement" {
                        returned = returned.or(node.named_child(0).and_then(|value| self.concrete(value)));
                    } else if !matches!(node.kind(), "anonymous_function" | "arrow_function") {
                        pending.extend(children(node));
                    }
                }
                returned
            }
            "object_creation_expression" => {
                let class = node.named_child(0)?;
                matches!(class.kind(), "name" | "qualified_name").then(|| self.names.class(self.text(class)))
            }
            "function_call_expression" | "member_call_expression" | "scoped_call_expression" => {
                self.class_name(*self.arguments(node).first()?)
            }
            _ => None,
        }
    }

    pub fn read_provider_property(&mut self, name: &str, value: Node<'a>) {
        match name {
            "listen" => {
                for item in children(value) {
                    let (Some(event), Some(listeners)) = (item.named_child(0), item.named_child(1)) else {
                        continue;
                    };
                    let Some(event) = self.class_name(event) else { continue };
                    for listener in children(listeners) {
                        if let Some(listener) = listener.named_child(0) {
                            self.read_listener(&event, listener);
                        }
                    }
                }
            }
            "bindings" | "singletons" => self.read_pairs(value),
            _ => {}
        }
    }

    fn read_listener(&mut self, event: &str, listener: Node<'a>) {
        let (class, method) = match self.class_name(listener) {
            Some(class) => match class.split_once('@') {
                Some((class, method)) => (Some(class.to_string()), method.to_string()),
                None => (Some(class), "handle".to_string()),
            },
            None => {
                let items = children(listener);
                let class = items.first().and_then(|item| self.class_name(item.named_child(0)?));
                let method = items.get(1).and_then(|item| self.string(item.named_child(0)?));
                (class, method.unwrap_or_else(|| "handle".to_string()))
            }
        };
        if let Some(class) = class {
            self.php.listeners.push(Listener {
                event: event.to_string(),
                class,
                method,
            });
        }
    }
}
