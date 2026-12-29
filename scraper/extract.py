import argparse, html as html_lib, json, re, shutil, sys, phonenumbers, trafilatura
from dataclasses import dataclass, field
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path
from urllib.parse import unquote, urljoin
from bs4 import BeautifulSoup
from pydantic import BaseModel, field_validator
from db import DATA_DIR, get_connection
from filters import registered_domain

RAW_DIR = DATA_DIR / "raw"

MAX_TEXT_CHARS = 150_000
PAGE_PRIORITY = ["contact", "home", "about", "services"]   # where to look first
META_KEYS = {"description", "og:description", "twitter:description", "og:site_name", "application-name"}

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}")
EMAIL_FULL = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$")

BAD_EMAIL_DOMAINS = {
    "example.com", "domain.com", "yourdomain.com", "email.com", "test.com",
    "sentry.io", "wixpress.com", "sentry.wixpress.com", "sentry-next.wixpress.com",
}
BAD_EMAIL_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".css", ".js")

FREE_EMAIL = {
    "gmail.com", "yahoo.com", "yahoo.in", "outlook.com", "hotmail.com",
    "rediffmail.com", "protonmail.com", "proton.me", "icloud.com", "live.com",
}

PREFERRED_LOCALS = {
    "info", "contact", "hello", "sales", "support", "enquiry", "inquiry",
    "business", "admin", "care", "mail", "office",
}

PIN_RE = re.compile(r"\b[1-9]\d{5}\b")                      # Indian PIN code
ADDRESS_WORDS = re.compile(
    r"\b(road|rd|street|st|floor|nagar|sector|plot|near|opp|opposite|building|bldg|"
    r"tower|complex|block|colony|marg|chowk|park|office|phase|lane|bypass|plaza|"
    r"square|enclave|vihar|extension|apartment|suite|avenue)\b",
    re.IGNORECASE,
)
ADDRESS_LABEL_LINES = {
    "address", "address:", "our office", "head office", "office", "location",
    "contact us", "find us", "visit us",
}

TITLE_SPLIT = re.compile(r"\s*[|•·»–—]\s*|\s+-\s+|:\s+")

GENERIC_HEADINGS = {
    "services", "our services", "contact us", "get in touch", "about us",
    "why choose us", "our clients", "testimonials", "our work", "portfolio",
    "our process", "faq", "faqs", "blog", "home", "menu", "let's talk",
    "lets talk", "our approach", "what we do", "our expertise",
    "industries we serve", "technologies", "request a quote", "get a quote",
    "subscribe", "newsletter", "quick links", "follow us", "our solutions",
    "solutions",
}
GENERIC_PARTS = ("contact", "copyright", "subscribe", "follow us", "quick link", "all rights")

CITIES = [
    "Gwalior", "Indore", "Bhopal", "Jabalpur", "Ujjain", "New Delhi", "Delhi",
    "Noida", "Greater Noida", "Gurgaon", "Gurugram", "Faridabad", "Ghaziabad",
    "Mumbai", "Navi Mumbai", "Thane", "Pune", "Bengaluru", "Bangalore",
    "Hyderabad", "Chennai", "Kolkata", "Ahmedabad", "Surat", "Vadodara",
    "Rajkot", "Jaipur", "Lucknow", "Kanpur", "Agra", "Varanasi", "Nagpur",
    "Nashik", "Chandigarh", "Mohali", "Ludhiana", "Amritsar", "Dehradun",
    "Kochi", "Coimbatore", "Thiruvananthapuram", "Mysuru", "Visakhapatnam",
    "Raipur", "Patna", "Ranchi", "Bhubaneswar", "Guwahati", "Bombay",
]
CITY_ALIASES = {"bangalore": "Bengaluru", "gurgaon": "Gurugram", "bombay": "Mumbai"}

