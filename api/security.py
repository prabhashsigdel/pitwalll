"""Request guards and security headers for the API and the site it serves.

- A per-visitor rate limit on the endpoints that run a simulation (what-if, best strategy,
  traffic). They cost a second or so of CPU each, and the free hosting plan has one CPU, so
  a script hammering them could otherwise slow the site for everyone.
- A cap on request bodies: the only body the API takes is a what-if plan of a few hundred bytes.
- Standard security headers on every response, and a content security policy on pages.
"""

import base64
import hashlib
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

HEAVY = re.compile(r"^/api/(sim/whatif|sim/best/|races/\d+/traffic)")
MAX_BODY_BYTES = 16 * 1024
# A visitor dragging a pit stop sends a what-if every ~300 ms while they drag, so the bucket
# allows a burst of 40 and then 1 every half second: plenty for a person, a ceiling for a script.
BURST = 40
REFILL_PER_S = 2.0
MAX_TRACKED = 10_000  # visitors remembered at once; idle ones are dropped first


@dataclass
class RateLimiter:
    """Token bucket per visitor. `enabled` lets the tests switch it off."""
    burst: int = BURST
    refill_per_s: float = REFILL_PER_S
    enabled: bool = True
    _buckets: dict[str, tuple[float, float]] = field(default_factory=dict)  # key -> (tokens, last seen)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def allow(self, key: str, now: float | None = None) -> bool:
        if not self.enabled:
            return True
        now = time.monotonic() if now is None else now
        with self._lock:
            tokens, last = self._buckets.get(key, (float(self.burst), now))
            tokens = min(float(self.burst), tokens + (now - last) * self.refill_per_s)
            ok = tokens >= 1
            self._buckets[key] = (tokens - 1 if ok else tokens, now)
            if len(self._buckets) > MAX_TRACKED:
                self._forget_idle(now)
            return ok

    def retry_after(self) -> int:
        return max(1, round(1 / self.refill_per_s))

    def _forget_idle(self, now: float) -> None:
        full_after = self.burst / self.refill_per_s  # a bucket idle this long is full again
        for k in [k for k, (_, last) in self._buckets.items() if now - last > full_after]:
            del self._buckets[k]


LIMITER = RateLimiter()


def visitor(request: Request) -> str:
    """Who's asking. On Render the request comes through Cloudflare, which sets
    CF-Connecting-IP to the real visitor and overwrites any value a client sends, so it
    can't be spoofed there; locally there's no proxy and the socket address is used."""
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "unknown")


def inline_script_hashes(index_html: Path) -> list[str]:
    """CSP hashes for the inline <script> blocks in the built page (the theme-before-paint
    snippet), so they can run without allowing inline scripts in general."""
    if not index_html.is_file():
        return []
    html = index_html.read_text(encoding="utf-8")
    bodies = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, flags=re.S)
    return [f"'sha256-{base64.b64encode(hashlib.sha256(b.encode()).digest()).decode()}'" for b in bodies]


def content_security_policy(index_html: Path) -> str:
    scripts = " ".join(["'self'", *inline_script_hashes(index_html)])
    return "; ".join([
        "default-src 'self'",
        f"script-src {scripts}",
        "style-src 'self' 'unsafe-inline'",  # React and GSAP set inline styles
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ])


ALWAYS = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}


class Guard(BaseHTTPMiddleware):
    """Body cap and rate limit before the endpoint runs; security headers on the way out."""

    def __init__(self, app, csp: str):
        super().__init__(app)
        self.csp = csp

    async def dispatch(self, request: Request, call_next) -> Response:
        size = request.headers.get("content-length")
        if size is not None and (not size.isdigit() or int(size) > MAX_BODY_BYTES):
            return self._secure(JSONResponse(status_code=413, content={"detail": "Request body too large."}))
        if HEAVY.match(request.url.path) and not LIMITER.allow(visitor(request)):
            return self._secure(JSONResponse(
                status_code=429, headers={"Retry-After": str(LIMITER.retry_after())},
                content={"detail": "Too many simulations at once. Wait a moment and try again."}))
        return self._secure(await call_next(request))

    def _secure(self, response: Response) -> Response:
        for k, v in ALWAYS.items():
            response.headers.setdefault(k, v)
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers.setdefault("Content-Security-Policy", self.csp)
        return response
