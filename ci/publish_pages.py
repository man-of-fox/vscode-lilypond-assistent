"""Archive the current VSIX and publish a limited history on GitLab Pages."""

from html import escape
from io import BytesIO
import json
import os
from pathlib import Path
import ssl
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

from package_vsix import EXTENSION, ROOT, release_version


PAGE_LIMIT = 10
TAGS_PER_PAGE = 100


class GitLab:
    def __init__(self, base_url, project_id, token):
        self.project_url = f"{base_url.rstrip('/')}/projects/{quote(project_id, safe='')}"
        self.token = token
        self.tls = ssl.create_default_context()
        ca_file = os.environ.get("CI_SERVER_TLS_CA_FILE")
        if ca_file:
            try:
                self.tls.load_verify_locations(cafile=ca_file)
            except OSError as error:
                raise RuntimeError(f"Cannot load the GitLab Runner CA from CI_SERVER_TLS_CA_FILE: {error}") from None

    def request(self, route, data=None, allow_missing=False):
        request = Request(self.project_url + route, data=data, method="PUT" if data is not None else "GET")
        # A redirect to object storage must not receive the GitLab job token.
        request.add_unredirected_header("JOB-TOKEN", self.token)
        if data is not None:
            request.add_header("Content-Type", "application/octet-stream")
        try:
            with urlopen(request, timeout=30, context=self.tls) as response:
                return response.read()
        except HTTPError as error:
            if allow_missing and error.code == 404:
                return None
            raise RuntimeError(f"GitLab {request.method} {route}: HTTP {error.code}") from None
        except URLError as error:
            if isinstance(error.reason, ssl.SSLCertVerificationError):
                raise RuntimeError(
                    "GitLab TLS verification failed. Check the server certificate chain "
                    f"and CI_SERVER_TLS_CA_FILE: {error.reason.verify_message}"
                ) from None
            raise

    def versions(self):
        page = 1
        versions = set()
        while True:
            params = urlencode({"page": page, "per_page": TAGS_PER_PAGE})
            tags = json.loads(self.request("/repository/tags?" + params))
            for tag in tags:
                version = release_version(tag["name"])
                if version:
                    versions.add(version)
            if len(tags) < TAGS_PER_PAGE:
                return versions
            page += 1


def package_route(name, version, filename):
    return "/packages/generic/" + "/".join(quote(part, safe="") for part in (name, version, filename))


def verify_vsix(data, name, publisher, version):
    with ZipFile(BytesIO(data)) as archive:
        manifest = json.loads(archive.read("extension/package.json"))
        identity = (manifest.get("name"), manifest.get("publisher"), manifest.get("version"))
        if identity != (name, publisher, version) or archive.testzip() is not None:
            raise ValueError(f"Invalid VSIX for {name} {version}")


def publish(gitlab, tag, dist, output):
    current = release_version(tag)
    if current is None:
        raise ValueError(f"Invalid release tag: {tag!r}")
    package = json.loads((EXTENSION / "package.json").read_text(encoding="utf-8"))
    name, publisher = package["name"], package["publisher"]
    extension_id = f"{publisher}.{name}"
    basename = lambda version: f"{name}-{version}.vsix"
    profile = (ROOT / "profile" / "LilyPond.code-profile").read_bytes()
    archive = (dist / basename(current)).read_bytes()
    verify_vsix(archive, name, publisher, current)
    versions = gitlab.versions() | {current}

    route = package_route(extension_id, current, basename(current))
    stored = gitlab.request(route, allow_missing=True)
    if stored is None:
        gitlab.request(route, data=archive)
    elif stored != archive:
        raise ValueError(f"GitLab already has a different archive for version {current}.")

    downloads = {}
    latest = None
    links = []
    for version in sorted(versions, key=lambda version: tuple(map(int, version.split("."))), reverse=True):
        filename = basename(version)
        data = archive if version == current else gitlab.request(
            package_route(extension_id, version, filename), allow_missing=True
        )
        if data is None:
            continue
        verify_vsix(data, name, publisher, version)
        downloads[filename] = data
        if latest is None:
            latest = {"extensionId": extension_id, "version": version, "filename": filename}
        links.append(f'      <li><a href="./{escape(filename)}" download>Version {escape(version)}</a></li>')
        if len(downloads) == PAGE_LIMIT:
            break

    template = (ROOT / "pages" / "index.html").read_text(encoding="utf-8")
    page = template.replace("@RELEASES@", "\n".join(links))
    output.mkdir(parents=True, exist_ok=True)
    for filename, data in downloads.items():
        (output / filename).write_bytes(data)
    for existing in output.glob(f"{name}-*.vsix"):
        if existing.name not in downloads:
            existing.unlink()
    (output / "latest.vsix").write_bytes(downloads[latest["filename"]])
    (output / "latest.json").write_text(json.dumps(latest) + "\n", encoding="utf-8")
    (output / "LilyPond.code-profile").write_bytes(profile)
    (output / "index.html").write_text(page, encoding="utf-8")
    print(f"GitLab Pages: {len(downloads)} VSIX downloads.")


if __name__ == "__main__":
    client = GitLab(os.environ["CI_API_V4_URL"], os.environ["CI_PROJECT_ID"], os.environ["CI_JOB_TOKEN"])
    publish(client, os.environ["CI_COMMIT_TAG"], ROOT / "dist", ROOT / "public")