CITY_RE = re.compile(
    r"\b(" + "|".join(re.escape(c) for c in sorted(CITIES, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)

COUNTRY_CODES = {
    "IN": "India", "IND": "India", "US": "United States", "USA": "United States",
    "GB": "United Kingdom", "UK": "United Kingdom", "AE": "United Arab Emirates",
    "CA": "Canada", "AU": "Australia", "SG": "Singapore",
}

# Simple keyword-based categories. Crude on purpose; improve the lists as you see data.
CATEGORY_KEYWORDS = {
    "AI / Machine Learning": [
        "ai", "artificial intelligence", "machine learning", "generative ai",
        "llm", "computer vision", "deep learning", "chatbot",
    ],
    "Mobile App Development": ["mobile app", "android", "ios app", "app development", "flutter", "react native"],
    "Web Development": ["web development", "website development", "web design", "website design", "wordpress"],
    "Software Development": ["software development", "custom software", "software solutions", "software company", "erp", "crm"],
    "Cloud / DevOps": ["cloud", "devops", "aws", "azure", "kubernetes"],
    "Cybersecurity": ["cybersecurity", "cyber security", "penetration testing", "vapt", "security audit"],
    "Data & Analytics": ["data analytics", "data science", "big data", "business intelligence", "power bi"],
    "Digital Marketing / SEO": ["digital marketing", "seo", "social media marketing", "ppc"],
    "IT Consulting / Services": ["it services", "it consulting", "it solutions", "managed services", "outsourcing", "staffing"],
    "E-commerce": ["ecommerce", "e-commerce", "shopify", "magento", "woocommerce"],
    "Blockchain / Web3": ["blockchain", "web3", "smart contract"],
    "Game Development": ["game development", "unity"],
}
CATEGORY_PATTERNS = {
    cat: re.compile(r"\b(?:" + "|".join(re.escape(k) for k in kws) + r")\b", re.IGNORECASE)
    for cat, kws in CATEGORY_KEYWORDS.items()
}

# pages that are not a real company homepage.
WALL_PATTERN = re.compile(
    r"javascript is (?:disabled|required)|enable javascript|enable cookies|access denied|"
    r"just a moment|verify you are (?:a )?human|are you a robot|captcha|attention required|"
    r"403 forbidden|404 not found|page not found|checking your browser",
    re.IGNORECASE,
)

# news/media, governments and reference sites.
NOT_COMPANY_PATTERN = re.compile(
    r"\b(news|headlines|newspaper|member countries|ministry of|government of|encyclopedia)\b",
    re.IGNORECASE,
)

# headings that are interface text, not services.
UI_HEADING = re.compile(
    r"login|log in|sign in|sign up|credits?|upgrad|cart|account|search|cookie|privacy|terms|"
    r"explore|view all|learn more|read more|trusted by|landscape|optional|heading|"
    r"\[|\]|\d|%|\$|\?|!",
    re.IGNORECASE,
)

YEAR_RE = re.compile(
    r"\b(?:founded|established|incorporated|since|est\.?)\s*(?:in|on)?\s*(?:[A-Za-z]+\s+)?(?:\d{1,2},?\s+)?((?:19|20)\d{2})\b",
    re.IGNORECASE,
)
SIZE_RE = re.compile(
    r"\b(\d[\d,]{0,5})\s*\+?\s*(?:full[- ]time\s+)?"
    r"(?:employees|team members|professionals|experts|engineers|developers|specialists|people)\b"
    r"|\bteam of (\d[\d,]{0,5})\b",
    re.IGNORECASE,
)

TYPE_KEYWORDS = {
    "SaaS": re.compile(r"\bsaas\b|software as a service|cloud[- ]based platform|\bsubscription platform\b|\bour platform\b", re.I),
    "Agency": re.compile(r"\bagency\b|digital marketing|\bseo\b|branding|advertis|creative studio|web design|social media marketing|\bconsultancy\b|\bconsulting\b|outsourc|staffing|\bstudio\b", re.I),
    "Startup": re.compile(r"\bstart-?ups?\b|early[- ]stage|seed[- ]funded", re.I),
    "Enterprise": re.compile(r"multinational|fortune 500|global presence|offices in \d+|\bconglomerate\b", re.I),
}
TYPE_PRIORITY = ["SaaS", "Agency", "Enterprise", "Startup"]

ORG_TYPE_HINTS = ("organization", "business", "corporation", "company", "service", "store")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(text or "")).strip()


class CompanyRecord(BaseModel):
    domain: str
    name: str
    website: str
    description: str | None = None
    category: str | None = None
    services: str | None = None
    emails: list[str] = []
    phones: list[str] = []
    address: str | None = None
    city: str | None = None
    country: str | None = None
    description_source: str | None = None
    email_source: str | None = None
    phone_source: str | None = None
    address_source: str | None = None
    year_established: int | None = None
    size: int | None = None
    company_type: str | None = None
    logo_url: str | None = None
    banner_url: str | None = None

    @field_validator("year_established")
    @classmethod
    def check_year(cls, value):
        if value is None:
            return None
        return value if 1900 <= value <= datetime.now().year else None

    @field_validator("size")
    @classmethod
    def check_size(cls, value):
        if value is None:
            return None
        return value if 1 <= value <= 1_000_000 else None

    @field_validator("logo_url", "banner_url")
    @classmethod
    def check_url(cls, value):
        if value and value.startswith(("http://", "https://")) and len(value) <= 500:
            return value
        return None

    @field_validator("description", "category", "services", "address", "city", "country", mode="before")
    @classmethod
    def blank_to_none(cls, value):
        if value is None:
            return None
        return clean(str(value)) or None

    @field_validator("description")
    @classmethod
    def limit_description(cls, value):
        return value[:500] if value else value

    @field_validator("name")
    @classmethod
    def check_name(cls, value):
        value = clean(value)
        if len(value) < 2:
            raise ValueError("name too short")
        return value[:120]

    @field_validator("emails")
    @classmethod
    def check_emails(cls, value):
        good: list[str] = []
        for email in value:
            email = email.lower().strip()
            if EMAIL_FULL.match(email) and email not in good:
                good.append(email)
        return good[:3]

    @field_validator("phones")
    @classmethod
    def limit_phones(cls, value):
        return value[:3]


@dataclass
class PageData:
    url: str
    title: str
    meta: dict
    jsonld_orgs: list
    mailtos: list
    tels: list
    cf_emails: list
    address_tags: list
    headings: list
    text: str
    html: bytes
    og_image: str | None = None
    logo_candidates: list = field(default_factory=list)


def decode_cfemail(hex_string: str) -> str | None:
    """Cloudflare hides emails as hex in data-cfemail; first byte is the XOR key."""
    try:
        data = bytes.fromhex(hex_string)
        key = data[0]
        return bytes(b ^ key for b in data[1:]).decode("utf-8")
    except (ValueError, IndexError, UnicodeDecodeError):
        return None


def iter_dicts(node):
    if isinstance(node, dict):
        yield node
        
        for value in node.values():
            yield from iter_dicts(value)
    
    elif isinstance(node, list):
        for value in node:
            yield from iter_dicts(value)


def extract_jsonld_orgs(soup: BeautifulSoup) -> list[dict]:
    orgs = []
    
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or script.get_text())
        except (ValueError, TypeError):
            continue
        
        for item in iter_dicts(data):
            kind = item.get("@type")
            kinds = kind if isinstance(kind, list) else [kind]
            kind_text = " ".join(str(k) for k in kinds if k).lower()
            
            if any(h in kind_text for h in ORG_TYPE_HINTS) and any(k in item for k in ("name", "telephone", "email", "address")):
                orgs.append(item)
    
    return orgs


