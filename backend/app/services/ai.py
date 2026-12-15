"""Optional AI-assisted report drafting (expansion Phase 12).

The AI never calculates. It receives the deterministic findings (aggregated figures only: no names, no record text)
and is asked to write them up. Its text is checked afterwards: every number in it must appear in the findings, and
any that does not is listed as unverified next to the draft. Drafts are stored as drafts and need approval by a
person other than their author.

Availability: off unless TACSIM_AI_ENABLED=true and the `anthropic` package is installed (requirements-ai.txt);
credentials are found by the SDK itself (ANTHROPIC_API_KEY, or a profile from `ant auth login`). When it is off or a
call fails, `draft()` raises AIUnavailable with a plain reason, and the caller writes the deterministic draft instead.
Nothing pretends to be AI output.
"""
import json
import re

from app.config import settings

SYSTEM = (
    "You draft internal management reports for TacSim, a training platform with fictional data. You receive JSON "
    "findings that were calculated by deterministic code. Write a short report from them for a human reviewer.\n"
    "Rules:\n"
    "- Use only numbers that appear in the findings. Do not calculate, round to new values, estimate or invent figures, "
    "names, dates or causes.\n"
    "- Where a finding's confidence is 'insufficient' or data is missing, say that plainly; do not fill the gap.\n"
    "- Findings of kind 'estimate' or 'suggestion' are not facts: call them estimates or suggestions and give their "
    "confidence level.\n"
    "- Mention the main limitations, and end with a section 'For human review' listing what a person should check "
    "or decide.\n"
    "- Plain English, headings, short paragraphs or bullet lists, under 500 words. No advice on weapons use, tactics "
    "or real operations."
)


class AIUnavailable(Exception):
    pass


def _sdk():
    try:
        import anthropic  # noqa: F401  (optional dependency)
        return anthropic
    except ImportError:
        return None


def status() -> dict:
    if not settings.ai_enabled:
        return {"available": False, "reason": "AI drafting is switched off on this server (TACSIM_AI_ENABLED is not set). Reports use the deterministic drafts.",
                "model": None}
    if _sdk() is None:
        return {"available": False, "reason": "AI drafting is enabled but the 'anthropic' package is not installed (see requirements-ai.txt).", "model": None}
    return {"available": True, "reason": "Enabled. Only aggregated figures are sent; drafts are checked and need human approval.", "model": settings.ai_model}


def client_factory():
    """Overridden in tests; the real client resolves credentials from the environment."""
    anthropic = _sdk()
    return anthropic.AsyncAnthropic(timeout=settings.ai_timeout_s, max_retries=1)


async def draft(kind: str, title: str, findings: list[dict]) -> tuple[str, dict]:
    """(text, usage) from the model, or AIUnavailable with the reason."""
    st = status()
    if not st["available"]:
        raise AIUnavailable(st["reason"])
    anthropic = _sdk()
    payload = json.dumps({"report": kind, "title": title, "findings": [strip(f) for f in findings]}, ensure_ascii=False, sort_keys=True)
    try:
        client = client_factory()
        resp = await client.beta.messages.create(
            model=settings.ai_model, max_tokens=16000, system=SYSTEM,
            thinking={"type": "adaptive"}, output_config={"effort": settings.ai_effort},
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
            messages=[{"role": "user", "content": "Findings (JSON):\n" + payload}])
    except anthropic.AuthenticationError:
        raise AIUnavailable("The AI service rejected the server's credentials.")
    except anthropic.RateLimitError:
        raise AIUnavailable("The AI service is busy (rate limited). Try again later.")
    except anthropic.APITimeoutError:
        raise AIUnavailable("The AI service did not answer in time.")
    except anthropic.APIConnectionError:
        raise AIUnavailable("The AI service could not be reached from this server.")
    except anthropic.APIStatusError as e:
        raise AIUnavailable(f"The AI service returned an error ({e.status_code}).")
    if resp.stop_reason == "refusal":
        raise AIUnavailable("The AI service declined to write this draft.")
    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    if not text:
        raise AIUnavailable("The AI service returned no text.")
    if resp.stop_reason == "max_tokens":
        raise AIUnavailable("The AI draft was cut off before it finished.")
    u = getattr(resp, "usage", None)
    usage = {"input_tokens": getattr(u, "input_tokens", None), "output_tokens": getattr(u, "output_tokens", None), "model": getattr(resp, "model", settings.ai_model)}
    return text, usage


# names and free text never leave the server: only figures, methods and the explanation fields
_PERSONAL = {"trainee", "trainee_id", "subject", "asset", "name", "group"}


def strip(f: dict) -> dict:
    def clean(x):
        if isinstance(x, dict):
            return {k: clean(v) for k, v in x.items() if k not in _PERSONAL}
        if isinstance(x, list):
            return [clean(v) for v in x]
        return x
    return clean(f)


NUM = re.compile(r"(?<![\w.])-?\d+(?:[.,]\d+)?")


def _variants(v: float) -> set[str]:
    out = set()
    for d in (0, 1, 2):
        r = round(v, d)
        out.add(f"{r:.{d}f}")
        if d == 0 or r == int(r):
            out.add(str(int(round(r))))
    return out


def verify(text: str, findings: list[dict]) -> list[str]:
    """Numbers in `text` that do not appear in the findings (allowing 0-2 decimal places and thousands separators).
    Small counting words like list numbers 1-10 and years in dates from the findings are allowed."""
    src = json.dumps([strip(f) for f in findings], ensure_ascii=False)
    allowed = {str(i) for i in range(0, 11)}
    for m in NUM.finditer(src):
        allowed |= _variants(float(m.group().replace(",", "")))
    for d in re.findall(r"\d{4}-\d{2}-\d{2}", src):
        y, mo, da = d.split("-")
        allowed |= {y, mo, da, str(int(mo)), str(int(da))}
    bad = []
    for m in NUM.finditer(text):
        raw = m.group()
        val = raw.replace(",", "") if re.fullmatch(r"-?\d{1,3}(,\d{3})+", raw) else raw.replace(",", ".")
        if val not in allowed and val.lstrip("-") not in allowed:
            bad.append(raw)
    return sorted(set(bad))
