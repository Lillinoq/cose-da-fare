#!/usr/bin/env python3
"""Genera il sito (sito/index.html) a partire da cose-da-fare.tex.

Uso:
    python genera_sito.py                      # legge cose-da-fare.tex, scrive sito/
    python genera_sito.py --pdf cose-da-fare.pdf   # copia anche il PDF nel sito

Usa solo la libreria standard di Python. Legge le aree (\\begin{area}{...}),
le cose (\\cosa[...]{...}) e le note (\\nota{...}); il resto del file è ignorato.
Le formule restano in LaTeX e nel browser le disegna KaTeX.
"""

import argparse
import datetime as dt
import html
import json
import os
import re
import shutil
import sys
import unicodedata

# Stessi colori di cosedafare.sty, nello stesso ordine.
PALETTE = ["#2563EB", "#0D9488", "#C2410C", "#7C3AED", "#BE185D", "#4D7C0F"]
MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"]
MESI_LUNGHI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
               "agosto", "settembre", "ottobre", "novembre", "dicembre"]
GIORNI = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"]
GIORNI_LUNGHI = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]


class ErroreSorgente(Exception):
    pass


def avviso(msg):
    print(f"attenzione: {msg}", file=sys.stderr)


# ---------------------------------------------------------------- lettura del .tex

def togli_commenti(src):
    """Toglie i commenti (% non preceduto da backslash)."""
    righe = []
    for riga in src.splitlines():
        out, i = [], 0
        while i < len(riga):
            if riga[i] == "\\" and i + 1 < len(riga):
                out.append(riga[i:i + 2])
                i += 2
                continue
            if riga[i] == "%":
                break
            out.append(riga[i])
            i += 1
        righe.append("".join(out))
    return "\n".join(righe)


def salta_spazi(s, i):
    while i < len(s) and s[i].isspace():
        i += 1
    return i


def leggi_gruppo(s, i):
    """s[i] è '{': restituisce (contenuto, indice dopo la '}' corrispondente)."""
    if i >= len(s) or s[i] != "{":
        raise ErroreSorgente(f"mi aspettavo una graffa vicino a: {s[i:i + 40]!r}")
    livello, j = 0, i
    while j < len(s):
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if c == "{":
            livello += 1
        elif c == "}":
            livello -= 1
            if livello == 0:
                return s[i + 1:j], j + 1
        j += 1
    raise ErroreSorgente(f"graffa non chiusa vicino a: {s[i:i + 40]!r}")


def leggi_opzionale(s, i):
    """Se s[i] è '[' restituisce (contenuto, indice dopo ']'), altrimenti (None, i)."""
    if i >= len(s) or s[i] != "[":
        return None, i
    livello, j = 0, i + 1
    while j < len(s):
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if c == "{":
            livello += 1
        elif c == "}":
            livello -= 1
        elif c == "]" and livello == 0:
            return s[i + 1:j], j + 1
        j += 1
    raise ErroreSorgente(f"parentesi quadra non chiusa vicino a: {s[i:i + 40]!r}")


def dividi_virgole(s):
    """Divide sulle virgole che non stanno dentro graffe."""
    parti, livello, inizio = [], 0, 0
    for k, c in enumerate(s):
        if c == "{":
            livello += 1
        elif c == "}":
            livello -= 1
        elif c == "," and livello == 0:
            parti.append(s[inizio:k])
            inizio = k + 1
    parti.append(s[inizio:])
    return parti


def senza_graffe(v):
    v = v.strip()
    if v.startswith("{") and v.endswith("}"):
        try:
            contenuto, fine = leggi_gruppo(v, 0)
            if fine == len(v):
                return contenuto.strip()
        except ErroreSorgente:
            pass
    return v


def trova_macro(s, nome, inizio=0):
    """Posizione della prossima \\nome (non seguita da lettere), o -1."""
    pat = re.compile(r"\\" + re.escape(nome) + r"(?![A-Za-z@])")
    m = pat.search(s, inizio)
    return m.start() if m else -1


def leggi_data(v, dove):
    if not v:
        return None
    m = re.fullmatch(r"\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*", v)
    if m:
        try:
            return dt.date(int(m[1]), int(m[2]), int(m[3]))
        except ValueError:
            pass
    avviso(f"data non valida {v!r} in {dove!r} (serve AAAA-MM-GG); la ignoro")
    return None


