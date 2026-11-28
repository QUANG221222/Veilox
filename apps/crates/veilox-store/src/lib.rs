//! SQLite settings and decision metadata shared by VEILOX applications.

use rusqlite::{Connection, TransactionBehavior, params};
use std::{
    fmt::{self, Write},
    fs,
    path::Path,
    time::Duration,
};
use veilox_core::{Action, EmailAction, Policy};

const SCHEMA_VERSION: i32 = 1;
const APPLICATION_ID: i32 = i32::from_be_bytes(*b"VELO");
const HISTORY_LIMIT: u32 = 1000;
const HISTORY_PAGE_SIZE: u32 = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StoreError {
    Unavailable,
    UnsupportedSchema,
    StaleRevision,
    RevisionExhausted,
}

impl fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Unavailable => "local storage unavailable",
            Self::UnsupportedSchema => "unsupported local database schema version",
            Self::StaleRevision => "policy revision changed",
            Self::RevisionExhausted => "policy revision limit reached",
        })
    }
}

impl std::error::Error for StoreError {}

impl From<rusqlite::Error> for StoreError {
    fn from(_: rusqlite::Error) -> Self {
        Self::Unavailable
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PolicySnapshot {
    revision: u32,
    policy: Policy,
    history_generation: i64,
    database_id: [u8; 16],
}

impl PolicySnapshot {
    pub const fn revision(&self) -> u32 {
        self.revision
    }

    pub const fn policy(&self) -> &Policy {
        &self.policy
    }

    /// Opaque handshake value scoped to this database and policy revision.
    pub fn revision_token(&self) -> String {
        let mut token = String::with_capacity(43);
        for byte in self.database_id {
            let _ = write!(token, "{byte:02x}");
        }
        let _ = write!(token, "-{}", self.revision);
        token
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Desktop,
    Chrome,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HistoryEntry {
    pub timestamp_seconds: i64,
    pub source: Source,
    pub action: Action,
    pub finding_count: u32,
    pub policy_revision: u32,
}

pub struct Store(Connection);

impl Store {
    pub fn open_local() -> Result<Self, StoreError> {
        #[cfg(debug_assertions)]
        if let Some(path) = std::env::var_os("VEILOX_FIXTURE_DATABASE") {
            return Self::open(Path::new(&path));
        }
        let directory = dirs::data_local_dir()
            .ok_or(StoreError::Unavailable)?
            .join("VEILOX");
        fs::create_dir_all(&directory).map_err(|_| StoreError::Unavailable)?;
        Self::open(&directory.join("settings.sqlite3"))
    }

    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let connection = Connection::open(path)?;
        connection.busy_timeout(Duration::from_millis(200))?;
        connection.pragma_update(None, "secure_delete", true)?;
        let mut store = Self(connection);
        let version = Self::schema_version(&store.0)?;
        if version == 0 {
            let transaction = store
                .0
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            match Self::schema_version(&transaction)? {
                0 => {
                    // Refuse to add VEILOX tables to a preexisting unversioned database.
                    let occupied: bool = transaction.query_row(
                        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*')",
                        [],
                        |row| row.get(0),
                    )?;
                    if occupied || Self::application_id(&transaction)? != 0 {
                        return Err(StoreError::UnsupportedSchema);
                    }
                    transaction.execute_batch(include_str!("../migrations/0001_initial.sql"))?;
                    transaction.pragma_update(None, "application_id", APPLICATION_ID)?;
                    transaction.pragma_update(None, "user_version", SCHEMA_VERSION)?;
                }
                SCHEMA_VERSION => {}
                _ => return Err(StoreError::UnsupportedSchema),
            }
            transaction.commit()?;
        } else if version != SCHEMA_VERSION {
            return Err(StoreError::UnsupportedSchema);
        }
        Self::verify_schema(&store.0)?;
        Ok(store)
    }

    fn schema_version(connection: &Connection) -> Result<i32, StoreError> {
        Ok(connection.pragma_query_value(None, "user_version", |row| row.get(0))?)
    }

    fn application_id(connection: &Connection) -> Result<i32, StoreError> {
        Ok(connection.pragma_query_value(None, "application_id", |row| row.get(0))?)
    }

    fn verify_schema(connection: &Connection) -> Result<(), StoreError> {
        if Self::schema_version(connection)? != SCHEMA_VERSION
            || Self::application_id(connection)? != APPLICATION_ID
        {
            return Err(StoreError::UnsupportedSchema);
        }
        Ok(())
    }

    pub fn snapshot(&self) -> Result<PolicySnapshot, StoreError> {
        let transaction = self.0.unchecked_transaction()?;
        Self::verify_schema(&transaction)?;
        let snapshot = Self::read_snapshot(&transaction)?;
        transaction.commit()?;
        Ok(snapshot)
    }

    fn read_snapshot(connection: &Connection) -> Result<PolicySnapshot, StoreError> {
        let (revision, email_action, history_generation, database_id): (u32, String, i64, [u8; 16]) = connection
            .query_row(
                "SELECT revision, email_action, history_generation, database_id FROM settings WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )?;
        let action = match email_action.as_str() {
            "redact" => EmailAction::Redact,
            "block" => EmailAction::Block,
            _ => return Err(StoreError::Unavailable),
        };
        Ok(PolicySnapshot {
            revision,
            policy: Policy::with_email_action(action),
            history_generation,
            database_id,
        })
    }

    pub fn update_policy(
        &mut self,
        expected: u32,
        policy: Policy,
    ) -> Result<PolicySnapshot, StoreError> {
        let transaction = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        Self::verify_schema(&transaction)?;
        let mut current = Self::read_snapshot(&transaction)?;
        if current.revision != expected {
            return Err(StoreError::StaleRevision);
        }
        if current.policy != policy {
            current.revision = expected
                .checked_add(1)
                .ok_or(StoreError::RevisionExhausted)?;
            current.policy = policy;
            let email_action = match policy.email_action() {
                EmailAction::Redact => "redact",
                EmailAction::Block => "block",
            };
            transaction.execute(
                "UPDATE settings SET revision = ?1, email_action = ?2 WHERE id = 1",
                params![current.revision, email_action],
            )?;
        }
        transaction.commit()?;
        Ok(current)
    }

    pub fn record_decision(
        &mut self,
        snapshot: PolicySnapshot,
        source: Source,
        action: Action,
        finding_count: u32,
    ) -> Result<(), StoreError> {
        let transaction = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        Self::verify_schema(&transaction)?;
        let current = Self::read_snapshot(&transaction)?;
        if snapshot.database_id != current.database_id
            || snapshot.revision != current.revision
            || snapshot.policy != current.policy
        {
            return Err(StoreError::StaleRevision);
        }
        if snapshot.history_generation == current.history_generation {
            transaction.execute(
                "INSERT INTO history (timestamp_seconds, source, action, finding_count, policy_revision)
                 VALUES (unixepoch(), ?1, ?2, ?3, ?4)",
                params![
                    match source { Source::Desktop => "desktop", Source::Chrome => "chrome" },
                    match action { Action::Allow => "allow", Action::Redact => "redact", Action::Block => "block" },
                    finding_count, snapshot.revision,
                ],
            )?;
            transaction.execute(
                "DELETE FROM history WHERE id IN
                 (SELECT id FROM history ORDER BY id DESC LIMIT -1 OFFSET ?1)",
                [HISTORY_LIMIT],
            )?;
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn history(&self) -> Result<Vec<HistoryEntry>, StoreError> {
        let transaction = self.0.unchecked_transaction()?;
        Self::verify_schema(&transaction)?;
        let mut statement = transaction.prepare(
            "SELECT timestamp_seconds, source, action, finding_count, policy_revision
             FROM history ORDER BY id DESC LIMIT ?1",
        )?;
        let mut rows = statement.query([HISTORY_PAGE_SIZE])?;
        let mut history = Vec::new();
        while let Some(row) = rows.next()? {
            let source = match row
                .get_ref(1)?
                .as_str()
                .map_err(|_| StoreError::Unavailable)?
            {
                "desktop" => Source::Desktop,
                "chrome" => Source::Chrome,
                _ => return Err(StoreError::Unavailable),
            };
            let action = match row
                .get_ref(2)?
                .as_str()
                .map_err(|_| StoreError::Unavailable)?
            {
                "allow" => Action::Allow,
                "redact" => Action::Redact,
                "block" => Action::Block,
                _ => return Err(StoreError::Unavailable),
            };
            history.push(HistoryEntry {
                timestamp_seconds: row.get(0)?,
                source,
                action,
                finding_count: row.get(3)?,
                policy_revision: row.get(4)?,
            });
        }
        drop(rows);
        drop(statement);
        transaction.commit()?;
        Ok(history)
    }

    pub fn purge(&mut self) -> Result<(), StoreError> {
        let transaction = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        Self::verify_schema(&transaction)?;
        transaction.execute(
            "UPDATE settings SET history_generation = history_generation + 1",
            [],
        )?;
        transaction.execute("DELETE FROM history", [])?;
        transaction.commit()?;
        Ok(())
    }
}
