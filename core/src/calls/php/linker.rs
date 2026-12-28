use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use super::names::last_segment;
use super::routes::join;
use super::{Action, Callee, Class, ClassKind, ClassRef, Expr, ExprId, Method, PhpCall, PhpModule, Property, TypeDecl};
use crate::calls::entries::EntryKind;
use crate::calls::linker::{Call, CallGraph, FileModule, PhpEntry, Unlinked};
use crate::calls::{CallKind, UnlinkedReason};

const MAX_DEPTH: usize = 40;
const MAX_CANDIDATES: usize = 6;
const COLLECTIONS: [&str; 6] = [
    "Collection",
    "LazyCollection",
    "LengthAwarePaginator",
    "Paginator",
    "CursorPaginator",
    "Enumerable",
];
const MODELS: [&str; 5] = ["Model", "Authenticatable", "User", "Pivot", "MorphPivot"];
const ONE_RELATED: [&str; 5] = ["belongsTo", "hasOne", "morphOne", "hasOneThrough", "morphTo"];
const MANY_RELATED: [&str; 7] = [
    "hasMany",
    "belongsToMany",
    "hasManyThrough",
    "morphMany",
    "morphToMany",
    "morphedByMany",
    "embedsMany",
];
const ONE_MODEL: [&str; 21] = [
    "find",
    "findOrFail",
    "findOrNew",
    "findOr",
    "first",
    "firstOrFail",
    "firstOrCreate",
    "firstOrNew",
    "firstWhere",
    "firstOr",
    "updateOrCreate",
    "create",
    "createQuietly",
    "forceCreate",
    "make",
    "sole",
    "fresh",
    "refresh",
    "replicate",
    "load",
    "loadMissing",
];
const MANY_MODELS: [&str; 9] = [
    "get",
    "all",
    "paginate",
    "simplePaginate",
    "cursorPaginate",
    "cursor",
    "findMany",
    "lazy",
    "getModels",
];
const VALUES: [&str; 14] = [
    "count",
    "exists",
    "doesntExist",
    "sum",
    "max",
    "min",
    "avg",
    "value",
    "pluck",
    "insert",
    "delete",
    "update",
    "toArray",
    "toSql",
];
const SAME_QUERY: [&str; 6] = ["where", "orWhere", "whereNot", "when", "unless", "tap"];
const TEST_DOUBLES: [&str; 8] = [
    "expects",
    "method",
    "allows",
    "shouldReceive",
    "shouldNotReceive",
    "shouldHaveReceived",
    "shouldNotHaveReceived",
    "shouldAllowMockingProtectedMethods",
];
const ONE_ITEM: [&str; 13] = [
    "first",
    "firstOrFail",
    "firstWhere",
    "last",
    "pop",
    "shift",
    "get",
    "find",
    "random",
    "sole",
    "pull",
    "current",
    "offsetGet",
];
const SAME_LIST: [&str; 34] = [
    "filter",
    "reject",
    "values",
    "sortBy",
    "sortByDesc",
    "sort",
    "sortDesc",
    "sortKeys",
    "where",
    "whereIn",
    "whereNotIn",
    "whereNotNull",
    "whereNull",
    "whereInstanceOf",
    "unique",
    "reverse",
    "merge",
    "concat",
    "push",
    "add",
    "prepend",
    "take",
    "skip",
    "slice",
    "keyBy",
    "each",
    "tap",
    "all",
    "toArray",
    "diff",
    "intersect",
    "shuffle",
    "getIterator",
    "items",
];

#[derive(Clone, Debug, PartialEq)]
enum Type {
    Unknown,
    External,
    Classes(Vec<usize>),
    Query(Vec<usize>),
    List(Box<Type>),
    ClassName(Option<usize>),
    Closure(Option<(usize, ExprId)>),
}

enum Targets {
    Functions(Vec<usize>),
    Outside,
    Missing,
}

type Place = (usize, ExprId);

struct Linker<'a> {
    modules: Vec<Option<&'a PhpModule>>,
    offsets: &'a [usize],
    paths: Vec<&'a PathBuf>,
    is_test: Vec<bool>,
    classes: Vec<(usize, &'a Class)>,
    first_class: Vec<usize>,
    by_name: HashMap<&'a str, usize>,
    by_short_name: HashMap<&'a str, Vec<usize>>,
    functions: HashMap<&'a str, usize>,
    descendants: Vec<Vec<usize>>,
    bindings: HashMap<&'a str, Vec<&'a str>>,
    contextual: HashMap<(&'a str, &'a str), Vec<&'a str>>,
    arguments: HashMap<(&'a str, &'a str), Vec<&'a str>>,
    listeners: HashMap<&'a str, Vec<(&'a str, &'a str)>>,
    handlers: HashMap<&'a str, Vec<usize>>,
    known: RefCell<HashMap<Place, Type>>,
}

