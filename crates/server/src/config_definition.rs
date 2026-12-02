//! Current configuration data shared by runtime parsing and build-time contract generation.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    net::SocketAddr,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Settings {
    pub(crate) data_dir: PathBuf,
    pub(crate) bind: SocketAddr,
    pub(crate) development: bool,
    #[serde(default)]
    pub(crate) compact_policy: bool,
    pub(crate) log_level: String,
    pub(crate) development_web_dir: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_dir: PathBuf::from("/opt/isarmg/handy-desk-server/state"),
            bind: "127.0.0.1:18104".parse().expect("valid default bind"),
            development: false,
            compact_policy: false,
            log_level: "info".into(),
            development_web_dir: None,
        }
    }
}

pub(crate) fn data_path_spec() -> Value {
    json!({"base":"config","value":"/data_dir","fallback":null,"suffix":"","encoding":"path"})
}
fn intrinsic_rules() -> [Value; 4] {
    [
        json!({"kind":"enum","fields":["/log_level"],"arguments":{"values":["off","error","warn","info","debug","trace"]}}),
        json!({"kind":"socket-address","fields":["/bind"],"arguments":{}}),
        json!({"kind":"path","fields":["/data_dir"],"arguments":{"absolute":true}}),
        json!({"kind":"path","fields":["/development_web_dir"],"arguments":{"absolute":true,"optional":true}}),
    ]
}

pub(crate) fn current_rules(source_bound: bool) -> Value {
    let root_rules = [
        json!({"kind":"root-state-paths","fields":[],"arguments":{"paths":[data_path_spec()],"protected":server_foundation::server_layout::ROOT_RESERVED_DIRECTORIES}}),
        json!({"kind":"external-web-override","fields":["/development_web_dir"],"arguments":{"development_pointer":"/development","source_bound":source_bound}}),
    ];
    Value::Array(intrinsic_rules().into_iter().chain(root_rules).collect())
}

#[cfg(test)]
pub(crate) fn validate_intrinsic(
    settings: &Settings,
    source: server_foundation::config::ConfigSource,
) -> Result<(), server_foundation::config::ConfigError> {
    let value = serde_json::to_value(settings).map_err(|_| {
        server_foundation::config::ConfigError::new(
            server_foundation::config::Reason::InvalidMapping,
            "",
            source,
        )
    })?;
    // Intrinsic rules do not refer to an installation root. Runtime additionally
    // validates all root-dependent rules with its explicit physical ROOT.
    server_foundation::configuration_contract::validate_rules(
        &Value::Array(intrinsic_rules().into()),
        &value,
        Path::new("/configuration-validation"),
        source,
    )
}

pub(crate) fn validate(
    settings: &Settings,
    root: &Path,
    source_bound: bool,
    source: server_foundation::config::ConfigSource,
) -> Result<(), server_foundation::config::ConfigError> {
    let value = serde_json::to_value(settings).map_err(|_| {
        server_foundation::config::ConfigError::new(
            server_foundation::config::Reason::InvalidMapping,
            "",
            source,
        )
    })?;
    server_foundation::configuration_contract::validate_rules(
        &current_rules(source_bound),
        &value,
        root,
        source,
    )
}
