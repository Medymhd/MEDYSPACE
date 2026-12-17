#!/usr/bin/env python3
"""Validate Recon Card JSONL(.gz) files against recon-card.schema.json (draft 2020-12)."""
from __future__ import annotations

import argparse
import gzip
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCHEMA_PATH = HERE / "recon-card.schema.json"


def open_text(path: Path):
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8")
    return path.open("r", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", help="Recon Card JSONL or JSONL.GZ files")
    parser.add_argument("--max-errors", type=int, default=10)
    args = parser.parse_args()

    try:
        from jsonschema import Draft202012Validator
    except ImportError:
        raise SystemExit("needs jsonschema: python -m pip install jsonschema")

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema)

    total = invalid = 0
    for raw in args.paths:
        path = Path(raw).expanduser().resolve()
        if not path.exists():
            raise SystemExit(f"file not found: {path}")
        file_invalid = 0
        with open_text(path) as handle:
            for line_no, line in enumerate(handle, 1):
                if not line.strip():
                    continue
                total += 1
                try:
                    card = json.loads(line)
                except json.JSONDecodeError as exc:
                    file_invalid += 1
                    invalid += 1
                    if file_invalid <= args.max_errors:
                        print(f"{path.name}:{line_no}: invalid JSON: {exc}", file=sys.stderr)
                    continue
                errors = sorted(validator.iter_errors(card), key=lambda e: list(e.absolute_path))
                if errors:
                    file_invalid += 1
                    invalid += 1
                    if file_invalid <= args.max_errors:
                        first = errors[0]
                        loc = "/".join(map(str, first.absolute_path)) or "(root)"
                        print(f"{path.name}:{line_no} {card.get('id', '?')}: /{loc}: {first.message}", file=sys.stderr)
        status = "ok" if file_invalid == 0 else f"INVALID ({file_invalid})"
        print(f"{path.name}: {status}")

    if invalid:
        print(f"schema validation failed: {invalid} of {total} card(s) invalid", file=sys.stderr)
        return 1
    print(f"schema validation: all {total} card(s) valid (draft 2020-12)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
