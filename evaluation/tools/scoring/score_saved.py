"""Score saved ASR pairs or SOAP adjudications. This tool runs neither model."""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "phase4"))

from asr_scoring import score_asr
from soap_scoring import load_reference, score_soap
from reference_core import read_json, read_jsonl, sha


def main():
    p = argparse.ArgumentParser(description=__doc__)
    modes = p.add_subparsers(dest="mode",required=True)
    a = modes.add_parser("asr")
    a.add_argument("--pairs",required=True,type=Path)
    s = modes.add_parser("soap")
    for arg in ("reference-manifest","run","decisions"):
        s.add_argument("--"+arg,required=True,type=Path)
    args = p.parse_args()
    if args.mode == "asr":
        result = score_asr(read_jsonl(args.pairs))
        result["input_sha256"] = sha(args.pairs)
    else:
        reference, checksum = load_reference(args.reference_manifest)
        run = read_json(args.run)
        if run["reference_manifest_sha256"] != checksum or run["decisions_sha256"] != sha(args.decisions):
            raise ValueError("Run inventory must identify the exact reference and saved decisions")
        result = score_soap(reference,run["cases"],read_jsonl(args.decisions))
        result["reference_manifest_sha256"] = checksum
        result["run_sha256"] = sha(args.run)
        result["decisions_sha256"] = run["decisions_sha256"]
    print(json.dumps(result,indent=2,ensure_ascii=True,allow_nan=False))


if __name__ == "__main__":
    main()