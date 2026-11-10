/**
 * Test offline per manga_extractor.js - MangaWorld IT (Node.js 18+)
 *
 * Uso:
 *   node test-module.js          -> test OFFLINE con pagine finte (non tocca internet)
 *
 * Lo script viene caricato in un contesto isolato, come fa Shirox con JavaScriptCore.
 * fetchv2 non esiste in Node: soraFetch usa fetch, qui sostituito da risposte finte.
 * Non c'è un test dal vivo: dal PC www.mangaworld.mx non risponde (connessione resettata),
 * la prova vera si fa sul telefono.
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SCRIPT_PATH = process.env.EXTRACTOR || path.join(__dirname, "manga_extractor.js");
const BASE = "https://www.mangaworld.mx";

function loadExtractor(fetchImpl) {
  const context = vm.createContext({
    fetch: fetchImpl,
    console: { log() {}, error: console.error },
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(fs.readFileSync(SCRIPT_PATH, "utf8"), context, { filename: path.basename(SCRIPT_PATH) });
  return context;
}

let failures = 0;
function check(label, condition, detail = "") {
  console.log(`${condition ? "✅" : "❌"} ${label}${detail ? "  ->  " + detail : ""}`);
  if (!condition) failures++;
}

// Le pagine vere superano sempre i 1000 caratteri: sotto quella soglia il modulo non le mette in cache
const FILLER = `<!-- ${"x".repeat(1200)} -->`;

const MANGA_URL = `${BASE}/manga/1234/berserk`;
const CHAP_1 = "aaaaaaaaaaaaaaaaaaaaaaa1";
const CHAP_2 = "aaaaaaaaaaaaaaaaaaaaaaa2";
const CHAP_105 = "aaaaaaaaaaaaaaaaaaaaaa15";
const VOLUME = "bbbbbbbbbbbbbbbbbbbbbbb1";

const SEARCH_HTML = `<html>${FILLER}<div class=comics-grid>
<a class=thumb href=${BASE}/manga/1234/berserk title=Berserk><img src=https://cdn.mangaworld.mx/mangas/berserk.jpg alt=Berserk></a>
<a class="thumb" href="${BASE}/manga/2/one-piece" title="One Piece"> <img class="lazy" src="https://cdn.mangaworld.mx/mangas/op.jpg"></a>
<a class="thumb" href="${BASE}/manga/3/attacco" title="L&#039;attacco dei giganti"><img src="https://cdn.mangaworld.mx/mangas/aot.jpg"></a>
<a class="thumb" href="${BASE}/manga/2/one-piece" title="One Piece"><img src="https://cdn.mangaworld.mx/mangas/op.jpg"></a>
</div>
<div class=cate-title>Ultime aggiunte</div>
<a class=thumb href=${BASE}/manga/99/sidebar title=Sidebar><img src=https://cdn.mangaworld.mx/mangas/side.jpg></a>
</html>`;

// I volumi non hanno "pages"; il volume con pages:[] e nome "Volume" va comunque escluso
const MANGA_JSON = {
  o: {
    w: [[0, {
      manga: { _id: "cccccccccccccccccccccccc", title: "Berserk" },
      volumes: [{
        volume: { _id: VOLUME, name: "Volume 01", pages: [] },
        chapters: [
          { _id: CHAP_105, name: "Capitolo 10.5", pages: ["1.jpg"] },
          { _id: CHAP_2, name: "Capitolo 02", pages: ["1.jpg", "2.jpg"] },
          { _id: CHAP_1, name: "Capitolo 01", pages: ["1.jpg"] },
          { _id: CHAP_1, name: "Capitolo 01", pages: ["1.jpg"] },
        ],
      }],
    }]],
  },
};
const MANGA_HTML = `<html><head><meta name=description content="Guts &quot;il guerriero nero&quot; &amp; la sua spada.">${FILLER}</head>
<body><script>$MC=(window.$MC||[]).concat(${JSON.stringify(MANGA_JSON)})</script></body></html>`;

// Capitolo "vecchio stile": l'oggetto ha "manga" annidato PRIMA di "pages"
const READER_JSON = {
  o: { w: [[0, { chapter: { _id: CHAP_2, manga: { _id: "cccccccccccccccccccccccc", slug: "berserk" }, pages: ["1.jpg", "2.jpg", "3.jpg"] } }]] },
};
const READER_URL = `${BASE}/manga/1234/berserk/read/${CHAP_2}/1?style=list`;
const READER_HTML = `<html>${FILLER}<img class=logo src=${BASE}/public/assets/logo.png>
<img class=page-image src="https://cdn.mangaworld.mx/chapters/berserk-1234/capitolo-02-${CHAP_2}/1.jpg">
<img class=page-image src="https://cdn.mangaworld.mx/chapters/berserk-1234/capitolo-02-${CHAP_2}/2.jpg">
<img class=page-image src="https://cdn.mangaworld.mx/chapters/altro-manga/capitolo-99-ffffffffffffffffffffffff/1.jpg">
<script>$MC=(window.$MC||[]).concat(${JSON.stringify(READER_JSON)})</script></html>`;

function makeMockFetch(pages, calls = {}) {
  const fetchImpl = async (url) => {
    calls[url] = (calls[url] || 0) + 1;
    const body = Object.prototype.hasOwnProperty.call(pages, url) ? pages[url] : "";
    return { status: 200, text: async () => body };
  };
  return { calls, fetchImpl };
}

// Le prime risposte per ogni URL sono errori: codice HTTP oppure "rete" (eccezione)
function flaky(pages, failuresList) {
  const base = makeMockFetch(pages);
  const calls = {};
  const fetchImpl = async (url, options) => {
    calls[url] = (calls[url] || 0) + 1;
    const failure = failuresList[calls[url] - 1];
    if (failure === "rete") throw new Error("network down");
    if (failure) return { status: failure, text: async () => "" };
    return base.fetchImpl(url, options);
  };
  return { calls, fetchImpl };
}

async function run() {
  console.log("\n🧪 Test OFFLINE MangaWorld IT\n");
  const searchUrl = `${BASE}/archive?keyword=berserk`;
  const pages = { [searchUrl]: SEARCH_HTML, [MANGA_URL]: MANGA_HTML, [READER_URL]: READER_HTML };

  // --- Ricerca ---
  let mock = makeMockFetch(pages);
  let ex = loadExtractor(mock.fetchImpl);
  const results = await ex.searchResults("berserk");
  check("search: 3 risultati, senza doppioni e senza la sidebar", results.length === 3, `${results.length}`);
  check("search: titolo di una parola senza virgolette", results[0] && results[0].title === "Berserk" && results[0].id === MANGA_URL, results[0] && results[0].title);
  check("search: titolo di più parole tra virgolette", results[1] && results[1].title === "One Piece");
  check("search: apostrofo decodificato", results[2] && results[2].title === "L'attacco dei giganti", results[2] && results[2].title);
  check("search: copertina", results[0] && results[0].imageURL === "https://cdn.mangaworld.mx/mangas/berserk.jpg");
  check("search: pagina vuota -> []", (await loadExtractor(makeMockFetch({}).fetchImpl).searchResults("niente")).length === 0);

  // --- Scheda: dettagli + capitoli (un solo download grazie alla cache) ---
  mock = makeMockFetch(pages);
  ex = loadExtractor(mock.fetchImpl);
  const details = await ex.extractDetails(MANGA_URL);
  const chapters = await ex.extractChapters(MANGA_URL);
  check("details: trama dal meta description", details.description === 'Guts "il guerriero nero" & la sua spada.', details.description);
  check("cache: pagina manga scaricata una sola volta", mock.calls[MANGA_URL] === 1, `${mock.calls[MANGA_URL]} richieste`);

  const entries = chapters["Italiano"] || [];
  check("chapters: 3 capitoli, volume e doppioni esclusi", entries.length === 3, `${entries.length}`);
  check("chapters: ordine crescente con decimali", entries.map((e) => e[0]).join(",") === "1,2,10.5", entries.map((e) => e[0]).join(","));
  const firstId = entries[0] ? JSON.parse(entries[0][1][0].id) : {};
  check("chapters: id = JSON {m, s, c}", firstId.m === "1234" && firstId.s === "berserk" && firstId.c === CHAP_1, entries[0] && entries[0][1][0].id);

  // Pagina di manutenzione (corta): non va in cache, quindi 2 download
  const shortPages = { [MANGA_URL]: "maintenance" };
  mock = makeMockFetch(shortPages);
  ex = loadExtractor(mock.fetchImpl);
  await ex.extractDetails(MANGA_URL);
  const emptyChapters = await ex.extractChapters(MANGA_URL);
  check("cache: pagina corta (manutenzione) non salvata", mock.calls[MANGA_URL] === 2, `${mock.calls[MANGA_URL]} richieste`);
  check("chapters: pagina senza dati -> nessun capitolo", (emptyChapters["Italiano"] || []).length === 0);

  // --- Immagini ---
  mock = makeMockFetch(pages);
  ex = loadExtractor(mock.fetchImpl);
  const chapterId = JSON.stringify({ m: "1234", s: "berserk", c: CHAP_2 });
  const images = await ex.extractImages(chapterId);
  check("images: pagina del reader con ?style=list", mock.calls[READER_URL] === 1, Object.keys(mock.calls).join(" "));
  check("images: 3 pagine (2 nell'HTML + 1 completata dal JSON)", images.length === 3, `${images.length}`);
  check("images: solo CDN del capitolo, niente logo o altri capitoli",
    images.every((u) => u.startsWith(`https://cdn.mangaworld.mx/chapters/berserk-1234/capitolo-02-${CHAP_2}/`)), images.join(" "));
  check("images: ordine dei file", images.map((u) => u.split("/").pop()).join(",") === "1.jpg,2.jpg,3.jpg");
  await ex.extractImages(chapterId);
  check("images: pagina del reader mai in cache", mock.calls[READER_URL] === 2, `${mock.calls[READER_URL]} richieste`);
  check("images: id non valido -> []", (await ex.extractImages("non-json")).length === 0);

  // --- Retry ---
  let f = flaky(pages, [503]);
  check("retry: 503 poi ok -> risultati", (await loadExtractor(f.fetchImpl).searchResults("berserk")).length === 3, `${f.calls[searchUrl]} richieste`);
  f = flaky(pages, ["rete"]);
  check("retry: errore di rete poi ok -> risultati", (await loadExtractor(f.fetchImpl).searchResults("berserk")).length === 3);
  f = flaky(pages, [404]);
  await loadExtractor(f.fetchImpl).searchResults("berserk");
  check("retry: 404 non ritentato", f.calls[searchUrl] === 1, `${f.calls[searchUrl]} richieste`);
  f = flaky(pages, [503, 503, 503, 503]);
  const dead = await loadExtractor(f.fetchImpl).searchResults("berserk");
  check("retry: max 3 tentativi poi []", dead.length === 0 && f.calls[searchUrl] === 3, `${f.calls[searchUrl]} richieste`);
}

(async () => {
  try {
    await run();
  } catch (error) {
    console.error("💥 Errore imprevisto:", error);
    failures++;
  }
  console.log(failures === 0 ? "\n🎉 Tutti i test superati\n" : `\n⚠️  ${failures} test falliti\n`);
  process.exit(failures === 0 ? 0 : 1);
})();
