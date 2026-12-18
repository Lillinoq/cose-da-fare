/* Cose da fare — legge cose-da-fare.tex, lo mostra e, con un token di GitHub,
   lo modifica: ogni modifica fatta qui diventa un commit su quel file. */
(function () {
"use strict";

const DATI = JSON.parse(document.getElementById("dati").textContent);
const CHIAVE_TOKEN = "cose-da-fare-token:" + (DATI.repo || "");
const CHIAVE_FILTRO = "cose-da-fare-filtro";

// Stessi colori di cosedafare.sty, nello stesso ordine
const PALETTE = ["#2563EB", "#0D9488", "#C2410C", "#7C3AED", "#BE185D", "#4D7C0F"];
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const MESI_LUNGHI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
  "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const GIORNI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const GIORNI_LUNGHI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ===================================================================== date

function oggi() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function iso(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function daIso(s) { const p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
function dataValida(v) {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/.exec(v || "");
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 ? iso(d) : null;
}
function giorniDaOggi(s) { return Math.round((daIso(s) - oggi()) / 86400000); }
function dataBreve(s, conGiorno = true) {
  const d = daIso(s);
  const t = (conGiorno ? GIORNI[d.getDay()] + " " : "") + d.getDate() + " " + MESI[d.getMonth()];
  return d.getFullYear() === oggi().getFullYear() ? t : t + " " + d.getFullYear();
}
function etichettaScadenza(s) {
  const diff = giorniDaOggi(s);
  if (diff < 0) return ["rosso", dataBreve(s) + " · " + (diff === -1 ? "scaduta ieri" : "scaduta da " + (-diff) + " giorni")];
  if (diff === 0) return ["rosso", "oggi"];
  if (diff === 1) return ["arancio", "domani"];
  if (diff < 8) return ["arancio", dataBreve(s) + " · tra " + diff + " giorni"];
  return ["grigio", dataBreve(s)];
}

// ===================================================================== lettura del .tex

class ErroreTex extends Error {}

/** Copia del sorgente con i commenti sostituiti da spazi: le posizioni restano le stesse. */
function maschera(src) {
  const out = src.split("");
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "%") { while (i < src.length && src[i] !== "\n") out[i++] = " "; continue; }
    i++;
  }
  return out.join("");
}
function saltaSpazi(s, i) { while (i < s.length && /\s/.test(s[i])) i++; return i; }
function leggiGruppo(s, i) {
  if (s[i] !== "{") throw new ErroreTex("Mi aspettavo una { vicino a «" + s.slice(i, i + 30) + "»");
  for (let j = i, liv = 0; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "{") liv++;
    else if (c === "}" && --liv === 0) return [s.slice(i + 1, j), j + 1];
  }
  throw new ErroreTex("Graffa non chiusa vicino a «" + s.slice(i, i + 30) + "»");
}
function leggiOpzionale(s, i) {
  if (s[i] !== "[") return [null, i];
  for (let j = i + 1, liv = 0; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "{") liv++;
    else if (c === "}") liv--;
    else if (c === "]" && liv === 0) return [s.slice(i + 1, j), j + 1];
  }
  throw new ErroreTex("Parentesi quadra non chiusa vicino a «" + s.slice(i, i + 30) + "»");
}
function trovaMacro(s, nome, da) {
  const re = new RegExp("\\\\" + nome + "(?![A-Za-z@])", "g");
  re.lastIndex = da || 0;
  const m = re.exec(s);
  return m ? m.index : -1;
}
function dividiVirgole(s) {
  const parti = []; let liv = 0, ini = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === "{") liv++; else if (c === "}") liv--;
    else if (c === "," && liv === 0) { parti.push(s.slice(ini, k)); ini = k + 1; }
  }
  parti.push(s.slice(ini));
  return parti;
}
function senzaGraffe(v) {
  v = v.trim();
  if (v[0] === "{") {
    try { const g = leggiGruppo(v, 0); if (g[1] === v.length) return g[0].trim(); } catch (e) { /* lascio com'è */ }
  }
  return v;
}

function leggiOpzioni(testo) {
  const o = { stato: "dafare", entro: null, prio: null, fattaIl: null, chi: "", altre: [], erroreData: false };
  if (!testo) return o;
  for (const parte of dividiVirgole(testo)) {
    const p = parte.trim();
    if (!p) continue;
    let k = p, v = "", liv = 0;
    for (let i = 0; i < p.length; i++) {
      if (p[i] === "{") liv++; else if (p[i] === "}") liv--;
      else if (p[i] === "=" && liv === 0) { k = p.slice(0, i); v = senzaGraffe(p.slice(i + 1)); break; }
    }
    k = k.trim().split(/\s+/).join(" ").toLowerCase();
    if (k === "entro" || k === "scadenza") {
      o.entro = dataValida(v);
      if (!o.entro) { o.erroreData = true; o.altre.push(p); }
    } else if (k === "prio" || k === "priorita" || k === "priorità") {
      const w = v.toLowerCase();
      if (["alta", "media", "bassa"].includes(w)) o.prio = w; else o.altre.push(p);
    } else if (k === "fatta" || k === "fatto") {
      o.stato = "fatta"; o.fattaIl = v ? dataValida(v) : null;
    } else if (k === "in corso" || k === "incorso") {
      o.stato = "incorso";
    } else if (k === "in attesa" || k === "attesa") {
      o.stato = "attesa"; o.chi = v;
    } else {
      o.altre.push(p);
    }
  }
  return o;
}

function leggiMacro(m) {
  const macro = {};
  const re = /\\(?:re|provide|new)command\*?\s*/g;
  let t;
  while ((t = re.exec(m))) {
    try {
      let i = t.index + t[0].length, nome;
      if (m[i] === "{") { const g = leggiGruppo(m, i); nome = g[0].trim(); i = g[1]; }
      else { const n = /^\\[A-Za-z@]+/.exec(m.slice(i)); if (!n) continue; nome = n[0]; i += n[0].length; }
      i = saltaSpazi(m, i); i = leggiOpzionale(m, i)[1];
      i = saltaSpazi(m, i); i = leggiOpzionale(m, i)[1];
      i = saltaSpazi(m, i);
      macro[nome] = leggiGruppo(m, i)[0];
    } catch (e) { /* macro che KaTeX non capirebbe comunque */ }
  }
  const re2 = /\\DeclareMathOperator(\*?)\s*/g;
  while ((t = re2.exec(m))) {
    try {
      const g = leggiGruppo(m, t.index + t[0].length);
      const g2 = leggiGruppo(m, saltaSpazi(m, g[1]));
      macro[g[0].trim()] = "\\operatorname" + t[1] + "{" + g2[0] + "}";
    } catch (e) { /* ignoro */ }
  }
  return macro;
}

