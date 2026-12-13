"""Use tele-scoring-1.0 with complete-context projection of spoken FDI spans."""

import argparse
import importlib.util
import json
from pathlib import Path
import sys


def load_scorer(dataset):
    dataset = Path(dataset).resolve()
    sys.path.insert(0, str(dataset / "phase4"))
    spec = importlib.util.spec_from_file_location(
        "_tele_scoring_v1_release", dataset / "scoring/asr_scoring.py"
    )
    scorer = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = scorer
    spec.loader.exec_module(scorer)
    base_span = scorer._token_span

    def span(text, tokens, term):
        try:
            return base_span(text, tokens, term)
        except ValueError:
            if term["category"] != "fdi":
                raise
            a, b = term["text_start"], term["text_end"]
            canonical = term["canonical_term"]
            surface = term["surface"]
            literal = scorer.wer_tokens(surface)
            if (
                not 0 <= a < b <= len(text)
                or text[a:b] != surface
                or (a and text[a-1].isalnum())
                or (b < len(text) and text[b].isalnum())
                or scorer.FDI_ANY_SPOKEN.get(" ".join(literal)) != canonical
            ):
                raise

            # The original prefix can end in the middle of a coordinated FDI run.
            # Prove the whole normalized text is identical before using a numeric
            # spelling of just this annotated occurrence to locate the boundary.
            numeric = text[:a] + canonical + text[b:]
            if scorer.wer_tokens(numeric) == tokens:
                prefix = scorer.wer_tokens(numeric[:a+len(canonical)])
                if prefix == tokens[:len(prefix)] and prefix[-1:] == [canonical]:
                    return len(prefix)-1, len(prefix)

            # Single "ba năm" remains literal under tele-scoring-1.0. Its two
            # tokens are still a scored occurrence when the reference has a
            # verified FDI annotation. Do not normalize unannotated text.
            prefix = scorer.wer_tokens(text[:b])
            if len(prefix) >= len(literal) and prefix == tokens[:len(prefix)] and prefix[-len(literal):] == literal:
                return len(prefix)-len(literal), len(prefix)
            raise

    scorer._token_span = span
    return scorer


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for flag in ("dataset","manifest","hypotheses"):
        p.add_argument("--"+flag,type=Path,required=True)
    args=p.parse_args()
    scorer=load_scorer(args.dataset)
    from reference_core import read_json, read_jsonl, sha
    manifest=read_json(args.manifest)
    if manifest["status"]!="frozen" or manifest["scoring_policy"]!="tele-scoring-1.0":
        raise ValueError("A frozen tele-scoring-1.0 manifest is required")
    adapter=manifest["asr_term_span_adapter"]
    if (sha(Path(__file__))!=adapter["sha256"]
            or sha(args.dataset/"scoring/asr_scoring.py")!=adapter["base_scorer_sha256"]):
        raise ValueError("ASR scorer does not match the frozen release")
    relative=manifest["asr_reference_tracks"]
    reference=args.manifest.parent/relative
    if sha(reference)!=manifest["files_sha256"][relative]:
        raise ValueError("ASR reference checksum mismatch")
    hypotheses={}
    for row in read_jsonl(args.hypotheses):
        key=(row["case_id"],row["role"])
        if key in hypotheses:
            raise ValueError(f"Duplicate hypothesis key {key}")
        if not isinstance(row["hypothesis"],str):
            raise ValueError(f"Invalid hypothesis text for {key}")
        hypotheses[key]=row["hypothesis"]
    pairs=[]
    for ref in read_jsonl(reference):
        key=(ref["case_id"],ref["role"])
        if key not in hypotheses:
            raise ValueError(f"Missing hypothesis {key}; record empty text for a track with no output")
        pairs.append(dict(ref,hypothesis=hypotheses.pop(key)))
    if hypotheses:
        raise ValueError("Some hypothesis keys are outside the frozen reference")
    result=scorer.score_asr(pairs)
    result["reference_manifest_sha256"]=sha(args.manifest)
    result["hypotheses_sha256"]=sha(args.hypotheses)
    print(json.dumps(result,indent=2,ensure_ascii=True,allow_nan=False))


if __name__=="__main__":
    main()