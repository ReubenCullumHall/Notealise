#!/usr/bin/env python3
"""Rebuild the search list on the website's Tutorials page from the guides themselves.

Reads every site/tutorials/*.html, gives each card heading (<h3>) an id so a search
result can land on it, and writes the list between the `find:start` / `find:end`
markers in site/tutorials.html. Run it after adding or rewording a guide:
    python3 tools/tutorials-index.py
"""
import html
import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent / "site"
PAGE = SITE / "tutorials.html"
START, END = "<!-- find:start -->", "<!-- find:end -->"


def plain(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def tight(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def main():
    find = []
    for g in sorted((SITE / "tutorials").glob("*.html")):
        page = g.read_text(encoding="utf-8")
        n = 0

        def tag(m):
            nonlocal n
            n += 1
            return f'<h3 id="c{n}">{m.group(1)}</h3>'

        new = re.sub(r"<h3(?: id=\"c\d+\")?>(.*?)</h3>", tag, page, flags=re.S)
        if new != page:
            g.write_text(new, encoding="utf-8")
        body = re.sub(r"<!--.*?-->", "", new, flags=re.S)
        title = tight(re.search(r"<h1>(.*?)</h1>", body, re.S).group(1))
        for k, head, words in re.findall(r'<h3 id="c(\d+)">(.*?)</h3>(.*?)</article>', body, re.S):
            find.append([tight(head), f"tutorials/{g.name}#c{k}", title, plain(words).lower()])
    page = PAGE.read_text(encoding="utf-8")
    a, b = page.find(START), page.find(END)
    if a < 0 or b < a:
        sys.exit("Markers not found in site/tutorials.html")
    data = json.dumps(find, ensure_ascii=False).replace("</", "<\\/").replace("], [", "],\n[")
    page = page[: a + len(START)] + "\n<script>window.FIND = " + data + ";</script>\n" + page[b:]
    PAGE.write_text(page, encoding="utf-8")
    print(len(find), "cards in the Tutorials search")


if __name__ == "__main__":
    main()
