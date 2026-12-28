use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::config::GatewayResolver;
use crate::frameworks::Roles;
use crate::languages::Gateway;
use crate::links::{DetectedLink, MatchKind};
use crate::paths::relative;
use crate::source::CodeRange;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    id: String,
    kind: &'static str,
    label: String,
    file_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    range: Option<CodeRange>,
    #[serde(skip_serializing_if = "Map::is_empty")]
    metadata: Map<String, Value>,
}

#[derive(Serialize)]
pub struct Edge {
    source: String,
    target: String,
    kind: &'static str,
}

#[derive(Default, Serialize)]
pub struct Graph {
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    #[serde(skip)]
    index: HashMap<String, usize>,
    #[serde(skip)]
    link_edges: HashSet<(String, String)>,
}

impl Graph {
    pub fn add_file(&mut self, file: &Path, root: &Path) {
        let id = file_id(file);
        if self.index.contains_key(&id) {
            return;
        }
        self.add_node(Node {
            id,
            kind: "file",
            label: relative(root, file),
            file_path: file.to_string_lossy().into_owned(),
            range: None,
            metadata: Map::new(),
        });
    }

    pub fn set_roles(&mut self, file: &Path, roles: &Roles) {
        if roles.is_empty() {
            return;
        }
        if let Some(node) = self.node_mut(&file_id(file)) {
            node.metadata.insert("frameworkRoles".into(), json!(roles));
        }
    }

    pub fn add_import(&mut self, from: &Path, to: &Path) {
        self.edges.push(Edge {
            source: file_id(from),
            target: file_id(to),
            kind: "imports",
        });
    }

    pub fn add_gateway(&mut self, file: &Path, gateway: Gateway) {
        let file_path = file.to_string_lossy().into_owned();
        let id = format!(
            "gateway:{file_path}:{}:{}",
            gateway.range.start_line, gateway.range.start_column
        );
        let mut metadata = Map::new();
        metadata.insert("rawTarget".into(), json!(gateway.target));
        self.add_node(Node {
            id: id.clone(),
            kind: "gateway",
            label: gateway.target,
            file_path,
            range: Some(gateway.range),
            metadata,
        });
        self.edges.push(Edge {
            source: file_id(file),
            target: id,
            kind: "contains",
        });
    }

    pub fn add_link(&mut self, file: &Path, link: DetectedLink) {
        let id = format!("link:{}", link.normalized);
        if let Some(node) = self.node_mut(&id) {
            let count = node.metadata["occurrenceCount"].as_u64().unwrap_or(1);
            node.metadata.insert("occurrenceCount".into(), json!(count + 1));
            if link.match_kind == MatchKind::Scheme {
                node.metadata
                    .insert("matchKind".into(), json!(link.match_kind.as_str()));
            }
        } else {
            let mut metadata = Map::new();
            metadata.insert("rawTarget".into(), json!(link.url));
            metadata.insert("matchKind".into(), json!(link.match_kind.as_str()));
            metadata.insert("occurrenceCount".into(), json!(1));
            self.add_node(Node {
                id: id.clone(),
                kind: "link",
                label: link.url,
                file_path: file.to_string_lossy().into_owned(),
                range: Some(link.range),
                metadata,
            });
        }
        if self.link_edges.insert((file_id(file), id.clone())) {
            self.edges.push(Edge {
                source: file_id(file),
                target: id,
                kind: "contains",
            });
        }
    }

    pub fn identify_gateways(&mut self, resolver: &GatewayResolver) {
        for node in &mut self.nodes {
            let Some(target) = node.metadata.get("rawTarget").and_then(Value::as_str) else {
                continue;
            };
            if let Some((company, repository)) = resolver.resolve(target) {
                node.metadata.insert("company".into(), json!(company));
                node.metadata.insert("repository".into(), json!(repository));
            }
        }
    }

    fn add_node(&mut self, node: Node) {
        match self.index.get(&node.id) {
            Some(&position) => self.nodes[position] = node,
            None => {
                self.index.insert(node.id.clone(), self.nodes.len());
                self.nodes.push(node);
            }
        }
    }

    fn node_mut(&mut self, id: &str) -> Option<&mut Node> {
        self.index.get(id).map(|&position| &mut self.nodes[position])
    }
}

fn file_id(file: &Path) -> String {
    format!("file:{}", file.to_string_lossy())
}
