"""Build the dependency-free LilyPond extension as a local-installation VSIX."""

import argparse
import json
from pathlib import Path
import re
from xml.sax.saxutils import escape, quoteattr
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "extension"
CONTENT_TYPES = {
    ".ily": "text/plain",
    ".js": "application/javascript",
    ".json": "application/json",
    ".ly": "text/plain",
    ".md": "text/markdown",
    ".svg": "image/svg+xml",
    ".txt": "text/plain",
    ".vsixmanifest": "text/xml",
}


def manifest(package):
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<PackageManifest xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" Version="2.0.0">
  <Metadata>
    <Identity Language="de-DE" Id={quoteattr(package["name"])} Version={quoteattr(package["version"])} Publisher={quoteattr(package["publisher"])} />
    <DisplayName>{escape(package["displayName"])}</DisplayName>
    <Description xml:space="preserve">{escape(package["description"])}</Description>
    <Categories>{escape(",".join(package.get("categories", [])))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value={quoteattr(package["engines"]["vscode"])} />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value={quoteattr(package.get("pricing", "Free"))} />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
"""


def content_types():
    entries = [
        f'  <Default Extension="{suffix[1:]}" ContentType="{mime}" />'
        for suffix, mime in CONTENT_TYPES.items()
    ]
    return "\n".join([
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
        *entries,
        "</Types>",
        "",
    ])


def add_entry(archive, name, content):
    entry = ZipInfo(name)
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, content, compress_type=ZIP_DEFLATED)


def release_version(tag):
    match = re.fullmatch(r"v?((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))", tag)
    return match[1] if match else None


def package_vsix(output_dir, tag=None):
    package = json.loads((EXTENSION / "package.json").read_text(encoding="utf-8"))
    if tag is not None:
        version = release_version(tag)
        if version is None:
            raise ValueError(f"Expected a version tag like v1.2.3, got {tag!r}")
        package["version"] = version
    if package.get("dependencies") or package.get("optionalDependencies"):
        raise ValueError("This packager requires an extension without runtime npm dependencies.")
    for key in ("name", "publisher", "version"):
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.\-+]*", package[key]):
            raise ValueError(f"Invalid extension metadata: {key}")

    license_text = (ROOT / "LICENSE").read_bytes()
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / f'{package["name"]}-{package["version"]}.vsix'
    with ZipFile(target, "w") as archive:
        add_entry(archive, "extension.vsixmanifest", manifest(package))
        add_entry(archive, "[Content_Types].xml", content_types())
        add_entry(archive, "extension/LICENSE.txt", license_text)
        for file in sorted(EXTENSION.rglob("*")):
            relative = file.relative_to(EXTENSION)
            if relative == Path("LICENSE.txt") or any(
                part.startswith(".") or part == "node_modules" for part in relative.parts
            ):
                continue
            if file.is_file() and not file.is_symlink() and file.suffix in CONTENT_TYPES:
                content = file.read_bytes()
                if tag is not None and relative == Path("package.json"):
                    content = (json.dumps(package, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
                add_entry(archive, f"extension/{relative.as_posix()}", content)
    print(target)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist", help="Output directory")
    parser.add_argument("--tag", help="Release tag whose version is written into the VSIX")
    args = parser.parse_args()
    package_vsix(args.out, args.tag)