def leggi_opzioni(testo, dove):
    op = {"stato": "dafare", "entro": None, "prio": None, "fatta_il": None, "chi": ""}
    if not testo:
        return op
    for parte in dividi_virgole(testo):
        parte = parte.strip()
        if not parte:
            continue
        if "=" in parte:
            k, v = parte.split("=", 1)
            v = senza_graffe(v)
        else:
            k, v = parte, ""
        k = " ".join(k.split()).lower()
        if k in ("entro", "scadenza"):
            op["entro"] = leggi_data(v, dove)
        elif k in ("prio", "priorita", "priorità"):
            v = v.lower()
            if v in ("alta", "media", "bassa"):
                op["prio"] = v
            else:
                avviso(f"priorità {v!r} sconosciuta in {dove!r} (alta, media, bassa)")
        elif k in ("fatta", "fatto"):
            op["stato"] = "fatta"
            op["fatta_il"] = leggi_data(v, dove) if v else None
        elif k in ("in corso", "incorso"):
            op["stato"] = "incorso"
        elif k in ("in attesa", "attesa"):
            op["stato"] = "attesa"
            op["chi"] = v
        else:
            avviso(f"opzione sconosciuta {k!r} in {dove!r}")
    return op


def leggi_macro_matematiche(src):
    """\\newcommand e \\DeclareMathOperator del file, da passare a KaTeX."""
    macro = {}
    for m in re.finditer(r"\\(?:re|provide|new)command\*?\s*", src):
        i = m.end()
        try:
            if i < len(src) and src[i] == "{":
                nome, i = leggi_gruppo(src, i)
            else:
                n = re.match(r"\\[A-Za-z@]+", src[i:])
                if not n:
                    continue
                nome, i = n.group(0), i + n.end()
            nome = nome.strip()
            i = salta_spazi(src, i)
            _, i = leggi_opzionale(src, i)          # numero di argomenti: KaTeX lo deduce
            i = salta_spazi(src, i)
            _, i = leggi_opzionale(src, i)          # valore di default: non supportato
            i = salta_spazi(src, i)
            corpo, _ = leggi_gruppo(src, i)
            macro[nome] = corpo
        except ErroreSorgente:
            continue
    for m in re.finditer(r"\\DeclareMathOperator(\*?)\s*", src):
        i = m.end()
        try:
            nome, i = leggi_gruppo(src, i)
            i = salta_spazi(src, i)
            corpo, _ = leggi_gruppo(src, i)
            macro[nome.strip()] = r"\operatorname" + m.group(1) + "{" + corpo + "}"
        except ErroreSorgente:
            continue
    return macro


# ---------------------------------------------------------------- da LaTeX a HTML

ACCENTI = {"`": "\u0300", "'": "\u0301", "^": "\u0302", '"': "\u0308", "~": "\u0303",
           "=": "\u0304", ".": "\u0307", "u": "\u0306", "v": "\u030c", "H": "\u030b",
           "c": "\u0327"}
FORMATI = {"emph": ("<em>", "</em>"), "textit": ("<em>", "</em>"),
           "textsl": ("<em>", "</em>"), "textbf": ("<strong>", "</strong>"),
           "texttt": ("<code>", "</code>"), "textsc": ('<span class="mai">', "</span>"),
           "underline": ("<u>", "</u>"), "textsf": ("", ""), "textrm": ("", ""),
           "textup": ("", ""), "textnormal": ("", ""), "mbox": ("", ""), "hbox": ("", "")}
SIMBOLI = {"ldots": "…", "dots": "…", "LaTeX": "LaTeX", "TeX": "TeX", "S": "§",
           "copyright": "©", "textendash": "–", "textemdash": "—", "euro": "€",
           "EUR": "€", "textbackslash": "\\", "ss": "ß", "ae": "æ", "AE": "Æ",
           "oe": "œ", "OE": "Œ", "aa": "å", "AA": "Å", "o": "ø", "O": "Ø", "l": "ł",
           "L": "Ł", "quad": "\u2003", "qquad": "\u2003\u2003", "newline": "<br>",
           "par": " ", "noindent": "", "relax": "", "smallskip": " ", "medskip": " ",
           "bigskip": " ", "hfill": " ", "textasciitilde": "~", "textbar": "|"}
CARATTERI = {"&": "&amp;", "%": "%", "#": "#", "_": "_", "{": "{", "}": "}",
             " ": " ", ",": "\u202f", ";": "\u2005", ":": "\u2005", "!": "",
             "-": "", "/": "", "@": "", "\\": "<br>"}


def _fine_matematica(s, i, chiusura):
    j = i
    while j < len(s):
        if s[j] == "\\" and not chiusura.startswith("\\"):
            j += 2
            continue
        if s.startswith(chiusura, j):
            return j
        if s[j] == "\\":
            j += 2
            continue
        j += 1
    return -1


