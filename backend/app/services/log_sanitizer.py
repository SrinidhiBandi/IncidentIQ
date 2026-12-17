import re


_SECRET_ASSIGNMENT = re.compile(
    r"(?i)(\b[\w.-]*(?:password|passwd|pwd|token|access[_-]?(?:token|key)|"
    r"refresh[_-]?token|api[_-]?(?:key|token)|client[_-]?secret|"
    r"secret[_-]?(?:key|access[_-]?key)|private[_-]?key|authorization)"
    r"\b\s*[:=]\s*)(?:Bearer\s+)?"
    r'(?:"[^"]*"|\'[^\']*\'|[^\s,;]+)'
)
_URL_CREDENTIALS = re.compile(r"(?i)\b(https?://)[^\s/@:]+:[^\s/@]+@")
_AUTH_HEADER = re.compile(r"(?i)\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/\-=]+")
_JWT = re.compile(r"\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b")
_COMMON_API_TOKEN = re.compile(
    r"\b(?:gsk|sk|ghp|gho|ghs|ghu|xox[baprs])_[A-Za-z0-9_-]{8,}\b"
)
_AWS_ACCESS_KEY = re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")
_EMAIL_ADDRESS = re.compile(
    r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b",
    re.IGNORECASE,
)
_PRIVATE_KEY = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----",
    re.DOTALL,
)


def redact_sensitive_data(value: str) -> str:
    value = _SECRET_ASSIGNMENT.sub(r"\1[REDACTED]", value)
    value = _URL_CREDENTIALS.sub(r"\1[REDACTED]@", value)
    value = _AUTH_HEADER.sub("[REDACTED]", value)
    value = _JWT.sub("[REDACTED]", value)
    value = _COMMON_API_TOKEN.sub("[REDACTED]", value)
    value = _AWS_ACCESS_KEY.sub("[REDACTED]", value)
    value = _EMAIL_ADDRESS.sub("[REDACTED_EMAIL]", value)
    return _PRIVATE_KEY.sub("[REDACTED_PRIVATE_KEY]", value)