def parse_page(html: bytes, url: str) -> PageData:
    soup = BeautifulSoup(html, "lxml")
    title = clean(soup.title.get_text()) if soup.title else ""
    meta = {}
    
    for tag in soup.find_all("meta"):
        key = (tag.get("name") or tag.get("property") or "").lower()
        content = tag.get("content")
        
        if key in META_KEYS and content:
            meta.setdefault(key, clean(content))

    orgs = extract_jsonld_orgs(soup)
    mailtos, tels = [], []
    
    for anchor in soup.find_all("a", href=True):
        href = anchor["href"].strip()
        lowered = href.lower()
        
        if lowered.startswith("mailto:"):
            mailtos.append(unquote(href[7:]).split("?")[0].strip())
        
        elif lowered.startswith("tel:"):
            tels.append(unquote(href[4:]).strip())

    cf_emails = [
        decoded
        for tag in soup.find_all(attrs={"data-cfemail": True})
        if (decoded := decode_cfemail(tag["data-cfemail"]))
    ]
    address_tags = [clean(t.get_text(" ", strip=True)) for t in soup.find_all("address")]
    headings = [clean(h.get_text(" ", strip=True)) for h in soup.find_all(["h1", "h2", "h3"])]

    og_image = None
    
    for tag in soup.find_all("meta"):
        if (tag.get("property") or tag.get("name") or "").lower() in ("og:image", "twitter:image") and tag.get("content"):
            og_image = urljoin(url, tag["content"].strip())
            break

    logos = []
    
    for org in orgs:
        logo = org.get("logo")
        
        if isinstance(logo, dict):
            logo = logo.get("url")

        if isinstance(logo, str) and logo.strip():
            logos.append(urljoin(url, logo.strip()))
    
    for img in soup.find_all("img", src=True):
        hint = " ".join([img.get("alt") or "", " ".join(img.get("class") or []), img["src"]]).lower()
        
        if "logo" in hint and not img["src"].startswith("data:"):
            logos.append(urljoin(url, img["src"].strip()))
    
    for link in soup.find_all("link", href=True):
        rel = " ".join(link.get("rel") or []).lower()
        
        if "apple-touch-icon" in rel:
            logos.append(urljoin(url, link["href"].strip()))
    
    for link in soup.find_all("link", href=True):
        rel = " ".join(link.get("rel") or []).lower()
        
        if rel in ("icon", "shortcut icon"):
            logos.append(urljoin(url, link["href"].strip()))

    for tag in soup(["script", "style", "noscript", "template", "svg"]):
        tag.decompose()
    
    text = soup.get_text("\n", strip=True)[:MAX_TEXT_CHARS]

    return PageData(url, title, meta, orgs, mailtos, tels, cf_emails, address_tags, headings, text, html, og_image, logos)