def tex2html(s):
    """Converte il testo di una cosa in HTML; le formule restano per KaTeX."""
    out, i, n = [], 0, len(s)
    while i < n:
        c = s[i]
        # --- formule
        for apre, chiude in (("$$", "$$"), ("\\[", "\\]"), ("\\(", "\\)"), ("$", "$")):
            if s.startswith(apre, i):
                j = _fine_matematica(s, i + len(apre), chiude)
                if j < 0:
                    raise ErroreSorgente(f"formula non chiusa: {s[i:i + 40]!r}")
                formula = " ".join(s[i:j + len(chiude)].split())
                out.append('<span class="mat">' + html.escape(formula, quote=False) + "</span>")
                i = j + len(chiude)
                break
        else:
            # --- comandi
            if c == "\\":
                if i + 1 >= n:
                    i += 1
                    continue
                d = s[i + 1]
                if d.isalpha():
                    m = re.match(r"[A-Za-z]+", s[i + 1:])
                    nome = m.group(0)
                    i += 1 + len(nome)
                    if nome in ACCENTI and len(nome) == 1:
                        i, lettera = _argomento_semplice(s, i)
                        out.append(html.escape(unicodedata.normalize("NFC", lettera + ACCENTI[nome])))
                    elif nome in FORMATI:
                        i = salta_spazi(s, i)
                        if i < n and s[i] == "{":
                            arg, i = leggi_gruppo(s, i)
                            a, b = FORMATI[nome]
                            out.append(a + tex2html(arg) + b)
                    elif nome in ("href", "url"):
                        i = salta_spazi(s, i)
                        url, i = leggi_gruppo(s, i)
                        testo = html.escape(url)
                        if nome == "href":
                            i = salta_spazi(s, i)
                            arg, i = leggi_gruppo(s, i)
                            testo = tex2html(arg)
                        out.append(f'<a href="{html.escape(url.strip())}">{testo}</a>')
                    elif nome == "footnote":
                        i = salta_spazi(s, i)
                        arg, i = leggi_gruppo(s, i)
                        out.append(" (" + tex2html(arg) + ")")
                    elif nome in SIMBOLI:
                        out.append(SIMBOLI[nome])
                        i = salta_spazi(s, i)          # come in TeX
                    else:
                        # comando sconosciuto: tengo il contenuto dell'eventuale argomento
                        k = salta_spazi(s, i)
                        if k < n and s[k] == "{":
                            arg, i = leggi_gruppo(s, k)
                            out.append(tex2html(arg))
                        else:
                            i = k
                elif d in ACCENTI:
                    i, lettera = _argomento_semplice(s, i + 2)
                    out.append(html.escape(unicodedata.normalize("NFC", lettera + ACCENTI[d])))
                elif d == "$":
                    out.append('<span class="dollaro">$</span>')   # non deve aprire una formula
                    i += 2
                elif d in CARATTERI:
                    out.append(CARATTERI[d])
                    i += 2
                else:
                    out.append(html.escape(d))
                    i += 2
            elif c in "{}":
                i += 1
            elif c == "~":
                out.append("\u00a0")
                i += 1
            elif s.startswith("---", i):
                out.append("—")
                i += 3
            elif s.startswith("--", i):
                out.append("–")
                i += 2
            elif s.startswith("``", i):
                out.append("“")
                i += 2
            elif s.startswith("''", i):
                out.append("”")
                i += 2
            elif c == "'":
                out.append("’")
                i += 1
            elif c == "`":
                out.append("‘")
                i += 1
            elif c.isspace():
                if not out or not out[-1].endswith(" "):
                    out.append(" ")
                i += 1
            else:
                out.append(html.escape(c, quote=False))
                i += 1
    return "".join(out).strip()


def _argomento_semplice(s, i):
    i = salta_spazi(s, i)
    if i < len(s) and s[i] == "{":
        arg, i = leggi_gruppo(s, i)
        arg = arg.strip()
        if arg.startswith("\\") and arg[1:] in ("i", "j"):
            arg = {"\\i": "ı", "\\j": "ȷ"}[arg]
        return i, arg
    if i < len(s):
        return i + 1, s[i]
    return i, ""


# ---------------------------------------------------------------- struttura

