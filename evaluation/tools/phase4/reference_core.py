"""Shared schema, normalization and validation for Tele references."""

import ast
import hashlib
import json
import re
import unicodedata

FIELDS = ("trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan")
PATIENT_FIELDS = frozenset(FIELDS[:2])
SHORT = dict(zip("SHOAPK", FIELDS, strict=True))
FDI = "|".join(str(q * 10 + n) for q in range(1, 9) for n in range(1, 9 if q < 5 else 6))
NUMBER = re.compile(r"\d+(?:[.,]\d+)?")
TEETH = re.compile(
    r"(?:\brăng tiền hàm|\brăng(?:\s+số)?|\bđiều trị tủy cả|\bmầm răng vĩnh viễn|\brăng vĩnh viễn|\bmão liên kết cho)\s+"
    r"(?P<ids>(?:" + FDI + r")(?!\d)(?:(?:\s*,\s*|\s+và\s+|\s+đến\s+)(?:" + FDI + r")(?!\d))*)",
    flags=re.I,
)
FDI_NUMBER = re.compile(r"(?<!\d)(?:" + FDI + r")(?!\d)")
NUM_VI = ("không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín")
DIGIT_PAIRS = {}
FDI_LONG = {}
for quadrant in range(1, 9):
    for tooth in range(1, 9 if quadrant < 5 else 6):
        key = str(quadrant * 10 + tooth)
        last = NUM_VI[tooth]
        prefix = "mười" if quadrant == 1 else NUM_VI[quadrant] + " mươi"
        endings = {last}
        if tooth == 1 and quadrant > 1:
            endings.add("mốt")
        if tooth == 4:
            endings.add("tư")
        if tooth == 5:
            endings.add("lăm")
        for variant in endings:
            FDI_LONG[prefix + " " + variant] = key
            if variant != "lăm" and variant != "mốt":
                DIGIT_PAIRS[NUM_VI[quadrant] + " " + variant] = key
FDI_ANY_SPOKEN = FDI_LONG | DIGIT_PAIRS
SPOKEN_PATTERNS = [
    (re.compile(r"\brăng\s+số\s+(" + "|".join(sorted(FDI_ANY_SPOKEN, key=len, reverse=True)) + r")\b"), FDI_ANY_SPOKEN),
    (re.compile(r"\brăng\s+(" + "|".join(sorted(DIGIT_PAIRS, key=len, reverse=True)) + r")\b"), DIGIT_PAIRS),
]
DIGIT_FDI = re.compile(r"\brăng\s+số\s+(" + FDI + r")(?!\d)")
NON_SPOKEN = re.compile(r"\[(?:cười|tiếng cười|tiếng ồn|im lặng|ngừng|không nghe rõ|âm nhạc)\]", re.I)
UNIT_BORDER = re.compile(r"(?<=\d)(?=(?:mg|ml|mm|cm|kg|µg|μg|g|%|°c)(?!\w))")
NUM_PUNCT = re.compile(r"(?<=\d)[,./\-−–](?=\d)")
UNIT_RATIO = re.compile(r"\b(?:mg|g|μg|µg|ml|l|mm|cm)\s*(/)\s*(?:kg|g|ml|l|mm|cm|giờ|ngày)\b")
PLACEHOLDER = re.compile(r"\[|\]|anh/chị|\b(?:ghế nha|thử lạnh|thăm dò|gõ âm tính)\b", re.I)


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


