#!/usr/bin/env python3
"""Costruisce il sito nella cartella sito/.

Uso:
    python genera_sito.py                          # sito/ con dentro cose-da-fare.tex
    python genera_sito.py --pdf cose-da-fare.pdf   # copia anche il PDF e lo linka

Copia i file di web/ e mette dentro index.html il contenuto di cose-da-fare.tex.
È il browser (web/app.js) a leggere il .tex e a disegnare la lista; online legge
anche l'ultima versione da GitHub e, con un token, può modificarla.
Serve solo la libreria standard di Python.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys

QUI = os.path.dirname(os.path.abspath(__file__))


def git(*args):
    try:
        return subprocess.run(["git", *args], cwd=QUI, capture_output=True, text=True,
                              check=True).stdout.strip()
    except Exception:
        return ""


def repo_github():
    if os.environ.get("GITHUB_REPOSITORY"):
        return os.environ["GITHUB_REPOSITORY"]
    m = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?/?$", git("remote", "get-url", "origin"))
    return m.group(1) if m else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tex", nargs="?", default="cose-da-fare.tex")
    ap.add_argument("--out", default="sito", help="cartella del sito (default: sito)")
    ap.add_argument("--pdf", help="PDF da copiare nel sito e da linkare")
    args = ap.parse_args()

    with open(args.tex, encoding="utf-8") as f:
        sorgente = f.read()

    os.makedirs(args.out, exist_ok=True)
    nome_pdf = None
    if args.pdf:
        if os.path.exists(args.pdf):
            nome_pdf = os.path.basename(args.pdf)
            shutil.copyfile(args.pdf, os.path.join(args.out, nome_pdf))
        else:
            print(f"attenzione: {args.pdf} non esiste, il sito sarà senza PDF", file=sys.stderr)

    dati = {
        "sorgente": sorgente,
        "repo": repo_github(),
        "ramo": os.environ.get("GITHUB_REF_NAME") or git("rev-parse", "--abbrev-ref", "HEAD") or "main",
        "file": os.path.relpath(os.path.abspath(args.tex), QUI).replace(os.sep, "/"),
        "pdf": nome_pdf,
    }
    # "<" scritto come \u003c: così il testo non può chiudere il tag <script> che lo contiene
    blocco = json.dumps(dati, ensure_ascii=False).replace("<", "\\u003c")

    web = os.path.join(QUI, "web")
    for nome in ("app.js", "stile.css"):
        shutil.copyfile(os.path.join(web, nome), os.path.join(args.out, nome))
    with open(os.path.join(web, "index.html"), encoding="utf-8") as f:
        pagina = f.read().replace("@@DATI@@", blocco)
    with open(os.path.join(args.out, "index.html"), "w", encoding="utf-8") as f:
        f.write(pagina)
    print(f"sito scritto in {args.out}/ (repository: {dati['repo'] or 'nessuno'})")


if __name__ == "__main__":
    main()