/** Struttura del documento, con le posizioni di ogni pezzo nel sorgente. */
function analizza(src) {
  const m = maschera(src);
  const fineDoc = m.search(/\\end\s*\{document\}/);
  const doc = { src, titolo: "Cose da fare", autore: "", macro: leggiMacro(m), aree: [], elementi: [], fineDoc };
  for (const campo of ["titolo", "autore"]) {
    const k = trovaMacro(m, campo, 0);
    if (k >= 0) doc[campo] = leggiGruppo(m, saltaSpazi(m, k + campo.length + 1))[0];
  }
  const re = /\\begin\s*\{area\}/g;
  let t;
  while ((t = re.exec(m))) {
    const g = leggiGruppo(m, saltaSpazi(m, re.lastIndex));
    const reFine = /\\end\s*\{area\}/g;
    reFine.lastIndex = g[1];
    const f = reFine.exec(m);
    if (!f) throw new ErroreTex("Manca \\end{area} per l'area «" + g[0].trim() + "»");
    const area = { indice: doc.aree.length, nome: g[0], inizio: t.index, fineTesta: g[1],
      fine: f.index, fineChiusura: f.index + f[0].length, cose: [] };
    leggiArea(doc, m, area);
    doc.aree.push(area);
    re.lastIndex = area.fineChiusura;
  }
  doc.elementi.forEach((e, i) => { e.id = "e" + i; });
  return doc;
}

function leggiArea(doc, m, area) {
  const src = doc.src;
  const re = /\\(cosa|sotto|nota)(?![A-Za-z@])/g;
  re.lastIndex = area.fineTesta;
  let t, madre = null, ultimo = null;
  while ((t = re.exec(m)) && t.index < area.fine) {
    let p = saltaSpazi(m, re.lastIndex);
    if (t[1] === "nota") {
      const g = leggiGruppo(m, p);
      if (ultimo) {
        ultimo.note.push(g[0]);
        ultimo.fine = g[1];
        if (madre) madre.fineBlocco = g[1];
      }
      re.lastIndex = g[1];
      continue;
    }
    const opz = leggiOpzionale(m, p);
    p = saltaSpazi(m, opz[1]);
    const g = leggiGruppo(m, p);
    const el = { macro: t[1], area, inizio: t.index, fineTesta: g[1], fine: g[1], fineBlocco: g[1],
      opzioni: leggiOpzioni(opz[0]), testo: g[0], testoRaw: src.slice(p + 1, g[1] - 1),
      testa: src.slice(t.index, g[1]), note: [], sotto: [], madre: null, livello: 0 };
    if (t[1] === "sotto" && madre) {
      el.madre = madre; el.livello = 1;
      madre.sotto.push(el);
      madre.fineBlocco = g[1];
    } else {
      area.cose.push(el);
      madre = el;
    }
    doc.elementi.push(el);
    ultimo = el;
    re.lastIndex = g[1];
  }
}

// ===================================================================== da LaTeX a HTML

const ACCENTI = { "`": "\u0300", "'": "\u0301", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304",
  ".": "\u0307", u: "\u0306", v: "\u030c", H: "\u030b", c: "\u0327" };
const FORMATI = { emph: ["<em>", "</em>"], textit: ["<em>", "</em>"], textsl: ["<em>", "</em>"],
  textbf: ["<strong>", "</strong>"], texttt: ["<code>", "</code>"], textsc: ['<span class="mai">', "</span>"],
  underline: ["<u>", "</u>"], textsf: ["", ""], textrm: ["", ""], textup: ["", ""], textnormal: ["", ""],
  mbox: ["", ""], hbox: ["", ""] };
const SIMBOLI = { ldots: "…", dots: "…", LaTeX: "LaTeX", TeX: "TeX", S: "§", copyright: "©",
  textendash: "–", textemdash: "—", euro: "€", EUR: "€", textbackslash: "\\", ss: "ß", ae: "æ", AE: "Æ",
  oe: "œ", OE: "Œ", aa: "å", AA: "Å", o: "ø", O: "Ø", l: "ł", L: "Ł", quad: "\u2003", qquad: "\u2003\u2003",
  newline: "<br>", par: " ", noindent: "", relax: "", smallskip: " ", medskip: " ", bigskip: " ",
  hfill: " ", textasciitilde: "~", textbar: "|" };
const CARATTERI = { "&": "&amp;", "%": "%", "#": "#", "_": "_", "{": "{", "}": "}", " ": " ",
  ",": "\u202f", ";": "\u2005", ":": "\u2005", "!": "", "-": "", "/": "", "@": "", "\\": "<br>" };
const DELIMITATORI = [["$$", "$$"], ["\\[", "\\]"], ["\\(", "\\)"], ["$", "$"]];

function fineFormula(s, i, chiusura) {
  for (let j = i; j < s.length; j++) {
    if (s.startsWith(chiusura, j)) return j;
    if (s[j] === "\\") j++;
  }
  return -1;
}
function argomentoSemplice(s, i) {
  i = saltaSpazi(s, i);
  if (s[i] === "{") {
    const g = leggiGruppo(s, i);
    let a = g[0].trim();
    if (a === "\\i") a = "ı"; else if (a === "\\j") a = "ȷ";
    return [g[1], a];
  }
  return i < s.length ? [i + 1, s[i]] : [i, ""];
}