def write_jsonl(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8", newline="\n")


def normalize_asr(text):
    """Apply the same conservative transformation to reference and hypothesis."""
    text = unicodedata.normalize("NFC", text).lower()
    text = " ".join(NON_SPOKEN.sub(" ", text).split())
    for regex, alternatives in SPOKEN_PATTERNS:
        text = regex.sub(lambda m: "răng " + alternatives[m[1]], text)
    text = DIGIT_FDI.sub(lambda m: "răng " + m[1], text)
    text = UNIT_BORDER.sub(" ", text)
    text = UNIT_RATIO.sub(lambda m: m[0].replace(" ", ""), text)
    preserve = {m.start() for m in NUM_PUNCT.finditer(text)} | {m.start(1) for m in UNIT_RATIO.finditer(text)}
    out = []
    for i, char in enumerate(text):
        if i in preserve:
            out.append(char.replace("−", "-").replace("–", "-"))
        elif char.isalnum() or char in ("%", "°", "µ", "μ"):
            out.append(char)
        elif char in ("-", "−") and i+1 < len(text) and text[i+1].isdigit() and (i == 0 or not text[i-1].isalnum()):
            out.append("-")
        else:
            out.append(" ")
    return " ".join("".join(out).split())


def wer_tokens(text):
    return normalize_asr(text).split()


def cer_units(text):
    return list(normalize_asr(text).replace(" ", ""))


def contract(tele):
    """Reuse the installed Tele question detector without loading a backend or provider."""
    root = tele / "backend/app/services/live_scribe"
    paths = [root / x for x in ("schema.py", "suggestions.py", "prompts.py", "grounding.py")]
    schema_nodes = ast.parse(paths[0].read_text(encoding="utf-8-sig")).body
    seen = next(ast.literal_eval(x.value) for x in schema_nodes if isinstance(x, ast.AnnAssign)
                and isinstance(x.target, ast.Name) and x.target.id == "FIELD_NAMES")
    if seen != FIELDS:
        raise ValueError("Live Scribe FIELD_NAMES changed")
    tree = ast.parse(paths[1].read_text(encoding="utf-8-sig"))
    wanted = [
        x for x in tree.body
        if (isinstance(x, ast.FunctionDef) and x.name in {"normalize_text", "is_doctor_question"})
        or (isinstance(x, ast.Assign) and any(getattr(t, "id", None) == "_QUESTION_PHRASES" for t in x.targets))
    ]
    if len(wanted) != 3:
        raise ValueError("Live Scribe question detector changed shape")
    namespace = {"re": re, "unicodedata": unicodedata}
    exec(compile(ast.Module(body=wanted, type_ignores=[]), str(paths[1]), "exec"), namespace)
    return namespace["is_doctor_question"], {p.name: sha(p) for p in paths}


def evidence_span(turn, start=0, end=None, assertion=True):
    value = turn["text"]
    end = len(value) if end is None else end
    return {"utterance_id": turn["utterance_id"], "text_start": start, "text_end": end,
            "quote": value[start:end], "assertion": assertion, "start_sample": None, "end_sample": None}


def normalize_key(text):
    return " ".join(unicodedata.normalize("NFC", text).lower().split()).rstrip(".!? ")


def validate_transcript(rows, case_id):
    if [r["turn_index"] for r in rows] != list(range(1, len(rows) + 1)):
        raise ValueError("Non-contiguous turns: " + case_id)
    if {r["role"] for r in rows} != {"doctor", "patient"} or len({r["utterance_id"] for r in rows}) != len(rows):
        raise ValueError("Unexpected role or repeated utterance ID: " + case_id)
    for item in rows:
        if item["conversation_id"] != case_id or item["text_normalized"] != normalize_asr(item["text"]):
            raise ValueError("Transcript identity or normalization mismatch")
        if not item["text"].strip() or any(item.get(key) is not None for key in ("start_sample","end_sample","start_ms","end_ms")):
            raise ValueError("Blank text or invented time")


def validate_facts(rows, facts, soap, strict=True):
    turns = {r["utterance_id"]: r for r in rows}
    by_id = {}
    used = set()
    for fact in facts:
        fid = fact["fact_id"]
        if fid in by_id or fact["field"] not in FIELDS or fact["conversation_id"] != rows[0]["conversation_id"]:
            raise ValueError("Duplicate fact ID, case mismatch or unknown field: " + fid)
        if fact["polarity"] not in {"affirmed","negated","unknown"} or fact["certainty"] not in {"stated","uncertain","approximate"}:
            raise ValueError("Unknown polarity or certainty")
        norm = normalize_key(fact["text"])
        if not norm or strict and norm in used:
            raise ValueError("Blank or duplicate fact text: " + fid)
        used.add(norm)
        source_ids = fact["source_utterance_ids"]
        if not source_ids or len(source_ids) != len(set(source_ids)):
            raise ValueError("Missing or repeated source references: " + fid)
        if not set(source_ids) <= turns.keys() or {turns[x]["role"] for x in source_ids} != {fact["speaker"]}:
            raise ValueError("Invalid source turn or source role: " + fid)
        if fact["role_eligible_tele"] != (fact["speaker"] == ("patient" if fact["field"] in PATIENT_FIELDS else "doctor")):
            raise ValueError("Tele role-eligibility invariant: " + fid)
        if fact["required_final"] and (fact["status"] != "active" or not fact["role_eligible_tele"]):
            raise ValueError("Ineligible fact marked required: " + fid)
        if fact["supersedes_fact_id"]:
            previous = by_id.get(fact["supersedes_fact_id"])
            if previous is None or previous["status"] != "superseded" or previous["field"] != fact["field"]:
                raise ValueError("Invalid supersession: " + fid)
        spans = fact["evidence_spans"]
        if not spans or {s["utterance_id"] for s in spans} != set(source_ids):
            raise ValueError("Missing evidence spans")
        for span in spans:
            source = turns[span["utterance_id"]]["text"]
            a,b = span["text_start"],span["text_end"]
            if not 0 <= a < b <= len(source) or source[a:b] != span["quote"]:
                raise ValueError("Invalid evidence span: " + fid)
        if strict:
            values = {v.replace(",", ".") for t in source_ids for v in NUMBER.findall(turns[t]["text"])}
            if not {v.replace(",", ".") for v in NUMBER.findall(fact["text"])} <= values:
                raise ValueError("A fact adds unsupported digit tokens: " + fid)
        by_id[fid] = fact
    if list(soap) != list(FIELDS):
        raise ValueError("Wrong SOAP field schema")
    seen_ids = set()
    for field, items in soap.items():
        for item in items:
            fid = item["fact_id"]
            if fid not in by_id or fid in seen_ids:
                raise ValueError("Unknown or repeated SOAP fact ID")
            fact = by_id[fid]
            if fact["field"] != field or fact["status"] != "active" or item["text"] != fact["text"]:
                raise ValueError("Incorrect SOAP evidence or field assignment")
            seen_ids.add(fid)
    if seen_ids != {r["fact_id"] for r in facts if r["status"] == "active"}:
        raise ValueError("SOAP does not encode all active facts")


def soap_of(facts):
    return {field:[{"fact_id": f["fact_id"], "text": f["text"], "required_final": f["required_final"],
                    "role_eligible_tele": f["role_eligible_tele"]} for f in facts
                   if f["field"] == field and f["status"] == "active"] for field in FIELDS}

