use std::fs;
use std::path::Path;

use fancy_regex::Regex;
use serde::Deserialize;

const FILE_NAME: &str = "graph.config.json";

#[derive(Deserialize)]
struct Config {
    gateways: Vec<GatewayRule>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GatewayRule {
    pattern: String,
    company: String,
    repository_group: Option<String>,
    repository: Option<String>,
}

pub struct GatewayResolver {
    rules: Vec<(Regex, GatewayRule)>,
}

impl GatewayResolver {
    pub fn load(root: &Path) -> Result<Self, String> {
        let path = root.join(FILE_NAME);
        if !path.exists() {
            return Ok(Self { rules: Vec::new() });
        }
        let invalid = |error: String| format!("invalid {FILE_NAME} at {}: {error}", path.display());
        let raw = fs::read_to_string(&path).map_err(|error| invalid(error.to_string()))?;
        let config: Config = serde_json::from_str(&raw).map_err(|error| invalid(error.to_string()))?;
        let rules = config
            .gateways
            .into_iter()
            .map(|rule| {
                Regex::new(&rule.pattern)
                    .map(|regex| (regex, rule))
                    .map_err(|error| invalid(error.to_string()))
            })
            .collect::<Result<_, _>>()?;
        Ok(Self { rules })
    }

    pub fn resolve(&self, target: &str) -> Option<(&str, String)> {
        self.rules.iter().find_map(|(regex, rule)| {
            let captures = regex.captures(target).ok().flatten()?;
            let captured = || {
                let group = rule.repository_group.as_deref()?;
                captures.name(group).map(|found| found.as_str().to_string())
            };
            let repository = rule
                .repository
                .clone()
                .or_else(captured)
                .unwrap_or_else(|| target.to_string());
            Some((rule.company.as_str(), repository))
        })
    }
}
