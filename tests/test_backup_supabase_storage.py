import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "backup_supabase_storage.py"
SPEC = importlib.util.spec_from_file_location("backup_supabase_storage", MODULE_PATH)
backup = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(backup)


class StorageBackupTests(unittest.TestCase):
    def test_safe_relative_path_rejects_traversal(self):
        for value in ("../escape.png", "/absolute.png", "folder/../../escape.png"):
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                backup.safe_relative_path(value)

    def test_safe_relative_path_preserves_nested_object_paths(self):
        self.assertEqual(backup.safe_relative_path("profiles/nate/avatar.png"), Path("profiles/nate/avatar.png"))

    def test_main_downloads_nested_objects_and_writes_sha256_manifest(self):
        image_bytes = b"mugenate-avatar-test"
        responses = [
            b'{"id":"avatars","name":"avatars","public":true}',
            b'[{"name":"profiles","id":null,"metadata":null}]',
            b'[{"name":"nate.png","id":"object-1","metadata":{"mimetype":"image/png"}}]',
            image_bytes,
            b"[]",
            b"[]",
        ]
        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "storage"
            with patch.dict(os.environ, {
                "SUPABASE_URL": "https://example.supabase.co",
                "SUPABASE_SERVICE_ROLE_KEY": "test-only-secret",
                "SUPABASE_STORAGE_BUCKETS": "avatars",
            }), patch.object(backup, "request_bytes", side_effect=responses), patch.object(
                sys, "argv", ["backup_supabase_storage.py", "--output", str(output)]
            ):
                self.assertEqual(backup.main(), 0)

            saved = output / "avatars" / "profiles" / "nate.png"
            self.assertEqual(saved.read_bytes(), image_bytes)
            manifest = json.loads((output / "storage-manifest.json").read_text(encoding="utf-8"))
            obj = manifest["buckets"][0]["objects"][0]
            self.assertEqual(obj["path"], "profiles/nate.png")
            self.assertEqual(obj["size_bytes"], len(image_bytes))
            self.assertEqual(obj["sha256"], hashlib.sha256(image_bytes).hexdigest())
            self.assertNotIn("test-only-secret", json.dumps(manifest))


if __name__ == "__main__":
    unittest.main()
