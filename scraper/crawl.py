import argparse, sys, time, requests
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser
from bs4 import BeautifulSoup
from db import DATA_DIR, get_connection
from filters import registered_domain

RAW_DIR = DATA_DIR / "raw"

USER_AGENT = "company-discovery/0.1 (personal research project)"
ROBOTS_AGENT = "company-discovery"      # token matched against robots.txt rules

REQUEST_TIMEOUT = 15                    # seconds
DELAY_SECONDS = 2.0                     # pause between requests to the same site
MAX_DELAY_SECONDS = 10.0                # cap on a site's Crawl-delay
MAX_BYTES = 2_000_000                   # never read more than 2 MB per page
MAX_REQUEST_RETRIES = 3                 # per request (timeouts, 429, 5xx)
MAX_DOMAIN_ATTEMPTS = 3                 # per domain, across runs

PAGE_RULES = [
    ("contact", ["contact", "reach-us", "get-in-touch", "enquiry", "inquiry"]),
    ("about", ["about", "who-we-are", "our-story", "company"]),
    ("services", ["service", "solution", "what-we-do", "offering", "expertise", "capabilit"]),
]
SKIP_EXTENSIONS = (
    ".pdf", ".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".zip",
    ".doc", ".docx", ".xls", ".xlsx", ".mp4", ".mp3",
)


class TempError(Exception):
    """Temporary problem (timeout, 5xx). Worth retrying on a later run."""


class PermError(Exception):
    """Permanent problem (404, offsite redirect). Don't retry."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def make_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(
        {
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
            "Accept-Language": "en",
        }
    )
    return session


def fetch(session: requests.Session, url: str) -> requests.Response:
    """GET with retries and exponential backoff. Raises TempError if all attempts fail."""
    last_problem = "unknown"
    for attempt in range(1, MAX_REQUEST_RETRIES + 1):
        try:
            resp = session.get(url, timeout=REQUEST_TIMEOUT, stream=True, allow_redirects=True)
            if resp.status_code == 429 or resp.status_code >= 500:
                last_problem = f"http_{resp.status_code}"
                resp.close()
            else:
                return resp
        except requests.RequestException as exc:
            last_problem = type(exc).__name__
        if attempt < MAX_REQUEST_RETRIES:
            time.sleep(2 ** attempt)
    raise TempError(last_problem)


def read_body(resp: requests.Response) -> bytes:
    """Read the response body, capped at MAX_BYTES."""
    chunks, size = [], 0
    for chunk in resp.iter_content(65536):
        chunks.append(chunk)
        size += len(chunk)
        if size > MAX_BYTES:
            break
    resp.close()
    return b"".join(chunks)


def load_robots(session: requests.Session, homepage: str) -> RobotFileParser | None:
    """Return a parsed robots.txt, or None if the site has none (everything allowed)."""
    resp = fetch(session, f"{homepage}/robots.txt")
    if resp.status_code == 200:
        text = read_body(resp).decode("utf-8", errors="replace")
        parser = RobotFileParser()
        parser.parse(text.splitlines())
        return parser
    resp.close()
    if 400 <= resp.status_code < 500:
        return None
    raise TempError(f"robots_http_{resp.status_code}")


def is_allowed(robots: RobotFileParser | None, url: str) -> bool:
    return True if robots is None else robots.can_fetch(ROBOTS_AGENT, url)


def pick_pages(html: bytes, base_url: str, domain: str) -> dict[str, str]:
    """From a page's links, choose the best URL for each page type."""
    soup = BeautifulSoup(html, "lxml")
    best: dict[str, tuple[int, str]] = {}      # page_type -> (path depth, url)

    for anchor in soup.find_all("a", href=True):
        href = anchor["href"].strip()
        if href.startswith(("mailto:", "tel:", "javascript:", "#")):
            continue

        parsed = urlparse(urljoin(base_url, href))
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            continue
        if registered_domain(parsed.hostname) != domain:
            continue                              # only stay on the company's own site
        if parsed.path.lower().endswith(SKIP_EXTENSIONS):
            continue

        url = parsed._replace(query="", fragment="").geturl()
        haystack = f"{parsed.path} {anchor.get_text(' ', strip=True)}".lower()
        depth = parsed.path.strip("/").count("/")  # shallower pages preferred

        for page_type, keywords in PAGE_RULES:
            if any(keyword in haystack for keyword in keywords):
                if page_type not in best or depth < best[page_type][0]:
                    best[page_type] = (depth, url)
                break

    return {page_type: url for page_type, (_, url) in best.items()}


# ---------------- Storage ----------------
def save_page(conn, domain: str, url: str, page_type: str, status: int, content: bytes) -> None:
    folder = RAW_DIR / domain
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{page_type}.html"
    path.write_bytes(content)

    conn.execute(
        """
        INSERT INTO pages (domain, url, page_type, http_status, file_path, fetched_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(domain, url) DO UPDATE SET
            page_type = excluded.page_type,
            http_status = excluded.http_status,
            file_path = excluded.file_path,
            fetched_at = excluded.fetched_at
        """,
        (domain, url, page_type, status, str(path.relative_to(DATA_DIR)), now_iso()),
    )
    conn.commit()


