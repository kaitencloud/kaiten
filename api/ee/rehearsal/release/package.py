#!/usr/bin/env python3
"""Prepare the Cloud chart and OCI build plan of a Kaiten release tag or an NPD candidate."""

import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

TAG = re.compile(r"npd-ee-v([1-9][0-9]\.(?:[1-9]|1[0-2])\.(?:0|[1-9][0-9]*)-rc\.[1-9][0-9]*)")
# A Kaiten release tag, as the release workflows accept one. The Community
# chart takes the tag as its version, and so does the Cloud chart.
RELEASE = re.compile(r"[0-9]{2}\.[0-9]{2}\.[0-9]+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?")
GIT = ("git", "--no-replace-objects", "--no-lazy-fetch")
OSS_NOTICES = ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "TRADEMARKS.md")
EE_LICENSES = ("api/ee/LICENSE", "app/ee/LICENSE")
SOURCE_PATHS = (
    *OSS_NOTICES,
    *EE_LICENSES,
    "scripts/package-license-notices.sh",
    ".dockerignore", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
    "api/Containerfile", "api/Containerfile.admin-tools", "api/go.mod", "api/go.sum",
    "api/cmd", "api/config", "api/internal", "api/pkg",
    "api/ee/go.mod", "api/ee/go.sum", "api/ee/cmd", "api/ee/internal",
    "app", "packages/api-codegen", "packages/theme",
    ":(exclude,glob)app/**/.env*",
)


