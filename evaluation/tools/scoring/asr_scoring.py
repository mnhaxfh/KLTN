"""Shared ASR scoring for reviewed reference/hypothesis pairs."""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass

from reference_core import DIGIT_PAIRS, FDI, FDI_ANY_SPOKEN, normalize_asr as phase4_normalize

# Keep Phase 4 normalization for everything outside FDI. Suppress only its older
# single-number matcher after resolving the more constrained expressions here.
_BARRIER = "\u2063"
_ANCHOR = re.compile(
    r"\b(?P<anchor>mầm răng vĩnh viễn|răng vĩnh viễn|răng tiền hàm|răng sữa|răng|"
    r"điều trị tủy cả|mão liên kết cho)(?P<explicit> số)? "
)
_JOIN = re.compile(r"(?:\s+(?:và|đến)\s+|\s+,\s*|,\s+)")
_MEASUREMENT = re.compile(
    r" *(?:%|°\s*c|tuổi|ngày|tuần|tháng|năm|giờ|phút|giây|lần|viên|giọt|"
    r"mg|mcg|µg|μg|kg|g|ml|l|mm|cm|km|m|độ|răng|mươi|mười|trăm|nghìn|triệu|phẩy|chấm)(?!\w)"
)
_OVERLAP_CATEGORIES = {"clinical_context", "clinical_quantity"}


def _atom_pattern(words):
    variants = "|".join(map(re.escape, sorted(words, key=lambda word: (-len(word), word))))
    return re.compile(r"(?:" + FDI + "|" + variants + r")(?!\w|[.,/−–-]\d)")


_ATOM = {False: _atom_pattern(DIGIT_PAIRS), True: _atom_pattern(FDI_ANY_SPOKEN)}


def canonicalize_fdi(text):
    """Canonicalize only the codes in a locally anchored, ordered FDI list."""
    text = " ".join(unicodedata.normalize("NFC", text).lower().split())
    replacements = []
    for anchor in _ANCHOR.finditer(text):
        explicit = bool(anchor["explicit"])
        vocabulary = FDI_ANY_SPOKEN if explicit else DIGIT_PAIRS
        first = _ATOM[explicit].match(text, anchor.end())
        if not first or _MEASUREMENT.match(text, first.end()):
            continue
        atoms = [first]
        ambiguous_measurement = False
        while connector := _JOIN.match(text, atoms[-1].end()):
            number = _ATOM[explicit].match(text, connector.end())
            if not number:
                break
            if _MEASUREMENT.match(text, number.end()):
                ambiguous_measurement = True
                break
            atoms.append(number)
        if ambiguous_measurement:
            continue
        # Without a list or an explicit number label, "hai năm" can mean two years.
        if not explicit and len(atoms) == 1 and first[0].endswith(" năm"):
            continue
        if explicit:
            replacements.append((anchor.start("explicit"), anchor.end("explicit"), ""))
        replacements.extend((m.start(), m.end(), vocabulary.get(m[0], m[0])) for m in atoms)
    for start, end, value in sorted(replacements, reverse=True):
        text = text[:start] + value + text[end:]
    return text


def normalize_asr(text):
    text = canonicalize_fdi(text)
    text = re.sub(r"\brăng\b", lambda m: m[0] + _BARRIER, text)
    return phase4_normalize(text)


def wer_tokens(text):
    return normalize_asr(text).split()


def cer_units(text):
    return list(normalize_asr(text).replace(" ", ""))


@dataclass(frozen=True)
class Alignment:
    counts: Counter
    matches: dict


def align(reference, hypothesis):
    """Minimum edit distance, then max exact matches, with stable tie ordering."""
    rows, cols = len(reference) + 1, len(hypothesis) + 1
    # Each cell minimizes (edit count, negative exact matches).
    step = [bytearray(cols) for _ in range(rows)]
    previous = [(j, 0) for j in range(cols)]
    for j in range(1, cols):
        step[0][j] = 3
    for i in range(1, rows):
        current = [(i, 0)] * cols
        step[i][0] = 2
        for j in range(1, cols):
            diag, above, left = previous[j-1], previous[j], current[j-1]
            same = reference[i-1] == hypothesis[j-1]
            actions = ((diag[0] + int(not same), diag[1] - int(same), int(not same)),
                       (above[0] + 1, above[1], 2), (left[0] + 1, left[1], 3))
            distance, exact, action = min(actions)
            current[j], step[i][j] = (distance, exact), action
        previous = current
    i, j = rows - 1, cols - 1
    counts = Counter()
    matches = {}
    while i or j:
        action = step[i][j]
        counts["MSDI"[action]] += 1
        if action in (0, 1):
            i, j = i-1, j-1
            if action == 0:
                matches[i] = j
        elif action == 2:
            i -= 1
        else:
            j -= 1
    return Alignment(counts, matches)


