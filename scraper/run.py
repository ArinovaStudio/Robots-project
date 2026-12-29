import csv, json, os, sys
from pathlib import Path

import db

# Each run gets its own temp folder. Must be set before importing crawl and extract.
WORK_DIR = Path(os.environ.get("SCRAPER_DATA_DIR") or db.DATA_DIR)
db.DATA_DIR = WORK_DIR
db.DB_PATH = WORK_DIR / "companies.db"

from crawl import crawl_domain, make_session, now_iso
from extract import build_record, extraction_status, load_pages, save_company
from filters import normalize, reject_reason
from providers import search

MAX_SITES = 40


def emit(**data):
    print("@@" + json.dumps(data), flush=True)


def find_sites(provider, key, queries):
    sites = {}
    for i, query in enumerate(queries):
        emit(progress=int(i / len(queries) * 20), step=f"Searching: {query}")
        for result in search(provider, key, query):
            found = normalize(result["url"])
            if not found or reject_reason(found[0], result["title"]):
                continue
            sites.setdefault(found[0], (found[1], result["title"]))
    return list(sites.items())[:MAX_SITES]


def scrape(provider, key, queries):
    sites = find_sites(provider, key, queries)
    if not sites:
        sys.exit("No company websites found. The results were empty or only directories and articles. Try a more specific query.")

    conn = db.get_connection()
    session = make_session()
    saved, problems = 0, []

    for i, (domain, (homepage, title)) in enumerate(sites):
        emit(progress=20 + int(i / len(sites) * 75), step=f"Reading {domain} ({i + 1}/{len(sites)})")
        conn.execute(
            "INSERT INTO domains (domain, homepage_url, title, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)",
            (domain, homepage, title, now_iso(), now_iso()),
        )
        row = conn.execute("SELECT * FROM domains WHERE domain = ?", (domain,)).fetchone()
        try:
            status, error, _ = crawl_domain(conn, session, row)
            if status != "crawled":
                raise ValueError(error)
            record = build_record(domain, homepage, load_pages(conn, domain))
            save_company(conn, record, extraction_status(record))
            conn.commit()
            saved += 1
        except Exception as exc:  # one bad site must not stop the run
            problems.append(f"{domain}: {exc}")

    if not saved:
        sys.exit(f"Found {len(sites)} websites but none could be read. " + "; ".join(problems[:3]))

    cursor = conn.execute("SELECT * FROM companies ORDER BY extraction_status, domain")
    with (WORK_DIR / "companies.csv").open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([d[0] for d in cursor.description])
        writer.writerows([tuple(r) for r in cursor.fetchall()])
    conn.close()
    emit(progress=98, step="Saving results", companies=saved)


def main():
    provider = os.environ["SCRAPE_PROVIDER"]
    key = os.environ["SCRAPE_API_KEY"]
    try:
        if sys.argv[1] == "test":
            search(provider, key, "software companies in India", 1)
        else:
            scrape(provider, key, json.loads(sys.argv[2]))
    except Exception as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
