# 🔄 Quick-Resume: Modulo MangaWorld IT per Shirox

Manuale di riferimento creato il 2026-09-12, aggiornato il 2026-11-10.

## 📦 Repository

- **Repository GitHub:** `https://github.com/Karelg86/Mang_ITA` (branch `master`)
- **URL modulo per Shirox (l'unico corretto):** `https://raw.githubusercontent.com/Karelg86/Mang_ITA/master/mangita_manga.json`

## 📄 File nel repository

| File | Descrizione |
|------|-------------|
| `mangita_manga.json` | **Manifest in uso** (`type: mangas`, Luna-style) → punta a `manga_extractor.js` |
| `manga_extractor.js` | Script: ricerca, dettagli, capitoli, immagini |
| `test-module.js` | Test offline dello script (Node.js 18+): `node test-module.js` |
| `Quick-Resume.md` | Questo file |

Rimossi il 2026-11-10 (restano nella cronologia git): i manifest obsoleti `main.json` e `mangita.json` (`type: novels`, `scriptUrl` verso un `extractor.js` inesistente).

---

## ⚙️ Architettura tecnica MangaWorld

### Funzioni dell'extractor (contratto Luna, oggetti JS restituiti direttamente)

1. **`searchResults(keyword)`** → `[{ id, title, imageURL }]`
   - GET `/archive?keyword=...`, regex su `href=URL title=TITOLO><img src=IMG`
   - ⚠️ L'HTML è minificato: i titoli di **una parola sono senza virgolette** (`title=Berserk`), quelli di più parole sono quotati (`title="One Piece"`). La regex accetta entrambi
   - Si analizza solo la parte prima della sidebar (`cate-title`): la sidebar "Ultime aggiunte" ha lo stesso markup
   - Nessun filtro per keyword: si restituisce quello che restituisce il sito (trova anche per titoli alternativi)
2. **`extractDetails(url)`** — descrizione dal `<meta name=description>`
3. **`extractChapters(url)`** — capitoli dal JSON `$MC=(window.$MC||[]).concat(...)` nella pagina manga; id capitolo = JSON `{m, s, c}`. Ritorna `{ "Italiano": [[num, [capitolo]]] }`
4. **`extractImages(chapterId)`** — apre `/manga/{m}/{s}/read/{c}/1?style=list` (tutte le pagine nell'HTML, anche per i manga in modalità PAGES)
   - Prende solo le immagini sul CDN in `/chapters/` che contengono l'id del capitolo (mai logo/icone su `www.mangaworld.mx/public/...`)
   - Se nell'HTML ci sono meno immagini delle pagine, completa con i nomi file da `pages` letti dal JSON `$MC`
   - ⚠️ Nei capitoli vecchi l'oggetto JSON ha `"manga":{...}` annidato **prima** di `"pages"`: va letto come JSON, non con una regex

### Rete debole (`soraFetch`)
- Ogni richiesta viene ritentata fino a **3 volte** (pausa 1 s, poi 2 s) se la rete fallisce o il server risponde 5xx/429/408; stop dopo ~50 s (Shirox concede 120 s a ogni funzione del modulo)
- Le **immagini** le scarica Shirox (Kingfisher, timeout 15 s, nessun retry): il modulo non può intervenire. Se una pagina non carica: "Tap to retry" sulla pagina

### Cache HTML (`fetchHtmlCached`, dalla 1.0.4)
- Shirox apre la scheda chiamando `extractDetails` e **poi** `extractChapters` (in sequenza, stessa URL): la seconda legge la pagina dalla cache invece di riscaricarla → scheda aperta in circa metà tempo di rete
- Cache in memoria: **5 minuti**, max **20 pagine**; si azzera quando si cambia modulo (Shirox crea un contesto JS nuovo)
- Non salva: status non 2xx, pagine < 1000 caratteri (manutenzione), sfide Cloudflare (`_cf_chl_opt`, `<title>Just a moment`)
- Nei log: `[Cache] hit <url>` quando la pagina arriva dalla cache
- La pagina del reader (`extractImages`) **non** passa dalla cache

### Come Shirox esegue il modulo (verificato sul sorgente `xibrox/Shirox`, 2026-10-21)
- `soraFetch` è definito nel modulo e chiama `fetchv2` di Shirox, che restituisce una risposta con `.text()` (non una stringa). Gli header del modulo (UA Windows Chrome 120) vengono rispettati
- Shirox ordina i capitoli in modo crescente da solo
- Un solo contesto JS per modulo attivo: le variabili globali (cache) restano vive tra una chiamata e l'altra
- Immagini: Shirox manda già `User-Agent` (Mac Chrome 120), `Referer` = origine del sito, `Accept: image/avif,image/webp,...`
- Reader: precarica 9 pagine + lista e prime 3 pagine del capitolo successivo
- `extractImages` può restituire `{ url, headers }` per pagina e `searchResults` `imageHeaders` per le copertine. ⚠️ **Mai mettere `User-Agent` in questi header**: sovrascrive quello del bypass Cloudflare e le immagini vengono rifiutate. Al massimo solo `Referer`, e solo se un test mostra errori 403
- Le cause di "Page X failed to load" (timeout 15 s, nessun retry) sono dentro Shirox: vanno chieste allo sviluppatore (`.retryStrategy`, timeout 30 s)

---

## 🔁 Procedura di aggiornamento del modulo

1. Modificare `manga_extractor.js` e lanciare `node test-module.js` (test offline, tutte le righe con ✅)
2. **Aumentare `"version"` in `mangita_manga.json`** (es. `1.0.1` → `1.0.2`). Senza questo Shirox NON vede l'aggiornamento
3. Commit + push su `master`
4. **Aspettare ~10 minuti** (GitHub raw ha cache `max-age=300`, anche iOS la rispetta)
5. In Shirox: chiudere l'app dal multitasking e riaprirla → aggiornamento automatico all'avvio
6. Se non si aggiorna: ricaricare il modulo a mano (metodo sicuro)

## 📝 Cambio dominio

Quando il dominio di MangaWorld cambia (es. da `.mx` a `.new`):
1. `mangita_manga.json` — `baseURL`, `searchBaseURL`, `iconURL` + **aumentare `version`**
2. `manga_extractor.js` — `BASE_URL` e le stringhe con il vecchio dominio (regex di `extractChapters`, URL in `extractImages`)
3. Seguire la procedura di aggiornamento sopra

---

## 📜 Storico

- **2026-11-10 — pulizia e test (script invariato, versione 1.0.4)**: rimossi i manifest obsoleti; aggiunto `test-module.js` (test offline con pagine finte: ricerca, capitoli, immagini, cache, retry)
- **1.0.4 (2026-10-21)** — Cache HTML della pagina manga: `extractDetails` + `extractChapters` = 1 download invece di 2. Test offline (risposte simulate, 62/62 sui 3 moduli: risultati identici alla 1.0.3) e primo test sul telefono OK (più veloce, capitoli caricano bene). Backup pre-modifica in `Repository_Kappa\_backup\2026-10-21_pre-cache\`. Nota: dal PC `www.mangaworld.mx` e `cdn.mangaworld.mx` non rispondono a curl (connessione resettata), i test dal vivo vanno fatti sul telefono
- **1.0.3 (2026-10-16)** — Retry delle richieste in `soraFetch` (rete 4G/E): prima un errore di rete dava subito "No pages found". Nota: le pagine MangaWorld pesano 0,5–6 MB (originali JPEG/PNG); su rete lenta il limite resta il timeout di 15 s di Shirox sulle immagini. Backup pre-modifica in `Repository_Kappa\_backup\2026-10-16_pre-retry\`
- **1.0.2 (2026-10-13)** — Fix pagine: i capitoli con JSON "vecchio stile" (es. Overgeared cap. 00–11) davano 0 pagine; lettura pagine da `?style=list` e dal JSON `$MC`; icona modulo corretta (`/favicon.ico` dava 404)
- **1.0.1 (2026-10-13)** — Fix ricerca: titoli di una parola (Berserk, Naruto, Overgeared) non venivano trovati; rimosso filtro keyword e fallback che mostrava le "Ultime aggiunte"; decodifica entità HTML nei titoli

**Dominio corrente configurato nei file:** `www.mangaworld.me`
*(Mantenere quest'ultima riga aggiornata a ogni sostituzione)*

- **1.0.5 (2026-12-04)** — Il sito è passato a `www.mangaworld.me` (il vecchio `.mx` fa 301). HTML nuovo: ricerca con regex tollerante (`card-cover` con `tabindex` tra href e title), capitoli letti dalla lista HTML (`li.ch-row data-chapter`), descrizione con finestra più larga. Verificato dal vivo da PC con Berserk: 3 risultati, 403 capitoli, 115 pagine. Test offline OK. Da provare su Shirox (aggiornare il modulo / refresh in Moduli).