function tex2html(s) {
  let out = "", i = 0;
  const n = s.length;
  fuori: while (i < n) {
    for (const [apre, chiude] of DELIMITATORI) {
      if (s.startsWith(apre, i)) {
        const j = fineFormula(s, i + apre.length, chiude);
        if (j < 0) { out += esc(s.slice(i)); break fuori; }
        out += '<span class="mat">' + esc(s.slice(i, j + chiude.length).replace(/\s+/g, " ")) + "</span>";
        i = j + chiude.length;
        continue fuori;
      }
    }
    const c = s[i];
    if (c === "\\") {
      const d = s[i + 1];
      if (d === undefined) { i++; continue; }
      if (/[A-Za-z]/.test(d)) {
        const nome = /^[A-Za-z]+/.exec(s.slice(i + 1))[0];
        i += 1 + nome.length;
        if (nome.length === 1 && ACCENTI[nome]) {
          const r = argomentoSemplice(s, i); i = r[0];
          out += esc((r[1] + ACCENTI[nome]).normalize("NFC"));
        } else if (FORMATI[nome]) {
          const k = saltaSpazi(s, i);
          if (s[k] === "{") { const g = leggiGruppo(s, k); out += FORMATI[nome][0] + tex2html(g[0]) + FORMATI[nome][1]; i = g[1]; }
        } else if (nome === "href" || nome === "url") {
          const g = leggiGruppo(s, saltaSpazi(s, i));
          let url = g[0].trim(), testo = esc(url);
          i = g[1];
          if (nome === "href") { const g2 = leggiGruppo(s, saltaSpazi(s, i)); testo = tex2html(g2[0]); i = g2[1]; }
          if (!/^(https?:|mailto:)/i.test(url)) url = "#";
          out += '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + testo + "</a>";
        } else if (nome === "footnote") {
          const g = leggiGruppo(s, saltaSpazi(s, i));
          out += " (" + tex2html(g[0]) + ")"; i = g[1];
        } else if (Object.prototype.hasOwnProperty.call(SIMBOLI, nome)) {
          out += SIMBOLI[nome]; i = saltaSpazi(s, i);
        } else {
          const k = saltaSpazi(s, i);
          if (s[k] === "{") { const g = leggiGruppo(s, k); out += tex2html(g[0]); i = g[1]; } else i = k;
        }
      } else if (ACCENTI[d]) {
        const r = argomentoSemplice(s, i + 2); i = r[0];
        out += esc((r[1] + ACCENTI[d]).normalize("NFC"));
      } else if (d === "$") {
        out += '<span class="dollaro">$</span>'; i += 2;   // non deve aprire una formula
      } else if (Object.prototype.hasOwnProperty.call(CARATTERI, d)) {
        out += CARATTERI[d]; i += 2;
      } else { out += esc(d); i += 2; }
    } else if (c === "{" || c === "}") i++;
    else if (c === "~") { out += "\u00a0"; i++; }
    else if (s.startsWith("---", i)) { out += "—"; i += 3; }
    else if (s.startsWith("--", i)) { out += "–"; i += 2; }
    else if (s.startsWith("``", i)) { out += "“"; i += 2; }
    else if (s.startsWith("''", i)) { out += "”"; i += 2; }
    else if (c === "'") { out += "’"; i++; }
    else if (c === "`") { out += "‘"; i++; }
    else if (/\s/.test(c)) { if (!out.endsWith(" ")) out += " "; i++; }
    else { out += esc(c); i++; }
  }
  return out.trim();
}
function html(s) { try { return tex2html(s); } catch (e) { return esc(s); } }
function piano(s) { return html(s).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'); }
function breve(el) { const t = piano(el.testo).replace(/\s+/g, " "); return t.length > 60 ? t.slice(0, 57) + "…" : t; }

// ===================================================================== scrittura del .tex

function valoreOpzione(v) { return /[,=\[\]]/.test(v) ? "{" + v + "}" : v; }
function costruisciOpzioni(o) {
  const p = [];
  if (o.entro) p.push("entro=" + o.entro);
  if (o.prio) p.push("prio=" + o.prio);
  if (o.stato === "incorso") p.push("in corso");
  if (o.stato === "attesa") p.push(o.chi ? "in attesa=" + valoreOpzione(o.chi) : "in attesa");
  if (o.stato === "fatta") p.push(o.fattaIl ? "fatta=" + o.fattaIl : "fatta");
  const tutte = p.concat(o.altre || []);
  return tutte.length ? "[" + tutte.join(", ") + "]" : "";
}
function testa(macro, o, testoRaw) { return "\\" + macro + costruisciOpzioni(o) + "{" + testoRaw + "}"; }
function codaNote(note, rientro) { return note.map((n) => "\n" + rientro + "\\nota{" + n + "}").join(""); }
function rientroDi(src, pos) {
  const ini = src.lastIndexOf("\n", pos - 1) + 1;
  const pre = src.slice(ini, pos);
  return /^[ \t]*$/.test(pre) ? pre : "";
}
function sostituisci(src, a, b, testo) { return src.slice(0, a) + testo + src.slice(b); }
/** Toglie src[a:b]; se resta una riga vuota, toglie anche quella. */
function togli(src, a, b) {
  const ini = src.lastIndexOf("\n", a - 1) + 1;
  let fine = src.indexOf("\n", b);
  if (fine < 0) fine = src.length;
  if (/^[ \t]*$/.test(src.slice(ini, a)) && /^[ \t\r]*$/.test(src.slice(b, fine))) {
    return src.slice(0, ini) + src.slice(Math.min(fine + 1, src.length));
  }
  return src.slice(0, a) + src.slice(b);
}
/** Inserisce un blocco di righe prima della riga che contiene pos. */
function inserisciPrima(src, pos, blocco) {
  const ini = src.lastIndexOf("\n", pos - 1) + 1;
  if (/^[ \t]*$/.test(src.slice(ini, pos))) return src.slice(0, ini) + blocco + "\n" + src.slice(ini);
  return src.slice(0, pos) + "\n" + blocco + "\n" + src.slice(pos);
}
function rientroNuovaCosa(src, area) {
  if (area.cose.length) return rientroDi(src, area.cose[area.cose.length - 1].inizio);
  return rientroDi(src, area.inizio) + "  ";
}

/** Proteggo i caratteri speciali di LaTeX scritti dal sito (fuori dalle formule). */
function proteggi(t) {
  t = t.replace(/\s*\n\s*/g, " ").trim();
  let out = "", mat = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\\") { out += t.substr(i, 2); i++; continue; }
    if (c === "$") { mat = !mat; out += c; continue; }
    if (c === "%") { out += "\\%"; continue; }
    if (!mat && "&#_".includes(c)) { out += "\\" + c; continue; }
    if (!mat && c === "^") { out += "\\^{}"; continue; }
    out += c;
  }
  return out;
}
function controlla(t) {
  let liv = 0, dollari = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\\") { if (i === t.length - 1) return "Il testo non può finire con \\"; i++; continue; }
    if (c === "{") liv++;
    else if (c === "}") { if (--liv < 0) return "C'è una } senza la sua {"; }
    else if (c === "$") dollari++;
  }
  if (liv > 0) return "C'è una { non chiusa";
  if (dollari % 2) return "C'è un $ non chiuso (per il simbolo del dollaro scrivi \\$)";
  return null;
}