def crawl_domain(conn, session: requests.Session, row) -> tuple[str, str | None, list[str]]:
    """Returns (status, error, saved_page_types). Raises TempError / PermError."""
    domain = row["domain"]
    homepage = row["homepage_url"]

    robots = load_robots(session, homepage)
    delay = DELAY_SECONDS
    if robots is not None:
        crawl_delay = robots.crawl_delay(ROBOTS_AGENT)
        if crawl_delay:
            delay = min(max(delay, float(crawl_delay)), MAX_DELAY_SECONDS)

    if not is_allowed(robots, homepage + "/"):
        return "robots_blocked", "disallowed_by_robots", []

    time.sleep(delay)
    resp = fetch(session, homepage)
    if resp.status_code >= 400:
        resp.close()
        raise PermError(f"home_http_{resp.status_code}")

    final_domain = registered_domain(urlparse(resp.url).hostname or "")
    if final_domain != domain:
        resp.close()
        raise PermError(f"redirected_to_{final_domain}")

    if "html" not in resp.headers.get("Content-Type", "").lower():
        resp.close()
        raise PermError("home_not_html")

    final_url = resp.url
    home_html = read_body(resp)
    save_page(conn, domain, final_url, "home", resp.status_code, home_html)
    saved = ["home"]

    targets = pick_pages(home_html, final_url, domain)
    for page_type, url in targets.items():
        if url.rstrip("/") == final_url.rstrip("/"):
            continue
        if not is_allowed(robots, url):
            print(f"      skip {page_type}: disallowed by robots.txt")
            continue

        time.sleep(delay)
        try:
            page = fetch(session, url)
        except TempError as exc:
            print(f"      skip {page_type}: {exc}")
            continue

        if page.status_code == 200 and "html" in page.headers.get("Content-Type", "").lower():
            save_page(conn, domain, page.url, page_type, page.status_code, read_body(page))
            saved.append(page_type)
        else:
            print(f"      skip {page_type}: http {page.status_code}")
            page.close()

    return "crawled", None, saved


def select_domains(conn, limit: int, only_domain: str | None):
    if only_domain:
        return conn.execute("SELECT * FROM domains WHERE domain = ?", (only_domain,)).fetchall()
    return conn.execute(
        """
        SELECT * FROM domains
        WHERE status = 'discovered'
           OR (status = 'crawl_failed' AND retry_count < ?)
        ORDER BY retry_count, first_seen
        LIMIT ?
        """,
        (MAX_DOMAIN_ATTEMPTS, limit),
    ).fetchall()


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 4: crawl company websites")
    parser.add_argument("--limit", type=int, default=10, help="max domains this run")
    parser.add_argument("--domain", help="crawl one specific domain (ignores its status)")
    args = parser.parse_args()

    conn = get_connection()
    session = make_session()
    rows = select_domains(conn, args.limit, args.domain)

    if not rows:
        print("Nothing to crawl. Run stages/s2_clean_dedupe.py to add or restore domains.")
        return

    ok = failed = blocked = 0
    for index, row in enumerate(rows, start=1):
        domain = row["domain"]
        print(f"[{index}/{len(rows)}] {domain}")
        retries = row["retry_count"]

        try:
            status, error, saved = crawl_domain(conn, session, row)
            if status == "crawled":
                ok += 1
                print(f"      ok: {', '.join(saved)}")
            else:
                blocked += 1
                print(f"      {status}: {error}")
        except TempError as exc:
            status, error, saved = "crawl_failed", str(exc), []
            retries += 1
            failed += 1
            print(f"      failed (temporary, attempt {retries}/{MAX_DOMAIN_ATTEMPTS}): {exc}")
        except PermError as exc:
            status, error, saved = "crawl_failed", str(exc), []
            retries = MAX_DOMAIN_ATTEMPTS          # don't retry permanent failures
            failed += 1
            print(f"      failed (permanent): {exc}")
        except Exception as exc:                   # unexpected bug: log it, keep going
            status, error, saved = "crawl_failed", f"unexpected_{type(exc).__name__}", []
            retries += 1
            failed += 1
            print(f"      failed (unexpected): {exc!r}")

        conn.execute(
            """
            UPDATE domains
            SET status = ?, crawl_error = ?, retry_count = ?, last_crawled = ?
            WHERE domain = ?
            """,
            (status, error, retries, now_iso(), domain),
        )
        conn.commit()

    conn.close()
    print(f"\nDone. crawled: {ok}, robots-blocked: {blocked}, failed: {failed}")
    print(f"Raw HTML saved under {RAW_DIR}")


if __name__ == "__main__":
    main()