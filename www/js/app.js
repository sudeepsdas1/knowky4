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

  // ---- Hoot, the animated owl mascot (bobs, blinks, cheers, hops, looks sad)
  function mascotEl(size, state = "bob", small = false) {
    const base = small ? "img/mascot/owl-small" : "img/mascot/owl";
    return el(`<div class="mascot ${state}" style="width:${size}px;height:${size}px"><img class="m-open" src="${base}.webp" alt=""><img class="m-blink" src="${base}-blink.webp" alt="">${small ? "" : `<img class="m-cheer" src="img/mascot/owl-cheer.webp" alt="">`}</div>`);
  }
  function setMascot(m, state) {
    if (!m) return;
    m.classList.remove("bob", "cheer", "hop", "sad", "talk", "peek"); void m.offsetWidth; m.classList.add(state);
  }
  (function blinkLoop() {
    document.querySelectorAll(".mascot:not(.cheer)").forEach((m) => {
      if (Math.random() < 0.6) { m.classList.add("blinking"); setTimeout(() => m.classList.remove("blinking"), 150); }
    });
    setTimeout(blinkLoop, 2200 + Math.random() * 2300);
  })();

  // ================================================================ content
  const TOPICS = window.KNOWKY_TOPICS;
  const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.name, t]));
  const FACTS = [];
  Object.entries(window.KNOWKY_FACT_TOPICS).forEach(([topic, list]) => {
    list.forEach(([img, fact, more], i) => FACTS.push({ id: `${topic}#${i}`, topic, img, fact, more }));
  });
  const FACT = Object.fromEntries(FACTS.map((f) => [f.id, f]));

  const QUESTIONS_PER_GAME = 20;
  const GAME_SECONDS = 60;
  const AVATARS = ["🦊", "🐼", "🦁", "🐯", "🐸", "🐵", "🦄", "🐙", "🐧", "🐨", "🦖", "🐬"];

  // ================================================================ state (kept on this phone only)
  const STORE_KEY = "knowky:v2";
  const defaults = {
    name: "Explorer", avatar: "🦊", stars: 0, trophies: 0,
    seen: [], saved: [], daily: {},
    onboarded: false, loggedIn: false, account: null, age: null, topics: [], goal: 10, reminder: null,
    wins: 0, losses: 0, draws: 0, played: 0, soloBest: null, history: [],
    settings: null, freezes: 0, frozen: [], freezeCheck: null,
  };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch (e) { saved = {}; }
  const S = Object.assign({}, defaults, saved);
  if (!S.daily || typeof S.daily !== "object") S.daily = {};
  S.settings = Object.assign({ dark: false, sound: true, haptics: true }, S.settings || {});
  if (!Array.isArray(S.frozen)) S.frozen = [];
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

  // ================================================================ streak: learn your daily goal of new facts (10 by default)
  const goal = () => S.goal || 10; // chosen during onboarding (5, 10, 15 or 20)
  const todayKey = () => dayKey(new Date());
  const factsOn = (k) => S.daily[k] || 0;
  // a day counts if the daily goal was hit, or a streak freeze covered it
  const qualified = (k) => factsOn(k) >= goal() || S.frozen.includes(k);
  function streakCount() {
    const d = new Date();
    if (!qualified(dayKey(d))) d.setDate(d.getDate() - 1); // today still in progress: keep yesterday's streak alive
    let n = 0;
    while (qualified(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ================================================================ badges: one every 100 facts (100, 200, 300 …)
  const BADGE_NAMES = ["Curious Owlet", "Bright Spark", "Fact Finder", "Smart Cookie", "Brain Builder", "Knowledge Knight", "Wise Owl", "Knowky Legend"];
  const BADGE_COLORS = ["#FF9600", "#FFC800", "#58CC02", "#1CB0F6", "#CE82FF", "#FF4B6E", "#00A3C4", "#E5A800"];
  const BADGES = [];
  for (let n = 100, i = 0; n <= FACTS.length; n += 100, i++) BADGES.push({ n, name: BADGE_NAMES[i % BADGE_NAMES.length], color: BADGE_COLORS[i % BADGE_COLORS.length] });
  function badgeSVG(b, i) {
    const dark = shade(b.color, -0.25), light = shade(b.color, 0.45);
    return `<svg viewBox="0 0 64 64">
      <path d="M20 34 13 60l9-4 5 7 6-24z" fill="${shade(b.color, -0.1)}"/><path d="M44 34l7 26-9-4-5 7-6-24z" fill="${dark}"/>
      <circle cx="32" cy="27" r="22" fill="${dark}"/><circle cx="32" cy="25.5" r="21" fill="${b.color}"/>
      <circle cx="32" cy="25.5" r="15.5" fill="${light}" stroke="#fff" stroke-width="2"/>
      <path d="M32 11.5l1.9 3.9 4.3.5-3.2 3 .8 4.2L32 21l-3.8 2.1.8-4.2-3.2-3 4.3-.5z" fill="#fff"/>
      <text x="32" y="35" text-anchor="middle" font-family="Baloo 2, Nunito, sans-serif" font-weight="800" font-size="${b.n >= 1000 ? 10 : 11.5}" fill="${dark}">${b.n}</text>
      <ellipse cx="25" cy="14" rx="6" ry="3" fill="#fff" opacity=".35" transform="rotate(-30 25 14)"/>
    </svg>`;
  }
  const earnedBadges = () => BADGES.filter((b) => seen.size >= b.n);
  const nextBadge = () => BADGES.find((b) => seen.size < b.n);

  // extra "did you know" line for each fact (data-hooks.js), same order as the facts
  const HOOKS = window.KNOWKY_HOOKS || {};
  function hookFor(f) { const list = HOOKS[f.topic]; return list ? list[Number(f.id.split("#")[1])] || "" : ""; }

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
    if (tab === "leader") renderLeaderboard();
  }
  document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));

  // ================================================================ KNOWKY FACTS — topics & hot topics
  // 15 hot topics: the 10 main topics plus 5 cross-topic collections.
  const FILTERS = {
    all: { label: "Random", cover: null },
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
    "Tech": { label: "Tech", topic: "Tech" },
    "Finance": { label: "Finance", topic: "Finance" },
    "History": { label: "History", topic: "History" },
    "Plants & Nature": { label: "Nature", topic: "Plants & Nature" },
    "Earth & Geography": { label: "Geography", topic: "Earth & Geography" },
  };
  const HOT_ORDER = ["all", "Dinosaurs", "Space", "Animals", "Tech", "Finance", "india", "weird", "Oceans", "records", "Human Body", "Science", "Inventions & Technology", "History", "Plants & Nature", "Earth & Geography"]; // top 15
  const MAIN_TOPICS = TOPICS.map((t) => t.name);
  const SPECIAL = ["india", "weird", "records", "moon", "ancient"];
  function filterFacts(key) {
    const f = FILTERS[key];
    if (!f || key === "all") return FACTS;
    if (f.topic) return FACTS.filter((x) => x.topic === f.topic);
    return FACTS.filter((x) => f.re.test(`${x.img} ${x.fact} ${x.more}`));
  }
  const filterCover = (k) => FILTERS[k].cover || (FILTERS[k].topic && TOPIC[FILTERS[k].topic].cover);

  function renderHotTopics() {
    const row = $("#hot-topics");
    row.innerHTML = "";
    HOT_ORDER.forEach((k, i) => {
      const c = el(`<button class="chip ${ui.filter === k ? "active" : ""}" data-k="${esc(k)}">${esc(FILTERS[k].label)}</button>`);
      c.onclick = () => setFilter(ui.filter === k && k !== "all" ? "all" : k);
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
      const t = el(`<button class="tp-tile ${extraCls} ${ui.filter === k ? "sel" : ""}"><span>${esc(FILTERS[k].label)}</span></button>`);
      if (k !== "all") {
        const topic = FILTERS[k].topic ? TOPIC[FILTERS[k].topic] : null;
        t.style.backgroundColor = topic ? topic.color : "#1CB0F6";
        imageFor(filterCover(k)).then((r) => { if (r) t.style.backgroundImage = `url("${r.src}")`; });
      }
      t.onclick = () => setFilter(k);
      return t;
    };
    panel.appendChild(el(`<div class="tp-sec">Topics</div>`));
    const g1 = el(`<div class="tp-grid"></div>`); g1.appendChild(tile("all", "tp-random")); MAIN_TOPICS.forEach((name) => g1.appendChild(tile(name))); panel.appendChild(g1);
    panel.appendChild(el(`<div class="tp-sec">Collections</div>`));
    const g2 = el(`<div class="tp-grid"></div>`); SPECIAL.forEach((k) => g2.appendChild(tile(k))); panel.appendChild(g2);
    panel.classList.remove("hidden");
    $("#all-topics-btn").classList.add("open");
  }
  function closeTopicPanel() { panel.classList.add("hidden"); $("#all-topics-btn").classList.remove("open"); }
  const panelOpen = () => !panel.classList.contains("hidden");
  $("#all-topics-btn").onclick = () => (panelOpen() ? closeTopicPanel() : openTopicPanel());

  // ================================================================ learning progress (stars, daily goal, badges)
  function markSeen(id) {
    if (!id || !FACT[id] || seen.has(id)) return;
    const before = seen.size;
    seen.add(id);
    S.stars += 1;
    const k = todayKey();
    S.daily[k] = factsOn(k) + 1;
    const keys = Object.keys(S.daily).sort();
    if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((old) => delete S.daily[old]);
    updateHeader(); bump("#hdr-stars");
    persist();
    if (S.daily[k] === goal()) { toast(`🔥 Daily goal done! ${goal()} facts learned today`); sfx("cheer"); haptic("success"); }
    const b = BADGES.find((x) => before < x.n && seen.size >= x.n);
    if (b) setTimeout(() => showBadgeModal(b), 450);
  }
  function showBadgeModal(b) {
    if (ui.inMatch) { toast(`🏅 New badge: ${b.name}!`); sfx("cheer"); return; }
    showModal({ title: `New badge: ${b.name}!`, text: "You're a fact-finding star! Find all your badges in your Profile.", actions: [{ label: "Yay!", primary: true }] });
    sfx("cheer"); haptic("success");
    const m = $("#modal .modal");
    const pop = el(`<div class="badge-pop">${badgeSVG(b)}</div>`);
    pop.prepend(mascotEl(96, "cheer"));
    m.insertBefore(pop, m.firstChild);
    confetti();
  }

  // ================================================================ quick quiz: a quiz card after every 15 facts in the feed
  const QUICK_QUIZ_EVERY = 15;
  const quickQuizzes = new Map();
  const usedQuick = new Set();
  let quickSeq = 0;
  const isQuiz = (id) => typeof id === "string" && id.startsWith("quiz#");
  function makeQuickQuiz(recentIds) {
    const topics = recentIds.slice(-QUICK_QUIZ_EVERY).filter((x) => FACT[x]).map((x) => FACT[x].topic);
    const topic = topics.length ? pick(topics) : pick(TOPICS).name;
    let qs = TOPIC[topic].questions.filter((q) => !usedQuick.has(q[0]));
    if (!qs.length) { TOPIC[topic].questions.forEach((q) => usedQuick.delete(q[0])); qs = TOPIC[topic].questions; }
    const q = pick(qs); usedQuick.add(q[0]);
    const [text, correct, ...wrong] = q;
    const options = shuffle([correct, ...wrong]);
    const id = `quiz#${++quickSeq}`;
    quickQuizzes.set(id, { topic, text, options, correct: options.indexOf(correct), answered: false, choice: null });
    return id;
  }
  function quizCard(id) {
    const qz = quickQuizzes.get(id);
    const card = el(`
      <article class="fcard qcard" data-id="${id}">
        <div class="qhead">
          <div class="qhead-text"><div class="qtag">Quick Quiz!</div><div class="qsub">${esc(qz.topic)} · right answer = +1 🏆</div></div>
        </div>
        <div class="qbody">
          <h2 class="qq">${esc(qz.text)}</h2>
          <div class="qopts">${qz.options.map((o, k) => `<button class="qopt" data-k="${k}"><span class="letter">${"ABCD"[k]}</span><span>${esc(o)}</span></button>`).join("")}</div>
          <div class="qfoot">Pick an answer</div>
        </div>
      </article>`);
    $(".qhead", card).prepend(mascotEl(104, "peek"));
    card.querySelectorAll(".qopt").forEach((b) => (b.onclick = () => answerQuick(id, Number(b.dataset.k), card)));
    if (qz.answered) showQuickResult(card, qz, false);
    return card;
  }
  function answerQuick(id, k, card) {
    const qz = quickQuizzes.get(id);
    if (qz.answered) return;
    qz.answered = true; qz.choice = k;
    const right = k === qz.correct;
    sfx(right ? "pop" : "buzz"); haptic(right ? "light" : "error");
    const d = applyTrophies(right ? 1 : -1);
    showQuickResult(card, qz, true, d);
    mainDeck.updateControls();
    toast(right ? "Correct! +1 trophy 🏆" : d < 0 ? "Oops! −1 trophy" : "Oops! Not quite");
  }
  function showQuickResult(card, qz, animate, d) {
    card.querySelectorAll(".qopt").forEach((b, idx) => {
      b.disabled = true;
      if (idx === qz.correct) b.classList.add("correct"); else if (idx === qz.choice) b.classList.add("wrong");
    });
    const right = qz.choice === qz.correct;
    $(".qfoot", card).innerHTML = `${right ? "🎉 Correct! +1 trophy" : `The answer is “${esc(qz.options[qz.correct])}”`}`;
    setMascot($(".mascot", card), right ? "cheer" : "sad");
  }

  // ================================================================ card deck (used by the main feed and by Saved facts)
  function createDeck(deckEl, opts) {
    const feed = { ids: [], pos: 0 };
    const cache = new Map();
    let animating = false;
    const listMode = !!opts.list;
    const nextBtn = opts.controls ? $(".next-btn", opts.controls) : null;
    const prevBtn = opts.controls ? $(".prev-btn", opts.controls) : null;

    let sinceQuiz = 0;
    function pickNextId() {
      let p = filterFacts(ui.filter);
      if (ui.filter === "all" && S.topics && S.topics.length && Math.random() < 0.6) {
        const fav = p.filter((f) => S.topics.includes(f.topic)); // favourite topics from onboarding
        if (fav.length > 20) p = fav;
      }
      const recent = new Set(feed.ids.slice(-Math.min(p.length - 1, 30)));
      let options = p.filter((f) => !recent.has(f.id) && !seen.has(f.id));
      if (!options.length) options = p.filter((f) => !recent.has(f.id));
      if (!options.length) options = p;
      return pick(options).id;
    }
    function ensureFeed() {
      if (listMode) return;
      while (feed.ids.length < feed.pos + 3) {
        if (opts.quizEvery && sinceQuiz >= opts.quizEvery) { feed.ids.push(makeQuickQuiz(feed.ids)); sinceQuiz = 0; }
        else { feed.ids.push(pickNextId()); sinceQuiz++; }
      }
    }
    function reset() {
      feed.ids = listMode ? opts.list() : []; feed.pos = 0; sinceQuiz = 0; cache.clear(); deckEl.innerHTML = ""; render();
    }

    function cardFor(id) {
      if (cache.has(id)) return cache.get(id);
      if (isQuiz(id)) { const qc = quizCard(id); cache.set(id, qc); return qc; }
      const f = FACT[id];
      const t = TOPIC[f.topic];
      const card = el(`
        <article class="fcard" data-id="${esc(id)}">
          <div class="fimg" style="background:linear-gradient(150deg, ${shade(t.color, 0.35)}, ${t.color})">
            <span class="fallback">${t.emoji}</span>
            <img alt="" draggable="false" />
            <span class="ftopic" style="color:${shade(t.color, -0.2)}">${esc(f.topic)}</span>
            <span class="fsaved">${ICON_BOOKMARK}</span>
            <span class="fcredit"></span>
          </div>
          <div class="fbody">
            <h2 class="ftitle">${esc(f.fact)}</h2>
            <div class="fexp"><p>${esc(f.more)}${hookFor(f) ? " " + esc(hookFor(f)) : ""}</p></div>
            <div class="factions">
              <span class="swipe-tip">Swipe left to save</span>
              <button class="save-act" aria-label="Save this fact"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span>Save</span></button>
              <button class="share-btn" aria-label="Share this fact"><svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
            </div>
          </div>
          <div class="stamp stamp-save">SAVE</div>
        </article>`);
      const img = $("img", card);
      img.onload = () => img.classList.add("loaded");
      img.onerror = () => img.remove();
      imageFor(f.img).then((r) => { if (r) { img.src = r.src; $(".fcredit", card).textContent = r.credit ? "📷 " + r.credit : ""; } });
      $(".save-act", card).onclick = () => toggleSave(id);
      $(".share-btn", card).onclick = () => shareFact(id);
      cache.set(id, card);
      if (cache.size > 14) {
        const keep = feed.ids.slice(Math.max(0, feed.pos - 2), feed.pos + 4);
        for (const k of cache.keys()) { if (!keep.includes(k)) { cache.delete(k); break; } }
      }
      return card;
    }
    function updateStatus(card) {
      const id = card.dataset.id;
      if (isQuiz(id)) return;
      card.classList.toggle("saved", savedSet.has(id));
      $(".stamp-save", card).textContent = savedSet.has(id) ? "UNSAVE" : "SAVE";
      const sv = $(".save-act span", card);
      if (sv) sv.textContent = savedSet.has(id) ? "Saved" : "Save";
    }
    function fitText(card) {
      if (card.classList.contains("qcard")) return;
      const exp = $(".fexp", card);
      if (!exp || !exp.clientHeight) return;
      let ft = 19;
      card.style.setProperty("--ft", ft + "px");
      const fits = (fe) => { card.style.setProperty("--fe", fe + "px"); return exp.scrollHeight <= exp.clientHeight + 1; };
      // small explanation text: 13.5px, shrinking to 11.5px if needed (it scrolls if it's still too long)
      let fe = 13.5;
      while (!fits(fe) && fe > 11.5) fe -= 0.5;
      while (!fits(fe) && ft > 16.5) { ft -= 0.5; card.style.setProperty("--ft", ft + "px"); }
      card.style.setProperty("--fe", fe + "px");
    }
    function updateControls() {
      if (!nextBtn) return;
      const id = feed.ids[feed.pos];
      const quizLocked = isQuiz(id) && !quickQuizzes.get(id).answered;
      const atEnd = listMode && feed.pos >= feed.ids.length - 1;
      nextBtn.disabled = !feed.ids.length || quizLocked || atEnd;
      nextBtn.textContent = quizLocked ? "Answer to continue" : atEnd && feed.ids.length ? "That's all!" : "Next fact";
      prevBtn.disabled = !feed.ids.length || feed.pos === 0;
    }
    function render() {
      if (!deckEl.offsetParent) return;
      ensureFeed();
      if (!feed.ids.length) { deckEl.innerHTML = opts.emptyHTML || ""; updateControls(); return; }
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
      updateControls();
      if (opts.onChange) opts.onChange(feed.pos, feed.ids.length);
    }
    const current = () => cardFor(feed.ids[feed.pos]);
    function animTo(node, transform, ms = 300) {
      return new Promise((res) => {
        if (!node) return res();
        node.classList.add("anim");
        node.style.transitionDuration = ms + "ms";
        requestAnimationFrame(() => { node.style.transform = transform; });
        setTimeout(() => { node.style.transitionDuration = ""; res(); }, ms + 30);
      });
    }
    // "Next fact" button: the current card flies up and the next one comes forward
    async function goNext() {
      if (animating || !feed.ids.length) return;
      if (listMode && feed.pos >= feed.ids.length - 1) return;
      const curId = feed.ids[feed.pos];
      if (isQuiz(curId) && !quickQuizzes.get(curId).answered) { toast("Pick an answer to continue!"); return; }
      animating = true;
      ensureFeed();
      const cur = current();
      const nid = feed.ids[feed.pos + 1], n2id = feed.ids[feed.pos + 2];
      const nxt = nid && cardFor(nid), nxt2 = n2id && cardFor(n2id);
      if (nxt) { nxt.classList.remove("is-next"); nxt.style.transform = "translateY(11px) scale(.95)"; }
      if (nxt2) { nxt2.classList.remove("is-next2"); nxt2.style.transform = "translateY(22px) scale(.9)"; }
      await Promise.all([
        animTo(cur, "translateY(-118%) rotate(-3deg)", 300),
        animTo(nxt, "none", 300),
        animTo(nxt2, "translateY(11px) scale(.95)", 300),
      ]);
      feed.pos++;
      animating = false;
      render();
    }
    // back arrow: the previous card slides back down on top
    async function goPrev() {
      if (animating || !feed.ids.length || feed.pos === 0) return;
      animating = true;
      const prev = cardFor(feed.ids[feed.pos - 1]), cur = current();
      const nid = feed.ids[feed.pos + 1]; const nxt = nid && cardFor(nid);
      prev.classList.remove("is-prev");
      prev.style.transform = "translateY(calc(-100% - 60px))";
      if (nxt) { nxt.classList.remove("is-next"); nxt.style.transform = "translateY(11px) scale(.95)"; }
      await Promise.all([
        animTo(prev, "none", 300),
        animTo(cur, "translateY(11px) scale(.95)", 300),
        animTo(nxt, "translateY(22px) scale(.9)", 300),
      ]);
      feed.pos--;
      animating = false;
      render();
    }
    // swipe left = save (the only swipe gesture)
    async function saveSwipe() {
      if (animating || !feed.ids.length) return;
      const cur = current();
      if (isQuiz(feed.ids[feed.pos])) { animating = true; await animTo(cur, "none", 220); cur.classList.remove("anim"); animating = false; return; }
      animating = true;
      const W = deckEl.clientWidth;
      $(".stamp-save", cur).style.opacity = 1;
      await animTo(cur, `translateX(${-W * 0.5}px) rotate(-10deg)`, 200);
      toggleSave(feed.ids[feed.pos]);
      updateStatus(cur);
      await animTo(cur, "none", 320);
      cur.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0));
      cur.classList.remove("anim");
      animating = false;
    }

    let drag = null;
    deckEl.addEventListener("pointerdown", (e) => {
      if (animating || !feed.ids.length || e.target.closest("button")) return;
      drag = { x: e.clientX, y: e.clientY, axis: null, dx: 0, t: performance.now() };
      deckEl.setPointerCapture(e.pointerId);
    });
    deckEl.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.axis) {
        if (Math.hypot(drag.dx, dy) < 8) return;
        drag.axis = Math.abs(drag.dx) > Math.abs(dy) ? "x" : "y";
      }
      if (drag.axis !== "x") return;
      const cur = current();
      cur.classList.remove("anim");
      const dx = drag.dx < 0 ? drag.dx : drag.dx * 0.15; // only a left swipe does something
      cur.style.transform = `translateX(${dx}px) rotate(${dx * 0.04}deg)`;
      const ss = $(".stamp-save", cur);
      if (ss) ss.style.opacity = drag.dx < 0 ? clamp(-drag.dx / 110, 0, 1) : 0;
    });
    function endDrag() {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.axis !== "x") return;
      const W = deckEl.clientWidth;
      const v = d.dx / Math.max(1, performance.now() - d.t);
      if (d.dx < -W * 0.25 || (v < -0.5 && d.dx < -40)) return saveSwipe();
      const cur = current();
      animating = true;
      animTo(cur, "none", 220).then(() => { cur.querySelectorAll(".stamp").forEach((s) => (s.style.opacity = 0)); cur.classList.remove("anim"); animating = false; });
    }
    deckEl.addEventListener("pointerup", endDrag);
    deckEl.addEventListener("pointercancel", endDrag);
    if (nextBtn) nextBtn.onclick = goNext;
    if (prevBtn) prevBtn.onclick = goPrev;

    return { render, reset, goNext, goPrev, saveSwipe, updateControls, refresh: (id) => { const c = cache.get(id); if (c) updateStatus(c); }, isBusy: () => animating };
  }

  function toggleSave(id) {
    haptic("light");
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

  const mainDeck = createDeck($("#deck"), { quizEvery: QUICK_QUIZ_EVERY, controls: $("#deck-controls") });
  const savedDeck = createDeck($("#saved-deck"), {
    list: () => [...savedSet].reverse(),
    controls: $("#sv-controls"),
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
    if (!d || modalOpen() || (typeof obOpen === "function" && obOpen()) || document.activeElement.tagName === "INPUT") return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") d.goNext();
    else if (e.key === "ArrowDown") d.goPrev();
    else if (e.key === "ArrowLeft") d.saveSwipe();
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
          ${ready ? `<button class="btn btn-primary">Play</button>` : `<button class="btn btn-ghost">Cancel</button>`}</div>`);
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

  // ================================================================ SPEED ROUND ENGINE (20 questions · 60 seconds)
  let match = null;
  function seededShuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // with a seed (quiz rooms) every phone builds exactly the same questions in the same order
  function buildQuestions(topicName, seed = null) {
    const r = seed != null ? seededRand("room-" + seed) : null;
    const mix = (a) => (r ? seededShuffle(a, r) : shuffle(a));
    const src = topicName ? TOPIC[topicName].questions.map((q) => ({ q, topic: topicName })) : TOPICS.flatMap((t) => t.questions.map((q) => ({ q, topic: t.name })));
    return mix(src).slice(0, QUESTIONS_PER_GAME).map(({ q, topic }) => {
      const [text, correct, ...wrong] = q;
      const options = mix([correct, ...wrong]);
      return { text, options, correct: options.indexOf(correct), topic };
    });
  }
  function later(fn, ms) { const id = setTimeout(fn, ms); if (match) match.timeouts.push(id); return id; }
  function stopTimers() { if (!match) return; match.timeouts.forEach(clearTimeout); clearInterval(match.tick); match.timeouts = []; }

  function startMatch({ mode, topic, label, opponent = null, seed = null, room = null }) {
    closeModal();
    stopTimers();
    ui.inMatch = true;
    match = { mode, topic, label, room, opponent: mode === "solo" || mode === "room" ? null : opponent, questions: buildQuestions(topic, seed),
      i: 0, you: 0, opp: 0, oppAnswered: 0, botEvents: [], timeouts: [], tick: null, locked: false, finished: false, started: false };
    $("#overlay").classList.remove("hidden");
    if (mode === "random") showMatchmaking();
    else if (mode === "global") showVersus();
    else showCountdown();
  }

  function showMatchmaking() {
    $("#overlay").innerHTML = `
      <div class="ov-top"><button class="icon-btn" id="mm-cancel" aria-label="Cancel">✕</button><span class="info-pill">Random Quizzy</span><span style="width:42px"></span></div>
      <div class="ov-center"><div id="mm-slot"></div><h2 style="margin:6px 0 0">Finding a player<span class="dots"></span></h2>
      <div class="muted">Mixed general knowledge · 20 questions · ${GAME_SECONDS} seconds</div></div>`;
    $("#mm-slot").appendChild(mascotEl(130, "hop"));
    $(".mascot", $("#mm-slot")).style.animationIterationCount = "infinite";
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
    sfx(right ? "pop" : "buzz"); haptic(right ? "light" : "error");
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
    ensureLbDay();
    const before = S.trophies;
    S.trophies = Math.max(0, S.trophies + delta);
    const actual = S.trophies - before;
    S.lb.trophies += actual; // counts towards today's leaderboard
    updateHeader(); persist();
    if (actual) bump("#hdr-trophies");
    return actual;
  }
  function record(result, delta, quit = false, friendScore = null) {
    S.played++;
    ensureLbDay(); S.lb.games += 1;
    if (result === "win") S.wins++; else if (result === "loss") S.losses++; else if (result === "draw") S.draws++;
    S.history.unshift({ mode: match.mode, label: match.label, topic: match.topic || null, you: match.you, opp: match.opp,
      oppName: match.opponent ? match.opponent.name : friendScore != null ? "Friend" : null, ...(friendScore != null ? { opp: friendScore } : {}), result, delta, quit, ts: Date.now() });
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
      const head = { win: ["cheer", "You won!"], loss: ["sad", "Nice try!"], draw: ["bob", "It's a draw!"] }[result];
      html = `
        <div class="ov-center">
          <div class="result-mascot" data-state="${head[0]}"></div>
          <h1 class="result-title">${head[1]}</h1>
          <div class="muted">${esc(m.label)}</div>
          <div class="result-score">
            <div class="rs-box ${result === "win" ? "win" : ""}"><div>${S.avatar} You</div><div class="big">${m.you}</div><div class="muted small">correct of ${m.i} answered</div></div>
            <div class="rs-box ${result === "loss" ? "win" : ""}"><div>${m.opponent.avatar} ${esc(m.opponent.name)}</div><div class="big">${m.opp}</div><div class="muted small">correct of ${m.oppAnswered} answered</div></div>
          </div>
          <div class="delta ${delta > 0 ? "up" : delta < 0 ? "down" : "flat"}">${ICON_TROPHY} ${delta > 0 ? "+" : ""}${delta} trophies</div>
          <div class="muted small">${result === "win" ? `You won by ${margin}. Bigger wins earn more trophies!` : result === "loss" ? "Close games cost fewer trophies. Keep exploring facts to get even smarter!" : "Evenly matched!"}</div>
        </div>`;
      if (result === "win") { confetti(); sfx("cheer"); haptic("success"); }
    } else if (m.mode === "room") {
      const delta = applyTrophies(Math.floor(m.you / 2));
      const fs = m.room.score;
      record("room", delta, false, fs);
      const vs = fs == null ? null : m.you > fs ? "win" : m.you < fs ? "loss" : "draw";
      const head = vs === "win" ? ["cheer", "You beat your friend!"] : vs === "loss" ? ["sad", "Your friend wins!"] : vs === "draw" ? ["bob", "It's a tie!"]
        : m.you >= 11 ? ["cheer", "Great job!"] : ["bob", "Good effort!"];
      html = `
        <div class="ov-center">
          <div class="result-mascot" data-state="${head[0]}"></div>
          <h1 class="result-title">${head[1]}</h1>
          <div class="muted">Quiz room · ${esc(m.label)}</div>
          <div class="result-score">
            <div class="rs-box ${vs !== "loss" ? "win" : ""}"><div>${S.avatar} You</div><div class="big">${m.you}</div><div class="muted small">correct of ${m.i} answered</div></div>
            ${fs != null ? `<div class="rs-box ${vs === "loss" ? "win" : ""}"><div>👫 Friend</div><div class="big">${fs}</div><div class="muted small">correct of 20</div></div>` : ""}
          </div>
          <div class="delta ${delta > 0 ? "up" : "flat"}">${ICON_TROPHY} +${delta} trophies</div>
          <div class="muted small">Share your score so your friends can try to beat it!</div>
        </div>`;
      if (vs === "win" || (vs == null && m.you >= 11)) { confetti(); sfx("cheer"); haptic("success"); }
    } else {
      const delta = applyTrophies(Math.floor(m.you / 2));
      record("solo", delta);
      const prev = S.soloBest;
      const isBest = !prev || m.you > prev;
      if (isBest) { S.soloBest = m.you; persist(); }
      const head = m.you >= 16 ? ["cheer", "Superstar!"] : m.you >= 11 ? ["cheer", "Great job!"] : m.you >= 6 ? ["bob", "Good effort!"] : ["sad", "Keep learning!"];
      html = `
        <div class="ov-center">
          <div class="result-mascot" data-state="${head[0]}"></div>
          <h1 class="result-title">${head[1]}</h1>
          <div class="muted">Solo · ${esc(m.label)}</div>
          <div class="result-score"><div class="rs-box win"><div>Correct answers</div><div class="big">${m.you} / ${QUESTIONS_PER_GAME}</div><div class="muted small">${m.i} answered in ${GAME_SECONDS} seconds</div></div></div>
          <div class="delta ${delta > 0 ? "up" : "flat"}">${ICON_TROPHY} +${delta} trophies</div>
        </div>`;
      if (m.you >= 11) confetti();
    }
    $("#overlay").innerHTML = `${html}
      <div class="result-actions">
        ${m.mode === "room" ? `<button class="btn btn-primary btn-block" id="r-share">Share my score</button>` : `<button class="btn btn-primary btn-block" id="r-again">${m.mode === "global" ? "Find another topic" : "Play again"}</button>`}
        <button class="btn btn-ghost btn-block" id="r-home">Back to Quizzy</button>
      </div>`;
    const rm = $(".result-mascot");
    if (rm) rm.appendChild(mascotEl(130, rm.dataset.state));
    $("#r-home").onclick = () => { match = null; closeOverlay(); switchTab("trivia"); };
    if (m.mode === "room") { $("#r-share").onclick = () => shareText(roomInvite(m.room, m.you), "Score copied. Paste it to your friends!"); return; }
    $("#r-again").onclick = () => {
      if (m.mode === "global") { match = null; closeOverlay(); switchTab("trivia"); return; }
      startMatch({ mode: m.mode, topic: m.topic, label: m.label });
    };
  }

  // ================================================================ PROFILE
  const MODE_NAME = { random: "Random Quizzy", solo: "Solo Quizzy", global: "Global topic", room: "Quiz room" };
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
    $("#st-trophies").textContent = S.trophies;
    $("#streak-goal-text").textContent = `Learn ${goal()} Knowky facts daily to maintain your streak`;
    $("#account-line").textContent = S.account && S.account.email ? `Signed in as ${S.account.email}` : "Signed in as guest";

    // streak: 10 facts a day
    $("#streak-count").textContent = streakCount();
    const today = factsOn(todayKey());
    $("#today-fill").style.width = `${Math.min(100, (today / goal()) * 100)}%`;
    $("#flame-num").textContent = today;
    const week = $("#week");
    week.innerHTML = "";
    const letters = ["S", "M", "T", "W", "T", "F", "S"];
    for (let k = 6; k >= 0; k--) {
      const d = new Date(); d.setDate(d.getDate() - k);
      const key = dayKey(d), on = qualified(key), n = factsOn(key);
      const fz = S.frozen.includes(key) && factsOn(key) < goal();
      week.appendChild(el(`<div class="day ${fz ? "frozen" : on ? "on" : ""} ${k === 0 ? "today" : ""}"><div class="dot">${fz ? "❄️" : on ? ICON_FLAME : n ? `<small>${n}</small>` : ""}</div>${k === 0 ? "Today" : letters[d.getDay()]}</div>`));
    }
    $("#freeze-count").textContent = `${S.freezes} of ${MAX_FREEZES} streak freezes`;
    const fb = $("#buy-freeze");
    fb.disabled = S.freezes >= MAX_FREEZES;
    fb.innerHTML = S.freezes >= MAX_FREEZES ? "Full" : `Buy ${ICON_TROPHY}${FREEZE_PRICE}`;

    const nb = nextBadge();
    $("#badge-next").textContent = nb ? `${nb.n - seen.size} more facts to your next badge` : "All badges collected!";
    const grid = $("#badges");
    grid.innerHTML = "";
    BADGES.forEach((b) => {
      const have = seen.size >= b.n;
      grid.appendChild(el(`<div class="badge ${have ? "" : "locked"}">${badgeSVG(b)}<b>${esc(b.name)}</b><span>${have ? "Earned!" : "Locked"}</span></div>`));
    });

    $("#saved-count").textContent = savedSet.size ? `${savedSet.size} saved · tap to browse` : "Swipe a card left to save it";

    // recent games: when it was played, topic, result and trophies won
    const h = $("#history");
    h.innerHTML = "";
    if (!S.history.length) { h.appendChild(el(`<div class="empty">No games yet. Head to Quizzy and play your first game!</div>`)); return; }
    const badge = { win: ["WIN", "#58CC02"], loss: ["LOSS", "#FF4B4B"], draw: ["DRAW", "#8AA2B8"], solo: ["SOLO", "#1CB0F6"], room: ["ROOM", "#CE82FF"] };
    S.history.forEach((g) => {
      const [txt, col] = badge[g.result];
      const topic = g.topic === undefined ? (g.mode === "random" ? null : g.label) : g.topic;
      const title = (g.mode === "global" || g.mode === "room") && g.label && g.label !== topic ? `${g.label}` : (topic || "Mixed topics");
      const topicNote = g.mode === "global" && topic && g.label !== topic ? ` · ${topic}` : "";
      const score = g.quit ? "Left the game" : g.oppName ? `You ${g.you} – ${g.opp} ${esc(g.oppName)}` : `${g.you} correct`;
      const mode = (MODE_NAME[g.mode] || "Global topic") + topicNote;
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
    if (obOpen()) { if (ob.step === "welcome" || ob.step === "done") { if (window.capacitorApp) window.capacitorApp.App.exitApp(); } else obBack(); return; }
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

  // ================================================================ DAILY LEADERBOARD
  // Other players are simulated on the phone (no server). Their scores grow during the day and
  // are the same for everyone on the same date. At the end of the day the top 3 get bonus trophies.
  const LB_REWARDS = [50, 30, 20];
  function seededRand(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function dayFraction() { const n = new Date(); return (n.getHours() * 60 + n.getMinutes()) / 1440; }
  function lbBots(key, final) {
    const r = seededRand("knowky-leaderboard-" + key);
    const names = BOT_NAMES.map((n) => [r(), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 14);
    const frac = final ? 1 : dayFraction();
    return names.map((name) => {
      const finalT = Math.round(3 + r() * r() * 75);
      const finalG = Math.max(1, Math.round(finalT / (2 + r() * 4) + r() * 3));
      const pace = 0.75 + r() * 0.6;
      const f = clamp(frac * pace * 1.15, 0, 1);
      return { name: name + ["", "", "_GK", "Kid", "99"][Math.floor(r() * 5)], avatar: AVATARS[Math.floor(r() * AVATARS.length)], trophies: Math.round(finalT * f), games: Math.round(finalG * f) };
    });
  }
  function lbStandings(key, final, me) {
    const rows = lbBots(key, final);
    if (me) rows.push({ name: S.name, avatar: S.avatar, trophies: Math.max(0, me.trophies), games: me.games, me: true });
    rows.sort((a, b) => b.trophies - a.trophies || b.games - a.games || (b.me ? 1 : 0) - (a.me ? 1 : 0));
    return rows;
  }
  // roll over to a new day: award bonus trophies to yesterday's top 3
  function ensureLbDay() {
    const today = todayKey();
    if (S.lb && S.lb.date === today) return;
    if (S.lb && S.lb.date && (S.lb.trophies > 0 || S.lb.games > 0)) {
      const rows = lbStandings(S.lb.date, true, S.lb);
      const rank = rows.findIndex((x) => x.me);
      if (rank > -1 && rank < 3) {
        S.trophies += LB_REWARDS[rank];
        S.lbAward = { date: S.lb.date, rank: rank + 1, reward: LB_REWARDS[rank], shown: false };
      }
    }
    if (S.lb && S.lb.date) S.lbPrev = S.lb;
    S.lb = { date: today, trophies: 0, games: 0 };
    persist();
  }
  function showLbAward() {
    if (!S.lbAward || S.lbAward.shown || ui.inMatch || modalOpen()) return;
    const a = S.lbAward;
    a.shown = true; persist(); updateHeader();
    showModal({ title: `You came ${["1st", "2nd", "3rd"][a.rank - 1]} yesterday!`, text: `Amazing! You won ${a.reward} bonus trophies on the leaderboard.`, actions: [{ label: "Yay!", primary: true }] });
    const m = $("#modal .modal"); m.insertBefore(mascotEl(110, "cheer"), m.firstChild); m.firstChild.style.margin = "0 auto";
    confetti();
  }
  function lbRow(row, rank) {
    const medal = rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : rank;
    return el(`<div class="lb-row ${row.me ? "me" : ""}"><span class="lb-rank">${medal}</span><span class="lb-player"><span class="lb-av">${row.avatar}</span><b>${esc(row.me ? `${row.name} (you)` : row.name)}</b></span><span class="lb-games">${row.games}</span><span class="lb-tro">${ICON_TROPHY}${row.trophies}</span></div>`);
  }
  function renderLeaderboard() {
    ensureLbDay();
    const slot = $("#lb-mascot");
    if (!slot.firstChild) slot.appendChild(mascotEl(78, "bob"));
    const mins = Math.max(1, Math.round((1 - dayFraction()) * 1440));
    $("#lb-reset").textContent = `Resets in ${Math.floor(mins / 60)}h ${mins % 60}m`;
    const rows = lbStandings(todayKey(), false, S.lb);
    // podium (2nd, 1st, 3rd)
    const pod = $("#lb-podium");
    pod.innerHTML = "";
    [1, 0, 2].forEach((i) => {
      const r = rows[i];
      pod.appendChild(el(`<div class="pod pod${i + 1} ${r.me ? "me" : ""}"><div class="pod-av">${r.avatar}</div><div class="pod-name">${esc(r.me ? "You" : r.name)}</div><div class="pod-tro">${ICON_TROPHY}${r.trophies}</div><div class="pod-bar">${i + 1}</div></div>`));
    });
    const list = $("#lb-list");
    list.innerHTML = "";
    rows.forEach((r, i) => list.appendChild(lbRow(r, i + 1)));
    // yesterday's winners
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yk = dayKey(y);
    const yRows = lbStandings(yk, true, S.lbPrev && S.lbPrev.date === yk ? S.lbPrev : null).slice(0, 3);
    const yl = $("#lb-yesterday");
    yl.innerHTML = "";
    yRows.forEach((r, i) => {
      const row = lbRow(r, i + 1);
      $(".lb-games", row).textContent = `+${LB_REWARDS[i]}`;
      $(".lb-games", row).classList.add("lb-bonus");
      yl.appendChild(row);
    });
  }
  setInterval(() => { if (ui.tab === "leader") renderLeaderboard(); }, 60000);

  // ================================================================ ONBOARDING + LOGIN (demo only — nothing is sent anywhere)
  const OB_STEPS = ["name", "age", "topics", "goal", "avatar", "remind", "done"];
  const ob = { el: null, step: "welcome", data: null };
  const GOALS = [
    { n: 5, label: "Casual", sub: "5 facts a day" },
    { n: 10, label: "Regular", sub: "10 facts a day", rec: true },
    { n: 15, label: "Serious", sub: "15 facts a day" },
    { n: 20, label: "Super brain", sub: "20 facts a day" },
  ];
  const AGES = ["5–7 years", "8–10 years", "11–13 years", "I'm a grown-up"];
  const GOOGLE_G = `<svg viewBox="0 0 24 24" width="20" height="20"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1-3.8 1-2.9 0-5.4-2-6.3-4.6H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.2H2.1a11 11 0 0 0 0 9.6z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.2L5.7 10C6.6 7.4 9.1 5.4 12 5.4z"/></svg>`;

  function showOnboarding(step) {
    if (!ob.el) { ob.el = el(`<div class="onboard"></div>`); $("#app").appendChild(ob.el); }
    ob.data = ob.data || { name: S.name !== "Explorer" ? S.name : "", age: S.age, topics: [...(S.topics || [])], goal: S.goal || 10, avatar: S.avatar, reminder: S.reminder, email: "" };
    ob.el.classList.remove("hidden");
    renderOb(step);
  }
  function hideOnboarding() { if (ob.el) { ob.el.classList.add("hidden"); ob.el.innerHTML = ""; } }
  const obOpen = () => ob.el && !ob.el.classList.contains("hidden");

  function obGo(step) { renderOb(step); }
  function obBack() {
    const i = OB_STEPS.indexOf(ob.step);
    if (ob.step === "login") return renderOb("welcome");
    if (i <= 0) return renderOb("welcome");
    renderOb(OB_STEPS[i - 1]);
  }
  function obNext() { const i = OB_STEPS.indexOf(ob.step); renderOb(OB_STEPS[i + 1]); }

  function obFrame(say, contentHTML, { next = "Continue", canNext = true, progress = true, mascotState = "talk" } = {}) {
    const i = OB_STEPS.indexOf(ob.step);
    const pct = Math.round(((i + 1) / OB_STEPS.length) * 100);
    ob.el.innerHTML = `
      <div class="ob-screen">
        <div class="ob-top">
          <button class="icon-btn ob-back" aria-label="Back">←</button>
          ${progress ? `<div class="ob-progress"><i style="width:${pct}%"></i></div>` : `<div style="flex:1"></div>`}
        </div>
        <div class="ob-talk"><div class="ob-m"></div><div class="bubble">${say}</div></div>
        <div class="ob-content">${contentHTML}</div>
        <div class="ob-bottom">${next ? `<button class="btn btn-primary btn-block" id="ob-next" ${canNext ? "" : "disabled"}>${esc(next)}</button>` : ""}</div>
      </div>`;
    $(".ob-m", ob.el).appendChild(mascotEl(92, mascotState));
    $(".ob-back", ob.el).onclick = obBack;
    const nb = $("#ob-next", ob.el);
    if (nb) nb.onclick = obNext;
    return nb;
  }
  const enableNext = (on) => { const b = $("#ob-next", ob.el); if (b) b.disabled = !on; };

  function fakeLoading(btn, text, ms, done) {
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = `<span class="btn-spin"></span> ${esc(text)}`;
    setTimeout(() => { btn.innerHTML = old; btn.disabled = false; done(); }, ms);
  }

  function renderOb(step) {
    ob.step = step;
    const d = ob.data;
    if (step === "welcome") {
      ob.el.innerHTML = `
        <div class="ob-screen ob-welcome">
          <div class="ob-hero"><div class="ob-hero-m"></div>
            <h1 class="ob-title">Knowky</h1>
            <p class="ob-tag">Learn something new with every swipe!</p></div>
          <div class="ob-bottom">
            <button class="btn btn-primary btn-block" id="ob-start">Get started</button>
            <button class="btn btn-ghost btn-block" id="ob-login">I already have an account</button>
          </div>
        </div>`;
      $(".ob-hero-m", ob.el).appendChild(mascotEl(190, "bob"));
      $("#ob-start", ob.el).onclick = () => obGo("name");
      $("#ob-login", ob.el).onclick = () => obGo("login");
      return;
    }
    if (step === "name") {
      obFrame("Hi there! I'm <b>Hoot</b>, your Knowky buddy. What should I call you?",
        `<input class="ob-input" id="ob-name" maxlength="16" placeholder="Your name" value="${esc(d.name || "")}" />`, { canNext: !!(d.name || "").trim() });
      const inp = $("#ob-name", ob.el);
      inp.oninput = () => { d.name = inp.value.trim(); enableNext(!!d.name); };
      inp.onkeydown = (e) => { if (e.key === "Enter" && d.name) obNext(); };
      setTimeout(() => inp.focus(), 250);
      return;
    }
    if (step === "age") {
      obFrame(`Nice to meet you, <b>${esc(d.name)}</b>! How old are you?`,
        `<div class="ob-list">${AGES.map((a) => `<button class="ob-opt ${d.age === a ? "sel" : ""}" data-v="${esc(a)}">${esc(a)}</button>`).join("")}</div>`, { canNext: !!d.age });
      ob.el.querySelectorAll(".ob-opt").forEach((b) => (b.onclick = () => {
        d.age = b.dataset.v; ob.el.querySelectorAll(".ob-opt").forEach((x) => x.classList.toggle("sel", x === b)); enableNext(true);
      }));
      return;
    }
    if (step === "topics") {
      obFrame("What do you love learning about? Pick at least 3!",
        `<div class="ob-topics">${TOPICS.map((t) => `<button class="ob-topic ${d.topics.includes(t.name) ? "sel" : ""}" data-v="${esc(t.name)}"><span class="ob-tt">${esc(t.name === "Inventions & Technology" ? "Inventions" : t.name === "Earth & Geography" ? "Geography" : t.name)}</span><span class="ob-check">✓</span></button>`).join("")}</div>`,
        { canNext: d.topics.length >= 3 });
      ob.el.querySelectorAll(".ob-topic").forEach((b) => {
        const t = TOPIC[b.dataset.v];
        b.style.backgroundColor = t.color;
        imageFor(t.cover).then((r) => { if (r) b.style.backgroundImage = `url("${r.src}")`; });
        b.onclick = () => {
          const v = b.dataset.v;
          d.topics = d.topics.includes(v) ? d.topics.filter((x) => x !== v) : [...d.topics, v];
          b.classList.toggle("sel", d.topics.includes(v));
          enableNext(d.topics.length >= 3);
        };
      });
      return;
    }
    if (step === "goal") {
      obFrame("How many facts do you want to learn each day? Hit your goal every day to keep your streak!",
        `<div class="ob-list">${GOALS.map((g) => `<button class="ob-opt ob-goal ${d.goal === g.n ? "sel" : ""}" data-v="${g.n}"><b>${g.label}</b><span>${g.sub}</span>${g.rec ? `<em>Recommended</em>` : ""}</button>`).join("")}</div>`, { canNext: !!d.goal });
      ob.el.querySelectorAll(".ob-opt").forEach((b) => (b.onclick = () => {
        d.goal = Number(b.dataset.v); ob.el.querySelectorAll(".ob-opt").forEach((x) => x.classList.toggle("sel", x === b)); enableNext(true);
      }));
      return;
    }
    if (step === "avatar") {
      obFrame("Pick your look! You can change it later in your Profile.",
        `<div class="ob-avatars">${AVATARS.map((a) => `<button class="ob-av ${d.avatar === a ? "sel" : ""}">${a}</button>`).join("")}</div>`, { canNext: !!d.avatar });
      ob.el.querySelectorAll(".ob-av").forEach((b) => (b.onclick = () => {
        d.avatar = b.textContent; ob.el.querySelectorAll(".ob-av").forEach((x) => x.classList.toggle("sel", x === b)); enableNext(true);
      }));
      return;
    }
    if (step === "remind") {
      const times = ["Morning", "After school", "Evening"];
      obFrame("Can I remind you to learn every day? A little each day goes a long way!",
        `<div class="ob-list">${times.map((t) => `<button class="ob-opt ${d.reminder === t ? "sel" : ""}" data-v="${t}">⏰ ${t}</button>`).join("")}</div>
         <button class="ob-link" id="ob-noremind">Not now</button>`, { next: "Remind me", canNext: !!d.reminder });
      ob.el.querySelectorAll(".ob-opt").forEach((b) => (b.onclick = () => {
        d.reminder = b.dataset.v; ob.el.querySelectorAll(".ob-opt").forEach((x) => x.classList.toggle("sel", x === b)); enableNext(true);
      }));
      $("#ob-noremind", ob.el).onclick = () => { d.reminder = null; obNext(); };
      return;
    }
    if (step === "signup") {
      obFrame("Create a profile so your progress is saved!",
        `<div class="ob-auth">
          <button class="btn-social" id="ob-google">${GOOGLE_G}<span>Continue with Google</span></button>
          <div class="ob-or"><span>or</span></div>
          <input class="ob-input" id="ob-email" type="email" placeholder="Email (a parent's is fine)" value="${esc(d.email || "")}" />
          <input class="ob-input" id="ob-pass" type="password" placeholder="Password (6+ characters)" />
          <div class="ob-err" id="ob-err"></div>
          <button class="ob-link" id="ob-skip">Skip for now</button>
          <div class="ob-demo">Demo only: no real account is created and nothing is sent anywhere.</div>
        </div>`, { next: "Create account" });
      const btn = $("#ob-next", ob.el);
      ob.el.querySelectorAll(".ob-input").forEach((i) => (i.oninput = () => ($("#ob-err", ob.el).textContent = "")));
      btn.onclick = () => {
        const email = $("#ob-email", ob.el).value.trim(), pass = $("#ob-pass", ob.el).value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#ob-err", ob.el).textContent = "Please enter a valid email."; return; }
        if (pass.length < 6) { $("#ob-err", ob.el).textContent = "Password needs at least 6 characters."; return; }
        d.email = email; d.provider = "email";
        fakeLoading(btn, "Creating your account…", 1100, () => obGo("done"));
      };
      $("#ob-google", ob.el).onclick = () => { d.email = "learner@gmail.com"; d.provider = "google"; fakeLoading($("#ob-google", ob.el), "Connecting…", 1000, () => obGo("done")); };
      $("#ob-skip", ob.el).onclick = () => { d.email = ""; d.provider = "guest"; obGo("done"); };
      return;
    }
    if (step === "done") {
      const favs = d.topics.slice(0, 3).map((t) => (t === "Inventions & Technology" ? "Inventions" : t === "Earth & Geography" ? "Geography" : t)).join(", ");
      obFrame(`You're all set, <b>${esc(d.name)}</b>! Let's start learning!`,
        `<div class="ob-summary">
          <div class="ob-sum"><span>🎯</span><div><b>${d.goal} facts a day</b><small>Your daily goal</small></div></div>
          <div class="ob-sum"><span>❤️</span><div><b>${esc(favs)}${d.topics.length > 3 ? " + more" : ""}</b><small>Your favourite topics</small></div></div>
          <div class="ob-sum"><span>⏰</span><div><b>${d.reminder ? esc(d.reminder) : "No reminders"}</b><small>Daily reminder</small></div></div>
        </div>`, { next: "Start learning", mascotState: "cheer" });
      $(".ob-back", ob.el).style.visibility = "hidden";
      confetti();
      $("#ob-next", ob.el).onclick = finishOnboarding;
      return;
    }
    if (step === "login") {
      ob.el.innerHTML = `
        <div class="ob-screen">
          <div class="ob-top"><button class="icon-btn ob-back" aria-label="Back">←</button><div style="flex:1"></div></div>
          <div class="ob-login-head"><div class="ob-lm"></div><h2>Welcome back!</h2><p class="muted">Log in to continue learning</p></div>
          <div class="ob-auth">
            <input class="ob-input" id="lg-email" type="email" placeholder="Email" value="${esc((S.account && S.account.email) || "")}" />
            <input class="ob-input" id="lg-pass" type="password" placeholder="Password" />
            <div class="ob-err" id="lg-err"></div>
            <button class="btn btn-primary btn-block" id="lg-go">Log in</button>
            <button class="ob-link" id="lg-forgot">Forgot password?</button>
            <div class="ob-or"><span>or</span></div>
            <button class="btn-social" id="lg-google">${GOOGLE_G}<span>Continue with Google</span></button>
            <button class="ob-link" id="lg-new">New to Knowky? <b>Get started</b></button>
            <div class="ob-demo">Demo only: any email and password will work.</div>
          </div>
        </div>`;
      $(".ob-lm", ob.el).appendChild(mascotEl(120, "bob"));
      $(".ob-back", ob.el).onclick = () => obGo("welcome");
      const go = $("#lg-go", ob.el);
      ob.el.querySelectorAll(".ob-input").forEach((i) => (i.oninput = () => ($("#lg-err", ob.el).textContent = "")));
      go.onclick = () => {
        const email = $("#lg-email", ob.el).value.trim(), pass = $("#lg-pass", ob.el).value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#lg-err", ob.el).textContent = "Please enter a valid email."; return; }
        if (!pass) { $("#lg-err", ob.el).textContent = "Please enter your password."; return; }
        fakeLoading(go, "Logging in…", 1000, () => finishLogin(email, "email"));
      };
      $("#lg-google", ob.el).onclick = () => fakeLoading($("#lg-google", ob.el), "Connecting…", 1000, () => finishLogin("learner@gmail.com", "google"));
      $("#lg-forgot", ob.el).onclick = () => toast("Demo: a reset link would be sent to your email");
      $("#lg-new", ob.el).onclick = () => obGo("name");
      return;
    }
  }

  function finishOnboarding() {
    const d = ob.data;
    S.name = d.name || "Explorer"; S.avatar = d.avatar || S.avatar; S.age = d.age; S.topics = d.topics; S.goal = d.goal || 10;
    S.reminder = d.reminder; S.account = d.email ? { email: d.email, provider: d.provider } : { email: "", provider: "guest" };
    S.onboarded = true; S.loggedIn = true;
    persist();
    hideOnboarding();
    afterLogin();
  }
  function finishLogin(email, provider) {
    S.account = { email, provider }; S.loggedIn = true;
    if (!S.onboarded) { S.onboarded = true; if (S.name === "Explorer") S.name = email.split("@")[0].slice(0, 16); }
    persist();
    hideOnboarding();
    afterLogin();
    toast(`Welcome back, ${S.name}!`);
  }
  function afterLogin() {
    updateHeader();
    setTimeout(showLbAward, 800);
    switchTab("facts");
    mainDeck.reset();
  }
  $("#logout-btn").onclick = () => showModal({ emoji: "👋", title: "Log out?", text: "Your progress stays saved on this phone.",
    actions: [{ label: "Stay", primary: true }, { label: "Log out", onClick: () => { S.loggedIn = false; persist(); ob.data = null; showOnboarding("login"); } }] });

  // ================================================================ SETTINGS: dark theme, sounds, vibration
  function applyTheme() {
    const dark = !!S.settings.dark;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#0E1726" : "#E8F6FF";
    try {
      if (isNative() && window.capacitorExports && window.capacitorExports.SystemBars) window.capacitorExports.SystemBars.setStyle({ style: dark ? "DARK" : "LIGHT" });
    } catch (e) { /* not available */ }
  }
  [["#set-dark", "dark"], ["#set-sound", "sound"], ["#set-haptics", "haptics"]].forEach(([sel, key]) => {
    const box = $(sel);
    box.checked = !!S.settings[key];
    box.onchange = () => {
      S.settings[key] = box.checked; persist();
      if (key === "dark") applyTheme();
      if (key === "sound" && box.checked) sfx("pop");
      if (key === "haptics" && box.checked) haptic("medium");
    };
  });

  // sounds are made on the fly (no audio files needed)
  let audioCtx = null;
  function tone(freq, start, dur, type = "sine", vol = 0.18, slideTo = null) {
    const t0 = audioCtx.currentTime + start;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function sfx(name) {
    if (!S.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      if (name === "tap") tone(660, 0, 0.05, "triangle", 0.06);
      else if (name === "pop") { tone(880, 0, 0.09, "triangle", 0.16); tone(1320, 0.07, 0.14, "triangle", 0.14); }
      else if (name === "buzz") tone(190, 0, 0.24, "sawtooth", 0.06, 130);
      else if (name === "cheer") [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.24, "triangle", 0.14));
      else if (name === "coin") { tone(988, 0, 0.08, "square", 0.05); tone(1319, 0.07, 0.2, "square", 0.05); }
      else if (name === "freeze") [1568, 1319, 1047].forEach((f, i) => tone(f, i * 0.07, 0.18, "sine", 0.1));
    } catch (e) { /* audio not available */ }
  }
  function haptic(kind) {
    if (!S.settings.haptics) return;
    try {
      const H = window.capacitorHaptics && window.capacitorHaptics.Haptics;
      if (isNative() && H) {
        if (kind === "success" || kind === "error" || kind === "warning") H.notification({ type: kind.toUpperCase() });
        else H.impact({ style: kind === "heavy" ? "HEAVY" : kind === "medium" ? "MEDIUM" : "LIGHT" });
      } else if (navigator.vibrate) navigator.vibrate(kind === "error" ? [40, 40, 40] : kind === "success" ? [20, 30, 20] : 12);
    } catch (e) { /* no vibration */ }
  }
  document.addEventListener("click", (e) => { if (e.target.closest(".btn, .chip, .tab, .topic-btn, .room-btn, .mode-card")) sfx("tap"); }, true);

  // ================================================================ STREAK FREEZE (buy with trophies, used automatically)
  const FREEZE_PRICE = 30, MAX_FREEZES = 2;
  function buyFreeze() {
    if (S.freezes >= MAX_FREEZES) { toast(`You already have ${MAX_FREEZES} freezes, the most you can hold`); return; }
    if (S.trophies < FREEZE_PRICE) {
      showModal({ emoji: "🏆", title: "Not enough trophies", text: `A streak freeze costs ${FREEZE_PRICE} trophies. You have ${S.trophies}. Play Quizzy to win more!`, actions: [{ label: "OK", primary: true }] });
      return;
    }
    showModal({ emoji: "❄️", title: "Buy a streak freeze?", text: `It costs ${FREEZE_PRICE} trophies. If you miss a day, it's used automatically and your streak stays safe.`,
      actions: [{ label: "Not now" }, { label: `Buy for ${FREEZE_PRICE}`, primary: true, onClick: () => {
        S.trophies -= FREEZE_PRICE; // spending doesn't change today's leaderboard score
        S.freezes += 1; persist(); updateHeader(); renderProfile();
        sfx("freeze"); haptic("success"); toast("❄️ Streak freeze ready!");
      } }] });
  }
  $("#buy-freeze").onclick = buyFreeze;
  // once a day: if yesterday (or a couple of days) were missed and there are enough freezes, use them
  function checkStreakFreeze() {
    const today = todayKey();
    if (S.freezeCheck === today) return;
    S.freezeCheck = today;
    const missed = [];
    const d = new Date(); d.setDate(d.getDate() - 1);
    while (!qualified(dayKey(d)) && missed.length <= S.freezes && missed.length < 30) { missed.push(dayKey(d)); d.setDate(d.getDate() - 1); }
    const hadStreak = qualified(dayKey(d));
    if (missed.length && hadStreak && missed.length <= S.freezes) {
      S.frozen = [...S.frozen, ...missed].slice(-40);
      S.freezes -= missed.length;
      setTimeout(() => {
        const show = () => {
          if (modalOpen() || ui.inMatch || !S.loggedIn) { setTimeout(show, 1500); return; }
          showModal({ emoji: "❄️", title: "Streak saved!", text: `You missed ${missed.length === 1 ? "a day" : `${missed.length} days`}, so ${missed.length === 1 ? "a streak freeze was" : "streak freezes were"} used. Your streak is safe!`, actions: [{ label: "Phew!", primary: true }] });
          sfx("freeze"); haptic("success");
        };
        show();
      }, 900);
    }
    persist();
  }

  // ================================================================ QUIZ ROOMS (share a code, everyone gets the same 20 questions)
  // Code: 5 characters of random seed + 1 character for the topic (0 = random mix, 1-C = the 12 topics),
  // then optionally -NAME (the topic the creator typed) and -SCORE (added when someone shares their score).
  // Everything needed is inside the code, so it works between phones without a server.
  function makeRoomCode(room, score) {
    const base = room.seed.toString(36).toUpperCase().padStart(5, "0") + (room.topicIdx).toString(36).toUpperCase();
    return base + (room.custom ? "-" + room.custom : "") + (score != null ? "-" + score : "");
  }
  function parseRoomCode(raw) {
    const c = String(raw || "").toUpperCase().replace(/\s+/g, "").replace(/[–—_]/g, "-");
    const m = c.match(/^([0-9A-Z]{5})([0-9A-C])(?:-([A-Z]{2,12}))?(?:-(\d{1,2}))?$/);
    if (!m) return null;
    const topicIdx = parseInt(m[2], 36);
    if (topicIdx > TOPICS.length) return null;
    const score = m[4] != null ? Number(m[4]) : null;
    if (score != null && score > QUESTIONS_PER_GAME) return null;
    return { seed: parseInt(m[1], 36), topicIdx, custom: m[3] || null, score };
  }
  const roomTopic = (room) => (room.topicIdx ? TOPICS[room.topicIdx - 1].name : null);
  const roomLabel = (room) => (room.custom ? titleCase(room.custom.toLowerCase()) : roomTopic(room) || "Random mix");

  function roomShell(title, inner) {
    const ov = $("#overlay");
    ov.innerHTML = "";
    const v = el(`
      <div class="setup" style="display:flex;flex-direction:column;height:100%">
        <div class="ov-top"><button class="icon-btn" id="room-close" aria-label="Close">✕</button><span class="info-pill">${esc(title)}</span><span style="width:42px"></span></div>
        <div class="room-scroll">${inner}</div>
      </div>`);
    ov.appendChild(v);
    $("#room-close", v).onclick = closeOverlay;
    ov.classList.remove("hidden");
    ui.inMatch = true;
    return v;
  }

  function openRoomCreate() {
    let pickTopic = null; // null = random
    const v = roomShell("Create a room", `
      <h2>Pick a topic</h2>
      <div class="muted">Choose Random, one of the topics, or type your own.</div>
      <div class="topic-grid" id="room-topics"></div>
      <div class="room-or">or type a topic</div>
      <input class="room-input" id="room-custom" maxlength="24" placeholder="e.g. Volcanoes, Planets, Sharks" autocomplete="off" />
      <div class="room-err" id="room-err"></div>
      <button class="btn btn-primary btn-block" id="room-make">Create room</button>`);
    const grid = $("#room-topics", v), input = $("#room-custom", v), err = $("#room-err", v);
    const draw = () => {
      grid.innerHTML = "";
      [null, ...TOPICS.map((t) => t.name)].forEach((name) => {
        const b = el(`<button class="topic-btn ${!input.value.trim() && pickTopic === name ? "sel" : ""}"><span>${esc(name || "Random")}</span></button>`);
        b.prepend(topicThumb(name));
        b.onclick = () => { pickTopic = name; input.value = ""; err.textContent = ""; draw(); };
        grid.appendChild(b);
      });
    };
    draw();
    input.oninput = () => { err.textContent = ""; draw(); };
    $("#room-make", v).onclick = () => {
      const text = input.value.trim();
      const room = { seed: Math.floor(Math.random() * 36 ** 5), topicIdx: 0, custom: null, score: null };
      if (text) {
        const t = matchTopic(text);
        if (!t) {
          err.innerHTML = `Knowky doesn't have questions about “${esc(text)}” yet. Pick one of these:<br>`;
          TOPICS.forEach((tp) => {
            const c = el(`<button type="button" class="chip">${esc(tp.name)}</button>`);
            c.onclick = () => { input.value = ""; pickTopic = tp.name; err.textContent = ""; draw(); };
            err.appendChild(c);
          });
          haptic("error");
          return;
        }
        room.topicIdx = TOPICS.indexOf(t) + 1;
        const word = text.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12);
        if (word.length >= 2 && word !== t.name.toUpperCase().replace(/[^A-Z]/g, "")) room.custom = word;
      } else if (pickTopic) room.topicIdx = TOPICS.findIndex((t) => t.name === pickTopic) + 1;
      showRoom(room, true);
    };
  }

  function openRoomJoin(prefill = "") {
    const v = roomShell("Join a room", `
      <h2>Enter the room code</h2>
      <div class="muted">Ask your friend for the code they got when they created the room.</div>
      <div style="height:14px"></div>
      <input class="room-input code" id="room-code-in" maxlength="24" placeholder="e.g. 7KQ2X3" autocomplete="off" autocapitalize="characters" value="${esc(prefill)}" />
      <div class="room-err" id="room-err"></div>
      <button class="btn btn-primary btn-block" id="room-join-go">Join room</button>`);
    const input = $("#room-code-in", v);
    setTimeout(() => input.focus(), 150);
    const go = () => {
      const room = parseRoomCode(input.value);
      if (!room) { $("#room-err", v).textContent = "Hmm, that code doesn't look right. Check it and try again."; haptic("error"); return; }
      showRoom(room, false);
    };
    $("#room-join-go", v).onclick = go;
    input.onkeydown = (e) => { if (e.key === "Enter") go(); };
  }

  function shareText(text, copied) {
    (async () => {
      try {
        if (isNative() && window.capacitorShare) await window.capacitorShare.Share.share({ title: "Knowky", text, dialogTitle: "Share with a friend" });
        else if (navigator.share) await navigator.share({ title: "Knowky", text });
        else if (navigator.clipboard) { await navigator.clipboard.writeText(text); toast(copied); }
        else toast("Sharing isn't available here");
      } catch (e) { /* user closed the share sheet */ }
    })();
  }
  function roomInvite(room, score) {
    const code = makeRoomCode(room, score);
    return score != null
      ? `I scored ${score}/${QUESTIONS_PER_GAME} in my Knowky quiz room on ${roomLabel(room)}! Can you beat me?\n\nOpen Knowky → Quizzy → Join a room and type this code:\n${code}`
      : `Join my Knowky quiz room on ${roomLabel(room)}! 20 questions, 60 seconds.\n\nOpen Knowky → Quizzy → Join a room and type this code:\n${code}`;
  }

  function showRoom(room, isHost) {
    const code = makeRoomCode(room, room.score);
    const v = roomShell(isHost ? "Your room" : "Quiz room", `
      <div class="ov-center" style="padding-top:4px">
        <div id="room-mascot"></div>
        <div class="room-card">
          <small>Room code</small>
          <div class="room-code ${code.length > 8 ? "long" : ""}">${esc(code).replace(/-/g, "-<wbr>")}</div>
          <div class="room-topic">${esc(roomLabel(room))}${room.custom && roomTopic(room) ? ` <span class="muted small">(${esc(roomTopic(room))} questions)</span>` : ""}</div>
          ${room.score != null ? `<div class="room-beat">🏆 Your friend scored ${room.score}. Can you beat it?</div>` : ""}
        </div>
        <div class="room-actions">
          ${isHost ? `<button class="btn btn-ghost btn-block" id="room-share">Share code with friends</button>` : ""}
          <button class="btn btn-primary btn-block" id="room-start">Start quiz</button>
        </div>
        <div class="room-help">${isHost
          ? "Your friends open Knowky → Quizzy → Join a room and type this code. Everyone gets the same 20 questions, so you can compare scores."
          : "You'll get the same 20 questions as everyone in this room. 60 seconds, go!"}</div>
      </div>`);
    $("#room-mascot", v).appendChild(mascotEl(96, "bob"));
    if (isHost) $("#room-share", v).onclick = () => shareText(roomInvite(room, null), "Invite copied. Paste it to your friends!");
    $("#room-start", v).onclick = () => startMatch({ mode: "room", topic: roomTopic(room), label: roomLabel(room), seed: room.seed, room });
  }
  $("#btn-room-create").onclick = openRoomCreate;
  $("#btn-room-join").onclick = () => openRoomJoin();

  // ================================================================ INIT
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    ensureLbDay(); updateHeader(); checkStreakFreeze();
    if (S.loggedIn) setTimeout(showLbAward, 600);
    if (ui.tab === "profile") renderProfile();
    if (ui.tab === "leader") renderLeaderboard();
  });
  for (let k = 0; k < 6; k++) ui.globalChallenges.push(makeGlobalChallenge());
  setInterval(() => {
    if (ui.globalChallenges.length < 8) { ui.globalChallenges.unshift(makeGlobalChallenge()); if (ui.tab === "trivia" && !ui.inMatch) renderTrivia(); }
    ui.globalChallenges.forEach((c) => (c.mins += 1));
  }, 30000);
  applyTheme();
  renderHotTopics();
  updateHeader();
  ensureLbDay();
  checkStreakFreeze();
  if (!S.onboarded) showOnboarding("welcome");
  else if (!S.loggedIn) showOnboarding("login");
  else { requestAnimationFrame(() => mainDeck.render()); setTimeout(showLbAward, 800); }
})();
