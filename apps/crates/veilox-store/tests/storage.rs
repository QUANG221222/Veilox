use rusqlite::Connection;
use std::{sync::Barrier, thread};
use tempfile::tempdir;
use veilox_core::{Action, EmailAction, Policy, inspect_with_policy};
use veilox_store::{Source, Store, StoreError};

#[test]
fn policy_persists_and_lost_updates_leave_last_commit_intact() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut writer = Store::open(&path).unwrap();
    let mut other = Store::open(&path).unwrap();
    let initial = writer.snapshot().unwrap();
    assert_eq!(initial.revision(), 1);
    assert_eq!(initial.policy(), &Policy::default());

    let strict = Policy::from_json(r#"{"schemaVersion":1,"emailAction":"block"}"#).unwrap();
    let saved = writer.update_policy(initial.revision(), strict).unwrap();
    assert_eq!(saved.revision(), 2);
    assert_eq!(
        writer.update_policy(saved.revision(), strict).unwrap(),
        saved
    );
    assert_eq!(
        other.update_policy(initial.revision(), Policy::default()),
        Err(StoreError::StaleRevision),
    );
    assert_eq!(
        other.record_decision(initial, Source::Chrome, Action::Allow, 0),
        Err(StoreError::StaleRevision),
    );
    assert!(Policy::from_json(r#"{"schemaVersion":2,"emailAction":"allow"}"#).is_err());
    assert!(other.history().unwrap().is_empty());
    drop(writer);
    drop(other);

    let reopened = Store::open(&path).unwrap().snapshot().unwrap();
    assert_eq!(reopened, saved);
    assert_eq!(reopened.policy().email_action(), EmailAction::Block);
}

#[test]
fn newer_and_unrecognized_databases_are_left_in_place() {
    for (version, app_id) in [(0, 0), (1, 0), (2, i32::from_be_bytes(*b"VELO"))] {
        let directory = tempdir().unwrap();
        let path = directory.path().join("settings.sqlite3");
        let db = Connection::open(&path).unwrap();
        db.execute_batch("CREATE TABLE sentinel(v TEXT); INSERT INTO sentinel VALUES ('safe');")
            .unwrap();
        db.pragma_update(None, "user_version", version).unwrap();
        db.pragma_update(None, "application_id", app_id).unwrap();
        drop(db);

        assert_eq!(
            Store::open(&path).err(),
            Some(StoreError::UnsupportedSchema)
        );
        let db = Connection::open(&path).unwrap();
        assert_eq!(
            db.pragma_query_value(None, "user_version", |row| row.get::<_, i32>(0))
                .unwrap(),
            version
        );
        assert_eq!(
            db.pragma_query_value(None, "application_id", |row| row.get::<_, i32>(0))
                .unwrap(),
            app_id
        );
        assert_eq!(
            db.query_row("SELECT v FROM sentinel", [], |row| row.get::<_, String>(0))
                .unwrap(),
            "safe"
        );
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name = 'settings'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
    }
}

#[test]
fn failed_commit_preserves_policy_during_contention() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut store = Store::open(&path).unwrap();
    let previous = store.snapshot().unwrap();
    let reader = Connection::open(&path).unwrap();
    reader
        .execute_batch("BEGIN; SELECT revision FROM settings;")
        .unwrap();

    let strict = Policy::with_email_action(EmailAction::Block);
    assert_eq!(
        store.update_policy(previous.revision(), strict),
        Err(StoreError::Unavailable),
    );
    reader.execute_batch("ROLLBACK").unwrap();
    assert_eq!(store.snapshot().unwrap(), previous);
    assert_eq!(
        store
            .update_policy(previous.revision(), strict)
            .unwrap()
            .policy(),
        &strict
    );
}

#[test]
fn concurrent_writers_cannot_overwrite_the_first_commit() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let store = Store::open(&path).unwrap();
    let expected = store.snapshot().unwrap().revision();
    let barrier = Barrier::new(2);
    let results = thread::scope(|scope| {
        let update = || {
            let mut store = Store::open(&path).unwrap();
            barrier.wait();
            store.update_policy(expected, Policy::with_email_action(EmailAction::Block))
        };
        let first = scope.spawn(update);
        let second = scope.spawn(update);
        [first.join().unwrap(), second.join().unwrap()]
    });
    assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 1);
    assert!(results.contains(&Err(StoreError::StaleRevision)));
    assert_eq!(store.snapshot().unwrap().revision(), expected + 1);
}

#[test]
fn failed_purge_rolls_back_both_history_and_generation() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut store = Store::open(&path).unwrap();
    let snapshot = store.snapshot().unwrap();
    store
        .record_decision(snapshot, Source::Desktop, Action::Allow, 0)
        .unwrap();
    let reader = Connection::open(&path).unwrap();
    reader
        .execute_batch("BEGIN; SELECT id FROM history;")
        .unwrap();

    assert_eq!(store.purge(), Err(StoreError::Unavailable));
    reader.execute_batch("ROLLBACK").unwrap();
    assert_eq!(store.history().unwrap().len(), 1);
    store
        .record_decision(snapshot, Source::Desktop, Action::Block, 1)
        .unwrap();
    assert_eq!(store.history().unwrap().len(), 2);
}

