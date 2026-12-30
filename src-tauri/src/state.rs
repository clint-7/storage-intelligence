//! Shared application state.

use crate::database::Database;
use crate::model::Settings;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

pub struct Inner {
    pub db: Arc<Database>,
    pub data_dir: PathBuf,
    pub access_reliable: bool,
    pub access_note: String,
    pub scanning: AtomicBool,
    pub cancel: Arc<AtomicBool>,
}

impl Inner {
    pub fn db(&self) -> &Arc<Database> {
        &self.db
    }

    pub fn settings(&self) -> Result<Settings, String> {
        self.db.get_settings().map(|s| s.sanitized())
    }
}

pub struct AppState {
    pub inner: Arc<Inner>,
}