def org_value(orgs: list[dict], key: str) -> str | None:
    for org in orgs:
        value = org.get(key)
        if isinstance(value, str) and value.strip():
            return clean(value)
    
    return None


def squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def clean_name(text: str) -> str:
    return re.sub(r"[®™©]", "", clean(text)).strip(" .,-|:•·»–—")[:120]


def pick_name(domain: str, home: PageData) -> str:
    label = squash(domain.split(".")[0])
    json_name = org_value(home.jsonld_orgs, "name")
    primary = [x for x in (json_name, home.meta.get("og:site_name"), home.meta.get("application-name")) if x]
    candidates = primary + [seg for seg in TITLE_SPLIT.split(home.title) if seg.strip()]

    best, best_score = None, 0.0
    
    for index, candidate in enumerate(candidates):
        squashed = squash(candidate)
        
        if len(squashed) < 2:
            continue
        score = SequenceMatcher(None, squashed, label).ratio()
        
        if len(squashed) >= 4 and len(label) >= 4 and (squashed in label or label in squashed):
            overlap = min(len(squashed), len(label)) / max(len(squashed), len(label))
            score = max(score, 0.5 + 0.5 * overlap)
        score -= index * 0.001
        
        if score > best_score:
            best, best_score = candidate, score

    if best and best_score >= 0.45:
        return clean_name(best)
    
    if primary:
        return clean_name(primary[0])
    
    return domain.split(".")[0].replace("-", " ").title()