def leggi_documento(src):
    src = togli_commenti(src)
    doc = {"titolo": "Cose da fare", "autore": "", "aree": [],
           "macro": leggi_macro_matematiche(src)}
    for campo, macro in (("titolo", "titolo"), ("autore", "autore")):
        k = trova_macro(src, macro)
        if k >= 0:
            testo, _ = leggi_gruppo(src, salta_spazi(src, k + len(macro) + 1))
            doc[campo] = tex2html(testo)

    numero = 0
    for m in re.finditer(r"\\begin\s*\{area\}", src):
        i = salta_spazi(src, m.end())
        nome, i = leggi_gruppo(src, i)
        fine = src.find(r"\end{area}", i)
        if fine < 0:
            raise ErroreSorgente(f"manca \\end{{area}} per l'area {nome!r}")
        corpo = src[i:fine]
        area = {"nome": tex2html(nome), "colore": PALETTE[len(doc["aree"]) % len(PALETTE)],
                "cose": []}
        j = 0
        while True:
            kc, kn = trova_macro(corpo, "cosa", j), trova_macro(corpo, "nota", j)
            candidati = [k for k in (kc, kn) if k >= 0]
            if not candidati:
                break
            k = min(candidati)
            if k == kc:
                p = salta_spazi(corpo, k + len(r"\cosa"))
                opz, p = leggi_opzionale(corpo, p)
                p = salta_spazi(corpo, p)
                testo, j = leggi_gruppo(corpo, p)
                numero += 1
                op = leggi_opzioni(opz, " ".join(testo.split())[:50])
                area["cose"].append({"id": f"c{numero}", "testo": tex2html(testo),
                                     "stato": op["stato"], "entro": op["entro"],
                                     "prio": op["prio"], "fatta_il": op["fatta_il"],
                                     "chi": tex2html(op["chi"]), "note": []})
            else:
                p = salta_spazi(corpo, k + len(r"\nota"))
                testo, j = leggi_gruppo(corpo, p)
                if area["cose"]:
                    area["cose"][-1]["note"].append(tex2html(testo))
                else:
                    avviso(f"\\nota prima di ogni \\cosa nell'area {nome!r}: la ignoro")
        doc["aree"].append(area)
    return doc


# ---------------------------------------------------------------- HTML

ICONE = {
    "dafare": '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    "incorso": '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6.5 10h7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    "attesa": '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h10M5 17.5h10M6.2 2.5c0 4.2 3.8 5 3.8 7.5s-3.8 3.3-3.8 7.5M13.8 2.5c0 4.2-3.8 5-3.8 7.5s3.8 3.3 3.8 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7.8 16.4c.6-2 1.4-2.6 2.2-2.9.8.3 1.6.9 2.2 2.9z" fill="currentColor"/></svg>',
    "fatta": '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="17" rx="4" fill="currentColor"/><path d="M5.8 10.4l2.9 2.9 5.6-6.3" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
}
ICONA_CALENDARIO = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
ICONA_BANDIERA = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 15V2M3.5 2.5h8.5l-2 3.2 2 3.3H3.5" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'
NOMI_STATO = {"dafare": "da fare", "incorso": "in corso", "attesa": "in attesa", "fatta": "fatta"}


def data_breve(d, oggi, giorno=True):
    t = (GIORNI[d.weekday()] + " " if giorno else "") + f"{d.day} {MESI[d.month - 1]}"
    return t + (f" {d.year}" if d.year != oggi.year else "")


def etichetta_scadenza(d, oggi):
    diff = (d - oggi).days
    if diff < 0:
        return "rosso", data_breve(d, oggi) + " · " + ("scaduta ieri" if diff == -1 else f"scaduta da {-diff} giorni")
    if diff == 0:
        return "rosso", "oggi"
    if diff == 1:
        return "arancio", "domani"
    if diff < 8:
        return "arancio", data_breve(d, oggi) + f" · tra {diff} giorni"
    return "grigio", data_breve(d, oggi)