// --- riferimenti stabili a elementi e aree, per riapplicare le modifiche a un file cambiato altrove

function firma(el) { return el.macro + "|" + el.testa; }
function riferimento(doc, el) {
  const f = firma(el); let ordine = 0;
  for (const e of doc.elementi) { if (e === el) break; if (firma(e) === f) ordine++; }
  return { firma: f, ordine, descr: breve(el) };
}
function trova(doc, rif) {
  const c = doc.elementi.filter((e) => firma(e) === rif.firma);
  if (!c.length) throw new ErroreTex("Non trovo più «" + rif.descr + "»: forse è stata cambiata altrove.");
  return c[Math.min(rif.ordine, c.length - 1)];
}
function firmaArea(doc, a) { return doc.src.slice(a.inizio, a.fineTesta); }
function rifArea(doc, a) {
  const f = firmaArea(doc, a); let ordine = 0;
  for (const b of doc.aree) { if (b === a) break; if (firmaArea(doc, b) === f) ordine++; }
  return { firma: f, ordine, descr: piano(a.nome) };
}
function trovaArea(doc, rif) {
  const c = doc.aree.filter((a) => firmaArea(doc, a) === rif.firma);
  if (!c.length) throw new ErroreTex("Non trovo più l'area «" + rif.descr + "».");
  return c[Math.min(rif.ordine, c.length - 1)];
}

// --- le operazioni: ognuna sa riapplicarsi a qualsiasi versione del file

function opSpunta(el, fatta) {
  const rif = riferimento(S.doc, el);
  return {
    descr: (fatta ? "fatta «" : "riaperta «") + rif.descr + "»",
    applica(src) {
      const e = trova(analizza(src), rif);
      const o = Object.assign({}, e.opzioni);
      if (fatta) { o.stato = "fatta"; o.fattaIl = iso(oggi()); } else { o.stato = "dafare"; o.fattaIl = null; }
      return sostituisci(src, e.inizio, e.fineTesta, testa(e.macro, o, e.testoRaw));
    },
  };
}

function opModifica(el, campi) {
  const rif = riferimento(S.doc, el);
  const destinazione = campi.area !== null && el.livello === 0 && campi.area !== el.area.indice
    ? rifArea(S.doc, S.doc.aree[campi.area]) : null;
  return {
    descr: (destinazione ? "spostata «" : "modificata «") + rif.descr + "»",
    applica(src) {
      const e = trova(analizza(src), rif);
      const o = Object.assign({}, e.opzioni, { stato: campi.stato, entro: campi.entro || null,
        prio: campi.prio || null, chi: campi.stato === "attesa" ? campi.chi : "" });
      o.altre = e.opzioni.altre.filter((a) => !/^\s*(entro|scadenza|prio|priorit[aà])\s*=/i.test(a));
      o.fattaIl = campi.stato === "fatta" ? (e.opzioni.stato === "fatta" ? e.opzioni.fattaIl : iso(oggi())) : null;
      const nuovaTesta = testa(e.macro, o, campi.testo === null ? e.testoRaw : campi.testo);
      let s = src, delta = 0;
      if (campi.note !== null) {
        const coda = codaNote(campi.note, rientroDi(src, e.inizio) + "  ");
        s = sostituisci(s, e.fineTesta, e.fine, coda);
        delta += coda.length - (e.fine - e.fineTesta);
      }
      s = sostituisci(s, e.inizio, e.fineTesta, nuovaTesta);
      delta += nuovaTesta.length - (e.fineTesta - e.inizio);
      if (destinazione) {
        const fineBlocco = e.fineBlocco + delta;
        const blocco = s.slice(e.inizio, fineBlocco);
        s = togli(s, e.inizio, fineBlocco);
        const d = analizza(s);
        const a = trovaArea(d, destinazione);
        s = inserisciPrima(s, a.fine, rientroNuovaCosa(s, a) + blocco);
      }
      return s;
    },
  };
}

function opElimina(el) {
  const rif = riferimento(S.doc, el);
  return {
    descr: "eliminata «" + rif.descr + "»",
    applica(src) {
      const e = trova(analizza(src), rif);
      return togli(src, e.inizio, e.livello === 0 ? e.fineBlocco : e.fine);
    },
  };
}

function nuovaTesta(macro, campi) {
  const o = { stato: campi.stato, entro: campi.entro || null, prio: campi.prio || null,
    chi: campi.stato === "attesa" ? campi.chi : "", fattaIl: campi.stato === "fatta" ? iso(oggi()) : null, altre: [] };
  return testa(macro, o, campi.testo);
}

function opAggiungiCosa(area, campi) {
  const rifA = rifArea(S.doc, area);
  return {
    descr: "aggiunta «" + piano(campi.testo).slice(0, 60) + "»",
    applica(src) {
      const a = trovaArea(analizza(src), rifA);
      const r = rientroNuovaCosa(src, a);
      return inserisciPrima(src, a.fine, r + nuovaTesta("cosa", campi) + codaNote(campi.note || [], r + "  "));
    },
  };
}

function opAggiungiSotto(madre, campi) {
  const rif = riferimento(S.doc, madre);
  return {
    descr: "aggiunta «" + piano(campi.testo).slice(0, 60) + "» in «" + rif.descr + "»",
    applica(src) {
      const m = trova(analizza(src), rif);
      const r = m.sotto.length ? rientroDi(src, m.sotto[m.sotto.length - 1].inizio) : rientroDi(src, m.inizio) + "  ";
      const testo = "\n" + r + nuovaTesta("sotto", campi) + codaNote(campi.note || [], r + "  ");
      return src.slice(0, m.fineBlocco) + testo + src.slice(m.fineBlocco);
    },
  };
}

function opNuovaArea(nome) {
  return {
    descr: "nuova area «" + piano(nome) + "»",
    applica(src) {
      const d = analizza(src);
      const blocco = "\\begin{area}{" + nome + "}\n\\end{area}\n";
      if (d.fineDoc < 0) return src.replace(/\s*$/, "\n\n") + blocco;
      return inserisciPrima(src, d.fineDoc, blocco);
    },
  };
}

function opRinominaArea(area, nome) {
  const rifA = rifArea(S.doc, area);
  return {
    descr: "area «" + rifA.descr + "» rinominata «" + piano(nome) + "»",
    applica(src) {
      const a = trovaArea(analizza(src), rifA);
      return sostituisci(src, a.inizio, a.fineTesta, "\\begin{area}{" + nome + "}");
    },
  };
}

