"""Conservative utterance eligibility and deterministic suggestion deduplication."""

import re
import unicodedata
from collections.abc import Sequence

from .schema import TranscriptSegment


def normalize_text(text: str) -> str:
    """Ignore case, accents and punctuation; do not interpret clinical meaning."""
    text = unicodedata.normalize("NFKD", text.casefold().replace("đ", "d"))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return " ".join(re.findall(r"[^\W_]+", text))


_QUESTION_PHRASES = (
    "bao lau", "bao nhieu", "khi nao", "vi sao", "tai sao", "the nao",
    "ra sao", "o dau", "cho nao", "rang nao", "ben nao", "thuoc gi",
    "thuoc nao", "di ung gi", "ten gi", "lam gi", "dau gi", "dau nao",
    "trieu chung gi", "trieu chung nao", "tinh trang gi", "tinh trang nao",
)


def is_doctor_question(text: str) -> bool:
    """Exclude questions/elicitation requests, including unpunctuated STT."""
    if "?" in text:
        return True
    normalized = normalize_text(text)
    padded = f" {normalized} "
    if any(f" {phrase} " in padded for phrase in _QUESTION_PHRASES):
        return True
    if re.search(r"\b(?:xin hoi|cho toi hoi|toi muon hoi|cho biet|hay ke|hay mo ta)\b", normalized):
        return True
    if re.search(r"\bmay (?:ngay|hom|tuan|thang|nam|gio|lan|vien)\b", normalized):
        return True
    if re.search(r"\b(?:uong gi|dung gi|cho toi xem|mo mieng|ha mieng)\b", normalized):
        return True
    # Terminal question particles cover yes/no questions without treating every
    # negation in an otherwise declarative clinical statement as interrogative.
    if re.search(r"\b(?:khong|chua)(?: a| ha| nhi)?$", normalized):
        return True
    if re.search(r"\b(?:dung khong|phai khong|duoc khong|co phai)\b", normalized):
        return True
    if re.search(r"\b(?:gi|nao|may)(?: a| ha| nhi)?$", normalized):
        return True
    if re.search(r"\b(?:ha|nhi)$", normalized):
        return True
    return False


_FILLER = frozenset({
    "a", "ah", "uh", "um", "uhm", "hmm", "alo", "xin chao", "chao",
    "cam on",
})


def is_low_value_batch(segments: Sequence[TranscriptSegment]) -> bool:
    """Skip only clear fillers; short answers, negations and numbers are evidence."""
    return bool(segments) and all(normalize_text(segment.text) in _FILLER for segment in segments)


_STOP_WORDS = frozenset(
    "anh chi em ong ba bac si benh nhan ban toi co khong da dang tung thi la "
    "va voi a da nhe hay vui long cho hoi gi nao cac nhung mot duoc cua hay ve".split()
)


def token_similarity(left: str, right: str) -> float:
    first, second = normalize_text(left), normalize_text(right)
    if not first or not second:
        return 0.0
    if first == second:
        return 1.0
    first_tokens = set(first.split()) - _STOP_WORDS
    second_tokens = set(second.split()) - _STOP_WORDS
    overlap = len(first_tokens & second_tokens)
    if not first_tokens or not second_tokens or overlap < 2:
        return 0.0
    return 2 * overlap / (len(first_tokens) + len(second_tokens))


def filter_suggestions(
    suggestions: Sequence[str],
    segments: Sequence[TranscriptSegment],
    previous: Sequence[str] = (),
    *,
    threshold: float = 0.72,
) -> list[str]:
    if not 0 < threshold <= 1:
        raise ValueError("Similarity threshold must be in (0, 1]")
    references = [segment.text for segment in segments if segment.speaker == "doctor"][-5:]
    references.extend(previous)
    kept: list[str] = []
    for suggestion in suggestions:
        suggestion = suggestion.strip()
        if not normalize_text(suggestion):
            continue
        if any(token_similarity(suggestion, other) >= threshold for other in [*references, *kept]):
            continue
        kept.append(suggestion)
        if len(kept) == 3:
            break
    return kept
