# Cose da fare

La lista sta tutta in [`cose-da-fare.tex`](cose-da-fare.tex). Da lì escono due cose:

- un **PDF** impaginato con LaTeX (`cosedafare.sty`);
- un **sito**, <https://lillinoq.github.io/cose-da-fare/>, da cui si può anche modificare la lista.

Le due strade portano allo stesso file: una modifica fatta dal sito diventa un commit su
`cose-da-fare.tex`, e una modifica fatta al `.tex` compare nel sito appena la mandi su GitHub.

## Come si scrive

```latex
\begin{area}{Ricerca}
  \cosa{Una cosa da fare, anche con $d_B \le \|f-g\|_\infty$}
  \cosa[entro=2027-01-15]{Con una scadenza (AAAA-MM-GG)}
  \cosa[prio=alta]{Con una priorità: alta, media, bassa}
  \cosa[in corso]{Iniziata}
  \cosa[in attesa=risposta di Mario]{Ferma per qualcun altro}
  \cosa[fatta=2026-12-18]{Fatta (la data è facoltativa: basta [fatta])}
    \nota{Una nota sotto la cosa precedente.}
  \cosa[entro=2027-01-20]{Una cosa con sottocose}
    \sotto[fatta]{Prima parte}
    \sotto[entro=2027-01-12]{Seconda parte}
      \nota{Una nota sotto la sottocosa.}
\end{area}
```

- Le sottocose (`\sotto`) vanno subito sotto la loro `\cosa` e hanno le stesse opzioni. La cosa madre mostra a che punto sei (per esempio 1/2).
- Le aree prendono i colori in ordine, da sole.
- Una riga che comincia con `%` sparisce dal PDF e dal sito.
- Per togliere dal PDF le cose fatte: `\usepackage[nascondifatte]{cosedafare}`.
- Le macro matematiche definite nel file con `\newcommand` funzionano anche nel sito.

## Da dove si modifica

| Dove | Come |
|---|---|
| Sito (telefono o qualsiasi PC) | Spunti la casella; tocchi un testo per modificarlo, cambiare stato, scadenza o area, aggiungere sottocose o eliminarlo; **+ Aggiungi** in fondo a un'area; tocchi il nome di un'area per rinominarla. Il salvataggio parte da solo dopo un secondo. |
| PC con VS Code | Il repo è clonato in `Progetti`. Prima **Sync**, poi modifichi e salvi (il PDF si compila da solo), poi **Commit**: il Sync parte in automatico. Funziona anche offline: le modifiche partono al primo Sync. |
| PC senza VS Code | Sulla pagina del repo premi il tasto **.** (punto): si apre VS Code nel browser. |

**Una volta per dispositivo** il sito chiede un token di GitHub: il link nella finestra apre la pagina di
GitHub già compilata (nome, durata di un anno, permesso *Contents: Read and write*); lì va scelto
**Only select repositories → cose-da-fare**. Il token resta salvato solo in quel browser
e si toglie da *Questo browser può modificare (cambia token)* in fondo alla pagina.

Se lo stesso file cambia in due posti insieme, il sito riapplica le sue modifiche sull'ultima versione.
In VS Code, invece, conviene sempre fare Sync prima di cominciare.

Dopo ogni commit, in un paio di minuti GitHub ricompila il PDF (scheda **Actions** del repo).
Il PDF online viene ricompilato anche ogni notte, per tenere aggiornati i «tra N giorni».

## Vedere il sito sul proprio PC

```
python genera_sito.py --pdf cose-da-fare.pdf
```

e poi aprire `sito/index.html` nel browser: mostra il `.tex` locale, in sola lettura.

## File

- `cose-da-fare.tex`: la lista
- `cosedafare.sty`: l'aspetto del PDF
- `web/`: il sito (`app.js` legge e modifica il `.tex`, `stile.css` l'aspetto)
- `genera_sito.py`: prepara la cartella `sito/` da pubblicare
- `.github/workflows/pdf-e-sito.yml`: compila e pubblica ad ogni commit
- `.vscode/settings.json`: fa partire il Sync subito dopo ogni commit
