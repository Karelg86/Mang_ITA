// ==========================================
// 📖 MODULE SORA — MANGAWORLD IT (mangaworld.me)
// Type: mangas. Conforme spec Sora/Luna/Shirox.
// ==========================================

const BASE_URL = "https://www.mangaworld.me";

const HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Referer": `${BASE_URL}/`
};

// ==========================================
// 1. RICERCA -> [{ id, title, imageURL }]
// ==========================================

async function searchResults(keyword, page) {
    console.log(`[MangaWorldIT][Search] "${keyword}"`);
    try {
        const res = await soraFetch(`${BASE_URL}/archive?keyword=${encodeURIComponent(keyword)}`, { headers: HEADERS });
        if (!res || typeof res.text !== "function") return [];
        const html = await res.text();
        if (!html) return [];

        // Solo la colonna dei risultati: la sidebar ("Ultime aggiunte") ha card
        // con lo stesso markup e finirebbe tra i risultati.
        const sidebarIdx = html.indexOf('cate-title');
        const body = sidebarIdx !== -1 ? html.slice(0, sidebarIdx) : html;

        const results = [];
        // L'HTML è minificato: i titoli di una parola sono senza virgolette
        // (title=Berserk), quelli di più parole sono quotati (title="One Piece").
        const regex = /<a[^>]*?href=["']?(https?:\/\/[^"' >]+\/manga\/[^"' >]+)["']?[^>]*?\stitle=(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>\s*<img[^>]*?\ssrc=["']?([^"' >]+)/g;
        let match;
        const seen = new Set();
        while ((match = regex.exec(body)) !== null) {
            const id = match[1].trim();
            const title = decodeEntities((match[2] || match[3] || match[4]).trim());
            if (!seen.has(id)) {
                seen.add(id);
                results.push({ id: id, title: title, imageURL: match[5].trim() });
            }
        }
        console.log(`[MangaWorldIT][Search] ${results.length} risultati`);
        return results;
    } catch (e) {
        console.log(`[MangaWorldIT][Search] ${e}`);
        return [];
    }
}