pub fn link(files: &[FileModule], offsets: &[usize], graph: &mut CallGraph, calls: &mut Vec<Call>) {
    if files.iter().all(|file| file.php.is_none()) {
        return;
    }
    let linker = Linker::new(files, offsets);
    let mut via = HashSet::new();
    for (file, module) in linker.modules.iter().enumerate() {
        let Some(module) = module else { continue };
        let mut seen = HashSet::new();
        for call in &module.calls {
            let from = offsets[file] + call.symbol;
            let mut add = |to: usize, kind: CallKind| {
                if from != to && seen.insert((from, to, call.line)) {
                    calls.push(Call {
                        from,
                        to,
                        kind,
                        line: call.line,
                        text: call.text.clone(),
                    });
                }
            };
            let dispatched = linker.dispatched(file, call);
            dispatched.iter().for_each(|&to| add(to, CallKind::Dispatch));
            let is_reference = call.kind == CallKind::Reference;
            match linker.targets(file, call, &mut via) {
                Some(Targets::Functions(targets)) => {
                    graph.coverage.linked += usize::from(!is_reference);
                    targets.into_iter().for_each(|to| add(to, call.kind));
                }
                Some(Targets::Outside) => graph.coverage.outside_project += usize::from(!is_reference),
                _ if is_reference || !dispatched.is_empty() => {}
                missing => {
                    let reason = if missing.is_some() {
                        graph.coverage.unlinked += 1;
                        UnlinkedReason::Missing
                    } else {
                        graph.coverage.through_variables += 1;
                        UnlinkedReason::Variable
                    };
                    graph.unlinked.push(Unlinked {
                        file,
                        function: files[file].module.symbols[call.symbol].name.clone(),
                        name: call.callee.name(),
                        reason,
                        line: call.line,
                        text: call.text.clone(),
                    });
                }
            }
        }
    }
    let mut via: Vec<_> = via.into_iter().collect();
    via.sort_unstable();
    graph.implementations = via;
    graph.php_entries = linker.entries();
}

impl Callee {
    fn name(&self) -> String {
        match self {
            Self::Method(_, name) | Self::Static(_, name) => name.clone(),
            Self::Function(name) => last_segment(name).to_string(),
            Self::New(ClassRef::Named(name)) => last_segment(name).to_string(),
            Self::New(_) | Self::Invoke(_) => "__invoke".to_string(),
        }
    }
}

fn union(types: impl IntoIterator<Item = Type>) -> Type {
    let mut classes = Vec::new();
    let mut queries = Vec::new();
    let mut lists = Vec::new();
    let mut other = None;
    for item in types {
        match item {
            Type::Classes(found) => classes.extend(found),
            Type::Query(found) => queries.extend(found),
            Type::List(found) => lists.push(*found),
            Type::External => {
                other.get_or_insert(Type::External);
            }
            Type::Unknown => other = Some(Type::Unknown),
            found => return found,
        }
    }
    let distinct = |mut items: Vec<usize>| {
        items.sort_unstable();
        items.dedup();
        items.truncate(MAX_CANDIDATES);
        items
    };
    if !classes.is_empty() {
        Type::Classes(distinct(classes))
    } else if !queries.is_empty() {
        Type::Query(distinct(queries))
    } else if !lists.is_empty() {
        Type::List(Box::new(union(lists)))
    } else {
        other.unwrap_or(Type::Unknown)
    }
}

