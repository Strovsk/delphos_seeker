use std::path::{Path, PathBuf, MAIN_SEPARATOR_STR};

use crate::paths::append;

pub const QUERY: &str = include_str!("../../queries/python.scm");

pub fn resolve(specifier: &str, from: &Path, root: &Path) -> Option<PathBuf> {
    let module = specifier.trim_start_matches('.');
    let levels = specifier.len() - module.len();
    let base = if levels == 0 {
        root
    } else {
        from.ancestors().nth(levels)?
    };
    let candidate = match module {
        "" => base.to_path_buf(),
        module => base.join(module.replace('.', MAIN_SEPARATOR_STR)),
    };
    [append(&candidate, ".py"), candidate.join("__init__.py")]
        .into_iter()
        .find(|path| path.exists())
}