def pick_description(home: PageData) -> str | None:
    for key in ("description", "og:description", "twitter:description"):
        value = home.meta.get(key)
        if value and len(value) >= 20 and not WALL_PATTERN.search(value):
            return value
    value = org_value(home.jsonld_orgs, "description")
    
    if value and len(value) >= 20 and not WALL_PATTERN.search(value):
        return value
    
    try:
        text = trafilatura.extract(home.html, include_comments=False, include_tables=False)
    except Exception:
        text = None
    
    if text and not WALL_PATTERN.search(text):
        return clean(text)[:300]
    
    return None


def pick_services(pages: dict[str, PageData]) -> str | None:
    page = pages.get("services")
    
    if not page:
        return None
    found, seen = [], set()
    
    for heading in page.headings:
        lowered = heading.lower().strip(" .:!?")
        if not (1 <= len(heading.split()) <= 6) or len(heading) > 60:
            continue
        
        if lowered in GENERIC_HEADINGS or any(part in lowered for part in GENERIC_PARTS):
            continue
        
        if UI_HEADING.search(heading):
            continue
        
        if lowered in seen:
            continue
        
        seen.add(lowered)
        found.append(heading)
        
        if len(found) == 10:
            break
    
    return "; ".join(found) or None


def classify(text: str) -> str | None:
    scores = {cat: len(pattern.findall(text)) for cat, pattern in CATEGORY_PATTERNS.items()}
    top = sorted((c for c, s in scores.items() if s > 0), key=lambda c: -scores[c])[:2]
    
    return "; ".join(top) or None


def normalize_email(raw: str) -> str | None:
    email = raw.strip().strip(".,;:<>()[]").lower()
    
    if not EMAIL_FULL.match(email) or len(email) > 80:
        return None
    
    if email.endswith(BAD_EMAIL_SUFFIXES) or email.split("@", 1)[1] in BAD_EMAIL_DOMAINS:
        return None
    
    return email


def collect_emails(pages: dict[str, PageData], domain: str) -> list[tuple[str, str]]:
    seen: set[str] = set()
    candidates: list[tuple[int, str, str]] = []

    for page_type in PAGE_PRIORITY:
        page = pages.get(page_type)
        
        if not page:
            continue
        raws: list[str] = []
        
        for mailto in page.mailtos:
            raws += EMAIL_RE.findall(mailto)
        
        for decoded in page.cf_emails:
            raws += EMAIL_RE.findall(decoded)
        
        for org in page.jsonld_orgs:
            if org.get("email"):
                raws += EMAIL_RE.findall(str(org["email"]))
        
        raws += EMAIL_RE.findall(page.text)

        for raw in raws:
            email = normalize_email(raw)
            
            if not email or email in seen:
                continue
            
            email_domain = email.split("@", 1)[1]
            same_site = registered_domain(email_domain) == domain
            
            if not (same_site or email_domain in FREE_EMAIL):
                continue
            
            seen.add(email)
            score = (2 if same_site else 0) + (1 if email.split("@")[0] in PREFERRED_LOCALS else 0)
            candidates.append((score, email, page.url))

    candidates.sort(key=lambda c: -c[0])           # stable: keeps page order within a score
    return [(email, url) for _, email, url in candidates]


def collect_phones(pages: dict[str, PageData]) -> list[tuple[str, str]]:
    fmt = phonenumbers.PhoneNumberFormat
    seen: set[str] = set()
    found: list[tuple[str, str]] = []

    def add(number, source: str) -> None:
        key = phonenumbers.format_number(number, fmt.E164)
        
        if key in seen:
            return
        
        seen.add(key)
        found.append((phonenumbers.format_number(number, fmt.INTERNATIONAL), source))

    for page_type in PAGE_PRIORITY:
        page = pages.get(page_type)
        
        if not page:
            continue
        
        raws = list(page.tels) + [str(o["telephone"]) for o in page.jsonld_orgs if o.get("telephone")]
        
        for raw in raws:
            try:
                number = phonenumbers.parse(raw, "IN")
            except phonenumbers.NumberParseException:
                continue
            
            if phonenumbers.is_valid_number(number):
                add(number, page.url)
        
        for match in phonenumbers.PhoneNumberMatcher(page.text, "IN", leniency=phonenumbers.Leniency.VALID):
            add(match.number, page.url)
    
    return found