impl<'a> Linker<'a> {
    fn new(files: &'a [FileModule], offsets: &'a [usize]) -> Self {
        let modules: Vec<_> = files.iter().map(|file| file.php.as_ref()).collect();
        let mut linker = Self {
            offsets,
            paths: files.iter().map(|file| &file.path).collect(),
            is_test: files.iter().map(|file| file.is_test).collect(),
            classes: Vec::new(),
            first_class: Vec::new(),
            by_name: HashMap::new(),
            by_short_name: HashMap::new(),
            functions: HashMap::new(),
            descendants: Vec::new(),
            bindings: HashMap::new(),
            contextual: HashMap::new(),
            arguments: HashMap::new(),
            listeners: HashMap::new(),
            handlers: HashMap::new(),
            known: RefCell::new(HashMap::new()),
            modules,
        };
        for (file, module) in linker.modules.iter().enumerate() {
            linker.first_class.push(linker.classes.len());
            let Some(module) = module else { continue };
            for (name, class) in &module.functions {
                linker.functions.entry(name).or_insert(linker.classes.len() + class);
            }
            for class in &module.classes {
                let index = linker.classes.len();
                linker.classes.push((file, class));
                if !class.name.contains('@') {
                    linker.by_name.entry(&class.name).or_insert(index);
                    let short = linker.by_short_name.entry(last_segment(&class.name)).or_default();
                    short.push(index);
                }
                let handled = class
                    .methods
                    .get("handle")
                    .and_then(|method| method.first_parameter.as_ref());
                if let Some(TypeDecl::Class(event)) = handled {
                    linker.handlers.entry(event).or_default().push(index);
                }
            }
            if linker.is_test[file] {
                continue;
            }
            for binding in &module.bindings {
                let concrete = binding.concrete.as_str();
                if binding.consumers.is_empty() {
                    let found = linker.bindings.entry(&binding.contract).or_default();
                    found.push(concrete);
                }
                for consumer in &binding.consumers {
                    let key = (consumer.as_str(), binding.contract.as_str());
                    linker.contextual.entry(key).or_default().push(concrete);
                }
            }
            for argument in &module.arguments {
                for consumer in &argument.consumers {
                    let key = (consumer.as_str(), argument.contract.as_str());
                    linker.arguments.entry(key).or_default().push(&argument.concrete);
                }
            }
            for listener in &module.listeners {
                let found = linker.listeners.entry(&listener.event).or_default();
                found.push((&listener.class, &listener.method));
            }
        }
        linker.descendants = vec![Vec::new(); linker.classes.len()];
        for (index, (_, class)) in linker.classes.iter().enumerate() {
            for parent in class.parents.iter().chain(&class.interfaces).chain(&class.traits) {
                if let Some(&parent) = linker.by_name.get(parent.as_str()) {
                    linker.descendants[parent].push(index);
                }
            }
        }
        linker
    }