def html_cosa(c, oggi):
    pill = []
    if c["entro"] and c["stato"] != "fatta":
        colore, testo = etichetta_scadenza(c["entro"], oggi)
        pill.append(f'<span class="pill scad {colore}">{ICONA_CALENDARIO}<span class="t">{testo}</span></span>')
    if c["stato"] == "incorso":
        pill.append('<span class="pill accento">in corso</span>')
    if c["stato"] == "attesa":
        chi = f": {c['chi']}" if c["chi"] else ""
        pill.append(f'<span class="pill ardesia">in attesa{chi}</span>')
    if c["stato"] == "fatta" and c["fatta_il"]:
        pill.append(f'<span class="pill verde">fatta il {data_breve(c["fatta_il"], oggi, giorno=False)}</span>')
    if c["prio"]:
        colore = {"alta": "rosso", "media": "arancio", "bassa": "grigio"}[c["prio"]]
        pill.append(f'<span class="pill {colore} prio">{ICONA_BANDIERA}{c["prio"]}</span>')
    note = "".join(f'<p class="nota">{n}</p>' for n in c["note"])
    entro = f' data-entro="{c["entro"].isoformat()}"' if c["entro"] else ""
    return (f'<li class="cosa" id="{c["id"]}" data-stato="{c["stato"]}"{entro}>'
            f'<span class="box" title="{NOMI_STATO[c["stato"]]}">{ICONE[c["stato"]]}</span>'
            f'<div class="corpo"><div class="riga"><span class="testo">{c["testo"]}</span>'
            f'<span class="etichette">{"".join(pill)}</span></div>{note}</div></li>')


def plurale(n, uno, molti):
    return f"{n} {uno if n == 1 else molti}"


def genera_html(doc, oggi, pdf, link_modifica):
    aree_html = []
    tutte = [c for a in doc["aree"] for c in a["cose"]]
    for a in doc["aree"]:
        aperte = sum(1 for c in a["cose"] if c["stato"] != "fatta")
        conta = "tutto fatto" if aperte == 0 else f"{aperte} da fare"
        cose = "".join(html_cosa(c, oggi) for c in a["cose"])
        aree_html.append(
            f'<section class="area" style="--c:{a["colore"]}" data-nome="{html.escape(a["nome"])}">'
            f'<h2><span>{a["nome"]}</span><span class="conta">{conta}</span></h2>'
            f'<ul>{cose}</ul><p class="vuota" hidden></p></section>')

    da_fare = [c for c in tutte if c["stato"] != "fatta"]
    scadute = sum(1 for c in da_fare if c["entro"] and (c["entro"] - oggi).days < 0)
    settimana = sum(1 for c in da_fare if c["entro"] and 0 <= (c["entro"] - oggi).days < 8)
    fatte = len(tutte) - len(da_fare)

    sotto = []
    if doc["autore"]:
        sotto.append(doc["autore"])
    sotto.append(f'aggiornata a {GIORNI_LUNGHI[oggi.weekday()]} {oggi.day} '
                 f'{MESI_LUNGHI[oggi.month - 1]} {oggi.year}')
    link = []
    if pdf:
        link.append(f'<a href="{html.escape(pdf)}">PDF</a>')
    if link_modifica:
        link.append(f'<a href="{html.escape(link_modifica)}">modifica su GitHub</a>')

    sostituzioni = {
        "@@TITOLO_TESTO@@": html.escape(re.sub(r"<[^>]+>", "", doc["titolo"])),
        "@@TITOLO@@": doc["titolo"],
        "@@SOTTOTITOLO@@": " · ".join(sotto),
        "@@LINK@@": (' <span class="link">· ' + " · ".join(link) + "</span>") if link else "",
        "@@N_DAFARE@@": str(len(da_fare)),
        "@@SCADUTE@@": plurale(scadute, "scaduta", "scadute"),
        "@@SETTIMANA@@": f"{settimana} entro 7 giorni",
        "@@FATTE@@": plurale(fatte, "fatta", "fatte"),
        "@@NASCONDI_SCADUTE@@": "" if scadute else " hidden",
        "@@NASCONDI_SETTIMANA@@": "" if settimana else " hidden",
        "@@AREE@@": "\n".join(aree_html),
        "@@MACRO@@": json.dumps(doc["macro"], ensure_ascii=False).replace("</", "<\\/"),
        "@@FAVICON@@": "data:image/svg+xml," + ICONE["fatta"].replace('currentColor', '%232563EB')
                       .replace('#fff', '%23fff').replace('"', "'").replace(' aria-hidden=\'true\'', " xmlns='http://www.w3.org/2000/svg'"),
    }
    pagina = MODELLO
    for k, v in sostituzioni.items():
        pagina = pagina.replace(k, v)
    return pagina


