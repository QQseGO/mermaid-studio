"""Packs Vite dist/ directory into a maximally compressed native/dist.zip for go:embed."""
import os
import zipfile

SRC_DIR = os.path.abspath("dist")
OUT_ZIP = os.path.abspath(os.path.join("native", "dist.zip"))


def main():
    os.makedirs(os.path.dirname(OUT_ZIP), exist_ok=True)
    count = 0
    raw_total = 0
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, _, files in os.walk(SRC_DIR):
            for name in sorted(files):
                full = os.path.join(root, name)
                rel = os.path.relpath(full, SRC_DIR).replace("\\", "/")
                raw_total += os.path.getsize(full)
                zf.write(full, arcname=rel)
                count += 1
    zip_size = os.path.getsize(OUT_ZIP)
    print(f"Packed {count} files: {raw_total/1024/1024:.2f} MB -> {zip_size/1024/1024:.2f} MB ({OUT_ZIP})")


if __name__ == "__main__":
    main()
