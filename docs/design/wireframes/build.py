#!/usr/bin/env python3
"""Build docs/design/wireframes/index.html: one self-contained file.

Inlines ui/src/styles.css (the shipped tokens and components, so wireframes cannot drift from the
product), converts its prefers-color-scheme dark block to [data-theme] so the viewer can toggle it,
then appends src/wf.css and every src/js/*.js in filename order.
Run: python3 docs/design/wireframes/build.py
"""
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def dark_to_attr(css: str) -> str:
    m = re.search(r"@media \(prefers-color-scheme: dark\) \{", css)
    if not m:
        raise SystemExit("styles.css has no prefers-color-scheme block: update build.py")
    i, depth = m.end(), 1
    while depth:
        depth += {"{": 1, "}": -1}.get(css[i], 0)
        i += 1
    inner = css[m.end() : i - 1]
    inner = inner.replace(":root", 'html[data-theme="dark"]', 1)
    return css[: m.start()] + inner + css[i:]


def main() -> None:
    base = dark_to_attr((ROOT / "ui/src/styles.css").read_text())
    wf = (HERE / "src/wf.css").read_text()
    js = "\n;\n".join(p.read_text() for p in sorted((HERE / "src/js").glob("*.js")))
    html = f"""<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>seamdeck wireframes</title>
<style>
{base}
</style>
<style>
{wf}
</style>
</head>
<body class="wf"></body>
<script>
{js}
;boot();
</script>
</html>
"""
    out = HERE / "index.html"
    out.write_text(html)
    print(f"wrote {out.relative_to(ROOT)} ({len(html) // 1024} KB, {len(list((HERE / 'src/js').glob('*.js')))} js files)")


if __name__ == "__main__":
    main()