function opEliminaArea(area) {
  const rifA = rifArea(S.doc, area);
  return {
    descr: "eliminata l'area «" + rifA.descr + "»",
    applica(src) {
      const a = trovaArea(analizza(src), rifA);
      return togli(src, a.inizio, a.fineChiusura);
    },
  };
}

// ===================================================================== GitHub

const S = { doc: null, locale: DATI.sorgente, remoto: null, ops: [], salvando: false, timer: null, riprova: null };

function token() { try { return localStorage.getItem(CHIAVE_TOKEN) || ""; } catch (e) { return ""; } }
function salvaToken(t) { try { if (t) localStorage.setItem(CHIAVE_TOKEN, t); else localStorage.removeItem(CHIAVE_TOKEN); } catch (e) { /* niente */ } }

async function api(metodo, percorso, corpo, tok) {
  const h = { Accept: "application/vnd.github+json" };
  const t = tok === undefined ? token() : tok;
  if (t) h.Authorization = "Bearer " + t;
  if (corpo) h["Content-Type"] = "application/json";
  const r = await fetch("https://api.github.com" + percorso,
    { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined, cache: "no-store" });
  let j = null;
  try { j = await r.json(); } catch (e) { /* risposta vuota */ }
  if (!r.ok) { const err = new Error((j && j.message) || "HTTP " + r.status); err.status = r.status; throw err; }
  return j;
}
function percorsoFile() { return "/repos/" + DATI.repo + "/contents/" + DATI.file.split("/").map(encodeURIComponent).join("/"); }
function daBase64(b) {
  const bin = atob(b.replace(/\s/g, ""));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(u);
}
function aBase64(t) {
  const u = new TextEncoder().encode(t);
  let bin = "";
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function leggiRemoto(tok) {
  const j = await api("GET", percorsoFile() + "?ref=" + encodeURIComponent(DATI.ramo), null, tok);
  return { testo: daBase64(j.content), sha: j.sha };
}
async function scriviRemoto(testo, sha, messaggio) {
  const j = await api("PUT", percorsoFile(), { message: messaggio, content: aBase64(testo), sha, branch: DATI.ramo });
  return j.content.sha;
}

function statoSalvataggio(testo, errore) {
  const el = $("#salvataggio");
  el.textContent = testo || "";
  el.classList.toggle("errore", !!errore);
}
let timerAvviso = null;
function avviso(testo) {
  const el = $("#avviso");
  el.textContent = testo; el.hidden = false;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => { el.hidden = true; }, 5000);
}

function esegui(op) {
  if (!S.remoto) {
    avviso(location.protocol === "file:" ? "Questa è la copia sul PC: per modificare usa il sito online o il .tex."
      : "Non riesco a leggere il file da GitHub: per ora la lista è in sola lettura.");
    return false;
  }
  let nuovo;
  try { nuovo = op.applica(S.locale); analizza(nuovo); } catch (e) { avviso(e.message); return false; }
  S.locale = nuovo;
  S.ops.push(op);
  disegna();
  programmaSalvataggio(1200);
  return true;
}
function programmaSalvataggio(ritardo) {
  clearTimeout(S.timer);
  statoSalvataggio("Modifiche da salvare…");
  S.timer = setTimeout(salva, ritardo);
}
function ribasa() {
  let s = S.remoto.testo;
  const tenute = [];
  for (const op of S.ops) {
    try { s = op.applica(s); tenute.push(op); } catch (e) { avviso("Modifica scartata, il file era cambiato: " + op.descr); }
  }
  S.ops = tenute;
  S.locale = s;
  disegna();
}
async function salva() {
  if (S.salvando || !S.ops.length) return;
  if (!token()) {
    statoSalvataggio("Modifiche non salvate: collega GitHub", true);
    apriCollega();
    return;
  }
  S.salvando = true;
  statoSalvataggio("Salvataggio…");
  let riuscito = false, riprovare = false;
  try {
    for (let tentativo = 0; ; tentativo++) {
      const inviate = S.ops.length, testo = S.locale;
      let messaggio = "Dal sito: " + S.ops.map((o) => o.descr).join("; ");
      if (messaggio.length > 250) messaggio = messaggio.slice(0, 247) + "…";
      try {
        const sha = await scriviRemoto(testo, S.remoto.sha, messaggio);
        S.remoto = { testo, sha };
        S.ops = S.ops.slice(inviate);
        riuscito = true;
        break;
      } catch (e) {
        if (e.status === 409 && tentativo < 3) { S.remoto = await leggiRemoto(); ribasa(); continue; }
        throw e;
      }
    }
  } catch (e) {
    if (e.status === 401 || e.status === 403 || e.status === 404) {
      statoSalvataggio("Modifiche non salvate: GitHub ha rifiutato il token", true);
      apriCollega("GitHub ha rifiutato il salvataggio (" + e.message + "). Il token deve valere per "
        + DATI.repo + " con il permesso «Contents: Read and write».");
    } else {
      statoSalvataggio("Salvataggio non riuscito (" + e.message + "): riprovo tra poco", true);
      riprovare = true;
    }
  } finally {
    S.salvando = false;
  }
  if (S.ops.length && riuscito) programmaSalvataggio(500);
  else if (riuscito) statoSalvataggio("Salvato ✓ Il PDF si aggiorna tra un paio di minuti");
  else if (riprovare) { clearTimeout(S.riprova); S.riprova = setTimeout(salva, 15000); }
}

async function aggiornaDaRemoto() {
  if (location.protocol === "file:" || !DATI.repo || S.salvando || S.ops.length) return;
  try {
    const r = await leggiRemoto();
    const cambiato = !S.remoto || r.testo !== S.locale;
    S.remoto = r;
    if (cambiato && !S.ops.length) { S.locale = r.testo; disegna(); }
    if ($("#salvataggio").classList.contains("errore")) statoSalvataggio("");
  } catch (e) {
    if (!S.remoto) statoSalvataggio("Non riesco a leggere da GitHub (" + e.message + "): mostro l'ultima versione pubblicata", true);
  }
}

// ===================================================================== disegno