function decodeEntities(str) {
    return str
        .replace(/&#(\d+);/g, function(_, n) { return String.fromCharCode(parseInt(n, 10)); })
        .replace(/&#x([0-9a-f]+);/gi, function(_, n) { return String.fromCharCode(parseInt(n, 16)); })
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// ==========================================
// 2. DETTAGLI -> { description, tags }
// ==========================================

async function extractDetails(id) {
    console.log(`[MangaWorldIT][Details] ${id}`);
    try {
        const html = await fetchHtmlCached(id, HEADERS);
        if (!html) return { description: "Non disponibile", tags: [] };

        let description = "Nessuna trama disponibile.";
        let metaIdx = html.indexOf('<meta name="description"');
        if (metaIdx === -1) metaIdx = html.indexOf('<meta name=description');
        if (metaIdx !== -1) {
            const slice = html.slice(metaIdx, metaIdx + 3000);
            const m = slice.match(/content="([^"]+)"/);
            if (m) description = m[1].replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
        }
        return { description, tags: [] };
    } catch (e) {
        console.log(`[MangaWorldIT][Details] ${e}`);
        return { description: "Errore caricamento", tags: [] };
    }
}

// ==========================================
// 3. CAPITOLI -> { "Italiano": [ [numStr, [{id,title,chapter,scanlation_group}]], ... ] }
//    IMPORTANTE: L'ID del capitolo contiene chapId + pages in JSON,
//    così extractImages non deve fare richieste HTTP aggiuntive.
// ==========================================

async function extractChapters(urlOrId) {
    console.log('[MangaWorldIT][Chapters] ' + urlOrId);
    try {
        const html = await fetchHtmlCached(urlOrId, HEADERS);
        if (!html) return {};

        const urlParts = urlOrId.replace('https://www.mangaworld.me/manga/', '').split('/');
        const mangaId = urlParts[0];
        const mangaSlug = urlParts[1];

        const chapters = [];
        const seen = new Set();
        // Nuovo sito (.me): lista capitoli in HTML (<li class="ch-row" data-chapter="ID"> ... <span class="ch-name">Capitolo N</span>)
        const rowRegex = /<li[^>]*class="ch-row"[^>]*data-chapter="([a-f0-9]{24})"[\s\S]*?<span class="ch-name">([^<]+)<\/span>/g;
        let rm;
        while ((rm = rowRegex.exec(html)) !== null) {
            if (seen.has(rm[1])) continue;
            const name = decodeEntities(rm[2].trim());
            if (name.toLowerCase().indexOf('volume') !== -1) continue;
            seen.add(rm[1]);
            const nm = name.match(/(\d+(?:\.\d+)?)/);
            chapters.push({
                id: JSON.stringify({ m: mangaId, s: mangaSlug, c: rm[1] }),
                title: name,
                chapter: nm ? parseFloat(nm[1]) : chapters.length + 1,
                scanlation_group: "MangaWorld"
            });
        }

        let jsonStr = null;
        
        const match5 = html.match(/\$MC=\(window\.\$MC\|\|\[\]\)\.concat\((.*?)\)<\/script>/);
        if (match5) {
            jsonStr = match5[1];
        } else {
            const match4 = html.match(/\$_mod\.ready\([^,]+,\s*(\{.*?\})\s*\);?<\/script>/);
            if (match4) {
                jsonStr = match4[1];
            }
        }

        if (jsonStr && chapters.length === 0) {
            try {
                const data = JSON.parse(jsonStr);
                
                function findChapters(obj) {
                    if (Array.isArray(obj)) {
                        obj.forEach(findChapters);
                    } else if (obj !== null && typeof obj === 'object') {
                        if (obj._id && obj.name && Array.isArray(obj.pages)) {
                            if (!seen.has(obj._id) && !obj.name.toLowerCase().includes('volume')) {
                                seen.add(obj._id);
                                const numMatch = obj.name.match(/(\d+(?:\.\d+)?)/);
                                const number = numMatch ? parseFloat(numMatch[1]) : chapters.length + 1;
                                chapters.push({
                                    id: JSON.stringify({ m: mangaId, s: mangaSlug, c: obj._id }),
                                    title: obj.name,
                                    chapter: number,
                                    scanlation_group: "MangaWorld"
                                });
                            }
                        }
                        Object.values(obj).forEach(findChapters);
                    }
                }
                
                findChapters(data);
                
            } catch (e) {
                console.log('[MangaWorldIT] JSON parse failed: ' + e.message);
            }
        }

        // Se non troviamo capitoli con il JSON, fallback sulla vecchia regex robusta che non dipende dall'ordine
        if (chapters.length === 0) {
            const chapRegex = /"_id":"([a-f0-9]{24})","pages":\[[^\]]*\].*?"name":"(Capitolo [^"]+|[0-9]+(?:\.[0-9]+)?)"/g;
            let match;
            while ((match = chapRegex.exec(html)) !== null) {
                const chapId = match[1];
                const name = match[2];
                if (!seen.has(chapId)) {
                    seen.add(chapId);
                    const numMatch = name.match(/(\d+(?:\.\d+)?)/);
                    const number = numMatch ? parseFloat(numMatch[1]) : chapters.length + 1;
                    chapters.push({
                        id: JSON.stringify({ m: mangaId, s: mangaSlug, c: chapId }),
                        title: name,
                        chapter: number,
                        scanlation_group: "MangaWorld"
                    });
                }
            }
        }

        chapters.sort(function(a, b) { return a.chapter - b.chapter; });
        const entries = chapters.map(function(ch) { return [String(ch.chapter), [ch]]; });
        console.log('[MangaWorldIT][Chapters] ' + entries.length + ' capitoli trovati');
        return { "Italiano": entries };
    } catch (e) {
        console.log('[MangaWorldIT][Chapters] ' + e);
        return {};
    }
}
// ==========================================
// 4. IMMAGINI DI UN CAPITOLO -> [ "url", ... ]
//    Le immagini sono già nell'ID del capitolo!
// ==========================================

async function extractImages(chapterId) {
    try {
        const data = JSON.parse(chapterId);
        // style=list: tutte le pagine nell'HTML, sia per i manga in modalità LIST che PAGES
        const readerUrl = BASE_URL + "/manga/" + data.m + "/" + data.s + "/read/" + data.c + "/1?style=list";
        const res = await soraFetch(readerUrl, { headers: HEADERS });
        if (!res || typeof res.text !== "function") return [];
        const html = await res.text();
        if (!html) return [];

        // 1. Immagini del capitolo sul CDN: solo src in /chapters/ con l'id del capitolo,
        //    così logo e icone del sito (www.mangaworld.me/public/...) non finiscono tra le pagine.
        const shown = [];
        const imgRegex = /<img[^>]+src=["']?(https?:\/\/[^"'\s>]+\/chapters\/[^"'\s>]+)/g;
        let m;
        while ((m = imgRegex.exec(html)) !== null) {
            if (m[1].indexOf(data.c) !== -1 && shown.indexOf(m[1]) === -1) shown.push(m[1]);
        }

        // 2. Nomi file dal JSON $MC: l'oggetto capitolo può avere "manga" annidato prima
        //    di "pages" (capitoli vecchi), quindi si legge il JSON invece di una regex.
        const pages = findChapterPages(html, data.c);

        if (pages.length > shown.length && shown.length > 0) {
            const base = shown[0].substring(0, shown[0].lastIndexOf('/') + 1);
            const imageUrls = pages.map(function(p) { return base + p; });
            console.log('[MangaWorldIT][Images] ' + imageUrls.length + ' pagine (Base: ' + base + ')');
            return imageUrls;
        }
        console.log('[MangaWorldIT][Images] ' + shown.length + ' pagine');
        return shown;
    } catch (e) {
        console.log('[MangaWorldIT][Images] error: ' + e);
        return [];
    }
}

