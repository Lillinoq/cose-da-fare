# Cose da fare

La lista sta tutta in [`cose-da-fare.tex`](cose-da-fare.tex). Dallo stesso file escono due cose:

- un **PDF** impaginato con LaTeX (`cosedafare.sty`);
- un **sito** che GitHub ricostruisce ad ogni commit: <https://lillinoq.github.io/cose-da-fare/>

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
  \cosa[entro=2027-01-15, prio=alta, in corso]{Opzioni insieme}
\end{area}
```

Le aree prendono i colori in ordine, da sole. Una riga che comincia con `%` sparisce dal PDF e dal sito.
Per togliere dal PDF le cose fatte: `\usepackage[nascondifatte]{cosedafare}`.
Le macro matematiche definite nel file con `\newcommand` funzionano anche nel sito.

## Da dove si modifica

| Dove | Come |
|---|---|
| PC con VS Code | Il repo è clonato in `Progetti`. Prima **Sync**, poi modifichi e salvi (il PDF si compila da solo), poi **Commit**: il Sync parte in automatico. |
| Qualsiasi altro PC | Sulla pagina del repo premi il tasto **.** (punto): si apre VS Code nel browser. Modifichi, poi commit dal pannello Git. |
| Telefono | Dal sito tocchi **modifica su GitHub** (oppure apri il file dall'app GitHub, icona della matita), cambi e fai **Commit changes**. |

Dopo ogni commit, in un paio di minuti GitHub rigenera il PDF e il sito (scheda **Actions** del repo).
Il sito calcola le scadenze rispetto al giorno in cui lo apri. Il PDF online viene ricompilato ogni notte.

## Vedere il sito sul proprio PC

```
python genera_sito.py --pdf cose-da-fare.pdf
```

e poi aprire `sito/index.html` nel browser. Serve solo Python, senza pacchetti aggiuntivi.

## File

- `cose-da-fare.tex`: la lista, l'unico file da modificare
- `cosedafare.sty`: l'aspetto del PDF
- `genera_sito.py`: legge il `.tex` e scrive il sito
- `.github/workflows/pdf-e-sito.yml`: compila e pubblica ad ogni commit
- `.vscode/settings.json`: fa partire il Sync subito dopo ogni commit
