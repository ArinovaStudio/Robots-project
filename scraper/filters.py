import re, tldextract
from urllib.parse import urlparse

_extract = tldextract.TLDExtract(suffix_list_urls=(), include_psl_private_domains=True)

BLOCKED_DOMAINS = {
    "google.com", "bing.com", "duckduckgo.com", "yahoo.com", "wikipedia.org",
    "wikimedia.org", "quora.com", "reddit.com", "stackoverflow.com",
    "britannica.com", "microsoft.com", "hp.com", "ninite.com", "zhihu.com",
    
    "geeksforgeeks.org", "computerhope.com", "simplilearn.com",
    "mygreatlearning.com", "w3schools.com", "tutorialspoint.com",
    
    "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com",
    "youtube.com", "pinterest.com", "medium.com", "substack.com", "tiktok.com",
    "github.com", "gitlab.com",
    
    "clutch.co", "goodfirms.co", "g2.com", "capterra.com", "trustpilot.com",
    "sulekha.com", "justdial.com", "indiamart.com", "yellowpages.com",
    "crunchbase.com", "tracxn.com", "zaubacorp.com", "ambitionbox.com",
    "glassdoor.com", "glassdoor.co.in", "designrush.com", "topdevelopers.co",
    "themanifest.com", "sortlist.com", "upcity.com", "appfutura.com",
    "startupblink.com", "indianstartupmap.com", "startuplanes.com",
    "beststartup.in", "desi.net", "echai.ventures", "aistartupquest.com",
    "bangalorestartupmap.com", "mobileappdaily.com",
    
    "indeed.com", "naukri.com", "monster.com", "shine.com", "foundit.in",
    "internshala.com", "wellfound.com",
    
    "indiatimes.com", "forbes.com", "techcrunch.com", "yourstory.com",
    "inc42.com", "deccanherald.com", "analyticsinsight.net",
    "analyticsindiamag.com",
}

BLOCKED_SUFFIXES = {"gov.in", "nic.in", "ac.in", "edu.in", "res.in", "gov", "edu", "mil"}

ARTICLE_PATTERN = re.compile(
    r"\b(top|best)\s+\d+|\b\d+\s+(best|top)\b|\blist of\b|\bcompanies in\b"
    r"|\bcourses?\b|\btutorials?\b|\bwhat is\b|\bdefinition\b",
    re.IGNORECASE,
)

CJK_PATTERN = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")

def registered_domain(hostname: str) -> str | None:
    ext = _extract(hostname)
    if not ext.domain or not ext.suffix:
        return None
    return f"{ext.domain}.{ext.suffix}".lower()


def normalize(url: str) -> tuple[str, str] | None:
    # return (domain, homepage_url), or None if the URL is unusable.
    try:
        parsed = urlparse(url)
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return None
    domain = registered_domain(parsed.hostname)
    if domain is None:
        return None
    return domain, f"https://{domain}"


def reject_reason(domain: str, title: str) -> str | None:
    if domain in BLOCKED_DOMAINS: return "blocked_domain"    
    if _extract(domain).suffix in BLOCKED_SUFFIXES: return "blocked_suffix"
    if len(CJK_PATTERN.findall(title or "")) >= 3: return "non_english_title"
    if ARTICLE_PATTERN.search(title or ""): return "article_or_list_title"
    
    return None