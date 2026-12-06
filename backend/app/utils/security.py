import hmac
import hashlib
from app.core.config import settings


def certificate_payload(task) -> str:
    """The exact fields a certificate vouches for. Changing any of them invalidates the signature."""
    completed = task.completed_at.isoformat(timespec="seconds") if task.completed_at else ""
    return "|".join([
        task.request_id,
        completed,
        task.execution_region or "",
        f"{task.execution_intensity or 0:.3f}",
        f"{task.baseline_intensity or 0:.3f}",
        str(task.tokens_used or 0),
        f"{task.baseline_emissions:.9f}",
        f"{task.actual_emissions:.9f}",
        f"{task.carbon_saved:.9f}",
        # Appended only when set, so certificates issued before this field existed still verify
    ] + ([task.execution_data] if getattr(task, "execution_data", None) else []))


def sign_certificate(task) -> str:
    """HMAC-SHA256 over the certificate payload."""
    return hmac.new(settings.SECRET_KEY.encode(), certificate_payload(task).encode(), hashlib.sha256).hexdigest()


def verify_certificate(task, signature: str) -> bool:
    """True only if the signature matches the task's current stored figures."""
    if not task.signature or not signature:
        return False
    expected = sign_certificate(task)
    return hmac.compare_digest(expected, signature) and hmac.compare_digest(task.signature, signature)