MODELLO = r"""<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>@@TITOLO_TESTO@@</title>
<link rel="icon" href="@@FAVICON@@">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>
<style>
:root {
  --sfondo: #FAFAF9; --carta: #FFFFFF; --inchiostro: #1F2933; --smorto: #6B7280;
  --filo: #E7E5E4; --rosso: #DC2626; --arancio: #D97706; --verde: #16A34A;
  --ardesia: #475569; --grigio: #6B7280; --tinta: 5%;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root { --sfondo: #141414; --carta: #1C1C1C; --inchiostro: #E7E5E4; --smorto: #9CA3AF;
          --filo: #2E2E2E; --rosso: #F87171; --arancio: #FBBF24; --verde: #4ADE80;
          --ardesia: #94A3B8; --grigio: #9CA3AF; --tinta: 9%; }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--sfondo); color: var(--inchiostro);
  font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.pagina { max-width: 780px; margin: 0 auto; padding: 40px 20px 64px; }
a { color: inherit; text-underline-offset: 2px; }
header h1 { font-size: 2.3rem; line-height: 1.1; margin: 0 0 6px; letter-spacing: -0.02em; }
.sotto { color: var(--smorto); margin: 0; font-size: 0.95rem; }
.sotto .link a { color: var(--smorto); }
.numeri { display: flex; flex-wrap: wrap; gap: 6px; margin: 16px 0 0; }
.pill { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
  font-size: 0.78rem; line-height: 1; padding: 4px 7px; border-radius: 5px;
  color: color-mix(in srgb, var(--k) 78%, var(--inchiostro));
  background: color-mix(in srgb, var(--k) 13%, transparent); }
.pill svg { width: 12px; height: 12px; flex: none; }
.pill b { font-weight: 700; }
.rosso { --k: var(--rosso); } .arancio { --k: var(--arancio); } .verde { --k: var(--verde); }
.grigio { --k: var(--grigio); } .ardesia { --k: var(--ardesia); } .accento { --k: var(--c); }
.filtri { display: inline-flex; margin: 26px 0 4px; padding: 3px; border-radius: 9px;
  background: color-mix(in srgb, var(--inchiostro) 7%, transparent); }
.filtri button { font: inherit; font-size: 0.88rem; border: 0; background: none; color: var(--smorto);
  padding: 6px 14px; border-radius: 7px; cursor: pointer; }
.filtri button[aria-pressed="true"] { background: var(--carta); color: var(--inchiostro);
  box-shadow: 0 1px 2px rgba(0,0,0,.12); }
.prossime { margin-top: 22px; background: var(--carta); border: 1px solid var(--filo);
  border-radius: 12px; padding: 14px 18px 10px; }
.prossime h2, .area h2 { font-size: 1.15rem; margin: 0 0 8px; display: flex;
  justify-content: space-between; align-items: baseline; gap: 12px; }
.prossime ol { list-style: none; margin: 0; padding: 0; }
.prossime li { display: grid; grid-template-columns: 8px 1fr auto; align-items: baseline;
  column-gap: 10px; row-gap: 3px; padding: 6px 0; border-top: 1px solid var(--filo); }
.prossime li:first-child { border-top: 0; }
.prossime a { text-decoration: none; min-width: 0; overflow-wrap: anywhere; }
.prossime a:hover { text-decoration: underline; }
.pallino { width: 8px; height: 8px; border-radius: 50%; background: var(--c); flex: none;
  transform: translateY(-1px); }
.aree { display: flex; flex-direction: column; gap: 16px; margin-top: 22px; }
.area { background: color-mix(in srgb, var(--c) var(--tinta), var(--carta));
  border-radius: 12px; padding: 16px 18px 12px 22px; box-shadow: inset 3px 0 0 var(--c); }
.area h2 span:first-child { color: color-mix(in srgb, var(--c) 85%, var(--inchiostro)); }
.conta { font-size: 0.85rem; font-weight: 400; color: var(--smorto); }
.area ul { list-style: none; margin: 0; padding: 0; }
.cosa { display: flex; gap: 10px; padding: 5px 0; scroll-margin-top: 20px; border-radius: 6px; }
.cosa:target { background: color-mix(in srgb, var(--c) 14%, transparent);
  box-shadow: 0 0 0 6px color-mix(in srgb, var(--c) 14%, transparent); }
.box { flex: none; width: 18px; height: 18px; margin-top: 2px; color: var(--c); }
.cosa[data-stato="fatta"] .box { color: var(--verde); }
.cosa[data-stato="attesa"] .box { color: var(--ardesia); }
.box svg { width: 100%; height: 100%; display: block; }
.corpo { flex: 1; min-width: 0; }
.riga { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 12px; row-gap: 4px; }
.testo { flex: 1 1 16em; overflow-wrap: anywhere; }
.etichette { margin-left: auto; display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 5px; }
.cosa[data-stato="fatta"] .testo { color: var(--smorto); }
.nota { margin: 2px 0 0; font-size: 0.88rem; font-style: italic; color: var(--smorto); }
.vuota { margin: 4px 0 6px; color: var(--smorto); font-size: 0.92rem; }
.mai { font-variant: small-caps; }
code { font-size: 0.9em; }
.katex { font-size: 1.08em; }
footer { margin-top: 36px; color: var(--smorto); font-size: 0.85rem; }
[hidden] { display: none !important; }
@media (max-width: 520px) {
  .pagina { padding-top: 26px; }
  header h1 { font-size: 1.9rem; }
  .area { padding: 14px 14px 10px 18px; }
  .prossime li { grid-template-columns: 8px 1fr; }
  .prossime li .pill { grid-column: 2; justify-self: start; }
}
@media print {
  .filtri, .prossime { display: none; }
  body { background: #fff; }
}
</style>
</head>
<body>
<div class="pagina">
<header>
  <h1>@@TITOLO@@</h1>
  <p class="sotto">@@SOTTOTITOLO@@@@LINK@@</p>
  <div class="numeri">
    <span class="pill ardesia" id="n-dafare"><b>@@N_DAFARE@@</b>&nbsp;da fare</span>
    <span class="pill rosso" id="n-scadute"@@NASCONDI_SCADUTE@@>@@SCADUTE@@</span>
    <span class="pill arancio" id="n-settimana"@@NASCONDI_SETTIMANA@@>@@SETTIMANA@@</span>
    <span class="pill verde" id="n-fatte">@@FATTE@@</span>
  </div>
</header>

<div class="filtri" role="group" aria-label="Mostra">
  <button type="button" data-filtro="aperte" aria-pressed="true">Da fare</button>
  <button type="button" data-filtro="tutte" aria-pressed="false">Tutte</button>
  <button type="button" data-filtro="fatte" aria-pressed="false">Fatte</button>
</div>

<section class="prossime" id="prossime" hidden>
  <h2><span>Prossime scadenze</span></h2>
  <ol></ol>
</section>

<main class="aree">
@@AREE@@
</main>

<footer>Generata da <code>cose-da-fare.tex</code>.</footer>
</div>

<script>window.MACRO_LATEX = @@MACRO@@;</script>
<script defer>
document.addEventListener("DOMContentLoaded", function () {
  "use strict";
  var MESI = ["gen","feb","mar","apr","mag","giu","lug","ago","set","ott","nov","dic"];
  var GIORNI = ["dom","lun","mar","mer","gio","ven","sab"];
  var adesso = new Date();
  var oggi = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate());

  function leggiData(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function dataBreve(d) {
    var t = GIORNI[d.getDay()] + " " + d.getDate() + " " + MESI[d.getMonth()];
    return d.getFullYear() === oggi.getFullYear() ? t : t + " " + d.getFullYear();
  }
  function etichetta(diff, d) {
    if (diff < 0) return ["rosso", dataBreve(d) + " · " + (diff === -1 ? "scaduta ieri" : "scaduta da " + (-diff) + " giorni")];
    if (diff === 0) return ["rosso", "oggi"];
    if (diff === 1) return ["arancio", "domani"];
    if (diff < 8) return ["arancio", dataBreve(d) + " · tra " + diff + " giorni"];
    return ["grigio", dataBreve(d)];
  }

  // Scadenze relative a oggi (non al giorno in cui è stato generato il sito)
  var cose = Array.prototype.slice.call(document.querySelectorAll(".cosa"));
  var n = { dafare: 0, scadute: 0, settimana: 0, fatte: 0 };
  var conScadenza = [];
  cose.forEach(function (li) {
    if (li.dataset.stato === "fatta") { n.fatte++; return; }
    n.dafare++;
    if (!li.dataset.entro) return;
    var d = leggiData(li.dataset.entro);
    var diff = Math.round((d - oggi) / 86400000);
    if (diff < 0) n.scadute++; else if (diff < 8) n.settimana++;
    var e = etichetta(diff, d);
    var pill = li.querySelector(".scad");
    if (pill) { pill.className = "pill scad " + e[0]; pill.querySelector(".t").textContent = e[1]; }
    conScadenza.push({ li: li, diff: diff, et: e });
  });
  function numero(id, v, uno, molti) {
    var el = document.getElementById(id);
    el.hidden = v === 0 && (id === "n-scadute" || id === "n-settimana");
    el.innerHTML = "<b>" + v + "</b>&nbsp;" + (v === 1 ? uno : molti);
  }
  numero("n-dafare", n.dafare, "da fare", "da fare");
  numero("n-scadute", n.scadute, "scaduta", "scadute");
  numero("n-settimana", n.settimana, "entro 7 giorni", "entro 7 giorni");
  numero("n-fatte", n.fatte, "fatta", "fatte");

  // Prossime scadenze: le scadute e quelle dei prossimi 30 giorni, al massimo 8
  conScadenza.sort(function (a, b) { return a.diff - b.diff; });
  var vicine = conScadenza.filter(function (x) { return x.diff <= 30; }).slice(0, 8);
  if (vicine.length) {
    var ol = document.querySelector("#prossime ol");
    vicine.forEach(function (x) {
      var area = x.li.closest(".area");
      var li = document.createElement("li");
      li.style.setProperty("--c", area.style.getPropertyValue("--c"));
      li.innerHTML = '<span class="pallino" title="' + area.dataset.nome + '"></span>' +
        '<a href="#' + x.li.id + '">' + x.li.querySelector(".testo").innerHTML + "</a>" +
        '<span class="pill ' + x.et[0] + '"></span>';
      li.lastChild.textContent = x.et[1];
      ol.appendChild(li);
    });
    document.getElementById("prossime").hidden = false;
  }

  // Filtri (la scelta resta memorizzata in questo browser)
  var bottoni = Array.prototype.slice.call(document.querySelectorAll(".filtri button"));
  function applica(f) {
    bottoni.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.filtro === f)); });
    cose.forEach(function (li) {
      var fatta = li.dataset.stato === "fatta";
      li.hidden = (f === "aperte" && fatta) || (f === "fatte" && !fatta);
    });
    document.querySelectorAll(".area").forEach(function (a) {
      var visibili = a.querySelectorAll(".cosa:not([hidden])").length;
      var vuota = a.querySelector(".vuota");
      vuota.hidden = visibili > 0;
      vuota.textContent = f === "fatte" ? "Ancora niente di fatto qui." : "Tutto fatto qui.";
    });
    try { localStorage.setItem("cose-da-fare-filtro", f); } catch (e) {}
  }
  bottoni.forEach(function (b) { b.addEventListener("click", function () { applica(b.dataset.filtro); }); });
  var iniziale = "aperte";
  try { iniziale = localStorage.getItem("cose-da-fare-filtro") || "aperte"; } catch (e) {}
  if (["aperte", "tutte", "fatte"].indexOf(iniziale) < 0) iniziale = "aperte";
  applica(iniziale);

  // Formule
  if (window.renderMathInElement) {
    renderMathInElement(document.body, {
      delimiters: [
        { left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true },
        { left: "$", right: "$", display: false }, { left: "\\(", right: "\\)", display: false }
      ],
      macros: window.MACRO_LATEX, throwOnError: false, ignoredTags: ["script", "style", "code"]
    });
  }
});
</script>
</body>
</html>
"""