@dataclass
class AddressResult:
    text: str
    city: str | None
    country: str | None
    source: str


def looks_like_address(text: str) -> bool:
    if not (10 <= len(text) <= 300):
        return False
    has_pin = PIN_RE.search(text)
    has_word = ADDRESS_WORDS.search(text)
    commas = text.count(",")
    return bool((has_pin and (has_word or commas >= 1)) or (has_word and commas >= 2 and re.search(r"\d", text)))


def jsonld_address(address) -> tuple[str, str | None, str | None] | None:
    if isinstance(address, list):
        address = address[0] if address else None
    if isinstance(address, str):
        text = clean(address)
        return (text, None, None) if text else None
    if isinstance(address, dict):
        country = address.get("addressCountry")
        if isinstance(country, dict):
            country = country.get("name")
        parts = [address.get(k) for k in ("streetAddress", "addressLocality", "addressRegion", "postalCode")]
        parts = [clean(str(p)) for p in parts if p]
        if country:
            parts.append(clean(str(country)))
        if not parts:
            return None
        locality = clean(str(address["addressLocality"])) if address.get("addressLocality") else None
        return ", ".join(parts), locality, (str(country) if country else None)
    return None


def address_from_text(text: str) -> str | None:
    """Find a line with an Indian PIN code and glue on the short lines just above it."""
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if not PIN_RE.search(line):
            continue
        pieces = [line.strip()]
        if len(pieces[0]) < 40:
            for back in (1, 2):
                if i - back >= 0:
                    previous = lines[i - back].strip()
                    if previous.lower() in ADDRESS_LABEL_LINES or len(previous) > 120:
                        break
                    pieces.insert(0, previous)
        candidate = ", ".join(pieces)
        if looks_like_address(candidate):
            return candidate[:300]
    return None


def find_address(pages: dict[str, PageData]) -> AddressResult | None:
    order = [p for p in ("contact", "home", "about") if p in pages]
    for page_type in order:                                      # 1. structured data
        page = pages[page_type]
        for org in page.jsonld_orgs:
            result = jsonld_address(org.get("address"))
            if result:
                return AddressResult(result[0][:300], result[1], result[2], page.url)
    for page_type in order:                                      # 2. <address> tags
        page = pages[page_type]
        for tag_text in page.address_tags:
            if looks_like_address(tag_text):
                return AddressResult(tag_text[:300], None, None, page.url)
    for page_type in order:                                      # 3. PIN code heuristic
        page = pages[page_type]
        text = address_from_text(page.text)
        if text:
            return AddressResult(text, None, None, page.url)
    return None


def detect_city(text: str) -> str | None:
    match = CITY_RE.search(text or "")
    if not match:
        return None
    name = match.group(1).lower()
    return CITY_ALIASES.get(name, name.title())


def find_year(pages: dict[str, PageData]) -> int | None:
    for page in pages.values():
        value = org_value(page.jsonld_orgs, "foundingDate")
        if value and (m := re.search(r"(?:19|20)\d{2}", value)):
            return int(m.group())
    for page_type in ("about", "home", "contact"):
        page = pages.get(page_type)
        if page and (m := YEAR_RE.search(page.text)):
            return int(m.group(1))
    return None


def find_size(pages: dict[str, PageData]) -> int | None:
    for page in pages.values():
        for org in page.jsonld_orgs:
            raw = org.get("numberOfEmployees")
            if isinstance(raw, dict):
                raw = raw.get("value") or raw.get("maxValue") or raw.get("minValue")
            if raw and (m := re.search(r"\d[\d,]*", str(raw))):
                return int(m.group().replace(",", ""))
    for page_type in ("about", "home"):
        page = pages.get(page_type)
        if page and (m := SIZE_RE.search(page.text)):
            return int((m.group(1) or m.group(2)).replace(",", ""))
    return None


