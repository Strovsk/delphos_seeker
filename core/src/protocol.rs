use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::calls::Project;
use crate::frameworks::detect_framework;
use crate::indexer::{index_from_file, index_workspace, Progress};

#[derive(Deserialize)]
struct Request {
    id: u64,
    #[serde(flatten)]
    method: Method,
}

#[derive(Deserialize)]
#[serde(
    tag = "method",
    content = "params",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Method {
    Version,
    Index {
        project_root: PathBuf,
        entry_file: Option<PathBuf>,
    },
    DetectFramework {
        project_root: PathBuf,
        entry_file: Option<PathBuf>,
    },
    OpenProject {
        project_root: PathBuf,
    },
    FilesChanged {
        project_root: PathBuf,
        files: Vec<PathBuf>,
    },
    CloseProject {
        project_root: PathBuf,
    },
    Flows {
        project_root: PathBuf,
        file: PathBuf,
        function: Option<String>,
    },
    UnlinkedCalls {
        project_root: PathBuf,
        file: Option<PathBuf>,
    },
}

type Projects = HashMap<PathBuf, Project>;

pub fn serve() {
    let mut projects = Projects::new();
    for line in io::stdin().lock().lines() {
        let Ok(line) = line else { return };
        if line.trim().is_empty() {
            continue;
        }
        let id = serde_json::from_str::<Value>(&line)
            .ok()
            .and_then(|value| value["id"].as_u64());
        match serde_json::from_str::<Request>(&line) {
            Ok(request) => match catch_unwind(AssertUnwindSafe(|| handle(&request, &mut projects))) {
                Ok(Ok(result)) => send(&json!({ "id": request.id, "result": result })),
                Ok(Err(message)) => send(&json!({ "id": request.id, "error": message })),
                Err(_) => send(&json!({ "id": request.id, "error": "internal core failure" })),
            },
            Err(error) => send(&json!({ "id": id, "error": format!("invalid request: {error}") })),
        }
    }
}

fn handle(request: &Request, projects: &mut Projects) -> Result<Value, String> {
    let report = |progress: Progress| send(&json!({ "id": request.id, "progress": progress }));
    match &request.method {
        Method::Version => Ok(json!(env!("CARGO_PKG_VERSION"))),
        Method::DetectFramework {
            project_root,
            entry_file,
        } => Ok(json!(detect_framework(project_root, entry_file.as_deref()))),
        Method::Index {
            project_root,
            entry_file,
        } => {
            let graph = match entry_file {
                Some(entry) => index_from_file(project_root, entry, &report)?,
                None => index_workspace(project_root, &report)?,
            };
            Ok(json!({
                "graph": graph,
                "detectedFramework": detect_framework(project_root, entry_file.as_deref()),
            }))
        }
        Method::OpenProject { project_root } => {
            let project = Project::open(project_root, &report);
            let summary = json!(project.summary());
            projects.insert(project_root.clone(), project);
            Ok(summary)
        }
        Method::FilesChanged { project_root, files } => {
            let project = projects.get_mut(project_root).ok_or_else(|| not_opened(project_root))?;
            project.update(files, &report);
            Ok(json!(project.summary()))
        }
        Method::CloseProject { project_root } => Ok(json!(projects.remove(project_root).is_some())),
        Method::Flows {
            project_root,
            file,
            function,
        } => Ok(json!(opened(projects, project_root)?.flows(file, function.as_deref())?)),
        Method::UnlinkedCalls { project_root, file } => {
            Ok(json!(opened(projects, project_root)?.unlinked(file.as_deref())))
        }
    }
}

fn opened<'a>(projects: &'a Projects, root: &Path) -> Result<&'a Project, String> {
    projects.get(root).ok_or_else(|| not_opened(root))
}

fn not_opened(root: &Path) -> String {
    format!("project not open: {}", root.display())
}

fn send(message: &impl Serialize) {
    let mut line = serde_json::to_vec(message).expect("json");
    line.push(b'\n');
    let mut stdout = io::stdout().lock();
    if stdout.write_all(&line).and_then(|_| stdout.flush()).is_err() {
        std::process::exit(0);
    }
}
