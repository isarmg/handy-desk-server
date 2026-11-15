#!/usr/bin/env python3
"""Prepare current XSCS schema-v4 state for management protocol v4, offline."""
from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import stat
import sys

PRODUCT_ROOT = Path(__file__).resolve().parents[1]


class MigrationError(RuntimeError):
    pass


def fingerprint(connection: sqlite3.Connection) -> str:
    digest = hashlib.sha256()
    for row in connection.execute("SELECT type,name,tbl_name,COALESCE(sql,'') FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name <> 'product_metadata' ORDER BY type,name,tbl_name"):
        for value in row:
            data = value.encode("utf-8")
            digest.update(len(data).to_bytes(8, "big"))
            digest.update(data)
    return digest.hexdigest()


def identity(connection: sqlite3.Connection, version: str, revision: int, digest: str) -> None:
    expected_metadata = (PRODUCT_ROOT / "crates/foundation/schemas/product-metadata/v1.sql").read_text().strip().removesuffix(";")
    metadata = connection.execute("SELECT sql FROM sqlite_schema WHERE type='table' AND name='product_metadata'").fetchone()
    normalize = lambda sql: "".join(char.lower() for char in sql if char not in " \t\n\r\v\f")
    if metadata is None or normalize(metadata[0]) != normalize(expected_metadata):
        raise MigrationError("database product_metadata definition is invalid")
    row = connection.execute("SELECT application,application_version,schema_revision,schema_sha256 FROM product_metadata WHERE singleton=1").fetchone()
    if row != ("xscs", version, revision, digest) or fingerprint(connection) != digest:
        raise MigrationError("database schema/metadata does not match the required XSCS identity")
    if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise MigrationError("database integrity check failed")
    if connection.execute("PRAGMA foreign_key_check").fetchall():
        raise MigrationError("database foreign-key check failed")


def sync_file(path: Path) -> None:
    descriptor = os.open(path, os.O_RDONLY | os.O_CLOEXEC)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def migrate(database: Path, backup: Path) -> None:
    database = database.absolute()
    info = database.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise MigrationError("database must be a regular file with one link")
    if any(Path(str(database) + suffix).exists() for suffix in ("-wal", "-shm", "-journal")):
        raise MigrationError("stop and checkpoint the current service first; preserve SQLite sidecars")
    release = json.loads((PRODUCT_ROOT / "release.json").read_text())
    if release["schema_revision"] != 4 or release["version"] != "4.0.0":
        raise MigrationError("this tool belongs to the XSCS 4.0.0 schema-v4 release")
    digest = release["schema_sha256"]
    with contextlib.ExitStack() as locks:
        for name in (".state-instance.lock", f".{database.name}.xscs.instance.lock"):
            descriptor = os.open(database.parent / name, os.O_RDWR | os.O_CREAT | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
            locks.callback(os.close, descriptor)
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with contextlib.closing(sqlite3.connect(database, isolation_level=None, timeout=0)) as connection:
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("BEGIN IMMEDIATE")
            try:
                identity(connection, "v4", 4, digest)
                for (encoded,) in connection.execute("SELECT capabilities_json FROM devices WHERE capabilities_json IS NOT NULL"):
                    value = json.loads(encoded)
                    if not isinstance(value, dict) or value.get("protocol") not in ("xscs-management/2", "xscs-management/4"):
                        raise MigrationError("unknown stored management contract; no state was changed")
                descriptor = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_CLOEXEC | os.O_NOFOLLOW, 0o600)
                os.close(descriptor)
                with contextlib.closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as source, contextlib.closing(sqlite3.connect(backup)) as destination:
                    source.backup(destination)
                    identity(destination, "v4", 4, digest)
                sync_file(backup)
                sync_file(backup.parent)
                # IDs, credentials, pairings, ACLs, task payloads, fingerprints and
                # audit history are durable. Observations describe the old process.
                connection.execute("UPDATE devices SET session_id=NULL,last_seen_at_micros=NULL,health_at_micros=NULL,capabilities_json=NULL,diagnostics_json=NULL,addresses_json=NULL,addresses_at_micros=NULL")
                identity(connection, "v4", 4, digest)
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise
        sync_file(database)
        sync_file(database.parent)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--backup", type=Path, required=True, help="new private backup file")
    options = parser.parse_args()
    try:
        migrate(options.database, options.backup)
    except (MigrationError, OSError, sqlite3.Error, ValueError) as error:
        print(f"XSCS protocol upgrade refused: {error}", file=sys.stderr)
        return 1
    print("Management v4 state prepared. Credentials and durable history preserved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
