#!/usr/bin/env python3
"""Export Supabase Storage bucket settings, object bytes and a SHA-256 manifest.

Uses the Storage HTTP API and a server-side service-role key supplied only via
the CI environment. It never prints credentials or object contents.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


def request_bytes(url: str, method: str, headers: dict[str, str], body: bytes | None = None) -> bytes:
    req = Request(url, data=body, headers=headers, method=method)
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            with urlopen(req, timeout=90) as response:
                return response.read()
        except (HTTPError, URLError, TimeoutError) as exc:
            last_error = exc
            if isinstance(exc, HTTPError) and exc.code < 500 and exc.code != 429:
                raise RuntimeError(f"Storage API returned HTTP {exc.code} for {method} {url.split('?')[0]}") from exc
            if attempt < 3:
                time.sleep(2 ** attempt)
    raise RuntimeError(f"Storage API request failed after retries: {method} {url.split('?')[0]}") from last_error


def safe_relative_path(value: str) -> Path:
    parsed = PurePosixPath(value)
    if parsed.is_absolute() or not parsed.parts or any(part in ("", ".", "..") for part in parsed.parts):
        raise RuntimeError(f"Storage API returned an unsafe object path: {value!r}")
    return Path(*parsed.parts)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()

    base_url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    buckets = [item.strip() for item in os.environ.get("SUPABASE_STORAGE_BUCKETS", "avatars").split(",") if item.strip()]
    if not base_url.startswith("https://") or not key or not buckets:
        raise RuntimeError("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and at least one bucket are required")

    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    manifest: dict[str, object] = {"project_url": base_url, "buckets": []}
    bucket_records: list[dict[str, object]] = []

    for bucket in buckets:
        bucket_dir = args.output / bucket
        bucket_dir.mkdir(parents=True, exist_ok=True)
        bucket_info = json.loads(request_bytes(
            f"{base_url}/storage/v1/bucket/{quote(bucket, safe='')}", "GET", headers
        ))
        bucket_record: dict[str, object] = {
            "name": bucket,
            "settings": bucket_info,
            "objects": [],
        }
        objects: list[dict[str, object]] = []
        pending_prefixes = [""]
        seen_prefixes: set[str] = set()

        while pending_prefixes:
            prefix = pending_prefixes.pop()
            if prefix in seen_prefixes:
                continue
            seen_prefixes.add(prefix)
            offset = 0
            while True:
                payload = json.dumps({
                    "prefix": prefix,
                    "limit": 100,
                    "offset": offset,
                    "sortBy": {"column": "name", "order": "asc"},
                }).encode()
                entries = json.loads(request_bytes(
                    f"{base_url}/storage/v1/object/list/{quote(bucket, safe='')}",
                    "POST", headers, payload
                ))
                if not isinstance(entries, list):
                    raise RuntimeError(f"Unexpected object-list response for bucket {bucket}")
                if not entries:
                    break
                for entry in entries:
                    name = entry.get("name")
                    if not isinstance(name, str) or not name:
                        continue
                    clean_prefix = prefix.rstrip("/")
                    object_path = f"{clean_prefix}/{name}" if clean_prefix else name
                    if entry.get("id") is None and entry.get("metadata") is None:
                        pending_prefixes.append(object_path.rstrip("/") + "/")
                        continue

                    relative = safe_relative_path(object_path)
                    encoded = quote(object_path, safe="/")
                    content = request_bytes(
                        f"{base_url}/storage/v1/object/{quote(bucket, safe='')}/{encoded}",
                        "GET", headers
                    )
                    target = bucket_dir / relative
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(content)
                    digest = hashlib.sha256(content).hexdigest()
                    objects.append({
                        "path": object_path,
                        "file": str(Path(bucket) / relative),
                        "size_bytes": len(content),
                        "sha256": digest,
                        "metadata": entry.get("metadata"),
                        "created_at": entry.get("created_at"),
                        "updated_at": entry.get("updated_at"),
                    })
                offset += len(entries)
                if len(entries) < 100:
                    break

        bucket_record["objects"] = objects
        bucket_records.append(bucket_record)
        print(f"Backed up {len(objects)} object(s) from bucket '{bucket}'")

    manifest["buckets"] = bucket_records
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "storage-manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:  # deliberately avoid dumping headers or secret values
        print(f"Storage backup failed: {error}", file=sys.stderr)
        raise SystemExit(1)