def find_type(pages: dict[str, PageData], name: str, description: str,
              size: int | None, year: int | None) -> str | None:
    home, about = pages.get("home"), pages.get("about")
    identity = [name, description or ""]
    if home:
        identity += [home.title, home.meta.get("description", "")]
    if about:
        identity.append(about.text[:1500])
    text = " ".join(identity)

    scores = {t: len(TYPE_KEYWORDS[t].findall(text)) for t in TYPE_PRIORITY}
    if size and size >= 500:
        scores["Enterprise"] += 3
    if year and year >= datetime.now().year - 6 and not (size and size >= 250):
        scores["Startup"] += 1

    best = max(TYPE_PRIORITY, key=lambda t: (scores[t], -TYPE_PRIORITY.index(t)))
    return best if scores[best] > 0 else None


def find_images(pages: dict[str, PageData]) -> tuple[str | None, str | None]:
    logo = next((u for p in pages.values() for u in p.logo_candidates), None)
    home = pages.get("home")
    banner = home.og_image if home else None
    if banner == logo:
        banner = None
    return logo, banner


def build_record(domain: str, homepage: str, pages: dict[str, PageData]) -> CompanyRecord:
    home = pages.get("home")
    if home is None:
        raise ValueError("no_home_page")

    probe = f"{home.title} {home.meta.get('description', '')} {home.text[:600]}"
    if WALL_PATTERN.search(probe):
        raise ValueError("blocked_or_javascript_wall")
    if NOT_COMPANY_PATTERN.search(f"{home.title} {home.meta.get('description', '')}"):
        raise ValueError("not_a_company (news, government or reference site)")

    emails = collect_emails(pages, domain)
    phones = collect_phones(pages)
    address = find_address(pages)
    description = pick_description(home)
    services = pick_services(pages)
    category = classify(" ".join(filter(None, [home.title, description, services])))

    city = None
    country = None
    if address:
        city = address.city or detect_city(address.text)
        if city:
            city = CITY_ALIASES.get(city.lower(), city)
        if address.country:
            country = COUNTRY_CODES.get(address.country.strip().upper(), address.country.strip())
    if not country:
        india_signals = bool(city and city in {CITY_ALIASES.get(c.lower(), c.title()) for c in CITIES})
        india_signals = india_signals or bool(phones and phones[0][0].startswith("+91"))
        india_signals = india_signals or domain.endswith(".in")
        country = "India" if india_signals else None

    name = pick_name(domain, home)
    logo_url, banner_url = find_images(pages)

    year = find_year(pages)
    size = find_size(pages)

    return CompanyRecord(
        domain=domain,
        name=name,
        website=homepage,
        description=description,
        category=category,
        services=services,
        emails=[e for e, _ in emails],
        phones=[p for p, _ in phones],
        address=address.text if address else None,
        city=city,
        country=country,
        description_source=home.url if description else None,
        email_source=emails[0][1] if emails else None,
        phone_source=phones[0][1] if phones else None,
        address_source=address.source if address else None,
        year_established=year,
        size=size,
        company_type=find_type(pages, name, description, size, year),
        logo_url=logo_url,
        banner_url=banner_url,
    )


def extraction_status(record: CompanyRecord) -> str:
    has_contact = bool(record.emails or record.phones or record.address)
    if record.description and has_contact:
        return "ok"
    if record.description or has_contact:
        return "partial"
    return "minimal"


COMPANY_FIELDS = [
    "name", "website", "description", "category", "services", "emails", "phones",
    "address", "city", "country", "description_source", "email_source",
    "phone_source", "address_source", "year_established", "size", "company_type",
    "logo_url", "banner_url",
]


def save_company(conn, record: CompanyRecord, status: str) -> None:
    now = now_iso()
    params = record.model_dump()
    params["emails"] = "; ".join(record.emails) or None
    params["phones"] = "; ".join(record.phones) or None
    params.update(collected_at=now, last_checked=now, extraction_status=status)

    columns = ["domain"] + COMPANY_FIELDS + ["collected_at", "last_checked", "extraction_status"]
    updates = COMPANY_FIELDS + ["last_checked", "extraction_status"]   # collected_at stays as first seen
    sql = (
        f"INSERT INTO companies ({', '.join(columns)}) "
        f"VALUES ({', '.join(':' + c for c in columns)}) "
        f"ON CONFLICT(domain) DO UPDATE SET {', '.join(f'{c} = excluded.{c}' for c in updates)}"
    )
    conn.execute(sql, params)


