#!/usr/bin/env python3
"""Build the iPhone IPA with the active Xcode toolchain. Re-sign before installing."""

import hashlib
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IOS = ROOT / "ios"
BUILD = ROOT / ".build"
DIST = ROOT / "dist"
ARCHIVE = "sherpa-onnx-v1.12.40-ios.tar.bz2"
URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.40/" + ARCHIVE
SHA256 = "a445b68a7646c02142dc89e495c9964a19029c45ddb27bb72a337ac7faec8b31"
LLAMA_ARCHIVE = "llama-b7005-xcframework.zip"
LLAMA_URL = "https://github.com/ggml-org/llama.cpp/releases/download/b7005/" + LLAMA_ARCHIVE
LLAMA_SHA256 = "e0862fd6b3db2369ff4b238a331a5d6ad50b341daef851d83d66417eaa27f8f3"
LLAMA_SLICE = "build-apple/llama.xcframework/ios-arm64/llama.framework/"
FRAMEWORKS = (
    "Foundation", "CoreFoundation", "UIKit", "CoreGraphics", "WebKit",
    "AVFAudio", "MediaPlayer", "Accelerate", "CoreML", "ImageIO",
)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verified_archive(work, name, url, expected):
    archive = BUILD / name
    if not archive.is_file() or sha256(archive) != expected:
        download = work / name
        subprocess.run([
            "curl", "--fail", "--location", "--retry", "3", "--proto", "=https",
            "--connect-timeout", "30", "--output", str(download), url,
        ], check=True)
        if sha256(download) != expected:
            raise SystemExit(f"{name} failed SHA-256 verification.")
        download.replace(archive)
    return archive


def prepare_runtime(work):
    archive = verified_archive(work, ARCHIVE, URL, SHA256)

    # Only the three device files are needed. Skip simulator slices and symlinks.
    required = {"c-api.h", "libsherpa-onnx.a", "onnxruntime.a"}
    with tarfile.open(archive, "r|bz2") as package:
        for member in package:
            name = Path(member.name).name
            if not member.isfile() or "/ios-arm64/" not in member.name or name not in required:
                continue
            with package.extractfile(member) as source, (work / name).open("wb") as output:
                shutil.copyfileobj(source, output)
            required.remove(name)
            if not required:
                break
    if required:
        raise SystemExit("Missing iPhone runtime files: " + ", ".join(sorted(required)))


def prepare_llama(work, app):
    # Use device headers during compilation. The app only needs the native
    # library and its plist. Model weights are downloaded separately in-app.
    archive = verified_archive(work, LLAMA_ARCHIVE, LLAMA_URL, LLAMA_SHA256)
    framework = app / "Frameworks" / "llama.framework"
    framework.mkdir(parents=True)
    headers = work / "llama-headers"
    headers.mkdir()
    with zipfile.ZipFile(archive) as package:
        for name in ("Info.plist", "llama"):
            (framework / name).write_bytes(package.read(LLAMA_SLICE + name))
        prefix = LLAMA_SLICE + "Headers/"
        for member in package.namelist():
            if member.startswith(prefix) and member.endswith(".h"):
                (headers / Path(member).name).write_bytes(package.read(member))
    if not (headers / "llama.h").is_file():
        raise SystemExit("Missing llama.cpp headers for iPhone.")
    info = plistlib.loads((framework / "Info.plist").read_bytes())
    if info["CFBundleExecutable"] != "llama" or info["CFBundleSupportedPlatforms"] != ["iPhoneOS"]:
        raise SystemExit("Unexpected llama.framework device slice.")
    (framework / "llama").chmod(0o755)
    return framework