def export(repo, revision, dest, *paths):
    # A tree (not a commit argument) keeps git archive from embedding commit
    # metadata in the TAR header or expanding export-subst placeholders.
    with tempfile.TemporaryFile() as archive:
        subprocess.run((*GIT, "archive", "--format=tar", f"{revision}^{{tree}}", "--", *paths),
                       cwd=repo, stdout=archive, check=True)
        archive.seek(0)
        with tarfile.open(fileobj=archive) as files:
            members = files.getmembers()
            if any(not (file.isfile() or file.isdir()) for file in members):
                raise ValueError("Git archive contains links or special files")
            files.extractall(dest, members=members, filter="data")


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def package(repo, revision, tag, version, out):
    source = out / "source"
    export(repo, revision, source, *SOURCE_PATHS)
    backend, console = ((source / path).read_bytes() for path in EE_LICENSES)
    if not backend.strip() or backend != console:
        raise ValueError("the tagged API and Console EE licenses must be identical and nonempty")
    with tempfile.TemporaryDirectory(dir=out) as work:
        export(repo, revision, work, "charts/kaiten", "api/ee/rehearsal/npd")
        chart = Path(work) / "charts/kaiten"
        if (chart / "charts").exists():
            raise ValueError("expected the standalone charts/kaiten application chart")
        # The application chart is not EE material; only the images are mixed.
        for notice in OSS_NOTICES:
            shutil.copyfile(source / notice, chart / notice)
        # Optional fleet catalogue import uses the contract of the matched
        # package, never a URL on the not-yet-serving application.
        contract = (source / "app/openapi.yaml").read_bytes()
        (chart / "files").mkdir(exist_ok=True)
        (chart / "files/cloud-openapi.yaml.gz").write_bytes(gzip.compress(contract, mtime=0))
        (chart / "files/cloud-openapi.sha256").write_text(hashlib.sha256(contract).hexdigest() + "\n", encoding="ascii")
        subprocess.run(("helm", "package", str(chart), "--version", version,
                        "--app-version", revision, "--destination", str(out)), check=True)
        # Operators render values from the same commit as the chart/images,
        # not from the worktree that happened to invoke packaging.
        shutil.move(Path(work) / "api/ee/rehearsal/npd", out / "npd")
    chart_name = f"kaiten-{version}.tgz"
    if not (out / chart_name).is_file():
        raise ValueError("expected a chart named kaiten")

    targets = {}
    for role, dockerfile in (("api", "api/Containerfile"),
                             ("admin-tools", "api/Containerfile.admin-tools"),
                             ("console", "app/Dockerfile")):
        if not (out / "source" / dockerfile).is_file():
            raise ValueError(f"missing build recipe: {dockerfile}")
        targets[role] = {
            "context": "./source",
            "dockerfile": dockerfile,
            "args": {"KAITEN_BUILD_EDITION": "cloud"},
            "tags": [f"kaiten-npd-ee-{role}:{tag}"],
            "labels": {"org.opencontainers.image.revision": revision,
                       "org.opencontainers.image.version": tag,
                       "org.opencontainers.image.licenses": "Apache-2.0 AND LicenseRef-Kaiten-EE-1.0"},
            "platforms": ["linux/amd64", "linux/arm64"],
            "output": [f"type=oci,dest={role}.oci.tar"],
            "attest": ["type=provenance,disabled=true", "type=sbom,disabled=true"],
        }
    targets["api"]["args"]["KAITEN_API_PORT"] = "3000"  # Containerfile EXPOSE metadata.
    targets["admin-tools"]["target"] = "runtime"
    npd_targets = list(targets)
    # Separately deployed Cloud-only service; not part of the candidate fleet's
    # three-image contract. The Cloud release explicitly builds this target.
    gateway = "mcp-oauth-gateway"
    recipe = "api/ee/cmd/mcp-oauth-gateway/Containerfile"
    if not (source / recipe).is_file():
        raise ValueError(f"missing build recipe: {recipe}")
    targets[gateway] = {
        **targets["api"],
        "dockerfile": recipe,
        "args": {},
        "tags": [f"kaiten-npd-ee-{gateway}:{tag}"],
        "output": [f"type=oci,dest={gateway}.oci.tar"],
    }
    write_json(out / "bake.json", {"group": {"npd-ee": {"targets": npd_targets}},
                                   "target": targets})
    write_json(out / "release.json", {"tag": tag, "revision": revision, "chart": chart_name,
                                      "chartVersion": version})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tag", help="existing local tag, e.g. 26.12.0-rc.1 or npd-ee-v26.12.0-rc.1")
    parser.add_argument("output", type=Path, help="new output directory outside this checkout")
    args = parser.parse_args()
    match = TAG.fullmatch(args.tag)
    release = RELEASE.fullmatch(args.tag)
    if not (match or release) or len(args.tag) > 128:  # Also used as the OCI image tag.
        parser.error("expected a Kaiten release tag YY.MM.N or YY.MM.N-rc.N, "
                     "or npd-ee-vYY.M.P-rc.N (month 1–12, no leading zeroes)")
    version = match[1] if match else args.tag

    os.umask(0o077)
    repo = Path(subprocess.check_output((*GIT, "rev-parse", "--show-toplevel"), text=True).rstrip("\n")).resolve()
    out = args.output.absolute()
    if out.resolve().is_relative_to(repo):
        parser.error("output must be outside this checkout")
    # show-ref --verify requires the exact ref path; no revision DWIM or branch fallback.
    tag_ref = f"refs/tags/{args.tag}"
    ref = subprocess.run((*GIT, "show-ref", "--verify", "--hash", tag_ref),
                         cwd=repo, capture_output=True, text=True)
    if ref.returncode:
        parser.error("expected an exact local tag pointing to an available commit")
    result = subprocess.run((*GIT, "rev-parse", "--verify", "--quiet", f"{ref.stdout.strip()}^{{commit}}"),
                            cwd=repo, capture_output=True, text=True)
    if result.returncode:
        parser.error("expected an exact local tag pointing to an available commit")
    try:
        out.mkdir(mode=0o700)
        try:
            package(repo, result.stdout.strip(), args.tag, version, out)
        except BaseException:
            shutil.rmtree(out)
            raise
    except (OSError, ValueError, subprocess.CalledProcessError, tarfile.TarError) as error:
        parser.exit(1, f"Could not prepare NPD package: {error}\n")


if __name__ == "__main__":
    main()
