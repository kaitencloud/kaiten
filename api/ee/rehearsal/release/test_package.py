#!/usr/bin/env python3
"""Offline integration test; all Git writes go into a disposable fixture."""

import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

PACKAGE = Path(__file__).resolve().with_name("package.py")
TAG = "npd-ee-v26.12.0-rc.1"


class PackageTest(unittest.TestCase):
    def test_fixture(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            repo = root / "fixture"
            env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
            env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)

            def run(*args, cwd=repo, check=True):
                return subprocess.run(args, cwd=cwd, env=env, text=True, capture_output=True,
                                      check=check)

            def put(path, contents="fixture\n"):
                file = repo / path
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(contents, encoding="utf-8")

            run("git", "init", "--template=", str(repo), cwd=root)
            run("git", "config", "user.name", "Fixture")
            run("git", "config", "user.email", "fixture@example.invalid")
            put("charts/kaiten/Chart.yaml", "apiVersion: v2\nname: kaiten\nversion: 0.1.0\ntype: application\n")
            put("charts/kaiten/values.yaml", "marker: tagged\n")
            put(".gitattributes", "app/revision.txt export-subst\n")
            put("app/revision.txt", "$Format:%H$\n")
            contract = b"openapi: 3.1.0\n"
            put("app/openapi.yaml", contract.decode())
            for path in (
                "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "TRADEMARKS.md",
                ".dockerignore", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                "scripts/package-license-notices.sh",
                "api/Containerfile", "api/Containerfile.admin-tools", "api/go.mod", "api/go.sum",
                "api/cmd/main.go", "api/config/config.go", "api/internal/core.go", "api/pkg/core.go",
                "api/ee/go.mod", "api/ee/go.sum", "api/ee/cmd/main.go", "api/ee/internal/cloud.go",
                "api/ee/cmd/mcp-oauth-gateway/Containerfile",
                "app/Dockerfile", "app/.env", "app/ee/.env.local",
                "packages/api-codegen/index.js", "packages/theme/index.js", "packages/other/marker",
                "charts/kaiten-infra/Chart.yaml", "api/ee/rehearsal/npd/values.yaml",
                "docker/private-marker", ".github/workflows/marker.yml",
            ):
                put(path)
            for path in ("api/ee/LICENSE", "app/ee/LICENSE"):
                put(path, "Tagged EE license\n")
            run("git", "add", ".")
            run("git", "commit", "-qm", "Tagged fixture")
            tagged_revision = run("git", "rev-parse", "HEAD").stdout.strip()
            run("git", "tag", "-a", TAG, "-m", "Offline annotated fixture tag")
            run("git", "tag", "26.12.0")
            # Even a fully qualified-looking branch is not a tag.
            run("git", "branch", "refs/tags/npd-ee-v26.12.0-rc.2")
            put("charts/kaiten/values.yaml", "marker: newer\n")
            put("api/ee/LICENSE", "Divergent terms\n")
            run("git", "commit", "-qam", "Newer fixture HEAD")
            run("git", "tag", "npd-ee-v26.12.0-rc.4")
            put("charts/kaiten/values.yaml", "marker: staged\n")
            run("git", "add", "charts/kaiten/values.yaml")
            put("charts/kaiten/values.yaml", "marker: dirty\n")
            put("api/ee/internal/cloud.go", "dirty Cloud source\n")
            put("api/ee/rehearsal/npd/values.yaml", "dirty NPD values\n")
            put("app/dirty.env", "untracked\n")
            refs = run("git", "show-ref").stdout
            status = run("git", "status", "--porcelain").stdout

            for invalid, expected in (
                ("26.12", "expected a Kaiten release tag"),
                ("2026.12.0", "expected a Kaiten release tag"),
                ("26.12.0-rc.1", "exact local tag"),
                (TAG + "^{commit}", "expected a Kaiten release tag"),
                (TAG + "; touch INJECTED", "expected a Kaiten release tag"),
                (TAG + "\n", "expected a Kaiten release tag"),
                ("npd-ee-v26.01.0-rc.1", "expected a Kaiten release tag"),
                ("npd-ee-v26_12_0-rc_1", "expected a Kaiten release tag"),
                ("npd-ee-v26/12.0-rc.1", "expected a Kaiten release tag"),
                ("npd-ee-v26.12.0-rc.2", "exact local tag"),
                ("npd-ee-v26.12.0-rc.3", "exact local tag"),
                ("npd-ee-v26.12.0-rc.4", "must be identical and nonempty"),
            ):
                with self.subTest(tag=invalid):
                    rejected = root / "rejected"
                    result = run(sys.executable, str(PACKAGE), invalid, str(rejected), check=False)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(expected, result.stderr)
                    self.assertFalse(rejected.exists())
            out = root / "package with spaces"
            run(sys.executable, str(PACKAGE), TAG, str(out))
            self.assertEqual(run("git", "show-ref").stdout, refs)
            self.assertEqual(run("git", "status", "--porcelain").stdout, status)
            self.assertEqual(sorted(p.name for p in out.iterdir()),
                             ["bake.json", "kaiten-26.12.0-rc.1.tgz", "npd", "release.json", "source"])
            chart = out / "kaiten-26.12.0-rc.1.tgz"
            metadata = run("helm", "show", "chart", str(chart)).stdout
            self.assertIn("version: 26.12.0-rc.1", metadata)
            self.assertRegex(metadata, rf"(?m)^appVersion: ['\"]?{tagged_revision}['\"]?$")
            with tarfile.open(chart) as archive:
                self.assertEqual(archive.extractfile("kaiten/values.yaml").read(), b"marker: tagged\n")
                for notice in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "TRADEMARKS.md"):
                    self.assertEqual(archive.extractfile(f"kaiten/{notice}").read(), b"fixture\n")
                self.assertNotIn("kaiten/LICENSE-EE", archive.getnames())
                self.assertEqual(gzip.decompress(archive.extractfile("kaiten/files/cloud-openapi.yaml.gz").read()), contract)
                self.assertEqual(archive.extractfile("kaiten/files/cloud-openapi.sha256").read().strip(),
                                 hashlib.sha256(contract).hexdigest().encode())
            release = json.loads((out / "release.json").read_text())
            self.assertEqual(release, {"tag": TAG, "revision": tagged_revision,
                                       "chart": chart.name, "chartVersion": "26.12.0-rc.1"})
            self.assertEqual((out / "npd/values.yaml").read_text(), "fixture\n")
            source = out / "source"
            for retained in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "TRADEMARKS.md"):
                self.assertEqual((source / retained).read_text(), "fixture\n")
            for path in ("api/ee/LICENSE", "app/ee/LICENSE"):
                self.assertEqual((source / path).read_text(), "Tagged EE license\n")
            self.assertEqual((source / "scripts/package-license-notices.sh").read_text(), "fixture\n")
            self.assertEqual((source / "api/ee/internal/cloud.go").read_text(), "fixture\n")
            self.assertEqual((source / "app/revision.txt").read_text(), "$Format:%H$\n")
            for excluded in (".git", ".github", "charts", "docker", "api/ee/rehearsal", "packages/other",
                             "app/.env", "app/ee/.env.local", "app/dirty.env"):
                self.assertFalse((source / excluded).exists(), excluded)

            # A Kaiten release tag packages the same commit, under its own version.
            release_out = root / "release"
            run(sys.executable, str(PACKAGE), "26.12.0", str(release_out))
            self.assertIn("version: 26.12.0\n", run("helm", "show", "chart", str(release_out / "kaiten-26.12.0.tgz")).stdout)
            self.assertEqual(json.loads((release_out / "release.json").read_text()),
                             {"tag": "26.12.0", "revision": tagged_revision,
                              "chart": "kaiten-26.12.0.tgz", "chartVersion": "26.12.0"})

            plan = json.loads((out / "bake.json").read_text())
            self.assertEqual(set(plan["target"]), {"api", "admin-tools", "console", "mcp-oauth-gateway"})
            gateway = plan["target"]["mcp-oauth-gateway"]
            self.assertEqual(gateway["dockerfile"], "api/ee/cmd/mcp-oauth-gateway/Containerfile")
            self.assertEqual(gateway["args"], {})
            self.assertEqual(gateway["platforms"], ["linux/amd64", "linux/arm64"])
            self.assertEqual(gateway["output"], ["type=oci,dest=mcp-oauth-gateway.oci.tar"])
            self.assertEqual(gateway["labels"]["org.opencontainers.image.revision"], tagged_revision)
            if shutil.which("docker"):
                env.pop("DOCKER_CONTEXT", None)
                env.pop("BUILDX_BUILDER", None)
                env["DOCKER_HOST"] = f"unix://{root}/no-daemon.sock"
                version = run("docker", "buildx", "version", check=False)
                if version.returncode == 0:
                    plan = json.loads(run("docker", "buildx", "bake", "-f", "bake.json",
                                          "--print", "npd-ee", "mcp-oauth-gateway", cwd=out).stdout)
                else:
                    print("Buildx not available; checked generated JSON only")
            else:
                print("Docker not available; checked generated JSON only")
            self.assertEqual(plan["group"]["npd-ee"]["targets"], ["api", "admin-tools", "console"])
            self.assertIn("mcp-oauth-gateway", plan["target"])
            for role, dockerfile in (("api", "api/Containerfile"),
                                     ("admin-tools", "api/Containerfile.admin-tools"),
                                     ("console", "app/Dockerfile")):
                target = plan["target"][role]
                self.assertEqual(Path(target["context"]), Path("source"))
                self.assertEqual(target["dockerfile"], dockerfile)
                self.assertEqual(target.get("target"), "runtime" if role == "admin-tools" else None)
                expected_args = {"KAITEN_BUILD_EDITION": "cloud"}
                if role == "api":
                    expected_args["KAITEN_API_PORT"] = "3000"
                self.assertEqual(target["args"], expected_args)
                self.assertEqual(target["platforms"], ["linux/amd64", "linux/arm64"])
                self.assertEqual(target["tags"], [f"kaiten-npd-ee-{role}:{TAG}"])
                self.assertEqual(target["labels"]["org.opencontainers.image.revision"], tagged_revision)
                self.assertEqual(target["labels"]["org.opencontainers.image.licenses"],
                                 "Apache-2.0 AND LicenseRef-Kaiten-EE-1.0")
                self.assertIn(target["output"], [[{"type": "oci", "dest": f"{role}.oci.tar"}],
                                                 [f"type=oci,dest={role}.oci.tar"]])
                self.assertIn(target["attest"], [[{"type": "provenance", "disabled": True},
                                                  {"type": "sbom", "disabled": True}],
                                                 ["type=provenance,disabled=true", "type=sbom,disabled=true"]])
                self.assertNotIn("cache-to", target)
                self.assertFalse((out / f"{role}.oci.tar").exists())


if __name__ == "__main__":
    unittest.main()
