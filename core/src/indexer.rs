use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use rayon::prelude::*;
use serde::Serialize;

use crate::config::GatewayResolver;
use crate::frameworks::{classify, Roles};
use crate::graph::Graph;
use crate::languages::{Gateway, Language, Resolver};
use crate::links::{scan_links, DetectedLink};
use crate::paths::{relative, with_slashes};
use crate::scanner::scan;
use crate::source::{read_text, Source};

const PROGRESS_INTERVAL: usize = 100;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    phase: &'static str,
    processed: usize,
    total: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    current_file: Option<String>,
}

pub type Report<'a> = &'a (dyn Fn(Progress) + Sync);

struct FileFacts {
    roles: Roles,
    imports: Vec<PathBuf>,
    gateways: Vec<Gateway>,
    links: Vec<DetectedLink>,
}

pub fn index_workspace(root: &Path, report: Report) -> Result<Graph, String> {
    let gateways = GatewayResolver::load(root)?;
    let resolver = Resolver::new(root);

    report(Progress {
        phase: "scanning",
        processed: 0,
        total: 0,
        current_file: None,
    });
    let files: Vec<PathBuf> = scan(root)
        .into_iter()
        .filter(|file| Language::of(file).is_some())
        .collect();
    let facts = read_all(&files, report, |file| read_facts(file, root, &resolver));

    let mut graph = Graph::default();
    for (file, facts) in files.iter().zip(facts) {
        graph.add_file(file, root);
        if let Some(facts) = facts {
            add_facts(&mut graph, file, facts);
        }
    }
    graph.identify_gateways(&gateways);
    Ok(graph)
}

pub fn read_all<T: Send>(files: &[PathBuf], report: Report, read: impl Fn(&Path) -> T + Sync) -> Vec<T> {
    let total = files.len();
    let processed = AtomicUsize::new(0);
    report(Progress {
        phase: "parsing",
        processed: 0,
        total,
        current_file: None,
    });
    files
        .par_iter()
        .map(|file| {
            let facts = read(file);
            let done = processed.fetch_add(1, Ordering::Relaxed) + 1;
            if done % PROGRESS_INTERVAL == 0 || done == total {
                report(Progress {
                    phase: "parsing",
                    processed: done,
                    total,
                    current_file: Some(file.to_string_lossy().into_owned()),
                });
            }
            facts
        })
        .collect()
}

pub fn index_from_file(root: &Path, entry: &Path, report: Report) -> Result<Graph, String> {
    let gateways = GatewayResolver::load(root)?;
    let resolver = Resolver::new(root);
    let mut graph = Graph::default();
    let mut seen = HashSet::from([entry.to_path_buf()]);
    let mut wave = vec![entry.to_path_buf()];
    let mut processed = 0;
    report(Progress {
        phase: "parsing",
        processed,
        total: 1,
        current_file: None,
    });

    while !wave.is_empty() {
        wave.retain(|file| Language::of(file).is_some());
        let facts: Vec<_> = wave.par_iter().map(|file| read_facts(file, root, &resolver)).collect();
        let mut next = Vec::new();
        for (file, facts) in wave.iter().zip(facts) {
            graph.add_file(file, root);
            processed += 1;
            let Some(facts) = facts else { continue };
            next.extend(
                facts
                    .imports
                    .iter()
                    .filter(|import| seen.insert(import.to_path_buf()))
                    .cloned(),
            );
            add_facts(&mut graph, file, facts);
        }
        report(Progress {
            phase: "parsing",
            processed,
            total: seen.len(),
            current_file: None,
        });
        wave = next;
    }

    graph.identify_gateways(&gateways);
    Ok(graph)
}

fn read_facts(file: &Path, root: &Path, resolver: &Resolver) -> Option<FileFacts> {
    let language = Language::of(file)?;
    let text = read_text(file)?;
    let roles = classify(&with_slashes(&relative(root, file)), &text);
    let source = Source::new(text);
    let extracted = language.extract(&source);

    let claimed = extracted
        .imports
        .iter()
        .map(|import| import.range)
        .chain(extracted.gateways.iter().map(|gateway| gateway.range))
        .collect();
    Some(FileFacts {
        roles,
        imports: extracted
            .imports
            .iter()
            .filter_map(|import| resolver.resolve(language, &import.specifier, file))
            .collect(),
        links: scan_links(&source, claimed),
        gateways: extracted.gateways,
    })
}

fn add_facts(graph: &mut Graph, file: &Path, facts: FileFacts) {
    graph.set_roles(file, &facts.roles);
    for import in &facts.imports {
        graph.add_import(file, import);
    }
    for gateway in facts.gateways {
        graph.add_gateway(file, gateway);
    }
    for link in facts.links {
        graph.add_link(file, link);
    }
}