def load_pages(conn, domain: str) -> dict[str, PageData]:
    rows = conn.execute(
        "SELECT url, page_type, file_path FROM pages "
        "WHERE domain = ? AND file_path IS NOT NULL ORDER BY fetched_at",
        (domain,),
    ).fetchall()
    pages: dict[str, PageData] = {}
    for row in rows:
        path = DATA_DIR / row["file_path"]
        if path.exists():
            pages[row["page_type"]] = parse_page(path.read_bytes(), row["url"])
    if not pages:
        raise ValueError("no_saved_html")
    return pages


def delete_html(conn, domain: str) -> None:
    shutil.rmtree(RAW_DIR / domain, ignore_errors=True)
    conn.execute("UPDATE pages SET file_path = NULL WHERE domain = ?", (domain,))


def select_domains(conn, limit: int, only_domain: str | None, redo: bool):
    if only_domain:
        return conn.execute("SELECT * FROM domains WHERE domain = ?", (only_domain,)).fetchall()
    statuses = ("crawled", "extracted", "extract_failed") if redo else ("crawled",)
    marks = ", ".join("?" for _ in statuses)
    return conn.execute(
        f"SELECT * FROM domains WHERE status IN ({marks}) ORDER BY first_seen LIMIT ?",
        (*statuses, limit),
    ).fetchall()


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 5: extract company data from saved HTML")
    parser.add_argument("--limit", type=int, default=100000, help="max domains this run")
    parser.add_argument("--domain", help="extract one specific domain")
    parser.add_argument("--redo", action="store_true", help="include already-extracted domains")
    parser.add_argument("--delete-html", action="store_true", help="delete saved HTML after extraction")
    args = parser.parse_args()

    conn = get_connection()
    rows = select_domains(conn, args.limit, args.domain, args.redo)
    if not rows:
        print("Nothing to extract. Run stages/s4_crawl.py first (or use --redo).")
        return

    for index, row in enumerate(rows, start=1):
        domain = row["domain"]
        try:
            pages = load_pages(conn, domain)
            record = build_record(domain, row["homepage_url"], pages)
            status = extraction_status(record)
            save_company(conn, record, status)
            conn.execute(
                "UPDATE domains SET status = 'extracted', extract_error = NULL WHERE domain = ?",
                (domain,),
            )
            if args.delete_html:
                delete_html(conn, domain)
            conn.commit()
            print(
                f"[{index}/{len(rows)}] {domain} -> {status} | {record.name} | "
                f"{len(record.emails)} email(s), {len(record.phones)} phone(s) | "
                f"{record.city or '-'} | {record.category or '-'}"
            )
        except Exception as exc:                       # one bad site must not stop the run
            conn.execute(
                "UPDATE domains SET status = 'extract_failed', extract_error = ? WHERE domain = ?",
                (f"{type(exc).__name__}: {exc}"[:200], domain),
            )
            conn.commit()
            print(f"[{index}/{len(rows)}] {domain} -> FAILED: {type(exc).__name__}: {exc}")

    summary = conn.execute(
        """
        SELECT extraction_status, COUNT(*) AS n,
               SUM(emails IS NOT NULL) AS with_email,
               SUM(phones IS NOT NULL) AS with_phone,
               SUM(address IS NOT NULL) AS with_address
        FROM companies GROUP BY extraction_status
        """
    ).fetchall()
    print("\nSummary (all rows in companies table):")
    for r in summary:
        print(f"  {r['extraction_status']:8} {r['n']:4} companies | "
              f"email {r['with_email']} | phone {r['with_phone']} | address {r['with_address']}")
    conn.close()


if __name__ == "__main__":
    main()