def ratio(num, den):
    return num / den if den else None


def _token_span(text, tokens, term):
    a, b = term["text_start"], term["text_end"]
    if not 0 <= a < b <= len(text) or text[a:b] != term["surface"]:
        raise ValueError("Invalid reference term span")
    if (a and text[a-1].isalnum()) or (b < len(text) and text[b].isalnum()):
        raise ValueError("Reference term starts or ends inside a word")
    prefix = wer_tokens(text[:b])
    needle = [term["canonical_term"]] if term["category"] == "fdi" else wer_tokens(term["surface"])
    if not needle or len(prefix) < len(needle) or prefix[-len(needle):] != needle or prefix != tokens[:len(prefix)]:
        raise ValueError("Reference term is not aligned to normalized tokens: " + term["surface"])
    return len(prefix) - len(needle), len(prefix)


def term_results(reference, reference_tokens, alignment, terms):
    """Each annotated span earns at most one hit, on consecutive exact matches."""
    hits = []
    occupied = set()
    for term in sorted(terms, key=lambda t: (t["text_start"], t["text_end"])):
        if term["category"] in _OVERLAP_CATEGORIES:
            continue
        a, b = _token_span(reference, reference_tokens, term)
        indices = set(range(a, b))
        if occupied & indices:
            raise ValueError("Overlapping scored term occurrences; adjudicate in the ASR reference inventory")
        occupied.update(indices)
        mapped = [alignment.matches.get(i) for i in range(a, b)]
        hit = mapped[0] is not None and mapped == list(range(mapped[0], mapped[0] + b-a))
        hits.append({
            **term, "reference_token_start": a, "reference_token_end": b,
            "hypothesis_token_start": mapped[0] if hit else None,
            "hypothesis_token_end": mapped[-1]+1 if hit else None, "correct": hit,
        })
    return hits


def error_totals(counts, units):
    s, d, i = (counts[k] for k in "SDI")
    return {"substitutions":s, "deletions":d, "insertions":i, "reference_units":units,
            "errors":s+d+i, "rate":ratio(s+d+i, units)}


def score_asr(pairs):
    """Score fixed case/role track pairs, with term offsets in each pair's reference."""
    words, chars = Counter(), Counter()
    n_words = n_chars = 0
    scored_terms = []
    pair_ids = set()
    for pair in pairs:
        key = (pair["case_id"], pair["role"])
        if key in pair_ids or key[1] not in {"doctor","patient"}:
            raise ValueError("Expected one pair per case and technical speaker")
        pair_ids.add(key)
        ref, hyp = pair["reference"], pair["hypothesis"]
        rwords, hwords = wer_tokens(ref), wer_tokens(hyp)
        rchars, hchars = cer_units(ref), cer_units(hyp)
        word_alignment = align(rwords, hwords)
        words.update(word_alignment.counts)
        chars.update(align(rchars, hchars).counts)
        n_words += len(rwords)
        n_chars += len(rchars)
        scored_terms.extend(dict(hit, case_id=key[0], role=key[1])
                            for hit in term_results(ref, rwords, word_alignment, pair.get("terms", [])))
    dental = [t for t in scored_terms if t["category"] != "fdi"]
    fdi = [t for t in scored_terms if t["category"] == "fdi"]

    def total(occurrences):
        correct = sum(t["correct"] for t in occurrences)
        return {"correct":correct, "reference_occurrences":len(occurrences),
                "accuracy":ratio(correct, len(occurrences))}

    return {"micro_wer":error_totals(words,n_words), "micro_cer":error_totals(chars,n_chars),
            "dental_term_accuracy":total(scored_terms), "dental_lexical_term_accuracy":total(dental),
            "fdi_accuracy":total(fdi),
            "occurrence_results":scored_terms}