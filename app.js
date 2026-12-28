
(async function() {
  const STORAGE_KEY = 'tcm_pass_june_v2_state';
  const SYNC_CFG_KEY = 'tcm_pass_june_v2_gist_cfg';
  const TOTAL_PAGES = 30;
  let CHAPTERS = [];
  let EXAMS = [];
  let MEDIA = {};
  let CHEATSHEET = '';

  // Auto-detect GitHub Pages owner/repo when hosted on *.github.io
  function detectGitHubRepo() {
    const host = window.location.hostname || '';
    if (host.endsWith('.github.io')) {
      const owner = host.replace('.github.io', '');
      const segs = (window.location.pathname || '/').split('/').filter(Boolean);
      const repo = segs.length > 0 ? segs[0] : `${owner}.github.io`;
      return `${owner}/${repo}`;
    }
    return '';
  }

  // Render light Markdown syntax (bold, italic, inline code, pipe tables, lists) while preserving existing HTML tags
  function mdInlineToHtml(text) {
    if (!text) return '';
    let s = String(text).trim();
    // If block already contains HTML table, leave structure intact and only convert **bold** if present
    if (/<table\b/i.test(s)) {
      return s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    }
    // Convert Markdown pipe table blocks to <table class="mini-table">
    const lines = s.split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      if (lines[i].trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
        const headerCells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim());
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          bodyRows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim()));
          i++;
        }
        let tbl = '<div class="table-wrap"><table class="mini-table"><thead><tr>' +
          headerCells.map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
          bodyRows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') +
          '</tbody></table></div>';
        out.push(tbl);
        continue;
      }
      out.push(lines[i]);
      i++;
    }
    s = out.join('\n');
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    if (!/<(div|table|ul|ol|p|br)\b/i.test(s)) {
      s = s.replace(/\n/g, '<br>');
    }
    return s;
  }

  function parseChapterMarkdown(mdText, meta) {
    const ch = Object.assign({}, meta, { zero_base_intro: '', cards: [] });
    const text = String(mdText || '').replace(/\r\n/g, '\n');
    const introMatch = text.match(/##\s*零基礎導讀\s*\n([\s\S]*?)(?=\n---|\n##\s*卡片｜|$)/);
    if (introMatch) ch.zero_base_intro = introMatch[1].trim();

    const cardRegex = /##\s*卡片｜([^｜\n]+)｜([^\n]+)\n([\s\S]*?)(?=\n---\s*\n##\s*卡片｜|\n##\s*卡片｜|$)/g;
    let m;
    while ((m = cardRegex.exec(text)) !== null) {
      const cid = m[1].trim();
      const title = m[2].trim();
      let body = m[3].replace(/\n---\s*$/, '').trim();
      let hot_badge = '';
      const hotM = body.match(/^>\s*考頻：([^\n]+)/m);
      if (hotM) {
        hot_badge = hotM[1].trim();
        body = body.replace(/^>\s*考頻：[^\n]+\n?/, '').trim();
      }
      const getSec = (name) => {
        const re = new RegExp(`###\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n###\\s|$)`);
        const sm = body.match(re);
        return sm ? sm[1].trim() : '';
      };
      ch.cards.push({
        id: cid,
        title,
        hot_badge,
        formula_line: getSec('秒殺公式'),
        plain_logic: getSec('零基礎白話病機'),
        original_text: getSec('古文原文與題眼'),
        herbs_or_table: getSec('藥組與對照表'),
        trap: getSec('國考高頻陷阱'),
      });
    }
    return ch;
  }

  function serializeChapterToMarkdown(ch) {
    const lines = [
      `# ${ch.num}｜${ch.title}`,
      '',
      '## 零基礎導讀',
      (ch.zero_base_intro || '').trim(),
      ''
    ];
    (ch.cards || []).forEach(c => {
      lines.push('---', '', `## 卡片｜${c.id}｜${c.title}`);
      if (c.hot_badge) lines.push(`> 考頻：${c.hot_badge}`);
      lines.push('', '### 秒殺公式', (c.formula_line || '').trim(), '');
      lines.push('### 零基礎白話病機', (c.plain_logic || '').trim(), '');
      if (c.original_text) lines.push('### 古文原文與題眼', c.original_text.trim(), '');
      if (c.herbs_or_table) lines.push('### 藥組與對照表', c.herbs_or_table.trim(), '');
      if (c.trap) lines.push('### 國考高頻陷阱', c.trap.trim(), '');
    });
    return lines.join('\n').trim() + '\n';
  }

  const SUBJECT_TO_CHAPTER_PAGE = {
    '中醫診斷學': 2, '中醫證治學': 5, '中醫內科學': 5,
    '金匱要略': 7, '溫病學': 11,
    '中醫眼科學': 15, '中醫耳鼻喉科學': 17, '中醫五官科學': 15,
    '中醫傷科學': 18, '中醫外科學': 22, '中醫婦科學': 24, '傷寒論': 26
  };

  function getDefaultDates() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const examYear = (m > 5 || (m === 5 && now.getDate() >= 30)) ? y + 1 : y;
    const pad = n => String(n).padStart(2, '0');
    return {
      start: `${y}-${pad(m)}-${pad(now.getDate())}`,
      exam: `${examYear}-05-30`
    };
  }

  function defaultState() {
    const d = getDefaultDates();
    return {
      updatedAt: 0,
      currentPage: 1,
      startDate: d.start,
      examDate: d.exam,
      lights: {},        // { chId or cardId: 'red'|'yellow'|'green' }
      reviewDue: {},     // { chId or cardId: 'YYYY-MM-DD' }
      examAns: {},       // { qId: { pick: 'A', ok: true/false } }
      wrongBook: {},     // { qId: true }
      roundChecks: {},   // { 'r1-ch01': true }
      dailyDone: {},     // { taskId: 'YYYY-MM-DD' }
      restDays: {},      // { 'YYYY-MM-DD': true }
      highlights: [],    // [{ id, pageId, pageNum, text, prefix, suffix }]
      dismissedMarks: {}, // { 'ch06:m0': true }
      cardEdits: {},     // { 'intro:ch01' or 'card:c01-1': {...} }
      studyTime: {},     // { chId: seconds }
      annotations: []
    };
  }

  function addDaysStr(baseStr, delta) {
    const d = new Date(baseStr + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  }

  function getItemMeta(id) {
    const ch = CHAPTERS.find(c => c.id === id);
    if (ch) return { title: `${ch.num}｜${ch.title}`, page: ch.page, cardId: '' };
    for (const c of CHAPTERS) {
      const card = c.cards.find(k => k.id === id);
      if (card) return { title: `${c.num}・${card.title}`, page: c.page, cardId: `card-${card.id}` };
    }
    return null;
  }

  function getTodayStr() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
  }

  // Build 38-day 3-round relaxed mission queue (chapters + question count, no time pressure)
  function buildDailyQueue() {
    const q = [];
    const r1Plan = [
      { d: 1, chs: ['ch01','ch02'], sub: '中醫診斷學', qCnt: 20 },
      { d: 2, chs: ['ch03','ch04','ch05'], sub: '中醫證治學', qCnt: 15 },
      { d: 3, chs: ['ch06','ch07'], sub: '金匱要略', qCnt: 15 },
      { d: 4, chs: ['ch08','ch09'], sub: '金匱要略', qCnt: 20 },
      { d: 5, chs: ['ch10','ch11'], sub: '溫病學', qCnt: 20 },
      { d: 6, chs: ['ch12','ch13'], sub: '溫病學', qCnt: 25 },
      { d: 7, chs: ['ch14','ch15','ch16'], sub: '中醫五官科學', qCnt: 15 },
      { d: 8, chs: ['ch17','ch18'], sub: '中醫傷科學', qCnt: 20 },
      { d: 9, chs: ['ch19','ch20'], sub: '中醫傷科學', qCnt: 15 },
      { d: 10, chs: ['ch21','ch22','ch23'], sub: '中醫外科學', qCnt: 15 },
      { d: 11, chs: ['ch24','ch25','ch26'], sub: '中醫婦科學', qCnt: 15 },
    ];
    r1Plan.forEach(p => {
      const chObjs = p.chs.map(id => CHAPTERS.find(c => c.id === id)).filter(Boolean);
      const chLabels = chObjs.map(c => c.num).join(' ＋ ');
      q.push({
        id: `r1-day${p.d}`,
        round: 1,
        roundLabel: `第 1 輪｜Day ${p.d} / 11`,
        title: `今日講義：${chLabels} ＋ 寫「${p.sub}」近 5 年真題 ${p.qCnt} 題`,
        desc: `照自己步調讀完以下章節並標記紅黃綠燈，再去刷題艙補寫 ${p.qCnt} 題真題即可打卡！`,
        chLinks: chObjs.map(c => ({ label: `📖 ${c.num} ${c.title.split('｜')[0]}`, page: c.page })),
        actionLabel: `🎯 去寫 ${p.sub} 真題 ${p.qCnt} 題`,
        gotoPage: 28,
        arenaPreset: { era: 'recent5', subject: p.sub, session: 'ALL', pageIdx: 0 }
      });
    });

    const r2Plan = [
      { sub: '中醫診斷學', label: '中診近 5 年真題 — 第 1 回', qCnt: 40, pi: 0 },
      { sub: '中醫診斷學', label: '中診近 5 年真題 — 第 2 回', qCnt: 40, pi: 3 },
      { sub: '中醫證治學', label: '中證與內科近 5 年真題', qCnt: 45, pi: 0 },
      { sub: '金匱要略', label: '金匱要略近 5 年真題 — 上半', qCnt: 35, pi: 0 },
      { sub: '金匱要略', label: '金匱要略近 5 年真題 — 下半', qCnt: 35, pi: 2 },
      { sub: '溫病學', label: '溫病學近 5 年真題 — 上半', qCnt: 35, pi: 0 },
      { sub: '溫病學', label: '溫病學近 5 年真題 — 下半', qCnt: 35, pi: 2 },
      { sub: '中醫五官科學', label: '五官科近 5 年真題 — 上半', qCnt: 40, pi: 0 },
      { sub: '中醫五官科學', label: '五官科近 5 年真題 — 下半', qCnt: 40, pi: 3 },
      { sub: '中醫傷科學', label: '傷科近 5 年真題 — 第 1 回', qCnt: 45, pi: 0 },
      { sub: '中醫傷科學', label: '傷科近 5 年真題 — 第 2 回', qCnt: 45, pi: 3 },
      { sub: '中醫傷科學', label: '傷科近 5 年真題 — 第 3 回', qCnt: 45, pi: 6 },
      { sub: '中醫外科學', label: '外科近 5 年真題全回', qCnt: 45, pi: 0 },
      { sub: '中醫婦科學', label: '婦科近 5 年真題全回', qCnt: 45, pi: 0 },
      { sub: '傷寒論', label: '傷寒論近 5 年高頻真題', qCnt: 35, pi: 0 },
    ];
    r2Plan.forEach((p, i) => {
      q.push({
        id: `r2-day${i+1}`,
        round: 2,
        roundLabel: `第 2 輪｜真題實戰 ${i+1} / 15`,
        title: `${p.label} — 建議寫 ${p.qCnt} 題`,
        desc: `前往刷題艙專刷近 5 年「${p.sub}」，答錯自動收入錯題本並點回講義補強。`,
        actionLabel: `🎯 去刷 ${p.qCnt} 題真題`,
        gotoPage: 28,
        arenaPreset: { era: 'recent5', subject: p.sub, session: 'ALL', pageIdx: p.pi }
      });
    });

    for (let k = 1; k <= 12; k++) {
      q.push({
        id: `r3-sprint-${k}`,
        round: 3,
        roundLabel: `第 3 輪｜考前衝刺 ${k} / 12`,
        title: k >= 10
          ? `考前最後掃描第 ${k - 9} 天：連刷第 30 頁速記 ＋ 殘留錯題`
          : `考前衝刺第 ${k} 回：重寫錯題本 20 題 ＋ 複習紅黃燈 2 章`,
        desc: k >= 10
          ? '快速瀏覽第 30 頁考前最後一分鐘速記與個人批註抽屜，保持手感！'
          : '先重做 20 題錯題本，搭配頂部遮罩背誦模式把紅黃燈章節翻成綠燈。',
        actionLabel: k >= 10 ? '⚡ 前往考前速記' : '🔴 進入錯題與紅黃燈艙',
        gotoPage: k >= 10 ? 30 : 29
      });
    }
    return q;
  }
  let DAILY_QUEUE = [];
  let bonusUnlockedDate = '';

  let storageOk = true;
  try { localStorage.setItem('__t__', '1'); localStorage.removeItem('__t__'); } catch (e) { storageOk = false; }

  function loadState() {
    let st = defaultState();
    if (window.__EMBEDDED_STATE__) st = Object.assign(st, window.__EMBEDDED_STATE__);
    if (storageOk) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const p = JSON.parse(raw);
          st = Object.assign(st, p);
        }
      } catch (e) {}
    }
    return st;
  }

  let state = loadState();
  let syncCfg = { token: '', gistId: '', repo: detectGitHubRepo(), branch: 'main' };
  if (storageOk) {
    try {
      const c = localStorage.getItem(SYNC_CFG_KEY);
      if (c) syncCfg = Object.assign(syncCfg, JSON.parse(c));
    } catch (e) {}
  }

  // ==================== GITHUB GIST AUTO CLOUD SYNC ====================
  let pushTimer = null;
  const syncBtn = document.getElementById('btn-sync-modal');
  function setSyncPill(text, cls) {
    syncBtn.textContent = text;
    syncBtn.classList.remove('sync-ok', 'sync-warn');
    if (cls) syncBtn.classList.add(cls);
  }

  function mergeStates(localSt, remoteSt) {
    if (!remoteSt || typeof remoteSt !== 'object') return localSt;
    const merged = Object.assign({}, defaultState(), localSt);
    // Merge maps preferring remote if newer or union
    const useRemoteNewer = (remoteSt.updatedAt || 0) > (localSt.updatedAt || 0);
    merged.lights = useRemoteNewer
      ? Object.assign({}, localSt.lights, remoteSt.lights)
      : Object.assign({}, remoteSt.lights, localSt.lights);
    merged.reviewDue = useRemoteNewer
      ? Object.assign({}, localSt.reviewDue || {}, remoteSt.reviewDue || {})
      : Object.assign({}, remoteSt.reviewDue || {}, localSt.reviewDue || {});
    merged.examAns = useRemoteNewer
      ? Object.assign({}, localSt.examAns, remoteSt.examAns)
      : Object.assign({}, remoteSt.examAns, localSt.examAns);
    merged.wrongBook = useRemoteNewer
      ? Object.assign({}, localSt.wrongBook, remoteSt.wrongBook)
      : Object.assign({}, remoteSt.wrongBook, localSt.wrongBook);
    merged.roundChecks = Object.assign({}, remoteSt.roundChecks, localSt.roundChecks);
    merged.dailyDone = Object.assign({}, remoteSt.dailyDone || {}, localSt.dailyDone || {});
    merged.restDays = Object.assign({}, remoteSt.restDays || {}, localSt.restDays || {});
    merged.dismissedMarks = Object.assign({}, remoteSt.dismissedMarks || {}, localSt.dismissedMarks || {});
    merged.cardEdits = useRemoteNewer
      ? Object.assign({}, localSt.cardEdits || {}, remoteSt.cardEdits || {})
      : Object.assign({}, remoteSt.cardEdits || {}, localSt.cardEdits || {});
    merged.studyTime = Object.assign({}, remoteSt.studyTime || {});
    Object.keys(localSt.studyTime || {}).forEach(k => {
      merged.studyTime[k] = Math.max(merged.studyTime[k] || 0, localSt.studyTime[k] || 0);
    });
    // Merge highlights & annotations by id (respecting anchorVer, per-item updatedAt, and useRemoteNewer)
    const pickBetterMark = (l, r) => {
      if (!l) return r;
      if (!r) return l;
      const lv = l.anchorVer || 0, rv = r.anchorVer || 0;
      if (rv !== lv) return rv > lv ? r : l;
      const lt = l.updatedAt || 0, rt = r.updatedAt || 0;
      if (rt !== lt) return rt > lt ? r : l;
      return useRemoteNewer ? r : l;
    };
    const hMap = new Map();
    (remoteSt.highlights || []).forEach(h => hMap.set(h.id, h));
    (localSt.highlights || []).forEach(h => hMap.set(h.id, pickBetterMark(h, hMap.get(h.id))));
    merged.highlights = Array.from(hMap.values());
    const map = new Map();
    (remoteSt.annotations || []).forEach(a => map.set(a.id, a));
    (localSt.annotations || []).forEach(a => map.set(a.id, pickBetterMark(a, map.get(a.id))));
    merged.annotations = Array.from(map.values());
    merged.updatedAt = Math.max(localSt.updatedAt || 0, remoteSt.updatedAt || 0);
    return merged;
  }

  async function pullFromGist(silent = true) {
    if (!silent) {
      const tIn = document.getElementById('sync-token');
      const gIn = document.getElementById('sync-gist-id');
      if (tIn && tIn.value.trim()) syncCfg.token = tIn.value.trim();
      if (gIn && gIn.value.trim()) syncCfg.gistId = gIn.value.trim();
    }
    if (!syncCfg.token || !syncCfg.gistId) {
      if (!silent) alert('請先填入 GitHub Token 與 Gist ID 再點擊立即拉取！');
      return;
    }
    setSyncPill('🔄 雲端同步中', '');
    try {
      const res = await fetch(`https://api.github.com/gists/${syncCfg.gistId}?t=${Date.now()}`, {
        headers: { 'Authorization': `token ${syncCfg.token}`, 'Accept': 'application/vnd.github.v3+json' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const fileObj = data.files && data.files['tcm_exam_sync.json'];
      if (fileObj && fileObj.content) {
        const remote = JSON.parse(fileObj.content);
        state = mergeStates(state, remote);
        if (storageOk) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        renderCurrentPage();
      }
      setSyncPill('☁️ 已雲端同步', 'sync-ok');
      if (!silent) {
        syncModal.classList.remove('open');
        const aCnt = (state.annotations || []).length;
        const hCnt = (state.highlights || []).length;
        copyToast.textContent = `✅ 已從雲端拉取最新進度 — 批註 ${aCnt} 筆・螢光筆 ${hCnt} 筆`;
        copyToast.style.display = 'block';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 2800);
      }
    } catch (e) {
      setSyncPill('📴 離線暫存', 'sync-warn');
      if (!silent) alert('雲端拉取失敗：' + e.message);
    }
  }

  async function pushToGist(silent = true) {
    if (!syncCfg.token) return;
    setSyncPill('🔄 上傳同步中', '');
    try {
      const body = {
        description: 'TCM National Exam Study Sync State',
        public: false,
        files: { 'tcm_exam_sync.json': { content: JSON.stringify(state) } }
      };
      let url = 'https://api.github.com/gists';
      let method = 'POST';
      if (syncCfg.gistId) {
        url = `https://api.github.com/gists/${syncCfg.gistId}`;
        method = 'PATCH';
      }
      const res = await fetch(url, {
        method,
        headers: {
          'Authorization': `token ${syncCfg.token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!syncCfg.gistId && data.id) {
        syncCfg.gistId = data.id;
        if (storageOk) localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(syncCfg));
        const gidInput = document.getElementById('sync-gist-id');
        if (gidInput) gidInput.value = data.id;
      }
      setSyncPill('☁️ 已雲端同步', 'sync-ok');
    } catch (e) {
      setSyncPill('📴 離線暫存', 'sync-warn');
      if (!silent) alert('雲端上傳失敗：' + e.message);
    }
  }

  function saveState(triggerCloud = true) {
    if (triggerCloud) state.updatedAt = Date.now();
    if (storageOk) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    }
    updateHeaderBadges();
    if (triggerCloud && syncCfg.token) {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => pushToGist(true), 1200);
    }
  }

  function updateHeaderBadges() {
    const an = document.getElementById('badge-anno-count');
    if (an) an.textContent = (state.annotations || []).length;
    const wb = document.getElementById('badge-wrong-count');
    if (wb) wb.textContent = Object.keys(state.wrongBook || {}).filter(k => state.wrongBook[k]).length;
  }

  // ==================== LAZY PAGE RENDERER (30 PAGES) ====================
  const mainEl = document.getElementById('lazy-stage');
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const pageInd = document.getElementById('page-indicator');
  const topProg = document.getElementById('top-progress');

  let tocOnlyRedYellow = false;
  let arenaState = (state.arenaState && typeof state.arenaState === 'object') ? Object.assign({ era: 'recent5', subject: 'ALL', session: 'ALL', pageIdx: 0 }, state.arenaState) : { era: 'recent5', subject: 'ALL', session: 'ALL', pageIdx: 0 };
  let pendingArenaAutoScroll = false;

  function getPageTitle(p) {
    if (p === 1) return '總覽首頁與三輪 2hr 破關課表';
    if (p >= 2 && p <= 27) {
      const ch = CHAPTERS[p - 2];
      return ch ? `${ch.num} ${ch.title}` : '';
    }
    if (p === 28) return '歷屆真題刷題艙 105-2 至 115-1';
    if (p === 29) return '專屬錯題本與紅黃燈總複習';
    return '考前最後一分鐘速記';
  }

  function blockToolsHtml(kind = 'note', editTarget = '') {
    const editBtn = editTarget
      ? `<button class="btn-block-act edit-act" data-edit-content="${editTarget}" title="直接編輯本區塊內文並同步">✏️ 編輯</button>`
      : '';
    return `
      <div class="block-tools">
        ${editBtn}
        <button class="btn-block-act" data-copy-block="${kind}" title="複製提問與此區塊全文">📋 複製</button>
      </div>
    `;
  }

  function lightButtonsHtml(id) {
    const cur = state.lights[id] || 'red';
    return `
      <div class="light-group">
        <button class="btn-light ${cur==='red'?'on-red':''}" data-set-light="${id}" data-val="red">🔴 陌生</button>
        <button class="btn-light ${cur==='yellow'?'on-yellow':''}" data-set-light="${id}" data-val="yellow">🟡 模糊</button>
        <button class="btn-light ${cur==='green'?'on-green':''}" data-set-light="${id}" data-val="green">🟢 熟練</button>
      </div>
    `;
  }

  function renderHome() {
    const sDate = new Date(state.startDate);
    const eDate = new Date(state.examDate);
    const today = new Date();
    const daysLeft = Math.max(0, Math.ceil((eDate - today) / 86400000));
    const totalDays = Math.max(14, Math.ceil((eDate - sDate) / 86400000));
    const r1Days = Math.round(totalDays * 0.46);
    const r2Days = Math.round(totalDays * 0.36);
    const r3Days = Math.max(7, totalDays - r1Days - r2Days);

    let gCount = 0, yCount = 0, rCount = 0;
    CHAPTERS.forEach(c => {
      const l = state.lights[c.id] || 'red';
      if (l === 'green') gCount++;
      else if (l === 'yellow') yCount++;
      else rCount++;
    });
    const ansEntries = Object.values(state.examAns || {});
    const okCount = ansEntries.filter(x => x.ok).length;
    const acc = ansEntries.length ? Math.round((okCount / ansEntries.length) * 100) : 0;
    const wrongCnt = Object.keys(state.wrongBook || {}).filter(k => state.wrongBook[k]).length;
    const todayStr = getTodayStr();
    const isRestToday = !!(state.restDays && state.restDays[todayStr]);
    const restCount = Object.keys(state.restDays || {}).filter(k => state.restDays[k]).length;
    const doneMap = state.dailyDone || {};
    const activeIds = new Set(DAILY_QUEUE.map(t => t.id));
    const doneCount = Object.keys(doneMap).filter(k => activeIds.has(k) && doneMap[k]).length;
    const completedToday = Object.keys(doneMap).some(k => activeIds.has(k) && doneMap[k] === todayStr);
    const nextTaskIdx = DAILY_QUEUE.findIndex(t => !doneMap[t.id]);
    const curTask = nextTaskIdx !== -1 ? DAILY_QUEUE[nextTaskIdx] : null;
    const afterTask = (nextTaskIdx !== -1 && nextTaskIdx + 1 < DAILY_QUEUE.length) ? DAILY_QUEUE[nextTaskIdx + 1] : null;
    const remainTasks = DAILY_QUEUE.length - doneCount;

    // Spaced Repetition due items for today + upcoming schedule preview (always visible!)
    const dueItems = [];
    const upcomingItems = [];
    Object.keys(state.reviewDue || {}).forEach(id => {
      const due = state.reviewDue[id];
      const meta = getItemMeta(id);
      if (!due || !meta) return;
      const entry = { id, due, light: state.lights[id] || 'red', ...meta };
      if (due <= todayStr) dueItems.push(entry);
      else upcomingItems.push(entry);
    });
    const priOrder = { red: 0, yellow: 1, green: 2 };
    dueItems.sort((a, b) => (priOrder[a.light] - priOrder[b.light]) || a.due.localeCompare(b.due));
    upcomingItems.sort((a, b) => a.due.localeCompare(b.due) || (priOrder[a.light] - priOrder[b.light]));

    let dueReviewHtml = '';
    if (!isRestToday) {
      if (dueItems.length) {
        dueReviewHtml = `
          <div class="panel" style="border-left:5px solid var(--purple);background:#fcfbff;">
            <h3>🔁 今日到期自動複習清單 — 共 ${dueItems.length} 項｜紅燈 1 天・黃燈 3 天・綠燈 14 天自動排回</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px;">
              ${dueItems.slice(0, 12).map(it => {
                const icon = it.light === 'red' ? '🔴 陌生' : (it.light === 'yellow' ? '🟡 模糊' : '🟢 保鮮抽考');
                return `
                  <div class="toc-card light-${it.light}" style="padding:10px 12px;">
                    <div style="font-size:12px;font-weight:700;margin-bottom:4px;">${icon} ｜ 到期日 ${it.due}</div>
                    <div class="toc-title" style="font-size:14px;" data-goto="${it.page}" ${it.cardId ? `data-scroll-el="${it.cardId}"` : ''}>${it.title}</div>
                    <div class="toc-foot" style="margin-top:6px;padding-top:6px;">
                      ${lightButtonsHtml(it.id)}
                      <button class="btn-tool" data-goto="${it.page}" ${it.cardId ? `data-scroll-el="${it.cardId}"` : ''}>去複習 →</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      } else if (upcomingItems.length) {
        const nextDate = upcomingItems[0].due;
        dueReviewHtml = `
          <div class="panel" style="border-left:5px solid var(--purple);background:#fcfbff;padding:12px 16px;">
            <h3 style="margin-bottom:6px;">🔁 今日到期自動複習清單 — 今日 0 項到期｜已排程 ${upcomingItems.length} 項，最近將於 ${nextDate} 登場</h3>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${upcomingItems.slice(0, 8).map(it => {
                const dot = it.light === 'red' ? '🔴' : (it.light === 'yellow' ? '🟡' : '🟢');
                return `<button class="btn-tool" style="font-size:12px;" data-goto="${it.page}" ${it.cardId ? `data-scroll-el="${it.cardId}"` : ''}>${dot} ${it.title} ｜ ${it.due}</button>`;
              }).join('')}
            </div>
          </div>
        `;
      } else {
        dueReviewHtml = `
          <div class="panel" style="border-left:5px solid var(--purple);background:#fcfbff;padding:12px 16px;">
            <h3 style="margin-bottom:4px;">🔁 今日到期自動複習清單 — 目前尚未排程</h3>
            <div style="font-size:13px;color:var(--muted);">在任一章節或卡片點選 🔴 陌生、🟡 模糊 或 🟢 熟練 後，系統會自動按 1 天 / 3 天 / 14 天排進這裡提醒你複習！</div>
          </div>
        `;
      }
    }

    let missionHtml = '';
    if (isRestToday) {
      missionHtml = `
        <div class="mission-card is-rest">
          <div class="mission-top">
            <span class="mission-tag">🏖️ 今日休假充電中・課表已自動順延 1 天</span>
            <span style="font-size:12.5px;color:var(--yel-tx);font-weight:700;">累計休假：${restCount} 天 ｜ 剩餘任務：${remainTasks} 份</span>
          </div>
          <div class="mission-title">好好休息一天，不累積進度焦慮！</div>
          <p class="mission-desc">系統已自動將下一份任務順延至明天登場：<strong>${curTask ? curTask.title : '全數任務已完成'}</strong>。休息也是為了走更長遠的路，明天打開網頁會自動銜接這一份進度。</p>
          <div class="mission-actions">
            <button class="btn-tool" id="btn-cancel-rest">↩ 取消今日休假・改為今天讀書</button>
          </div>
        </div>
      `;
    } else if (!curTask) {
      missionHtml = `
        <div class="mission-card is-done">
          <div class="mission-top"><span class="mission-tag">🏆 三輪 58 份任務全數通關！</span></div>
          <div class="mission-title">恭喜完成全部三輪計畫！</div>
          <p class="mission-desc">考前可自由運用第 29 頁錯題本與第 30 頁考前最後一分鐘速記做最後掃描。</p>
        </div>
      `;
    } else if (completedToday && bonusUnlockedDate !== todayStr) {
      missionHtml = `
        <div class="mission-card is-done">
          <div class="mission-top">
            <span class="mission-tag">🎉 今日 2 小時目標已達標！</span>
            <span style="font-size:12.5px;color:var(--grn-tx);font-weight:700;">總進度：${doneCount} / ${DAILY_QUEUE.length} 份 ｜ 累計休假：${restCount} 天</span>
          </div>
          <div class="mission-title">今日任務已完成 — 明天打開將自動切換新進度！</div>
          <p class="mission-desc">明天自動解鎖的新任務是：<strong>${curTask.roundLabel} — ${curTask.title}</strong>。</p>
          <div class="mission-actions">
            <button class="btn-page" id="btn-unlock-bonus">⚡ 體力充沛・提前解鎖明日任務</button>
            <button class="btn-tool" data-goto="29">🔴 順便掃一眼錯題本</button>
          </div>
        </div>
      `;
    } else {
      missionHtml = `
        <div class="mission-card">
          <div class="mission-top">
            <span class="mission-tag">📌 今日 2 小時專屬任務｜${curTask.roundLabel}</span>
            <span style="font-size:12.5px;color:var(--primary);font-weight:700;">總進度：${doneCount} / ${DAILY_QUEUE.length} 份 ｜ 剩餘 ${remainTasks} 份</span>
          </div>
          <div class="mission-title">${curTask.title}</div>
          <p class="mission-desc">${curTask.desc}</p>
          ${curTask.chLinks && curTask.chLinks.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">${curTask.chLinks.map(lk => `<button class="btn-tool" data-goto="${lk.page}">${lk.label} →</button>`).join('')}</div>` : ''}
          <div class="mission-actions">
            <button class="btn-page" id="btn-start-today-task" data-task-idx="${nextTaskIdx}">${curTask.actionLabel} →</button>
            <button class="btn-tool" id="btn-done-today-task" data-task-id="${curTask.id}" style="background:var(--grn-bg);color:var(--grn-tx);border-color:var(--grn-bd);">✅ 完成今日打卡</button>
            <button class="btn-tool" id="btn-pause-today" style="background:var(--yel-bg);color:var(--yel-tx);border-color:var(--yel-bd);margin-left:auto;">🏖️ 今日放假・課表順延一天</button>
          </div>
          <div class="mission-next-strip">
            <span>⏭️ 明日預告：${afterTask ? afterTask.title : '進入考前終極衝刺'}</span>
            <span>📅 考前剩餘 ${daysLeft} 天 vs 剩餘 ${remainTasks} 份任務 — ${daysLeft >= remainTasks ? '進度充裕，偶爾放假完全沒問題！' : '建議加速或每日多推進 0.5 份'}</span>
          </div>
        </div>
      `;
    }

    const tocCards = CHAPTERS.filter(c => !tocOnlyRedYellow || (state.lights[c.id] || 'red') !== 'green').map(c => {
      const l = state.lights[c.id] || 'red';
      return `
        <div class="toc-card light-${l}">
          <div class="toc-top">
            <span class="badge-paper">${c.paper}</span>
            <span class="badge-stars">${c.stars}</span>
            <span class="badge-time">⏱️ 參考 ${c.est_min || 35} 分${((state.studyTime && state.studyTime[c.id]) || 0) >= 60 ? '｜已讀 ' + Math.floor(state.studyTime[c.id] / 60) + ' 分' : ''}</span>
            <span class="badge-day">📅 ${c.round1_day}</span>
          </div>
          <div class="toc-title" data-goto="${c.page}">${c.num}｜${c.title}</div>
          <div style="font-size:12.5px;color:#5a6275;">${c.weight}</div>
          <div class="toc-foot">
            ${lightButtonsHtml(c.id)}
            <button class="btn-tool" data-goto="${c.page}">翻至此章 →</button>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="hero" style="padding:18px 22px;">
        <span class="hero-badge">中醫師二階國考・零基礎至 6 月中實戰通關系統</span>
        <h1 style="margin:6px 0 0;">每天 2 小時・三輪漸進式破關全書</h1>
      </div>

      ${missionHtml}
      ${dueReviewHtml}

      <div class="stats-grid">
        <div class="stat-card"><small>距離 5/30 目標完讀倒數</small><strong>⏳ ${daysLeft} 天・約 ${daysLeft*2} 小時</strong></div>
        <div class="stat-card"><small>26 章熟練度燈號</small><strong>🔴 ${rCount} ｜ 🟡 ${yCount} ｜ 🟢 ${gCount}</strong></div>
        <div class="stat-card"><small>歷屆真題作答紀錄</small><strong>${ansEntries.length} 題・正確率 ${acc}%</strong></div>
        <div class="stat-card"><small>待消滅錯題本</small><strong>${wrongCnt} 題</strong></div>
      </div>

      <div class="panel">
        <h3>📅 三輪漸進式每日 2 小時破關課表 — 依考期動態計算</h3>
        <div class="date-controls">
          <label>開讀日期：<input type="date" id="inp-start-date" value="${state.startDate}"></label>
          <label>目標完讀日 — 預設 5/30 預留請假緩衝：<input type="date" id="inp-exam-date" value="${state.examDate}"></label>
          <span>總預算：<strong>${totalDays} 天 × 2hr ＝ ${totalDays*2} 小時</strong></span>
        </div>
        <div class="rounds-grid">
          <div class="round-box r1">
            <h4>第 1 輪｜零基礎打底約 ${r1Days} 天</h4>
            <p>照下方 CP 值目錄順序讀完 Ch01–Ch26：先穩中診中證 → 主攻金匱、溫病、五官 → 吃下傷科 40 題、外科、婦科精華 → 最後撿傷寒高頻送分題。</p>
          </div>
          <div class="round-box r2">
            <h4>第 2 輪｜近 5 年真題實戰約 ${r2Days} 天</h4>
            <p>每天 2 小時專刷「刷題艙」預設之 110-1 至 115-1 最新題風，自動排除兒科與臨床四，答錯即刻入錯題本並點回對應章節補破洞。</p>
          </div>
          <div class="round-box r3">
            <h4>第 3 輪｜考前紅黃燈與錯題衝刺約 ${r3Days} 天</h4>
            <p>只看紅黃燈章節、把錯題本清零，考前 3 天連刷「第 30 頁考前速記」。</p>
          </div>
        </div>
      </div>

      <div class="toc-filter-bar">
        <h2 style="margin:0;color:var(--primary);font-size:18px;">📚 26 個零基礎分章目錄 — 按 CP 值破關順序排列</h2>
        <label style="font-size:13.5px;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="cb-toc-ry" ${tocOnlyRedYellow?'checked':''}> 只顯示紅燈與黃燈章節
        </label>
      </div>
      <div class="toc-grid">${tocCards || '<p style="color:var(--grn-tx);font-weight:700;">🎉 全部 26 章皆已標記為綠燈熟練！</p>'}</div>
    `;
  }

  function renderChapter(ch) {
    const chLight = state.lights[ch.id] || 'red';
    let mediaHtml = '';
    if (ch.media_key && MEDIA[ch.media_key] && ch.media_slice && ch.media_slice.length === 2) {
      const imgs = MEDIA[ch.media_key].slice(ch.media_slice[0], ch.media_slice[1]);
      if (imgs.length) {
        mediaHtml = `
          <div class="panel">
            <h3>🖼️ 原版講義圖譜與臨床對照 — 點擊圖片可全螢幕放大</h3>
            <div class="media-strip">
              ${imgs.map((m, i) => `
                <div class="media-tile" data-zoom-src="${m.src}">
                  <img src="${m.src}" loading="lazy" alt="講義原圖">
                  <small>原版附圖 #${ch.media_slice[0] + i + 1}・點擊放大</small>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    }

    const cardsHtml = ch.cards.map(rawC => {
      const ov = (state.cardEdits && state.cardEdits['card:' + rawC.id]) || null;
      const c = ov ? Object.assign({}, rawC, ov) : rawC;
      const cl = state.lights[c.id] || 'red';
      return `
        <div class="k-card light-${cl}" id="card-${c.id}">
          <div class="k-head">
            <div>
              <h3>${c.title}</h3>
              ${c.hot_badge ? `<span class="hot-badge">${c.hot_badge}</span>` : ''}
            </div>
            <div class="k-head-right">
              ${blockToolsHtml('note', `card:${ch.id}:${c.id}`)}
              ${lightButtonsHtml(c.id)}
            </div>
          </div>
          <div class="formula-strip">🎯 秒殺公式：${mdInlineToHtml(c.formula_line)}</div>
          <div class="plain-box"><strong>💡 零基礎白話病機：</strong>${mdInlineToHtml(c.plain_logic)}</div>
          ${c.original_text ? `<div class="orig-box"><strong>📜 完整古文原文與題眼：</strong><br>${mdInlineToHtml(c.original_text)}</div>` : ''}
          ${c.herbs_or_table ? `<div class="herbs-box">${mdInlineToHtml(c.herbs_or_table)}</div>` : ''}
          ${c.trap ? `<div class="trap-box"><strong>⚠️ 國考高頻陷阱：</strong>${mdInlineToHtml(c.trap)}</div>` : ''}
        </div>
      `;
    }).join('');

    let hotQsHtml = '';
    if (ch.hot_qs && ch.hot_qs.length) {
      hotQsHtml = `
        <div class="mcq-section">
          <h3 class="mcq-sec-title">🔥 本章超高頻考點真實歷屆國考題 — 點擊選項即時批改＋四選項詳解</h3>
          ${ch.hot_qs.map(hq => renderMcqCard(hq.id, ch.subject, hq.q, hq.opts, hq.ans, hq.explain, false)).join('')}
        </div>
      `;
    }

    const introText = (state.cardEdits && state.cardEdits['intro:' + ch.id]) || ch.zero_base_intro;
    const estMin = ch.est_min || 35;
    const spentSec = (state.studyTime && state.studyTime[ch.id]) || 0;
    return `
      <div class="ch-header">
        <div>
          <span class="badge-paper">${ch.paper}</span>
          <span class="badge-stars">${ch.stars}</span>
          <span class="badge-time">⏱️ 參考 ${estMin} 分</span>
          <span style="font-size:12.5px;color:var(--muted);margin-left:6px;">${ch.weight} ｜ ${ch.round1_day}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="ch-timer-wrap">
            <button class="ch-timer-pill" id="ch-timer-pill" data-timer-ch="${ch.id}" data-timer-est="${estMin}" title="點擊暫停或繼續計時">${formatTimerText(spentSec, estMin, timerPaused)}</button>
            <button class="ch-timer-reset" id="ch-timer-reset" data-reset-ch="${ch.id}" title="重置本章計時">↺</button>
          </div>
          ${lightButtonsHtml(ch.id)}
        </div>
      </div>

      <div class="annotatable" data-anno-container="${ch.id}">
        <h2 class="ch-title">${ch.num}｜${ch.title}</h2>
        <div class="zero-intro">
          <div class="zero-intro-head">
            <strong>🧭 零基礎導讀：</strong>
            ${blockToolsHtml('note', `intro:${ch.id}`)}
          </div>
          <div>${mdInlineToHtml(introText)}</div>
        </div>
        ${ch.extra_html || ''}
        ${mediaHtml}
        ${cardsHtml}
      </div>
      ${hotQsHtml}
      <div class="ch-footer-lights">
        <span>🚦 本章讀完熟練度標記 — ${ch.num}</span>
        ${lightButtonsHtml(ch.id)}
      </div>
    `;
  }

  function renderMcqCard(qid, subj, stem, opts, ans, explainText, showJump = true) {
    const rec = state.examAns[qid];
    const letters = ['A', 'B', 'C', 'D'];
    const jumpPage = SUBJECT_TO_CHAPTER_PAGE[subj] || 2;
    const isWrong = !!state.wrongBook[qid];
    const optsHtml = opts.map((op, i) => {
      const L = letters[i];
      let cls = '';
      if (rec) {
        const isAns = ans.includes(L) || ans === '#' || ans === '*';
        if (isAns) cls = 'opt-correct';
        else if (rec.pick === L) cls = 'opt-wrong';
      }
      return `<div role="button" tabindex="0" class="mcq-opt ${cls}" data-pick-q="${qid}" data-pick-l="${L}" data-ans="${ans}"><strong>${L}.</strong> ${op}</div>`;
    }).join('');

    const expContent = explainText
      ? explainText
      : `官方最終標準答案：<strong>${ans === '#' || ans === '*' ? '本題考選部一律給分' : ans}</strong>。建議對照對應章節表格確認其餘錯誤選項之陷阱點。`;

    return `
      <div class="mcq-card annotatable" data-mcq-id="${qid}" data-anno-container="mcq-${qid}">
        <div class="mcq-meta">
          <div>
            <span class="mcq-id">${qid}</span>
            <span class="mcq-sub">${subj}</span>
            <span class="wrong-tag-wrap">${isWrong ? `<span style="color:#dc2626;font-weight:700;margin-left:6px;">📌 已收錄錯題本</span> <button class="btn-block-act" data-remove-wrong-inline="${qid}" style="color:#dc2626;border-color:#fca5a5;margin-left:4px;">✕ 移出錯題本</button>` : ''}</span>
          </div>
          <div class="mcq-meta-right">
            ${blockToolsHtml('mcq')}

          </div>
        </div>
        <div class="mcq-stem">${stem}</div>
        <div class="mcq-opts">${optsHtml}</div>
        <div class="mcq-explain ${rec ? 'show' : ''}">${expContent}</div>
      </div>
    `;
  }

  function getQuizCounterStats() {
    const todayStr = getTodayStr();
    const resetTs = state.quizCounterResetTs || 0;
    const allEntries = Object.values(state.examAns || {});
    const todayEntries = allEntries.filter(x => x && x.date === todayStr && (x.ts || 0) >= resetTs);
    const todayOk = todayEntries.filter(x => x.ok).length;
    const acc = todayEntries.length ? Math.round((todayOk / todayEntries.length) * 100) : 0;
    return { count: todayEntries.length, ok: todayOk, acc, total: allEntries.length };
  }

  function renderQuizCounterInner() {
    const s = getQuizCounterStats();
    return `
      <span class="quiz-counter-pill">📝 今日已寫 ${s.count} 題</span>
      <span class="quiz-counter-ok">✅ 答對 ${s.ok} 題・正確率 ${s.acc}%</span>
      <span class="quiz-counter-total">累計總作答 ${s.total} 題</span>
    `;
  }

  function updateQuizCounterUI() {
    const el = document.getElementById('quiz-counter-stats');
    if (el) el.innerHTML = renderQuizCounterInner();
  }

  let lastQuizScrollY = 0;
  function syncQuizBarTop() {
    const bar = document.getElementById('quiz-counter-bar');
    if (!bar) return;
    const hdr = document.querySelector('.app-header');
    const h = (!document.body.classList.contains('focus-fullscreen') && hdr) ? (hdr.offsetHeight + 6) : 10;
    bar.style.top = h + 'px';
  }
  window.addEventListener('scroll', () => {
    const bar = document.getElementById('quiz-counter-bar');
    if (!bar || state.currentPage !== 28) return;
    syncQuizBarTop();
    const curY = window.scrollY || 0;
    const dy = curY - lastQuizScrollY;
    if (curY < 60) {
      bar.classList.remove('bar-hidden');
    } else if (dy > 6) {
      bar.classList.add('bar-hidden');
    } else if (dy < -6) {
      bar.classList.remove('bar-hidden');
    }
    lastQuizScrollY = curY;
  }, { passive: true });
  window.addEventListener('resize', syncQuizBarTop);

  document.addEventListener('click', (e) => {
    if (e.target.id === 'btn-copy-arena-page') {
      const cards = Array.from(mainEl.querySelectorAll('.mcq-card'));
      if (!cards.length) return;
      const prefix = '請當我的台灣中醫師國考家教，幫我逐題解析以下這頁歷屆國考題的正確答案與各選項陷阱：\n\n';
      const body = cards.map((c, idx) => `【第 ${idx + 1} 題】\n` + extractBlockText(c)).join('\n\n---\n\n');
      copyTextReliable(prefix + body, `✅ 已複製本頁全部 ${cards.length} 題`);
      return;
    }
    if (e.target.id === 'btn-reset-quiz-counter') {
      state.quizCounterResetTs = Date.now();
      saveState(true);
      updateQuizCounterUI();
    }
  });

  function renderArena() {
    const filtered = EXAMS.filter(q => {
      if (arenaState.era === 'recent5' && q.y < 110) return false;
      if (arenaState.era === 'old5' && q.y >= 110) return false;
      if (arenaState.subject !== 'ALL' && q.sub !== arenaState.subject) return false;
      if (arenaState.session !== 'ALL' && q.s !== arenaState.session) return false;
      return true;
    });
    const perPage = 15;
    const totalP = Math.max(1, Math.ceil(filtered.length / perPage));
    if (pendingArenaAutoScroll && filtered.length) {
      let targetIdx = -1;
      if (state.lastArenaQid) {
        const li = filtered.findIndex(q => q.id === state.lastArenaQid);
        if (li !== -1) {
          const nextU = filtered.slice(li + 1).findIndex(q => !state.examAns[q.id]);
          targetIdx = nextU !== -1 ? (li + 1 + nextU) : li;
        }
      }
      if (targetIdx === -1) {
        targetIdx = filtered.findIndex(q => !state.examAns[q.id]);
      }
      if (targetIdx !== -1) {
        arenaState.pageIdx = Math.floor(targetIdx / perPage);
        state.arenaState = Object.assign({}, arenaState);
      }
    }
    if (arenaState.pageIdx >= totalP) arenaState.pageIdx = 0;
    const slice = filtered.slice(arenaState.pageIdx * perPage, (arenaState.pageIdx + 1) * perPage);

    const sessions = Array.from(new Set(EXAMS.map(q => q.s))).sort().reverse();
    const subjects = ['中醫診斷學','中醫證治學','中醫內科學','金匱要略','溫病學','中醫婦科學','中醫外科學','中醫傷科學','中醫五官科學','傷寒論'];

    return `


      <div class="quiz-counter-spacer"></div>
      <div class="quiz-counter-bar" id="quiz-counter-bar">
        <div class="quiz-counter-stats" id="quiz-counter-stats">${renderQuizCounterInner()}</div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button class="btn-tool" id="btn-copy-arena-page" type="button" title="複製本頁所有題目與家教提問前綴">📋 複製本頁題目</button>
          <button class="btn-tool" id="btn-reset-quiz-counter" type="button" title="將本次刷題計數歸零，不影響歷史紀錄">↺ 歸零重算</button>
        </div>
      </div>
      <div class="arena-filters">
        <select id="ar-era">
          <option value="recent5" ${arenaState.era==='recent5'?'selected':''}>🔥 近 5 年主力 110-1 至 115-1</option>
          <option value="old5" ${arenaState.era==='old5'?'selected':''}>📚 105-2 至 109-2 擴充題庫</option>
          <option value="all" ${arenaState.era==='all'?'selected':''}>🌐 全部 21 屆 105-2 至 115-1</option>
        </select>
        <select id="ar-subj">
          <option value="ALL">全部考科 — 已排除兒科</option>
          ${subjects.map(s => `<option value="${s}" ${arenaState.subject===s?'selected':''}>${s}</option>`).join('')}
        </select>
        <select id="ar-sess">
          <option value="ALL">全部屆別</option>
          ${sessions.map(s => `<option value="${s}" ${arenaState.session===s?'selected':''}>${s} 屆</option>`).join('')}
        </select>
        <span style="margin-left:auto;font-size:13.5px;font-weight:700;color:var(--primary);">符合條件：${filtered.length} 題</span>
      </div>

      <div class="arena-pager" style="margin:0 0 12px;">
        <button class="btn-tool" data-ar-prev="1" ${arenaState.pageIdx<=0?'disabled':''}>← 上 15 題</button>
        <span style="font-size:13.5px;font-weight:700;">第 ${arenaState.pageIdx+1} / ${totalP} 頁</span>
        <button class="btn-tool" data-ar-next="1" ${arenaState.pageIdx>=totalP-1?'disabled':''}>下 15 題 →</button>
      </div>

      <div>${slice.map(q => renderMcqCard(q.id, q.sub, q.q, q.o, q.a, '', true)).join('')}</div>

      <div class="arena-pager">
        <button class="btn-tool" data-ar-prev="1" ${arenaState.pageIdx<=0?'disabled':''}>← 上 15 題</button>
        <span style="font-size:13.5px;font-weight:700;">第 ${arenaState.pageIdx+1} / ${totalP} 頁</span>
        <button class="btn-tool" data-ar-next="1" ${arenaState.pageIdx>=totalP-1?'disabled':''}>下 15 題 →</button>
      </div>
    `;
  }

  function renderWrongAndLights() {
    const wrongIds = Object.keys(state.wrongBook || {}).filter(k => state.wrongBook[k]);
    const wrongQs = EXAMS.filter(q => wrongIds.includes(q.id));
    const ryChapters = CHAPTERS.filter(c => (state.lights[c.id] || 'red') !== 'green');

    return `
      <div class="hero" style="padding:20px 24px;background:linear-gradient(135deg,#7f1d1d,#b91c1c);">
        <span class="hero-badge">第 3 輪考前衝刺專屬介面</span>
        <h1>🔴 專屬錯題本與紅黃燈總複習艙</h1>
        <p style="margin-bottom:0;">待消滅錯題：${wrongQs.length} 題 ｜ 待熟練紅黃燈章節：${ryChapters.length} / 26 章。重作錯題答對時可一鍵移出錯題本！</p>
      </div>

      <div class="panel">
        <h3>🚦 尚未標記綠燈的紅黃燈章節 — 共 ${ryChapters.length} 章</h3>
        <div class="toc-grid">
          ${ryChapters.map(c => {
            const l = state.lights[c.id] || 'red';
            return `
              <div class="toc-card light-${l}">
                <div class="toc-title" data-goto="${c.page}">${c.num}｜${c.title}</div>
                <div class="toc-foot">${lightButtonsHtml(c.id)}<button class="btn-tool" data-goto="${c.page}">前往複習 →</button></div>
              </div>
            `;
          }).join('') || '<p style="color:var(--grn-tx);font-weight:700;">🎉 恭喜！全部章節皆已綠燈熟練！</p>'}
        </div>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;">📌 專屬歷屆錯題本 — 共 ${wrongQs.length} 題</h3>
          ${wrongQs.length ? '<button class="btn-tool" id="btn-clear-wrong">🗑️ 清空錯題本</button>' : ''}
        </div>
        ${wrongQs.slice(0, 40).map(q => `
          <div style="position:relative;">
            ${renderMcqCard(q.id, q.sub, q.q, q.o, q.a, '', true)}
            <div style="text-align:right;margin:-8px 0 12px;">
              <button class="btn-tool" data-remove-wrong="${q.id}">✓ 我已弄懂・移出錯題本</button>
            </div>
          </div>
        `).join('') || '<p style="color:var(--muted);text-align:center;padding:24px;">目前錯題本是空的！到「歷屆刷題艙」練習時，凡是答錯的題目都會自動收錄在這裡。</p>'}
      </div>
    `;
  }

  function renderCheatSheet() {
    const html = (state.cardEdits && state.cardEdits['cheatsheet']) || CHEATSHEET;
    return `
      <div class="annotatable" data-anno-container="cheatsheet">
        <h2 class="ch-title">⚡ 考前最後一分鐘速記 — 十科核心數字、禁忌與口訣</h2>
        ${html}
      </div>
    `;
  }

  // ==================== LIVE CHAPTER STUDY TIMER ====================
  let timerInterval = null;
  let timerPaused = false;
  let timerTickSave = 0;

  function formatTimerText(sec, estMin, paused) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (paused) return `⏸️ 已讀 ${mmss}`;
    return `⏱️ 已讀 ${mmss}`;
  }

  function startChapterTimerIfActive() {
    clearInterval(timerInterval);
    const p = state.currentPage || 1;
    if (p < 2 || p > 27 || !CHAPTERS[p - 2]) return;
    const ch = CHAPTERS[p - 2];
    const estMin = ch.est_min || 35;
    state.studyTime = state.studyTime || {};
    timerInterval = setInterval(() => {
      if (timerPaused || document.visibilityState !== 'visible') return;
      state.studyTime[ch.id] = (state.studyTime[ch.id] || 0) + 1;
      const sec = state.studyTime[ch.id];
      const pill = document.getElementById('ch-timer-pill');
      if (pill && pill.dataset.timerCh === ch.id) {
        pill.textContent = formatTimerText(sec, estMin, false);
        pill.classList.remove('paused', 'overtime');
      }
      timerTickSave++;
      if (timerTickSave % 15 === 0) saveState(false);
    }, 1000);
  }

  document.addEventListener('click', (e) => {
    const pill = e.target.closest('#ch-timer-pill');
    if (pill) {
      timerPaused = !timerPaused;
      const cid = pill.dataset.timerCh;
      const est = Number(pill.dataset.timerEst) || 35;
      const sec = (state.studyTime && state.studyTime[cid]) || 0;
      pill.textContent = formatTimerText(sec, est, timerPaused);
      pill.classList.toggle('paused', timerPaused);
      pill.classList.toggle('overtime', !timerPaused && sec > est * 60);
      return;
    }
    const rst = e.target.closest('#ch-timer-reset');
    if (rst) {
      const cid = rst.dataset.resetCh;
      state.studyTime = state.studyTime || {};
      state.studyTime[cid] = 0;
      timerPaused = false;
      saveState(true);
      const pill = document.getElementById('ch-timer-pill');
      if (pill) {
        const est = Number(pill.dataset.timerEst) || 35;
        pill.textContent = formatTimerText(0, est, false);
        pill.classList.remove('paused', 'overtime');
      }
      return;
    }
  });

  function renderCurrentPage() {
    const p = state.currentPage || 1;
    if (p === 1) mainEl.innerHTML = renderHome();
    else if (p >= 2 && p <= 27) mainEl.innerHTML = renderChapter(CHAPTERS[p - 2]);
    else if (p === 28) mainEl.innerHTML = renderArena();
    else if (p === 29) mainEl.innerHTML = renderWrongAndLights();
    else mainEl.innerHTML = renderCheatSheet();

    btnPrev.disabled = (p <= 1);
    btnNext.disabled = (p >= TOTAL_PAGES);
    pageInd.innerHTML = `第 ${p} / ${TOTAL_PAGES} 頁 <small>${getPageTitle(p)}</small>`;
    topProg.style.width = `${(p / TOTAL_PAGES) * 100}%`;
    updateHeaderBadges();
    const ghTopBtn = document.getElementById('btn-gh-edit-ch');
    if (ghTopBtn) {
      const repo = syncCfg.repo || detectGitHubRepo();
      const br = syncCfg.branch || 'main';
      if (repo && p >= 2 && p <= 27 && CHAPTERS[p - 2]) {
        ghTopBtn.href = `https://github.com/${repo}/edit/${br}/chapters/${CHAPTERS[p - 2].id}.md`;
        ghTopBtn.textContent = '📝 GitHub 編輯本章';
        ghTopBtn.style.display = 'inline-flex';
      } else {
        ghTopBtn.style.display = 'none';
      }
    }
    startChapterTimerIfActive();
    restoreAnnotationsForActivePage();
    if (p === 28) { lastQuizScrollY = window.scrollY || 0; syncQuizBarTop(); }
    if (p === 28 && pendingArenaAutoScroll && EXAMS.length) { pendingArenaAutoScroll = false; scrollArenaToLatestProgress(); }
  }

  function scrollArenaToLatestProgress() {
    const cards = Array.from(mainEl.querySelectorAll('.mcq-card'));
    if (!cards.length) return;
    let target = null;
    if (state.lastArenaQid) {
      const li = cards.findIndex(c => c.dataset.mcqId === state.lastArenaQid);
      if (li !== -1) {
        target = cards.slice(li + 1).find(c => !state.examAns[c.dataset.mcqId]) || cards[li];
      }
    }
    if (!target) {
      target = cards.find(c => !state.examAns[c.dataset.mcqId]);
    }
    if (target && target !== cards[0]) {
      setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 90);
    }
  }

  function goToPage(num, save = true) {
    const nextP = Math.max(1, Math.min(TOTAL_PAGES, Number(num) || 1));
    pendingArenaAutoScroll = (nextP === 28);
    state.currentPage = nextP;
    renderCurrentPage();
    if (nextP !== 28) window.scrollTo({ top: 0, behavior: 'instant' });
    hideFloatingUI();
    if (save) saveState(false);
  }

  btnPrev.addEventListener('click', () => goToPage(state.currentPage - 1));
  btnNext.addEventListener('click', () => goToPage(state.currentPage + 1));

  // Global Delegated Events
  document.addEventListener('click', (e) => {
    const gt = e.target.closest('[data-goto]');
    if (gt) {
      const targetPage = Number(gt.dataset.goto) || 1;
      if (gt.closest('.app-header') && targetPage !== state.currentPage) {
        pushJumpOrigin();
      }
      const targetElId = gt.dataset.scrollEl || '';
      goToPage(targetPage);
      closeAllDrawers();
      if (targetElId) {
        setTimeout(() => {
          const el = document.getElementById(targetElId);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
      }
      return;
    }

    const lb = e.target.closest('[data-set-light]');
    if (lb) {
      const id = lb.dataset.setLight;
      const val = lb.dataset.val;
      state.reviewDue = state.reviewDue || {};
      const gap = val === 'red' ? 1 : (val === 'yellow' ? 3 : 14);
      const dueStr = addDaysStr(getTodayStr(), gap);
      const chObj = CHAPTERS.find(c => c.id === id);
      if (chObj) {
        // Chapter-level click -> sync all cards inside this chapter & deduplicate card reviewDue
        state.lights[id] = val;
        state.reviewDue[id] = dueStr;
        (chObj.cards || []).forEach(card => {
          state.lights[card.id] = val;
          delete state.reviewDue[card.id];
        });
      } else {
        // Card-level click -> update card & derive parent chapter light automatically
        state.lights[id] = val;
        state.reviewDue[id] = dueStr;
        const parentCh = CHAPTERS.find(c => (c.cards || []).some(k => k.id === id));
        if (parentCh) {
          const vals = parentCh.cards.map(k => state.lights[k.id] || 'red');
          const derived = vals.includes('red') ? 'red' : (vals.includes('yellow') ? 'yellow' : 'green');
          state.lights[parentCh.id] = derived;
          if (derived === 'green') {
            state.reviewDue[parentCh.id] = addDaysStr(getTodayStr(), 14);
            parentCh.cards.forEach(k => delete state.reviewDue[k.id]);
          } else {
            const pGap = derived === 'red' ? 1 : 3;
            state.reviewDue[parentCh.id] = addDaysStr(getTodayStr(), pGap);
          }
        }
      }
      saveState(true);
      renderCurrentPage();
      return;
    }

    const opt = e.target.closest('[data-pick-q]');
    if (opt) {
      if (e.target.closest('.user-anno, .user-hl')) return;
      if (window.getSelection && window.getSelection().toString().trim()) return;
      const qid = opt.dataset.pickQ;
      const pick = opt.dataset.pickL;
      const ans = opt.dataset.ans;
      const ok = ans.includes(pick) || ans === '#' || ans === '*';
      state.examAns[qid] = { pick, ok, date: getTodayStr(), ts: Date.now() };
      if (state.currentPage === 28) { state.lastArenaQid = qid; state.arenaState = Object.assign({}, arenaState); }
      if (!ok) state.wrongBook[qid] = true;
      saveState(true);
      updateQuizCounterUI();
      // Update card in place without losing scroll position
      const card = opt.closest('.mcq-card');
      if (card) {
        card.querySelectorAll('.mcq-opt').forEach(b => {
          b.classList.remove('opt-correct', 'opt-wrong');
          const bl = b.dataset.pickL;
          if (ans.includes(bl) || ans === '#' || ans === '*') b.classList.add('opt-correct');
          else if (bl === pick) b.classList.add('opt-wrong');
        });
        const exp = card.querySelector('.mcq-explain');
        if (exp) exp.classList.add('show');
        if (!ok) {
          const wWrap = card.querySelector('.wrong-tag-wrap');
          if (wWrap) wWrap.innerHTML = `<span style="color:#dc2626;font-weight:700;margin-left:6px;">📌 已收錄錯題本</span> <button class="btn-block-act" data-remove-wrong-inline="${qid}" style="color:#dc2626;border-color:#fca5a5;margin-left:4px;">✕ 移出錯題本</button>`;
        }
      }
      return;
    }

    const cpBlk = e.target.closest('[data-copy-block]');
    if (cpBlk) {
      const kind = cpBlk.dataset.copyBlock;
      const box = cpBlk.closest('.k-card, .mcq-card, .zero-intro, .cheat-card');
      const txt = extractBlockText(box);
      const prefix = kind === 'mcq'
        ? '請當我的台灣中醫師國考家教，幫我逐一解析這題歷屆國考題的四個選項，說明正確答案原因以及其餘錯誤選項的陷阱：\n\n'
        : '請當我的台灣中醫師國考家教，幫我用更白話的方式講解以下重點，並補充記憶口訣或易混淆比較：\n\n';
      copyTextReliable(prefix + txt, '✅ 已複製提問與本區塊全文');
      return;
    }

    const rmWi = e.target.closest('[data-remove-wrong-inline]');
    if (rmWi) {
      const qid = rmWi.dataset.removeWrongInline;
      delete state.wrongBook[qid];
      saveState(true);
      if (state.currentPage === 29) {
        renderCurrentPage();
      } else {
        const wWrap = rmWi.closest('.wrong-tag-wrap');
        if (wWrap) wWrap.innerHTML = '';
      }
      copyToast.textContent = '✓ 已移出錯題本';
      copyToast.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 1600);
      return;
    }

    const rmW = e.target.closest('[data-remove-wrong]');
    if (rmW) {
      delete state.wrongBook[rmW.dataset.removeWrong];
      saveState(true); renderCurrentPage(); return;
    }

    if (e.target.id === 'btn-pause-today') {
      const t = getTodayStr();
      state.restDays = state.restDays || {};
      state.restDays[t] = true;
      // Push all currently due spaced-repetition items forward by 1 day so rest days never pile up guilt!
      Object.keys(state.reviewDue || {}).forEach(id => {
        if (state.reviewDue[id] && state.reviewDue[id] <= t) {
          state.reviewDue[id] = addDaysStr(t, 1);
        }
      });
      saveState(true); renderCurrentPage(); return;
    }
    if (e.target.id === 'btn-cancel-rest') {
      const t = getTodayStr();
      if (state.restDays) delete state.restDays[t];
      saveState(true); renderCurrentPage(); return;
    }
    if (e.target.id === 'btn-done-today-task') {
      const tid = e.target.dataset.taskId;
      state.dailyDone = state.dailyDone || {};
      state.dailyDone[tid] = getTodayStr();
      bonusUnlockedDate = '';
      saveState(true); renderCurrentPage(); return;
    }
    if (e.target.id === 'btn-unlock-bonus') {
      bonusUnlockedDate = getTodayStr();
      renderCurrentPage(); return;
    }
    if (e.target.id === 'btn-start-today-task') {
      const idx = Number(e.target.dataset.taskIdx);
      const task = DAILY_QUEUE[idx];
      if (task) {
        if (task.arenaPreset) arenaState = Object.assign({}, task.arenaPreset);
        goToPage(task.gotoPage);
      }
      return;
    }

    if (e.target.id === 'btn-clear-wrong') {
      if (confirm('確定要清空全部錯題本紀錄嗎？')) {
        state.wrongBook = {}; saveState(true); renderCurrentPage();
      }
      return;
    }

    if (e.target.closest('[data-ar-prev]')) { arenaState.pageIdx = Math.max(0, arenaState.pageIdx - 1); state.arenaState = Object.assign({}, arenaState); saveState(false); renderCurrentPage(); window.scrollTo(0,0); return; }
    if (e.target.closest('[data-ar-next]')) { arenaState.pageIdx++; state.arenaState = Object.assign({}, arenaState); saveState(false); renderCurrentPage(); window.scrollTo(0,0); return; }

    const zoom = e.target.closest('[data-zoom-src]');
    if (zoom) {
      const box = document.getElementById('lightbox');
      box.querySelector('img').src = zoom.dataset.zoomSrc;
      box.classList.add('open');
      return;
    }
  });

  document.getElementById('lightbox').addEventListener('click', (e) => e.currentTarget.classList.remove('open'));

  document.addEventListener('change', (e) => {
    if (e.target.id === 'inp-start-date') { state.startDate = e.target.value; saveState(true); renderCurrentPage(); }
    if (e.target.id === 'inp-exam-date') { state.examDate = e.target.value; saveState(true); renderCurrentPage(); }
    if (e.target.id === 'cb-toc-ry') { tocOnlyRedYellow = e.target.checked; renderCurrentPage(); }
    if (e.target.id === 'ar-era') { arenaState.era = e.target.value; arenaState.pageIdx = 0; state.arenaState = Object.assign({}, arenaState); saveState(false); renderCurrentPage(); }
    if (e.target.id === 'ar-subj') { arenaState.subject = e.target.value; arenaState.pageIdx = 0; state.arenaState = Object.assign({}, arenaState); saveState(false); renderCurrentPage(); }
    if (e.target.id === 'ar-sess') { arenaState.session = e.target.value; arenaState.pageIdx = 0; state.arenaState = Object.assign({}, arenaState); saveState(false); renderCurrentPage(); }
  });

  // Focus Fullscreen Toggle (hides top & bottom bars completely, supports swipe/arrow nav)
  function setFocusFullscreen(on) {
    document.body.classList.toggle('focus-fullscreen', on);
    if (on) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }
  document.getElementById('btn-enter-fullscreen').addEventListener('click', () => setFocusFullscreen(true));
  document.getElementById('btn-exit-fullscreen').addEventListener('click', () => setFocusFullscreen(false));

  // Keyboard & Swipe
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('focus-fullscreen')) {
      setFocusFullscreen(false);
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    const editing = tag === 'input' || tag === 'textarea' || tag === 'select';
    const modalOpen = !!document.querySelector('.modal-bg.open');
    if (editing || modalOpen) return;
    if (e.key === 'ArrowLeft') goToPage(state.currentPage - 1);
    if (e.key === 'ArrowRight') goToPage(state.currentPage + 1);
  });
  // Global Search across all 26 chapters!
  const searchInput = document.getElementById('global-search');
  const searchBox = document.getElementById('search-results');
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) { searchBox.style.display = 'none'; return; }
    const hits = [];
    CHAPTERS.forEach(ch => {
      const blob = (ch.title + ' ' + ch.zero_base_intro + ' ' + ch.cards.map(c => c.title + ' ' + c.formula_line + ' ' + c.plain_logic + ' ' + c.original_text + ' ' + c.trap).join(' ')).replace(/<[^>]+>/g, '');
      const idx = blob.toLowerCase().indexOf(q);
      if (idx !== -1) {
        hits.push({ page: ch.page, title: `${ch.num}｜${ch.title}`, snip: blob.slice(Math.max(0, idx - 18), idx + q.length + 40) });
      }
    });
    const annoHits = [];
    (state.annotations || []).forEach(a => {
      const hay = ((a.note || '') + ' ' + (a.text || '') + ' ' + (a.pageTitle || '')).toLowerCase();
      if (hay.includes(q)) {
        annoHits.push({ id: a.id, page: a.pageNum, title: `✏️ 批註｜第 ${a.pageNum} 頁｜${a.pageTitle || ''}`, snip: (a.note || a.text || '').slice(0, 58) });
      }
    });
    const combinedHtml = [
      ...annoHits.slice(0, 6).map(a => `<div class="sr-item" data-sr-anno="${a.id}" data-sr-page="${a.page}"><div class="sr-title" style="color:var(--purple);">${escapeHtmlText(a.title)}</div><div class="sr-snip">${escapeHtmlText(a.snip)}</div></div>`),
      ...hits.slice(0, 10).map(h => `<div class="sr-item" data-goto="${h.page}"><div class="sr-title">第 ${h.page} 頁｜${h.title}</div><div class="sr-snip">...${h.snip}...</div></div>`)
    ].join('');
    searchBox.innerHTML = combinedHtml || '<div style="padding:12px;text-align:center;color:#6b7280;font-size:13px;">找不到符合的關鍵詞或批註</div>';
    searchBox.style.display = 'block';
  });
  document.addEventListener('click', e => {
    const sra = e.target.closest('[data-sr-anno]');
    if (sra) {
      searchBox.style.display = 'none';
      jumpToAnnotationById(sra.dataset.srAnno, true);
      return;
    }
    if (!e.target.closest('.search-wrap')) searchBox.style.display = 'none';
  });

  // ==================== SYNC MODAL UI ====================
  const syncModal = document.getElementById('sync-modal');
  syncBtn.addEventListener('click', () => {
    document.getElementById('sync-token').value = syncCfg.token || '';
    document.getElementById('sync-gist-id').value = syncCfg.gistId || '';
    const rEl = document.getElementById('sync-repo');
    const bEl = document.getElementById('sync-branch');
    if (rEl) rEl.value = syncCfg.repo || detectGitHubRepo();
    if (bEl) bEl.value = syncCfg.branch || 'main';
    syncModal.classList.add('open');
  });
  document.getElementById('sync-close').addEventListener('click', () => syncModal.classList.remove('open'));
  document.getElementById('sync-save-connect').addEventListener('click', async () => {
    syncCfg.token = document.getElementById('sync-token').value.trim();
    syncCfg.gistId = document.getElementById('sync-gist-id').value.trim();
    const rEl = document.getElementById('sync-repo');
    const bEl = document.getElementById('sync-branch');
    if (rEl) syncCfg.repo = rEl.value.trim();
    if (bEl) syncCfg.branch = bEl.value.trim() || 'main';
    if (!syncCfg.token) { alert('請先貼入 GitHub Personal Access Token！'); return; }
    if (storageOk) localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(syncCfg));
    if (syncCfg.gistId) await pullFromGist(false);
    await pushToGist(false);
    alert('連線成功！你的專屬 Gist ID 已自動填入，在手機或平板打開本網頁並填入同一組 Token 與 Gist ID 即可全自動雙向同步。');
  });
  document.getElementById('sync-pull-now').addEventListener('click', () => pullFromGist(false));
  document.getElementById('sync-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `中醫國考學習進度備份_${new Date().toISOString().slice(0,10)}.json`;
    a.click();
  });
  document.getElementById('sync-import-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        state = mergeStates(state, JSON.parse(r.result));
        saveState(true); renderCurrentPage(); alert('本地進度檔匯入成功！');
      } catch (err) { alert('檔案格式錯誤'); }
    };
    r.readAsText(f);
  });

  // ==================== FREE-TEXT ANNOTATION & HIGHLIGHTER ENGINE ====================
  const floatBar = document.getElementById('floating-anno-bar');
  const floatHlBtn = document.getElementById('floating-hl-btn');
  const floatBtn = document.getElementById('floating-anno-btn');
  const floatCopyBtn = document.getElementById('floating-copy-btn');
  const copyToast = document.getElementById('copy-toast');
  const ctxMenu = document.getElementById('anno-context-menu');
  const tooltip = document.getElementById('anno-tooltip');
  const annoModal = document.getElementById('anno-modal');
  const annoQuote = document.getElementById('anno-modal-quote');
  const annoText = document.getElementById('anno-textarea');
  const annoImgPreviews = document.getElementById('anno-img-previews');
  const annoImgInput = document.getElementById('anno-img-input');
  const annoDelBtn = document.getElementById('anno-delete-btn');
  const annoDrawer = document.getElementById('anno-drawer');
  let pendingSel = null, editingId = null, toastTimer = null, draftImages = [];
  let initDraftNote = '', initDraftImgsJson = '[]';

  function compressImageFile(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 860;
          let w = img.width, h = img.height;
          if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL('image/jpeg', 0.78));
        };
        img.onerror = () => resolve(ev.target.result);
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderDraftImages() {
    annoImgPreviews.innerHTML = draftImages.map((src, i) => `
      <div class="anno-img-chip">
        <img src="${src}" data-zoom-src="${src}" alt="批註附圖">
        <button type="button" data-rm-draft-img="${i}" title="移除圖片">✕</button>
      </div>
    `).join('');
  }

  annoImgPreviews.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-draft-img]');
    if (rm) {
      e.stopPropagation();
      draftImages.splice(Number(rm.dataset.rmDraftImg), 1);
      renderDraftImages();
    }
  });

  annoText.addEventListener('paste', async (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const imgFiles = [];
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length) {
      e.preventDefault();
      for (const f of imgFiles) {
        const dataUrl = await compressImageFile(f);
        draftImages.push(dataUrl);
      }
      renderDraftImages();
    }
  });

  annoImgInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      if (f.type && f.type.startsWith('image/')) {
        const dataUrl = await compressImageFile(f);
        draftImages.push(dataUrl);
      }
    }
    e.target.value = '';
    renderDraftImages();
  });

  function extractBlockText(blockEl) {
    if (!blockEl) return '';
    const clone = blockEl.cloneNode(true);
    clone.querySelectorAll('.block-tools, .light-group, [data-goto], .btn-tool, .btn-block-act, .mcq-explain:not(.show)').forEach(el => el.remove());
    clone.querySelectorAll('tr').forEach(tr => {
      const cells = Array.from(tr.children).map(td => td.textContent.trim().replace(/\s+/g, ' '));
      const line = document.createTextNode(cells.join(' ｜ ') + '\n');
      tr.replaceWith(line);
    });
    clone.querySelectorAll('h1,h2,h3,h4,p,li,.formula-strip,.plain-box,.orig-box,.herbs-box,.trap-box,.mcq-stem,.mcq-opt,.mcq-explain,.hot-badge').forEach(el => {
      el.appendChild(document.createTextNode('\n'));
    });
    return (clone.textContent || '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function copyTextReliable(text, msg = '✅ 已複製到剪貼簿') {
    if (!text) return;
    const showOk = () => {
      copyToast.textContent = msg;
      copyToast.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(showOk).catch(() => {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); showOk(); } catch (e) {}
        document.body.removeChild(ta);
      });
    } else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); showOk(); } catch (e) {}
      document.body.removeChild(ta);
    }
  }

  function hideFloatingUI() { floatBar.style.display = 'none'; ctxMenu.style.display = 'none'; tooltip.style.display = 'none'; }
  function closeAllDrawers() { annoDrawer.classList.remove('open'); }
  document.getElementById('btn-open-annos').addEventListener('click', () => { renderAnnoDrawer(); annoDrawer.classList.toggle('open'); });
  document.getElementById('anno-drawer-close').addEventListener('click', closeAllDrawers);

  function getSelInfo() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const text = sel.toString().trim();
    if (!text) return null;
    const sEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
    const eEl = range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer;
    const c1 = sEl && sEl.closest('.annotatable'), c2 = eEl && eEl.closest('.annotatable');
    if (!c1 || c1 !== c2) return null;
    const full = c1.textContent || '';
    const pre = document.createRange(); pre.selectNodeContents(c1); pre.setEnd(range.startContainer, range.startOffset);
    const idx = pre.toString().length, rawText = range.toString();
    const mcqCard = c1.closest('.mcq-card');
    const pTitle = mcqCard ? `題目 ${mcqCard.dataset.mcqId}` : getPageTitle(state.currentPage);
    return {
      range: range.cloneRange(), pageId: c1.dataset.annoContainer, pageNum: state.currentPage,
      pageTitle: pTitle, text: rawText,
      prefix: full.slice(Math.max(0, idx - 26), idx), suffix: full.slice(idx + rawText.length, idx + rawText.length + 26)
    };
  }

  function wrapRangeSafe(range, id, className = 'user-anno', attrName = 'annoId') {
    const root = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const targets = []; let n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue || !range.intersectsNode(n)) continue;
      const p = n.parentElement; if (p && (p.tagName === 'SCRIPT' || p.tagName === 'STYLE')) continue;
      targets.push(n);
    }
    targets.forEach(tn => {
      const s = tn === range.startContainer ? range.startOffset : 0;
      const e = tn === range.endContainer ? range.endOffset : tn.nodeValue.length;
      if (s >= e || !tn.nodeValue.slice(s, e).trim()) return;
      const target = s > 0 ? tn.splitText(s) : tn;
      if (e - s < target.nodeValue.length) target.splitText(e - s);
      const sp = document.createElement('span'); sp.className = className; sp.dataset[attrName] = id;
      target.parentNode.insertBefore(sp, target); sp.appendChild(target);
    });
  }

  function unwrapBySelector(sel) {
    const parents = new Set();
    document.querySelectorAll(sel).forEach(sp => {
      const p = sp.parentNode; if (!p) return; parents.add(p);
      while (sp.firstChild) p.insertBefore(sp.firstChild, sp);
      p.removeChild(sp);
    });
    parents.forEach(p => p.normalize());
  }

  function unwrapAnno(id) { unwrapBySelector(`.user-anno[data-anno-id="${id}"]`); }
  function unwrapHl(id) { unwrapBySelector(`.user-hl[data-hl-id="${id}"]`); }

  function addPureHighlight(selInfo) {
    if (!selInfo) return;
    const id = 'hl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    wrapRangeSafe(selInfo.range, id, 'user-hl', 'hlId');
    state.highlights = state.highlights || [];
    state.highlights.push({
      id, pageId: selInfo.pageId, pageNum: selInfo.pageNum,
      text: selInfo.text, prefix: selInfo.prefix, suffix: selInfo.suffix
    });
    window.getSelection().removeAllRanges();
    refreshAdjacentTints();
    saveState(true);
  }

  function deleteHighlight(id) {
    unwrapHl(id);
    state.highlights = (state.highlights || []).filter(h => h.id !== id);
    refreshAdjacentTints();
    saveState(true);
  }

  function anchorListOnContainer(container, list, className, attrName) {
    list.forEach(item => {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
      const nodes = []; let full = '', n;
      while ((n = walker.nextNode())) {
        if (n.nodeValue.length) { nodes.push({ node: n, start: full.length, end: full.length + n.nodeValue.length }); full += n.nodeValue; }
      }
      const p = item.prefix || '', t = item.text || '', s = item.suffix || '';
      if (!t) return;
      let idx = -1;
      if (p && s) { const m = full.indexOf(p + t + s); if (m !== -1) idx = m + p.length; }
      if (idx === -1 && p) { const m = full.indexOf(p + t); if (m !== -1) idx = m + p.length; }
      if (idx === -1 && s) { const m = full.indexOf(t + s); if (m !== -1) idx = m; }
      if (idx === -1) {
        const cands = [];
        let pos = full.indexOf(t);
        while (pos !== -1) { cands.push(pos); pos = full.indexOf(t, pos + 1); }
        if (cands.length === 1) {
          idx = cands[0];
        } else if (cands.length > 1) {
          let bestIdx = cands[0], bestScore = -1;
          cands.forEach(c => {
            const left = full.slice(Math.max(0, c - 36), c);
            const right = full.slice(c + t.length, c + t.length + 36);
            let sc = 0, k = 0, j = 0;
            while (k < p.length && k < left.length && p[p.length - 1 - k] === left[left.length - 1 - k]) k++;
            while (j < s.length && j < right.length && s[j] === right[j]) j++;
            sc += (k + j) * 4;
            for (let b = 0; b + 1 < p.length; b++) {
              const bg = p.slice(b, b + 2).trim();
              if (bg.length === 2 && left.includes(bg)) sc += 2;
            }
            for (let b = 0; b + 1 < s.length; b++) {
              const bg = s.slice(b, b + 2).trim();
              if (bg.length === 2 && right.includes(bg)) sc += 2;
            }
            for (let b = 0; b < p.length; b++) { if (p[b].trim() && left.includes(p[b])) sc += 0.5; }
            for (let b = 0; b < s.length; b++) { if (s[b].trim() && right.includes(s[b])) sc += 0.5; }
            if (sc > bestScore) { bestScore = sc; bestIdx = c; }
          });
          idx = bestIdx;
        }
      }
      if (idx === -1) return;
      const endIdx = idx + t.length;
      const st = nodes.find(x => idx >= x.start && idx < x.end);
      const en = nodes.find(x => endIdx > x.start && endIdx <= x.end);
      if (!st || !en) return;
      const r = document.createRange(); r.setStart(st.node, idx - st.start); r.setEnd(en.node, endIdx - en.start);
      wrapRangeSafe(r, item.id, className, attrName);
    });
  }

  function areSpansAdjacent(elA, elB) {
    if (!elA || !elB) return false;
    try {
      const r = document.createRange();
      r.setStartAfter(elA);
      r.setEndBefore(elB);
      const between = r.toString();
      return between.length <= 2 && /^[\s、，。；：！？・｜,.;:]*$/.test(between);
    } catch (e) {
      return false;
    }
  }

  function refreshAdjacentTints() {
    [['.user-anno[data-anno-id]', 'annoId'], ['.user-hl[data-hl-id]', 'hlId']].forEach(([sel, key]) => {
      document.querySelectorAll('.annotatable').forEach(container => {
        const spans = Array.from(container.querySelectorAll(sel));
        if (!spans.length) return;
        const groups = [];
        spans.forEach(sp => {
          const id = sp.dataset[key];
          if (!groups.length || groups[groups.length - 1].id !== id) {
            groups.push({ id, spans: [sp] });
          } else {
            groups[groups.length - 1].spans.push(sp);
          }
        });
        let prevAlt = false;
        groups.forEach((g, idx) => {
          let isAlt = false;
          if (idx > 0) {
            const prevG = groups[idx - 1];
            const prevLast = prevG.spans[prevG.spans.length - 1];
            const curFirst = g.spans[0];
            if (areSpansAdjacent(prevLast, curFirst)) isAlt = !prevAlt;
          }
          prevAlt = isAlt;
          g.spans.forEach(sp => sp.classList.toggle('alt-tint', isAlt));
        });
      });
    });
  }

  function restoreAnnotationsForActivePage() {
    document.querySelectorAll('.annotatable').forEach(container => {
      const pid = container.dataset.annoContainer;
      if (!pid) return;
      const dismissed = state.dismissedMarks || {};
      // Clean up legacy index-based mark keys (e.g., ch06:m0) so they never hide formula marks
      Object.keys(dismissed).forEach(k => { if (/:m\d+$/.test(k)) delete dismissed[k]; });
      Array.from(container.querySelectorAll('mark')).forEach((mk) => {
        const mid = `${pid}:f:${(mk.textContent || '').trim()}`;
        mk.dataset.presetMarkId = mid;
        if (dismissed[mid]) {
          const p = mk.parentNode;
          if (p) {
            while (mk.firstChild) p.insertBefore(mk.firstChild, mk);
            p.removeChild(mk);
            p.normalize();
          }
        }
      });
      anchorListOnContainer(container, (state.highlights || []).filter(h => h.pageId === pid), 'user-hl', 'hlId');
      anchorListOnContainer(container, (state.annotations || []).filter(a => a.pageId === pid), 'user-anno', 'annoId');
    });
    refreshAdjacentTints();
  }

  let lastInputTouch = false;
  let selChangeTimer = null;
  let touchingFloatBar = false;
  let pendingMarkHits = { annoIds: [], hlIds: [] };

  const floatDelGroup = document.getElementById('float-del-group');
  const floatDelMain = document.getElementById('float-del-main');
  const floatDelArrow = document.getElementById('float-del-arrow');
  const floatDelMenu = document.getElementById('float-del-menu');
  const floatDelAnnoBtn = document.getElementById('float-del-anno-only');
  const floatDelHlBtn = document.getElementById('float-del-hl-only');

  function getIntersectingMarkIds(range) {
    const annoIds = new Set(), hlIds = new Set(), presetIds = new Set();
    if (!range) return { annoIds: [], hlIds: [], presetIds: [] };
    const root = range.commonAncestorContainer.nodeType === 3
      ? range.commonAncestorContainer.parentElement
      : range.commonAncestorContainer;
    const scope = (root && root.closest('.annotatable')) || root;
    if (!scope) return { annoIds: [], hlIds: [], presetIds: [] };
    scope.querySelectorAll('.user-anno[data-anno-id]').forEach(sp => {
      try { if (range.intersectsNode(sp)) annoIds.add(sp.dataset.annoId); } catch (e) {}
    });
    scope.querySelectorAll('.user-hl[data-hl-id]').forEach(sp => {
      try { if (range.intersectsNode(sp)) hlIds.add(sp.dataset.hlId); } catch (e) {}
    });
    scope.querySelectorAll('mark[data-preset-mark-id]').forEach(mk => {
      try { if (range.intersectsNode(mk)) presetIds.add(mk.dataset.presetMarkId); } catch (e) {}
    });
    return { annoIds: Array.from(annoIds), hlIds: Array.from(hlIds), presetIds: Array.from(presetIds) };
  }

  function deleteMarksInSelection(annoIds, hlIds, presetIds = []) {
    (annoIds || []).forEach(id => {
      unwrapAnno(id);
      state.annotations = (state.annotations || []).filter(x => x.id !== id);
    });
    (hlIds || []).forEach(id => {
      unwrapHl(id);
      state.highlights = (state.highlights || []).filter(h => h.id !== id);
    });
    if (presetIds && presetIds.length) {
      state.dismissedMarks = state.dismissedMarks || {};
      presetIds.forEach(mid => {
        unwrapBySelector(`mark[data-preset-mark-id="${mid}"]`);
        state.dismissedMarks[mid] = true;
      });
    }
    refreshAdjacentTints();
    saveState(true);
    renderAnnoDrawer();
    floatDelMenu.classList.remove('open');
    floatBar.style.display = 'none';
    if (window.getSelection) window.getSelection().removeAllRanges();
  }

  if (floatDelMain) {
    floatDelMain.addEventListener('click', e => {
      e.stopPropagation();
      deleteMarksInSelection(pendingMarkHits.annoIds, pendingMarkHits.hlIds, pendingMarkHits.presetIds);
    });
  }
  if (floatDelArrow) {
    floatDelArrow.addEventListener('click', e => {
      e.stopPropagation();
      floatDelMenu.classList.toggle('open');
    });
  }
  if (floatDelAnnoBtn) {
    floatDelAnnoBtn.addEventListener('click', e => {
      e.stopPropagation();
      deleteMarksInSelection(pendingMarkHits.annoIds, [], []);
    });
  }
  if (floatDelHlBtn) {
    floatDelHlBtn.addEventListener('click', e => {
      e.stopPropagation();
      deleteMarksInSelection([], pendingMarkHits.hlIds, pendingMarkHits.presetIds);
    });
  }
  document.addEventListener('click', e => {
    if (floatDelMenu && !e.target.closest('#float-del-group')) floatDelMenu.classList.remove('open');
  });

  floatBar.addEventListener('mousedown', e => e.preventDefault());
  floatBar.addEventListener('touchstart', () => { touchingFloatBar = true; }, { passive: true });
  floatBar.addEventListener('touchend', () => { setTimeout(() => { touchingFloatBar = false; }, 250); }, { passive: true });

  function isTouchMode() {
    return lastInputTouch || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }

  function showFloatBarIfSelected(useTouchPos) {
    if (document.querySelector('.modal-bg.open')) { floatBar.style.display = 'none'; return; }
    const info = getSelInfo();
    if (!info) {
      if (!touchingFloatBar) {
        floatBar.style.display = 'none';
        if (floatDelMenu) floatDelMenu.classList.remove('open');
      }
      return;
    }
    pendingSel = info;
    pendingMarkHits = getIntersectingMarkIds(info.range);
    const hasA = pendingMarkHits.annoIds.length > 0;
    const hasH = (pendingMarkHits.hlIds.length + (pendingMarkHits.presetIds ? pendingMarkHits.presetIds.length : 0)) > 0;
    if (floatDelMenu) floatDelMenu.classList.remove('open');
    if (floatDelGroup) {
      if (hasA && hasH) {
        floatDelGroup.style.display = 'inline-flex';
        floatDelMain.textContent = '🗑️ 全部刪除';
        floatDelArrow.style.display = 'inline-block';
      } else if (hasA) {
        floatDelGroup.style.display = 'inline-flex';
        floatDelMain.textContent = '🗑️ 刪除標註';
        floatDelArrow.style.display = 'none';
      } else if (hasH) {
        floatDelGroup.style.display = 'inline-flex';
        floatDelMain.textContent = '🗑️ 刪除螢光筆';
        floatDelArrow.style.display = 'none';
      } else {
        floatDelGroup.style.display = 'none';
      }
    }

    const rect = info.range.getBoundingClientRect();
    const selMidY = (rect.top + rect.bottom) / 2;
    const isUpperHalf = selMidY < window.innerHeight / 2;
    floatBar.classList.toggle('menu-up', isUpperHalf);
    floatBar.classList.toggle('menu-down', !isUpperHalf);
    if (floatDelArrow) floatDelArrow.textContent = isUpperHalf ? '▴' : '▾';

    floatBar.style.display = 'flex';
    const bw = floatBar.offsetWidth || (hasA || hasH ? 375 : 265);
    floatBar.style.transform = '';
    floatBar.style.bottom = 'auto';
    floatBar.style.left = `${Math.min(window.innerWidth - bw - 8, Math.max(8, rect.left + rect.width / 2 - bw / 2))}px`;
    if (useTouchPos) {
      // On iPad/Android: leave clearance for native blue teardrop selection handles
      if (isUpperHalf) {
        floatBar.style.top = `${Math.max(52, rect.top - 56)}px`;
      } else {
        floatBar.style.top = `${Math.min(window.innerHeight - 62, rect.bottom + 48)}px`;
      }
    } else {
      floatBar.style.top = `${Math.max(52, rect.top - 44)}px`;
    }
  }

  document.addEventListener('touchstart', e => {
    if (!e.target.closest('#floating-anno-bar')) lastInputTouch = true;
  }, { passive: true });

  document.addEventListener('mousedown', e => {
    if (!e.target.closest('#floating-anno-bar')) lastInputTouch = false;
  });

  document.addEventListener('mouseup', e => {
    if (e.target.closest('#anno-modal, #content-edit-modal, #floating-anno-bar, #anno-context-menu')) return;
    setTimeout(() => showFloatBarIfSelected(false), 10);
  });

  document.addEventListener('selectionchange', () => {
    if (!isTouchMode() || touchingFloatBar) return;
    clearTimeout(selChangeTimer);
    selChangeTimer = setTimeout(() => showFloatBarIfSelected(true), 160);
  });

  document.addEventListener('touchend', e => {
    if (e.target.closest('#anno-modal, #content-edit-modal, #floating-anno-bar, #anno-context-menu')) return;
    setTimeout(() => showFloatBarIfSelected(true), 120);
  }, { passive: true });
  floatHlBtn.addEventListener('click', e => { e.stopPropagation(); if (pendingSel) addPureHighlight(pendingSel); floatBar.style.display = 'none'; });
  floatBtn.addEventListener('click', e => { e.stopPropagation(); if (pendingSel) openAnnoModal(null, pendingSel); floatBar.style.display = 'none'; });
  floatCopyBtn.addEventListener('click', e => {
    e.stopPropagation();
    const txt = (pendingSel && pendingSel.text) || window.getSelection().toString();
    copyTextReliable(txt);
    floatBar.style.display = 'none';
    window.getSelection().removeAllRanges();
  });

  function buildSelInfoFromElements(firstEl, lastEl) {
    if (!firstEl || !lastEl) return null;
    const c1 = firstEl.closest('.annotatable');
    if (!c1) return null;
    const range = document.createRange();
    range.setStartBefore(firstEl);
    range.setEndAfter(lastEl);
    const rawText = range.toString();
    if (!rawText.trim()) return null;
    const full = c1.textContent || '';
    const pre = document.createRange();
    pre.selectNodeContents(c1);
    pre.setEnd(range.startContainer, range.startOffset);
    const idx = pre.toString().length;
    const mcqCard = c1.closest('.mcq-card');
    const pTitle = mcqCard ? `題目 ${mcqCard.dataset.mcqId}` : getPageTitle(state.currentPage);
    return {
      range, pageId: c1.dataset.annoContainer, pageNum: state.currentPage,
      pageTitle: pTitle, text: rawText,
      prefix: full.slice(Math.max(0, idx - 26), idx),
      suffix: full.slice(idx + rawText.length, idx + rawText.length + 26)
    };
  }

  function dismissPresetMark(mid) {
    unwrapBySelector(`mark[data-preset-mark-id="${mid}"]`);
    state.dismissedMarks = state.dismissedMarks || {};
    state.dismissedMarks[mid] = true;
    refreshAdjacentTints();
    saveState(true);
  }

  function showPresetMarkMenu(markEl, clientX, clientY) {
    const mid = markEl.dataset.presetMarkId;
    ctxMenu.innerHTML = '<div class="ctx-item" id="ctx-anno-hl">✏️ 在此範圍添加批註</div><div class="ctx-item danger" id="ctx-del-hl">🗑️ 移除螢光筆</div>';
    ctxMenu.style.left = `${Math.min(window.innerWidth - 175, Math.max(12, clientX))}px`;
    ctxMenu.style.top = `${Math.min(window.innerHeight - 95, Math.max(12, clientY))}px`;
    ctxMenu.style.display = 'block';
    document.getElementById('ctx-anno-hl').onclick = () => {
      ctxMenu.style.display = 'none';
      const info = buildSelInfoFromElements(markEl, markEl);
      if (info) { pendingSel = info; openAnnoModal(null, info); }
    };
    document.getElementById('ctx-del-hl').onclick = () => { ctxMenu.style.display = 'none'; dismissPresetMark(mid); };
  }

  function showHlMenu(hlSpan, clientX, clientY) {
    const hid = hlSpan.dataset.hlId;
    ctxMenu.innerHTML = '<div class="ctx-item" id="ctx-anno-hl">✏️ 在此範圍添加批註</div><div class="ctx-item danger" id="ctx-del-hl">🗑️ 移除螢光筆</div>';
    ctxMenu.style.left = `${Math.min(window.innerWidth - 175, Math.max(12, clientX))}px`;
    ctxMenu.style.top = `${Math.min(window.innerHeight - 95, Math.max(12, clientY))}px`;
    ctxMenu.style.display = 'block';
    document.getElementById('ctx-anno-hl').onclick = () => {
      ctxMenu.style.display = 'none';
      const c1 = hlSpan.closest('.annotatable');
      const spans = c1 ? Array.from(c1.querySelectorAll(`.user-hl[data-hl-id="${hid}"]`)) : [hlSpan];
      const info = buildSelInfoFromElements(spans[0] || hlSpan, spans[spans.length - 1] || hlSpan);
      if (info) { pendingSel = info; openAnnoModal(null, info); }
    };
    document.getElementById('ctx-del-hl').onclick = () => { ctxMenu.style.display = 'none'; deleteHighlight(hid); };
  }

  document.addEventListener('contextmenu', e => {
    const sp = e.target.closest('.user-anno'), hl = e.target.closest('.user-hl'), sel = getSelInfo();
    if (sel) {
      if (isTouchMode()) return;
      e.preventDefault(); pendingSel = sel;
      const hits = getIntersectingMarkIds(sel.range);
      const hasA = hits.annoIds.length > 0, hasH = (hits.hlIds.length + hits.presetIds.length) > 0;
      let extraDel = '';
      if (hasA && hasH) {
        extraDel = '<div class="ctx-item danger" id="ctx-del-all">🗑️ 全部刪除</div><div class="ctx-item danger" id="ctx-del-a">🗑️ 刪除標註</div><div class="ctx-item danger" id="ctx-del-h">🗑️ 刪除螢光筆</div>';
      } else if (hasA) {
        extraDel = '<div class="ctx-item danger" id="ctx-del-a">🗑️ 刪除標註</div>';
      } else if (hasH) {
        extraDel = '<div class="ctx-item danger" id="ctx-del-h">🗑️ 刪除螢光筆</div>';
      }
      ctxMenu.innerHTML = '<div class="ctx-item" id="ctx-hl">🖍️ 螢光筆</div><div class="ctx-item" id="ctx-add">✏️ 添加批註</div><div class="ctx-item" id="ctx-copy">📋 複製</div>' + extraDel;
      ctxMenu.style.left = `${Math.min(window.innerWidth - 160, e.clientX)}px`;
      ctxMenu.style.top = `${Math.min(window.innerHeight - (extraDel ? 210 : 120), e.clientY)}px`;
      ctxMenu.style.display = 'block';
      document.getElementById('ctx-hl').onclick = () => { ctxMenu.style.display = 'none'; addPureHighlight(pendingSel); };
      document.getElementById('ctx-add').onclick = () => { ctxMenu.style.display = 'none'; openAnnoModal(null, pendingSel); };
      document.getElementById('ctx-copy').onclick = () => { ctxMenu.style.display = 'none'; copyTextReliable(pendingSel.text); };
      const bAll = document.getElementById('ctx-del-all');
      if (bAll) bAll.onclick = () => { ctxMenu.style.display = 'none'; deleteMarksInSelection(hits.annoIds, hits.hlIds, hits.presetIds); };
      const bA = document.getElementById('ctx-del-a');
      if (bA) bA.onclick = () => { ctxMenu.style.display = 'none'; deleteMarksInSelection(hits.annoIds, [], []); };
      const bH = document.getElementById('ctx-del-h');
      if (bH) bH.onclick = () => { ctxMenu.style.display = 'none'; deleteMarksInSelection([], hits.hlIds, hits.presetIds); };
    } else if (sp) {
      e.preventDefault(); const aid = sp.dataset.annoId;
      ctxMenu.innerHTML = '<div class="ctx-item" id="ctx-anno-to-hl">🖍️ 在此範圍加螢光筆</div><div class="ctx-item" id="ctx-edit">✏️ 編輯批註</div><div class="ctx-item danger" id="ctx-del">🗑️ 刪除批註</div>';
      ctxMenu.style.left = `${Math.min(window.innerWidth - 175, e.clientX)}px`;
      ctxMenu.style.top = `${Math.min(window.innerHeight - 130, e.clientY)}px`;
      ctxMenu.style.display = 'block';
      document.getElementById('ctx-anno-to-hl').onclick = () => { ctxMenu.style.display = 'none'; addHighlightForAnnoId(aid); };
      document.getElementById('ctx-edit').onclick = () => { ctxMenu.style.display = 'none'; openAnnoModal(aid, null); };
      document.getElementById('ctx-del').onclick = () => { ctxMenu.style.display = 'none'; deleteAnno(aid); };
    } else if (hl) {
      e.preventDefault();
      showHlMenu(hl, e.clientX, e.clientY);
    } else if (e.target.closest('mark[data-preset-mark-id]')) {
      e.preventDefault();
      showPresetMarkMenu(e.target.closest('mark[data-preset-mark-id]'), e.clientX, e.clientY);
    } else ctxMenu.style.display = 'none';
  });
  let tooltipHideTimer = null, activeTooltipAnnoId = null;

  function showAnnoTooltip(spanEl) {
    const aid = spanEl.dataset.annoId;
    const a = state.annotations.find(x => x.id === aid);
    if (!a) return;
    clearTimeout(tooltipHideTimer);
    activeTooltipAnnoId = aid;
    tooltip.textContent = '';
    if (a.note) {
      const txtDiv = document.createElement('div');
      txtDiv.textContent = a.note;
      tooltip.appendChild(txtDiv);
    }
    if (a.images && a.images.length) {
      const wrap = document.createElement('div');
      wrap.className = 'tt-imgs';
      a.images.forEach(src => {
        const im = document.createElement('img');
        im.src = src;
        wrap.appendChild(im);
      });
      tooltip.appendChild(wrap);
    }
    if (a.groupId) {
      const siblings = (state.annotations || []).filter(x => x.groupId === a.groupId && x.id !== a.id);
      if (siblings.length) {
        const lkWrap = document.createElement('div');
        lkWrap.className = 'tt-links';
        const lbl = document.createElement('span');
        lbl.textContent = '🔗 同筆記出現於：';
        lkWrap.appendChild(lbl);
        siblings.forEach(sib => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tt-link-pill';
          btn.dataset.jumpLinkedAnno = sib.id;
          const shortTitle = (sib.pageTitle || `第 ${sib.pageNum} 頁`).split('｜')[0];
          btn.textContent = `${shortTitle}・${(sib.text || '').slice(0, 8)}`;
          lkWrap.appendChild(btn);
        });
        tooltip.appendChild(lkWrap);
      }
    }
    const actWrap = document.createElement('div');
    actWrap.className = 'tt-links';
    const hlBtn = document.createElement('button');
    hlBtn.type = 'button';
    hlBtn.className = 'tt-link-pill';
    hlBtn.dataset.hlFromAnno = a.id;
    hlBtn.textContent = '🖍️ 在此範圍加螢光筆';
    actWrap.appendChild(hlBtn);
    tooltip.appendChild(actWrap);

    tooltip.style.display = 'block';
    const rect = spanEl.getBoundingClientRect();
    const tw = tooltip.offsetWidth || 320;
    const th = tooltip.offsetHeight || 160;
    tooltip.style.left = `${Math.max(12, Math.min(window.innerWidth - tw - 12, rect.left))}px`;
    tooltip.style.top = `${rect.bottom + th + 12 > window.innerHeight ? Math.max(12, rect.top - th - 10) : rect.bottom + 8}px`;
  }

  function scheduleTooltipHide() {
    clearTimeout(tooltipHideTimer);
    tooltipHideTimer = setTimeout(() => {
      tooltip.style.display = 'none';
      activeTooltipAnnoId = null;
    }, 1000);
  }

  document.addEventListener('click', e => {
    if (!e.target.closest('#anno-context-menu')) ctxMenu.style.display = 'none';
    const sp = e.target.closest('.user-anno');
    if (sp && !window.getSelection().toString()) {
      showAnnoTooltip(sp);
      return;
    }
    const hl = e.target.closest('.user-hl');
    if (hl && !window.getSelection().toString()) {
      const r = hl.getBoundingClientRect();
      showHlMenu(hl, r.left, r.bottom + 6);
      return;
    }
    const pm = e.target.closest('mark[data-preset-mark-id]');
    if (pm && !window.getSelection().toString()) {
      const r = pm.getBoundingClientRect();
      showPresetMarkMenu(pm, r.left, r.bottom + 6);
      return;
    }
    if (!e.target.closest('#anno-tooltip')) {
      clearTimeout(tooltipHideTimer);
      tooltip.style.display = 'none';
      activeTooltipAnnoId = null;
    }
  });
  document.addEventListener('mouseover', e => {
    const sp = e.target.closest('.user-anno');
    if (sp) showAnnoTooltip(sp);
  });
  document.addEventListener('mouseout', e => {
    if (e.target.closest('.user-anno')) scheduleTooltipHide();
  });
  tooltip.addEventListener('mouseenter', () => clearTimeout(tooltipHideTimer));
  tooltip.addEventListener('mouseleave', () => scheduleTooltipHide());
  function addHighlightForAnnoId(aid) {
    if (!aid) return;
    const spans = Array.from(document.querySelectorAll(`.user-anno[data-anno-id="${aid}"]`));
    if (!spans.length) return;
    const info = buildSelInfoFromElements(spans[0], spans[spans.length - 1]);
    if (info) {
      addPureHighlight(info);
      copyToast.textContent = '🖍️ 已在此批註範圍加上螢光筆';
      copyToast.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 1800);
    }
  }

  tooltip.addEventListener('click', (e) => {
    e.stopPropagation();
    const hlFromBtn = e.target.closest('[data-hl-from-anno]');
    if (hlFromBtn) {
      clearTimeout(tooltipHideTimer);
      tooltip.style.display = 'none';
      activeTooltipAnnoId = null;
      addHighlightForAnnoId(hlFromBtn.dataset.hlFromAnno);
      return;
    }
    const lkBtn = e.target.closest('[data-jump-linked-anno]');
    if (lkBtn) {
      clearTimeout(tooltipHideTimer);
      tooltip.style.display = 'none';
      activeTooltipAnnoId = null;
      jumpToAnnotationById(lkBtn.dataset.jumpLinkedAnno, true);
      return;
    }
    const aid = activeTooltipAnnoId;
    clearTimeout(tooltipHideTimer);
    tooltip.style.display = 'none';
    activeTooltipAnnoId = null;
    if (aid) openAnnoModal(aid, null);
  });

  let jumpBackStack = [];
  const jumpBackPill = document.getElementById('jump-back-pill');
  const jumpBackGo = document.getElementById('jump-back-go');
  const jumpBackDismiss = document.getElementById('jump-back-dismiss');

  function updateJumpBackPill() {
    if (!jumpBackPill || !jumpBackGo) return;
    if (!jumpBackStack.length) {
      jumpBackPill.style.display = 'none';
      return;
    }
    const top = jumpBackStack[jumpBackStack.length - 1];
    jumpBackGo.textContent = `↩ 返回第 ${top.pageNum} 頁`;
    jumpBackPill.style.display = 'inline-flex';
  }

  function pushJumpOrigin() {
    jumpBackStack.push({
      pageNum: state.currentPage || 1,
      scrollY: window.scrollY || 0,
      arenaSnap: Object.assign({}, arenaState)
    });
    if (jumpBackStack.length > 20) jumpBackStack.shift();
    updateJumpBackPill();
  }

  function jumpToAnnotationById(annoId, recordOrigin = true) {
    const target = (state.annotations || []).find(x => x.id === annoId);
    if (!target) return;
    if (recordOrigin) pushJumpOrigin();
    // If target annotation is on Page 28 (Arena), switch filter/page so the question is visible
    if (target.pageNum === 28 && target.pageId && target.pageId.startsWith('mcq-')) {
      const qid = target.pageId.slice(4);
      const findInList = (list) => list.findIndex(q => q.id === qid);
      let filtered = EXAMS.filter(q => {
        if (arenaState.era === 'recent5' && q.y < 110) return false;
        if (arenaState.era === 'old5' && q.y >= 110) return false;
        if (arenaState.subject !== 'ALL' && q.sub !== arenaState.subject) return false;
        if (arenaState.session !== 'ALL' && q.s !== arenaState.session) return false;
        return true;
      });
      let idx = findInList(filtered);
      if (idx === -1) {
        arenaState = { era: 'all', subject: 'ALL', session: 'ALL', pageIdx: 0 };
        filtered = EXAMS;
        idx = findInList(filtered);
      }
      if (idx !== -1) arenaState.pageIdx = Math.floor(idx / 15);
      pendingArenaAutoScroll = false;
      state.currentPage = 28;
      renderCurrentPage();
      hideFloatingUI();
    } else {
      goToPage(target.pageNum);
    }
    setTimeout(() => {
      const sp = document.querySelector(`.user-anno[data-anno-id="${target.id}"]`);
      if (sp) {
        sp.scrollIntoView({ behavior: 'smooth', block: 'center' });
        sp.classList.add('flash-ring');
        setTimeout(() => sp.classList.remove('flash-ring'), 1800);
      }
    }, 130);
  }

  if (jumpBackGo) {
    jumpBackGo.addEventListener('click', () => {
      const prev = jumpBackStack.pop();
      updateJumpBackPill();
      if (!prev) return;
      if (prev.pageNum === 28 && prev.arenaSnap) {
        arenaState = Object.assign({}, prev.arenaSnap);
        pendingArenaAutoScroll = false;
        state.currentPage = 28;
        renderCurrentPage();
        hideFloatingUI();
      } else {
        goToPage(prev.pageNum);
      }
      setTimeout(() => window.scrollTo({ top: prev.scrollY, behavior: 'smooth' }), 60);
    });
  }
  if (jumpBackDismiss) {
    jumpBackDismiss.addEventListener('click', () => {
      jumpBackStack = [];
      updateJumpBackPill();
    });
  }

  // Linked/Shared Annotation Picker inside Anno Modal
  let linkedGroupId = null;
  const annoLinkBox = document.getElementById('anno-link-box');
  const annoLinkSearch = document.getElementById('anno-link-search');
  const annoLinkList = document.getElementById('anno-link-list');
  const annoLinkedBadge = document.getElementById('anno-linked-badge');
  const annoLinkedText = document.getElementById('anno-linked-text');
  const annoUnlinkBtn = document.getElementById('anno-unlink-btn');

  function getUniqueNoteTemplates() {
    const seen = new Set();
    const out = [];
    (state.annotations || []).slice().reverse().forEach(a => {
      const key = a.groupId || a.id;
      if (seen.has(key)) return;
      seen.add(key);
      const count = a.groupId ? (state.annotations || []).filter(x => x.groupId === a.groupId).length : 1;
      out.push({ key, anno: a, count });
    });
    return out;
  }

  function renderLinkOptions() {
    if (!annoLinkList) return;
    const q = (annoLinkSearch && annoLinkSearch.value || '').trim().toLowerCase();
    const all = getUniqueNoteTemplates().filter(item => {
      if (!q) return true;
      const a = item.anno;
      return ((a.note || '') + ' ' + (a.text || '') + ' ' + (a.pageTitle || '')).toLowerCase().includes(q);
    });
    if (!all.length) {
      annoLinkList.innerHTML = '<div style="padding:8px 10px;color:var(--muted);font-size:12.5px;">找不到符合的已有批註</div>';
    } else {
      annoLinkList.innerHTML = all.slice(0, 12).map(it => {
        const a = it.anno;
        const preview = (a.note || '圖片批註').replace(/\s+/g, ' ').slice(0, 42);
        return `<div class="anno-link-opt" data-pick-link-id="${a.id}"><div style="font-weight:700;color:var(--primary);">${escapeHtmlText((a.text || '').slice(0, 26))} <span style="font-weight:400;color:var(--muted);">— ${escapeHtmlText((a.pageTitle || '').split('｜')[0])}${it.count > 1 ? `・共 ${it.count} 處` : ''}</span></div><div style="color:var(--muted);">${escapeHtmlText(preview)}</div></div>`;
      }).join('');
    }
    annoLinkList.classList.add('open');
  }

  if (annoLinkSearch) {
    annoLinkSearch.addEventListener('focus', () => {
      if (!annoLinkSearch.value.trim() && pendingSel && pendingSel.text) {
        annoLinkSearch.value = pendingSel.text.trim();
        setTimeout(() => annoLinkSearch.select(), 0);
      }
      renderLinkOptions();
    });
    annoLinkSearch.addEventListener('input', renderLinkOptions);
  }
  if (annoLinkList) {
    annoLinkList.addEventListener('click', e => {
      const opt = e.target.closest('[data-pick-link-id]');
      if (!opt) return;
      const src = (state.annotations || []).find(x => x.id === opt.dataset.pickLinkId);
      if (!src) return;
      if (!src.groupId) src.groupId = 'g_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      linkedGroupId = src.groupId;
      annoText.value = src.note || '';
      draftImages = Array.isArray(src.images) ? src.images.slice() : [];
      renderDraftImages();
      annoLinkList.classList.remove('open');
      annoLinkSearch.value = '';
      if (annoLinkedBadge && annoLinkedText) {
        annoLinkedText.textContent = `🔗 已連結至共用筆記「${(src.text || '').slice(0, 14)}」— 改一邊即全部同步`;
        annoLinkedBadge.style.display = 'flex';
      }
    });
  }
  if (annoUnlinkBtn) {
    annoUnlinkBtn.addEventListener('click', () => {
      linkedGroupId = null;
      if (annoLinkedBadge) annoLinkedBadge.style.display = 'none';
    });
  }

  function openAnnoModal(aid, sel) {
    editingId = aid;
    linkedGroupId = null;
    if (annoLinkList) annoLinkList.classList.remove('open');
    if (annoLinkSearch) annoLinkSearch.value = '';
    if (annoLinkedBadge) annoLinkedBadge.style.display = 'none';

    if (aid) {
      const a = state.annotations.find(x => x.id === aid); if (!a) return;
      document.getElementById('anno-modal-title').textContent = '編輯個人批註';
      annoQuote.textContent = `「${a.text}」`; annoText.value = a.note || '';
      draftImages = Array.isArray(a.images) ? a.images.slice() : [];
      annoDelBtn.style.display = 'inline-block';
      if (annoLinkBox) annoLinkBox.style.display = 'none';
      if (a.groupId) {
        const sibCnt = (state.annotations || []).filter(x => x.groupId === a.groupId && x.id !== a.id).length;
        if (sibCnt > 0 && annoLinkedBadge && annoLinkedText) {
          annoLinkedText.textContent = `🔗 此批註與另外 ${sibCnt} 處共用 — 修改會同步更新全部位置`;
          annoLinkedBadge.style.display = 'flex';
          if (annoUnlinkBtn) annoUnlinkBtn.style.display = 'none';
        }
      }
    } else if (sel) {
      document.getElementById('anno-modal-title').textContent = '新增個人批註';
      annoQuote.textContent = `「${sel.text}」`; annoText.value = '';
      draftImages = [];
      annoDelBtn.style.display = 'none';
      if (annoLinkBox) annoLinkBox.style.display = (state.annotations && state.annotations.length) ? 'block' : 'none';
      if (annoUnlinkBtn) annoUnlinkBtn.style.display = 'inline-block';
    }
    initDraftNote = annoText.value.trim();
    initDraftImgsJson = JSON.stringify(draftImages);
    renderDraftImages();
    annoModal.classList.add('open'); setTimeout(() => annoText.focus(), 30);
  }

  function saveCurrentAnno() {
    const note = annoText.value.trim();
    if (!note && draftImages.length === 0) { alert('請輸入批註文字或貼上圖片！'); return false; }
    if (editingId) {
      const a = state.annotations.find(x => x.id === editingId);
      if (a) {
        const nowTs = Date.now();
        a.note = note; a.images = draftImages.slice(); a.updatedAt = nowTs;
        if (a.groupId) {
          state.annotations.forEach(x => {
            if (x.groupId === a.groupId) { x.note = note; x.images = draftImages.slice(); x.updatedAt = nowTs; }
          });
        }
      }
    } else if (pendingSel) {
      const nowTs = Date.now();
      const id = 'a_' + nowTs + '_' + Math.random().toString(36).slice(2, 6);
      wrapRangeSafe(pendingSel.range, id);
      const newObj = {
        id, pageId: pendingSel.pageId, pageNum: pendingSel.pageNum, pageTitle: pendingSel.pageTitle,
        text: pendingSel.text, prefix: pendingSel.prefix, suffix: pendingSel.suffix,
        note, images: draftImages.slice(), updatedAt: nowTs
      };
      if (linkedGroupId) {
        newObj.groupId = linkedGroupId;
        state.annotations.forEach(x => {
          if (x.groupId === linkedGroupId) { x.note = note; x.images = draftImages.slice(); x.updatedAt = nowTs; }
        });
      }
      state.annotations.push(newObj);
      window.getSelection().removeAllRanges();
    }
    refreshAdjacentTints(); saveState(true); renderAnnoDrawer(); annoModal.classList.remove('open');
    return true;
  }

  document.getElementById('anno-cancel-btn').addEventListener('click', () => annoModal.classList.remove('open'));
  document.getElementById('anno-save-btn').addEventListener('click', saveCurrentAnno);

  // Click dark backdrop outside modal-box -> close, or open custom HTML confirm modal if modified
  const dirtyModal = document.getElementById('dirty-modal');
  annoModal.addEventListener('click', (e) => {
    if (e.target !== annoModal) return;
    const isDirty = (annoText.value.trim() !== initDraftNote) || (JSON.stringify(draftImages) !== initDraftImgsJson);
    if (!isDirty) {
      annoModal.classList.remove('open');
      return;
    }
    dirtyModal.classList.add('open');
  });
  document.getElementById('dirty-save').addEventListener('click', () => {
    dirtyModal.classList.remove('open');
    saveCurrentAnno();
  });
  document.getElementById('dirty-discard').addEventListener('click', () => {
    dirtyModal.classList.remove('open');
    annoModal.classList.remove('open');
  });
  document.getElementById('dirty-cancel').addEventListener('click', () => {
    dirtyModal.classList.remove('open');
    annoText.focus();
  });

  // Enter to save & close (respects Chinese IME composition!), Shift+Enter for newline
  annoText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      saveCurrentAnno();
    }
  });
  function deleteAnno(id) {
    unwrapAnno(id);
    state.annotations = state.annotations.filter(x => x.id !== id);
    refreshAdjacentTints();
    saveState(true); renderAnnoDrawer();
  }
  annoDelBtn.addEventListener('click', () => { if (editingId) { deleteAnno(editingId); annoModal.classList.remove('open'); } });

  function escapeHtmlText(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  const annoSearchInput = document.getElementById('anno-drawer-search');
  if (annoSearchInput) annoSearchInput.addEventListener('input', () => renderAnnoDrawer());

  function renderAnnoDrawer() {
    const body = document.getElementById('anno-drawer-body');
    if (!state.annotations.length) {
      body.innerHTML = '<p style="color:#6b7280;font-size:13.5px;text-align:center;margin-top:30px;">尚無批註。在正文中反白選字點擊「✏️ 添加批註」即可新增文字或貼上圖片！</p>';
      return;
    }
    const q = (annoSearchInput && annoSearchInput.value || '').trim().toLowerCase();
    const list = state.annotations.slice().reverse().filter(a => {
      if (!q) return true;
      const hay = ((a.note || '') + ' ' + (a.text || '') + ' ' + (a.pageTitle || '') + ' 第' + a.pageNum + '頁').toLowerCase();
      return hay.includes(q);
    });
    if (!list.length) {
      body.innerHTML = '<p style="color:#6b7280;font-size:13.5px;text-align:center;margin-top:24px;">找不到符合「' + escapeHtmlText(q) + '」的批註</p>';
      return;
    }
    const countTip = q ? `<div style="font-size:12px;color:var(--purple);font-weight:700;margin-bottom:8px;">找到 ${list.length} 筆符合的批註</div>` : '';
    body.innerHTML = countTip + list.map(a => `
      <div class="drawer-item" data-jump-anno="${a.id}" data-jump-page="${a.pageNum}">
        <div style="font-size:11.5px;color:var(--purple);font-weight:700;display:flex;justify-content:space-between;">
          <span>第 ${a.pageNum} 頁｜${a.pageTitle}</span>
          <span data-del-anno="${a.id}" style="color:#dc2626;cursor:pointer;">✕ 刪除</span>
        </div>
        <div style="font-size:12px;color:var(--muted);border-left:2px solid var(--purple);padding-left:7px;margin:4px 0;">${escapeHtmlText(a.text.slice(0,65))}</div>
        ${a.note ? `<div style="font-size:13.5px;white-space:pre-wrap;word-break:break-word;">${escapeHtmlText(a.note)}</div>` : ''}
        ${a.images && a.images.length ? `<div class="drawer-anno-imgs">${a.images.map(src => `<img src="${src}" data-zoom-src="${src}" alt="批註圖片">`).join('')}</div>` : ''}
      </div>
    `).join('');
  }
  document.getElementById('anno-drawer-body').addEventListener('click', e => {
    if (e.target.closest('[data-zoom-src]')) return;
    const d = e.target.closest('[data-del-anno]');
    if (d) { e.stopPropagation(); deleteAnno(d.dataset.delAnno); return; }
    const it = e.target.closest('[data-jump-anno]');
    if (it) {
      closeAllDrawers();
      jumpToAnnotationById(it.dataset.jumpAnno, true);
    }
  });

  // ==================== INLINE CONTENT EDITOR + GITHUB AUTO-COMMIT ====================
  const editModal = document.getElementById('content-edit-modal');
  const editTitleEl = document.getElementById('edit-modal-title');
  const editFieldsWrap = document.getElementById('edit-fields-wrap');
  const editLivePreview = document.getElementById('edit-live-preview');
  const editResetBtn = document.getElementById('edit-reset-btn');
  const editSaveBtn = document.getElementById('edit-save-btn');
  let activeEditTarget = null; // { mode: 'intro'|'card'|'cheatsheet', chId, cardId }

  function autoGrowTextarea(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.max(72, ta.scrollHeight + 4) + 'px';
  }

  function autoGrowAllEditTextareas() {
    if (!editFieldsWrap) return;
    editFieldsWrap.querySelectorAll('textarea').forEach(autoGrowTextarea);
  }

  function renderEditLivePreview() {
    if (!editLivePreview || !activeEditTarget) return;
    if (activeEditTarget.mode === 'cheatsheet') {
      const el = document.getElementById('ed-cheatsheet');
      editLivePreview.innerHTML = el ? el.value : '';
      return;
    }
    if (activeEditTarget.mode === 'intro') {
      const el = document.getElementById('ed-intro');
      const val = el ? el.value.trim() : '';
      editLivePreview.innerHTML = `
        <div class="zero-intro">
          <div class="zero-intro-head"><strong>🧭 零基礎導讀：</strong></div>
          <div>${mdInlineToHtml(val)}</div>
        </div>
      `;
      return;
    }
    if (activeEditTarget.mode === 'card') {
      const g = id => { const x = document.getElementById(id); return x ? x.value.trim() : ''; };
      const title = g('ed-title');
      const formula = g('ed-formula');
      const plain = g('ed-plain');
      const orig = g('ed-orig');
      const herbs = g('ed-herbs');
      const trap = g('ed-trap');
      editLivePreview.innerHTML = `
        <div class="k-card">
          <div class="k-head"><div><h3>${escapeHtmlText(title || '未命名卡片')}</h3></div></div>
          <div class="formula-strip">🎯 秒殺公式：${mdInlineToHtml(formula)}</div>
          <div class="plain-box"><strong>💡 零基礎白話病機：</strong>${mdInlineToHtml(plain)}</div>
          ${orig ? `<div class="orig-box"><strong>📜 完整古文原文與題眼：</strong><br>${mdInlineToHtml(orig)}</div>` : ''}
          ${herbs ? `<div class="herbs-box">${mdInlineToHtml(herbs)}</div>` : ''}
          ${trap ? `<div class="trap-box"><strong>⚠️ 國考高頻陷阱：</strong>${mdInlineToHtml(trap)}</div>` : ''}
        </div>
      `;
    }
  }

  if (editFieldsWrap) {
    editFieldsWrap.addEventListener('input', e => {
      if (e.target && e.target.tagName === 'TEXTAREA') autoGrowTextarea(e.target);
      renderEditLivePreview();
    });
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  async function commitFileToGitHub(path, contentStr, message) {
    if (!syncCfg.token || !syncCfg.repo) return { ok: false, reason: 'no_repo' };
    const branch = syncCfg.branch || 'main';
    const apiUrl = `https://api.github.com/repos/${syncCfg.repo}/contents/${path}`;
    try {
      let sha = undefined;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
        headers: { 'Authorization': `token ${syncCfg.token}`, 'Accept': 'application/vnd.github.v3+json' }
      });
      if (getRes.ok) {
        const info = await getRes.json();
        sha = info.sha;
      }
      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: {
          'Authorization': `token ${syncCfg.token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message,
          content: utf8ToBase64(contentStr),
          branch,
          sha
        })
      });
      if (!putRes.ok) {
        const errText = await putRes.text();
        return { ok: false, reason: `HTTP ${putRes.status}: ${errText.slice(0, 120)}` };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  async function commitChapterToGitHub(ch) {
    return commitFileToGitHub(`chapters/${ch.id}.md`, serializeChapterToMarkdown(ch), `Edit ${ch.id} ${ch.title} via web`);
  }

  function openContentEditor(targetStr) {
    const parts = targetStr.split(':');
    const mode = parts[0];
    state.cardEdits = state.cardEdits || {};
    if (mode === 'cheatsheet') {
      activeEditTarget = { mode: 'cheatsheet', chId: '', cardId: '' };
      editTitleEl.textContent = '✏️ 編輯考前最後一分鐘速記';
      const curHtml = state.cardEdits['cheatsheet'] || CHEATSHEET || '';
      editFieldsWrap.innerHTML = `
        <label>考前速記 HTML 內容</label>
        <textarea id="ed-cheatsheet" class="tall" style="min-height:260px;font-family:monospace;font-size:12.5px;"></textarea>
      `;
      document.getElementById('ed-cheatsheet').value = curHtml;
      editResetBtn.style.display = state.cardEdits['cheatsheet'] ? 'inline-flex' : 'none';
      editModal.classList.add('open');
      renderEditLivePreview();
      requestAnimationFrame(autoGrowAllEditTextareas);
      return;
    }
    const chId = parts[1];
    const cardId = parts[2] || '';
    const ch = CHAPTERS.find(x => x.id === chId);
    if (!ch) return;
    activeEditTarget = { mode, chId, cardId };

    if (mode === 'intro') {
      editTitleEl.textContent = `✏️ 編輯零基礎導讀 — ${ch.num}`;
      const curVal = state.cardEdits['intro:' + chId] || ch.zero_base_intro || '';
      editFieldsWrap.innerHTML = `
        <label>零基礎導讀內容</label>
        <textarea id="ed-intro" class="tall"></textarea>
      `;
      document.getElementById('ed-intro').value = curVal;
      editResetBtn.style.display = state.cardEdits['intro:' + chId] ? 'inline-flex' : 'none';
    } else if (mode === 'card') {
      const rawC = ch.cards.find(x => x.id === cardId);
      if (!rawC) return;
      const cur = Object.assign({}, rawC, state.cardEdits['card:' + cardId] || {});
      editTitleEl.textContent = `✏️ 編輯知識卡片 — ${cur.title}`;
      editFieldsWrap.innerHTML = `
        <label>卡片標題</label>
        <input type="text" id="ed-title">
        <label>🎯 秒殺公式</label>
        <textarea id="ed-formula"></textarea>
        <label>💡 零基礎白話病機</label>
        <textarea id="ed-plain" class="tall"></textarea>
        <label>📜 完整古文原文與題眼</label>
        <textarea id="ed-orig"></textarea>
        <label>💊 藥組與對照表 — 支援 Markdown 表格或 HTML</label>
        <textarea id="ed-herbs" class="tall"></textarea>
        <label>⚠️ 國考高頻陷阱</label>
        <textarea id="ed-trap"></textarea>
      `;
      document.getElementById('ed-title').value = cur.title || '';
      document.getElementById('ed-formula').value = cur.formula_line || '';
      document.getElementById('ed-plain').value = cur.plain_logic || '';
      document.getElementById('ed-orig').value = cur.original_text || '';
      document.getElementById('ed-herbs').value = cur.herbs_or_table || '';
      document.getElementById('ed-trap').value = cur.trap || '';
      editResetBtn.style.display = state.cardEdits['card:' + cardId] ? 'inline-flex' : 'none';
    }
    editModal.classList.add('open');
    renderEditLivePreview();
    requestAnimationFrame(autoGrowAllEditTextareas);
  }

  document.addEventListener('click', (e) => {
    const eb = e.target.closest('[data-edit-content]');
    if (eb) {
      openContentEditor(eb.dataset.editContent);
    }
  });

  document.getElementById('edit-cancel-btn').addEventListener('click', () => editModal.classList.remove('open'));
  editModal.addEventListener('click', (e) => { if (e.target === editModal) editModal.classList.remove('open'); });

  editResetBtn.addEventListener('click', () => {
    if (!activeEditTarget) return;
    const key = activeEditTarget.mode === 'cheatsheet'
      ? 'cheatsheet'
      : (activeEditTarget.mode === 'intro' ? 'intro:' + activeEditTarget.chId : 'card:' + activeEditTarget.cardId);
    if (state.cardEdits && state.cardEdits[key]) {
      delete state.cardEdits[key];
      saveState(true);
      renderCurrentPage();
      copyToast.textContent = '↩ 已還原為目前倉庫版本';
      copyToast.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 2000);
    }
    editModal.classList.remove('open');
  });

  editSaveBtn.addEventListener('click', async () => {
    if (!activeEditTarget) return;
    state.cardEdits = state.cardEdits || {};

    if (activeEditTarget.mode === 'cheatsheet') {
      const val = document.getElementById('ed-cheatsheet').value.trim();
      CHEATSHEET = val;
      state.cardEdits['cheatsheet'] = val;
      saveState(true);
      renderCurrentPage();
      editModal.classList.remove('open');
      if (syncCfg.token && syncCfg.repo) {
        copyToast.textContent = '⏳ 正在提交速記修改到 GitHub...';
        copyToast.style.display = 'block';
        const res = await commitFileToGitHub('data/cheatsheet.html', val + '\n', 'Edit cheatsheet via web');
        if (res.ok) {
          delete state.cardEdits['cheatsheet'];
          saveState(true);
          copyToast.textContent = '✅ 已自動提交速記到 GitHub！約 30 秒後同步至全部裝置';
        } else {
          copyToast.textContent = '✅ 已存本機與 Gist — GitHub 提交未成功，請確認 Token 含 repo 權限';
        }
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 3200);
      } else {
        copyToast.textContent = '✅ 已儲存速記並同步至 Gist 雲端';
        copyToast.style.display = 'block';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 2200);
      }
      return;
    }

    const ch = CHAPTERS.find(x => x.id === activeEditTarget.chId);
    if (!ch) return;

    if (activeEditTarget.mode === 'intro') {
      const val = document.getElementById('ed-intro').value.trim();
      ch.zero_base_intro = val;
      state.cardEdits['intro:' + ch.id] = val;
    } else if (activeEditTarget.mode === 'card') {
      const card = ch.cards.find(x => x.id === activeEditTarget.cardId);
      if (!card) return;
      const updated = {
        title: document.getElementById('ed-title').value.trim(),
        formula_line: document.getElementById('ed-formula').value.trim(),
        plain_logic: document.getElementById('ed-plain').value.trim(),
        original_text: document.getElementById('ed-orig').value.trim(),
        herbs_or_table: document.getElementById('ed-herbs').value.trim(),
        trap: document.getElementById('ed-trap').value.trim()
      };
      Object.assign(card, updated);
      state.cardEdits['card:' + card.id] = updated;
    }

    saveState(true);
    renderCurrentPage();
    editModal.classList.remove('open');

    // Attempt direct GitHub commit if Token + Repo configured
    if (syncCfg.token && syncCfg.repo) {
      copyToast.textContent = '⏳ 正在提交修改到 GitHub...';
      copyToast.style.display = 'block';
      const res = await commitChapterToGitHub(ch);
      if (res.ok) {
        const key = activeEditTarget.mode === 'intro' ? 'intro:' + ch.id : 'card:' + activeEditTarget.cardId;
        delete state.cardEdits[key];
        saveState(true);
        copyToast.textContent = '✅ 已自動提交到 GitHub！約 30 秒後同步至全部裝置';
      } else {
        copyToast.textContent = '✅ 已存本機與 Gist — GitHub 提交未成功，請確認 Token 已勾選 repo 權限';
      }
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 3200);
    } else {
      copyToast.textContent = '✅ 已儲存修改並同步至 Gist 雲端';
      copyToast.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { copyToast.style.display = 'none'; }, 2200);
    }
  });

  // ==================== ASYNC DATA LOADER ====================
  async function bootApp() {
    mainEl.innerHTML = '<div class="loading-card">⏳ 正在載入 26 章 Markdown 講義與歷屆真題庫...</div>';
    try {
      const bust = Date.now();
      const noCache = { cache: 'no-store' };
      const [idxRes, cheatRes] = await Promise.all([
        fetch(`data/chapters_index.json?v=${bust}`, noCache),
        fetch(`data/cheatsheet.html?v=${bust}`, noCache)
      ]);
      const idxData = await idxRes.json();
      MEDIA = idxData.media || {};
      CHEATSHEET = await cheatRes.text();

      const mdTexts = await Promise.all(
        idxData.chapters.map(meta => fetch(`chapters/${meta.id}.md?v=${bust}`, noCache).then(r => r.text()))
      );
      CHAPTERS = idxData.chapters.map((meta, i) => parseChapterMarkdown(mdTexts[i], meta));
      DAILY_QUEUE = buildDailyQueue();

      // Render immediately so user sees content right away, then load 4,665 exams in parallel
      renderCurrentPage();
      if (syncCfg.token && syncCfg.gistId) pullFromGist(true);
      else setSyncPill('☁️ 設定雲端同步', '');

      const examRes = await fetch(`data/exams.json?v=${bust}`, noCache);
      EXAMS = await examRes.json();
      const subEl = document.getElementById('brand-sub-count');
      if (subEl) subEl.textContent = `26 章 Markdown 教材・21 屆 ${EXAMS.length.toLocaleString()} 題真題・雲端雙向同步`;
      if ([1, 28, 29].includes(state.currentPage)) renderCurrentPage();
    } catch (err) {
      mainEl.innerHTML = `<div class="loading-card" style="color:#b91c1c;">⚠️ 載入資料失敗：${err.message}<br><br>請透過 GitHub Pages 網址或本機伺服器開啟，不要直接雙擊本機 index.html 檔案。</div>`;
    }
  }

  bootApp();
})();
