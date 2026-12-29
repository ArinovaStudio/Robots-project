import re, sqlite3
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "data"
DB_PATH = DATA_DIR / "companies.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS domains (
    domain        TEXT PRIMARY KEY,          -- dedup key, e.g. acme.com
    homepage_url  TEXT NOT NULL,             -- https://acme.com
    title         TEXT,
    snippet       TEXT,
    first_query   TEXT,                      -- query that first found it
    engines       TEXT,                      -- comma-separated engines
    times_seen    INTEGER NOT NULL DEFAULT 1,
    status        TEXT NOT NULL DEFAULT 'discovered',
    first_seen    TEXT NOT NULL,
    last_seen     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_domains_status ON domains(status);

CREATE TABLE IF NOT EXISTS pages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    domain       TEXT NOT NULL,
    url          TEXT NOT NULL,
    page_type    TEXT NOT NULL,              -- home / about / contact / services
    http_status  INTEGER,
    file_path    TEXT,                       -- relative to data/, NULL once HTML is deleted
    fetched_at   TEXT NOT NULL,
    UNIQUE(domain, url)
);
CREATE INDEX IF NOT EXISTS idx_pages_domain ON pages(domain);

-- The final dataset: one row per company (filled by Stage 5).
CREATE TABLE IF NOT EXISTS companies (
    domain              TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    website             TEXT NOT NULL,
    description         TEXT,
    category            TEXT,
    services            TEXT,
    emails              TEXT,                -- up to 3, "; " separated, best first
    phones              TEXT,                -- up to 3, "; " separated, best first
    address             TEXT,
    city                TEXT,
    country             TEXT,
    description_source  TEXT,                -- URL each field came from
    email_source        TEXT,
    phone_source        TEXT,
    address_source      TEXT,
    collected_at        TEXT NOT NULL,
    last_checked        TEXT NOT NULL,
    extraction_status   TEXT NOT NULL        -- ok / partial / minimal
);
"""

EXTRA_DOMAIN_COLUMNS = {
    "reject_reason": "TEXT",
    "crawl_error": "TEXT",
    "retry_count": "INTEGER NOT NULL DEFAULT 0",
    "last_crawled": "TEXT",
    "extract_error": "TEXT",
}


EXTRA_COMPANY_COLUMNS = {
    "year_established": "INTEGER",
    "size": "INTEGER",
    "company_type": "TEXT",
    "logo_url": "TEXT",
    "banner_url": "TEXT",
    "opted_out": "INTEGER NOT NULL DEFAULT 0",
    "synced_at": "TEXT",
}


def _add_columns(conn: sqlite3.Connection, table: str, columns: dict) -> None:
    existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
    for column, ddl in columns.items():
        if column not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def _migrate(conn: sqlite3.Connection) -> None:
    _add_columns(conn, "domains", EXTRA_DOMAIN_COLUMNS)
    _add_columns(conn, "companies", EXTRA_COMPANY_COLUMNS)
    conn.commit()

def latest_run_dir() -> Path:
    runs = sorted(p for p in DATA_DIR.iterdir() if p.is_dir() and re.match(r"\d{4}-\d{2}-\d{2}_", p.name))
    if not runs:
        raise SystemExit("No run folder in data/. Run search.py first.")
    return runs[-1]

def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    _migrate(conn)
    return conn