#[test]
fn open_handle_refuses_to_modify_a_newer_schema() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut store = Store::open(&path).unwrap();
    let current = store.snapshot().unwrap();
    store
        .record_decision(current, Source::Desktop, Action::Allow, 0)
        .unwrap();
    let upgrader = Connection::open(&path).unwrap();
    upgrader.pragma_update(None, "user_version", 2).unwrap();

    assert_eq!(store.snapshot(), Err(StoreError::UnsupportedSchema));
    assert_eq!(store.history(), Err(StoreError::UnsupportedSchema));
    assert_eq!(store.purge(), Err(StoreError::UnsupportedSchema));
    assert_eq!(
        store.update_policy(
            current.revision(),
            Policy::with_email_action(EmailAction::Block)
        ),
        Err(StoreError::UnsupportedSchema),
    );
    assert_eq!(
        store.record_decision(current, Source::Chrome, Action::Block, 1),
        Err(StoreError::UnsupportedSchema)
    );
    assert_eq!(
        upgrader
            .query_row("SELECT count(*) FROM history", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
}

#[test]
fn a_snapshot_cannot_be_recorded_in_another_database() {
    let directory = tempdir().unwrap();
    let from = Store::open(&directory.path().join("first.sqlite3")).unwrap();
    let mut to = Store::open(&directory.path().join("second.sqlite3")).unwrap();
    let first = from.snapshot().unwrap();
    assert_eq!(first.revision(), to.snapshot().unwrap().revision());
    assert_eq!(
        to.record_decision(first, Source::Chrome, Action::Block, 1),
        Err(StoreError::StaleRevision)
    );
    assert!(to.history().unwrap().is_empty());
}

#[test]
fn interrupted_initial_migration_leaves_a_fresh_database() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut db = Connection::open(&path).unwrap();
    let transaction = db.transaction().unwrap();
    transaction
        .execute_batch(include_str!("../migrations/0001_initial.sql"))
        .unwrap();
    transaction
        .pragma_update(None, "application_id", i32::from_be_bytes(*b"VELO"))
        .unwrap();
    transaction.pragma_update(None, "user_version", 1).unwrap();
    drop(transaction);
    drop(db);

    let reopened = Store::open(&path).unwrap();
    assert_eq!(reopened.snapshot().unwrap().revision(), 1);
    assert!(reopened.history().unwrap().is_empty());
}

#[test]
fn purge_suppresses_inflight_entries_and_survives_reopen() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut store = Store::open(&path).unwrap();
    let mut other = Store::open(&path).unwrap();
    let before_purge = store.snapshot().unwrap();
    let draft = "Contact private-fixture-marker@example.com";
    let result = inspect_with_policy(draft, before_purge.policy()).unwrap();
    store
        .record_decision(
            before_purge,
            Source::Desktop,
            result.action,
            result.finding_count.try_into().unwrap(),
        )
        .unwrap();
    let history = other.history().unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].source, Source::Desktop);
    assert_eq!(history[0].action, Action::Redact);
    assert_eq!(history[0].finding_count, 1);
    assert_eq!(history[0].policy_revision, before_purge.revision());
    let disk = std::fs::read(&path).unwrap();
    for marker in [
        draft,
        "private-fixture-marker@example.com",
        "[REDACTED_EMAIL]",
    ] {
        assert!(
            !disk
                .windows(marker.len())
                .any(|bytes| bytes == marker.as_bytes())
        );
    }

    other.purge().unwrap();
    store
        .record_decision(before_purge, Source::Chrome, Action::Allow, 0)
        .unwrap();
    drop(store);
    drop(other);
    let mut reopened = Store::open(&path).unwrap();
    assert!(reopened.history().unwrap().is_empty());
    let after_purge = reopened.snapshot().unwrap();
    reopened
        .record_decision(after_purge, Source::Chrome, Action::Allow, 0)
        .unwrap();
    assert_eq!(reopened.history().unwrap().len(), 1);
}

#[test]
fn history_retention_and_visible_page_are_bounded() {
    let directory = tempdir().unwrap();
    let path = directory.path().join("settings.sqlite3");
    let mut store = Store::open(&path).unwrap();
    let policy = store.snapshot().unwrap();
    for count in 0..1050 {
        store
            .record_decision(policy, Source::Chrome, Action::Block, count)
            .unwrap();
    }
    let entries = store.history().unwrap();
    assert_eq!(entries.len(), 100);
    assert_eq!(entries[0].finding_count, 1049);
    assert_eq!(entries[99].finding_count, 950);
    let db = Connection::open(path).unwrap();
    assert_eq!(
        db.query_row("SELECT count(*) FROM history", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        1000
    );
}