function findChapterPages(html, chapId) {
    const mc = html.match(/\$MC=\(window\.\$MC\|\|\[\]\)\.concat\((.*?)\)<\/script>/);
    if (!mc) return [];
    let found = [];
    function walk(obj) {
        if (found.length || obj === null || typeof obj !== 'object') return;
        if (Array.isArray(obj)) { obj.forEach(walk); return; }
        if (obj._id === chapId && Array.isArray(obj.pages)) { found = obj.pages; return; }
        Object.keys(obj).forEach(function(k) { walk(obj[k]); });
    }
    try { walk(JSON.parse(mc[1])); } catch (e) { console.log('[MangaWorldIT][Images] JSON: ' + e); }
    return found;
}

// ==========================================
// CACHE HTML
// ==========================================

// Shirox apre la scheda chiamando extractDetails e poi extractChapters sulla stessa
// pagina: la seconda chiamata la legge da qui invece di riscaricarla. Il contesto JS
// resta vivo finché il modulo è attivo; si salvano solo pagine complete (niente
// errori, manutenzione o sfide Cloudflare).
const HTML_CACHE_TTL_MS = 5 * 60 * 1000;
const HTML_CACHE_MAX = 20;
const htmlCache = new Map();
const htmlInFlight = new Map();

async function fetchHtmlCached(url, headers) {
    const hit = htmlCache.get(url);
    if (hit && Date.now() - hit.time < HTML_CACHE_TTL_MS) {
        console.log(`[Cache] hit ${url}`);
        return hit.html;
    }
    if (hit) htmlCache.delete(url);
    if (htmlInFlight.has(url)) return htmlInFlight.get(url);

    const request = (async function() {
        const res = await soraFetch(url, { headers: headers });
        if (!res || typeof res.text !== "function") return null;
        const html = await res.text();
        if (isCacheableHtml(res, html)) {
            if (htmlCache.size >= HTML_CACHE_MAX) htmlCache.delete(htmlCache.keys().next().value);
            htmlCache.set(url, { html: html, time: Date.now() });
        }
        return html;
    })();
    htmlInFlight.set(url, request);
    try { return await request; } finally { htmlInFlight.delete(url); }
}

function isCacheableHtml(res, html) {
    if (!html || html.length < 1000) return false;
    if (res.status && (res.status < 200 || res.status >= 300)) return false;
    return !/_cf_chl_opt|<title>Just a moment/i.test(html);
}

// ==========================================
// SORA FETCH
// ==========================================

// Rete debole (4G/E): una richiesta fallita o con errore del server viene ritentata,
// invece di arrivare a Shirox come lista vuota ("No pages found") al primo errore.
// Il limite di tempo resta sotto i 120 s che Shirox concede a ogni funzione del modulo.
const FETCH_ATTEMPTS = 3;
const FETCH_TIME_BUDGET_MS = 50000;

async function soraFetch(url, options = { headers: {}, method: 'GET', body: null }) {
    const started = Date.now();
    let res = null;
    for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
        res = await soraFetchOnce(url, options);
        if (res && !(res.status >= 500 || res.status === 429 || res.status === 408)) return res;
        if (attempt === FETCH_ATTEMPTS || Date.now() - started > FETCH_TIME_BUDGET_MS) break;
        console.log(`[soraFetch] tentativo ${attempt} fallito (${res ? res.status : 'rete'}), riprovo: ${url}`);
        await sleep(1000 * attempt);
    }
    return res;
}

function sleep(ms) {
    return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

async function soraFetchOnce(url, options) {
    const headers = options.headers || {};
    if (!headers["User-Agent"]) {
        headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    }
    try {
        if (typeof fetchv2 !== 'undefined') {
            return await fetchv2(url, headers, options.method ?? 'GET', options.body ?? null, true, 'utf-8');
        }
        return await fetch(url, options);
    } catch (e) {
        try { return await fetch(url, options); } catch (error) { return null; }
    }
}
