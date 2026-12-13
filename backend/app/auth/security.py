"""Passwords and login tokens, using only the Python standard library.

- Passwords: scrypt (memory-hard), random 16-byte salt, constant-time comparison.
- Login tokens: 32 random bytes given to the browser once; the database stores only their SHA-256 hash.
- Failed logins: after 5 failures for a username, further attempts are refused for 5 minutes (per server process).
"""
import base64
import hashlib
import hmac
import secrets
import time

N, R, P, DKLEN = 2**14, 8, 1, 32
MIN_PASSWORD = 10


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, dklen=DKLEN)
    b = lambda x: base64.b64encode(x).decode()  # noqa: E731
    return f"scrypt${N}${R}${P}${b(salt)}${b(dk)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, dk = stored.split("$")
        if algo != "scrypt":
            return False
        expect = base64.b64decode(dk)
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=len(expect))
        return hmac.compare_digest(got, expect)
    except (ValueError, TypeError):
        return False


def password_problem(password: str) -> str | None:
    if len(password) < MIN_PASSWORD:
        return f"Password must be at least {MIN_PASSWORD} characters."
    if password.strip() != password:
        return "Password must not start or end with spaces."
    return None


def new_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, token_hash(token)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Lockout:
    LIMIT, WINDOW = 5, 300

    def __init__(self):
        self.fails: dict[str, list[float]] = {}

    def blocked(self, key: str) -> bool:
        now = time.monotonic()
        recent = [t for t in self.fails.get(key, []) if now - t < self.WINDOW]
        self.fails[key] = recent
        return len(recent) >= self.LIMIT

    def fail(self, key: str):
        self.fails.setdefault(key, []).append(time.monotonic())

    def clear(self, key: str):
        self.fails.pop(key, None)


lockout = Lockout()