const ICONE = {
  dafare: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  incorso: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6.5 10h7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  attesa: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h10M5 17.5h10M6.2 2.5c0 4.2 3.8 5 3.8 7.5s-3.8 3.3-3.8 7.5M13.8 2.5c0 4.2-3.8 5-3.8 7.5s3.8 3.3 3.8 7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7.8 16.4c.6-2 1.4-2.6 2.2-2.9.8.3 1.6.9 2.2 2.9z" fill="currentColor"/></svg>',
  fatta: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="17" rx="4" fill="currentColor"/><path d="M5.8 10.4l2.9 2.9 5.6-6.3" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const ICONA_CALENDARIO = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const ICONA_BANDIERA = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 15V2M3.5 2.5h8.5l-2 3.2 2 3.3H3.5" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const ICONA_LISTA = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 4h7M7 8h7M7 12h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M1.8 4l1.1 1.1L4.8 3M1.8 8l1.1 1.1L4.8 7M1.8 12l1.1 1.1 1.9-2.1" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const NOMI_STATO = { dafare: "da fare", incorso: "in corso", attesa: "in attesa", fatta: "fatta" };

function htmlElemento(el) {
  const o = el.opzioni, pill = [];
  if (el.sotto.length) {
    const f = el.sotto.filter((s) => s.opzioni.stato === "fatta").length;
    pill.push('<span class="pill ' + (f === el.sotto.length ? "verde" : "ardesia") + '">' + ICONA_LISTA + f + "/" + el.sotto.length + "</span>");
  }
  if (o.erroreData) pill.push('<span class="pill rosso">data non valida</span>');
  if (o.entro && o.stato !== "fatta") {
    const [cls, t] = etichettaScadenza(o.entro);
    pill.push('<span class="pill ' + cls + '">' + ICONA_CALENDARIO + esc(t) + "</span>");
  }
  if (o.stato === "incorso") pill.push('<span class="pill accento">in corso</span>');
  if (o.stato === "attesa") pill.push('<span class="pill ardesia">in attesa' + (o.chi ? ": " + html(o.chi) : "") + "</span>");
  if (o.stato === "fatta" && o.fattaIl) pill.push('<span class="pill verde">fatta il ' + dataBreve(o.fattaIl, false) + "</span>");
  if (o.prio) pill.push('<span class="pill ' + { alta: "rosso", media: "arancio", bassa: "grigio" }[o.prio] + '">' + ICONA_BANDIERA + o.prio + "</span>");
  const note = el.note.map((n) => '<p class="nota">' + html(n) + "</p>").join("");
  const sotto = el.sotto.length ? '<ul class="sottocose">' + el.sotto.map(htmlElemento).join("") + "</ul>" : "";
  const azione = o.stato === "fatta" ? "Segna come da fare" : "Segna come fatta";
  return '<li class="cosa' + (el.livello ? " sottocosa" : "") + '" id="' + el.id + '" data-stato="' + o.stato + '">'
    + '<button type="button" class="box" data-azione="spunta" title="' + NOMI_STATO[o.stato] + " · " + azione + '" aria-label="' + azione + '">' + ICONE[o.stato] + "</button>"
    + '<div class="corpo"><div class="riga"><span class="testo" data-azione="modifica" tabindex="0" title="Modifica">' + html(el.testo) + "</span>"
    + '<span class="etichette">' + pill.join("") + "</span></div>" + note + sotto + "</div></li>";
}

function disegna() {
  let doc;
  try { doc = analizza(S.locale); } catch (e) {
    $("#aree").innerHTML = '<p class="errore">Il file ha un errore che non riesco a leggere: ' + esc(e.message)
      + ". Correggilo nel .tex.</p>";
    return;
  }
  S.doc = doc;
  const t0 = oggi();

  $("#titolo").innerHTML = html(doc.titolo);
  document.title = piano(doc.titolo);
  const sotto = [];
  if (doc.autore.trim()) sotto.push(html(doc.autore));
  sotto.push(GIORNI_LUNGHI[t0.getDay()] + " " + t0.getDate() + " " + MESI_LUNGHI[t0.getMonth()] + " " + t0.getFullYear());
  $("#sottotitolo").innerHTML = sotto.join(" · ");
  const link = [];
  if (DATI.pdf) link.push('<a href="' + esc(DATI.pdf) + '">PDF</a>');
  if (DATI.repo) link.push('<a href="https://github.com/' + esc(DATI.repo) + "/edit/" + esc(DATI.ramo) + "/" + esc(DATI.file) + '" target="_blank" rel="noopener">.tex su GitHub</a>');
  $("#link").innerHTML = link.length ? " · " + link.join(" · ") : "";

  // aree
  $("#aree").innerHTML = doc.aree.map((a, i) => {
    const aperte = a.cose.filter((c) => c.opzioni.stato !== "fatta").length;
    const conta = !a.cose.length ? "vuota" : aperte === 0 ? "tutto fatto" : aperte + " da fare";
    return '<section class="area" style="--c:' + PALETTE[i % PALETTE.length] + '" data-area="' + i + '">'
      + '<h2><button type="button" class="nome" data-azione="area" title="Rinomina o elimina">' + html(a.nome) + "</button>"
      + '<span class="conta">' + conta + "</span></h2>"
      + "<ul>" + a.cose.map(htmlElemento).join("") + '</ul><p class="vuota" hidden></p>'
      + '<p class="aggiungi"><button type="button" class="link-bottone" data-azione="aggiungi">+ Aggiungi</button></p></section>';
  }).join("") || '<p class="vuota">Nessuna area: creane una qui sotto.</p>';

  // numeri in alto (solo le cose, non le sottocose: come nel PDF)
  const cose = doc.aree.flatMap((a) => a.cose);
  const aperte = cose.filter((c) => c.opzioni.stato !== "fatta");
  const scadute = aperte.filter((c) => c.opzioni.entro && giorniDaOggi(c.opzioni.entro) < 0).length;
  const settimana = aperte.filter((c) => c.opzioni.entro && giorniDaOggi(c.opzioni.entro) >= 0 && giorniDaOggi(c.opzioni.entro) < 8).length;
  const fatte = cose.length - aperte.length;
  const numeri = ['<span class="pill ardesia"><b>' + aperte.length + "</b>&nbsp;da fare</span>"];
  if (scadute) numeri.push('<span class="pill rosso"><b>' + scadute + "</b>&nbsp;" + (scadute === 1 ? "scaduta" : "scadute") + "</span>");
  if (settimana) numeri.push('<span class="pill arancio"><b>' + settimana + "</b>&nbsp;entro 7 giorni</span>");
  numeri.push('<span class="pill verde"><b>' + fatte + "</b>&nbsp;" + (fatte === 1 ? "fatta" : "fatte") + "</span>");
  $("#numeri").innerHTML = numeri.join("");

  // prossime scadenze: scadute e prossimi 30 giorni, al massimo 8 (anche le sottocose)
  const conScadenza = doc.elementi.filter((e) => e.opzioni.entro && e.opzioni.stato !== "fatta"
    && !(e.madre && e.madre.opzioni.stato === "fatta"))
    .map((e) => ({ e, diff: giorniDaOggi(e.opzioni.entro) }))
    .filter((x) => x.diff <= 30)
    .sort((a, b) => a.diff - b.diff)
    .slice(0, 8);
  $("#prossime ol").innerHTML = conScadenza.map(({ e }) => {
    const [cls, t] = etichettaScadenza(e.opzioni.entro);
    const madre = e.madre ? '<span class="madre">' + html(e.madre.testo) + " › </span>" : "";
    return '<li style="--c:' + PALETTE[e.area.indice % PALETTE.length] + '"><span class="pallino" title="' + esc(piano(e.area.nome)) + '"></span>'
      + '<a href="#' + e.id + '">' + madre + html(e.testo) + '</a><span class="pill ' + cls + '">' + esc(t) + "</span></li>";
  }).join("");
  $("#prossime").hidden = !conScadenza.length;

  applicaFiltro(filtroCorrente());
  aggiornaCollega();
  if (window.renderMathInElement) {
    window.renderMathInElement($(".pagina"), {
      delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true },
        { left: "$", right: "$", display: false }, { left: "\\(", right: "\\)", display: false }],
      macros: Object.assign({}, doc.macro), throwOnError: false, ignoredTags: ["script", "style", "code", "textarea", "option"],
    });
  }
}

