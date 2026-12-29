import time, requests

TIMEOUT = 20
RETRIES = 3


class ProviderError(Exception):
    pass


def _tavily(key, query, limit):
    return ("https://api.tavily.com/search", {"Authorization": f"Bearer {key}"},
            {"query": query, "max_results": limit, "country": "india"})


def _serper(key, query, limit):
    return ("https://google.serper.dev/search", {"X-API-KEY": key},
            {"q": query, "gl": "in", "num": 10})


def _exa(key, query, limit):
    return ("https://api.exa.ai/search", {"x-api-key": key},
            {"query": query, "numResults": limit, "category": "company", "userLocation": "IN"})


# To add a provider: request builder, results key, url key. Also list it in lib/scraper.ts
PROVIDERS = {
    "tavily": (_tavily, "results", "url"),
    "serper": (_serper, "organic", "link"),
    "exa": (_exa, "results", "url"),
}


def _explain(name, status, text):
    if status in (401, 403):
        reason = "rejected the API key. Check that it is correct and still active"
    elif status in (402, 432, 433) or "credit" in text.lower():
        reason = "has no credits left or the plan limit is reached"
    elif status == 429:
        reason = "is rate limiting requests. Wait a few minutes and try again"
    elif status >= 500:
        reason = "is having server problems. Try again later"
    else:
        reason = "refused the request"
    return f"{name.title()} {reason} (HTTP {status}: {text[:200]})"


def search(name, key, query, limit=20):
    build, results_key, url_key = PROVIDERS[name]
    url, headers, body = build(key, query, limit)

    for attempt in range(1, RETRIES + 1):
        try:
            resp = requests.post(url, json=body, headers=headers, timeout=TIMEOUT)
        except requests.RequestException as exc:
            problem = f"Could not reach {name.title()} ({type(exc).__name__}). Check the server's internet connection"
        else:
            if resp.ok:
                return [{"title": (r.get("title") or "").strip(), "url": r.get(url_key) or ""}
                        for r in resp.json().get(results_key, [])]
            problem = _explain(name, resp.status_code, resp.text)
            if resp.status_code != 429 and resp.status_code < 500:
                break
        if attempt < RETRIES:
            time.sleep(2 ** attempt)

    raise ProviderError(problem)