    fn class(&self, index: usize) -> &'a Class {
        self.classes[index].1
    }

    fn function_of(&self, class: usize, method: &Method) -> usize {
        self.offsets[self.classes[class].0] + method.symbol
    }

    fn bases(&self, class: usize) -> impl Iterator<Item = &'a String> {
        let class = self.class(class);
        class.traits.iter().chain(&class.parents).chain(class.interfaces.iter())
    }

    fn lineage(&self, class: usize) -> Vec<usize> {
        let mut found = vec![class];
        let mut position = 0;
        while position < found.len() {
            for base in self.bases(found[position]) {
                if let Some(&base) = self.by_name.get(base.as_str()) {
                    if !found.contains(&base) {
                        found.push(base);
                    }
                }
            }
            position += 1;
        }
        found
    }

    fn external_bases(&self, class: usize) -> Vec<&'a str> {
        self.lineage(class)
            .into_iter()
            .flat_map(|class| self.bases(class))
            .map(String::as_str)
            .filter(|base| !self.by_name.contains_key(base))
            .collect()
    }

    fn is_model(&self, class: usize) -> bool {
        self.external_bases(class)
            .iter()
            .any(|base| MODELS.contains(&last_segment(base)))
    }

    fn find_method(&self, class: usize, name: &str) -> Option<(usize, &'a Method)> {
        let name = name.to_ascii_lowercase();
        let lineage = self.lineage(class);
        let found = |has_body: bool| {
            lineage.iter().find_map(|&class| {
                let method = self.class(class).methods.get(&name)?;
                (method.has_body == has_body).then_some((class, method))
            })
        };
        found(true).or_else(|| found(false))
    }

    fn find_property(&self, class: usize, name: &str) -> Option<(usize, &'a Property)> {
        self.lineage(class)
            .into_iter()
            .find_map(|class| Some((class, self.class(class).properties.get(name)?)))
    }

    fn all_descendants(&self, class: usize) -> Vec<usize> {
        let mut found = Vec::new();
        let mut pending = vec![class];
        while let Some(class) = pending.pop() {
            for &child in &self.descendants[class] {
                if !found.contains(&child) {
                    found.push(child);
                    pending.push(child);
                }
            }
        }
        found
    }

    fn implementation(&self, class: usize, name: &str) -> Option<usize> {
        let find = |tests: bool| {
            let mut found: Vec<usize> = self
                .all_descendants(class)
                .into_iter()
                .filter(|&child| self.is_test[self.classes[child].0] == tests)
                .filter(|&child| !matches!(self.class(child).kind, ClassKind::Interface))
                .filter_map(|child| self.find_method(child, name))
                .filter(|(_, method)| method.has_body)
                .map(|(owner, method)| self.function_of(owner, method))
                .collect();
            found.sort_unstable();
            found.dedup();
            found
        };
        match find(false)[..] {
            [only] => Some(only),
            _ => None,
        }
    }

    fn method_targets(&self, class: usize, name: &str, via: &mut HashSet<(usize, usize)>) -> Targets {
        if let Some((owner, method)) = self.find_method(class, name) {
            let function = self.function_of(owner, method);
            if method.has_body {
                for base in self.lineage(class) {
                    let declared = self.class(base).methods.get(&name.to_ascii_lowercase());
                    if let Some(declared) = declared.filter(|declared| !declared.has_body) {
                        via.insert((self.function_of(base, declared), function));
                    }
                }
                return Targets::Functions(vec![function]);
            }
            let implementation = self.implementation(class, name);
            if let Some(implementation) = implementation {
                via.insert((function, implementation));
            }
            return Targets::Functions(vec![implementation.unwrap_or(function)]);
        }
        if let Some((owner, scope)) = self.find_method(class, &format!("scope{name}")) {
            return Targets::Functions(vec![self.function_of(owner, scope)]);
        }
        if self.class(class).kind == ClassKind::Trait {
            let used = self.implementation(class, name);
            return used.map_or(Targets::Outside, |used| Targets::Functions(vec![used]));
        }
        let is_magic = ["__call", "__callStatic"]
            .iter()
            .any(|magic| self.find_method(class, magic).is_some());
        let is_native = self.class(class).kind == ClassKind::Enum || name == "__construct";
        if is_magic || is_native || !self.external_bases(class).is_empty() {
            Targets::Outside
        } else {
            Targets::Missing
        }
    }

    fn targets(&self, file: usize, call: &PhpCall, via: &mut HashSet<(usize, usize)>) -> Option<Targets> {
        let (found, name) = match &call.callee {
            Callee::Method(object, name) => (self.evaluate((file, *object), &mut Vec::new()), name.as_str()),
            Callee::Static(class, name) => (self.class_type(file, class, call.class, &mut Vec::new()), name.as_str()),
            Callee::Invoke(target) => (self.evaluate((file, *target), &mut Vec::new()), "__invoke"),
            Callee::Function(name) => {
                let class = self.function(name);
                return Some(class.map_or(Targets::Outside, |class| self.method_targets(class, "__invoke", via)));
            }
            Callee::New(class) => {
                let found = self.class_type(file, class, call.class, &mut Vec::new());
                let Type::Classes(classes) = found else {
                    return (found != Type::Unknown).then_some(Targets::Outside);
                };
                let created = classes.into_iter().map(|class| {
                    let constructor = self
                        .find_method(class, "__construct")
                        .filter(|(_, method)| method.has_body);
                    constructor.map_or_else(
                        || self.offsets[self.classes[class].0] + self.class(class).symbol,
                        |(owner, method)| self.function_of(owner, method),
                    )
                });
                return Some(Targets::Functions(created.collect()));
            }
        };
        match found {
            Type::Classes(classes) | Type::Query(classes) => {
                let mut functions = Vec::new();
                let mut is_outside = false;
                for class in classes {
                    match self.method_targets(class, name, via) {
                        Targets::Functions(found) => functions.extend(found),
                        Targets::Outside => is_outside = true,
                        Targets::Missing => {}
                    }
                }
                is_outside |= self.is_test[file] && TEST_DOUBLES.contains(&name);
                Some(if !functions.is_empty() {
                    Targets::Functions(functions)
                } else if is_outside {
                    Targets::Outside
                } else {
                    Targets::Missing
                })
            }
            Type::Unknown => None,
            Type::External | Type::List(_) | Type::ClassName(_) | Type::Closure(_) => Some(Targets::Outside),
        }
    }

    fn function(&self, name: &str) -> Option<usize> {
        self.functions
            .get(name)
            .or_else(|| self.functions.get(last_segment(name)))
            .copied()
    }

    fn dispatched(&self, file: usize, call: &PhpCall) -> Vec<usize> {
        let mut found = Vec::new();
        if let Callee::Static(ClassRef::Named(class), name) = &call.callee {
            let class = self.by_name.get(class.as_str()).copied();
            if let Some(class) = class.filter(|_| name.starts_with("dispatch") || name == "broadcast") {
                if self.find_method(class, name).is_none() {
                    self.handlers_of(class, &mut found);
                }
            }
        }
        for &argument in &call.arguments {
            let mut value = self.evaluate((file, argument), &mut Vec::new());
            while let Type::List(item) = value {
                value = *item;
            }
            if let Type::Classes(classes) = value {
                classes
                    .into_iter()
                    .for_each(|class| self.handlers_of(class, &mut found));
            }
        }
        found.sort_unstable();
        found.dedup();
        found
    }

    fn handlers_of(&self, class: usize, found: &mut Vec<usize>) {
        let lineage = self.lineage(class);
        let events = lineage.iter().map(|&class| self.class(class).name.as_str());
        let listeners: Vec<_> = events
            .filter_map(|event| self.listeners.get(event))
            .flatten()
            .filter_map(|(listener, method)| self.find_method(*self.by_name.get(listener)?, method))
            .collect();
        if !listeners.is_empty() {
            found.extend(
                listeners
                    .into_iter()
                    .map(|(owner, method)| self.function_of(owner, method)),
            );
            return;
        }
        if let Some((owner, method)) = self.find_method(class, "handle") {
            if method.has_body {
                found.push(self.function_of(owner, method));
            } else {
                found.extend(self.implementation(class, "handle"));
            }
            return;
        }
        let handlers = self.handlers.get(self.class(class).name.as_str());
        for &handler in handlers.into_iter().flatten() {
            if let Some((owner, method)) = self.find_method(handler, "handle") {
                found.push(self.function_of(owner, method));
            }
        }
        let bases = self.external_bases(class);
        let is_message = |base: &&str| matches!(last_segment(base), "Notification" | "Mailable");
        if bases.iter().any(is_message) {
            let methods = lineage.iter().flat_map(|&owner| {
                let methods = self.class(owner).methods.iter();
                methods
                    .filter(|(name, _)| name.starts_with("to") || matches!(name.as_str(), "via" | "build" | "content"))
                    .map(move |(_, method)| self.function_of(owner, method))
            });
            found.extend(methods);
        }
    }

    fn class_type(&self, file: usize, class: &ClassRef, own: Option<usize>, stack: &mut Vec<Place>) -> Type {
        let own = own.map(|class| self.first_class[file] + class);
        match class {
            ClassRef::Named(name) => self.named(name),
            ClassRef::Own => own.map_or(Type::Unknown, |class| Type::Classes(vec![class])),
            ClassRef::Parent => own
                .and_then(|class| self.class(class).parents.first())
                .map_or(Type::External, |parent| self.named(parent)),
            ClassRef::Dynamic(id) => match self.evaluate((file, *id), stack) {
                Type::ClassName(class) => class.map_or(Type::External, |class| Type::Classes(vec![class])),
                Type::Classes(classes) => Type::Classes(classes),
                _ => Type::Unknown,
            },
        }
    }

    fn named(&self, name: &str) -> Type {
        match self.by_name.get(name) {
            Some(&class) => Type::Classes(vec![class]),
            None if COLLECTIONS.contains(&last_segment(name)) => Type::List(Box::new(Type::Unknown)),
            None => Type::External,
        }
    }

    fn provided(&self, name: &'a str, consumers: &[usize]) -> Type {
        let mut names = vec![name];
        for _ in 0..3 {
            let next: Vec<_> = names
                .iter()
                .flat_map(|name| {
                    let contextual = consumers
                        .iter()
                        .find_map(|&class| self.contextual.get(&(self.class(class).name.as_str(), *name)));
                    match contextual.or_else(|| self.bindings.get(name)) {
                        Some(found) => found.clone(),
                        None => vec![*name],
                    }
                })
                .collect();
            if next == names {
                break;
            }
            names = next;
        }
        union(names.into_iter().map(|name| self.named(name)))
    }

    fn declared(&self, declared: &'a TypeDecl, receiver: Option<usize>, consumers: &[usize]) -> Type {
        match declared {
            TypeDecl::Unknown => Type::Unknown,
            TypeDecl::External => Type::External,
            TypeDecl::SelfType => receiver.map_or(Type::Unknown, |class| Type::Classes(vec![class])),
            TypeDecl::Class(name) => self.provided(name, consumers),
            TypeDecl::List(item) => Type::List(Box::new(self.declared(item, receiver, &[]))),
            TypeDecl::Union(items) => union(items.iter().map(|item| self.declared(item, receiver, consumers))),
        }
    }

    fn evaluate(&self, place: Place, stack: &mut Vec<Place>) -> Type {
        if let Some(known) = self.known.borrow().get(&place) {
            return known.clone();
        }
        if stack.len() > MAX_DEPTH || stack.contains(&place) {
            return Type::Unknown;
        }
        stack.push(place);
        let found = self.read(place, stack);
        stack.pop();
        self.known.borrow_mut().insert(place, found.clone());
        found
    }

    fn read(&self, (file, id): Place, stack: &mut Vec<Place>) -> Type {
        let Some(module) = self.modules[file] else {
            return Type::Unknown;
        };
        let global = |class: &Option<usize>| class.map(|class| self.first_class[file] + class);
        match &module.expressions[id] {
            Expr::Unknown => Type::Unknown,
            Expr::External => Type::External,
            Expr::This(class) => global(class).map_or(Type::Unknown, |class| Type::Classes(vec![class])),
            Expr::Typed(declared, class) => {
                let class = global(class);
                let consumers: Vec<_> = class.into_iter().collect();
                self.declared(declared, class, &consumers)
            }
            Expr::New(class, own) => self.class_type(file, class, *own, stack),
            Expr::ClassName(name) => Type::ClassName(self.by_name.get(name.as_str()).copied()),
            Expr::Property(object, name) => match self.evaluate((file, *object), stack) {
                Type::Classes(classes) => union(classes.into_iter().map(|class| self.property(class, name, stack))),
                Type::Unknown => Type::Unknown,
                _ => Type::External,
            },
            Expr::StaticProperty(class, own, name) => match self.class_type(file, class, *own, stack) {
                Type::Classes(classes) => union(classes.into_iter().map(|class| self.property(class, name, stack))),
                found => found,
            },
            Expr::Call(object, name, first) => {
                let object = self.evaluate((file, *object), stack);
                self.call_result(object, name, first.map(|first| (file, first)), stack)
            }
            Expr::StaticCall(class, own, name, first) => {
                let class = self.class_type(file, class, *own, stack);
                self.call_result(class, name, first.map(|first| (file, first)), stack)
            }
            Expr::Function(name) => match self.function(name) {
                Some(class) => self.returned(class, "__invoke", stack).unwrap_or(Type::Unknown),
                None => Type::External,
            },
            Expr::Invoke(target) => match self.evaluate((file, *target), stack) {
                Type::Closure(Some(returned)) => self.evaluate(returned, stack),
                Type::Classes(classes) => union(
                    classes
                        .into_iter()
                        .filter_map(|class| self.returned(class, "__invoke", stack)),
                ),
                Type::External => Type::External,
                _ => Type::Unknown,
            },
            Expr::ElementOf(list) => match self.evaluate((file, *list), stack) {
                Type::List(item) => *item,
                Type::Query(classes) => Type::Classes(classes),
                _ => Type::Unknown,
            },
            Expr::PassedBy(object, name) => match self.evaluate((file, *object), stack) {
                Type::List(item) => *item,
                Type::Classes(classes) if !classes.iter().any(|&class| self.is_model(class)) => Type::Unknown,
                Type::Classes(classes) | Type::Query(classes) if SAME_QUERY.contains(&name.as_str()) => {
                    Type::Query(classes)
                }
                Type::Unknown => Type::Unknown,
                _ => Type::External,
            },
            Expr::Constant(class, own) => match self.class_type(file, class, *own, stack) {
                Type::Classes(classes) if self.class(classes[0]).kind == ClassKind::Enum => Type::Classes(classes),
                _ => Type::External,
            },
            Expr::List(items) => {
                let items: Vec<_> = items.iter().map(|&item| self.evaluate((file, item), stack)).collect();
                Type::List(Box::new(union(items)))
            }
            Expr::Union(items) => {
                let items: Vec<_> = items.iter().map(|&item| self.evaluate((file, item), stack)).collect();
                union(items)
            }
            Expr::Closure(returned) => Type::Closure(returned.map(|returned| (file, returned))),
        }
    }

    fn property(&self, class: usize, name: &str, stack: &mut Vec<Place>) -> Type {
        let Some((owner, property)) = self.find_property(class, name) else {
            if let Some((is_many, related)) = self.relation(class, name, stack) {
                return if is_many {
                    Type::List(Box::new(related))
                } else {
                    related
                };
            }
            return if self.external_bases(class).is_empty() && self.find_method(class, "__get").is_none() {
                Type::Unknown
            } else {
                Type::External
            };
        };
        let given = [class, owner]
            .iter()
            .find_map(|&class| self.arguments.get(&(self.class(class).name.as_str(), name)));
        if let Some(given) = given {
            return union(given.iter().map(|name| self.provided(name, &[class, owner])));
        }
        let declared = property.declared.as_ref();
        let declared = declared.map_or(Type::Unknown, |declared| {
            self.declared(declared, Some(class), &[class, owner])
        });
        match property.assigned {
            Some(assigned) if declared == Type::Unknown => self.evaluate((self.classes[owner].0, assigned), stack),
            _ => declared,
        }
    }

    fn relation(&self, class: usize, name: &str, stack: &mut Vec<Place>) -> Option<(bool, Type)> {
        let (owner, method) = self.find_method(class, name)?;
        let file = self.classes[owner].0;
        let module = self.modules[file]?;
        let mut pending = method.returned.clone();
        for _ in 0..MAX_DEPTH {
            match &module.expressions[pending.pop()?] {
                Expr::Call(object, name, first) => {
                    let is_many = MANY_RELATED.contains(&name.as_str());
                    if is_many || ONE_RELATED.contains(&name.as_str()) {
                        let related = self.evaluate((file, (*first)?), stack);
                        let Type::ClassName(related) = related else {
                            return Some((is_many, Type::Unknown));
                        };
                        return Some((
                            is_many,
                            related.map_or(Type::External, |related| Type::Classes(vec![related])),
                        ));
                    }
                    pending.push(*object);
                }
                Expr::Union(items) => pending.extend(items),
                _ => {}
            }
        }
        None
    }

    fn returned(&self, class: usize, name: &str, stack: &mut Vec<Place>) -> Option<Type> {
        let (owner, method) = self.find_method(class, name)?;
        if self.is_model(owner) {
            if let Some((_, Type::Classes(related))) = self.relation(class, name, stack) {
                return Some(Type::Query(related));
            }
        }
        let declared = self.declared(&method.returns, Some(class), &[]);
        if declared != Type::Unknown || method.returned.is_empty() {
            return Some(declared);
        }
        let file = self.classes[owner].0;
        Some(union(
            method
                .returned
                .iter()
                .map(|&returned| self.evaluate((file, returned), stack))
                .collect::<Vec<_>>(),
        ))
    }

    fn call_result(&self, object: Type, name: &str, first: Option<Place>, stack: &mut Vec<Place>) -> Type {
        match object {
            Type::Classes(classes) => {
                let results: Vec<_> = classes
                    .into_iter()
                    .map(|class| self.class_result(class, name, stack))
                    .collect();
                union(results)
            }
            Type::Query(classes) => Self::query_result(classes, name),
            Type::List(item) => {
                if ONE_ITEM.contains(&name) {
                    return *item;
                }
                if SAME_LIST.contains(&name) {
                    return Type::List(item);
                }
                if matches!(name, "map" | "mapWithKeys" | "flatMap" | "through") {
                    let callback = first.map(|first| self.evaluate(first, stack));
                    let value = match callback {
                        Some(Type::Closure(Some(returned))) => self.evaluate(returned, stack),
                        _ => Type::Unknown,
                    };
                    return Type::List(Box::new(match value {
                        Type::List(value) if name != "map" => *value,
                        value => value,
                    }));
                }
                Type::External
            }
            Type::Unknown => Type::Unknown,
            Type::External | Type::ClassName(_) | Type::Closure(_) => Type::External,
        }
    }

    fn class_result(&self, class: usize, name: &str, stack: &mut Vec<Place>) -> Type {
        if let Some(found) = self.returned(class, name, stack) {
            return found;
        }
        if self.class(class).kind == ClassKind::Enum {
            return match name {
                "from" | "tryFrom" => Type::Classes(vec![class]),
                "cases" => Type::List(Box::new(Type::Classes(vec![class]))),
                _ => Type::External,
            };
        }
        if self.is_model(class) {
            return Self::query_result(vec![class], name);
        }
        if self.external_bases(class).is_empty() {
            Type::Unknown
        } else {
            Type::External
        }
    }

    fn query_result(classes: Vec<usize>, name: &str) -> Type {
        if ONE_MODEL.contains(&name) {
            Type::Classes(classes)
        } else if MANY_MODELS.contains(&name) {
            Type::List(Box::new(Type::Classes(classes)))
        } else if VALUES.contains(&name) {
            Type::External
        } else {
            Type::Query(classes)
        }
    }

    fn entries(&self) -> Vec<PhpEntry> {
        let mut entries = Vec::new();
        for (file, module) in self.modules.iter().enumerate() {
            let Some(module) = module.filter(|_| !self.is_test[file]) else {
                continue;
            };
            let prefixes = if module.routes.is_empty() {
                Vec::new()
            } else {
                self.prefixes(file, 0)
            };
            for prefix in prefixes {
                for route in &module.routes {
                    let root = match &route.action {
                        Action::Closure(symbol) => Some(self.offsets[file] + symbol),
                        Action::Method { class, method } => self.controller(class, method),
                    };
                    entries.extend(root.map(|root| PhpEntry {
                        kind: EntryKind::Route,
                        label: format!("{} /{}", route.verb, join(&prefix, &route.path)),
                        file,
                        root,
                    }));
                }
            }
            for (label, symbol) in &module.commands {
                entries.push(PhpEntry {
                    kind: EntryKind::Command,
                    label: label.clone(),
                    file,
                    root: self.offsets[file] + symbol,
                });
            }
        }
        let listeners: HashSet<_> = self.listeners.values().flatten().map(|(class, _)| *class).collect();
        for (index, (file, class)) in self.classes.iter().enumerate() {
            if class.kind != ClassKind::Class || self.is_test[*file] {
                continue;
            }
            let bases = self.external_bases(index);
            let is_command = bases.iter().any(|base| base.ends_with("Console\\Command\\Command"))
                || bases.iter().any(|base| base.ends_with("Console\\Command"));
            let is_job = bases.iter().any(|base| last_segment(base) == "ShouldQueue")
                && !listeners.contains(class.name.as_str())
                && !self.paths[*file].iter().any(|part| part == "Listeners");
            if !is_command && !is_job {
                continue;
            }
            let run = ["handle", "execute", "__invoke"]
                .iter()
                .find_map(|name| self.find_method(index, name));
            let Some((owner, method)) = run else { continue };
            let short = last_segment(&class.name).to_string();
            entries.push(PhpEntry {
                kind: if is_command { EntryKind::Command } else { EntryKind::Job },
                label: class.label.clone().filter(|_| is_command).unwrap_or(short),
                file: *file,
                root: self.function_of(owner, method),
            });
        }
        entries
    }

    fn prefixes(&self, file: usize, depth: usize) -> Vec<String> {
        let mut found = Vec::new();
        for (parent, module) in self.modules.iter().enumerate() {
            for (prefix, included) in module.iter().flat_map(|module| &module.route_files) {
                if parent != file && depth < 4 && self.paths[file].ends_with(included) {
                    let outer = self.prefixes(parent, depth + 1);
                    found.extend(outer.iter().map(|outer| join(outer, prefix)));
                }
            }
        }
        found.sort();
        found.dedup();
        if found.is_empty() {
            let is_api = depth == 0 && self.paths[file].ends_with("routes/api.php");
            found.push(if is_api { "api".to_string() } else { String::new() });
        }
        found
    }

    fn controller(&self, class: &str, method: &str) -> Option<usize> {
        let in_controllers = format!("App\\Http\\Controllers\\{class}");
        let exact = self
            .by_name
            .get(class)
            .or_else(|| self.by_name.get(in_controllers.as_str()));
        let class = exact.copied().or_else(|| {
            let same_name = self.by_short_name.get(last_segment(class))?;
            let mut matching = same_name
                .iter()
                .filter(|&&found| self.class(found).name.ends_with(&format!("\\{class}")));
            let first = matching.next().copied();
            first.filter(|_| matching.next().is_none())
        })?;
        let (owner, method) = self.find_method(class, method)?;
        Some(self.function_of(owner, method))
    }
}