# ---------------------------------------------------------------- main

def oggi_a_roma():
    try:
        from zoneinfo import ZoneInfo
        return dt.datetime.now(ZoneInfo("Europe/Rome")).date()
    except Exception:
        return dt.date.today()


def link_modifica_github(sorgente):
    repo = os.environ.get("GITHUB_REPOSITORY")
    if not repo:
        return None
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    ramo = os.environ.get("GITHUB_REF_NAME", "main")
    return f"{server}/{repo}/edit/{ramo}/{sorgente}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tex", nargs="?", default="cose-da-fare.tex")
    ap.add_argument("--out", default="sito", help="cartella del sito (default: sito)")
    ap.add_argument("--pdf", help="PDF da copiare nel sito e da linkare")
    args = ap.parse_args()

    with open(args.tex, encoding="utf-8") as f:
        src = f.read()
    try:
        doc = leggi_documento(src)
    except ErroreSorgente as e:
        sys.exit(f"errore in {args.tex}: {e}")

    os.makedirs(args.out, exist_ok=True)
    nome_pdf = None
    if args.pdf:
        if os.path.exists(args.pdf):
            nome_pdf = os.path.basename(args.pdf)
            shutil.copyfile(args.pdf, os.path.join(args.out, nome_pdf))
        else:
            avviso(f"{args.pdf} non esiste: il sito sarà senza PDF")

    pagina = genera_html(doc, oggi_a_roma(), nome_pdf, link_modifica_github(os.path.basename(args.tex)))
    with open(os.path.join(args.out, "index.html"), "w", encoding="utf-8") as f:
        f.write(pagina)
    n = sum(len(a["cose"]) for a in doc["aree"])
    print(f"sito scritto in {args.out}/index.html: {len(doc['aree'])} aree, {n} cose")


if __name__ == "__main__":
    main()
