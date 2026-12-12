/* Devotional session slides for Sai Rhythms published decks.
   Bhajan/prayer slides are rebuilt from the live Sai Rhythms list on every reload;
   slides added here are anchored to the slide they follow and survive reloads. */
(() => {
  'use strict';

  const CFG = window.BHAJAN_CONFIG || {};
  const RELAY = (CFG.relayUrl || '').trim();
  const LS = { state: 'bs.state.v1', deck: 'bs.deck.v1', pin: 'bs.pin.v1', zoom: 'bs.zoom.v1' };
  const SAI_ORIGIN = 'https://sairhythms.sathyasai.org';

  const DEFAULT_SETTINGS = {
    saiUrl: CFG.defaultSaiRhythmsUrl || '',
    template: CFG.defaultTemplate || 'akhanda',
    videos: '',
    videoOn: 'lyrics',
    maxLines: 10,
    longText: 'scroll',   // 'scroll' within one slide, or 'split' across slides
    showMeaning: true,
    showSinger: true,
    titleSlide: true,
    logo1: 'images/center-logo.png',
    logo1Pos: 'top-left',
    logo2: 'images/sssio-100.png',
    logo2Pos: 'top-right',
    logoSize: 'medium',
    logoBacking: 'design',   // soft glass behind the logos: 'design' (as the design suggests), 'on', 'off'
    showClock: true,
    bannerOn: true,     // the title at the top of every slide (On screen tab): shown or not
    bannerAll: '',      // its text for every deck; a deck's own text (state.banner) takes its place
    nextMode: 'two',    // Next box: 'two' (Next + After that), 'one' (Next only), 'off'
    nextPos: 'words',   // Next box: 'words' (bottom corner under the bhajan words) or 'other' (the other bottom corner)
    layouts: {},        // per design: positions/sizes people dragged in "Arrange" mode
    videoSide: 'left',  // follows "Flip sides" (Settings → Bhajan layout): Swami's side for every slide
    videoWidth: 45,     // % of the slide width
    videoZoom: 130,     // %
    videoFocusX: 50,    // % across the video to centre on
    videoFocusY: 40,    // % down the video to centre on
    videoFeather: 35,   // % of the video area that fades into the slide
    photoFrames: {},    // Swami's photo in the bhajan layouts: photos framed by hand, { file: { z, x, y } }; the rest are automatic
    bhajanLayout: 'L1', // L1: Swami on one side, the words with their meaning under them on the other;
                        // L2: Swami in the middle, words on one side, meaning on the other;
                        // L3: Swami in a framed window above the meaning, words beside them (faded video behind)
    layoutFlip: false,  // mirror the layout: words on the other side (Swami's video/photo moves across too)
    windowFade: true,   // layout 3: a faded copy of the video (or photo) behind everything
    aarthiVideo: 'https://www.youtube.com/watch?v=NmNJ6hrbo-I',   // the Aarthi: a full-screen video slide added right after
                        // the "Om Jai Jagadeesha Hare" slide in every deck, whose words are then hidden (empty = keep the words)
    aarthiOn: true,
    aarthiSound: false, // play the Aarthi video with its sound (off: silent)
    saiGayatriVideo: 'https://www.youtube.com/watch?v=yFaQ2onJojw',   // Sai Gayatri: a full-screen video slide right after
                        // the Announcements slide, in place of the Silence slide that follows it (empty = keep the Silence slide)
    saiGayatriOn: true,
    saiGayatriSound: false,
  };

  let state = { settings: { ...DEFAULT_SETTINGS }, decks: {}, custom: [], hide: [], unhide: [], edits: {}, banner: '', ticker: { text: '', on: false, speed: 'slow' }, photo: { on: false, file: '', mode: 'same', seed: 1, pins: {} } };
  let loadError = '';
  let deck = null;          // { fetchedAt, raw }
  let model = null;         // normalized deck
  let seq = [];             // every entry incl. hidden (for the editor)
  let pages = [];           // what is presented
  let cur = 0;
  let template = null;
  let templates = [];
  let videoForced = true;   // V key toggles for the session
  let zoom = Number(lsGet(LS.zoom, 1)) || 1;   // text size, kept per laptop (projectors differ)
  let blackout = false;

  const $ = (s, r = document) => r.querySelector(s);
  const stage = $('#stage');
  const slideEl = $('#slide');
  const nextBox = $('#next-box');

  /* ---------------- utilities ---------------- */
  const decodeEl = document.createElement('textarea');
  function decode(s) { if (!s) return ''; decodeEl.innerHTML = String(s); return decodeEl.value; }
  function clean(s) {
    if (!s) return '';
    let t = decode(String(s)).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '');
    return decode(t).replace(/\u00a0/g, ' ').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();
  }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function uid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function absUrl(u) { if (!u) return ''; if (/^https?:\/\//i.test(u)) return u; if (u.startsWith('/')) return SAI_ORIGIN + u; return u; }
  function lsGet(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } }

  let toastTimer = null;
  function toast(msg, isError = false, ms = 5000) {
    const t = $('#toast');
    t.textContent = msg; t.className = isError ? 'error' : ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  /* ---------------- relay (Google Apps Script) ---------------- */
  async function relayGet(params) {
    const url = RELAY + (RELAY.includes('?') ? '&' : '?') + new URLSearchParams(params).toString();
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error('The relay answered ' + res.status + '.');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'The relay could not complete that.');
    return data;
  }
  async function relayPost(body) {
    const res = await fetch(RELAY, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
    if (!res.ok) throw new Error('The relay answered ' + res.status + '.');
    return res.json();
  }

  /* ---------------- state persistence ---------------- */
  async function loadState() {
    const local = lsGet(LS.state, null);
    if (local) mergeState(local);
    if (!RELAY) return;
    try {
      const data = await relayGet({ action: 'state' });
      if (data.state) { lastShared = JSON.stringify(data.state); mergeState(data.state); lsSet(LS.state, state); }
    } catch (e) {
      toast('Could not load the shared slide settings, so this laptop’s last copy is being used. ' + e.message, true, 8000);
    }
  }
  // Added slides, hidden slides and edits belong to one Sai Rhythms deck, so they're kept per deck link.
  // state.custom / hide / unhide / edits are the working copy for the deck currently selected.
  const deckKey = url => String(url || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
  function cleanTicker(t) {
    t = t && typeof t === 'object' ? t : {};
    return { text: typeof t.text === 'string' ? t.text : '', on: !!t.on, speed: ['slow', 'medium', 'fast'].includes(t.speed) ? t.speed : 'slow' };
  }
  const PHOTO_FILE = /^[\w.-]+\.(jpe?g|png|webp)$/i;
  function cleanPhoto(p) {
    p = p && typeof p === 'object' ? p : {};
    const pins = {};
    if (p.pins && typeof p.pins === 'object') for (const [k, v] of Object.entries(p.pins)) if (typeof v === 'string' && PHOTO_FILE.test(v)) pins[k] = v;
    return {
      on: !!p.on,
      file: typeof p.file === 'string' && PHOTO_FILE.test(p.file) ? p.file : '',
      mode: p.mode === 'each' ? 'each' : 'same',          // same photo on every slide, or a different one per slide
      seed: Number.isFinite(+p.seed) ? +p.seed : 1,       // which shuffle of the photos "each" uses
      pins,                                               // photos chosen by hand for particular slides
    };
  }
  // One design for the whole deck, or designs for ranges of slides. A range is remembered by its
  // first and last slide (not their numbers), so it follows the bhajans when the order changes.
  function cleanDesignMap(m) {
    m = m && typeof m === 'object' ? m : {};
    const ranges = (Array.isArray(m.ranges) ? m.ranges : [])
      .filter(r => r && typeof r.from === 'string' && typeof r.to === 'string' && typeof r.id === 'string' && /^[a-z0-9-]+$/.test(r.id))
      .map(r => ({ from: r.from, to: r.to, id: r.id }));
    return { mode: m.mode === 'ranges' ? 'ranges' : 'whole', ranges };
  }
  function cleanDeckData(d) {
    d = d || {};
    return {
      custom: Array.isArray(d.custom) ? d.custom : [],
      hide: Array.isArray(d.hide) ? d.hide : [],
      unhide: Array.isArray(d.unhide) ? d.unhide : [],
      edits: d.edits && typeof d.edits === 'object' ? d.edits : {},
      banner: typeof d.banner === 'string' ? d.banner : '',
      ticker: cleanTicker(d.ticker),
      cover: typeof d.cover === 'string' ? d.cover : '',
      photo: cleanPhoto(d.photo),
      designMap: cleanDesignMap(d.designMap),
    };
  }
  function mergeState(s) {
    const settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
    if (!['L1', 'L2', 'L3'].includes(settings.bhajanLayout)) settings.bhajanLayout = 'L1';   // older layouts: the first one
    if (!s.settings || !('layoutFlip' in s.settings)) settings.layoutFlip = settings.videoSide === 'right';   // keep an old "video on the right"
    settings.videoSide = settings.layoutFlip ? 'right' : 'left';
    const decks = s.decks && typeof s.decks === 'object' ? s.decks : {};
    // older saves kept one set of changes for everything: attach them to the deck that was in use
    if (!s.decks && (s.custom || s.hide || s.unhide || s.edits)) decks[deckKey(settings.saiUrl)] = cleanDeckData(s);
    state = { settings, decks, ...cleanDeckData(decks[deckKey(settings.saiUrl)]) };
  }
  function stashDeckData() {
    state.decks[deckKey(state.settings.saiUrl)] = { custom: state.custom, hide: state.hide, unhide: state.unhide, edits: state.edits, banner: state.banner, ticker: state.ticker, cover: state.cover, photo: state.photo, designMap: state.designMap };
  }
  function switchDeck(newUrl) {
    stashDeckData();
    state.settings.saiUrl = newUrl;
    Object.assign(state, cleanDeckData(state.decks[deckKey(newUrl)]));
  }

  let saveTimer = null;
  let lastSaveNote = '';
  let lastShared = '';   // the shared state as last saved or loaded, to spot changes made elsewhere
  function pruneOld() {
    const now = model && Date.parse(model.date);
    if (!now) return;
    const old = d => d && Date.parse(d) && Date.parse(d) < now;
    state.custom = state.custom.filter(c => !old(c.onlyDate));
    for (const k of Object.keys(state.edits)) if (old(state.edits[k].onlyDate)) delete state.edits[k];
  }
  // Saves never pop up anything on the projected slides: the PIN is entered on the control page.
  function saveState() {
    pruneOld();
    stashDeckData();
    lsSet(LS.state, state);
    if (!RELAY) return;
    clearTimeout(saveTimer);
    lastLocalSave = Date.now();
    saveTimer = setTimeout(() => { saveTimer = null; pushState(); }, 600);
  }
  async function pushState() {
    const pin = lsGet(LS.pin, '');
    if (!pin) { lastSaveNote = 'Saved on this laptop only. Enter the PIN here to share with other laptops.'; broadcastStatus(); return; }
    try {
      const r = await relayPost({ action: 'saveState', pin, state });
      if (r.ok) { lastSaveNote = 'Saved for every laptop.'; lastShared = JSON.stringify(state); broadcastStatus(); return; }
      if (r.error === 'wrong-pin') { lsSet(LS.pin, ''); lastSaveNote = 'Not shared: the PIN didn’t match. Saved on this laptop only.'; broadcastStatus(); return; }
      throw new Error(r.error || 'unknown error');
    } catch (e) {
      lastSaveNote = 'Not shared: ' + e.message + ' Saved on this laptop only.'; broadcastStatus();
    }
  }

  /* ---------------- loading the deck ---------------- */
  async function loadDeck(manual = false) {
    const url = state.settings.saiUrl;
    try {
      let raw, fetchedAt;
      if (RELAY) {
        if (!url) throw new Error('No Sai Rhythms link is set. Add it in Settings.');
        const data = await relayGet({ action: 'deck', url });
        raw = data.deck; fetchedAt = data.fetchedAt;
      } else {
        const res = await fetch('data/sample-deck.json', { cache: 'no-store' });
        raw = await res.json(); fetchedAt = new Date().toISOString();
      }
      deck = { raw, fetchedAt, url }; loadError = '';
      lsSet(LS.deck, deck);
      const m = normalize(raw);
      const songs = m.items.filter(i => i.isSong && !i.hiddenSR).length;
      const prefix = RELAY ? 'Updated from Sai Rhythms' : 'Preview mode: showing the saved 14 Nov list';
      if (manual || !RELAY) toast(`${prefix}. ${songs} bhajan${songs === 1 ? '' : 's'} for ${m.date || 'this session'}.`);
      return true;
    } catch (e) {
      const cached = lsGet(LS.deck, null);
      const sameDeck = d => d && deckKey(d.url) === deckKey(url);
      if (sameDeck(deck)) { toast('Couldn’t reload: ' + e.message + ' Still showing the list loaded earlier.', true, 12000); return false; }
      if (sameDeck(cached)) { deck = cached; toast('Couldn’t reach Sai Rhythms (' + e.message + '). Showing the last copy of this list this laptop loaded.', true, 12000); return true; }
      deck = null; loadError = e.message;
      toast('Couldn’t load that deck: ' + e.message, true, 15000);
      return true;
    }
  }

  function pickPitch(e) {
    for (const k of ['pitch', 'singer_pitch', 'scale', 'shruti', 'shruthi']) if (e[k]) return clean(e[k]);
    for (const k of Object.keys(e)) if (/pitch/i.test(k) && typeof e[k] === 'string' && e[k].trim()) return clean(e[k]);
    return '';
  }

  function sanitizeHtml(html, entry) {
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const root = doc.body.firstElementChild;
    root.querySelectorAll('script,style,meta,link,iframe,object,embed,form,input,button,select,textarea,svg').forEach(n => n.remove());
    root.querySelectorAll('*').forEach(n => {
      for (const a of [...n.attributes]) {
        const nm = a.name.toLowerCase();
        if (nm === 'src' && n.tagName === 'IMG') continue;
        if (nm === 'colspan' || nm === 'rowspan') continue;
        n.removeAttribute(a.name);
      }
      if (n.tagName === 'IMG') {
        let src = n.getAttribute('src') || '';
        if (entry[src]) src = entry[src];
        src = absUrl(src);
        if (!/^https?:\/\//i.test(src)) n.remove(); else n.setAttribute('src', src);
      }
    });
    return root.innerHTML.replace(/(<br\s*\/?>\s*){3,}/gi, '<br><br>');
  }

  function normalize(raw) {
    const keys = Object.keys(raw || {}).filter(k => /^\d+$/.test(k)).sort((a, b) => a - b);
    let meta = {}; const entries = [];
    for (const k of keys) {
      const e = raw[k];
      if (!e || typeof e !== 'object') continue;
      if (e.title === 'slideshow_settings') meta = e; else entries.push(e);
    }
    const slots = (meta.timeslots || []).map(t => ({ name: t[0], type: t[1] }));
    const ordered = entries; // Sai Rhythms already lists entries in presentation order
    const occ = {};
    const items = ordered.map(e => {
      const slot = e.slot || '';
      const title = clean(e.title) || 'Untitled';
      const base = slot + '|' + title;
      occ[base] = (occ[base] || 0) + 1;
      const slotDef = slots.find(s => s.name === slot);
      let lyrics = clean(e.lyrics);
      if (lyrics.toLowerCase() === title.toLowerCase()) lyrics = '';
      let meaning = clean(e.meaning);
      if (meaning.toLowerCase() === title.toLowerCase() || (lyrics && meaning.toLowerCase() === lyrics.toLowerCase())) meaning = '';
      return {
        key: base + '|' + occ[base], slot, title,
        isSong: slotDef ? slotDef.type === 's' : !!e.singername,
        singer: clean(e.singername), pitch: pickPitch(e),
        lyrics, meaning,
        html: e.editable_content ? sanitizeHtml(e.editable_content, e) : '',
        hiddenSR: e.hidden_slide === 'y' || e.hidden_slide === true,
      };
    });
    return { name: clean(meta.song_list_name), date: clean(meta.deck_for_date), slots, items };
  }

  /* ---------------- building the slide sequence ---------------- */
  function build() {
    model = deck ? normalize(deck.raw) : { name: '', date: '', slots: [], items: [] };
    const s = state.settings;
    const gen = [];
    if (s.titleSlide && model.items.length) gen.push({ key: '__title__', slot: '', title: model.name || 'Devotional session', kind: 'title', date: model.date, sub: model.date });
    gen.push(...model.items);
    gen.forEach(applyEdit);

    const byAnchor = {};
    for (const c of activeCustom()) (byAnchor[c.after] = byAnchor[c.after] || []).push(c);
    const keys = new Set(gen.map(g => g.key));
    const orphans = activeCustom().filter(c => c.after !== '__start__' && !keys.has(c.after));

    autoPlan = planAutoVideos(gen);
    seq = [];
    (byAnchor.__start__ || []).forEach(c => seq.push({ custom: c }));
    gen.forEach((it, idx) => {
      seq.push({ item: it });
      (autoPlan.after[it.key] || []).forEach(c => seq.push({ custom: c, aarthi: true }));   // videos in every deck
      (byAnchor[it.key] || []).forEach(c => seq.push({ custom: c }));
      const nextSlot = gen[idx + 1] ? gen[idx + 1].slot : null;
      if (nextSlot !== it.slot) orphans.filter(c => c.slot === it.slot).forEach(c => seq.push({ custom: c, orphan: true }));
    });
    orphans.filter(c => !gen.some(g => g.slot === c.slot)).forEach(c => seq.push({ custom: c, orphan: true }));

    for (const en of seq) {
      if (en.item) {
        const k = en.item.key;
        en.hidden = state.hide.includes(k) || (autoHidden(en.item) && !state.unhide.includes(k));
      } else en.hidden = en.aarthi ? state.hide.includes(entryKeyOf(en)) : !!en.custom.hidden;
    }

    // background rotation per role
    const roleCount = {};
    const visible = seq.filter(en => !en.hidden);
    keyIndex = {};
    visible.forEach((en, vi) => { keyIndex[entryKeyOf(en)] = vi; });
    pages = [];
    visible.forEach((en, vi) => {
      const kinds = pageKinds(en);
      const role = kinds.role;
      roleCount[role] = (roleCount[role] || 0);
      const bgIndex = roleCount[role]++;
      // "Next" looks ahead to the next real (Sai Rhythms) item, skipping added slides
      // the next two real (Sai Rhythms) items, skipping added slides
      const ahead = [];
      for (let j = vi + 1; j < visible.length && ahead.length < 2; j++) { if (visible[j].item && visible[j].item.key !== '__title__') ahead.push(visible[j].item); }
      const [next = null, next2 = null] = ahead;
      kinds.pages.forEach((p, pi) => pages.push({ en, ...p, role, bgIndex, vi, pageNo: pi + 1, pageCount: kinds.pages.length, next, next2 }));
    });
    if (cur >= pages.length) cur = Math.max(0, pages.length - 1);
  }

  // Videos in every deck (Settings → Videos in every deck): the Aarthi right after "Om Jai Jagadeesha Hare", and
  // Sai Gayatri right after the Announcements slide, in place of the Silence slide that follows it. The slide each
  // one stands in for is hidden; it can be shown again in the Edit tab.
  const AARTHI_TITLE = /\bja[iy]a?\s*jaga?d(?:ee|i|e)?e?sh/;   // Om Jai / Jaya / Jay Jagadeesha / Jagadisha / Jagdish Hare
  const plainTitle = t => String(t || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  function autoClip(urlKey, onKey) { const s = state.settings; return s[onKey] !== false && s[urlKey] ? (player.parse(s[urlKey])[0] || null) : null; }
  function aarthiClip() { return autoClip('aarthiVideo', 'aarthiOn'); }
  let autoPlan = { after: {}, hide: {} };
  function planAutoVideos(gen) {
    const plan = { after: {}, hide: {} }, s = state.settings;
    const add = (anchor, id, name, urlKey, soundKey, hides) => {
      (plan.after[anchor.key] = plan.after[anchor.key] || []).push({ id: 'auto-' + id + '-' + anchor.key, type: 'video', title: name, autoName: name,
        url: s[urlKey], sound: !!s[soundKey], after: anchor.key, slot: anchor.slot });
      if (hides) plan.hide[hides.key] = name;
    };
    if (autoClip('aarthiVideo', 'aarthiOn')) gen.forEach(it => { if (AARTHI_TITLE.test(plainTitle(it.title))) add(it, 'aarthi', 'Aarthi', 'aarthiVideo', 'aarthiSound', it); });
    if (autoClip('saiGayatriVideo', 'saiGayatriOn')) gen.forEach((it, i) => {
      if (!/^announcements?$/.test(plainTitle(it.title))) return;
      const nx = gen[i + 1];
      if (nx && /^silence\b/.test(plainTitle(nx.title))) add(nx, 'saigayatri', 'Sai Gayatri', 'saiGayatriVideo', 'saiGayatriSound', nx);
      else add(it, 'saigayatri', 'Sai Gayatri', 'saiGayatriVideo', 'saiGayatriSound', null);
    });
    return plan;
  }
  const autoHidden = it => it.hiddenSR || !!autoPlan.hide[it.key];   // hidden unless someone chose Show

  // A change made here applies if it was kept for every session, or if it was made for this session's date.
  function editApplies(e) { return e && (!e.onlyDate || e.onlyDate === (model && model.date)); }
  function activeCustom() { return state.custom.filter(c => !c.onlyDate || c.onlyDate === (model && model.date)); }
  const EDIT_FIELDS = ['title', 'sub', 'singer', 'pitch', 'lyrics', 'meaning', 'text'];
  function applyEdit(it) {
    const e = state.edits[it.key];
    it.orig = { title: it.title, sub: it.sub || '', singer: it.singer || '', pitch: it.pitch || '', lyrics: it.lyrics || '', meaning: it.meaning || '', text: it.html ? htmlToText(it.html) : '' };
    if (!editApplies(e)) { it.edited = false; return; }
    for (const f of EDIT_FIELDS) if (typeof e[f] === 'string') it[f] = e[f];
    if (typeof e.text === 'string') { it.html = ''; it.lyrics = e.text; }
    if (it.kind === 'title') it.date = it.sub;
    it.edited = true;
  }
  function htmlToText(html) {
    const d = document.createElement('div'); d.innerHTML = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n');
    d.querySelectorAll('td,th').forEach(c => c.append('   '));
    return (d.textContent || '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function effMaxLines() { return Math.max(3, Math.round(state.settings.maxLines / zoom)); }

  function splitLines(text, max) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length <= max) return [lines];
    const n = Math.ceil(lines.length / max), per = Math.ceil(lines.length / n), out = [];
    for (let i = 0; i < lines.length; i += per) out.push(lines.slice(i, i + per));
    return out;
  }
  function splitProse(text, maxChars = 650) {
    const sentences = text.replace(/\n+/g, ' \n ').match(/[^.!?\n]+[.!?]*["”’)]*\s*|\n/g) || [text];
    const out = []; let buf = '';
    for (const s of sentences) {
      if ((buf + s).length > maxChars && buf.trim()) { out.push(buf.trim()); buf = ''; }
      buf += s === '\n' ? '\n' : s;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }
  function isProse(text) {
    const lines = text.split('\n').filter(l => l.trim());
    const avg = lines.reduce((a, l) => a + l.length, 0) / (lines.length || 1);
    return lines.some(l => l.length > 180) || avg > 95;
  }

  const scrollMode = () => state.settings.longText !== 'split';
  function lyricParts(text) {
    if (scrollMode()) return [text.split('\n').map(l => l.trim()).filter(Boolean)];
    return splitLines(text, effMaxLines());
  }
  function proseParts(text) { return scrollMode() ? [text] : splitProse(text, 650 / zoom); }
  function pageKinds(en) {
    const s = state.settings;
    if (en.custom) {
      const c = en.custom;
      if (c.type === 'darshan') return { role: 'darshan', pages: [{ kind: 'darshan' }] };
      if (c.type === 'video') return { role: 'darshan', pages: [{ kind: 'fsvideo', clip: player.parse(c.url || '')[0] || null, sound: !!c.sound }] };
      if (c.type === 'image') return { role: 'info', pages: [{ kind: 'image' }] };
      const body = (c.body || '').trim();
      if (!body) return { role: 'card', pages: [{ kind: 'card' }] };
      if (isProse(body)) return { role: 'info', pages: proseParts(body).map(t => ({ kind: 'prose', text: t })) };
      return { role: 'lyrics', pages: lyricParts(body).map(l => ({ kind: 'lyrics', lines: l })) };
    }
    const it = en.item;
    if (it.kind === 'title') return { role: 'title', pages: [{ kind: 'title' }] };
    if (it.html) return { role: 'info', pages: [{ kind: 'html' }] };
    if (it.lyrics && isProse(it.lyrics)) return { role: 'info', pages: proseParts(it.lyrics).map(t => ({ kind: 'prose', text: t })) };
    if (it.lyrics) return { role: 'lyrics', pages: lyricParts(it.lyrics).map(l => ({ kind: 'lyrics', lines: l })) };
    return { role: 'card', pages: [{ kind: 'card' }] };
  }

  /* ---------------- templates ---------------- */
  async function loadTemplates() {
    try { templates = await (await fetch('templates/index.json', { cache: 'no-store' })).json(); }
    catch { templates = [{ id: 'akhanda', name: 'Akhanda' }]; }
    // designs uploaded without updating index.json: what this laptop found last time is used straight away,
    // and GitHub is asked again in the background (the slides don't wait for it)
    try { const c = JSON.parse(localStorage.getItem('bs.designs.v1') || 'null'); if (c && c.list) addDesigns(c.list); } catch { }
    discoverTemplates().then(() => broadcastStatus()).catch(() => { /* the list file alone still works */ });
  }
  function addDesigns(list) { const have = new Set(templates.map(t => t.id)); for (const t of list) if (!have.has(t.id)) templates.push(t); }
  // Design folders uploaded into /templates show up by themselves, even if index.json wasn't updated.
  // On a GitHub Pages site the folder can be listed through GitHub's public API (cached for an hour).
  async function discoverTemplates() {
    const host = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
    if (!host) return;
    const first = location.pathname.split('/').filter(Boolean)[0];
    const repo = first && !first.includes('.') ? first : `${host[1]}.github.io`;
    const cacheKey = 'bs.designs.v1';
    let found = null;
    try { const c = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (c && Date.now() - c.at < 3600e3) found = c.list; } catch { }
    if (!found) {
      const res = await fetch(`https://api.github.com/repos/${host[1]}/${repo}/contents/templates`);
      if (!res.ok) return;
      const entries = await res.json();
      // a design is either a folder (templates/<id>/template.json) or loose files (templates/<id>.design.json + <id>--*.jpg)
      const ids = [...entries.filter(f => f.type === 'dir').map(f => f.name),
                   ...entries.filter(f => f.type === 'file' && /^[a-z0-9-]+\.design\.json$/.test(f.name)).map(f => f.name.replace(/\.design\.json$/, ''))];
      const known = new Set(templates.map(t => t.id));
      found = [];
      for (const id of [...new Set(ids)]) {
        if (known.has(id)) continue;
        const t = await fetchDesign(id);
        if (t) found.push({ id, name: t.name || id });
      }
      try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), list: found })); } catch { }
    }
    addDesigns(found);
  }
  // Reads a design in either layout; remembers where its pictures are.
  async function fetchDesign(id) {
    const tries = [[`templates/${id}.design.json`, 'templates/'], [`templates/${id}/template.json`, `templates/${id}/`]];
    for (const [url, base] of tries) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const t = await res.json(); t.base = base; return t;
      } catch { }
    }
    return null;
  }
  // Several designs can be in use at once (a different design per section or per slide),
  // so each one is loaded once and kept.
  const designCache = {};
  const fontLinks = new Set();
  async function ensureDesign(id) {
    const tid = templates.some(t => t.id === id) ? id : (templates[0] && templates[0].id) || 'akhanda';
    if (designCache[tid]) return designCache[tid];
    let t = await fetchDesign(tid);
    if (t) t.id = tid;
    else { t = { id: tid, base: '', backgrounds: {}, broken: true }; toast(`The design “${tid}” could not be loaded, so plain colours are used.`, true); }
    if (t.fonts && !fontLinks.has(t.fonts)) {
      fontLinks.add(t.fonts);
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = t.fonts; document.head.appendChild(l);
    }
    Object.values(t.backgrounds || {}).flat().forEach(b => { if (b.src) { const i = new Image(); i.src = (t.base || `templates/${tid}/`) + b.src; } });
    return (designCache[tid] = t);
  }
  function useDesign(t) {
    if (!t || t === template) return;
    template = t;
    stage.style.setProperty('--title-font', t.titleFont || "Georgia, serif");
    stage.style.setProperty('--body-font', t.bodyFont || "'Segoe UI', Arial, sans-serif");
    currentTone = ''; setTone(t.defaultTone || 'light');
    if ($('#logos')) renderLogos();   // the design may ask for a backing behind the logos
  }
  async function applyTemplate(id) {
    useDesign(await ensureDesign(id));
    await loadMappedDesigns();
  }
  // which design a slide uses: in range mode the last range that covers it, else the main design
  let keyIndex = {};   // slide key → position among the visible slides (rebuilt with the slides)
  function rangeSpan(r) {
    const a = keyIndex[r.from], b = keyIndex[r.to];
    if (a === undefined || b === undefined) return null;   // one end is no longer in the list
    return [Math.min(a, b), Math.max(a, b)];
  }
  function designIdFor(p) {
    const m = state.designMap || {};
    if (!p || m.mode !== 'ranges') return state.settings.template;
    let id = state.settings.template;
    for (const r of m.ranges || []) { const s = rangeSpan(r); if (s && p.vi >= s[0] && p.vi <= s[1]) id = r.id; }
    return id;
  }
  async function loadMappedDesigns() {
    const m = state.designMap || {};
    const ids = new Set((m.ranges || []).map(r => r.id));
    await Promise.all([...ids].map(id => ensureDesign(id)));
  }
  async function setDesignRanges(m) {
    const dm = cleanDesignMap({ ...state.designMap, ...('mode' in m ? { mode: m.mode } : {}), ...(Array.isArray(m.ranges) ? { ranges: m.ranges } : {}) });
    state.designMap = dm;
    await loadMappedDesigns();
    afterEditNoSave(); saveState(true);
  }
  /* Colours: a design gives one palette, and optionally a second ("dark") palette for backgrounds
     marked "tone": "dark" (light text on dark glass). Designs whose backgrounds are all dark just
     give dark colours as their main palette. */
  const PALETTE_DEFAULTS = {
    ink: '#13284A', soft: '#3A5274', accent: '#A87F2F', panel: 'rgba(255, 255, 255, 0.62)', titleInk: '#FFFFFF',
    box: 'rgba(255, 255, 255, 0.82)', strip: 'rgba(19, 40, 74, 0.9)', stripInk: '#FFFFFF', rule: 'rgba(19, 40, 74, 0.16)',
  };
  const CSS_NAME = { ink: '--ink', soft: '--soft', accent: '--accent', panel: '--panel', titleInk: '--title-ink', box: '--box', strip: '--strip', stripInk: '--strip-ink', rule: '--rule' };
  let currentTone = '';
  function setTone(tone) {
    if (!template || tone === currentTone) return;
    currentTone = tone;
    const pal = { ...PALETTE_DEFAULTS, ...pick(template), ...(tone === 'dark' && template.dark ? template.dark : {}) };
    for (const [k, css] of Object.entries(CSS_NAME)) stage.style.setProperty(css, pal[k]);
    stage.classList.toggle('tone-dark', tone === 'dark' || (!template.dark && template.defaultTone === 'dark'));
  }
  function pick(t) { const o = {}; for (const k of Object.keys(CSS_NAME)) if (t[k]) o[k] = t[k]; return o; }
  function bgFor(role, index) {
    const B = (template && template.backgrounds) || {};
    const list = B[role] || B.lyrics || B.card || [];
    if (!list.length) return { css: 'linear-gradient(180deg,#E6F0FA,#FFFFFF)' };
    return list[index % list.length];
  }
  let bgFlip = false, lastBg = '';
  function setBackground(bg) {
    const css = bg.src ? `url("${template.base || `templates/${template.id}/`}${bg.src}")` : (bg.css || '#DCE9F6');
    if (css === lastBg) return;
    lastBg = css;
    const a = $('#bg-a'), b = $('#bg-b');
    const show = bgFlip ? a : b, hide = bgFlip ? b : a;
    show.style.background = css; show.style.backgroundSize = 'cover'; show.style.backgroundPosition = 'center';
    show.classList.add('on'); hide.classList.remove('on');
    bgFlip = !bgFlip;
  }

  /* ---------------- rendering ---------------- */
  function videoWanted(p) {
    if (!player.clips.length || !videoForced || p.kind === 'fsvideo') return false;
    if (p.kind === 'darshan') return true;
    const on = state.settings.videoOn;
    if (on === 'off') return false;
    if (p.en.custom) return p.en.custom.video !== false && (p.kind === 'lyrics' || p.kind === 'card' || p.kind === 'image' || on === 'all');
    if (on === 'all') return p.kind !== 'title';
    if (p.kind !== 'lyrics') return false;
    return on === 'lyrics' || (on === 'songs' && p.en.item.isSong);
  }

  /* ---------------- open bhajans (projected from the control page's Search tab) ---------------- */
  let live = null;        // the bhajan being projected, or null when showing the deck
  let liveQueue = [];     // bhajans lined up next
  function songItem(s) {
    return { key: 'live:' + (s.id || s.title), slot: 'Open bhajans', title: s.title || 'Bhajan', isSong: true,
             singer: s.singer || '', pitch: s.pitch || '', lyrics: String(s.lyrics || ''), meaning: clean(s.meaning || ''), html: '' };
  }
  function livePage() {
    const it = songItem(live), q = liveQueue.map(songItem);
    const lines = it.lyrics.split('\n').map(l => l.trim()).filter(Boolean);
    return { en: { item: it }, kind: 'lyrics', lines, role: 'lyrics', bgIndex: live.n || 0, vi: -1, pageNo: 1, pageCount: 1,
             next: q[0] || null, next2: q[1] || null, live: true };
  }
  function curPage() { return live ? livePage() : pages[cur]; }
  function projectSong(s) {
    if (!s || !s.lyrics) return;
    live = { ...s, n: (live ? (live.n || 0) + 1 : 0) };
    liveQueue = liveQueue.filter(q => q.id !== s.id || q.title !== s.title);
    render();
  }
  function endLive() { live = null; render(); }

  function render() {
    queueMicrotask(broadcastStatus);
    const p = curPage();
    if (p) {
      const want = designIdFor(p);
      if (!designCache[want]) ensureDesign(want).then(() => render());   // not loaded yet: show it as soon as it is
      useDesign(designCache[want] || designCache[state.settings.template] || template);
    }
    if (!p) {
      slideEl.innerHTML = `<div class="col center"><div class="panel"><h1 class="s-title">No slides yet</h1><div class="s-meaning">${loadError ? 'The deck couldn’t be loaded: ' + esc(loadError) + '<br>' : ''}Check the Sai Rhythms link in Settings, then press Reload from list.</div></div></div>`;
      nextBox.hidden = true; stage.classList.remove('video-on', 'is-title', 'is-cover'); return;
    }
    const bg = bgFor(p.role, p.bgIndex);
    setBackground(bg);
    setTone(bg.tone || template.defaultTone || 'light');
    const wantVideo = videoWanted(p);
    const vs = videoSettings();
    let colClass = 'center';
    const lay = bhajanLayout(p);   // bhajan slides: Settings → Bhajan layout (1, 2 or 3)
    const duo = lay && lay.L !== 'L1' ? lay : null;
    // keep the last geometry while the video fades out, so it doesn't jump
    const setGeom = g => { stage.classList.remove('vs-left', 'vs-right', 'vs-big', 'vs-bg', 'vs-hole', 'vs-win', 'hole-l', 'hole-r', 'hole-m'); stage.classList.add(...g.split(' ')); };
    stage.classList.toggle('duo', !!duo);
    if (duo && duo.hole) { stage.style.setProperty('--hx', duo.hole[0] + 'px'); stage.style.setProperty('--hw', duo.hole[1] + 'px'); }
    if (p.kind === 'darshan') setGeom('vs-big');
    else if (duo) { if (wantVideo) setGeom(duo.hole ? 'vs-hole hole-m' : 'vs-win'); }
    else if (wantVideo) { setGeom(vs.videoSide === 'right' ? 'vs-right' : 'vs-left'); colClass = vs.videoSide === 'right' ? 'left' : 'right'; }
    else if (photoVisible(p)) colClass = vs.videoSide === 'right' ? 'left' : 'right';   // make room for Swami's photo
    if (lay && colClass !== 'center') colClass += ' l1';   // layout 1: the Next box goes on Swami's side
    stage.classList.toggle('video-on', p.kind === 'darshan' || wantVideo);
    stage.classList.toggle('is-aarthi', p.kind === 'fsvideo');
    aarthi.onSlide(p.kind === 'fsvideo' ? p.clip : null, !!p.sound);
    stage.classList.toggle('is-title', p.kind === 'title');                 // no top text on the title slide
    stage.classList.toggle('is-cover', p.kind === 'title' && !!state.cover && !!coverSrc(state.cover)); // a full picture replaces the title slide
    layoutVideo();
    player.setActive(wantVideo);

    slideEl.innerHTML = duo ? duoHtml(p, duo) : slideHtml(p, colClass);
    placeSwami(p, lay, wantVideo);
    renderNext(p);
    placeNext();
    clearTimeout(keepTimer); keepTimer = setTimeout(() => player.keepPlaying(), 700);
    applyLayout();
    reserveFoot();
    fitText();
  }
  // The words end just above whatever sits at the bottom (the Next box or the clock), so
  // they get all the height that's actually free.
  // The Next box sits in the bottom corner under the bhajan words, or (Settings: "other side") in the other bottom corner.
  function placeNext() {
    const s = nextBox.style;
    s.left = s.right = s.bottom = s.maxWidth = s.minWidth = '';
    const col = slideEl.querySelector('.duo-lyr') || slideEl.querySelector('.col');
    if (!col || col.classList.contains('full')) return;
    const x0 = col.offsetLeft, x1 = x0 + col.offsetWidth;
    const side = x1 - x0 > 1400 ? 'middle' : (x0 + x1) / 2 < 960 ? 'left' : 'right';
    // the clock sits on the side away from the words (Swami's side); slides with words across the middle keep it where it was
    if (side !== 'middle') stage.classList.toggle('clock-right', side === 'left');
    stage.classList.toggle('foot-small', !!slideEl.querySelector('.duo-side') && side !== 'middle');   // layout 3
    // layout 1: always on Swami's side; layout 2: always on the meaning's side; so the words run down to the bottom
    const other = state.settings.nextPos === 'other' || col.classList.contains('l1') || (col.classList.contains('duo-lyr') && !slideEl.querySelector('.duo-side'));
    const clock = $('#clock'), clockOn = clock && !clock.hidden && getComputedStyle(clock).display !== 'none';
    if (slideEl.querySelector('.duo-side') && side !== 'middle') {
      // layout 3: along the bottom, next to the clock, under the words and the meaning (which both end above it)
      // (smaller here, and only as wide as the meaning's side, so it never sits under the words)
      const cw = clockOn ? clock.offsetWidth + 14 : 0, mc = slideEl.querySelector('.duo-side');
      const m0 = mc ? mc.offsetLeft : 1130, m1 = mc ? m0 + mc.offsetWidth : 1882;
      s.minWidth = '0';
      if (side === 'left') { const r = 1920 - 40 - cw; s.right = (40 + cw) + 'px'; s.maxWidth = Math.max(300, r - m0) + 'px'; }   // clock bottom right, Next to its left
      else { const l = (parseFloat(getComputedStyle(stage).getPropertyValue('--clock-left')) || 40) + cw; s.right = 'auto'; s.left = l + 'px'; s.maxWidth = Math.max(300, m1 - l) + 'px'; }
      return;
    }
    if (other && side === 'right') {          // words on the right: bottom left, above the clock
      s.right = 'auto'; s.left = '40px'; s.bottom = 'calc(var(--foot, 40px) + 86px)'; s.minWidth = '0'; s.maxWidth = Math.max(380, x0 - 70) + 'px';
    } else if (other && side === 'left') {    // words on the left: bottom right, above the clock
      s.minWidth = '0'; s.maxWidth = Math.max(380, 1920 - x1 - 80) + 'px'; s.bottom = 'calc(var(--foot, 40px) + 86px)';
    } else {                                                                 // under the words, lined up with their right edge
      s.right = Math.max(38, Math.round(1920 - x1 + 10)) + 'px';
      if (side === 'left') { s.minWidth = '0'; s.maxWidth = Math.min(1080, Math.round(x1 - x0 - 40)) + 'px'; }   // the clock is on the other side
    }
  }
  function reserveFoot() {
    // Each column (the words; in layouts 2 and 3 also the meaning) leaves room at the bottom only for what actually
    // sits under it (the Next box or the clock). With nothing under it, it runs down to near the bottom of the slide.
    const sr = stage.getBoundingClientRect(), k = stageScale || 1;
    const foot = parseFloat(getComputedStyle(stage).getPropertyValue('--foot')) || 40;
    const h = (el, c) => {   // how far up from the bottom of the slide the item reaches, over this column
      if (!el || el.hidden || getComputedStyle(el).display === 'none') return 0;
      const r = el.getBoundingClientRect();
      return r.right > c.left && r.left < c.right && r.height ? 1080 - (r.top - sr.top) / k : 0;
    };
    stage.style.setProperty('--foot-space', '0px');
    slideEl.querySelectorAll('.col').forEach(col => {
      const c = col.getBoundingClientRect(), top = Math.max(h(nextBox, c), h($('#clock'), c));
      col.style.setProperty('--foot-space', (top ? Math.round(top + 18 - foot) : -20) + 'px');
    });
  }

  function leadHtml(it) {
    if (!it || !state.settings.showSinger || !it.isSong) return '';
    if (!it.singer && !it.pitch) return '';
    return `<div class="s-lead">${it.singer ? `<span>${esc(it.singer)}</span>` : ''}${it.pitch ? `<span class="pitch">${esc(it.pitch)}</span>` : ''}</div>`;
  }

  // The meaning shows under the words on the last page, for Sai Rhythms slides, slides edited
  // here and slides added here alike (when "Show the meaning" is on).
  function meaningText(p) { return String((p.en.item ? p.en.item.meaning : (p.en.custom && p.en.custom.meaning)) || '').trim(); }
  // Layouts B1–B3: words and meaning in two columns. Bhajans without a meaning keep layout A.
  // Returns where the words, the meaning and the free space (for the video or Swami's photo) go, in stage pixels.
  // The three bhajan layouts. Each keeps Swami (darshan video, or his photo when the video is off) in a steady place.
  //   L1: Swami's column on one side; the words, with the meaning in its own box under them, on the other.
  //   L2: words on one side, Swami in the middle, the meaning on the other side.
  //   L3: words on one side; on the other, Swami in a framed window with the meaning under it; optionally a faded
  //       copy of the video (or photo) behind everything.
  // "Flip sides" mirrors all three. Layout 2 without a meaning falls back to layout 1.
  function bhajanLayout(p) {
    if (!p || p.kind !== 'lyrics') return null;
    const s = state.settings, L = ['L1', 'L2', 'L3'].includes(s.bhajanLayout) ? s.bhajanLayout : 'L1';
    const m = s.showMeaning ? meaningText(p) : '';
    const mir = ([x, w]) => s.layoutFlip ? [1920 - x - w, w] : [x, w];
    // with the darshan video off and no photo of Swami, layouts 2 and 3 show just the words and the meaning
    const swami = videoWanted(p) || photoVisible(p);
    if (L === 'L2' && m && !swami) return { L, m, noSwami: true, lyr: mir([38, 1140]), mean: mir([1218, 664]) };
    if (L === 'L2' && m) return { L, m, lyr: mir([38, 860]), hole: mir([898, 520]), mean: mir([1418, 464]) };
    if (L === 'L3') return { L, m, noSwami: !swami, lyr: mir([38, 1062]), side: mir([1130, 752]) };
    return { L: 'L1', m, wanted: L };
  }
  function duoHtml(p, d) {
    const it = p.en.item, c = p.en.custom;
    const title = it ? it.title : (c.title || '');
    const pageNote = p.pageCount > 1 ? `<div class="s-page">${p.pageNo} of ${p.pageCount}</div>` : '';
    const at = ([x, w]) => `style="left:${x}px;width:${w}px"`;
    const words = `<div class="col duo-lyr" ${at(d.lyr)}><div class="panel"><h1 class="s-title">${esc(title)}</h1>${leadHtml(it)}<div class="s-rule"></div><div class="s-lyrics scroller">${p.lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>${pageNote}</div></div>`;
    const mean = d.m ? `<div class="col duo-mean" ${at(d.mean || d.side)}><div class="panel mean-box"><div class="s-mlabel" style="--km:1">Meaning</div><div class="s-mtext">${esc(d.m)}</div></div></div>` : '';
    const side = d.side ? `<div class="col duo-side" ${at(d.side)} aria-hidden="true"></div>` : '';
    return side + words + mean;
  }
  // Put Swami in his place for this slide: the video's window (layout 3), his photo when the video is off (soft edges in
  // layouts 1 and 2, framed in layout 3), and the faded copy behind everything (layout 3).
  function placeSwami(p, lay, wantVideo) {
    const s = state.settings, vs = videoSettings();
    let area = null, fade = false;
    if (lay && lay.L === 'L3') {
      const side = slideEl.querySelector('.duo-side');
      const t0 = side.offsetTop, H = side.offsetHeight, wh = lay.noSwami ? 0 : lay.m ? Math.min(440, Math.round(H * 0.55)) : H;
      stage.style.setProperty('--wx', lay.side[0] + 'px'); stage.style.setProperty('--wy', t0 + 'px');
      stage.style.setProperty('--ww', lay.side[1] + 'px'); stage.style.setProperty('--wh', wh + 'px');
      const mc = slideEl.querySelector('.duo-mean'); if (mc) mc.style.top = (t0 + (wh ? wh + 24 : 0)) + 'px';
      if (!lay.noSwami) { area = { x: lay.side[0], y: t0, w: lay.side[1], h: wh, framed: true }; fade = s.windowFade !== false; }
    } else if (lay && lay.L === 'L2') {
      if (lay.hole) area = { x: lay.hole[0], y: 0, w: lay.hole[1], h: 1080, edge: 'both' };
      const mc = slideEl.querySelector('.duo-mean'); if (mc) mc.classList.add('mid');
    } else if (lay) {
      const vw = parseFloat(getComputedStyle(stage).getPropertyValue('--vw')) || 864;
      area = vs.videoSide === 'right' ? { x: 1920 - vw, y: 0, w: vw, h: 1080, edge: 'l' } : { x: 0, y: 0, w: vw, h: 1080, edge: 'r' };
    }
    layoutVideo();
    renderPhoto(p, area, wantVideo);
    // the faded copy behind (layout 3): the video when it's on, otherwise the photo
    const fadeVideo = fade && wantVideo, fadePhoto = fade && !wantVideo && photoVisible(p);
    stage.classList.toggle('fade-video', fadeVideo);
    stage.classList.toggle('fade-photo', fadePhoto);
    if (fadeVideo) player.showBg(); else player.hideBg();
  }
  function meaningHtml(p) {
    const m = meaningText(p);
    return state.settings.showMeaning && m && p.pageNo === p.pageCount ? `<div class="s-meaning">${esc(m)}</div>` : '';
  }
  function slideHtml(p, colClass) {
    const it = p.en.item, c = p.en.custom;
    const title = it ? it.title : (c.title || '');
    const pageNote = p.pageCount > 1 ? `<div class="s-page">${p.pageNo} of ${p.pageCount}</div>` : '';
    switch (p.kind) {
      case 'title':
        if (state.cover && coverSrc(state.cover)) return `<div class="cover"><img src="${esc(coverSrc(state.cover))}" alt="${esc(it.title)}" onerror="this.closest('.cover').classList.add('broken')"><div class="cover-msg">The title picture couldn’t be loaded. Check its link in Settings → Title slide.</div></div>`;
        return `<div class="col full"><div class="s-hero"><div class="s-card">${esc(it.title)}</div>${it.date ? `<div class="s-card-sub">${esc(it.date)}</div>` : ''}</div></div>`;
      case 'card':
        return `<div class="col ${colClass === 'center' ? 'full' : colClass}"><div class="s-card">${esc(title)}</div></div>`;
      case 'darshan':
        return '';
      case 'fsvideo':   // shows under the video while it loads, after it ends, or if it can't play
        return `<div class="col full"><div class="s-card">${esc(title || 'Video')}</div>${p.clip ? '' : '<div class="s-card-sub">Add a YouTube link to this slide in the Edit tab.</div>'}</div>`;
      case 'image': {
        const src = absUrl(c.image || '');
        return `<div class="col ${colClass === 'center' ? 'full' : colClass} has-image">${title ? `<h1 class="s-title">${esc(title)}</h1>` : ''}${src ? `<img class="s-image" src="${esc(src)}" alt="${esc(title)}">` : '<div class="s-meaning">Add a picture link to this slide in Edit slides.</div>'}</div>`;
      }
      case 'html':
        return `<div class="col ${colClass}"><div class="panel"><h1 class="s-title">${esc(title)}</h1><div class="s-rule"></div><div class="s-html scroller">${it.html}</div></div></div>`;
      case 'prose':
        return `<div class="col ${colClass}"><div class="panel"><h1 class="s-title">${esc(title)}</h1><div class="s-rule"></div><div class="s-prose scroller">${p.text.split(/\n+/).map(t => `<p>${esc(t)}</p>`).join('')}</div>${meaningHtml(p)}${pageNote}</div></div>`;
      case 'lyrics': {
        const meaning = meaningHtml(p);
        // the meaning sits under the words, in the same box (in layouts 2 and 3 it has its own box: see duoHtml)
        return `<div class="col ${colClass}"><div class="panel"><h1 class="s-title">${esc(title)}</h1>${leadHtml(it)}<div class="s-rule"></div><div class="s-lyrics scroller">${p.lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>${meaning}${pageNote}</div></div>`;
      }
    }
    return '';
  }

  function fitText() { fitMain(); fitMeaning(); }
  function fitMeaning() {
    const mcol = slideEl.querySelector('.duo-mean'); if (!mcol) return;
    const box = mcol.querySelector('.panel');
    const lyr = slideEl.querySelector('.duo-lyr .s-lyrics');
    const wf = lyr ? parseFloat(getComputedStyle(lyr).fontSize) : 60;
    // the meaning is about 72% of the words' size, so it's clearly second; never below 30px unless it can't fit
    let km = Math.max(30, 0.72 * wf) / 42, guard = 0;
    box.style.setProperty('--km', km.toFixed(3));
    const over = () => box.scrollHeight > box.clientHeight + 2 || box.scrollHeight > mcol.clientHeight + 2 || box.scrollWidth > box.clientWidth + 2;
    while (over() && km > 24 / 42 && guard++ < 60) { km -= 0.02; box.style.setProperty('--km', km.toFixed(3)); }
  }
  function fitMain() {
    const col = slideEl.querySelector('.duo-lyr') || slideEl.querySelector('.col');
    if (!col) return;
    const box = col.querySelector('.panel') || col;
    const sc = box.querySelector('.scroller');
    const sung = box !== col && !!box.querySelector('.s-lyrics');   // bhajans, prayers and other sung words
    const lines = [...col.querySelectorAll('.s-lyrics > div')];
    let k = zoom, guard = 0;
    const setK = v => { k = v; stage.style.setProperty('--k', v.toFixed(2)); };
    const over = () => box.scrollHeight > box.clientHeight + 2 || box.scrollHeight > col.clientHeight + 2 || col.scrollHeight > col.clientHeight + 2 || box.scrollWidth > box.clientWidth + 2;
    const wraps = () => lines.some(d => d.offsetHeight > parseFloat(getComputedStyle(d).lineHeight) * 1.5);
    col.style.removeProperty('--mk');
    if (sung) {
      // Sung words are shown as big as they can be: they start large and come down until the whole bhajan,
      // with its meaning, fits without any line breaking in two. They never go below the text size (A+ / A−).
      col.classList.add('top');   // the words always start in the same place, at the top
      box.classList.add('grow');
      setK(zoom * 1.6);
      while ((over() || wraps()) && k > zoom + 0.001 && guard++ < 40) setK(Math.max(zoom, k - 0.04));
      if (!over() && !(zoom <= 1 && wraps())) return;
    } else setK(zoom);
    // Not enough room at the text size. The meaning always stays: it gets a little smaller first (down to 80%).
    const meaning = col.querySelector('.s-meaning');
    if (sung && meaning) { let mk = 1; while (over() && mk > 0.81) { mk -= 0.05; col.style.setProperty('--mk', mk.toFixed(2)); } }
    // Then the words come down a little (to about three-quarters), and only then does the bhajan scroll.
    const floor = sc && scrollMode() ? (sc.classList.contains('s-lyrics') ? 0.72 : 0.6) * zoom : 0.42;
    guard = 0;
    const shrink = () => { while (over() && k > floor && guard++ < 60) setK(k - 0.04); };
    shrink();
    // Other slides (not sung words), zoomed in with no room: drop the meaning and try again.
    if (!sung && zoom > 1 && meaning && k < zoom - 0.05) { meaning.remove(); setK(zoom); guard = 0; shrink(); }
    if (sc && scrollMode() && over()) {
      box.classList.add('scrolling');
      sc.insertAdjacentHTML('afterend', '<div class="s-more" aria-hidden="true">▾ more</div>');
      sc.addEventListener('scroll', updateScrollHints, { passive: true });
      updateScrollHints();
      return;
    }
    // Prefer each lyric line on one line: shrink a little more if a line wraps.
    if (!lines.length || zoom > 1) return; // when the text is zoomed in, bigger matters more than one-line lyrics
    guard = 0;
    while (wraps() && k > 0.74 * zoom && guard++ < 30) setK(k - 0.03);
  }

  function renderNext(p) {
    const it = p.en.item;
    const nx = p.next;
    const mode = state.settings.nextMode || 'two';
    const show = mode !== 'off' && nx && (nx.isSong || (it && it.isSong));
    if (!show || p.kind === 'title') { nextBox.hidden = true; return; }
    const meta = x => x.isSong && (x.singer || x.pitch)
      ? `<span class="nb-meta">${x.singer ? `<span>${esc(x.singer)}</span>` : ''}${x.pitch ? `<span class="pitch">${esc(x.pitch)}</span>` : ''}</span>` : '';
    const n2 = mode === 'two' ? p.next2 : null;
    const after = n2 ? `<div class="nb-row nb-after"><span class="nb-label">After that</span><span class="nb-title">${esc(n2.title)}</span>${meta(n2)}</div>` : '';
    nextBox.innerHTML = `<div class="nb-row"><span class="nb-label">Next</span><span class="nb-title">${esc(nx.title)}</span>${meta(nx)}</div>${after}`;
    nextBox.hidden = false;
  }

  function go(i, fromEnd = false) {
    live = null;   // moving in the deck ends a projected bhajan
    if (!pages.length) return;
    cur = Math.max(0, Math.min(pages.length - 1, i));
    render();
    const s = scroller();
    if (s && fromEnd) { s.scrollTop = s.scrollHeight; updateScrollHints(); }
  }
  /* long bhajans scroll within their slide: Next scrolls down first, then moves on */
  function scroller() { return slideEl.querySelector('.panel.scrolling .scroller'); }
  function updateScrollHints() {
    const s = scroller(); if (!s) return;
    const panel = s.closest('.panel');
    panel.classList.toggle('more-below', s.scrollTop + s.clientHeight < s.scrollHeight - 4);
    panel.classList.toggle('more-above', s.scrollTop > 4);
  }
  // frac 1 = a full screen of words less one line, so the last line stays in view and fewer presses are needed
  function pageStep(s, frac) {
    if (frac < 1) return s.clientHeight * frac;
    const line = parseFloat(getComputedStyle(s).fontSize) * 1.3;
    return Math.max(s.clientHeight * 0.5, s.clientHeight - line);
  }
  function stepScroll(dir, frac, instant = false) {
    const s = scroller(); if (!s) return false;
    // smooth with the keyboard at the slides; an instant step when driven from the control page (a window
    // that is covered or in the background may not animate a smooth scroll)
    const behavior = instant || stage.classList.contains('no-motion') || document.visibilityState !== 'visible' ? 'auto' : 'smooth';
    if (dir > 0 && s.scrollTop + s.clientHeight < s.scrollHeight - 4) { s.scrollBy({ top: pageStep(s, frac), behavior }); return true; }
    if (dir < 0 && s.scrollTop > 4) { s.scrollBy({ top: -pageStep(s, frac), behavior }); return true; }
    return false;
  }
  // Next/Back always change the slide (keyboard arrows, clicker, control page). Scrolling a long bhajan is separate:
  // ↑/↓ on the keyboard, the mouse wheel over the words, or the scroll buttons on the control page.
  function nextSlide() {
    if (live) { if (liveQueue.length) projectSong(liveQueue[0]); return; }
    go(cur + 1);
  }
  function prevSlide() {
    if (live) { endLive(); return; }   // Back from a projected bhajan returns to the deck slide you were on
    go(cur - 1);
  }
  function scrollWords(dir, instant = false) { if (!stepScroll(dir, 1, instant)) return; setTimeout(broadcastStatus, instant ? 60 : 450); }

  /* ---------------- YouTube darshan video ---------------- */
  let videoPreview = null;   // live values while the Settings dialog is open
  function videoSettings() {
    const s = videoPreview || state.settings;
    return s.videoSide === (s.layoutFlip ? 'right' : 'left') ? s : { ...s, videoSide: s.layoutFlip ? 'right' : 'left' };
  }
  function layoutVideo() {
    const s = videoSettings();
    const vw = Math.round(Math.max(25, Math.min(70, +s.videoWidth || 45)) * 19.2);
    stage.style.setProperty('--vw', vw + 'px');
    stage.style.setProperty('--feather', Math.max(0, Math.min(70, +s.videoFeather || 0)) + '%');
    const el = $('#video-frame').firstElementChild; if (!el) return;
    const win = stage.classList.contains('vs-win');
    const W = stage.classList.contains('vs-big') || stage.classList.contains('vs-bg') ? 1920
      : stage.classList.contains('vs-hole') ? (parseFloat(stage.style.getPropertyValue('--hw')) || vw)
      : win ? (parseFloat(stage.style.getPropertyValue('--ww')) || 752) : vw;
    const H = win ? (parseFloat(stage.style.getPropertyValue('--wh')) || 440) : 1080;
    const base = Math.max(W / 16, H / 9), z = Math.max(1, (+s.videoZoom || 100) / 100);
    const w = 16 * base * z, h = 9 * base * z;
    let left = W / 2 - (+s.videoFocusX / 100) * w, top = H / 2 - (+s.videoFocusY / 100) * h;
    left = Math.min(0, Math.max(W - w, left)); top = Math.min(0, Math.max(H - h, top));
    Object.assign(el.style, { width: w + 'px', height: h + 'px', left: left + 'px', top: top + 'px' });
  }
  const player = {
    yt: null, ready: false, clips: [], idx: 0, active: false, apiRequested: false,
    parse(text) {
      const toSec = t => {
        if (t == null || t === '') return undefined;
        if (/^\d+$/.test(t)) return +t;
        const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
        if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
        const parts = String(t).split(':').map(Number);
        if (parts.some(isNaN)) return undefined;
        return parts.reduce((a, n) => a * 60 + n, 0);
      };
      return (text || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
        const id = (line.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/live\/|\/shorts\/)([A-Za-z0-9_-]{11})/) || [])[1]
          || (/^[A-Za-z0-9_-]{11}$/.test(line.split(/\s+/)[0]) ? line.split(/\s+/)[0] : null);
        if (!id) return null;
        const urlT = (line.match(/[?&](?:t|start)=([0-9hms:]+)/) || [])[1];
        const range = line.replace(/^\S+/, '').trim().match(/^([0-9:]+)\s*[-–]\s*([0-9:]+)$/);
        const start = range ? toSec(range[1]) : toSec(urlT);
        const end = range ? toSec(range[2]) : undefined;
        return { id, start, end };
      }).filter(Boolean);
    },
    configure(text) {
      const clips = this.parse(text);
      const changed = JSON.stringify(clips) !== JSON.stringify(this.clips);
      this.clips = clips;
      if (!clips.length) { this.stop(); return; }
      if (!this.apiRequested) { this.apiRequested = true; if (ytApiReady) this.create(); else loadYouTubeApi(); }
      else if (this.ready && changed) { this.idx = 0; this.load(); }
    },
    create() {
      const c = this.clips[0];
      this.yt = new YT.Player('yt-player', {
        videoId: c.id,
        playerVars: { autoplay: 1, mute: 1, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, start: c.start || 0, end: c.end, origin: location.origin },
        events: {
          onReady: () => { this.ready = true; this.yt.mute(); this.yt.playVideo(); layoutVideo(); },
          onStateChange: ev => { if (ev.data === YT.PlayerState.ENDED) this.advance(); },
          onError: () => setTimeout(() => this.advance(), 1500),
        },
      });
    },
    load() {
      const c = this.clips[this.idx % this.clips.length];
      if (!this.yt || !c) return;
      this.yt.loadVideoById({ videoId: c.id, startSeconds: c.start || 0, endSeconds: c.end });
      this.yt.mute();
      if (this.bgOn) this.syncBg(false);
    },
    advance() { this.idx = (this.idx + 1) % this.clips.length; this.load(); },
    // Layout 3's faded copy: a second, silent player showing the same clip behind everything.
    bg: null, bgReady: false, bgOn: false,
    showBg() {
      this.bgOn = true;
      if (!this.clips.length) return;
      if (!this.bg) {
        if (!ytApiReady) return;   // made once the YouTube player code has loaded
        const c = this.clips[this.idx % this.clips.length];
        this.bg = new YT.Player('yt-bg', {
          width: '1920', height: '1080', videoId: c.id,
          playerVars: { autoplay: 1, mute: 1, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, start: c.start || 0, end: c.end, origin: location.origin },
          events: {
            onReady: () => { this.bgReady = true; this.bg.mute(); this.syncBg(true); if (!this.bgOn) this.bg.pauseVideo(); },
            onStateChange: ev => { if (ev.data === YT.PlayerState.ENDED && this.bgOn) this.syncBg(false); },
          },
        });
        return;
      }
      if (this.bgReady && this.bg.getPlayerState() !== YT.PlayerState.PLAYING) this.syncBg(true);
    },
    hideBg() { this.bgOn = false; try { if (this.bgReady) this.bg.pauseVideo(); } catch { } },
    syncBg(atNow) {   // same clip as the main video, at about the same moment (it's faded, so close is enough)
      if (!this.bgReady) return;
      const c = this.clips[this.idx % this.clips.length]; if (!c) return;
      let t = c.start || 0;
      if (atNow) try { t = this.yt.getCurrentTime() || t; } catch { }
      this.bg.loadVideoById({ videoId: c.id, startSeconds: t, endSeconds: c.end }); this.bg.mute();
    },
    // The darshan video should always be running. If the browser has paused it (it can when the video's area
    // changes size, for example on switching the bhajan layout), start it again.
    keepPlaying() {
      if (!this.ready || !this.clips.length || !this.yt || !this.yt.getPlayerState) return;
      const st = this.yt.getPlayerState();
      if (st === YT.PlayerState.PAUSED || st === YT.PlayerState.CUED) { this.yt.mute(); this.yt.playVideo(); }
      if (this.bgOn && this.bgReady) { const b = this.bg.getPlayerState(); if (b === YT.PlayerState.PAUSED || b === YT.PlayerState.CUED) { this.bg.mute(); this.bg.playVideo(); } }
    },
    stop() { try { this.yt && this.yt.stopVideo(); } catch { } },
    setActive(on) { this.active = on; },
  };
  let ytApiReady = false, ytApiRequested = false, keepTimer = null;
  setInterval(() => player.keepPlaying(), 5000);
  function loadYouTubeApi() {
    if (ytApiRequested) return; ytApiRequested = true;
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  }
  window.onYouTubeIframeAPIReady = () => {
    ytApiReady = true;
    if (player.clips.length && !player.yt) player.create();
    if (aarthi.clip && !aarthi.yt) aarthi.create();
    if (player.bgOn) player.showBg();
  };

  /* ---------------- full-screen video slides (the Aarthi and any added in the Edit tab) ---------------- */
  // A video plays full screen, with sound, when its slide comes up. Moving off the slide pauses it; coming back to
  // the same video carries on, and "Start again" on the control page restarts it.
  const clipKey = c => c ? c.id + '@' + (c.start || 0) + '-' + (c.end || '') : '';
  const aarthi = {
    yt: null, ready: false, clip: null, here: false, state: 'idle', err: '', muted: false, wantSound: false, startedFor: '', checkTimer: null,
    configure() { /* nothing to prepare: the player is made when the first video slide comes up */ },
    create() {
      if (!this.clip || this.yt) return;
      this.yt = new YT.Player('aarthi-player', {
        width: '1920', height: '1080', videoId: this.clip.id,
        playerVars: { autoplay: 0, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, modestbranding: 1, start: this.clip.start || 0, end: this.clip.end, origin: location.origin },
        events: {
          onReady: () => { this.ready = true; if (this.here) this.start(); },
          onStateChange: ev => {
            const S = YT.PlayerState;
            if (ev.data === S.PLAYING) this.state = 'playing';
            else if (ev.data === S.PAUSED) this.state = 'paused';
            else if (ev.data === S.ENDED) { this.state = 'ended'; this.startedFor = ''; }
            // the video covers the slide only while it is actually showing; before it starts (or if it can't load)
            // and after it ends, the slide's title card shows instead
            stage.classList.toggle('aarthi-live', this.state === 'playing' || this.state === 'paused' || ev.data === S.BUFFERING && this.state !== 'loading');
            broadcastStatus();
          },
          onError: ev => {
            // YouTube says why: tell the person in plain words, on the slides and on the control page
            const why = { 2: 'the YouTube link isn’t a valid video address', 5: 'this browser can’t play it', 100: 'the video was removed or made private',
              101: 'the video’s owner doesn’t allow it to be shown on other websites', 150: 'the video’s owner doesn’t allow it to be shown on other websites',
              153: 'YouTube refused the player (no website address was sent)' }[ev && ev.data];
            this.state = 'error'; this.err = (why || 'YouTube gave error ' + (ev && ev.data)) + ' (YouTube code ' + (ev && ev.data) + ')';
            stage.classList.remove('aarthi-live'); broadcastStatus();
            toast('This video couldn’t be played: ' + this.err + '.', true, 8000);
          },
        },
      });
    },
    onSlide(clip, sound = false) {
      if (!clip) { if (this.here) { this.here = false; this.pause(); } return; }
      const same = clipKey(clip) === clipKey(this.clip);
      if (this.here && same) { if (sound !== this.wantSound) { this.wantSound = sound; this.applySound(); } return; }
      this.wantSound = sound;
      this.here = true;
      if (!same) { this.clip = clip; this.startedFor = ''; this.state = 'idle'; this.err = ''; stage.classList.remove('aarthi-live'); }
      if (!this.yt) { if (ytApiReady) this.create(); else loadYouTubeApi(); return; }
      if (this.startedFor === clipKey(clip) && this.state === 'paused') this.resume(); else this.start();
    },
    start() {
      if (!this.clip) return;
      if (!this.ready) { this.state = 'loading'; return; }
      this.startedFor = clipKey(this.clip); this.state = 'loading'; this.err = '';
      if (!this.wantSound) this.silent();
      this.yt.loadVideoById({ videoId: this.clip.id, startSeconds: this.clip.start || 0, endSeconds: this.clip.end });
      this.applySound();
    },
    resume() { if (this.ready) { this.applySound(); this.yt.playVideo(); } },
    // Each video slide plays with or without its sound (the slide's "Play with sound"; Settings for the Aarthi).
    applySound() { if (this.wantSound) this.soundOn(); else this.silent(); },
    silent() { clearTimeout(this.checkTimer); try { this.yt.mute(); } catch { } this.muted = true; broadcastStatus(); },
    pause() { try { if (this.ready && this.state === 'playing') this.yt.pauseVideo(); } catch { } },
    stop() { this.here = false; try { this.yt && this.yt.stopVideo(); } catch { } this.state = 'idle'; stage.classList.remove('aarthi-live'); },
    // Browsers only allow sound once someone has clicked or pressed a key on the slides window (pressing F does it).
    // If sound is blocked, the video plays muted and the control page offers "Turn the sound on".
    soundOn() {
      try { this.yt.unMute(); this.yt.setVolume(100); this.muted = false; } catch { }
      clearTimeout(this.checkTimer);
      this.checkTimer = setTimeout(() => {
        if (!this.here || !this.ready) return;
        const st = this.yt.getPlayerState();
        if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.ENDED && st !== YT.PlayerState.BUFFERING) { this.yt.mute(); this.muted = true; this.yt.playVideo(); broadcastStatus(); }
        else { this.muted = this.yt.isMuted(); broadcastStatus(); }
      }, 2500);
    },
    command(act) {
      if (!this.clip || !this.ready) return;
      if (act === 'restart') this.start();
      else if (act === 'toggle') { if (this.state === 'playing') this.yt.pauseVideo(); else if (this.state === 'ended' || this.state === 'idle') this.start(); else this.resume(); }
      else if (act === 'sound') { if (this.muted) { this.wantSound = true; this.soundOn(); } else { this.wantSound = false; this.silent(); } }
    },
  };

  /* ---------------- editor drawer ---------------- */
  function entryLabel(en) {
    if (en.custom) {
      const c = en.custom;
      if (en.aarthi) return { title: `${c.title} video`, sub: `Full-screen video, ${c.sound ? 'with sound' : 'no sound'}, set in Settings → Videos in every deck` };
      const kind = c.type === 'image' ? 'Picture' : c.type === 'darshan' ? 'Darshan video' : c.type === 'video' ? (c.sound ? 'Full-screen video with sound' : 'Full-screen video, no sound') : 'Text';
      return { title: c.title || (c.type === 'darshan' ? 'Darshan video' : 'Untitled slide'), sub: `Added here, ${kind.toLowerCase()}${c.onlyDate ? ', this session only' : ''}${en.orphan ? ' (the slide it followed is gone from the list)' : ''}` };
    }
    const it = en.item;
    if (it.key === '__title__') return { title: it.title, sub: it.edited ? 'Title slide, edited here' : 'Title slide' };
    const bits = [];
    if (it.isSong) bits.push(it.singer ? `Bhajan, ${it.singer}` : 'Bhajan'); else bits.push(it.html ? 'Information' : 'Prayer');
    if (it.pitch) bits.push(`pitch ${it.pitch}`);
    if (autoPlan.hide[it.key]) bits.push(`hidden: the ${autoPlan.hide[it.key]} video plays after it`);
    if (it.hiddenSR) bits.push('hidden on Sai Rhythms');
    if (it.edited) bits.push(state.edits[it.key] && state.edits[it.key].onlyDate ? 'edited for this session' : 'edited here');
    return { title: it.title, sub: bits.join(', ') };
  }
  function editorList() {
    const curEn = !live && pages[cur] ? pages[cur].en : null;
    return seq.map(en => {
      const { title, sub } = entryLabel(en);
      return { key: entryKeyOf(en), title, sub, section: en.item ? (en.item.slot || '') : '', hidden: !!en.hidden, custom: !!en.custom && !en.aarthi, aarthi: !!en.aarthi, cur: en === curEn };
    });
  }
  const findEntry = key => seq.find(en => entryKeyOf(en) === key);
  function toggleHidden(en) {
    if (en.aarthi) { const k = entryKeyOf(en); state.hide = en.hidden ? state.hide.filter(x => x !== k) : [...state.hide, k]; }
    else if (en.custom) en.custom.hidden = !en.custom.hidden;
    else {
      const k = en.item.key, auto = autoHidden(en.item);
      if (en.hidden) { state.hide = state.hide.filter(x => x !== k); if (auto && !state.unhide.includes(k)) state.unhide.push(k); }
      else { state.unhide = state.unhide.filter(x => x !== k); if (!auto) state.hide.push(k); }
    }
    afterEdit();
  }
  function afterEdit(focusEntryMatch) {
    const keep = pages[cur] && pages[cur].en;
    build();
    let idx = -1;
    if (focusEntryMatch) idx = pages.findIndex(p => p.en.custom && p.en.custom.id === focusEntryMatch.id);
    if (idx < 0 && keep) idx = pages.findIndex(p => (keep.item && p.en.item && p.en.item.key === keep.item.key) || (keep.custom && p.en.custom && p.en.custom.id === keep.custom.id));
    cur = idx >= 0 ? idx : Math.min(cur, Math.max(0, pages.length - 1));
    render(); saveState();
  }
  function itemFields(it) {
    const show = ['title'];
    if (it.kind === 'title') show.push('sub');
    else if (it.orig.text) show.push('text', 'meaning');
    else { show.push('lyrics'); if (it.isSong) show.push('singer', 'pitch'); show.push('meaning'); }
    return show;
  }
  // What the control page needs to fill its edit box for one slide.
  function editData(key) {
    const date = model && model.date ? model.date : '';
    const en = findEntry(key);
    if (!en) return null;
    if (en.aarthi) return { kind: 'aarthi', key, date };
    if (en.custom) {
      const c = en.custom;
      return { kind: 'custom', key, date, data: { type: c.type || 'text', title: c.title || '', body: c.body || '', meaning: c.meaning || '', image: c.image || '', url: c.url || '', sound: !!c.sound, video: c.video !== false, onlyDate: !!c.onlyDate } };
    }
    const it = en.item, e = state.edits[it.key], has = editApplies(e) ? e : {};
    const show = itemFields(it), values = {};
    for (const f of show) values[f] = typeof has[f] === 'string' ? has[f] : (it.orig[f] || '');
    return { kind: 'item', key, date, isTitle: it.kind === 'title', show, values, onlyDate: e ? !!e.onlyDate : !!it.isSong, hasEdit: !!e };
  }
  function saveCustom({ key, after, data, stay }) {
    data = data || {};
    const clean = { type: ['text', 'image', 'darshan', 'video'].includes(data.type) ? data.type : 'text', title: String(data.title || '').trim(), body: String(data.body || '').replace(/\s+$/, ''),
      meaning: String(data.meaning || '').trim(), image: String(data.image || '').trim(), url: String(data.url || '').trim(), sound: !!data.sound, video: data.video !== false, onlyDate: data.onlyDate && model && model.date ? model.date : '' };
    let target;
    const en = key ? findEntry(key) : null;
    if (en && en.aarthi) return;   // the Aarthi is set in Settings
    if (en && en.custom) { Object.assign(en.custom, clean); target = en.custom; }
    else {
      target = { id: uid(), hidden: false, ...clean };
      // '__end__': after the last slide of the session (used when no deck slide is showing)
      placeAfter(target, after === '__end__' ? (seq[seq.length - 1] || null) : after && after !== '__start__' ? findEntry(after) : null);
    }
    afterEdit(stay ? null : target);   // "stay": keep showing the current slide (adding during a session)
  }
  // Put an added slide right after another slide (null: at the very start).
  function placeAfter(c, a) {
    if (!a) { c.after = '__start__'; c.slot = ''; state.custom.unshift(c); return; }
    if (a.item || a.aarthi) {
      const k = a.item ? a.item.key : a.custom.after;
      c.after = k; c.slot = a.item ? a.item.slot : a.custom.slot;
      // before any slides already anchored to the same item, so it appears right after it (and after its Aarthi)
      const firstIdx = state.custom.findIndex(x => x.after === k);
      if (firstIdx >= 0) state.custom.splice(firstIdx, 0, c); else state.custom.push(c);
    } else {
      c.after = a.custom.after; c.slot = a.custom.slot;
      state.custom.splice(state.custom.indexOf(a.custom) + 1, 0, c);
    }
  }
  // Move an added slide one place up or down in the session.
  function moveCustom(key, dir) {
    const i = seq.findIndex(en => entryKeyOf(en) === key);
    const en = seq[i]; if (!en || !en.custom || en.aarthi) return;
    const rest = seq.filter((_, j) => j !== i);
    const pos = Math.max(0, Math.min(rest.length, i + (dir < 0 ? -1 : 1)));
    if (pos === i) return;
    state.custom = state.custom.filter(x => x !== en.custom);
    placeAfter(en.custom, pos > 0 ? rest[pos - 1] : null);
    afterEdit(en.custom);
  }
  function saveItem({ key, values, onlyDate }) {
    const en = findEntry(key); if (!en || !en.item) return;
    const it = en.item, e = {};
    const norm = s => String(s || '').replace(/\r/g, '').replace(/[ \t]+$/gm, '').trim();
    for (const f of itemFields(it)) if (values && typeof values[f] === 'string' && norm(values[f]) !== norm(it.orig[f])) e[f] = norm(values[f]);
    if (!Object.keys(e).length) delete state.edits[it.key];
    else { if (onlyDate && model && model.date) e.onlyDate = model.date; state.edits[it.key] = e; }
    afterEdit();
  }
  function resetItem(key) { const en = findEntry(key); if (!en || !en.item) return; delete state.edits[en.item.key]; afterEdit(); }
  function deleteCustom(key) { const en = findEntry(key); if (!en || !en.custom) return; state.custom = state.custom.filter(c => c !== en.custom); afterEdit(); }
  function gotoEntry(key) {
    const en = findEntry(key); if (!en) return;
    const pi = pages.findIndex(p => p.en === en);
    if (pi >= 0) go(pi); else toast('This slide is hidden. Choose Show to include it.', false, 3000);
  }

  /* title slide: text and optional picture */
  // The title picture is a link: a file in the site's images folder (images/cover.png) or a web address.
  function coverSrc(v) { return v ? absUrl(v) : ''; }
  function titleOrig() { return { title: (model && model.name) || 'Devotional session', sub: (model && model.date) || '' }; }
  function titleSlideInfo() {
    const e = state.edits.__title__ || {}, o = titleOrig();
    return { title: typeof e.title === 'string' ? e.title : '', sub: typeof e.sub === 'string' ? e.sub : '', origTitle: o.title, origSub: o.sub, cover: state.cover || '' };
  }
  // Empty boxes mean "use what Sai Rhythms has" (center name and date).
  function setTitleSlide({ title, sub, cover }) {
    const o = titleOrig(), e = {};
    title = String(title || '').trim(); sub = String(sub || '').trim();
    if (title && title !== o.title) e.title = title;
    if (sub && sub !== o.sub) e.sub = sub;
    if (Object.keys(e).length) state.edits.__title__ = e; else delete state.edits.__title__;
    if (cover !== undefined) state.cover = String(cover || '').trim();
  }

  /* ---------------- text size (zoom) ---------------- */
  function setZoom(z) {
    const nz = Math.round(Math.max(0.6, Math.min(1.8, z)) * 10) / 10;
    if (nz === zoom) { toast(nz > 1 ? 'Text is at the largest size.' : 'Text is at the smallest size.', false, 1800); return; }
    zoom = nz; lsSet(LS.zoom, zoom);
    const keep = pages[cur] && pages[cur].en, keepPage = pages[cur] ? pages[cur].pageNo : 1;
    build();
    const same = en => keep && ((keep.item && en.item && en.item.key === keep.item.key) || (keep.custom && en.custom && en.custom.id === keep.custom.id));
    const first = pages.findIndex(p => same(p.en));
    if (first >= 0) { let i = first; while (pages[i + 1] && same(pages[i + 1].en) && pages[i].pageNo < keepPage) i++; cur = i; }
    render();
    toast(`Text size ${Math.round(zoom * 100)}%`, false, 1500);
  }

  /* ---------------- banner text and clock ---------------- */
  // The title at the top sits centred on the slide, clear of the two top logos. If the text is too long for that
  // space it gets smaller (and its box shorter), down to about half size; only then is it cut short with "…".
  function fitBanner() {
    const b = $('#banner'); if (!b || b.hidden) return;
    const logos = [...document.querySelectorAll('#logos img.logo:not([hidden])')].filter(el => el.classList.contains('top-left') || el.classList.contains('top-right'));
    let x0 = 40, x1 = 1880;
    logos.forEach(el => {
      const l = el.offsetLeft, r = l + el.offsetWidth;
      if (el.classList.contains('top-left')) x0 = Math.max(x0, r + 24); else x1 = Math.min(x1, l - 24);
    });
    let half = Math.min(960 - x0, x1 - 960);   // centred on the slide, clear of both logos
    if (half < 150) half = 920;
    b.style.left = '960px'; b.style.maxWidth = (2 * half) + 'px';
    let f = 46; b.style.fontSize = f + 'px'; b.style.height = '';
    while (b.scrollWidth > b.clientWidth + 1 && f > 24) { f -= 2; b.style.fontSize = f + 'px'; }
    if (f < 46) b.style.height = `min(var(--logo-h), ${Math.round(f * 2.2)}px)`;
  }
  let clockTimer = null;
  const TICKER_SPEED = { slow: 70, medium: 105, fast: 150 };   // stage pixels per second
  let tickerSig = '';
  function renderTicker() {
    const t = state.ticker || cleanTicker();
    const items = (t.text || '').split('\n').map(s => s.trim()).filter(Boolean);
    const on = t.on && items.length > 0;
    stage.classList.toggle('has-ticker', on);
    const el = $('#ticker');
    el.hidden = !on;
    if (!on) { tickerSig = ''; return; }
    const sig = JSON.stringify([items, t.speed]);
    if (sig === tickerSig) return;              // unchanged: don't restart the scroll
    tickerSig = sig;
    const run = items.map(s => `<span class="tk-item">${esc(s)}</span><span class="tk-sep">✦</span>`).join('');
    const track = el.querySelector('.tk-track');
    track.style.animation = 'none';
    track.innerHTML = `<div class="tk-run">${run}</div><div class="tk-run" aria-hidden="true">${run}</div>`;
    requestAnimationFrame(() => {
      const w = track.firstElementChild.offsetWidth || 1000;
      track.style.setProperty('--tk-shift', -w + 'px');
      track.style.animation = `tk-scroll ${(w / (TICKER_SPEED[t.speed] || 70)).toFixed(1)}s linear infinite`;
    });
  }
  function renderOverlays() {
    queueMicrotask(applyLayout);
    renderTicker();
    const b = $('#banner'), s = state.settings;
    const text = s.bannerOn === false ? '' : ((state.banner || '').trim() || String(s.bannerAll || '').trim());
    b.textContent = text; b.hidden = !text;
    stage.classList.toggle('has-banner', !!text);
    fitBanner();
    const c = $('#clock');
    clearInterval(clockTimer);
    if (state.settings.showClock) {
      const tick = () => { c.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
      tick(); clockTimer = setInterval(tick, 5000); c.hidden = false;
    } else c.hidden = true;
  }

  /* ---------------- logos ---------------- */
  const LOGO_H = { small: 80, medium: 110, large: 150 };
  function renderLogos() {
    const s = state.settings, wrap = $('#logos');
    wrap.innerHTML = '';
    stage.style.setProperty('--logo-h', (LOGO_H[s.logoSize] || 110) + 'px');
    const updateTop = () => {
      stage.classList.toggle('logo-top', !!wrap.querySelector('img.top-left:not([hidden]), img.top-right:not([hidden])'));
      const bl = wrap.querySelector('img.bottom-left:not([hidden])');   // keep the clock clear of a bottom-left logo
      stage.style.setProperty('--clock-left', bl && bl.complete && bl.naturalWidth ? (40 + bl.offsetWidth + 24) + 'px' : '40px');
      fitBanner();
    };
    [[s.logo1, s.logo1Pos, 'logo1'], [s.logo2, s.logo2Pos, 'logo2']].forEach(([src, pos, key]) => {
      if (!src || !pos || pos === 'off') return;
      const img = new Image();
      img.className = 'logo ' + pos + (logoBacked() ? ' backed' : ''); img.alt = ''; img.dataset.key = key; img.draggable = false;
      img.onerror = () => { img.hidden = true; updateTop(); };
      img.onload = updateTop;
      img.src = absUrl(src);
      wrap.appendChild(img);
    });
    updateTop();
    applyLayout();
  }

  function logoBacked() {
    const b = state.settings.logoBacking || 'design';
    return b === 'on' || (b === 'design' && !!(template && template.logoBacking));
  }

  /* ---------------- Swami's photo ---------------- */
  // Photos live in the "photos" folder on GitHub, listed in photos/index.json.
  let photoList = null;
  async function loadPhotos() {
    if (photoList) return photoList;
    try {
      const d = await (await fetch('photos/index.json', { cache: 'no-store' })).json();
      photoList = (d.photos || []).map(p => p.file).filter(Boolean);
    } catch { photoList = []; }
    return photoList;
  }
  const entryKeyOf = en => en ? (en.item ? 'i:' + en.item.key : 'c:' + en.custom.id) : '';
  let shuffleCache = { sig: '', list: [] };
  function shuffled(list, seed) {
    const sig = seed + '|' + list.length;
    if (shuffleCache.sig === sig) return shuffleCache.list;
    let a = seed >>> 0 || 1;
    const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    shuffleCache = { sig, list: out };
    return out;
  }
  // Which photo a slide shows ('' = none).
  function photoFor(p) {
    const ph = state.photo || {};
    if (!ph.on || !p || p.kind === 'title' || p.kind === 'darshan' || p.kind === 'fsvideo') return '';
    if (ph.mode !== 'each') return ph.file || '';
    const pin = (ph.pins || {})[entryKeyOf(p.en)];
    if (pin) return pin;
    if (!photoList) { loadPhotos().then(() => render()); return ''; }
    if (!photoList.length) return '';
    const order = shuffled(photoList, ph.seed || 1);
    if (p.live) { let h = 0; for (const ch of String(p.en.item.key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return order[h % order.length]; }
    return order[(p.vi || 0) % order.length];   // consecutive slides get different photos
  }
  function photoVisible(p) { return !!photoFor(p); }
  async function setPhoto(m) {
    const ph = cleanPhoto(state.photo);
    const p = pages[cur], key = p ? entryKeyOf(p.en) : '';
    if (m.mode) { ph.mode = m.mode === 'each' ? 'each' : 'same'; ph.on = true; }
    if (ph.mode === 'each') {
      const list = await loadPhotos();
      if (!list.length) { toast('No photos found. Upload them to the photos folder on GitHub (see SETUP.md).', true, 8000); return; }
      state.photo = ph;
      if (m.random) { ph.seed = Math.floor(Math.random() * 1e9) + 1; ph.pins = {}; ph.on = true; }   // a fresh mix for every slide
      if (m.step && key) {                                                                     // change just this slide's photo
        const now = photoFor({ ...p, en: p.en }) || list[0];
        const i = list.indexOf(now);
        ph.pins[key] = list[((i + m.step) % list.length + list.length) % list.length]; ph.on = true;
      }
      if (m.file && key) { ph.pins[key] = m.file; ph.on = true; }
      if (m.unpin && key) delete ph.pins[key];
      if (typeof m.on === 'boolean') ph.on = m.on;
      state.photo = cleanPhoto(ph);
      render(); saveState(true);
      return;
    }
    if (m.random || m.step || ((m.on || m.mode) && !ph.file && !m.file)) {
      const list = await loadPhotos();
      if (!list.length) { toast('No photos found. Upload them to the photos folder on GitHub (see SETUP.md).', true, 8000); return; }
      const i = list.indexOf(ph.file);
      if (m.step) ph.file = list[((i < 0 ? 0 : i + m.step) % list.length + list.length) % list.length];
      else { let n = Math.floor(Math.random() * list.length); if (list.length > 1 && list[n] === ph.file) n = (n + 1) % list.length; ph.file = list[n]; }
      ph.on = true;
    }
    if (m.file) { ph.file = m.file; ph.on = true; }
    if (typeof m.on === 'boolean') ph.on = m.on;
    state.photo = cleanPhoto(ph);
    render(); saveState(true);
  }
  // Where Swami's face is in each photo (photos/focus.json, % across and down), so cropped photos keep him in view.
  const photoFocus = {};
  let focusLoaded = false;
  function loadFocus() {
    if (focusLoaded) return; focusLoaded = true;
    fetch('photos/focus.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : {}).then(f => { Object.assign(photoFocus, f || {}); render(); }).catch(() => { });
  }
  function coverImg(img, W, H, file) {   // fill W × H with the picture, Swami's face in view
    const go = () => {
      const f = photoFocus[file] || [50, 30], nw = img.naturalWidth, nh = img.naturalHeight; if (!nw) return;
      const k = Math.max(W / nw, H / nh), w = nw * k, h = nh * k;
      let l = W / 2 - f[0] / 100 * w, t = H * 0.42 - f[1] / 100 * h;
      l = Math.min(0, Math.max(W - w, l)); t = Math.min(0, Math.max(H - h, t));
      Object.assign(img.style, { width: w + 'px', height: h + 'px', left: l + 'px', top: t + 'px' });
    };
    if (img.complete && img.naturalWidth) go(); else img.onload = go;
  }
  // area: null (the usual framed photo beside the words) or where Swami goes in a bhajan layout.
  // Swami's photo in the bhajan layouts.
  // Automatic: photos/focus.json says where Swami's face is in each photo and how tall it is. The photo fills Swami's
  // area (layout 3: the window's height, and the frame closes in around the photo), zoomed so his face is a steady size
  // (never blown up more than 1.5×), with his face a third of the way down and his hair in view.
  // By hand (control page → Live → Swami's photo → Adjust): zoom (100% = fills the area) and the point of the photo to
  // put in the middle. Kept per photo, for every layout, on every laptop.
  let photoNow = null;   // what the control page's Adjust shows: { file, manual, z, x, y }
  function photoFit(nw, nh, area, file) {
    const W = area.w, H = area.h, base = area.framed ? H / nh : Math.max(W / nw, H / nh);
    const man = (state.settings.photoFrames || {})[file];
    let k, cx, cy, ty;
    if (man) {
      k = base * Math.max(0.5, Math.min(3, (+man.z || 100) / 100)); cx = (+man.x || 50) / 100; cy = (+man.y || 40) / 100; ty = H / 2;
    } else {
      const f = photoFocus[file];
      if (f && f.length >= 3 && f[2] > 0) {
        const want = (area.framed ? 0.28 : 0.17) * H / (f[2] / 100 * nh);   // the face at a steady size
        k = Math.max(base, Math.min(want, Math.max(base, 1.5)));
        ty = Math.max(H * 0.36, f[2] / 100 * nh * k);                       // room above for his hair
      } else { k = base; ty = H * 0.36; }
      cx = (f ? f[0] : 50) / 100; cy = (f ? f[1] : 30) / 100;
    }
    const w = nw * k, h = nh * k;
    const pos = (size, room, c, at) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, at - c * size));
    const l = pos(w, W, cx, W / 2), t = pos(h, H, cy, ty);
    // the same framing in the Adjust sliders' terms: zoom against "fills the area", and the photo's point in the middle
    const z = Math.round(k / base * 100), x = Math.round(Math.max(0, Math.min(1, (W / 2 - l) / w)) * 100), y = Math.round(Math.max(0, Math.min(1, (H / 2 - t) / h)) * 100);
    return { w, h, l, t, z, x, y, manual: !!man };
  }
  function framePhoto(box, img, area, file) {
    const go = () => {
      const nw = img.naturalWidth, nh = img.naturalHeight; if (!nw) return;
      const W = area.w, H = area.h, f = photoFit(nw, nh, area, file);
      let { w, h, l, t } = f;
      photoNow = { file, manual: f.manual, z: f.z, x: f.x, y: f.y };
      if (area.framed) {   // the window closes in around the photo
        const bw = Math.min(w, W), bh = Math.min(h, H), bx = area.x + Math.max(0, l), by = area.y + Math.max(0, t);
        Object.assign(box.style, { left: bx + 'px', top: by + 'px', width: bw + 'px', height: bh + 'px' });
        l = Math.min(0, l); t = Math.min(0, t);
        img.style.maskImage = img.style.webkitMaskImage = '';
      } else {
        // soft edges on the photo's own sides wherever it stops short of the area's edge (only when zoomed out by hand)
        const fade = (dir, on) => `linear-gradient(${dir}, ${on ? 'transparent, #000 9%, #000 91%, transparent' : '#000, #000'})`;
        const gx = w < W - 1, gy = h < H - 1;
        img.style.maskImage = img.style.webkitMaskImage = gx || gy ? `${fade('to right', gx)}, ${fade('to bottom', gy)}` : '';
        img.style.maskComposite = 'intersect'; img.style.webkitMaskComposite = 'source-in';
      }
      Object.assign(img.style, { width: w + 'px', height: h + 'px', left: l + 'px', top: t + 'px' });
      broadcastStatus();
    };
    img.onload = go; if (img.complete) go();
  }
  function renderPhoto(p, area, videoShowing) {
    const box = $('#photo'), img = box.querySelector('img');
    let file = photoFor(p);
    if (area && videoShowing) file = '';   // in the bhajan layouts the photo stands in for the video
    const show = !!file;
    if (show) { const src = 'photos/' + file; if (img.getAttribute('src') !== src) img.src = src; }
    box.classList.toggle('on', show);
    stage.classList.toggle('ph-right', (videoSettings().videoSide || 'left') === 'right');
    box.classList.remove('fill', 'edge-l', 'edge-r', 'edge-both', 'framed');
    if (!(show && area)) photoNow = null;
    if (show && area) {
      loadFocus();
      box.classList.add('fill', area.framed ? 'framed' : 'edge-' + area.edge);
      Object.assign(box.style, { left: area.x + 'px', top: area.y + 'px', width: area.w + 'px', height: area.h + 'px', right: 'auto', transform: 'none' });
      framePhoto(box, img, area, file);
    } else {
      for (const k of ['left', 'top', 'width', 'height', 'right', 'transform']) box.style[k] = '';
      img.removeAttribute('style'); img.onload = null;
    }
    // layout 3's faded copy of the photo
    const fimg = $('#fade-img'), ffile = area && area.framed ? photoFor(p) : '';
    if (ffile) { const src = 'photos/' + ffile; if (fimg.getAttribute('src') !== src) fimg.src = src; coverImg(fimg, 1920, 1080, ffile); }
  }

  /* ---------------- arranging text and logos ---------------- */
  // Each design keeps its own offsets (and logo sizes), because what's underneath differs per design.
  const ARRANGE_LABEL = { photo: 'Swami’s photo', logo1: 'first logo', logo2: 'second logo', banner: 'top text', next: 'Next box', clock: 'clock',
    title: 'title slide text', lyrics: 'bhajan text', info: 'information text', card: 'short slide text',
    duoLyrics: 'bhajan text (layouts 2 and 3)', duoMeaning: 'meaning',
    lyricsL2: 'bhajan text (layout 2)', meaningL2: 'meaning (layout 2)', lyricsL3: 'bhajan text (layout 3)', meaningL3: 'meaning (layout 3)' };
  const duoKey = (what) => what + ((bhajanLayout(curPage()) || {}).L === 'L3' ? 'L3' : 'L2');   // lyricsL2, meaningL3, …
  let arranging = false, selKey = null, stageScale = 1;
  function textKey(p) {
    if (!p) return null;
    if (p.kind === 'title') return state.cover && coverSrc(state.cover) ? null : 'title';
    if (p.kind === 'lyrics') return slideEl.querySelector('.duo-lyr') ? duoKey('lyrics') : 'lyrics';
    if (p.kind === 'html' || p.kind === 'prose') return 'info';
    if (p.kind === 'card' || p.kind === 'image') return 'card';
    return null;
  }
  function layoutFor() {
    const all = state.settings.layouts || (state.settings.layouts = {});
    const id = template ? template.id : 'default';
    return all[id] || (all[id] = {});
  }
  function movables() {
    const out = [];
    document.querySelectorAll('#logos img.logo:not([hidden])').forEach(el => out.push([el.dataset.key, el]));
    const add = (key, sel) => { const el = $(sel); if (el && !el.hidden) out.push([key, el]); };
    add('banner', '#banner'); add('next', '#next-box'); add('clock', '#clock');
    if ($('#photo').classList.contains('on')) out.push(['photo', $('#photo')]);
    const tk = textKey(curPage()); const col = slideEl.querySelector('.duo-lyr') || slideEl.querySelector('.col');
    if (tk && col) out.push([tk, col]);
    const mc = slideEl.querySelector('.duo-mean'); if (mc) out.push([duoKey('meaning'), mc]);
    return out;
  }
  // A design can suggest where things go ("layout" in its design file); what people arrange themselves wins.
  function placeOf(key) {
    const L0 = layoutFor();
    const own = L0[key] || (/^(lyrics|meaning)L[23]$/.test(key) && L0[key.startsWith('lyrics') ? 'duoLyrics' : 'duoMeaning']);   // older saves
    if (own) return own;
    const d = template && template.layout && template.layout[key];
    return d ? { dx: d.dx || 0, dy: d.dy || 0, s: d.s || 1 } : { dx: 0, dy: 0, s: 1 };
  }
  function applyLayout() {
    for (const [key, el] of movables()) {
      const o = placeOf(key);
      el.style.translate = (o.dx || o.dy) ? `${o.dx || 0}px ${o.dy || 0}px` : '';
      el.style.scale = o.s && o.s !== 1 ? String(o.s) : '';
      el.classList.toggle('movable', arranging);
      el.classList.toggle('selected', arranging && key === selKey);
      el.dataset.arrangeKey = key;
    }
  }
  function setArrange(on) {
    arranging = on;
    document.body.classList.toggle('arranging', on);
    $('#arrange-bar').hidden = !on;
    if (on) document.body.classList.remove('idle');
    selKey = null; updateArrangeBar(); applyLayout(); broadcastStatus();
  }
  function updateArrangeBar() {
    $('#arrange-sel').textContent = selKey ? `Selected: ${ARRANGE_LABEL[selKey]}` : 'Click an item to select it, drag to move.';
    $('#arrange-reset').disabled = !selKey;
    document.querySelectorAll('[data-arrange-size]').forEach(b => { b.disabled = !selKey; });
  }
  function nudge(key, dx, dy, ds) {
    queueMicrotask(broadcastStatus);
    const L = layoutFor(), o = L[key] || (L[key] = { ...placeOf(key) });
    o.dx = Math.round((o.dx || 0) + dx); o.dy = Math.round((o.dy || 0) + dy);
    if (ds) o.s = Math.max(0.4, Math.min(3, Math.round(((o.s || 1) + ds) * 100) / 100));
    applyLayout();
  }
  let arrangeSaveTimer = null;
  function saveArrange() { clearTimeout(arrangeSaveTimer); arrangeSaveTimer = setTimeout(() => saveState(true), 500); }
  let drag = null;
  stage.addEventListener('pointerdown', e => {
    if (!arranging) return;
    const el = e.target.closest('[data-arrange-key].movable');
    if (!el) { selKey = null; updateArrangeBar(); applyLayout(); return; }
    e.preventDefault();
    selKey = el.dataset.arrangeKey; updateArrangeBar(); applyLayout(); broadcastStatus();
    const o = placeOf(selKey);
    drag = { key: selKey, x: e.clientX, y: e.clientY, dx: o.dx || 0, dy: o.dy || 0 };
    stage.setPointerCapture(e.pointerId);
  });
  // The Arrange bar keeps out of the way: it moves to the bottom of the screen while the pointer is near the top
  // (the title and logos), and back to the top otherwise.
  document.addEventListener('pointermove', e => {
    if (!arranging || drag || e.target.closest('#arrange-bar')) return;
    $('#arrange-bar').classList.toggle('at-bottom', e.clientY < window.innerHeight * 0.3);
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    const L = layoutFor(), o = L[drag.key] || (L[drag.key] = { ...placeOf(drag.key) });
    o.dx = Math.round(drag.dx + (e.clientX - drag.x) / stageScale);
    o.dy = Math.round(drag.dy + (e.clientY - drag.y) / stageScale);
    applyLayout();
  });
  stage.addEventListener('pointerup', () => { if (drag) { drag = null; saveArrange(); broadcastStatus(); } });
  stage.addEventListener('wheel', e => {
    if (!arranging) return;
    const el = e.target.closest('[data-arrange-key].movable');
    if (!el) return;
    e.preventDefault(); selKey = el.dataset.arrangeKey; updateArrangeBar();
    nudge(selKey, 0, 0, e.deltaY < 0 ? 0.05 : -0.05); saveArrange();
  }, { passive: false });
  function arrangeKey(e) {
    const k = e.key, step = e.shiftKey ? 20 : 4;
    if (k === 'Escape' || k === 'Enter') { setArrange(false); return true; }
    if (k === 'PageDown') { go(cur + 1); applyLayout(); return true; }
    if (k === 'PageUp') { go(cur - 1); applyLayout(); return true; }
    if (!selKey) return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k);
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[k]) { nudge(selKey, ...moves[k]); saveArrange(); return true; }
    if (k === '+' || k === '=') { nudge(selKey, 0, 0, 0.05); saveArrange(); return true; }
    if (k === '-' || k === '_') { nudge(selKey, 0, 0, -0.05); saveArrange(); return true; }
    return false;
  }
  $('#arrange-bar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.arrange;
    if (a === 'done') setArrange(false);
    if (a === 'prev') { go(cur - 1); applyLayout(); }
    if (a === 'next') { go(cur + 1); applyLayout(); }
    if (a === 'reset' && selKey) { delete layoutFor()[selKey]; applyLayout(); saveArrange(); }
    if (a === 'reset-all' && confirm('Put every text and logo back where the design places them?')) { state.settings.layouts[template.id] = {}; applyLayout(); saveArrange(); }
    if (b.dataset.arrangeSize && selKey) { nudge(selKey, 0, 0, +b.dataset.arrangeSize); saveArrange(); }
  });

  /* settings changed from the control page */
  const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS).filter(k => k !== 'saiUrl' && k !== 'layouts' && k !== 'photoFrames');
  function cleanSettings(v) {
    const out = {};
    for (const k of SETTING_KEYS) {
      if (!(k in (v || {}))) continue;
      const d = DEFAULT_SETTINGS[k], x = v[k];
      out[k] = typeof d === 'number' ? (Number.isFinite(+x) ? +x : d) : typeof d === 'boolean' ? !!x : String(x ?? '');
    }
    if ('maxLines' in out) out.maxLines = Math.max(4, Math.min(20, out.maxLines));
    if ('nextPos' in out) out.nextPos = out.nextPos === 'other' || out.nextPos === 'video' ? 'other' : 'words';
    if ('bhajanLayout' in out && !['L1', 'L2', 'L3'].includes(out.bhajanLayout)) out.bhajanLayout = 'L1';
    if ('layoutFlip' in out) out.videoSide = out.layoutFlip ? 'right' : 'left';   // one switch flips every slide
    return out;
  }
  async function applySettings(values) {
    const s = state.settings, vals = cleanSettings(values);
    const tplChanged = vals.template && vals.template !== s.template;
    Object.assign(s, vals);
    player.configure(s.videos); aarthi.configure(); renderLogos(); renderOverlays();
    if (tplChanged) { lastBg = ''; await applyTemplate(s.template); }
    afterEditNoSave(); saveState(true);
  }

  /* ---------------- backup (download / restore from the control page) ---------------- */
  function backupData() { stashDeckData(); return JSON.parse(JSON.stringify(state)); }
  async function restoreBackup(data) {
    if (!data || !data.settings) throw new Error('This file isn’t a slides backup.');
    mergeState(data);
    player.configure(state.settings.videos); aarthi.configure(); renderLogos(); renderOverlays(); lastBg = ''; await applyTemplate(state.settings.template); await loadDeck(true);
    afterEdit(); toast('Backup restored.', false, 2500);
  }

  /* ---------------- reload ---------------- */
  async function applySharedChanges(before = template && template.id) {
    player.configure(state.settings.videos); aarthi.configure(); renderLogos(); renderOverlays();
    if (state.settings.template !== before || !designCache[state.settings.template]) { lastBg = ''; await applyTemplate(state.settings.template); }
    await loadMappedDesigns();
  }
  async function reload() {
    const keep = pages[cur] && pages[cur].en;
    toast('Reloading from Sai Rhythms…', false, 20000);
    const urlBefore = state.settings.saiUrl;
    await loadState();           // settings, edits and added slides saved from another tab or laptop
    await applySharedChanges();
    if (deckKey(urlBefore) !== deckKey(state.settings.saiUrl)) deck = null;
    const ok = await loadDeck(true);
    if (!ok) return;
    build();
    let idx = -1;
    if (keep) idx = pages.findIndex(p => (keep.item && p.en.item && p.en.item.key === keep.item.key) || (keep.custom && p.en.custom && p.en.custom.id === keep.custom.id));
    cur = idx >= 0 ? idx : Math.min(cur, Math.max(0, pages.length - 1));
    render();
  }

  /* ---------------- input ---------------- */
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => toast('Full screen was blocked. Press F11 instead.', true));
  }
  $('#viewport').addEventListener('click', e => {
    if (arranging) return;
    if (live == null && pages[cur] && pages[cur].kind === 'fsvideo' && aarthi.muted && aarthi.wantSound) { aarthi.soundOn(); return; }
    if (e.target.closest('.scroller')) return;   // clicking inside the words shouldn't jump away (use ↑/↓ to scroll them)
    if (e.clientX < window.innerWidth * 0.25) prevSlide(); else nextSlide();
  });
  // ↑/↓ scroll the bhajan words only while the mouse pointer is over the words box; anywhere else they are
  // left to the page. (The control page's scroll buttons always work.)
  let pointerAt = null;
  const trackPointer = e => { pointerAt = [e.clientX, e.clientY]; };
  document.addEventListener('pointermove', trackPointer, { passive: true });
  document.addEventListener('pointerdown', trackPointer, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { pointerAt = null; });
  window.addEventListener('blur', () => { pointerAt = null; });
  function pointerOnWords() {
    if (!pointerAt) return false;
    const el = document.elementFromPoint(pointerAt[0], pointerAt[1]);
    return !!(el && el.closest('#slide .panel, #slide .scroller'));
  }
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, textarea, select')) return;
    if (arranging) { if (arrangeKey(e)) e.preventDefault(); return; }
    const k = e.key;
    if (k === 'l' || k === 'L') { setArrange(true); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') {   // ↑/↓ only scroll the words, and only with the mouse over them
      if (pointerOnWords()) { e.preventDefault(); scrollWords(k === 'ArrowDown' ? 1 : -1); }
    }
    else if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); nextSlide(); }   // ←/→ only change slides
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prevSlide(); }
    else if (k === 'Home') go(0);
    else if (k === 'End') go(pages.length - 1);
    else if (k === 'r' || k === 'R') reload();
    else if (k === 'e' || k === 'E') openControls();
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'b' || k === 'B' || k === '.') { blackout = !blackout; $('#blackout').hidden = !blackout; }
    else if (k === 'v' || k === 'V') { videoForced = !videoForced; render(); toast(videoForced ? 'Darshan video on.' : 'Darshan video off for now.', false, 2000); }
    else if (k === '+' || k === '=' || k === 'Add') { e.preventDefault(); setZoom(zoom + 0.1); }
    else if (k === '-' || k === '_' || k === 'Subtract') { e.preventDefault(); setZoom(zoom - 0.1); }
    else if (k === '0') setZoom(1);
    else if (k === 'c' || k === 'C') openControls();
    else if (k === 'p' || k === 'P') setPhoto({ on: !(state.photo && state.photo.on) });
    else if (k === 'Escape') { if (live) endLive(); }
  });

  window.addEventListener('storage', async e => {
    if (e.key !== LS.state || !e.newValue) return;
    try {
      const urlBefore = state.settings.saiUrl;
      mergeState(JSON.parse(e.newValue));
      await applySharedChanges();
      if (deckKey(urlBefore) !== deckKey(state.settings.saiUrl)) await loadDeck(true);
      afterEditNoSave();
    } catch { /* ignore */ }
  });
  function afterEditNoSave() {
    const keep = pages[cur] && pages[cur].en;
    build();
    let idx = -1;
    if (keep) idx = pages.findIndex(p => (keep.item && p.en.item && p.en.item.key === keep.item.key) || (keep.custom && p.en.custom && p.en.custom.id === keep.custom.id));
    cur = idx >= 0 ? idx : Math.min(cur, Math.max(0, pages.length - 1));
    render();
  }

  /* ---------------- control page link ---------------- */
  // The control page (the site's main address, index.html) talks to this window through a BroadcastChannel (same browser, instant).
  const myId = Math.random().toString(36).slice(2, 9);
  // closing (or reloading) this window tells the control page at once, instead of it noticing a few seconds later
  let leaving = false;
  window.addEventListener('pagehide', () => { leaving = true; try { chan && chan.postMessage({ type: 'bye', id: myId }); } catch { } });
  window.addEventListener('pageshow', e => { if (e.persisted) { leaving = false; broadcastStatus(); } });
  document.addEventListener('visibilitychange', () => broadcastStatus());
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('bhajan-slides') : null;
  function slideListForControl() {
    const out = []; let last = null;
    pages.forEach((p, i) => {
      if (p.en === last) return; last = p.en;
      const it = p.en.item, c = p.en.custom;
      out.push({ i, key: entryKeyOf(p.en), title: it ? it.title : (c.title || (c.type === 'darshan' ? 'Darshan video' : 'Added slide')), section: it ? it.slot : (c.slot || ''), song: !!(it && it.isSong), singer: it && it.isSong ? it.singer : '', pitch: it && it.isSong ? it.pitch : '', added: !!c });
    });
    return out;
  }
  function broadcastStatus() {
    if (!chan || leaving) return;
    const p = curPage();
    const title = p ? (p.en.item ? p.en.item.title : (p.en.custom.title || 'Added slide')) : '';
    chan.postMessage({
      type: 'status', id: myId, fullscreen: !!document.fullscreenElement, visible: document.visibilityState === 'visible', at: Date.now(), boot,
      cur, total: pages.length, title, next: p && p.next ? { title: p.next.title, singer: p.next.isSong ? p.next.singer : '', pitch: p.next.isSong ? p.next.pitch : '' } : null,
      next2: p && p.next2 ? { title: p.next2.title, singer: p.next2.isSong ? p.next2.singer : '', pitch: p.next2.isSong ? p.next2.pitch : '' } : null,
      scroll: !!scroller(), blackout, video: videoForced, zoom,
      deck: model ? { name: model.name, date: model.date } : null, saiUrl: state.settings.saiUrl,
      banner: state.banner || '', ticker: cleanTicker(state.ticker), titleSlide: titleSlideInfo(), list: slideListForControl(),
      settings: { ...state.settings, layouts: undefined }, templates: templates.map(t => ({ id: t.id, name: t.name })), arranging,
      designMap: cleanDesignMap(state.designMap),
      rangeState: (cleanDesignMap(state.designMap).ranges).map(r => !!rangeSpan(r)),
      currentDesign: pages[cur] ? designIdFor(pages[cur]) : state.settings.template,
      live: live ? { id: live.id, title: live.title } : null, liveQueue: liveQueue.map(q => ({ id: q.id, title: q.title, singer: q.singer || '', pitch: q.pitch || '' })),
      photo: { ...cleanPhoto(state.photo), pins: undefined, current: photoFor(pages[cur]) || '',
               pinned: !!(pages[cur] && ((state.photo && state.photo.pins) || {})[entryKeyOf(pages[cur].en)]), frame: photoNow },
      arrangeKeys: arranging ? movables().map(([k]) => ({ key: k, label: ARRANGE_LABEL[k] })) : [], selKey,
      arrangeSel: arranging && selKey ? placeOf(selKey) : null,
      relay: !!RELAY, hasPin: !!lsGet(LS.pin, ''), saveNote: lastSaveNote,
      scrollPos: (() => { const s = scroller(); return s ? { up: s.scrollTop > 4, down: s.scrollTop + s.clientHeight < s.scrollHeight - 4 } : null; })(),
      edList: editorList(), deckDate: model && model.date ? model.date : '',
      aarthi: { here: aarthi.here, state: aarthi.state, err: aarthi.err, muted: aarthi.muted, wantSound: aarthi.wantSound,
        // the Aarthi is switched on but this deck has no "Om Jai Jagadeesha Hare" slide to put it after
        noAnchor: !!(model && aarthiClip() && !pages.some(p => p.en.aarthi && p.en.custom.autoName === 'Aarthi')),
        autos: ['Aarthi', 'Sai Gayatri'].map(name => ({ name, slide: pages.findIndex(p => p.en.aarthi && p.en.custom.autoName === name) })).filter(v => v.slide >= 0),
        title: aarthi.here && pages[cur] && pages[cur].en.custom ? (pages[cur].en.custom.title || 'Video') : '' },
      layout: (() => { const l = bhajanLayout(curPage()); return !l ? '' : l.wanted === 'L2' ? 'L2-no-meaning' : l.L; })(),
    });
  }
  if (chan) chan.onmessage = async ev => {
    const m = ev.data || {};
    if (m.type === 'hello') { broadcastStatus(); return; }
    if (m.type !== 'cmd' || (m.target && m.target !== myId)) return;
    switch (m.cmd) {
      case 'next': nextSlide(); break;
      case 'prev': prevSlide(); break;
      case 'scroll': scrollWords(m.dir > 0 ? 1 : -1, true); break;
      case 'aarthi': aarthi.command(m.act); break;
      case 'edHide': { const en = findEntry(m.key); if (en) toggleHidden(en); break; }
      case 'edGoto': gotoEntry(m.key); break;
      case 'edGet': chan.postMessage({ type: 'edData', req: m.req, data: editData(m.key) }); return;
      case 'edSaveCustom': saveCustom(m); break;
      case 'edSaveItem': saveItem(m); break;
      case 'edResetItem': resetItem(m.key); break;
      case 'edDelete': deleteCustom(m.key); break;
      case 'edMove': moveCustom(m.key, m.dir); break;
      case 'backupGet': chan.postMessage({ type: 'backup', req: m.req, data: backupData() }); return;
      case 'backupRestore':
        try { await restoreBackup(m.data); chan.postMessage({ type: 'backupDone', req: m.req, ok: true }); }
        catch (err) { chan.postMessage({ type: 'backupDone', req: m.req, ok: false, error: err.message }); }
        break;
      case 'goto': go(+m.i || 0); break;
      case 'gotoTitle': { const t = pages.findIndex(p => p.kind === 'title'); if (t >= 0) go(t); else toast('The title slide is turned off in Settings.', false, 3000); break; }
      case 'blackout': blackout = !blackout; $('#blackout').hidden = !blackout; break;
      case 'video': videoForced = !videoForced; render(); break;
      case 'reload': await reload(); break;
      case 'larger': setZoom(zoom + 0.1); break;
      case 'smaller': setZoom(zoom - 0.1); break;
      case 'ticker': state.ticker = cleanTicker(m.ticker); renderOverlays(); fitText(); saveState(true); break;
      case 'banner':
        state.banner = String(m.banner || '').trim();
        if ('bannerAll' in m) state.settings.bannerAll = String(m.bannerAll || '').trim();
        if ('bannerOn' in m) state.settings.bannerOn = m.bannerOn !== false;
        renderOverlays(); render(); saveState(true); break;
      case 'deckUrl': {
        const url = String(m.url || '').trim();
        if (!url || deckKey(url) === deckKey(state.settings.saiUrl)) { await reload(); break; }
        switchDeck(url); deck = null; renderOverlays();
        await loadDeck(true); afterEditNoSave(); go(0); saveState(true);
        break;
      }
      case 'settings': videoPreview = null; await applySettings(m.settings || {}); break;
      case 'videoPreview': videoPreview = { ...state.settings, ...cleanSettings(m.settings || {}) }; render(); break;
      case 'videoPreviewEnd': videoPreview = null; render(); break;
      case 'arrange': setArrange(m.on ?? !arranging); break;
      case 'arrangeSelect': if (arranging) { selKey = m.key || null; updateArrangeBar(); applyLayout(); } break;
      case 'arrangeMove': if (arranging && selKey) { nudge(selKey, +m.dx || 0, +m.dy || 0, +m.ds || 0); saveArrange(); } break;
      case 'arrangeReset':
        if (!arranging) break;
        if (m.all) state.settings.layouts[template.id] = {}; else if (selKey) delete layoutFor()[selKey];
        applyLayout(); saveArrange(); break;
      case 'arrangeSlide': if (arranging) { go(cur + (m.dir > 0 ? 1 : -1)); applyLayout(); } break;
      case 'photo': await setPhoto(m); break;
      case 'photoFrame': {   // framing one photo by hand (frame: { z, x, y }), or back to automatic (frame: null)
        const fr = state.settings.photoFrames = { ...(state.settings.photoFrames || {}) };
        const file = String(m.file || ''); if (!file) break;
        if (m.frame) fr[file] = { z: Math.max(50, Math.min(300, +m.frame.z || 100)), x: Math.max(0, Math.min(100, +m.frame.x || 0)), y: Math.max(0, Math.min(100, +m.frame.y || 0)) };
        else delete fr[file];
        render(); if (m.save) saveState(true);
        break;
      }
      case 'designRanges': await setDesignRanges(m); break;
      case 'liveSong': projectSong(m.song); break;
      case 'liveEnd': endLive(); break;
      case 'liveQueue': liveQueue = Array.isArray(m.queue) ? m.queue.slice(0, 20) : []; render(); break;
      case 'titleSlide': setTitleSlide(m.titleSlide || {}); afterEditNoSave(); saveState(true); break;
      case 'pin': lsSet(LS.pin, String(m.pin || '')); lastSaveNote = 'Sharing…'; saveState(true); break;
    }
    broadcastStatus();
  };
  document.addEventListener('fullscreenchange', () => broadcastStatus());
  document.addEventListener('visibilitychange', () => broadcastStatus());
  function openControls() {
    // Usually the control page opened this window: bring that one forward instead of opening a second one.
    try { if (window.opener && !window.opener.closed && window.opener.location.origin === location.origin) { window.opener.focus(); toast('The control page is in the window that opened these slides.', false, 4000); return; } } catch { /* not ours */ }
    const w = window.open('./', 'bhajan-controls', 'width=560,height=900');
    if (!w) toast('Your browser blocked the new window. Open srisathyasaipgh.github.io in a new window instead.', true, 9000);
  }

  // Changes saved on another laptop (or from a phone) reach this screen within about 20 seconds.
  async function pollShared() {
    if (!RELAY || arranging || saveTimer && Date.now() - lastLocalSave < 3000) return;
    try {
      const data = await relayGet({ action: 'state' });
      if (!data.state) return;
      const incoming = JSON.stringify(data.state);
      if (incoming === lastShared) return;
      lastShared = incoming;
      await useShared(data.state, true);
    } catch { /* try again next time */ }
  }
  // Settings saved on another laptop (or since this one last opened): apply them to the slides showing now.
  async function useShared(shared, announce) {
    const urlBefore = state.settings.saiUrl, tplBefore = template && template.id;
    mergeState(shared); lsSet(LS.state, state);
    await applySharedChanges(tplBefore);
    if (deckKey(urlBefore) !== deckKey(state.settings.saiUrl)) await loadDeck(announce);
    afterEditNoSave();
  }
  let lastLocalSave = 0;
  if (RELAY) setInterval(pollShared, 20000);

  let idleTimer = null;
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!arranging) document.body.classList.add('idle'); }, 2500);
  }
  ['mousemove', 'mousedown', 'touchstart'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));

  function scaleStage() {
    const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stageScale = s;
    stage.style.transform = `translate(${(window.innerWidth - 1920 * s) / 2}px, ${(window.innerHeight - 1080 * s) / 2}px) scale(${s})`;
  }
  window.addEventListener('resize', scaleStage);

  /* ---------------- start ---------------- */
  // How long opening the slides took (shown at the bottom of the control page): ms after the window opened.
  const boot = { shown: 0, from: '', shared: 0, deck: 0 };
  async function start() {
    const ms = () => Math.round(performance.now());   // since the window started opening
    scaleStage();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) stage.classList.add('no-motion');
    // 1. What this laptop already has: its last copy of the settings and of this deck.
    const local = lsGet(LS.state, null);
    if (local) mergeState(local);
    const copy = lsGet(LS.deck, null), haveCopy = !!(RELAY && copy && copy.raw && deckKey(copy.url) === deckKey(state.settings.saiUrl));
    if (haveCopy) deck = copy;
    // 2. Asked for at the same time: the shared settings and (if there's no copy) the deck.
    const sharedP = RELAY ? relayGet({ action: 'state' }).then(d => ({ d }), e => ({ e })) : null;
    const deckP = haveCopy ? null : loadDeck(false);
    await loadTemplates();
    await applyTemplate(state.settings.template);
    if (deckP) await deckP;
    player.configure(state.settings.videos); aarthi.configure();
    renderLogos(); renderOverlays();
    build(); render();
    $('#loading').remove();
    boot.shown = ms(); boot.from = haveCopy ? 'copy' : 'fresh';
    wake(); broadcastStatus();
    toast('Slides ready. Press F for full screen, C for the control page.', false, 6000);
    // the words are fitted again once the design's fonts have arrived (they can change the size slightly)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => render()).catch(() => { });
    // 3. Bring the slides up to date as the answers come in.
    if (sharedP) {
      const r = await sharedP;
      if (r.e) toast('Could not load the shared slide settings, so this laptop’s last copy is being used. ' + r.e.message, true, 8000);
      else if (r.d.state) { const inc = JSON.stringify(r.d.state); if (inc !== lastShared) { lastShared = inc; await useShared(r.d.state, false); } }
      boot.shared = ms(); broadcastStatus();
    }
    if (haveCopy && deckKey(deck && deck.url) === deckKey(state.settings.saiUrl)) {
      const before = JSON.stringify(deck.raw);
      await loadDeck(false);
      if (deck && JSON.stringify(deck.raw) !== before) afterEditNoSave();
      boot.deck = ms(); broadcastStatus();
    }
  }
  start();
})();
