/* Knowky – main app logic.
   No database and no server: progress (stars, trophies, saved facts, streak days) is kept
   only on the phone in local storage. Other Trivia players are simulated on the device. */
(function () {
  "use strict";

  // ================================================================ helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const titleCase = (s) => s.trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const ICON_STAR = `<svg viewBox="0 0 24 24"><path fill="#FFC800" stroke="#E5A800" stroke-width="1.2" stroke-linejoin="round" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z"/></svg>`;
  const ICON_TROPHY = `<svg viewBox="0 0 24 24"><path fill="#FF9600" d="M7 2.5h10V4h3.5v3.2A4.3 4.3 0 0 1 16.4 11.5 5.1 5.1 0 0 1 13 14.4V17h3.2v3.5H7.8V17H11v-2.6a5.1 5.1 0 0 1-3.4-2.9A4.3 4.3 0 0 1 3.5 7.2V4H7zM5.5 6v1.2A2.3 2.3 0 0 0 7 9.4V6zm13 0H17v3.4a2.3 2.3 0 0 0 1.5-2.2z"/></svg>`;
  const ICON_FLAME = `<svg viewBox="0 0 24 24"><path fill="#FF9600" d="M12 2c1 3.5 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.3 2.6-5.6.2 1.7 1 2.8 2.2 3.4C10.6 7.6 11 4.6 12 2z"/></svg>`;
  const ICON_BOOKMARK = `<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`;

  // ================================================================ content
  const TOPICS = window.KNOWKY_TOPICS;
  const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.name, t]));
  const FACTS = [];
  Object.entries(window.KNOWKY_FACT_TOPICS).forEach(([topic, list]) => {
    list.forEach(([img, fact, more], i) => FACTS.push({ id: `${topic}#${i}`, topic, img, fact, more }));
  });
  const FACT = Object.fromEntries(FACTS.map((f) => [f.id, f]));

  const QUESTIONS_PER_GAME = 20;
  const GAME_SECONDS = 40;
  const AVATARS = ["🦊", "🐼", "🦁", "🐯", "🐸", "🐵", "🦄", "🐙", "🐧", "🐨", "🦖", "🐬"];

  // ================================================================ state (kept on this phone only)
  const STORE_KEY = "knowky:v2";
  const defaults = {
    name: "Explorer", avatar: "🦊", stars: 0, trophies: 0,
    seen: [], saved: [], daily: {},
    wins: 0, losses: 0, draws: 0, played: 0, soloBest: null, history: [],
  };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch (e) { saved = {}; }
  const S = Object.assign({}, defaults, saved);
  if (!S.daily || typeof S.daily !== "object") S.daily = {};
  delete S.days; // old "days opened" streak is replaced by the 10-facts-a-day streak
  const seen = new Set(S.seen.filter((id) => FACT[id]));
  const savedSet = new Set(S.saved.filter((id) => FACT[id]));
  let persistTimer = null;
  function persist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      S.seen = [...seen]; S.saved = [...savedSet];
      try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ }
    }, 250);
  }
  const ui = { tab: "facts", filter: "all", inMatch: false, myChallenges: [], globalChallenges: [] };

  // ================================================================ streak: learn 10 new facts a day
  const DAILY_GOAL = 10;
  const todayKey = () => dayKey(new Date());
  const factsOn = (k) => S.daily[k] || 0;
  const qualified = (k) => factsOn(k) >= DAILY_GOAL;
  function streakCount() {
    const d = new Date();
    if (!qualified(dayKey(d))) d.setDate(d.getDate() - 1); // today still in progress: keep yesterday's streak alive
    let n = 0;
    while (qualified(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ================================================================ badges: 20, then +30, +40, +50 … facts
  const BADGES = [
    { n: 20, name: "Curious Owlet", color: "#FF9600" },
    { n: 50, name: "Bright Spark", color: "#FFC800" },
    { n: 90, name: "Fact Finder", color: "#58CC02" },
    { n: 140, name: "Smart Cookie", color: "#1CB0F6" },
    { n: 200, name: "Brain Builder", color: "#CE82FF" },
    { n: 270, name: "Knowledge Knight", color: "#FF4B6E" },
    { n: 350, name: "Wise Owl", color: "#00A3C4" },
    { n: 400, name: "Knowky Legend", color: "#E5A800" },
  ];
  function badgeSVG(b, i) {
    const dark = shade(b.color, -0.25), light = shade(b.color, 0.45);
    return `<svg viewBox="0 0 64 64">
      <path d="M20 34 13 60l9-4 5 7 6-24z" fill="${shade(b.color, -0.1)}"/><path d="M44 34l7 26-9-4-5 7-6-24z" fill="${dark}"/>
      <circle cx="32" cy="27" r="22" fill="${dark}"/><circle cx="32" cy="25.5" r="21" fill="${b.color}"/>
      <circle cx="32" cy="25.5" r="15.5" fill="${light}" stroke="#fff" stroke-width="2"/>
      <path d="M32 11.5l1.9 3.9 4.3.5-3.2 3 .8 4.2L32 21l-3.8 2.1.8-4.2-3.2-3 4.3-.5z" fill="#fff"/>
      <text x="32" y="35" text-anchor="middle" font-family="Baloo 2, Nunito, sans-serif" font-weight="800" font-size="${b.n >= 100 ? 11.5 : 13}" fill="${dark}">${b.n}</text>
      <ellipse cx="25" cy="14" rx="6" ry="3" fill="#fff" opacity=".35" transform="rotate(-30 25 14)"/>
    </svg>`;
  }
  const earnedBadges = () => BADGES.filter((b) => seen.size >= b.n);
  const nextBadge = () => BADGES.find((b) => seen.size < b.n);

  // ================================================================ images (Wikipedia / Wikimedia Commons)
  const BUNDLED = window.KNOWKY_IMAGES || {};
  const liveImages = new Map();
  function imageFor(title) {
    if (BUNDLED[title]) return Promise.resolve(BUNDLED[title]);
    if (liveImages.has(title)) return liveImages.get(title);
    // Not bundled (e.g. download failed during the build): try Wikipedia directly if online.
    const p = (navigator.onLine === false ? Promise.resolve(null) :
      fetch("https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=pageimages&piprop=thumbnail&pithumbsize=960&redirects=1&titles=" + encodeURIComponent(title))
        .then((r) => r.json())
        .then((j) => { const pg = j && j.query && j.query.pages && j.query.pages[0]; return pg && pg.thumbnail ? { src: pg.thumbnail.source, credit: "Wikimedia Commons" } : null; }))
      .catch(() => null);
    liveImages.set(title, p);
    return p;
  }
  function setThumb(node, title, fallbackEmoji, color) {
    node.style.backgroundColor = shade(color || "#1CB0F6", 0.7);
    node.textContent = fallbackEmoji || "";
    imageFor(title).then((r) => { if (r) { node.style.backgroundImage = `url("${r.src}")`; node.textContent = ""; } });
  }

  // ================================================================ small UI bits
  function toast(msg) {
    const t = el(`<div class="toast">${esc(msg)}</div>`);
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), 2000);
  }
  function bump(sel) { const p = $(sel).closest(".pill"); p.classList.remove("bump"); void p.offsetWidth; p.classList.add("bump"); }
  function updateHeader() { $("#hdr-stars").textContent = S.stars; $("#hdr-trophies").textContent = S.trophies; }
  function confetti() {
    const colors = ["#1CB0F6", "#FFC800", "#58CC02", "#FF9600", "#CE82FF", "#FF4B6E"];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement("i");
      c.className = "confetti";
      c.style.left = rand(0, 100) + "vw"; c.style.background = pick(colors);
      c.style.animationDuration = rand(1.8, 3.4) + "s"; c.style.animationDelay = rand(0, 0.6) + "s";
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 4200);
    }
  }
  function showModal({ emoji = "", title, text = "", actions }) {
    const wrap = $("#modal");
    wrap.innerHTML = "";
    const m = el(`<div class="modal">${emoji ? `<div class="m-emoji">${emoji}</div>` : ""}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}<div class="m-actions"></div></div>`);
    actions.forEach((a) => {
      const b = el(`<button class="btn ${a.primary ? "btn-primary" : "btn-ghost"}">${esc(a.label)}</button>`);
      b.onclick = () => { closeModal(); a.onClick && a.onClick(); };
      $(".m-actions", m).appendChild(b);
    });
    wrap.appendChild(m);
    wrap.classList.remove("hidden");
  }
  function closeModal() { $("#modal").classList.add("hidden"); $("#modal").innerHTML = ""; }
  const modalOpen = () => !$("#modal").classList.contains("hidden");

  // ================================================================ tabs
  function switchTab(tab) {
    ui.tab = tab;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "screen-" + tab));
    if (tab === "facts") requestAnimationFrame(() => mainDeck.render());
    else closeTopicPanel();
    if (tab === "trivia") renderTrivia();
    if (tab === "profile") renderProfile();
  }
  document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

  // ================================================================ KNOWKY FACTS — topics & hot topics
  // 15 hot topics: the 10 main topics plus 5 cross-topic collections.
  const FILTERS = {
    all: { label: "All topics" },
    "Dinosaurs": { label: "Dinosaurs", topic: "Dinosaurs" },
    "Space": { label: "Space", topic: "Space" },
    "Animals": { label: "Animals", topic: "Animals" },
    india: { label: "India", cover: "Konark Sun Temple", re: /\b(India|Indian|ISRO|Kerala|Odisha|Gujarat|Delhi|Mumbai|Bombay|Kolkata|Assam|Meghalaya|Rajasthan|Bihar|Karnataka|Hyderabad|Agra|Kashmir|Maharashtra|Munnar|Chandrayaan|Mangalyaan|Mawsynram|Sundarbans|Thar|Aravalli|Ganga|Telangana|Godavari|Balasinor|Konark|Nalanda|Hampi|Charminar|Ashoka|Taj Mahal|Qutub|neem|UPI)\b/ },
    weird: { label: "Weird & Wow", cover: "Axolotl", re: /\b(poop|cry|tears|smell|stinky|smells|squeaky|cube-shaped|upside down|sneez|yawn|goosebumps|funny|backwards|blue blood|three hearts|feet|weird|accident|bread|immortal|regrow)/i },
    "Oceans": { label: "Oceans", topic: "Oceans" },
    records: { label: "Record Breakers", cover: "Mount Everest", re: /\b(largest|biggest|tallest|fastest|longest|smallest|oldest|deepest|hottest|coldest|wettest|driest|strongest|farthest|heaviest)\b/i },
    "Human Body": { label: "Human Body", topic: "Human Body" },
    moon: { label: "Moon & Stars", cover: "Full moon", re: /\b(Moon|moon|stars?|Sun|galaxy|Galaxy|planets?|comet|astronauts?)\b/ },
    "Science": { label: "Science", topic: "Science" },
    ancient: { label: "Ancient World", cover: "Great Pyramid of Giza", re: /\b(ancient|Ancient|pyramids?|Pyramid|Roman|Romans|Rome|Egypt|Egyptian|Maya|Inca|Viking|Vikings|emperor|Emperor|pharaoh)\b/ },
    "Inventions & Technology": { label: "Inventions", topic: "Inventions & Technology" },
    "History": { label: "History", topic: "History" },
    "Plants & Nature": { label: "Nature", topic: "Plants & Nature" },
    "Earth & Geography": { label: "Geography", topic: "Earth & Geography" },
  };
  const HOT_ORDER = Object.keys(FILTERS).filter((k) => k !== "all");
  const MAIN_TOPICS = TOPICS.map((t) => t.name);
  const SPECIAL = ["india", "weird", "records", "moon", "ancient"];
  function filterFacts(key) {
    const f = FILTERS[key];
    if (!f || key === "all") return FACTS;
    if (f.topic) return FACTS.filter((x) => x.topic === f.topic);
    return FACTS.filter((x) => f.re.test(`${x.img} ${x.fact} ${x.more}`));
  }
  const filterCount = Object.fromEntries(Object.keys(FILTERS).map((k) => [k, filterFacts(k).length]));
  const filterCover = (k) => FILTERS[k].cover || (FILTERS[k].topic && TOPIC[FILTERS[k].topic].cover);

  function renderHotTopics() {
    const row = $("#hot-topics");
    row.innerHTML = "";
    HOT_ORDER.forEach((k, i) => {
      const c = el(`<button class="chip ${ui.filter === k ? "active" : ""}" data-k="${esc(k)}">${i < 3 ? `<span class="hot">🔥</span>` : ""}${esc(FILTERS[k].label)}</button>`);
      c.onclick = () => setFilter(ui.filter === k ? "all" : k);
      row.appendChild(c);
    });
  }
  function setFilter(k) {
    closeTopicPanel();
    if (ui.filter === k) return;
    ui.filter = k;
    renderHotTopics();
    const active = $(`#hot-topics .chip[data-k="${CSS.escape(k)}"]`);
    if (active) active.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    mainDeck.reset();
  }

  // "All topics" opens a panel listing every topic
  const panel = $("#topic-panel");
  function openTopicPanel() {
    panel.innerHTML = "";
    const head = el(`<div class="tp-head"><h3>All topics</h3><button class="icon-btn" aria-label="Close">✕</button></div>`);
    $("button", head).onclick = closeTopicPanel;
    panel.appendChild(head);
    const tile = (k, extraCls = "") => {
      const t = el(`<button class="tp-tile ${extraCls} ${ui.filter === k ? "sel" : ""}"><span>${esc(FILTERS[k].label)}<small>${filterCount[k]} facts</small></span></button>`);
      if (k !== "all") {
        const topic = FILTERS[k].topic ? TOPIC[FILTERS[k].topic] : null;
        t.style.backgroundColor = topic ? topic.color : "#1CB0F6";
        imageFor(filterCover(k)).then((r) => { if (r) t.style.backgroundImage = `url("${r.src}")`; });
      }
      t.onclick = () => setFilter(k);
      return t;
    };
    const g0 = el(`<div class="tp-grid"></div>`); g0.appendChild(tile("all", "tp-all")); panel.appendChild(g0);
    panel.appendChild(el(`<div class="tp-sec">Topics</div>`));
    const g1 = el(`<div class="tp-grid"></div>`); MAIN_TOPICS.forEach((name) => g1.appendChild(tile(name))); panel.appendChild(g1);
    panel.appendChild(el(`<div class="tp-sec">🔥 Hot collections</div>`));
    const g2 = el(`<div class="tp-grid"></div>`); SPECIAL.forEach((k) => g2.appendChild(tile(k))); panel.appendChild(g2);
    panel.classList.remove("hidden");
    $("#all-topics-btn").classList.add("open");
  }
  function closeTopicPanel() { panel.classList.add("hidden"); $("#all-topics-btn").classList.remove("open"); }
  const panelOpen = () => !panel.classList.contains("hidden");
  $("#all-topics-btn").onclick = () => (panelOpen() ? closeTopicPanel() : openTopicPanel());

  // ================================================================ learning progress (stars, daily goal, badges)
  function markSeen(id) {
    if (!id || seen.has(id)) return;
    const before = seen.size;
    seen.add(id);
    S.stars += 1;
    const k = todayKey();
    S.daily[k] = factsOn(k) + 1;
    const keys = Object.keys(S.daily).sort();
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((old) => delete S.daily[old]);
    updateHeader(); bump("#hdr-stars");
    persist();
    if (S.daily[k] === DAILY_GOAL) toast(`🔥 Daily goal done! ${DAILY_GOAL} facts learned today`);
    const b = BADGES.find((x) => before < x.n && seen.size >= x.n);
    if (b) setTimeout(() => showBadgeModal(b), 450);
  }
  function showBadgeModal(b) {
    if (ui.inMatch) { toast(`🏅 New badge: ${b.name}!`); return; }
    showModal({ title: `New badge: ${b.name}!`, text: `You explored ${b.n} facts. Find all your badges in your Profile.`, actions: [{ label: "Yay!", primary: true }] });
    const m = $("#modal .modal");
    m.insertBefore(el(`<div class="badge-pop">${badgeSVG(b)}</div>`), m.firstChild);
    confetti();
  }

  // ================================================================ card deck (used by the main feed and by Saved facts)
  function createDeck(deckEl, opts) {
    const feed = { ids: [], pos: 0 };
    const cache = new Map();
    let animating = false;
    const listMode = !!opts.list;

    function pickNextId() {
      const p = filterFacts(ui.filter);
      const recent = new Set(feed.ids.slice(-Math.min(p.length - 1, 30)));
      let options = p.filter((f) => !recent.has(f.id) && !seen.has(f.id));
      if (!options.length) options = p.filter((f) => !recent.has(f.id));
      if (!options.length) options = p;
      return pick(options).id;
    }
    function ensureFeed() { if (!listMode) while (feed.ids.length < feed.pos + 3) feed.ids.push(pickNextId()); }
    function reset() {
      feed.ids = listMode ? opts.list() : []; feed.pos = 0; cache.clear(); deckEl.innerHTML = ""; render();
    }

    function cardFor(id) {
      if (cache.has(id)) return cache.get(id);
      const f = FACT[id];
      const t = TOPIC[f.topic];
      const card = el(`
        <article class="fcard" data-id="${esc(id)}">
          <div class="fimg" style="background:linear-gradient(150deg, ${shade(t.color, 0.35)}, ${t.color})">
            <span class="fallback">${t.emoji}</span>
            <img alt="" draggable="false" />
            <span class="ftopic" style="background:${t.color}">${esc(f.topic)}</span>
            <span class="fsaved">${ICON_BOOKMARK}</span>
            <span class="fcredit"></span>
          </div>
          <div class="fbody">
            <h2 class="ftitle">${esc(f.fact)}</h2>
            <div class="fexp-box" style="background:${shade(t.color, 0.88)}"><p class="fexp">${esc(f.more)}</p></div>
          </div>
          <div class="stamp stamp-save">SAVE</div>
          <div class="stamp stamp-share">SHARE</div>
        </article>`);
      const img = $("img", card);
      img.onload = () => img.classList.add("loaded");
      img.onerror = () => img.remove();
      imageFor(f.img).then((r) => { if (r) { img.src = r.src; $(".fcredit", card).textContent = r.credit ? "📷 " + r.credit : ""; } });
      cache.set(id, card);
      if (cache.size > 14) {
        const keep = feed.ids.slice(Math.max(0, feed.pos - 2), feed.pos + 4);
        for (const k of cache.keys()) { if (!keep.includes(k)) { cache.delete(k); break; } }
      }
      return card;
    }
    function updateStatus(card) {
      const id = card.dataset.id;
      card.classList.toggle("saved", savedSet.has(id));
      $(".stamp-save", card).textContent = savedSet.has(id) ? "UNSAVE" : "SAVE";
    }
    function fitText(card) {
      const exp = $(".fexp", card);
      let ft = 20, fe = 15.5;
      card.style.setProperty("--ft", ft + "px"); card.style.setProperty("--fe", fe + "px");
      if (!exp.clientHeight) return;
      let guard = 0;
      while (exp.scrollHeight > exp.clientHeight + 1 && guard++ < 24) {
        if (fe > 13.5) fe -= 0.5; else if (ft > 16.5) ft -= 0.5; else if (fe > 12) fe -= 0.5; else break;
        card.style.setProperty("--ft", ft + "px"); card.style.setProperty("--fe", fe + "px");
      }
    }
    function render() {
      if (!deckEl.offsetParent) return;
      ensureFeed();
      if (!feed.ids.length) { deckEl.innerHTML = opts.emptyHTML || ""; return; }
      const slots = [
        ["is-prev", feed.ids[feed.pos - 1], 4],
        ["", feed.ids[feed.pos], 3],
        ["is-next", feed.ids[feed.pos + 1], 2],
        ["is-next2", feed.ids[feed.pos + 2], 1],
      ].filter((s) => s[1]);
      const wanted = new Set(slots.map((s) => s[1]));
      [...deckEl.children].forEach((c) => { if (!wanted.has(c.dataset.id)) c.remove(); });
      slots.forEach(([cls, id, z]) => {
        const c = cardFor(id);
        c.classList.remove("anim", "is-prev", "is-next", "is-next2");
        if (cls) c.classList.add(cls);
        c.style.transform = ""; c.style.zIndex = z;
        c.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0));
        if (c.parentNode !== deckEl) deckEl.appendChild(c);
        updateStatus(c);
      });
      slots.forEach(([cls, id]) => { if (cls === "" || cls === "is-next") fitText(cardFor(id)); });
      markSeen(feed.ids[feed.pos]);
      if (opts.onChange) opts.onChange(feed.pos, feed.ids.length);
    }
    const current = () => cardFor(feed.ids[feed.pos]);
    const hasNext = () => listMode ? feed.pos < feed.ids.length - 1 : true;
    function animTo(node, transform, ms = 300) {
      return new Promise((res) => {
        if (!node) return res();
        node.classList.add("anim");
        node.style.transitionDuration = ms + "ms";
        requestAnimationFrame(() => { node.style.transform = transform; });
        setTimeout(() => { node.style.transitionDuration = ""; res(); }, ms + 30);
      });
    }
    async function bounce(dir) {
      const cur = current();
      await animTo(cur, `translateY(${dir * 30}px)`, 140);
      await animTo(cur, "none", 220);
      cur.classList.remove("anim");
    }
    async function goNext() {
      if (animating || !feed.ids.length) return;
      if (!hasNext()) { animating = true; await bounce(-1); animating = false; toast(opts.endText || "That's the last card"); return; }
      animating = true;
      ensureFeed();
      const cur = current();
      const nid = feed.ids[feed.pos + 1], n2id = feed.ids[feed.pos + 2];
      const nxt = nid && cardFor(nid), nxt2 = n2id && cardFor(n2id);
      if (nxt) { nxt.classList.remove("is-next"); if (!nxt.style.transform) nxt.style.transform = "translateY(11px) scale(.95)"; }
      if (nxt2) { nxt2.classList.remove("is-next2"); nxt2.style.transform = "translateY(22px) scale(.9)"; }
      await Promise.all([
        animTo(cur, "translateY(-118%) rotate(-3deg)", 280),
        animTo(nxt, "none", 280),
        animTo(nxt2, "translateY(11px) scale(.95)", 280),
      ]);
      feed.pos++;
      animating = false;
      render();
    }
    async function goPrev() {
      if (animating || !feed.ids.length) return;
      if (feed.pos === 0) { animating = true; await bounce(1); animating = false; toast("This is the first card. Swipe up for more!"); return; }
      animating = true;
      const prev = cardFor(feed.ids[feed.pos - 1]), cur = current();
      const nid = feed.ids[feed.pos + 1]; const nxt = nid && cardFor(nid);
      prev.classList.remove("is-prev");
      if (!prev.style.transform) prev.style.transform = "translateY(calc(-100% - 60px))";
      if (nxt) { nxt.classList.remove("is-next"); if (!nxt.style.transform) nxt.style.transform = "translateY(11px) scale(.95)"; }
      await Promise.all([
        animTo(prev, "none", 280),
        animTo(cur, "translateY(11px) scale(.95)", 280),
        animTo(nxt, "translateY(22px) scale(.9)", 280),
      ]);
      feed.pos--;
      animating = false;
      render();
    }
    async function sideSwipe(dir) { // -1 = left (save), 1 = right (share)
      if (animating || !feed.ids.length) return;
      animating = true;
      const cur = current();
      const W = deckEl.clientWidth;
      $(dir < 0 ? ".stamp-save" : ".stamp-share", cur).style.opacity = 1;
      await animTo(cur, `translateX(${dir * W * 0.5}px) rotate(${dir * 10}deg)`, 200);
      const id = feed.ids[feed.pos];
      if (dir < 0) toggleSave(id); else shareFact(id);
      updateStatus(cur);
      await animTo(cur, "none", 320);
      cur.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0));
      cur.classList.remove("anim");
      animating = false;
    }

    // ---- touch / mouse gestures
    let drag = null;
    deckEl.addEventListener("pointerdown", (e) => {
      if (animating || !feed.ids.length) return;
      drag = { x: e.clientX, y: e.clientY, axis: null, dx: 0, dy: 0, pts: [[performance.now(), e.clientX, e.clientY]] };
      deckEl.setPointerCapture(e.pointerId);
    });
    deckEl.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y;
      drag.pts.push([performance.now(), e.clientX, e.clientY]); if (drag.pts.length > 6) drag.pts.shift();
      if (!drag.axis) {
        if (Math.hypot(drag.dx, drag.dy) < 8) return;
        drag.axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? "x" : "y";
      }
      const H = deckEl.clientHeight;
      const cur = current();
      cur.classList.remove("anim");
      if (drag.axis === "y") {
        const nid = feed.ids[feed.pos + 1]; const nxt = nid && cardFor(nid);
        const prevId = feed.ids[feed.pos - 1];
        if (drag.dy < 0 && hasNext()) {
          const p = clamp(-drag.dy / H, 0, 1);
          cur.style.transform = `translateY(${drag.dy}px) rotate(${drag.dy / H * 4}deg)`;
          if (nxt) { nxt.classList.remove("anim"); nxt.style.transform = `translateY(${11 * (1 - p)}px) scale(${0.95 + 0.05 * p})`; }
          if (prevId) cardFor(prevId).style.transform = "";
        } else if (drag.dy > 0 && prevId) {
          const prev = cardFor(prevId);
          const p = clamp(drag.dy / H, 0, 1);
          prev.classList.remove("anim");
          prev.style.transform = `translateY(calc(-100% - 60px + ${drag.dy * 1.1}px))`;
          cur.style.transform = `translateY(${11 * p}px) scale(${1 - 0.05 * p})`;
          if (nxt) nxt.style.transform = "";
        } else {
          cur.style.transform = `translateY(${drag.dy * 0.25}px)`;
        }
      } else {
        cur.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx * 0.04}deg)`;
        const o = clamp(Math.abs(drag.dx) / 110, 0, 1);
        $(".stamp-save", cur).style.opacity = drag.dx < 0 ? o : 0;
        $(".stamp-share", cur).style.opacity = drag.dx > 0 ? o : 0;
      }
    });
    function endDrag() {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.axis) return;
      const first = d.pts[0], last = d.pts[d.pts.length - 1];
      const dt = Math.max(1, last[0] - first[0]);
      const vx = (last[1] - first[1]) / dt, vy = (last[2] - first[2]) / dt;
      const H = deckEl.clientHeight, W = deckEl.clientWidth;
      const cur = current();
      if (d.axis === "y") {
        if (d.dy < 0 && (d.dy < -H * 0.18 || (vy < -0.5 && d.dy < -30))) return goNext();
        if (d.dy > 0 && feed.pos > 0 && (d.dy > H * 0.18 || (vy > 0.5 && d.dy > 30))) return goPrev();
        if (d.dy > 40 && feed.pos === 0) toast("This is the first card. Swipe up for more!");
        if (d.dy < -40 && !hasNext()) toast(opts.endText || "That's the last card");
        animating = true;
        const nid = feed.ids[feed.pos + 1];
        const prevId = feed.ids[feed.pos - 1];
        Promise.all([
          animTo(cur, "none", 220),
          nid ? animTo(cardFor(nid), "translateY(11px) scale(.95)", 220) : null,
          prevId ? animTo(cardFor(prevId), "translateY(calc(-100% - 60px))", 220) : null,
        ]).then(() => { animating = false; render(); });
      } else {
        if (Math.abs(d.dx) > W * 0.25 || (Math.abs(vx) > 0.5 && Math.abs(d.dx) > 40)) {
          cur.style.transform = `translateX(${d.dx}px) rotate(${d.dx * 0.04}deg)`;
          return sideSwipe(d.dx < 0 ? -1 : 1);
        }
        animating = true;
        animTo(cur, "none", 220).then(() => { cur.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0)); cur.classList.remove("anim"); animating = false; });
      }
    }
    deckEl.addEventListener("pointerup", endDrag);
    deckEl.addEventListener("pointercancel", endDrag);

    return { render, reset, goNext, goPrev, sideSwipe, refresh: (id) => { const c = cache.get(id); if (c) updateStatus(c); }, isBusy: () => animating };
  }

  function toggleSave(id) {
    if (savedSet.has(id)) { savedSet.delete(id); toast("Removed from saved facts"); }
    else { savedSet.add(id); toast("Saved! Find it in your Profile"); }
    mainDeck.refresh(id); savedDeck.refresh(id);
    persist();
  }

  async function shareFact(id) {
    const f = FACT[id];
    const text = `${f.fact}\n\n${f.more}\n\nShared from Knowky`;
    try {
      if (isNative() && window.capacitorShare) {
        await window.capacitorShare.Share.share({ title: "Knowky fact", text, dialogTitle: "Share this fact" });
      } else if (navigator.share) {
        await navigator.share({ title: "Knowky fact", text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        toast("Fact copied. Paste it anywhere to share!");
      } else toast("Sharing isn't available here");
    } catch (e) { /* user closed the share sheet */ }
  }

  const mainDeck = createDeck($("#deck"), {});
  const savedDeck = createDeck($("#saved-deck"), {
    list: () => [...savedSet].reverse(),
    endText: "That's all your saved facts!",
    emptyHTML: `<div class="deck-empty"><img src="img/mascot/owl-book.webp" alt=""><b>No saved facts yet</b>Swipe a fact card to the left to save it here.</div>`,
    onChange: (pos, n) => { $("#sv-count").textContent = n ? `(${pos + 1}/${n})` : ""; },
  });

  // Saved facts viewer
  function openSaved() {
    $("#saved-view").classList.remove("hidden");
    requestAnimationFrame(() => savedDeck.reset());
  }
  function closeSaved() { $("#saved-view").classList.add("hidden"); $("#saved-deck").innerHTML = ""; renderProfile(); }
  const savedOpen = () => !$("#saved-view").classList.contains("hidden");
  $("#saved-btn").onclick = openSaved;
  $("#sv-close").onclick = closeSaved;

  function activeDeck() {
    if (savedOpen()) return savedDeck;
    if (ui.tab === "facts" && !ui.inMatch && !panelOpen()) return mainDeck;
    return null;
  }
  document.addEventListener("keydown", (e) => {
    const d = activeDeck();
    if (!d || modalOpen() || document.activeElement.tagName === "INPUT") return;
    if (e.key === "ArrowUp") d.goNext();
    else if (e.key === "ArrowDown") d.goPrev();
    else if (e.key === "ArrowLeft") d.sideSwipe(-1);
    else if (e.key === "ArrowRight") d.sideSwipe(1);
  });
  window.addEventListener("resize", () => { const d = activeDeck(); if (d && !d.isBusy()) d.render(); });
  // ================================================================ keyword -> topic
  function matchTopic(input) {
    const q = input.toLowerCase().trim().replace(/[^a-z0-9\s&-]/g, "");
    if (q.length < 2) return null;
    const words = q.split(/\s+/).filter((w) => w.length > 2);
    let best = null, bestScore = 0;
    TOPICS.forEach((t) => {
      let s = 0;
      const name = t.name.toLowerCase();
      if (name === q || t.keywords.includes(q)) s += 100;
      if (name.includes(q) || q.includes(name)) s += 40;
      t.keywords.forEach((k) => {
        if (k.length >= 3 && (q.includes(k) || k.includes(q))) s += 20;
        words.forEach((w) => { if (k === w || (w.length > 3 && (k.startsWith(w) || w.startsWith(k)))) s += 10; });
      });
      t.questions.forEach((qq) => {
        const text = qq.join(" ").toLowerCase();
        if (text.includes(q)) s += 4;
        else words.forEach((w) => { if (w.length > 3 && text.includes(w)) s += 1; });
      });
      const facts = window.KNOWKY_FACT_TOPICS[t.name] || [];
      facts.forEach((f) => { const text = (f[0] + " " + f[1]).toLowerCase(); if (q.length > 3 && text.includes(q)) s += 2; });
      if (s > bestScore) { bestScore = s; best = t; }
    });
    return bestScore >= 4 ? best : null;
  }

  // ================================================================ simulated players
  const BOT_NAMES = ["Aarav", "Zara", "Kabir", "Mia", "Ishaan", "Ananya", "Leo", "Sara", "Vivaan", "Noah", "Diya", "Aisha", "Arjun", "Emma", "Rohan", "Meera", "Yusuf", "Lily", "Advik", "Tara", "Omar", "Kiara", "Ethan", "Saanvi"];
  const BOT_SUFFIX = ["", "", "_Star", "_Quiz", "123", "_Pro", "Kid", "_GK", "99", "_Brainy"];
  function makeBot() {
    const base = 0.58 + Math.min(S.trophies, 400) / 1600;
    return { name: pick(BOT_NAMES) + pick(BOT_SUFFIX), avatar: pick(AVATARS), skill: clamp(base + rand(-0.12, 0.12), 0.4, 0.88) };
  }
  const SEED_LABELS = [
    ["Planets", "Space"], ["Solar System", "Space"], ["Astronauts", "Space"],
    ["T-Rex", "Dinosaurs"], ["Fossils", "Dinosaurs"], ["Dinosaurs", "Dinosaurs"],
    ["Sea Creatures", "Oceans"], ["Sharks", "Oceans"], ["Oceans", "Oceans"],
    ["Wild Animals", "Animals"], ["Birds", "Animals"], ["Insects", "Animals"],
    ["Human Body", "Human Body"], ["Bones", "Human Body"], ["Brain", "Human Body"],
    ["Countries", "Earth & Geography"], ["Capitals", "Earth & Geography"], ["Mountains", "Earth & Geography"],
    ["Experiments", "Science"], ["Magnets", "Science"], ["Energy", "Science"],
    ["Indian History", "History"], ["Ancient Egypt", "History"], ["Famous Places", "History"],
    ["Trees", "Plants & Nature"], ["Flowers", "Plants & Nature"], ["Fruits", "Plants & Nature"],
    ["Inventions", "Inventions & Technology"], ["Computers", "Inventions & Technology"], ["Robots", "Inventions & Technology"],
  ];
  function makeGlobalChallenge() {
    const [label, topic] = pick(SEED_LABELS);
    return { id: Math.random().toString(36).slice(2), label, topic, host: makeBot(), mins: Math.floor(rand(1, 15)) };
  }

  // ================================================================ TRIVIA HUB
  function topicThumb(topicName, cls = "thumb") {
    const t = topicName ? TOPIC[topicName] : null;
    const node = el(`<div class="${cls}"></div>`);
    if (t) setThumb(node, t.cover, t.emoji, t.color);
    else { node.style.background = "linear-gradient(135deg,#FF9600,#FFC800)"; node.textContent = "🎲"; }
    return node;
  }

  function renderTrivia() {
    $("#trivia-trophies").textContent = S.trophies;
    $("#t-wins").textContent = S.wins;
    $("#t-losses").textContent = S.losses;
    $("#t-draws").textContent = S.draws;

    const mine = $("#my-challenges");
    mine.innerHTML = "";
    if (ui.myChallenges.length) {
      mine.appendChild(el(`<div class="muted small" style="margin:4px 2px 8px;font-weight:800">YOUR POSTED TOPICS</div>`));
      const list = el(`<div class="challenge-list" style="margin-bottom:16px"></div>`);
      ui.myChallenges.forEach((c) => {
        const ready = !!c.opponent;
        const row = el(`<div class="challenge mine"><div class="ch-main"><div class="ch-title">${esc(c.label)}</div>
          <div class="ch-meta">${ready ? `${c.opponent.avatar} ${esc(c.opponent.name)} joined!` : `<span class="dots">Waiting for a player</span>`}</div></div>
          ${ready ? `<button class="btn btn-green">Play</button>` : `<button class="btn btn-ghost">Cancel</button>`}</div>`);
        row.prepend(topicThumb(c.topic));
        $(".btn", row).onclick = () => {
          if (ready) startMyChallenge(c);
          else { clearTimeout(c.timer); ui.myChallenges = ui.myChallenges.filter((x) => x !== c); renderTrivia(); }
        };
        list.appendChild(row);
      });
      mine.appendChild(list);
    }

    const list = $("#global-list");
    list.innerHTML = "";
    if (!ui.globalChallenges.length) list.appendChild(el(`<div class="empty">No open topics right now. Post one above!</div>`));
    ui.globalChallenges.forEach((c) => {
      const row = el(`<div class="challenge"><div class="ch-main"><div class="ch-title">${esc(c.label)}</div>
        <div class="ch-meta">${c.host.avatar} ${esc(c.host.name)} · ${c.mins}m ago</div></div>
        <button class="btn btn-primary">Join</button></div>`);
      row.prepend(topicThumb(c.topic));
      $(".btn", row).onclick = () => joinGlobal(c);
      list.appendChild(row);
    });
  }

  $("#post-form").onsubmit = (e) => {
    e.preventDefault();
    const input = $("#post-input");
    const text = input.value.trim();
    const hint = $("#post-hint");
    if (!text) { hint.textContent = "Type a topic first, like 'Planets' or 'Animals'."; return; }
    if (ui.myChallenges.length >= 3) { hint.textContent = "You can have up to 3 topics waiting at a time."; return; }
    const topic = matchTopic(text);
    if (!topic) {
      hint.innerHTML = `Hmm, Knowky doesn't have questions about “${esc(text)}” yet. Try one of these:<br>`;
      TOPICS.forEach((t) => {
        const c = el(`<button type="button" class="chip">${esc(t.name)}</button>`);
        c.onclick = () => { input.value = t.name; hint.textContent = ""; input.focus(); };
        hint.appendChild(c);
      });
      return;
    }
    const ch = { id: Math.random().toString(36).slice(2), label: titleCase(text), topic: topic.name, opponent: null };
    ui.myChallenges.unshift(ch);
    input.value = ""; input.blur();
    hint.innerHTML = `Posted! Questions will come from <b>${esc(topic.name)}</b>. Waiting for someone to join…`;
    ch.timer = setTimeout(() => {
      if (!ui.myChallenges.includes(ch)) return;
      ch.opponent = makeBot();
      if (ui.tab === "trivia" && !ui.inMatch) renderTrivia();
      if (!ui.inMatch && !modalOpen()) {
        showModal({ emoji: ch.opponent.avatar, title: `${ch.opponent.name} joined!`, text: `They want to battle you on “${ch.label}”. Ready?`,
          actions: [{ label: "Later" }, { label: "Play now", primary: true, onClick: () => startMyChallenge(ch) }] });
      } else toast(`${ch.opponent.name} joined your “${ch.label}” topic!`);
    }, rand(3500, 8000));
    renderTrivia();
  };

  function startMyChallenge(c) {
    ui.myChallenges = ui.myChallenges.filter((x) => x !== c);
    $("#post-hint").textContent = "";
    startMatch({ mode: "global", topic: c.topic, label: c.label, opponent: c.opponent });
  }
  function joinGlobal(c) {
    ui.globalChallenges = ui.globalChallenges.filter((x) => x !== c);
    setTimeout(() => { ui.globalChallenges.push(makeGlobalChallenge()); if (ui.tab === "trivia" && !ui.inMatch) renderTrivia(); }, rand(5000, 10000));
    startMatch({ mode: "global", topic: c.topic, label: c.label, opponent: c.host });
  }
  $("#btn-random").onclick = () => startMatch({ mode: "random", topic: null, label: "Random Quizzy" });
  $("#btn-solo").onclick = () => openSoloSetup();

  // ================================================================ SOLO SETUP
  let soloTopic = null;
  function openSoloSetup() {
    const ov = $("#overlay");
    ov.innerHTML = "";
    const v = el(`
      <div class="setup" style="display:flex;flex-direction:column;height:100%">
        <div class="ov-top"><button class="icon-btn" id="solo-close" aria-label="Close">✕</button><span class="info-pill">Solo Quizzy</span><span style="width:42px"></span></div>
        <div class="quiz-scroll">
          <h2>Pick a topic</h2>
          <div class="muted">20 questions in ${GAME_SECONDS} seconds. How many can you get right?</div>
          <div class="topic-grid" id="solo-topics"></div>
        </div>
        <button class="btn btn-primary btn-block" id="solo-start">Start</button>
      </div>`);
    ov.appendChild(v);
    const grid = $("#solo-topics", v);
    const opts = [null, ...TOPICS.map((t) => t.name)];
    const draw = () => {
      grid.innerHTML = "";
      opts.forEach((name) => {
        const b = el(`<button class="topic-btn ${soloTopic === name ? "sel" : ""}"><span>${esc(name || "Mixed topics")}</span></button>`);
        b.prepend(topicThumb(name));
        b.onclick = () => { soloTopic = name; draw(); };
        grid.appendChild(b);
      });
    };
    draw();
    $("#solo-close", v).onclick = closeOverlay;
    $("#solo-start", v).onclick = () => startMatch({ mode: "solo", topic: soloTopic, label: soloTopic || "Mixed topics" });
    ov.classList.remove("hidden");
    ui.inMatch = true;
  }
  function closeOverlay() {
    const ov = $("#overlay");
    ov.classList.add("hidden"); ov.innerHTML = "";
    ui.inMatch = false;
    if (ui.tab === "trivia") renderTrivia();
  }

  // ================================================================ SPEED ROUND ENGINE (20 questions · 40 seconds)
  let match = null;
  function buildQuestions(topicName) {
    const src = topicName ? TOPIC[topicName].questions.map((q) => ({ q, topic: topicName })) : TOPICS.flatMap((t) => t.questions.map((q) => ({ q, topic: t.name })));
    return shuffle(src).slice(0, QUESTIONS_PER_GAME).map(({ q, topic }) => {
      const [text, correct, ...wrong] = q;
      const options = shuffle([correct, ...wrong]);
      return { text, options, correct: options.indexOf(correct), topic };
    });
  }
  function later(fn, ms) { const id = setTimeout(fn, ms); if (match) match.timeouts.push(id); return id; }
  function stopTimers() { if (!match) return; match.timeouts.forEach(clearTimeout); clearInterval(match.tick); match.timeouts = []; }

  function startMatch({ mode, topic, label, opponent = null }) {
    closeModal();
    stopTimers();
    ui.inMatch = true;
    match = { mode, topic, label, opponent: mode === "solo" ? null : opponent, questions: buildQuestions(topic),
      i: 0, you: 0, opp: 0, oppAnswered: 0, botEvents: [], timeouts: [], tick: null, locked: false, finished: false, started: false };
    $("#overlay").classList.remove("hidden");
    if (mode === "random") showMatchmaking();
    else if (mode === "global") showVersus();
    else showCountdown();
  }

  function showMatchmaking() {
    $("#overlay").innerHTML = `
      <div class="ov-top"><button class="icon-btn" id="mm-cancel" aria-label="Cancel">✕</button><span class="info-pill">Random Quizzy</span><span style="width:42px"></span></div>
      <div class="ov-center"><div class="spinner"></div><h2 style="margin:6px 0 0">Finding a player<span class="dots"></span></h2>
      <div class="muted">Mixed general knowledge · 20 questions · ${GAME_SECONDS} seconds</div></div>`;
    $("#mm-cancel").onclick = () => { stopTimers(); match = null; closeOverlay(); };
    later(() => { match.opponent = makeBot(); showVersus(); }, rand(1600, 3200));
  }

  function showVersus() {
    const o = match.opponent;
    const ov = $("#overlay");
    ov.innerHTML = `
      <div class="ov-center">
        <div class="topic-banner" id="vs-banner"></div>
        <span class="info-pill">${esc(match.label)}</span>
        <div class="vs-row">
          <div class="vs-player"><div class="vs-av">${S.avatar}</div><div class="vs-name">${esc(S.name)}</div></div>
          <div class="vs-badge">VS</div>
          <div class="vs-player"><div class="vs-av">${o.avatar}</div><div class="vs-name">${esc(o.name)}</div></div>
        </div>
        <div class="muted">20 questions · ${GAME_SECONDS} seconds<br>Answer fast. Most correct answers wins!</div>
      </div>`;
    const t = match.topic ? TOPIC[match.topic] : null;
    const banner = $("#vs-banner");
    if (t) setThumb(banner, t.cover, "", t.color); else imageFor("Earth").then((r) => { if (r) banner.style.backgroundImage = `url("${r.src}")`; else banner.style.background = "linear-gradient(135deg,#FF9600,#FFC800)"; });
    later(showCountdown, 2400);
  }

  function showCountdown() {
    const ov = $("#overlay");
    let n = 3;
    const draw = () => { ov.innerHTML = `<div class="ov-center"><div class="muted" style="font-weight:800">Get ready!</div><div class="big-num">${n}</div><div class="info-pill">⚡ ${GAME_SECONDS} seconds</div></div>`; };
    draw();
    const step = () => { n--; if (n > 0) { draw(); later(step, 750); } else startPlay(); };
    later(step, 750);
  }

  function startPlay() {
    const ov = $("#overlay");
    const o = match.opponent;
    // plan the opponent's answers for the whole game
    if (o) {
      let t = 0;
      for (let k = 0; k < QUESTIONS_PER_GAME; k++) {
        t += rand(1.8, 3.6) * (1.35 - o.skill * 0.5); // about 12–17 answers in 40 s
        if (t > GAME_SECONDS) break;
        match.botEvents.push({ t, correct: Math.random() < o.skill, done: false });
      }
    }
    ov.innerHTML = `
      <div class="ov-top">
        <button class="icon-btn" id="q-quit" aria-label="Quit">✕</button>
        <div class="timebar" id="timebar"><i></i></div>
        <div class="timer-num" id="timer-num">${GAME_SECONDS}</div>
      </div>
      ${o ? `<div class="scorebar">
          <div class="sb-player"><span class="sb-av">${S.avatar}</span><div class="sb-info"><div class="sb-name">You</div><div class="sb-score" id="sb-you">0</div></div></div>
          <div class="sb-player right"><span class="sb-av">${o.avatar}</span><div class="sb-info"><div class="sb-name">${esc(o.name)}</div><div class="sb-score" id="sb-opp">0</div><div class="sb-sub" id="sb-opp-sub">on question 1</div></div></div>
        </div>` : `<div class="scorebar"><div class="sb-player" style="justify-content:center"><span class="sb-av">${S.avatar}</span><div class="sb-info" style="flex:0 0 auto"><div class="sb-name">Correct answers</div><div class="sb-score" id="sb-you">0</div></div></div></div>`}
      <div class="q-progress"><span id="q-count"></span><span id="q-topic"></span></div>
      <div class="quiz-scroll" id="q-area"></div>`;
    $("#q-quit").onclick = confirmQuit;
    match.start = performance.now();
    match.started = true;
    const bar = $("#timebar"), barFill = $("#timebar > i"), num = $("#timer-num");
    match.tick = setInterval(() => {
      const elapsed = (performance.now() - match.start) / 1000;
      const left = Math.max(0, GAME_SECONDS - elapsed);
      barFill.style.transform = `scaleX(${left / GAME_SECONDS})`;
      num.textContent = Math.ceil(left);
      bar.classList.toggle("warn", left <= 10 && left > 5);
      bar.classList.toggle("danger", left <= 5);
      num.classList.toggle("danger", left <= 5);
      runBot(elapsed);
      if (left <= 0) finishMatch();
    }, 100);
    showQuestion();
  }

  function runBot(elapsed) {
    if (!match.opponent) return;
    let changed = false;
    match.botEvents.forEach((ev) => {
      if (!ev.done && ev.t <= elapsed) { ev.done = true; match.oppAnswered++; if (ev.correct) match.opp++; changed = true; }
    });
    if (changed && $("#sb-opp")) {
      $("#sb-opp").textContent = match.opp;
      $("#sb-opp-sub").textContent = match.oppAnswered >= QUESTIONS_PER_GAME ? "finished!" : `on question ${match.oppAnswered + 1}`;
    }
  }

  function showQuestion() {
    const q = match.questions[match.i];
    const letters = ["A", "B", "C", "D"];
    $("#q-count").textContent = `Question ${match.i + 1} of ${QUESTIONS_PER_GAME}`;
    $("#q-topic").textContent = q.topic;
    const area = $("#q-area");
    area.innerHTML = `
      <div class="q-card"><p class="q-text">${esc(q.text)}</p></div>
      <div class="options">${q.options.map((op, k) => `<button class="opt" data-k="${k}"><span class="letter">${letters[k]}</span><span>${esc(op)}</span></button>`).join("")}</div>`;
    area.querySelectorAll(".opt").forEach((b) => (b.onclick = () => answer(Number(b.dataset.k))));
    match.locked = false;
  }

  function answer(k) {
    if (!match || match.locked || match.finished) return;
    match.locked = true;
    const q = match.questions[match.i];
    const right = k === q.correct;
    const buttons = $("#q-area").querySelectorAll(".opt");
    buttons.forEach((b, idx) => { if (idx === q.correct) b.classList.add("correct"); else if (idx === k) b.classList.add("wrong"); });
    if (right) {
      match.you++;
      const s = $("#sb-you"); s.textContent = match.you; s.classList.remove("flash"); void s.offsetWidth; s.classList.add("flash");
    }
    later(() => {
      if (match.finished) return;
      match.i++;
      if (match.i >= QUESTIONS_PER_GAME) finishMatch();
      else showQuestion();
    }, right ? 260 : 650);
  }

  function confirmQuit() {
    const competitive = !!match.opponent;
    showModal({ emoji: "🚪", title: "Leave the game?", text: competitive ? "Leaving now counts as a loss." : "This game won't count.",
      actions: [{ label: "Keep playing", primary: true }, { label: "Leave", onClick: quitMatch }] });
  }
  function quitMatch() {
    if (!match) return;
    stopTimers();
    if (match.opponent && match.started && !match.finished) { const d = applyTrophies(-10); record("loss", d, true); }
    match = null;
    closeOverlay();
  }

  function applyTrophies(delta) {
    const before = S.trophies;
    S.trophies = Math.max(0, S.trophies + delta);
    updateHeader(); persist();
    return S.trophies - before;
  }
  function record(result, delta, quit = false) {
    S.played++;
    if (result === "win") S.wins++; else if (result === "loss") S.losses++; else if (result === "draw") S.draws++;
    S.history.unshift({ mode: match.mode, label: match.label, topic: match.topic || null, you: match.you, opp: match.opp,
      oppName: match.opponent ? match.opponent.name : null, result, delta, quit, ts: Date.now() });
    S.history = S.history.slice(0, 15);
    persist();
  }

  function finishMatch() {
    if (!match || match.finished) return;
    match.finished = true;
    stopTimers();
    runBot(GAME_SECONDS); // the opponent keeps answering until the time is used up
    const m = match;
    let html;
    if (m.opponent) {
      const margin = m.you - m.opp;
      const result = margin > 0 ? "win" : margin < 0 ? "loss" : "draw";
      // Trophies depend on how well you played: bigger wins earn more, close losses cost less.
      const wanted = result === "win" ? 10 + 2 * margin : result === "draw" ? 3 : -Math.min(15, 3 - margin);
      const delta = applyTrophies(wanted);
      record(result, delta);
      const head = { win: ["🏆", "You won!"], loss: ["💪", "Nice try!"], draw: ["🤝", "It's a draw!"] }[result];
      html = `
        <div class="ov-center">
          <div class="result-emoji">${head[0]}</div>
          <h1 class="result-title">${head[1]}</h1>
          <div class="muted">${esc(m.label)}</div>
          <div class="result-score">
            <div class="rs-box ${result === "win" ? "win" : ""}"><div>${S.avatar} You</div><div class="big">${m.you}</div><div class="muted small">correct of ${m.i} answered</div></div>
            <div class="rs-box ${result === "loss" ? "win" : ""}"><div>${m.opponent.avatar} ${esc(m.opponent.name)}</div><div class="big">${m.opp}</div><div class="muted small">correct of ${m.oppAnswered} answered</div></div>
          </div>
          <div class="delta ${delta > 0 ? "up" : delta < 0 ? "down" : "flat"}">${ICON_TROPHY} ${delta > 0 ? "+" : ""}${delta} trophies</div>
          <div class="muted small">${result === "win" ? `You won by ${margin}. Bigger wins earn more trophies!` : result === "loss" ? "Close games cost fewer trophies. Keep exploring facts to get even smarter!" : "Evenly matched!"}</div>
        </div>`;
      if (result === "win") confetti();
    } else {
      const delta = applyTrophies(Math.floor(m.you / 2));
      record("solo", delta);
      const prev = S.soloBest;
      const isBest = !prev || m.you > prev;
      if (isBest) { S.soloBest = m.you; persist(); }
      const head = m.you >= 16 ? ["🌟", "Superstar!"] : m.you >= 11 ? ["🎉", "Great job!"] : m.you >= 6 ? ["👍", "Good effort!"] : ["🌱", "Keep learning!"];
      html = `
        <div class="ov-center">
          <div class="result-emoji">${head[0]}</div>
          <h1 class="result-title">${head[1]}</h1>
          <div class="muted">Solo · ${esc(m.label)}</div>
          <div class="result-score"><div class="rs-box win"><div>Correct answers</div><div class="big">${m.you} / ${QUESTIONS_PER_GAME}</div><div class="muted small">${m.i} answered in ${GAME_SECONDS} seconds</div></div></div>
          <div class="delta ${delta > 0 ? "up" : "flat"}">${ICON_TROPHY} +${delta} trophies</div>
          ${isBest ? `<div class="delta up">🎯 New personal best!</div>` : `<div class="muted small">Your best: ${prev} correct</div>`}
        </div>`;
      if (m.you >= 11) confetti();
    }
    $("#overlay").innerHTML = `${html}
      <div class="result-actions">
        <button class="btn btn-primary btn-block" id="r-again">${m.mode === "global" ? "Find another topic" : "Play again"}</button>
        <button class="btn btn-ghost btn-block" id="r-home">Back to Quizzy</button>
      </div>`;
    $("#r-home").onclick = () => { match = null; closeOverlay(); switchTab("trivia"); };
    $("#r-again").onclick = () => {
      if (m.mode === "global") { match = null; closeOverlay(); switchTab("trivia"); return; }
      startMatch({ mode: m.mode, topic: m.topic, label: m.label });
    };
  }

  // ================================================================ PROFILE
  const MODE_NAME = { random: "Random Quizzy", solo: "Solo Quizzy", global: "Global topic" };
  function whenPlayed(ts) {
    if (!ts) return "";
    const d = new Date(ts), now = new Date();
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const y = new Date(); y.setDate(now.getDate() - 1);
    if (dayKey(d) === dayKey(now)) return `Today, ${time}`;
    if (dayKey(d) === dayKey(y)) return `Yesterday, ${time}`;
    return `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
  }

  function renderProfile() {
    $("#profile-avatar").textContent = S.avatar;
    $("#profile-name").value = S.name;
    $("#st-stars").textContent = S.stars;
    $("#st-facts").textContent = `${seen.size}/${FACTS.length}`;
    $("#st-trophies").textContent = S.trophies;
    $("#st-solo").textContent = S.soloBest == null ? "–" : `${S.soloBest}/20`;

    // streak: 10 facts a day
    $("#streak-count").textContent = streakCount();
    const today = factsOn(todayKey());
    $("#today-fill").style.width = `${Math.min(100, (today / DAILY_GOAL) * 100)}%`;
    const tl = $("#today-label");
    tl.textContent = today >= DAILY_GOAL ? `✓ Done for today! ${today} facts learned` : `${today} / ${DAILY_GOAL} facts learned today`;
    tl.classList.toggle("done", today >= DAILY_GOAL);
    const week = $("#week");
    week.innerHTML = "";
    const letters = ["S", "M", "T", "W", "T", "F", "S"];
    for (let k = 6; k >= 0; k--) {
      const d = new Date(); d.setDate(d.getDate() - k);
      const key = dayKey(d), on = qualified(key), n = factsOn(key);
      week.appendChild(el(`<div class="day ${on ? "on" : ""} ${k === 0 ? "today" : ""}"><div class="dot">${on ? ICON_FLAME : n ? `<small>${n}</small>` : ""}</div>${k === 0 ? "Today" : letters[d.getDay()]}</div>`));
    }

    // badge next to "Facts explored"
    const got = earnedBadges(), nb = nextBadge();
    const sb = $("#st-badge");
    if (got.length) { sb.innerHTML = badgeSVG(got[got.length - 1]); sb.title = got[got.length - 1].name; }
    else { sb.innerHTML = badgeSVG(BADGES[0]); sb.style.filter = "grayscale(1) opacity(.35)"; sb.title = "Explore 20 facts to earn your first badge"; }
    if (got.length) sb.style.filter = "";
    $("#badge-next").textContent = nb ? `${nb.n - seen.size} facts to the next badge` : "All badges collected!";
    const grid = $("#badges");
    grid.innerHTML = "";
    BADGES.forEach((b) => {
      const have = seen.size >= b.n;
      grid.appendChild(el(`<div class="badge ${have ? "" : "locked"}">${badgeSVG(b)}<b>${esc(b.name)}</b><span>${have ? "Earned!" : `${b.n} facts`}</span></div>`));
    });

    $("#saved-count").textContent = savedSet.size ? `${savedSet.size} saved · tap to browse` : "Swipe a card left to save it";

    // recent games: when it was played, topic, result and trophies won
    const h = $("#history");
    h.innerHTML = "";
    if (!S.history.length) { h.appendChild(el(`<div class="empty">No games yet. Head to Quizzy and play your first game!</div>`)); return; }
    const badge = { win: ["WIN", "#58CC02"], loss: ["LOSS", "#FF4B4B"], draw: ["DRAW", "#8AA2B8"], solo: ["SOLO", "#1CB0F6"] };
    S.history.forEach((g) => {
      const [txt, col] = badge[g.result];
      const topic = g.topic === undefined ? (g.mode === "random" ? null : g.label) : g.topic;
      const title = g.mode === "global" && g.label && g.label !== topic ? `${g.label}` : (topic || "Mixed topics");
      const topicNote = g.mode === "global" && topic && g.label !== topic ? ` · ${topic}` : "";
      const score = g.quit ? "Left the game" : g.oppName ? `You ${g.you} – ${g.opp} ${esc(g.oppName)}` : `${g.you} correct`;
      const mode = (g.mode === "random" ? "Random Quizzy" : g.mode === "solo" ? "Solo Quizzy" : "Global topic") + topicNote;
      h.appendChild(el(`<div class="hist"><span class="hist-badge" style="background:${col}">${txt}</span>
        <div class="hist-main"><b>${esc(title)}</b><span class="hist-sub">${esc(mode)} · ${score}</span><span class="hist-time">🕒 ${esc(whenPlayed(g.ts) || "Earlier")}</span></div>
        <span class="hist-delta" style="color:${g.delta > 0 ? "#46A302" : g.delta < 0 ? "#E03131" : "#8AA2B8"}">${ICON_TROPHY}${g.delta > 0 ? "+" : ""}${g.delta}</span></div>`));
    });
  }

  const picker = $("#avatar-picker");
  AVATARS.forEach((a) => {
    const b = el(`<button>${a}</button>`);
    b.onclick = () => { S.avatar = a; persist(); picker.classList.add("hidden"); renderProfile(); };
    picker.appendChild(b);
  });
  $("#profile-avatar").onclick = () => { picker.querySelectorAll("button").forEach((b) => b.classList.toggle("sel", b.textContent === S.avatar)); picker.classList.toggle("hidden"); };
  $("#profile-name").addEventListener("input", (e) => { S.name = e.target.value.trim() || "Explorer"; persist(); });
  $("#profile-name").addEventListener("blur", (e) => { e.target.value = S.name; });
  $("#reset-btn").onclick = () => showModal({ emoji: "🧹", title: "Reset progress?", text: "This clears your stars, trophies, badges, saved facts and streak on this phone.",
    actions: [{ label: "Cancel", primary: true }, { label: "Reset", onClick: () => { try { localStorage.removeItem(STORE_KEY); } catch (e) {} location.reload(); } }] });

  // ================================================================ Android back button
  function handleBack() {
    if (modalOpen()) { closeModal(); return; }
    if (!$("#overlay").classList.contains("hidden")) {
      if (match && match.started && !match.finished) { confirmQuit(); return; }
      if (match && !match.finished) { stopTimers(); match = null; }
      closeOverlay(); return;
    }
    if (savedOpen()) { closeSaved(); return; }
    if (panelOpen()) { closeTopicPanel(); return; }
    if (!picker.classList.contains("hidden")) { picker.classList.add("hidden"); return; }
    if (ui.tab !== "facts") { switchTab("facts"); return; }
    if (window.capacitorApp) window.capacitorApp.App.exitApp();
  }
  try { if (isNative() && window.capacitorApp) window.capacitorApp.App.addListener("backButton", handleBack); } catch (e) { /* browser */ }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") handleBack(); });

  // ================================================================ INIT
  document.addEventListener("visibilitychange", () => { if (!document.hidden && ui.tab === "profile") renderProfile(); });
  for (let k = 0; k < 6; k++) ui.globalChallenges.push(makeGlobalChallenge());
  setInterval(() => {
    if (ui.globalChallenges.length < 8) { ui.globalChallenges.unshift(makeGlobalChallenge()); if (ui.tab === "trivia" && !ui.inMatch) renderTrivia(); }
    ui.globalChallenges.forEach((c) => (c.mins += 1));
  }, 30000);
  renderHotTopics();
  updateHeader();
  requestAnimationFrame(() => mainDeck.render());
})();