// ===================================================================== filtri

function filtroCorrente() {
  let f = "aperte";
  try { f = localStorage.getItem(CHIAVE_FILTRO) || "aperte"; } catch (e) { /* niente */ }
  return ["aperte", "tutte", "fatte"].includes(f) ? f : "aperte";
}
function applicaFiltro(f) {
  document.querySelectorAll(".filtri button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filtro === f)));
  document.querySelectorAll(".cosa").forEach((li) => {
    const fatta = li.dataset.stato === "fatta";
    li.hidden = li.classList.contains("sottocosa")
      ? f === "aperte" && fatta
      : (f === "aperte" && fatta) || (f === "fatte" && !fatta);
  });
  document.querySelectorAll(".area").forEach((a) => {
    const visibili = a.querySelectorAll(":scope > ul > .cosa:not([hidden])").length;
    const vuota = a.querySelector(".vuota");
    const totale = a.querySelectorAll(":scope > ul > .cosa").length;
    vuota.hidden = visibili > 0 || totale === 0;
    vuota.textContent = f === "fatte" ? "Ancora niente di fatto qui." : "Tutto fatto qui.";
  });
  try { localStorage.setItem(CHIAVE_FILTRO, f); } catch (e) { /* niente */ }
}
document.querySelectorAll(".filtri button").forEach((b) => b.addEventListener("click", () => applicaFiltro(b.dataset.filtro)));

// ===================================================================== finestre

const dlgCosa = $("#dlg-cosa"), formCosa = $("#form-cosa");
let finestra = null;   // { modo: "modifica" | "nuova" | "nuovasotto", el, area, madre, iniziali }

function mostraErrore(sel, testo) { const p = $(sel); p.textContent = testo || ""; p.hidden = !testo; }
function testoInModifica(s) { return s.replace(/\s+/g, " ").trim(); }

function apriCosa(modo, { el = null, area = null, madre = null } = {}) {
  finestra = { modo, el, area, madre };
  const f = formCosa.elements;
  const o = el ? el.opzioni : { stato: "dafare", entro: null, prio: null, chi: "" };
  f.testo.value = el ? testoInModifica(el.testo) : "";
  f.stato.value = o.stato;
  f.entro.value = o.entro || "";
  f.prio.value = o.prio || "";
  f.chi.value = o.chi ? testoInModifica(o.chi) : "";
  f.note.value = el ? el.note.map(testoInModifica).join("\n") : "";
  f.area.innerHTML = S.doc.aree.map((a, i) => '<option value="' + i + '">' + esc(piano(a.nome)) + "</option>").join("");
  const livello0 = modo === "nuova" || (modo === "modifica" && el.livello === 0);
  if (livello0) f.area.value = String(el ? el.area.indice : area.indice);
  formCosa.querySelector(".solo-cosa").hidden = !livello0;
  $("#dlg-cosa-elimina").hidden = modo !== "modifica";
  $("#dlg-cosa-sotto").hidden = !(modo === "modifica" && el.livello === 0);
  $("#dlg-cosa-titolo").textContent = modo === "nuova" ? "Nuova cosa in «" + piano(area.nome) + "»"
    : modo === "nuovasotto" ? "Nuova sottocosa di «" + breve(madre) + "»"
    : el.livello ? "Modifica sottocosa" : "Modifica";
  finestra.iniziali = { testo: f.testo.value, note: f.note.value, chi: f.chi.value };
  aggiornaAttesa();
  mostraErrore("#dlg-cosa-errore", "");
  dlgCosa.showModal();
  if (modo !== "modifica") f.testo.focus();
}
function aggiornaAttesa() { formCosa.querySelector(".solo-attesa").hidden = formCosa.elements.stato.value !== "attesa"; }
formCosa.elements.stato.addEventListener("change", aggiornaAttesa);
function modificheNellaFinestra() {
  const f = formCosa.elements, i = finestra.iniziali;
  return f.testo.value !== i.testo || f.note.value !== i.note || f.chi.value !== i.chi;
}

formCosa.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = formCosa.elements, w = finestra;
  const testoCambiato = w.modo !== "modifica" || f.testo.value !== w.iniziali.testo;
  let testo = null;
  if (testoCambiato) {
    if (!f.testo.value.trim()) return mostraErrore("#dlg-cosa-errore", "Il testo non può essere vuoto.");
    testo = proteggi(f.testo.value);
    const err = controlla(testo);
    if (err) return mostraErrore("#dlg-cosa-errore", err);
  }
  let chi = "";
  if (f.stato.value === "attesa") {
    chi = f.chi.value === w.iniziali.chi && w.el ? w.el.opzioni.chi : proteggi(f.chi.value);
    const err = controlla(chi);
    if (err) return mostraErrore("#dlg-cosa-errore", "In «in attesa di»: " + err);
  }
  let note = null;
  if (w.modo !== "modifica" || f.note.value !== w.iniziali.note) {
    note = f.note.value.split("\n").map((r) => r.trim()).filter(Boolean).map(proteggi);
    for (const n of note) { const err = controlla(n); if (err) return mostraErrore("#dlg-cosa-errore", "In una nota: " + err); }
  }
  const campi = { testo, stato: f.stato.value, entro: f.entro.value || null, prio: f.prio.value || null, chi, note,
    area: formCosa.querySelector(".solo-cosa").hidden ? null : +f.area.value };
  let op;
  if (w.modo === "modifica") op = opModifica(w.el, campi);
  else if (w.modo === "nuova") op = opAggiungiCosa(S.doc.aree[campi.area], campi);
  else op = opAggiungiSotto(w.madre, campi);
  if (esegui(op)) dlgCosa.close();
});
$("#dlg-cosa-annulla").addEventListener("click", () => dlgCosa.close());
$("#dlg-cosa-elimina").addEventListener("click", () => {
  const el = finestra.el;
  const domanda = "Eliminare «" + breve(el) + "»" + (el.sotto.length ? " e le sue " + el.sotto.length + " sottocose" : "") + "?";
  if (confirm(domanda) && esegui(opElimina(el))) dlgCosa.close();
});
$("#dlg-cosa-sotto").addEventListener("click", () => {
  if (modificheNellaFinestra() && !confirm("Le modifiche fatte in questa finestra non verranno salvate. Continuare?")) return;
  const madre = finestra.el;
  dlgCosa.close();
  apriCosa("nuovasotto", { madre });
});