def compile_app(work, target, sdk, executable):
    flags = ["-target", target, "-isysroot", sdk, "-Os"]
    objects = []
    for source in sorted(IOS.iterdir()):
        if source.suffix not in {".m", ".mm", ".c"}:
            continue
        compiler = "clang++" if source.suffix == ".mm" else "clang"
        options = ["-fblocks", "-I", str(work), "-I", str(work / "llama-headers")]
        if source.suffix in {".m", ".mm"}:
            options += ["-fobjc-arc"]
        if source.suffix == ".mm":
            options += ["-std=c++17", "-fexceptions"]
        obj = work / (source.name + ".o")
        subprocess.run([
            "xcrun", "--sdk", "iphoneos", compiler, *flags, *options,
            "-c", str(source), "-o", str(obj),
        ], check=True)
        objects.append(str(obj))

    link = ["xcrun", "--sdk", "iphoneos", "clang++", *flags, "-Wl,-dead_strip"]
    link += objects + [str(work / "libsherpa-onnx.a"), str(work / "onnxruntime.a"), "-lbz2"]
    link += ["-F", str(executable.parent / "Frameworks"), "-framework", "llama",
             "-Wl,-rpath,@executable_path/Frameworks"]
    for framework in FRAMEWORKS:
        link += ["-framework", framework]
    subprocess.run([*link, "-o", str(executable)], check=True)
    executable.chmod(0o755)


def sign_app(app, executable, framework):
    # Keep exported symbols, then sign the embedded framework before the app.
    for binary in (framework / "llama", executable):
        subprocess.run(["xcrun", "--sdk", "iphoneos", "strip", "-x", str(binary)], check=True)
    for bundle in (framework, app):
        subprocess.run(["codesign", "--force", "--sign", "-", "--timestamp=none", str(bundle)], check=True)
        subprocess.run(["codesign", "--verify", "--strict", str(bundle)], check=True)


def restore_pdf_assets(app):
    """Restore PDF.js character maps and fonts inside the app staging directory."""
    source = ROOT / "vendor" / "pdfjs-assets.zip"
    if not source.is_file() or sha256(source) != "b743c19bd517203ae07eed9a2b340a6c85ba0b3cd46dcb240dc5464ba831c2f5":
        raise SystemExit("Missing or damaged BookHere-iOS/vendor/pdfjs-assets.zip")
    target = app / "reader" / "pdfjs"
    with zipfile.ZipFile(source) as assets:
        for file in assets.infolist():
            path = Path(file.filename)
            if len(path.parts) != 2 or path.parent.name not in ("cmaps", "standard_fonts") or path.suffix not in (".bcmap", ".pfb", ".ttf"):
                raise SystemExit(f"Invalid PDF asset: {file.filename}")
            with assets.open(file) as src, (target / path).open("xb") as dst:
                shutil.copyfileobj(src, dst)


def copy_assets(app):
    for asset in (IOS / "Info.plist", IOS / "Icon60@2x.png", IOS / "Icon60@3x.png"):
        shutil.copyfile(asset, app / asset.name)
    for name in ("reader", "Licenses"):
        shutil.copytree(
            ROOT / name, app / name, copy_function=shutil.copyfile,
            ignore=shutil.ignore_patterns(".*"),
        )
    restore_pdf_assets(app)
    for name in ("index.html", "app.js", "mobile/ios-models.js"):
        if not (app / "reader" / name).is_file():
            raise SystemExit("Missing reader asset: " + name)


def package_ipa(app, destination):
    temporary = app.parent.parent / destination.name
    with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(app.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(app.parent.parent))
    with zipfile.ZipFile(temporary) as archive:
        corrupt = archive.testzip()
        if corrupt:
            raise SystemExit("Damaged IPA entry: " + corrupt)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary.replace(destination)


def main():
    if sys.platform != "darwin" or not shutil.which("xcrun"):
        raise SystemExit("Use macOS with Xcode and the iPhoneOS SDK installed.")
    sdk = subprocess.check_output(
        ["xcrun", "--sdk", "iphoneos", "--show-sdk-path"], text=True,
    ).strip()
    info = plistlib.loads((IOS / "Info.plist").read_bytes())
    target = "arm64-apple-ios" + info["MinimumOSVersion"]
    version = info["CFBundleShortVersionString"]
    build = info["CFBundleVersion"]
    destination = DIST / f"BookHere-{version}-test-iPhone-build{build}.ipa"
    BUILD.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BUILD) as folder:
        work = Path(folder)
        app = work / "Payload" / "BookHere.app"
        app.mkdir(parents=True)
        copy_assets(app)
        prepare_runtime(work)
        framework = prepare_llama(work, app)
        executable = app / info["CFBundleExecutable"]
        compile_app(work, target, sdk, executable)
        # No team certificate or provisioning profile is embedded.
        sign_app(app, executable, framework)
        package_ipa(app, destination)
    print(destination)
    print("SHA-256", sha256(destination))


if __name__ == "__main__":
    main()