// --- aree
const dlgArea = $("#dlg-area"), formArea = $("#form-area");
let areaInModifica = null;
function apriArea(area) {
  areaInModifica = area;
  formArea.elements.nome.value = area ? testoInModifica(area.nome) : "";
  $("#dlg-area-titolo").textContent = area ? "Area «" + piano(area.nome) + "»" : "Nuova area";
  $("#dlg-area-elimina").hidden = !area;
  mostraErrore("#dlg-area-errore", "");
  dlgArea.showModal();
  formArea.elements.nome.focus();
}
formArea.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = formArea.elements.nome.value;
  if (!v.trim()) return mostraErrore("#dlg-area-errore", "Il nome non può essere vuoto.");
  if (areaInModifica && v === testoInModifica(areaInModifica.nome)) { dlgArea.close(); return; }
  const nome = proteggi(v);
  const err = controlla(nome);
  if (err) return mostraErrore("#dlg-area-errore", err);
  if (esegui(areaInModifica ? opRinominaArea(areaInModifica, nome) : opNuovaArea(nome))) dlgArea.close();
});
$("#dlg-area-annulla").addEventListener("click", () => dlgArea.close());
$("#dlg-area-elimina").addEventListener("click", () => {
  const a = areaInModifica, n = a.cose.length;
  const domanda = "Eliminare l'area «" + piano(a.nome) + "»" + (n ? " con le sue " + n + " cose" : "") + "?";
  if (confirm(domanda) && esegui(opEliminaArea(a))) dlgArea.close();
});
$("#nuova-area").addEventListener("click", () => apriArea(null));

// --- collegamento a GitHub
const dlgCollega = $("#dlg-collega"), formCollega = $("#form-collega");
function apriCollega(messaggio) {
  if (!DATI.repo) return;
  const proprietario = DATI.repo.split("/")[0];
  $("#nome-repo").textContent = DATI.repo;
  $("#nome-repo-2").textContent = DATI.repo;
  $("#link-token").href = "https://github.com/settings/personal-access-tokens/new?name="
    + encodeURIComponent("cose-da-fare (sito)") + "&description=" + encodeURIComponent("Modifiche dal sito a " + DATI.repo)
    + "&target_name=" + encodeURIComponent(proprietario) + "&expires_in=366&contents=write";
  formCollega.elements.token.value = "";
  $("#dlg-collega-scollega").hidden = !token();
  mostraErrore("#dlg-collega-errore", messaggio || "");
  if (!dlgCollega.open) dlgCollega.showModal();
}
formCollega.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const t = formCollega.elements.token.value.trim();
  if (!t) return mostraErrore("#dlg-collega-errore", "Incolla il token.");
  mostraErrore("#dlg-collega-errore", "Controllo il token…");
  try {
    const r = await leggiRemoto(t);
    salvaToken(t);
    dlgCollega.close();
    if (!S.ops.length) { S.remoto = r; if (r.testo !== S.locale) { S.locale = r.testo; disegna(); } }
    aggiornaCollega();
    avviso("Collegato: da questo browser puoi modificare la lista.");
    if (S.ops.length) salva();
  } catch (e) {
    mostraErrore("#dlg-collega-errore", "GitHub non accetta questo token per " + DATI.repo + " (" + e.message + ").");
  }
});
$("#dlg-collega-annulla").addEventListener("click", () => dlgCollega.close());
$("#dlg-collega-scollega").addEventListener("click", () => {
  salvaToken("");
  dlgCollega.close();
  aggiornaCollega();
  avviso("Token tolto da questo browser.");
});
function aggiornaCollega() {
  const b = $("#apri-collega");
  b.hidden = !DATI.repo || location.protocol === "file:";
  b.textContent = token() ? "Questo browser può modificare (cambia token)" : "Collega GitHub per modificare da qui";
}
$("#apri-collega").addEventListener("click", () => apriCollega());

// ===================================================================== clic sulla lista

$("#aree").addEventListener("click", (ev) => {
  if (ev.target.closest("a")) return;
  const b = ev.target.closest("[data-azione]");
  if (!b || !S.doc) return;
  const azione = b.dataset.azione;
  if (azione === "aggiungi" || azione === "area") {
    const area = S.doc.aree[+b.closest(".area").dataset.area];
    if (azione === "aggiungi") apriCosa("nuova", { area }); else apriArea(area);
    return;
  }
  const li = b.closest(".cosa");
  const el = S.doc.elementi.find((e) => e.id === li.id);
  if (!el) return;
  if (azione === "spunta") esegui(opSpunta(el, el.opzioni.stato !== "fatta"));
  else if (azione === "modifica") apriCosa("modifica", { el });
});
$("#aree").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.matches(".testo")) ev.target.click();
});

window.addEventListener("beforeunload", (ev) => {
  if (S.ops.length) { ev.preventDefault(); ev.returnValue = ""; }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") aggiornaDaRemoto(); });

// ===================================================================== avvio

disegna();
if (location.protocol === "file:" || !DATI.repo) {
  statoSalvataggio(location.protocol === "file:" ? "Copia sul PC: sola lettura" : "");
} else {
  aggiornaDaRemoto();
}
})();
