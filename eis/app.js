/* ==========================================================================
   Penguin EIS — Executive Command Center Application Logic
   - Preserves public Supabase anon key + Supabase Auth admin role gate
   - Parallel RPC telemetry: `eis_get_overview()` + `eis_get_insights()`
     with graceful fallback if insights RPC is unavailable
   - Triage mutations: `eis_update_report_status` & `eis_update_bug_status`
   - Dual Theme Switcher (Vibrant Sapphire Dark + Crisp Daylight Light)
   - Strict Preview Mode (`?demo=1` ONLY) with badged sample Alpha data
   ========================================================================== */

(() => {
  'use strict';

  const SUPABASE_URL = 'https://yeydspjcnjvpxivgodmy.supabase.co';
  const SUPABASE_ANON_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlleWRzcGpjbmp2cHhpdmdvZG15Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcwMDUzOTUsImV4cCI6MjA4MjU4MTM5NX0.jCgC7HKOLWRO9QypMqaLVn73QQ5Dd_9bSVk4MOo9MNE';

  const IS_DEMO_PREVIEW = new URLSearchParams(window.location.search).get('demo') === '1';

  const GENDER_COLORS = {
    Female: '#ec4899',
    Male: '#7c3aed',
    'Non-binary': '#0ea5e9',
    Other: '#14b8a6',
    Unspecified: '#f59e0b',
  };

  const MULTI_BAR_PALETTE = [
    '#7c3aed',
    '#0ea5e9',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#3b82f6',
    '#f97316',
  ];

  const DOW_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const DOW_FULL = ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];

  const TAB_TITLES = {
    overview: 'Executive Overview',
    users: 'Users & Cohort Directory',
    bugs: 'Bug Reports & Alpha Releases',
    reports: 'Moderation & Trust Queue',
    deletions: 'Retention & Churn Analytics',
    safety: 'Safety & Live Match Queue',
    broadcast: 'Global Official Broadcast',
  };

  let sb = null;
  const state = {
    isDemo: IS_DEMO_PREVIEW,
    theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
    tab: 'overview',
    engagementMode: 'modes',
    data: null,
    insights: null,
    insightsDegraded: false,
    broadcastInfo: { total_users: 0, push_users: 0, broadcasts: [] },
    user: null,
    refreshTimer: null,
    loading: false,
    filters: {
      usersSearch: '',
      usersGender: 'all',
      usersStatus: 'all',
      usersSort: 'newest',
      bugsSearch: '',
      bugsCategory: 'all',
      bugsStatus: 'all',
      reportsSearch: '',
      reportsStatus: 'all',
      deletionsSearch: '',
      deletionsGender: 'all',
      blocksSearch: '',
    },
  };

  const charts = {
    gender: null,
    growth: null,
    age: null,
    engagement: null,
    devices: null,
    delGender: null,
  };

  const $ = (id) => document.getElementById(id);
  const asArray = (v) => (Array.isArray(v) ? v : []);

  /* ------------------------------------------------------------------------
     Formatting, Escaping & Visual Micro-Components
     ------------------------------------------------------------------------ */
  function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeImageUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : '';
  }

  function fmtNumber(n) {
    const num = Number(n ?? 0);
    return Number.isFinite(num) ? Math.round(num).toLocaleString() : '0';
  }

  function fmtDecimal(n, digits = 1) {
    const num = Number(n ?? 0);
    return Number.isFinite(num) ? num.toFixed(digits) : (0).toFixed(digits);
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function fmtRelative(iso) {
    if (!iso) return 'Never';
    const diffMs = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diffMs)) return '—';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return fmtDate(iso);
  }

  function fmtHourEat(hour) {
    const h = ((Number(hour) % 24) + 24) % 24;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:00 ${period}`;
  }

  function animateValue(el, target, { suffix = '', decimals = 0, duration = 480 } = {}) {
    if (!el) return;
    const end = Number(target ?? 0);
    if (!Number.isFinite(end)) {
      el.textContent = `0${suffix}`;
      return;
    }
    const prev = Number(el.dataset.numVal);
    if (Number.isFinite(prev) && Math.abs(prev - end) < 0.001) {
      el.textContent =
        (decimals > 0 ? end.toFixed(decimals) : Math.round(end).toLocaleString()) + suffix;
      return;
    }
    const start = Number.isFinite(prev) ? prev : 0;
    el.dataset.numVal = String(end);
    const t0 = performance.now();

    function frame(now) {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = start + (end - start) * eased;
      el.textContent =
        (decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString()) + suffix;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function renderSparklineSvg(values, stroke, gradId) {
    const pts = asArray(values).map((v) => Math.max(0, Number(v || 0)));
    if (pts.length < 2) return '';
    const w = 96;
    const h = 38;
    const pad = 4;
    const max = Math.max(1, ...pts);
    const stepX = (w - pad * 2) / (pts.length - 1);

    const coords = pts.map((v, i) => {
      const x = +(pad + i * stepX).toFixed(1);
      const y = +(h - pad - (v / max) * (h - pad * 2)).toFixed(1);
      return [x, y];
    });

    const lineD = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
    const last = coords[coords.length - 1];
    const areaD = `${lineD} L${last[0]},${h - 1} L${coords[0][0]},${h - 1} Z`;

    return `
      <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path d="${areaD}" fill="url(#${gradId})"/>
        <path d="${lineD}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${stroke}"/>
      </svg>`;
  }

  function renderProgressRingSvg(pct, stroke) {
    const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
    const r = 19;
    const c = 2 * Math.PI * r;
    const offset = (c - (clamped / 100) * c).toFixed(2);
    const trackColor =
      state.theme === 'light' ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.16)';

    return `
      <svg viewBox="0 0 48 48" width="48" height="48">
        <circle cx="24" cy="24" r="${r}" fill="none" stroke="${trackColor}" stroke-width="4.5"/>
        <circle
          cx="24" cy="24" r="${r}"
          fill="none"
          stroke="${stroke}"
          stroke-width="4.5"
          stroke-linecap="round"
          stroke-dasharray="${c.toFixed(2)}"
          stroke-dashoffset="${offset}"
          transform="rotate(-90 24 24)"
        />
        <text x="24" y="27.5" text-anchor="middle" font-size="10" font-weight="800" fill="currentColor">${Math.round(clamped)}%</text>
      </svg>`;
  }

  function genderColor(label) {
    return GENDER_COLORS[label] || '#0ea5e9';
  }

  function genderBadgeHtml(gender) {
    const g = gender || 'Unspecified';
    const cls =
      g === 'Female' ? 'gender-female' : g === 'Male' ? 'gender-male' : 'gender-other';
    return `<span class="gender-badge ${cls}">${escapeHtml(g)}</span>`;
  }

  function avatarVariantClass(seed) {
    const s = String(seed || '');
    const code = s.charCodeAt(0) || 0;
    const variants = ['', 'av-pink', 'av-emerald', 'av-amber'];
    return variants[code % variants.length];
  }

  function reportStatusChip(status) {
    switch (status) {
      case 'open':
        return '<span class="chip chip-amber">Open Review</span>';
      case 'reviewed':
        return '<span class="chip chip-cyan">Reviewed</span>';
      case 'action_taken':
        return '<span class="chip chip-rose">Action Taken</span>';
      case 'dismissed':
        return '<span class="chip">Dismissed</span>';
      default:
        return `<span class="chip">${escapeHtml(status || 'unknown')}</span>`;
    }
  }

  function bugCategoryBadge(category) {
    const cat = String(category || 'bug').toLowerCase();
    switch (cat) {
      case 'crash':
        return '<span class="cat-badge cat-crash">Crash</span>';
      case 'idea':
        return '<span class="cat-badge cat-idea">Idea</span>';
      case 'feedback':
        return '<span class="cat-badge cat-feedback">Feedback</span>';
      default:
        return '<span class="cat-badge cat-bug">Bug</span>';
    }
  }

  function bugStatusChip(status) {
    switch (status) {
      case 'new':
        return '<span class="chip chip-rose">New</span>';
      case 'triaged':
        return '<span class="chip chip-amber">Triaged</span>';
      case 'fixed':
        return '<span class="chip chip-emerald">Fixed</span>';
      case 'wont_fix':
        return '<span class="chip">Won\'t Fix</span>';
      default:
        return `<span class="chip">${escapeHtml(status || 'new')}</span>`;
    }
  }

  function showToast(message, isError = false) {
    const root = $('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'toast-error' : ''}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function showAuthAlert(msg, isSuccess = false) {
    const box = $('auth-alert');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.classList.remove('alert-ok');
      box.textContent = '';
      return;
    }
    box.classList.toggle('alert-ok', Boolean(isSuccess));
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  /* ------------------------------------------------------------------------
     Theme Management (Vibrant Sapphire Dark <-> Crisp Daylight Light)
     ------------------------------------------------------------------------ */
  function syncThemeLabel() {
    const lbl = $('theme-toggle-label');
    if (lbl) {
      lbl.textContent = state.theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    try {
      localStorage.setItem('penguin_eis_theme', state.theme);
    } catch (_) {}
    syncThemeLabel();
    if (state.data) {
      renderAll();
    }
  }

  /* ------------------------------------------------------------------------
     Data Normalization & Fallback Degradation
     ------------------------------------------------------------------------ */
  function normalizeOverview(raw) {
    const r = raw || {};
    return {
      generated_at: r.generated_at || new Date().toISOString(),
      kpis: r.kpis || {},
      gender_breakdown: asArray(r.gender_breakdown),
      deletion_gender_breakdown: asArray(r.deletion_gender_breakdown),
      age_brackets: asArray(r.age_brackets),
      daily_series: asArray(r.daily_series),
      message_types: asArray(r.message_types),
      chat_modes: asArray(r.chat_modes),
      report_reasons: asArray(r.report_reasons),
      users: asArray(r.users),
      reports: asArray(r.reports),
      deletions: asArray(r.deletions),
      blocks: asArray(r.blocks),
    };
  }

  function deriveFunnelFromOverview(ov) {
    const users = asArray(ov?.users);
    const total = Number(ov?.kpis?.total_users ?? users.length);
    const withPhoto = users.filter((u) => Boolean(safeImageUrl(u.image_url))).length;
    const chatted = users.filter((u) => Number(u.chats_count || 0) > 0).length;
    const madeFriend = users.filter((u) => Number(u.friends_count || 0) > 0).length;
    return [
      { stage: 'Signed up', count: total },
      { stage: 'Added a photo', count: withPhoto },
      { stage: 'Had a conversation', count: chatted },
      { stage: 'Made a friend', count: madeFriend },
    ];
  }

  function buildFallbackInsightsFromOverview(ov) {
    const users = asArray(ov?.users);
    const now = Date.now();
    const dayMs = 86400000;
    const dau = users.filter(
      (u) => u.is_online || (u.last_seen && now - new Date(u.last_seen).getTime() <= dayMs)
    ).length;
    const wau = users.filter(
      (u) => u.is_online || (u.last_seen && now - new Date(u.last_seen).getTime() <= 7 * dayMs)
    ).length;
    const mau = users.filter(
      (u) => u.is_online || (u.last_seen && now - new Date(u.last_seen).getTime() <= 30 * dayMs)
    ).length;
    const total = Number(ov?.kpis?.total_users ?? users.length);
    const stickiness_pct = mau > 0 ? +((dau / mau) * 100).toFixed(1) : 0;

    return {
      active: { dau, wau, mau, total, stickiness_pct },
      app_versions: [],
      devices: [],
      bug_counts: {
        total: 0,
        new_count: 0,
        triaged: 0,
        fixed: 0,
        wont_fix: 0,
        crashes: 0,
        last_7d: 0,
      },
      bug_reports: [],
      activity_heatmap: [],
      top_users: [],
      funnel: deriveFunnelFromOverview(ov),
    };
  }

  function normalizeInsights(raw, ov) {
    if (!raw || typeof raw !== 'object') {
      return buildFallbackInsightsFromOverview(ov);
    }
    const fallback = buildFallbackInsightsFromOverview(ov);
    const funnel = asArray(raw.funnel);
    return {
      active: raw.active || fallback.active,
      app_versions: asArray(raw.app_versions),
      devices: asArray(raw.devices),
      bug_counts: raw.bug_counts || fallback.bug_counts,
      bug_reports: asArray(raw.bug_reports),
      activity_heatmap: asArray(raw.activity_heatmap),
      top_users: asArray(raw.top_users),
      funnel: funnel.length > 0 ? funnel : fallback.funnel,
    };
  }

  /* ------------------------------------------------------------------------
     Demo Preview Dataset (Strictly used ONLY when `?demo=1`)
     ------------------------------------------------------------------------ */
  function createDemoDataset() {
    const now = Date.now();
    const hrs = (h) => new Date(now - h * 3600 * 1000).toISOString();
    const days = (d) => new Date(now - d * 86400 * 1000).toISOString();

    const daily_series = [];
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(now - i * 86400 * 1000);
      const dayStr = dt.toISOString().slice(0, 10);
      const wave = Math.max(0, Math.round(Math.sin((30 - i) * 0.35) * 2 + (i < 10 ? 3 : 1)));
      const signups = i % 5 === 0 ? wave + 2 : wave;
      const deletions = i === 12 || i === 4 ? 1 : 0;
      const messages = Math.max(14, Math.round((32 - i) * 4.6 + (i % 3) * 22));
      daily_series.push({ day: dayStr, signups, deletions, messages });
    }

    const users = [
      {
        id: 'a91f4c10-81bc-4e82-9a14-01f98a220101',
        display_name: 'Nadia Namukasa',
        email: 'nadia.namukasa@mak.ac.ug',
        gender: 'Female',
        age: 22,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.05),
        created_at: days(18),
        call_seconds_used: 2540,
        friends_count: 3,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 19,
      },
      {
        id: 'b82e1d20-44c1-4b91-83d1-02f98a220102',
        display_name: 'Trevor Mugisha',
        email: 'trevor.mugisha@gmail.com',
        gender: 'Male',
        age: 24,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.1),
        created_at: days(21),
        call_seconds_used: 1920,
        friends_count: 2,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 16,
      },
      {
        id: 'c73d9e30-22a4-4f10-91a2-03f98a220103',
        display_name: 'Amina Nakato',
        email: 'amina.nakato@ucu.ac.ug',
        gender: 'Female',
        age: 21,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.2),
        created_at: days(14),
        call_seconds_used: 1380,
        friends_count: 2,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 14,
      },
      {
        id: 'd64c8f40-19b8-4c44-80e5-04f98a220104',
        display_name: 'Kelvin Ochieng',
        email: 'kelvin.ochieng@outlook.com',
        gender: 'Male',
        age: 26,
        image_url: '',
        is_online: false,
        last_seen: hrs(3.5),
        created_at: days(16),
        call_seconds_used: 420,
        friends_count: 0,
        reports_received: 2,
        blocks_received: 1,
        chats_count: 11,
      },
      {
        id: 'e55b7a50-67f2-4d39-99b4-05f98a220105',
        display_name: 'Chloe Atim',
        email: 'chloe.atim@gmail.com',
        gender: 'Female',
        age: 23,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.08),
        created_at: days(9),
        call_seconds_used: 890,
        friends_count: 1,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 9,
      },
      {
        id: 'f46a6b60-38d9-4a12-8b77-06f98a220106',
        display_name: 'Derrick Ssempijja',
        email: 'derrick.ssem@gmail.com',
        gender: 'Male',
        age: 25,
        image_url: '',
        is_online: false,
        last_seen: hrs(7),
        created_at: days(11),
        call_seconds_used: 610,
        friends_count: 1,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 8,
      },
      {
        id: '13795c70-92e1-4e77-a512-07f98a220107',
        display_name: 'Maya Kansiime',
        email: 'maya.kansiime@gmail.com',
        gender: 'Female',
        age: 20,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.3),
        created_at: days(6),
        call_seconds_used: 310,
        friends_count: 0,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 6,
      },
      {
        id: '22884d80-51a3-4b88-b623-08f98a220108',
        display_name: 'Brian Wasswa',
        email: 'bwasswa99@gmail.com',
        gender: 'Male',
        age: 28,
        image_url: '',
        is_online: false,
        last_seen: hrs(19),
        created_at: days(5),
        call_seconds_used: 0,
        friends_count: 0,
        reports_received: 1,
        blocks_received: 1,
        chats_count: 5,
      },
      {
        id: '31973e90-74c5-4d15-92c1-09f98a220109',
        display_name: 'Zuri Babirye',
        email: 'zuri.babirye@icloud.com',
        gender: 'Female',
        age: 22,
        image_url: '',
        is_online: false,
        last_seen: hrs(11),
        created_at: days(3),
        call_seconds_used: 540,
        friends_count: 1,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 7,
      },
      {
        id: '40a62fa0-10e7-4c92-88a0-10f98a220110',
        display_name: 'jordan_alpha',
        email: 'jordan.tester@penguin.app',
        gender: 'Unspecified',
        age: 24,
        image_url: '',
        is_online: true,
        last_seen: hrs(0.15),
        created_at: days(2),
        call_seconds_used: 180,
        friends_count: 0,
        reports_received: 0,
        blocks_received: 0,
        chats_count: 4,
      },
    ];

    const overview = normalizeOverview({
      generated_at: new Date().toISOString(),
      kpis: {
        total_users: 48,
        online_now: 9,
        new_7d: 14,
        new_30d: 48,
        deleted_total: 2,
        deleted_30d: 2,
        avg_days_before_leaving: 4.5,
        retention_pct: 96.0,
        open_reports: 2,
        total_reports: 4,
        unique_reported_users: 2,
        total_blocks: 3,
        total_chats: 84,
        anon_chats: 69,
        friend_chats: 15,
        voice_chats: 22,
        reveal_rate_pct: 17.9,
        total_messages: 2460,
        messages_24h: 318,
        total_calls: 37,
        total_voice_minutes: 146.5,
        active_queue: 4,
      },
      gender_breakdown: [
        { gender: 'Male', count: 25, pct: 52.1, online_count: 4 },
        { gender: 'Female', count: 20, pct: 41.7, online_count: 4 },
        { gender: 'Unspecified', count: 3, pct: 6.2, online_count: 1 },
      ],
      deletion_gender_breakdown: [
        { gender: 'Male', count: 1, pct: 50.0 },
        { gender: 'Female', count: 1, pct: 50.0 },
      ],
      age_brackets: [
        { bracket: '18–20', count: 11 },
        { bracket: '21–24', count: 23 },
        { bracket: '25–29', count: 10 },
        { bracket: '30–34', count: 3 },
        { bracket: '35+', count: 1 },
      ],
      daily_series,
      message_types: [
        { type: 'Text', count: 1980 },
        { type: 'Audio Note', count: 245 },
        { type: 'Image', count: 148 },
        { type: 'Voice Call', count: 87 },
      ],
      chat_modes: [
        { category: 'Anonymous Chat', count: 69 },
        { category: 'Voice Match', count: 22 },
        { category: 'Revealed Friends', count: 15 },
      ],
      report_reasons: [
        { reason: 'Spam or off-platform solicitation', count: 2 },
        { reason: 'Rude language during anonymous chat', count: 1 },
        { reason: 'Profile impersonation concern', count: 1 },
      ],
      users,
      reports: [
        {
          id: 'rep-demo-1',
          status: 'open',
          reason: 'Spam or off-platform solicitation — repeatedly pasting external group link in first 30 seconds.',
          admin_notes: '',
          created_at: hrs(2.4),
          reviewed_at: null,
          reporter_id: users[0].id,
          reporter_name: 'Nadia Namukasa',
          reporter_email: 'nadia.namukasa@mak.ac.ug',
          reported_user_id: users[3].id,
          reported_name: 'Kelvin Ochieng',
          reported_email: 'kelvin.ochieng@outlook.com',
          reported_gender: 'Male',
          reported_is_active: true,
          reported_total_reports: 2,
        },
        {
          id: 'rep-demo-2',
          status: 'open',
          reason: 'Rude language during anonymous chat after reveal request was declined.',
          admin_notes: 'Checking chat metadata before issuing warning.',
          created_at: hrs(9.5),
          reviewed_at: null,
          reporter_id: users[2].id,
          reporter_name: 'Amina Nakato',
          reporter_email: 'amina.nakato@ucu.ac.ug',
          reported_user_id: users[7].id,
          reported_name: 'Brian Wasswa',
          reported_email: 'bwasswa99@gmail.com',
          reported_gender: 'Male',
          reported_is_active: true,
          reported_total_reports: 1,
        },
        {
          id: 'rep-demo-3',
          status: 'action_taken',
          reason: 'Spam or off-platform solicitation in anonymous match room.',
          admin_notes: 'First warning sent to tester account.',
          created_at: days(4),
          reviewed_at: days(3.8),
          reporter_id: users[4].id,
          reporter_name: 'Chloe Atim',
          reporter_email: 'chloe.atim@gmail.com',
          reported_user_id: users[3].id,
          reported_name: 'Kelvin Ochieng',
          reported_email: 'kelvin.ochieng@outlook.com',
          reported_gender: 'Male',
          reported_is_active: true,
          reported_total_reports: 2,
        },
      ],
      deletions: [
        {
          id: 'del-demo-1',
          deleted_user_id: '991a0011-aaaa-4111-8111-000000000001',
          display_name: ' Sharon Nabirye',
          email: 'sharon.nabirye@gmail.com',
          gender: 'Female',
          age_at_deletion: 22,
          joined_at: days(10),
          deleted_at: days(4),
          days_active: 6,
          reports_received: 0,
          chats_count: 3,
          reason: 'Re-registering with university email',
        },
        {
          id: 'del-demo-2',
          deleted_user_id: '991a0022-bbbb-4222-8222-000000000002',
          display_name: 'Mark Kigozi',
          email: 'mark.kigozi@yahoo.com',
          gender: 'Male',
          age_at_deletion: 25,
          joined_at: days(15),
          deleted_at: days(12),
          days_active: 3,
          reports_received: 0,
          chats_count: 1,
          reason: 'User-initiated account deletion',
        },
      ],
      blocks: [
        {
          id: 'blk-demo-1',
          created_at: hrs(2.3),
          user_id: users[0].id,
          blocker_name: 'Nadia Namukasa',
          blocker_email: 'nadia.namukasa@mak.ac.ug',
          blocked_user_id: users[3].id,
          blocked_name: 'Kelvin Ochieng',
          blocked_email: 'kelvin.ochieng@outlook.com',
        },
        {
          id: 'blk-demo-2',
          created_at: hrs(9.4),
          user_id: users[2].id,
          blocker_name: 'Amina Nakato',
          blocker_email: 'amina.nakato@ucu.ac.ug',
          blocked_user_id: users[7].id,
          blocked_name: 'Brian Wasswa',
          blocked_email: 'bwasswa99@gmail.com',
        },
        {
          id: 'blk-demo-3',
          created_at: days(6),
          user_id: users[4].id,
          blocker_name: 'Chloe Atim',
          blocker_email: 'chloe.atim@gmail.com',
          blocked_user_id: users[3].id,
          blocked_name: 'Kelvin Ochieng',
          blocked_email: 'kelvin.ochieng@outlook.com',
        },
      ],
    });

    const activity_heatmap = [];
    for (let dow = 1; dow <= 7; dow++) {
      for (let hour = 0; hour < 24; hour++) {
        let base = 0;
        if (hour >= 19 && hour <= 22) base = 14 + ((dow * 3 + hour) % 15);
        else if (hour >= 12 && hour <= 15) base = 5 + ((dow + hour) % 7);
        else if (hour >= 8 && hour <= 11) base = 2 + ((dow + hour) % 4);
        else if (hour === 23 || hour === 0) base = 6 + (dow % 5);
        if (dow === 5 && hour === 21) base = 38; // Peak Friday 9 PM EAT
        if (dow === 3 && hour === 21) base = 32;
        if (base > 0) activity_heatmap.push({ dow, hour, count: base });
      }
    }

    const insights = normalizeInsights(
      {
        active: {
          dau: 21,
          wau: 36,
          mau: 45,
          total: 48,
          stickiness_pct: 46.7,
        },
        app_versions: [
          { version: '1.0.4', build: 14, users: 31, last_seen: hrs(0.05) },
          { version: '1.0.3', build: 12, users: 11, last_seen: hrs(2.1) },
          { version: '1.0.1', build: 8, users: 4, last_seen: days(2) },
          { version: 'Unknown (pre-updater)', build: null, users: 2, last_seen: null },
        ],
        devices: [
          { device: 'Samsung Galaxy A54', users: 11 },
          { device: 'Tecno Camon 20 Pro', users: 9 },
          { device: 'Infinix Note 30', users: 8 },
          { device: 'Google Pixel 7a', users: 7 },
          { device: 'Redmi Note 12', users: 6 },
          { device: 'Samsung Galaxy S22', users: 5 },
        ],
        bug_counts: {
          total: 6,
          new_count: 3,
          triaged: 1,
          fixed: 2,
          wont_fix: 0,
          crashes: 1,
          last_7d: 5,
        },
        bug_reports: [
          {
            id: 'bug-demo-1',
            category: 'crash',
            message:
              'App froze briefly and closed when switching from Bluetooth earbuds to speakerphone mid-voice match after 4 minutes.',
            status: 'new',
            admin_notes: '',
            created_at: hrs(1.6),
            resolved_at: null,
            app_version: '1.0.4',
            app_build: '14',
            device_model: 'Tecno Camon 20 Pro',
            os_version: '13',
            user_id: users[1].id,
            reporter_name: 'Trevor Mugisha',
            reporter_email: 'trevor.mugisha@gmail.com',
          },
          {
            id: 'bug-demo-2',
            category: 'bug',
            message:
              'Mutual Friend Reveal confetti plays smoothly, but avatar takes ~5 seconds to unblur on 3G mobile data.',
            status: 'new',
            admin_notes: '',
            created_at: hrs(5.2),
            resolved_at: null,
            app_version: '1.0.4',
            app_build: '14',
            device_model: 'Samsung Galaxy A54',
            os_version: '14',
            user_id: users[0].id,
            reporter_name: 'Nadia Namukasa',
            reporter_email: 'nadia.namukasa@mak.ac.ug',
          },
          {
            id: 'bug-demo-3',
            category: 'idea',
            message:
              'Would love a subtle icebreaker prompt chip at the top of anonymous chat when both people are quiet for 20 seconds!',
            status: 'new',
            admin_notes: '',
            created_at: hrs(14),
            resolved_at: null,
            app_version: '1.0.4',
            app_build: '14',
            device_model: 'Google Pixel 7a',
            os_version: '14',
            user_id: users[2].id,
            reporter_name: 'Amina Nakato',
            reporter_email: 'amina.nakato@ucu.ac.ug',
          },
          {
            id: 'bug-demo-4',
            category: 'bug',
            message:
              'Keyboard overlapped the reply bubble on smaller screen density when replying to a long message.',
            status: 'triaged',
            admin_notes: 'Reproduced on 360dp viewport; scheduling fix for build 15.',
            created_at: days(2),
            resolved_at: null,
            app_version: '1.0.3',
            app_build: '12',
            device_model: 'Infinix Note 30',
            os_version: '13',
            user_id: users[4].id,
            reporter_name: 'Chloe Atim',
            reporter_email: 'chloe.atim@gmail.com',
          },
          {
            id: 'bug-demo-5',
            category: 'feedback',
            message:
              'In-app OTA update banner worked first try! Downloaded build 14 in under 15 seconds.',
            status: 'fixed',
            admin_notes: 'Confirmed OTA updater verified across Kampala testers.',
            created_at: days(3),
            resolved_at: days(2.5),
            app_version: '1.0.4',
            app_build: '14',
            device_model: 'Redmi Note 12',
            os_version: '13',
            user_id: users[5].id,
            reporter_name: 'Derrick Ssempijja',
            reporter_email: 'derrick.ssem@gmail.com',
          },
        ],
        activity_heatmap,
        top_users: [
          { id: users[0].id, name: 'Nadia Namukasa', image_url: '', messages: 412 },
          { id: users[1].id, name: 'Trevor Mugisha', image_url: '', messages: 368 },
          { id: users[2].id, name: 'Amina Nakato', image_url: '', messages: 294 },
          { id: users[4].id, name: 'Chloe Atim', image_url: '', messages: 235 },
          { id: users[5].id, name: 'Derrick Ssempijja', image_url: '', messages: 189 },
          { id: users[8].id, name: 'Zuri Babirye', image_url: '', messages: 152 },
        ],
        funnel: [
          { stage: 'Signed up', count: 48 },
          { stage: 'Added a photo', count: 36 },
          { stage: 'Had a conversation', count: 31 },
          { stage: 'Made a friend', count: 12 },
        ],
      },
      overview
    );

    return { overview, insights };
  }

  /* ------------------------------------------------------------------------
     Authentication & Session Lifecycle (Preserves Admin JWT Enforcement)
     ------------------------------------------------------------------------ */
  function isAdminUser(user) {
    return Boolean(user && user.app_metadata && user.app_metadata.role === 'admin');
  }

  function showAuthScreen() {
    stopAutoRefresh();
    $('app-view').classList.add('hidden');
    $('auth-view').classList.remove('hidden');
  }

  function showAppScreen(user) {
    state.user = user;
    const email = user?.email || 'sergiobrey7@gmail.com';
    $('admin-email').textContent = email;
    $('admin-avatar').textContent = email.slice(0, 1).toUpperCase();
    $('admin-role-label').textContent = state.isDemo ? 'Demo Preview' : 'Super Admin';
    $('demo-banner').classList.toggle('hidden', !state.isDemo);
    $('demo-pill-inline').classList.toggle('hidden', !state.isDemo);
    $('auth-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
  }

  function enterDemoMode() {
    const { overview, insights } = createDemoDataset();
    state.data = overview;
    state.insights = insights;
    state.insightsDegraded = false;
    state.broadcastInfo = {
      total_users: Number(overview?.kpis?.total_users || 48),
      push_users: 39,
      broadcasts: [
        {
          id: 'bcast-demo-1',
          admin_email: 'sergiobrey7@gmail.com',
          title: 'Penguin Alpha Update Live! 🐧',
          body: 'Voice calls are now tuned to 4 crisp daily minutes with 2-minute mutual reveals and smoother 120Hz chat physics.',
          recipients_count: 48,
          push_tokens_count: 39,
          push_sent_count: 39,
          created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        },
      ],
    };
    showAppScreen({ email: 'sergiobrey7@gmail.com', demo: true });
    $('sync-status').textContent = 'Demo Preview Mode · Sample Alpha Telemetry';
    renderAll();
  }

  async function initSession() {
    const { data, error } = await sb.auth.getSession();
    if (error || !data?.session?.user) {
      showAuthScreen();
      return;
    }
    const user = data.session.user;
    if (!isAdminUser(user)) {
      await sb.auth.signOut();
      showAuthAlert('Access denied: this account does not have Penguin EIS admin privileges.');
      showAuthScreen();
      return;
    }
    showAppScreen(user);
    await loadDashboard(false);
    startAutoRefresh();
  }

  async function handleLogin(ev) {
    ev.preventDefault();
    showAuthAlert('');

    const email = $('login-email').value.trim();
    const password = $('login-password').value;
    const btn = $('login-submit');
    const lbl = btn.querySelector('.btn-label');
    const spn = btn.querySelector('.btn-spinner');

    btn.disabled = true;
    lbl.textContent = 'Verifying credentials…';
    spn.classList.remove('hidden');

    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const user = data?.user;
      if (!isAdminUser(user)) {
        await sb.auth.signOut();
        showAuthAlert(
          'Signed in, but your account is not authorized as a Penguin EIS admin.'
        );
        return;
      }

      $('login-password').value = '';
      showAppScreen(user);
      await loadDashboard(false);
      startAutoRefresh();
      showToast('Signed in to Penguin EIS Command Center');
    } catch (err) {
      const rawMsg = err?.message || 'Unable to sign in. Please check your credentials.';
      if (/invalid login credentials/i.test(rawMsg)) {
        showAuthAlert(
          `Incorrect password or unregistered email (${email}). Use your Penguin app password for sergiobrey7@gmail.com / sergiobreman7@gmail.com, or click "Send recovery email to this address" below.`
        );
      } else {
        showAuthAlert(rawMsg);
      }
    } finally {
      btn.disabled = false;
      lbl.textContent = 'Launch EIS Command Center';
      spn.classList.add('hidden');
    }
  }

  async function handleInlinePasswordReset() {
    if (!sb) return;
    const email = ($('login-email')?.value || '').trim();
    if (!email || !email.includes('@')) {
      showAuthAlert('Enter your administrator email address above first.');
      return;
    }
    const btn = $('btn-inline-reset');
    if (btn) btn.disabled = true;
    showAuthAlert('');
    try {
      const resetUrl = new URL('../reset-password/', window.location.href).href.split('?')[0];
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: resetUrl });
      if (error) throw error;
      showAuthAlert(
        `Recovery email requested for ${email}! Check your inbox & spam folder, then click "Have a reset code? →" below to paste the 6-digit code and set a new password.`,
        true
      );
    } catch (err) {
      showAuthAlert(err?.message || 'Could not send recovery email right now. Wait 60s and try again.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleLogout() {
    stopAutoRefresh();
    if (state.isDemo) {
      window.location.href = './';
      return;
    }
    if (sb) {
      await sb.auth.signOut();
    }
    state.data = null;
    state.insights = null;
    state.user = null;
    showAuthScreen();
    showToast('Signed out');
  }

  /* ------------------------------------------------------------------------
     Parallel RPC Fetching (`eis_get_overview` + `eis_get_insights`)
     ------------------------------------------------------------------------ */
  async function loadDashboard(silent = false) {
    if (state.isDemo) {
      renderAll();
      return;
    }
    if (state.loading) return;
    state.loading = true;
    const icon = $('refresh-icon');
    if (icon) icon.classList.add('spinning');

    try {
      const [ovRes, inRes, bcRes] = await Promise.allSettled([
        sb.rpc('eis_get_overview'),
        sb.rpc('eis_get_insights'),
        sb.rpc('eis_get_broadcast_history'),
      ]);

      if (ovRes.status === 'rejected') throw ovRes.reason;
      if (ovRes.value.error) throw ovRes.value.error;

      const overview = normalizeOverview(ovRes.value.data);
      state.data = overview;

      if (inRes.status === 'fulfilled' && !inRes.value.error && inRes.value.data) {
        state.insights = normalizeInsights(inRes.value.data, overview);
        state.insightsDegraded = false;
      } else {
        console.warn('EIS insights RPC unavailable; degrading gracefully:', inRes);
        state.insights = buildFallbackInsightsFromOverview(overview);
        state.insightsDegraded = true;
      }

      if (bcRes.status === 'fulfilled' && !bcRes.value.error && bcRes.value.data) {
        state.broadcastInfo = {
          total_users: Number(bcRes.value.data.total_users ?? overview.kpis?.total_users ?? 0),
          push_users: Number(bcRes.value.data.push_users ?? 0),
          broadcasts: asArray(bcRes.value.data.broadcasts),
        };
      } else {
        state.broadcastInfo = {
          total_users: Number(overview.kpis?.total_users ?? 0),
          push_users: 0,
          broadcasts: asArray(state.broadcastInfo?.broadcasts),
        };
      }

      renderAll();

      const syncedAt = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      $('sync-status').textContent = state.insightsDegraded
        ? `Synced live (overview mode) · ${syncedAt}`
        : `Synced live · ${syncedAt}`;
    } catch (err) {
      console.error('EIS load error:', err);
      $('sync-status').textContent = 'Sync failed — check admin session';
      if (!silent) {
        showToast(err?.message || 'Failed to load EIS telemetry', true);
      }
      if (String(err?.code) === '42501') {
        await handleLogout();
        showAuthAlert('Session no longer has admin access.');
      }
    } finally {
      state.loading = false;
      if (icon) icon.classList.remove('spinning');
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    if (state.isDemo) return;
    const toggle = $('auto-refresh-toggle');
    if (!toggle || !toggle.checked) return;
    state.refreshTimer = setInterval(() => {
      if (!document.hidden && state.user) {
        loadDashboard(true);
      }
    }, 30000);
  }

  function stopAutoRefresh() {
    if (state.refreshTimer) {
      clearInterval(state.refreshTimer);
      state.refreshTimer = null;
    }
  }

  /* ------------------------------------------------------------------------
     Master Render Orchestrator
     ------------------------------------------------------------------------ */
  function renderAll() {
    if (!state.data) return;
    const d = state.data;
    const ins = state.insights || buildFallbackInsightsFromOverview(d);

    // Sidebar badges
    $('nav-badge-users').textContent = fmtNumber(d.kpis.total_users);
    $('nav-badge-deletions').textContent = fmtNumber(d.kpis.deleted_total);
    $('nav-badge-blocks').textContent = fmtNumber(d.kpis.total_blocks);

    const newBugs = Number(ins.bug_counts?.new_count || 0);
    const totalBugs = Number(ins.bug_counts?.total || 0);
    const bugBadge = $('nav-badge-bugs');
    bugBadge.textContent = fmtNumber(newBugs > 0 ? newBugs : totalBugs);
    bugBadge.classList.toggle('pill-alert', newBugs > 0);

    const openRep = Number(d.kpis.open_reports || 0);
    const repBadge = $('nav-badge-reports');
    repBadge.textContent = fmtNumber(openRep);
    repBadge.classList.toggle('hidden', openRep === 0);

    renderExecutiveSignals(d, ins);
    renderOverview(d, ins);
    renderUsersSection(d);
    renderBugsSection(d, ins);
    renderReportsSection(d);
    renderDeletionsSection(d);
    renderSafetySection(d);
    renderBroadcastSection(d);
  }

  /* ------------------------------------------------------------------------
     EXECUTIVE DECISION SIGNALS ENGINE (Top of Overview)
     ------------------------------------------------------------------------ */
  function isKnownApkVersion(v) {
    if (!v || !v.version) return false;
    return !String(v.version).toLowerCase().includes('unknown');
  }

  function formatVersionLabel(v) {
    if (!v || !v.version) return 'Pre-updater';
    if (!isKnownApkVersion(v)) return String(v.version);
    const hasBuild = v.build !== null && v.build !== undefined && String(v.build) !== '';
    return hasBuild ? `v${v.version}+${v.build}` : `v${v.version}`;
  }

  function formatBugApkTag(b) {
    if (!b || !b.app_version) return 'APK N/A';
    const hasBuild =
      b.app_build !== null && b.app_build !== undefined && String(b.app_build) !== '';
    return hasBuild ? `v${b.app_version}+${b.app_build}` : `v${b.app_version}`;
  }

  function formatDeviceOsTag(b) {
    const dev = b?.device_model ? String(b.device_model).trim() : '';
    const os = b?.os_version ? String(b.os_version).trim() : '';
    const osPretty = os ? (/android|ios/i.test(os) ? os : `Android ${os}`) : '';
    if (dev && osPretty) return `${dev} · ${osPretty}`;
    return dev || osPretty || 'Device N/A';
  }

  function sortVersionsDesc(versions) {
    return [...asArray(versions)].sort((a, b) => {
      const aKnown = isKnownApkVersion(a) ? 1 : 0;
      const bKnown = isKnownApkVersion(b) ? 1 : 0;
      if (bKnown !== aKnown) return bKnown - aKnown;
      const bBuild = Number(b.build ?? -1);
      const aBuild = Number(a.build ?? -1);
      if (bBuild !== aBuild) return bBuild - aBuild;
      return String(b.version || '').localeCompare(String(a.version || ''), undefined, {
        numeric: true,
      });
    });
  }

  function computePeakHeatmapWindow(heatmap) {
    const cells = asArray(heatmap);
    if (cells.length === 0) return null;
    let best = null;
    let totalEvents = 0;
    for (const c of cells) {
      const cnt = Number(c.count || 0);
      totalEvents += cnt;
      if (!best || cnt > Number(best.count || 0)) {
        best = c;
      }
    }
    if (!best || Number(best.count || 0) === 0) return null;
    const rawDow = Number(best.dow || 1);
    const dow = rawDow === 0 ? 7 : Math.min(7, Math.max(1, rawDow));
    const hr = Number(best.hour || 0);
    return {
      dow,
      dayShort: DOW_NAMES[dow],
      dayFull: DOW_FULL[dow],
      hour: hr,
      windowLabel: `${fmtHourEat(hr)} – ${fmtHourEat((hr + 2) % 24)}`,
      hourLabel: fmtHourEat(hr),
      count: Number(best.count || 0),
      totalEvents,
    };
  }

  function renderExecutiveSignals(d, ins) {
    const k = d.kpis || {};
    const bc = ins.bug_counts || {};
    const act = ins.active || {};
    const totalUsers = Number(k.total_users || 0);
    const onlineNow = Number(k.online_now || 0);
    const activeQueue = Number(k.active_queue || 0);
    const openReports = Number(k.open_reports || 0);
    const newBugs = Number(bc.new_count || 0);
    const crashes = Number(bc.crashes || 0);

    const signals = [];

    // Signal 1: Bug/Crash & Moderation Triage
    if (crashes > 0 || newBugs > 0) {
      signals.push({
        tone: 'sig-rose',
        badgeCls: 'badge-rose',
        badge: 'Action Needed',
        title: `${fmtNumber(newBugs)} Untriaged Tester ${newBugs === 1 ? 'Log' : 'Logs'}${
          crashes > 0 ? ` (${fmtNumber(crashes)} Crash)` : ''
        }`,
        body:
          crashes > 0
            ? `Tester crash telemetry needs review before expanding Beta invites.${
                openReports > 0 ? ` Plus ${openReports} open user moderation report(s).` : ''
              }`
            : `Review new Alpha tester bug & idea submissions to keep release velocity high.`,
        cta: 'Triage Bug Queue →',
        jump: 'bugs',
      });
    } else if (openReports > 0) {
      signals.push({
        tone: 'sig-rose',
        badgeCls: 'badge-rose',
        badge: 'Action Needed',
        title: `${fmtNumber(openReports)} Open User ${
          openReports === 1 ? 'Report' : 'Reports'
        } Pending`,
        body: `${fmtNumber(k.unique_reported_users)} distinct flagged account(s) waiting for admin moderation review.`,
        cta: 'Open Moderation →',
        jump: 'reports',
      });
    } else {
      signals.push({
        tone: 'sig-emerald',
        badgeCls: 'badge-emerald',
        badge: 'Healthy',
        title: 'Zero Open Alerts or Crashes',
        body: `Moderation and tester bug queues are completely clear (${fmtNumber(
          bc.fixed
        )} bugs fixed, ${fmtNumber(k.total_reports)} reports handled).`,
        cta: 'Inspect QA Queue →',
        jump: 'bugs',
      });
    }

    // Signal 2: Activation & Friend-Reveal Funnel Bottleneck
    const funnel = asArray(ins.funnel);
    const fSignup = Number(funnel[0]?.count ?? totalUsers);
    const fPhoto = Number(funnel[1]?.count ?? 0);
    const fConvo = Number(funnel[2]?.count ?? 0);
    const fFriend = Number(funnel[3]?.count ?? 0);
    const revealPct = Number(k.reveal_rate_pct || 0);

    if (fConvo > 0 && (fFriend === 0 || fFriend / fConvo < 0.25)) {
      signals.push({
        tone: 'sig-amber',
        badgeCls: 'badge-amber',
        badge: 'Opportunity',
        title:
          fFriend === 0
            ? '0% Mutual Friend Conversion'
            : `Friend Reveal Bottleneck (${fmtDecimal(revealPct, 1)}%)`,
        body: `${fmtNumber(fConvo)} testers chatted (${fmtNumber(
          k.total_messages
        )} msgs), yet ${fmtNumber(
          fFriend
        )} became friends. Prompt mutual reveal earlier in active chats.`,
        cta: 'Inspect Users →',
        jump: 'users',
      });
    } else if (fSignup > 0 && fPhoto / fSignup < 0.55) {
      const photoPct = Math.round((fPhoto / fSignup) * 100);
      signals.push({
        tone: 'sig-amber',
        badgeCls: 'badge-amber',
        badge: 'Opportunity',
        title: `Avatar Upload Drop-Off (${photoPct}%)`,
        body: `Only ${fmtNumber(fPhoto)} of ${fmtNumber(
          fSignup
        )} signups added a photo. Nudging profile photos will lift post-reveal trust.`,
        cta: 'Browse Directory →',
        jump: 'users',
      });
    } else {
      const friendRate = fSignup > 0 ? Math.round((fFriend / fSignup) * 100) : 0;
      signals.push({
        tone: 'sig-emerald',
        badgeCls: 'badge-emerald',
        badge: 'Healthy',
        title: `Healthy Funnel (${friendRate}% Signup → Friend)`,
        body: `${fmtNumber(fConvo)} members had conversations and ${fmtNumber(
          fFriend
        )} formed mutual friendships (${fmtDecimal(revealPct, 1)}% chat reveal).`,
        cta: 'View Cohort →',
        jump: 'users',
      });
    }

    // Signal 3: Gender Balance & Live Matching Liquidity
    const genders = asArray(d.gender_breakdown);
    const topGender = [...genders].sort((a, b) => Number(b.pct || 0) - Number(a.pct || 0))[0];
    const genderMix =
      genders.length > 0
        ? genders
            .slice(0, 2)
            .map((g) => `${g.gender} ${Math.round(Number(g.pct || 0))}%`)
            .join(' / ')
        : 'No cohort data yet';
    const skewed = totalUsers >= 5 && topGender && Number(topGender.pct || 0) >= 68;

    signals.push({
      tone: skewed ? 'sig-amber' : 'sig-emerald',
      badgeCls: skewed ? 'badge-amber' : 'badge-emerald',
      badge: skewed ? 'Opportunity' : 'Healthy',
      title: skewed
        ? `Cohort Skew (${topGender.gender} ${Math.round(topGender.pct)}%)`
        : `Match Liquidity (${fmtNumber(onlineNow)} Online · ${fmtNumber(activeQueue)} Queued)`,
      body: skewed
        ? `Balance Beta invite links (${genderMix}) so live matchmaking (${fmtNumber(
            activeQueue
          )} queued) pairs faster.`
        : `Split is ${genderMix} with ${fmtDecimal(
            act.stickiness_pct || 0,
            1
          )}% DAU/MAU stickiness and ${fmtDecimal(k.retention_pct ?? 100, 1)}% retention.`,
      cta: 'Live Match Queue →',
      jump: 'safety',
    });

    // Signal 4: APK Version Adoption
    const sortedVers = sortVersionsDesc(ins.app_versions);
    const knownVers = sortedVers.filter(isKnownApkVersion);
    if (knownVers.length > 0) {
      const latest = knownVers[0];
      const latestUsers = Number(latest.users || 0);
      const trackedUsers = sortedVers.reduce((acc, v) => acc + Number(v.users || 0), 0);
      const denom = Math.max(totalUsers, trackedUsers, 1);
      const latestPct = Math.round((latestUsers / denom) * 100);
      const lagging = Math.max(0, denom - latestUsers);
      const verTag = formatVersionLabel(latest);

      signals.push({
        tone: latestPct >= 65 ? 'sig-violet' : 'sig-amber',
        badgeCls: latestPct >= 65 ? 'badge-violet' : 'badge-amber',
        badge: 'Release Health',
        title: `${verTag}: ${latestPct}% Adoption`,
        body:
          lagging > 0
            ? `${fmtNumber(latestUsers)} testers on latest APK; ${fmtNumber(
                lagging
              )} on older or pre-updater builds — trigger OTA update prompt.`
            : `All ${fmtNumber(latestUsers)} active testers are running the latest APK build.`,
        cta: 'APK Adoption →',
        jump: 'bugs',
      });
    } else if (sortedVers.length > 0) {
      const preCount = sortedVers.reduce((acc, v) => acc + Number(v.users || 0), 0);
      signals.push({
        tone: 'sig-amber',
        badgeCls: 'badge-amber',
        badge: 'Release Health',
        title: `0% on OTA APK (${fmtNumber(preCount)} Pre-Updater)`,
        body: `${fmtNumber(
          preCount
        )} existing member(s) pre-date version telemetry. Share the latest Alpha APK so devices begin OTA tracking.`,
        cta: 'Open Releases →',
        jump: 'bugs',
      });
    } else {
      signals.push({
        tone: 'sig-violet',
        badgeCls: 'badge-violet',
        badge: 'Release Health',
        title: 'APK Build Telemetry Ready',
        body: 'Version adoption bars populate automatically as testers launch builds with version heartbeats.',
        cta: 'Open Releases →',
        jump: 'bugs',
      });
    }

    // Signal 5: Peak Usage Window (Kampala 7x24 Heatmap)
    const peak = computePeakHeatmapWindow(ins.activity_heatmap);
    if (peak) {
      signals.push({
        tone: 'sig-cyan',
        badgeCls: 'badge-cyan',
        badge: 'Opportunity',
        title: `Peak Window: ${peak.dayShort} ${peak.hourLabel} EAT`,
        body: `Highest engagement clusters ${peak.dayFull} ${peak.windowLabel} Kampala time (${fmtNumber(
          peak.count
        )} events) — best slot for Beta announcements.`,
        cta: 'View Heatmap ↓',
        scrollTo: 'heatmap-card',
      });
    } else {
      signals.push({
        tone: 'sig-cyan',
        badgeCls: 'badge-cyan',
        badge: 'Release Health',
        title: 'Kampala Heatmap Armed',
        body: '7×24 EAT hourly engagement hotspots will highlight your best daily push window as messages flow.',
        cta: 'View Heatmap ↓',
        scrollTo: 'heatmap-card',
      });
    }

    const actionCount = signals.filter((s) => s.badge === 'Action Needed').length;
    const oppCount = signals.filter((s) => s.badge === 'Opportunity').length;
    const summaryBadge = $('signals-summary-badge');
    if (actionCount > 0) {
      summaryBadge.className = 'badge-pill badge-rose';
      summaryBadge.textContent = `${actionCount} Action Needed · ${oppCount} Opportunities`;
    } else if (oppCount > 0) {
      summaryBadge.className = 'badge-pill badge-amber';
      summaryBadge.textContent = `0 Blockers · ${oppCount} Growth Opportunities`;
    } else {
      summaryBadge.className = 'badge-pill badge-emerald';
      summaryBadge.textContent = 'All Launch Systems Green';
    }

    $('executive-signals-grid').innerHTML = signals
      .map(
        (s) => `
        <article class="signal-card ${s.tone}">
          <div>
            <span class="signal-badge ${s.badgeCls}">${escapeHtml(s.badge)}</span>
            <h4 class="signal-title">${escapeHtml(s.title)}</h4>
            <p class="signal-body" style="margin-top:5px">${escapeHtml(s.body)}</p>
          </div>
          <button
            type="button"
            class="signal-cta"
            ${s.jump ? `data-sig-jump="${escapeHtml(s.jump)}"` : ''}
            ${s.scrollTo ? `data-sig-scroll="${escapeHtml(s.scrollTo)}"` : ''}
          >${escapeHtml(s.cta)}</button>
        </article>`
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     TAB 1: EXECUTIVE OVERVIEW (KPIs, Multi-Series Area, Funnel, Heatmap, Top Users)
     ------------------------------------------------------------------------ */
  function renderOverview(d, ins) {
    const k = d.kpis || {};
    const act = ins.active || {};
    const bc = ins.bug_counts || {};
    const series = asArray(d.daily_series);
    const last14 = series.slice(-14);

    // 1. Growth & Users
    animateValue($('kpi-total-users'), Number(k.total_users || 0));
    $('kpi-new-7d').textContent = `+${fmtNumber(k.new_7d)} last 7d`;
    $('kpi-new-30d').textContent = `+${fmtNumber(k.new_30d)} in 30d`;
    $('spark-signups').innerHTML = renderSparklineSvg(
      last14.map((s) => s.signups),
      '#8b5cf6',
      'grad-spark-signups'
    );

    // 2. Active & Stickiness
    const stickiness = Number(act.stickiness_pct || 0);
    animateValue($('kpi-stickiness'), stickiness, { suffix: '%', decimals: 1 });
    $('kpi-dau-mau-line').textContent = `${fmtNumber(act.dau)} DAU · ${fmtNumber(
      act.wau
    )} WAU · ${fmtNumber(act.mau)} MAU`;
    $('ring-stickiness').innerHTML = renderProgressRingSvg(stickiness, '#10b981');
    $('kpi-online-now').textContent = `${fmtNumber(k.online_now)} online now`;
    $('kpi-active-queue').textContent = `${fmtNumber(k.active_queue)} in queue`;

    // 3. Engagement & Voice
    animateValue($('kpi-total-messages'), Number(k.total_messages || 0));
    $('kpi-messages-24h').textContent = `${fmtNumber(k.messages_24h)} in 24h`;
    $('kpi-voice-summary').textContent = `${fmtDecimal(
      k.total_voice_minutes,
      1
    )}m voice · ${fmtNumber(k.total_calls)} calls`;
    $('spark-messages').innerHTML = renderSparklineSvg(
      last14.map((s) => s.messages),
      '#0ea5e9',
      'grad-spark-msgs'
    );

    // 4. Friend Reveal Funnel
    const revealPct = Number(k.reveal_rate_pct || 0);
    animateValue($('kpi-reveal-rate'), revealPct, { suffix: '%', decimals: 1 });
    $('kpi-chats-breakdown').textContent = `${fmtNumber(k.friend_chats)} friend · ${fmtNumber(
      k.anon_chats
    )} anon`;
    $('ring-reveal').innerHTML = renderProgressRingSvg(revealPct, '#f59e0b');
    $('kpi-total-chats-pill').textContent = `${fmtNumber(k.total_chats)} total rooms`;
    $('kpi-voice-chats-meta').textContent = `${fmtNumber(k.voice_chats)} voice rooms`;

    // 5. Bug Reports & Release Health
    const newBugs = Number(bc.new_count || 0);
    const crashes = Number(bc.crashes || 0);
    animateValue($('kpi-new-bugs'), newBugs);
    $('kpi-crashes-line').textContent = `${fmtNumber(crashes)} crashes · ${fmtNumber(
      bc.fixed
    )} fixed`;
    const sortedVers = sortVersionsDesc(ins.app_versions);
    const knownVers = sortedVers.filter(isKnownApkVersion);
    if (knownVers.length > 0) {
      const topV = knownVers[0];
      $('kpi-latest-apk-box').innerHTML = `
        <span class="tech-tag">${escapeHtml(formatVersionLabel(topV))}</span>
        <span class="muted" style="font-size:11px">${fmtNumber(topV.users)} testers</span>`;
    } else {
      $('kpi-latest-apk-box').innerHTML = `<span class="tech-tag">OTA Ready</span>`;
    }
    const bugPill = $('kpi-bugs-status-pill');
    bugPill.textContent =
      crashes > 0 ? `${crashes} crash alert` : newBugs > 0 ? 'Needs triage' : 'All triaged';
    bugPill.className = `delta-pill ${newBugs > 0 || crashes > 0 ? 'pill-rose' : 'pill-emerald'}`;
    $('kpi-bugs-total-meta').textContent = `${fmtNumber(bc.total)} total · +${fmtNumber(
      bc.last_7d
    )} 7d`;

    // 6. Moderation & Retention
    const openRep = Number(k.open_reports || 0);
    const retPct = Number(k.retention_pct ?? 100);
    animateValue($('kpi-open-reports'), openRep);
    $('kpi-retention-sub').textContent = `${fmtDecimal(retPct, 1)}% retained · ${fmtNumber(
      k.deleted_total
    )} left`;
    $('ring-retention').innerHTML = renderProgressRingSvg(retPct, '#ec4899');
    const repStatus = $('kpi-reports-status');
    repStatus.textContent = openRep > 0 ? 'Needs review' : 'Queue clear';
    repStatus.className = `delta-pill ${openRep > 0 ? 'pill-amber' : 'pill-emerald'}`;
    $('kpi-total-reports').textContent = `${fmtNumber(k.total_reports)} reports · ${fmtNumber(
      k.total_blocks
    )} blocks`;

    // Visual Widgets & Charts
    renderGrowthAreaChart(series);
    renderActivationFunnel(ins.funnel);
    renderGenderChart(d.gender_breakdown, Number(k.total_users || 0));
    renderAgeChart(d.age_brackets);
    renderEngagementChart(d);
    renderActivityHeatmap(ins.activity_heatmap);
    renderTopUsersLeaderboard(ins.top_users, d.users);
  }

  function chartThemeTokens() {
    const isLight = state.theme === 'light';
    return {
      grid: isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(148, 163, 184, 0.09)',
      ticks: isLight ? '#64748b' : '#94a3b8',
      donutBorder: isLight ? '#ffffff' : '#121a34',
      tooltip: {
        backgroundColor: isLight ? '#0f172a' : '#0b1022',
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0',
        borderColor: 'rgba(139, 92, 246, 0.4)',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 10,
      },
    };
  }

  function baseChartScales() {
    const t = chartThemeTokens();
    return {
      x: {
        grid: { color: t.grid, drawBorder: false },
        ticks: { color: t.ticks, font: { size: 11, family: 'Inter' } },
      },
      y: {
        beginAtZero: true,
        grid: { color: t.grid, drawBorder: false },
        ticks: { color: t.ticks, precision: 0, font: { size: 11, family: 'Inter' } },
      },
    };
  }

  function renderGrowthAreaChart(series) {
    if (typeof Chart === 'undefined') return;
    const canvas = $('chart-growth');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const t = chartThemeTokens();

    const labels = series.map((s) => String(s.day || '').slice(5));
    const signups = series.map((s) => Number(s.signups || 0));
    const messages = series.map((s) => Number(s.messages || 0));
    const deletions = series.map((s) => Number(s.deletions || 0));

    const gradViolet = ctx.createLinearGradient(0, 0, 0, 270);
    gradViolet.addColorStop(0, 'rgba(124, 58, 237, 0.42)');
    gradViolet.addColorStop(1, 'rgba(124, 58, 237, 0.0)');

    const gradCyan = ctx.createLinearGradient(0, 0, 0, 270);
    gradCyan.addColorStop(0, 'rgba(14, 165, 233, 0.30)');
    gradCyan.addColorStop(1, 'rgba(14, 165, 233, 0.0)');

    if (charts.growth) charts.growth.destroy();
    charts.growth = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'New Signups',
            data: signups,
            yAxisID: 'y',
            borderColor: '#8b5cf6',
            backgroundColor: gradViolet,
            fill: true,
            tension: 0.38,
            borderWidth: 2.6,
            pointRadius: 2,
            pointHoverRadius: 5,
          },
          {
            label: 'Messages Sent',
            data: messages,
            yAxisID: 'y1',
            borderColor: '#0ea5e9',
            backgroundColor: gradCyan,
            fill: true,
            tension: 0.38,
            borderWidth: 2.2,
            pointRadius: 0,
            pointHoverRadius: 5,
          },
          {
            label: 'Deleted / Left',
            data: deletions,
            yAxisID: 'y',
            borderColor: '#f43f5e',
            backgroundColor: 'rgba(244, 63, 94, 0.14)',
            fill: false,
            tension: 0.35,
            borderWidth: 2,
            borderDash: [5, 4],
            pointRadius: 2,
            pointHoverRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: t.tooltip,
        },
        scales: {
          x: {
            grid: { color: t.grid, drawBorder: false },
            ticks: { color: t.ticks, maxTicksLimit: 10, font: { size: 11 } },
          },
          y: {
            type: 'linear',
            position: 'left',
            beginAtZero: true,
            grid: { color: t.grid, drawBorder: false },
            ticks: { color: t.ticks, precision: 0, font: { size: 11 } },
          },
          y1: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            grid: { drawOnChartArea: false },
            ticks: { color: '#0ea5e9', precision: 0, font: { size: 11 } },
          },
        },
      },
    });
  }

  function renderActivationFunnel(funnel) {
    const stages = asArray(funnel);
    const container = $('activation-funnel-bars');
    if (stages.length === 0) {
      container.innerHTML = '<div class="muted">No funnel telemetry available yet.</div>';
      return;
    }

    const topCount = Math.max(1, Number(stages[0]?.count || 0));
    const firstRaw = Number(stages[0]?.count || 0);
    const lastRaw = Number(stages[stages.length - 1]?.count || 0);
    const endToEnd = firstRaw > 0 ? Math.round((lastRaw / firstRaw) * 100) : 0;
    $('funnel-overall-badge').textContent = `${endToEnd}% Signup → Friend`;

    const gradients = [
      'linear-gradient(90deg, #7c3aed, #4f46e5)',
      'linear-gradient(90deg, #0ea5e9, #3b82f6)',
      'linear-gradient(90deg, #f59e0b, #f97316)',
      'linear-gradient(90deg, #10b981, #14b8a6)',
    ];

    container.innerHTML = stages
      .map((st, idx) => {
        const count = Number(st.count || 0);
        const pctOfSignup = firstRaw > 0 ? Math.round((count / topCount) * 100) : 0;
        const prevCount = idx > 0 ? Number(stages[idx - 1]?.count || 0) : count;
        const stepConv =
          idx === 0
            ? '100% cohort'
            : prevCount > 0
              ? `${Math.round((count / prevCount) * 100)}% step`
              : '0% step';
        const grad = gradients[idx % gradients.length];
        const barW = count > 0 ? Math.max(6, pctOfSignup) : 0;

        return `
          <div class="funnel-step">
            <div class="funnel-step-head">
              <div class="funnel-stage-name">
                <span class="funnel-num-badge" style="background:${grad}">${idx + 1}</span>
                <span>${escapeHtml(st.stage)}</span>
              </div>
              <div class="funnel-metrics">
                <span class="funnel-count">${fmtNumber(count)}</span>
                <span class="funnel-step-conv">${stepConv}</span>
              </div>
            </div>
            <div class="funnel-track">
              <div class="funnel-fill" style="width:${barW}%;background:${grad}"></div>
            </div>
          </div>`;
      })
      .join('');
  }

  function renderGenderChart(genders, totalUsers) {
    $('gender-total-badge').textContent = `${fmtNumber(totalUsers)} users`;
    $('donut-center-num').textContent = fmtNumber(totalUsers);

    const rows = asArray(genders);
    const listEl = $('gender-breakdown-list');
    if (rows.length === 0) {
      listEl.innerHTML = '<div class="muted">No demographic data yet.</div>';
    } else {
      listEl.innerHTML = rows
        .map(
          (g) => `
          <div class="breakdown-row">
            <div class="breakdown-left">
              <span class="dot-color" style="background:${genderColor(g.gender)}"></span>
              <div>
                <div class="breakdown-name">${escapeHtml(g.gender)}</div>
                <div class="breakdown-sub">${fmtNumber(g.online_count)} online now</div>
              </div>
            </div>
            <div class="breakdown-right">
              <div class="breakdown-val">${fmtNumber(g.count)}</div>
              <div class="breakdown-pct">${fmtDecimal(g.pct, 1)}%</div>
            </div>
          </div>`
        )
        .join('');
    }

    if (typeof Chart === 'undefined') return;
    const t = chartThemeTokens();
    const ctx = $('chart-gender').getContext('2d');
    if (charts.gender) charts.gender.destroy();

    const hasData = rows.some((g) => Number(g.count || 0) > 0);
    charts.gender = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: hasData ? rows.map((g) => g.gender) : ['No users'],
        datasets: [
          {
            data: hasData ? rows.map((g) => Number(g.count || 0)) : [1],
            backgroundColor: hasData
              ? rows.map((g) => genderColor(g.gender))
              : ['rgba(148, 163, 184, 0.25)'],
            borderColor: t.donutBorder,
            borderWidth: 3,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: { ...t.tooltip, enabled: hasData },
        },
      },
    });
  }

  function renderAgeChart(brackets) {
    if (typeof Chart === 'undefined') return;
    const rows = asArray(brackets);
    const t = chartThemeTokens();
    const ctx = $('chart-age').getContext('2d');
    if (charts.age) charts.age.destroy();

    charts.age = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: rows.map((b) => b.bracket),
        datasets: [
          {
            label: 'Members',
            data: rows.map((b) => Number(b.count || 0)),
            backgroundColor: rows.map((_, i) => MULTI_BAR_PALETTE[i % MULTI_BAR_PALETTE.length]),
            borderRadius: 8,
            maxBarThickness: 38,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: t.tooltip,
        },
        scales: baseChartScales(),
      },
    });
  }

  function renderEngagementChart(d = state.data) {
    if (!d || typeof Chart === 'undefined') return;
    const mode = state.engagementMode;
    const t = chartThemeTokens();
    let labels = [];
    let values = [];
    let colors = MULTI_BAR_PALETTE;

    if (mode === 'modes') {
      $('engagement-chart-title').textContent = 'Chat Room Categories';
      $('engagement-chart-sub').textContent = 'Anonymous matches, voice rooms & revealed friends';
      const rows = asArray(d.chat_modes);
      labels = rows.map((x) => x.category);
      values = rows.map((x) => Number(x.count || 0));
      colors = ['#7c3aed', '#0ea5e9', '#10b981', '#f59e0b'];
    } else if (mode === 'types') {
      $('engagement-chart-title').textContent = 'Message Media Formats';
      $('engagement-chart-sub').textContent = 'Text, voice notes, images, and call events';
      const rows = asArray(d.message_types);
      labels = rows.map((x) => x.type);
      values = rows.map((x) => Number(x.count || 0));
      colors = ['#0ea5e9', '#ec4899', '#10b981', '#f59e0b', '#7c3aed'];
    } else {
      $('engagement-chart-title').textContent = '14-Day Messaging Pulse';
      $('engagement-chart-sub').textContent = 'Daily messages exchanged across Penguin';
      const last14 = asArray(d.daily_series).slice(-14);
      labels = last14.map((x) => String(x.day || '').slice(5));
      values = last14.map((x) => Number(x.messages || 0));
      colors = '#0ea5e9';
    }

    const ctx = $('chart-engagement').getContext('2d');
    if (charts.engagement) charts.engagement.destroy();
    charts.engagement = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Volume',
            data: values,
            backgroundColor: colors,
            borderRadius: 8,
            maxBarThickness: 38,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: t.tooltip,
        },
        scales: baseChartScales(),
      },
    });
  }

  function renderActivityHeatmap(heatmap) {
    const grid = $('activity-heatmap-grid');
    if (!grid) return;

    const map = new Map();
    let maxVal = 0;
    for (const item of asArray(heatmap)) {
      const rawDow = Number(item.dow || 1);
      const dow = rawDow === 0 ? 7 : Math.min(7, Math.max(1, rawDow));
      const hr = Math.min(23, Math.max(0, Number(item.hour || 0)));
      const cnt = Number(item.count || 0);
      const key = `${dow}-${hr}`;
      const next = (map.get(key) || 0) + cnt;
      map.set(key, next);
      if (next > maxVal) maxVal = next;
    }

    const peak = computePeakHeatmapWindow(heatmap);
    $('heatmap-peak-badge').textContent = peak
      ? `Peak: ${peak.dayShort} ${peak.hourLabel} EAT (${fmtNumber(peak.count)})`
      : 'Peak: Awaiting activity';
    $('heatmap-total-label').textContent = peak
      ? `${fmtNumber(peak.totalEvents)} total timestamped events (Kampala UTC+3)`
      : 'Hourly message & session density (Kampala UTC+3)';

    let html = '<div></div>';
    for (let h = 0; h < 24; h++) {
      const lbl = h % 3 === 0 ? String(h).padStart(2, '0') : '';
      html += `<div class="hm-hour-lbl">${lbl}</div>`;
    }

    for (let dow = 1; dow <= 7; dow++) {
      html += `<div class="hm-day-lbl">${DOW_NAMES[dow]}</div>`;
      for (let h = 0; h < 24; h++) {
        const cnt = map.get(`${dow}-${h}`) || 0;
        let lvl = 0;
        if (cnt > 0 && maxVal > 0) {
          const ratio = cnt / maxVal;
          if (ratio >= 0.8) lvl = 4;
          else if (ratio >= 0.5) lvl = 3;
          else if (ratio >= 0.22) lvl = 2;
          else lvl = 1;
        }
        const tip = `${DOW_NAMES[dow]} ${fmtHourEat(h)} EAT: ${fmtNumber(cnt)} events`;
        html += `<div class="hm-cell hm-lvl-${lvl}" title="${escapeHtml(tip)}"></div>`;
      }
    }

    grid.innerHTML = html;
  }

  function renderTopUsersLeaderboard(topUsers, allUsers) {
    const el = $('top-users-list');
    let rows = asArray(topUsers);

    // Fallback to most active chatters from overview if insights.top_users is empty
    if (rows.length === 0 && asArray(allUsers).length > 0) {
      rows = [...allUsers]
        .filter((u) => Number(u.chats_count || 0) > 0)
        .sort((a, b) => Number(b.chats_count || 0) - Number(a.chats_count || 0))
        .slice(0, 6)
        .map((u) => ({
          id: u.id,
          name: u.display_name,
          image_url: u.image_url,
          messages: Number(u.chats_count || 0),
          isChatsFallback: true,
        }));
    }

    if (rows.length === 0) {
      el.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-title">No active chatters yet</div>
          <div>Your top Alpha &amp; Beta power testers will rank here automatically as messages are sent.</div>
        </div>`;
      return;
    }

    const maxVal = Math.max(1, Number(rows[0]?.messages || 0));
    const knownIds = new Set(asArray(allUsers).map((u) => u.id));

    el.innerHTML = rows
      .slice(0, 7)
      .map((u, idx) => {
        const rank = idx + 1;
        const rankCls = rank <= 3 ? `rank-${rank}` : '';
        const img = safeImageUrl(u.image_url);
        const initial = escapeHtml((u.name || 'P').trim().slice(0, 1).toUpperCase());
        const avCls = avatarVariantClass(u.name);
        const avatar = img
          ? `<img src="${escapeHtml(img)}" alt="" class="avatar" loading="lazy" />`
          : `<div class="avatar ${avCls}">${initial}</div>`;
        const val = Number(u.messages || 0);
        const pct = Math.max(8, Math.round((val / maxVal) * 100));
        const canInspect = knownIds.has(u.id);
        const unit = u.isChatsFallback ? 'chats' : 'msgs';

        return `
          <div class="leader-item ${canInspect ? 'clickable' : ''}" ${
            canInspect ? `data-inspect-user="${escapeHtml(u.id)}"` : ''
          }>
            <span class="rank-medal ${rankCls}">#${rank}</span>
            ${avatar}
            <div class="leader-main">
              <div class="leader-top">
                <span class="leader-name">${escapeHtml(u.name || 'Penguin Member')}</span>
                <span class="leader-msgs">${fmtNumber(val)} ${unit}</span>
              </div>
              <div class="leader-bar-track">
                <div class="leader-bar-fill" style="width:${pct}%"></div>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     TAB 2: USERS DIRECTORY & USER INTELLIGENCE DRAWER
     ------------------------------------------------------------------------ */
  function getFilteredUsers() {
    const all = asArray(state.data?.users);
    const q = state.filters.usersSearch.toLowerCase();
    const g = state.filters.usersGender;
    const st = state.filters.usersStatus;
    const sort = state.filters.usersSort;

    let rows = all.filter((u) => {
      if (g !== 'all' && (u.gender || 'Unspecified') !== g) return false;
      if (st === 'online' && !u.is_online) return false;
      if (st === 'friends' && Number(u.friends_count || 0) === 0) return false;
      if (st === 'voice' && Number(u.call_seconds_used || 0) === 0) return false;
      if (st === 'reported' && Number(u.reports_received || 0) === 0) return false;
      if (q) {
        const hay = `${u.display_name || ''} ${u.email || ''} ${u.id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    rows = [...rows].sort((a, b) => {
      switch (sort) {
        case 'last_seen':
          return new Date(b.last_seen || 0) - new Date(a.last_seen || 0);
        case 'chats':
          return Number(b.chats_count || 0) - Number(a.chats_count || 0);
        case 'friends':
          return Number(b.friends_count || 0) - Number(a.friends_count || 0);
        case 'reports':
          return Number(b.reports_received || 0) - Number(a.reports_received || 0);
        case 'voice':
          return Number(b.call_seconds_used || 0) - Number(a.call_seconds_used || 0);
        default:
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      }
    });
    return rows;
  }

  function renderUsersSection(d = state.data) {
    if (!d) return;
    const users = asArray(d.users);
    const k = d.kpis || {};
    const total = Number(k.total_users ?? users.length);
    const online = Number(k.online_now || 0);
    const onlinePct = total > 0 ? Math.round((online / total) * 100) : 0;
    const withPhoto = users.filter((u) => Boolean(safeImageUrl(u.image_url))).length;
    const chatted = users.filter((u) => Number(u.chats_count || 0) > 0).length;
    const madeFriends = users.filter((u) => Number(u.friends_count || 0) > 0).length;
    const usedVoice = users.filter((u) => Number(u.call_seconds_used || 0) > 0).length;

    $('usr-kpi-total').textContent = fmtNumber(total);
    $('usr-kpi-new').textContent = `+${fmtNumber(k.new_7d)} joined last 7d`;
    $('usr-kpi-online').textContent = fmtNumber(online);
    $('usr-kpi-online-pct').textContent = `${onlinePct}% live presence`;
    $('usr-kpi-chatted').textContent = fmtNumber(chatted);
    $('usr-kpi-photo').textContent = `${fmtNumber(withPhoto)} with profile photo`;
    $('usr-kpi-friends').textContent = fmtNumber(madeFriends);
    $('usr-kpi-voice').textContent = `${fmtNumber(usedVoice)} used voice calls`;

    renderUsersTable();
  }

  function renderUsersTable() {
    const rows = getFilteredUsers();
    const total = asArray(state.data?.users).length;
    $('users-count-label').textContent = `Showing ${fmtNumber(rows.length)} of ${fmtNumber(
      total
    )} members`;

    const tbody = $('users-tbody');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="empty-state-title">No matching users</div><div>Try clearing your search or status filter.</div></div></td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((u) => {
        const img = safeImageUrl(u.image_url);
        const initial = escapeHtml((u.display_name || 'P').trim().slice(0, 1).toUpperCase());
        const avCls = avatarVariantClass(u.display_name);
        const avatarHtml = img
          ? `<img src="${escapeHtml(img)}" alt="" class="avatar" loading="lazy" />`
          : `<div class="avatar ${avCls}">${initial}</div>`;
        const voiceMins = (Number(u.call_seconds_used || 0) / 60).toFixed(1);
        const repCnt = Number(u.reports_received || 0);
        const friendsCnt = Number(u.friends_count || 0);

        return `
          <tr class="clickable-row" data-user-id="${escapeHtml(u.id)}">
            <td>
              <div class="user-cell">
                ${avatarHtml}
                <div>
                  <div class="user-name">${escapeHtml(u.display_name || 'Unnamed')}</div>
                  <div class="user-email">${escapeHtml(u.email || 'No email')}</div>
                </div>
              </div>
            </td>
            <td>${genderBadgeHtml(u.gender)}</td>
            <td>${u.age !== null && u.age !== undefined ? escapeHtml(u.age) : '—'}</td>
            <td>
              <span class="presence-badge">
                <span class="presence-dot ${u.is_online ? 'online' : ''}"></span>
                <span>${u.is_online ? 'Online now' : fmtRelative(u.last_seen)}</span>
              </span>
            </td>
            <td class="num">${fmtNumber(u.chats_count)}</td>
            <td class="num">${
              friendsCnt > 0
                ? `<span class="chip chip-amber">${fmtNumber(friendsCnt)}</span>`
                : '<span class="muted">0</span>'
            }</td>
            <td class="num">${
              Number(voiceMins) > 0
                ? `<span class="chip chip-cyan">${voiceMins}m</span>`
                : '<span class="muted">0.0m</span>'
            }</td>
            <td class="num">${
              repCnt > 0
                ? `<span class="chip chip-rose">${fmtNumber(repCnt)}</span>`
                : '<span class="muted">0</span>'
            }</td>
            <td class="muted">${fmtDate(u.created_at)}</td>
          </tr>`;
      })
      .join('');
  }

  function openUserDrawer(userId) {
    const u = asArray(state.data?.users).find((x) => String(x.id) === String(userId));
    if (!u) return;

    const userReports = asArray(state.data?.reports).filter(
      (r) => String(r.reported_user_id) === String(userId) || String(r.reporter_id) === String(userId)
    );
    const userBugs = asArray(state.insights?.bug_reports).filter(
      (b) => String(b.user_id) === String(userId)
    );

    const img = safeImageUrl(u.image_url);
    const initial = escapeHtml((u.display_name || 'P').trim().slice(0, 1).toUpperCase());
    const avCls = avatarVariantClass(u.display_name);
    const avatarHtml = img
      ? `<img src="${escapeHtml(img)}" alt="" class="avatar drawer-avatar" />`
      : `<div class="avatar drawer-avatar ${avCls}">${initial}</div>`;

    const funnelStage =
      Number(u.friends_count || 0) > 0
        ? 'Made a Friend'
        : Number(u.chats_count || 0) > 0
          ? 'Had a Conversation'
          : safeImageUrl(u.image_url)
            ? 'Added Profile Photo'
            : 'Signed Up';

    $('drawer-body').innerHTML = `
      <div class="drawer-hero">
        ${avatarHtml}
        <div style="min-width:0">
          <h4 style="font-size:17px">${escapeHtml(u.display_name || 'Penguin Member')}</h4>
          <div class="muted">${escapeHtml(u.email || 'No email')}</div>
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            ${genderBadgeHtml(u.gender)}
            <span class="chip ${u.is_online ? 'chip-emerald' : ''}">${
              u.is_online ? 'Online Now' : `Seen ${fmtRelative(u.last_seen)}`
            }</span>
            <span class="chip chip-soft">${funnelStage}</span>
          </div>
        </div>
      </div>

      <div class="drawer-grid">
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Age</div>
          <div class="drawer-stat-val">${u.age ?? '—'}</div>
        </div>
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Joined</div>
          <div class="drawer-stat-val" style="font-size:14px">${fmtDate(u.created_at)}</div>
        </div>
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Conversations</div>
          <div class="drawer-stat-val">${fmtNumber(u.chats_count)}</div>
        </div>
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Revealed Friends</div>
          <div class="drawer-stat-val">${fmtNumber(u.friends_count)}</div>
        </div>
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Voice Talk Time</div>
          <div class="drawer-stat-val">${(Number(u.call_seconds_used || 0) / 60).toFixed(1)} min</div>
        </div>
        <div class="drawer-stat">
          <div class="drawer-stat-lbl">Safety Flags</div>
          <div class="drawer-stat-val">${fmtNumber(u.reports_received)} rep · ${fmtNumber(
            u.blocks_received
          )} blk</div>
        </div>
      </div>

      <div class="drawer-stat">
        <div class="drawer-stat-lbl">Account UUID</div>
        <div class="mono" style="font-size:11.5px;word-break:break-all;margin-top:4px;color:var(--text-secondary)">${escapeHtml(
          u.id
        )}</div>
      </div>

      <div>
        <div class="drawer-stat-lbl" style="margin-bottom:8px">Tester Bug &amp; Feedback Logs (${
          userBugs.length
        })</div>
        ${
          userBugs.length === 0
            ? '<div class="muted">No bug or feedback submissions from this tester.</div>'
            : `<div class="compact-list">${userBugs
                .map(
                  (b) => `
                  <div class="compact-item">
                    <div style="min-width:0">
                      <div style="display:flex;gap:6px;align-items:center;margin-bottom:3px">
                        ${bugCategoryBadge(b.category)}
                        <span class="tech-tag">${escapeHtml(formatBugApkTag(b))}</span>
                      </div>
                      <div style="font-size:12.5px">${escapeHtml(b.message)}</div>
                    </div>
                    ${bugStatusChip(b.status)}
                  </div>`
                )
                .join('')}</div>`
        }
      </div>

      <div>
        <div class="drawer-stat-lbl" style="margin-bottom:8px">Moderation History (${
          userReports.length
        })</div>
        ${
          userReports.length === 0
            ? '<div class="muted">No reports filed by or against this member.</div>'
            : `<div class="compact-list">${userReports
                .map(
                  (r) => `
                  <div class="compact-item">
                    <div>
                      <div style="font-size:12.5px;font-weight:700">${
                        String(r.reported_user_id) === String(userId)
                          ? 'Reported for:'
                          : 'Filed report:'
                      } ${escapeHtml(r.reason)}</div>
                      <div class="muted">${fmtDateTime(r.created_at)}</div>
                    </div>
                    ${reportStatusChip(r.status)}
                  </div>`
                )
                .join('')}</div>`
        }
      </div>
    `;

    $('drawer-backdrop').classList.remove('hidden');
    $('user-drawer').classList.remove('hidden');
    $('user-drawer').setAttribute('aria-hidden', 'false');
  }

  function closeUserDrawer() {
    $('drawer-backdrop').classList.add('hidden');
    $('user-drawer').classList.add('hidden');
    $('user-drawer').setAttribute('aria-hidden', 'true');
  }

  /* ------------------------------------------------------------------------
     TAB 3: BUG REPORTS & ALPHA RELEASES (`eis_get_insights` + `eis_update_bug_status`)
     ------------------------------------------------------------------------ */
  function getFilteredBugs() {
    const all = asArray(state.insights?.bug_reports);
    const q = state.filters.bugsSearch.toLowerCase();
    const cat = state.filters.bugsCategory;
    const st = state.filters.bugsStatus;

    return all.filter((b) => {
      if (cat !== 'all' && String(b.category || '').toLowerCase() !== cat) return false;
      if (st !== 'all' && String(b.status || '') !== st) return false;
      if (q) {
        const hay = `${b.message || ''} ${b.reporter_name || ''} ${b.reporter_email || ''} ${
          b.device_model || ''
        } ${b.os_version || ''} ${b.app_version || ''} ${b.app_build || ''} ${
          b.admin_notes || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderBugsSection(d = state.data, ins = state.insights) {
    if (!d || !ins) return;
    const bc = ins.bug_counts || {};
    $('bug-kpi-new').textContent = fmtNumber(bc.new_count);
    $('bug-kpi-7d').textContent = `${fmtNumber(bc.last_7d)} submitted in last 7d`;
    $('bug-kpi-crashes').textContent = fmtNumber(bc.crashes);
    $('bug-kpi-triaged').textContent = fmtNumber(bc.triaged);
    $('bug-kpi-wontfix').textContent = `${fmtNumber(bc.wont_fix)} marked won't fix`;
    $('bug-kpi-fixed').textContent = fmtNumber(bc.fixed);
    $('bug-kpi-total').textContent = `${fmtNumber(bc.total)} total tester submissions`;

    renderVersionAdoption(ins.app_versions, Number(d.kpis?.total_users || 0));
    renderDevicesChart(ins.devices);
    renderBugTriageCards();
  }

  function renderVersionAdoption(versions, totalUsers) {
    const sorted = sortVersionsDesc(versions);
    const listEl = $('version-adoption-list');
    if (sorted.length === 0) {
      $('latest-version-pill').textContent = 'Latest: Pending';
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-title">No APK version heartbeats yet</div>
          <div>As Alpha testers open builds with version telemetry, adoption bars appear here automatically.</div>
        </div>`;
      return;
    }

    const latestKnown = sorted.find(isKnownApkVersion);
    $('latest-version-pill').textContent = latestKnown
      ? `Latest: ${formatVersionLabel(latestKnown)}`
      : 'Latest: Awaiting OTA APK';

    const trackedTotal = sorted.reduce((acc, v) => acc + Number(v.users || 0), 0);
    const denom = Math.max(totalUsers, trackedTotal, 1);
    const barGrads = [
      'linear-gradient(90deg, #10b981, #14b8a6)',
      'linear-gradient(90deg, #7c3aed, #0ea5e9)',
      'linear-gradient(90deg, #f59e0b, #f97316)',
      'linear-gradient(90deg, #64748b, #94a3b8)',
    ];

    const rowsHtml = sorted
      .map((v, idx) => {
        const cnt = Number(v.users || 0);
        const pct = Math.round((cnt / denom) * 100);
        const known = isKnownApkVersion(v);
        const isLatest = Boolean(latestKnown && v === latestKnown);
        const grad = !known
          ? 'linear-gradient(90deg, #64748b, #94a3b8)'
          : barGrads[idx % barGrads.length];
        const statusBadge = isLatest
          ? '<span class="chip chip-emerald">Latest Build</span>'
          : known
            ? '<span class="chip chip-amber">Older APK</span>'
            : '<span class="chip">Pre-Updater</span>';
        const seenCopy = v.last_seen ? ` · seen ${fmtRelative(v.last_seen)}` : '';

        return `
          <div class="version-row">
            <div class="version-head">
              <div class="version-title">
                <span class="tech-tag">${escapeHtml(formatVersionLabel(v))}</span>
                ${statusBadge}
              </div>
              <div style="font-size:12.5px;font-weight:700">
                ${fmtNumber(cnt)} testers <span class="muted">(${pct}%${seenCopy})</span>
              </div>
            </div>
            <div class="funnel-track">
              <div class="funnel-fill" style="width:${Math.max(5, pct)}%;background:${grad}"></div>
            </div>
          </div>`;
      })
      .join('');

    const untracked = Math.max(0, totalUsers - trackedTotal);
    const untrackedHtml =
      untracked > 0
        ? `<div class="muted" style="font-size:12px;padding:2px 4px">${fmtNumber(
            untracked
          )} registered account(s) have not reported version telemetry yet.</div>`
        : '';

    listEl.innerHTML = rowsHtml + untrackedHtml;
  }

  function renderDevicesChart(devices) {
    const rows = asArray(devices).slice(0, 8);
    $('devices-count-badge').textContent = `${fmtNumber(asArray(devices).length)} models`;
    if (typeof Chart === 'undefined') return;

    const ctx = $('chart-devices').getContext('2d');
    const t = chartThemeTokens();
    if (charts.devices) charts.devices.destroy();

    charts.devices = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: rows.length > 0 ? rows.map((d) => d.device || 'Android Device') : ['No device logs'],
        datasets: [
          {
            label: 'Testers',
            data: rows.length > 0 ? rows.map((d) => Number(d.users || 0)) : [0],
            backgroundColor: rows.map((_, i) => MULTI_BAR_PALETTE[(i + 1) % MULTI_BAR_PALETTE.length]),
            borderRadius: 8,
            maxBarThickness: 28,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: t.tooltip,
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: t.grid, drawBorder: false },
            ticks: { color: t.ticks, precision: 0, font: { size: 11 } },
          },
          y: {
            grid: { display: false },
            ticks: { color: t.ticks, font: { size: 11.5, weight: '600' } },
          },
        },
      },
    });
  }

  function renderBugTriageCards() {
    const rows = getFilteredBugs();
    $('bugs-showing-badge').textContent = `${fmtNumber(rows.length)} showing`;
    const container = $('bugs-container');
    const knownUsers = new Set(asArray(state.data?.users).map((u) => String(u.id)));

    if (rows.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-title">No bug or feedback items match this filter</div>
          <div>Tester crash reports, bugs, ideas, and feedback submitted in Penguin appear here with device &amp; APK metadata.</div>
        </div>`;
      return;
    }

    container.innerHTML = rows
      .map((b) => {
        const cat = String(b.category || 'bug').toLowerCase();
        const borderCls =
          cat === 'crash'
            ? 'border-rose'
            : cat === 'bug'
              ? 'border-amber'
              : cat === 'idea'
                ? 'border-violet'
                : 'border-cyan';
        const idStr = String(b.id);
        const canInspect = b.user_id && knownUsers.has(String(b.user_id));

        return `
          <article class="triage-card ${borderCls}" data-bug-card="${escapeHtml(idStr)}">
            <div class="triage-head">
              <div>
                <div class="triage-badges-row">
                  ${bugCategoryBadge(b.category)}
                  ${bugStatusChip(b.status)}
                  <span class="tech-tag">${escapeHtml(formatBugApkTag(b))}</span>
                  <span class="tech-tag">${escapeHtml(formatDeviceOsTag(b))}</span>
                </div>
                <div class="muted" style="margin-top:6px">
                  Submitted by
                  ${
                    canInspect
                      ? `<button type="button" class="link-btn" style="padding:0" data-inspect-user="${escapeHtml(
                          b.user_id
                        )}">${escapeHtml(b.reporter_name || 'Tester')}</button>`
                      : `<strong>${escapeHtml(b.reporter_name || 'Tester')}</strong>`
                  }
                  (${escapeHtml(b.reporter_email || 'no email')}) · ${fmtRelative(
                    b.created_at
                  )} (${fmtDateTime(b.created_at)})${
                    b.resolved_at ? ` · Resolved ${fmtRelative(b.resolved_at)}` : ''
                  }
                </div>
              </div>
            </div>

            <div class="triage-body">${escapeHtml(b.message)}</div>

            <div class="triage-actions">
              <input
                type="text"
                class="notes-input"
                placeholder="Add engineering / release note…"
                value="${escapeHtml(b.admin_notes || '')}"
                data-bug-notes-for="${escapeHtml(idStr)}"
              />
              <div class="action-btns">
                <button type="button" class="btn btn-xs btn-amber" data-bug-status="triaged" data-bug-id="${escapeHtml(
                  idStr
                )}">Triage</button>
                <button type="button" class="btn btn-xs btn-emerald" data-bug-status="fixed" data-bug-id="${escapeHtml(
                  idStr
                )}">Mark Fixed</button>
                <button type="button" class="btn btn-xs btn-ghost" data-bug-status="wont_fix" data-bug-id="${escapeHtml(
                  idStr
                )}">Won't Fix</button>
                ${
                  b.status !== 'new'
                    ? `<button type="button" class="btn btn-xs btn-rose" data-bug-status="new" data-bug-id="${escapeHtml(
                        idStr
                      )}">Reopen</button>`
                    : ''
                }
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  function recomputeDemoBugCounts() {
    const all = asArray(state.insights?.bug_reports);
    const bc = state.insights.bug_counts;
    bc.total = all.length;
    bc.new_count = all.filter((x) => x.status === 'new').length;
    bc.triaged = all.filter((x) => x.status === 'triaged').length;
    bc.fixed = all.filter((x) => x.status === 'fixed').length;
    bc.wont_fix = all.filter((x) => x.status === 'wont_fix').length;
    bc.crashes = all.filter((x) => String(x.category).toLowerCase() === 'crash' && x.status !== 'fixed').length;
  }

  async function updateBugStatus(bugIdStr, status) {
    const item = asArray(state.insights?.bug_reports).find((x) => String(x.id) === String(bugIdStr));
    const rawId = item ? item.id : bugIdStr;
    const noteEl = document.querySelector(`[data-bug-notes-for="${CSS.escape(String(bugIdStr))}"]`);
    const notes = noteEl ? noteEl.value.trim() : '';

    if (state.isDemo) {
      if (item) {
        item.status = status;
        item.admin_notes = notes;
        item.resolved_at = status === 'fixed' || status === 'wont_fix' ? new Date().toISOString() : null;
        recomputeDemoBugCounts();
        renderAll();
      }
      showToast(`Demo Preview: bug marked as ${status.replace('_', ' ')}`);
      return;
    }

    try {
      const { error } = await sb.rpc('eis_update_bug_status', {
        p_bug_id: rawId,
        p_status: status,
        p_notes: notes || null,
      });
      if (error) throw error;
      showToast(`Bug report marked as ${status.replace('_', ' ')}`);
      await loadDashboard(true);
    } catch (err) {
      showToast(err?.message || 'Failed to update bug status', true);
    }
  }

  /* ------------------------------------------------------------------------
     TAB 4: MODERATION (`eis_update_report_status` + Reasons & Repeat Offenders)
     ------------------------------------------------------------------------ */
  function getFilteredReports() {
    const all = asArray(state.data?.reports);
    const q = state.filters.reportsSearch.toLowerCase();
    const st = state.filters.reportsStatus;

    return all.filter((r) => {
      if (st !== 'all' && r.status !== st) return false;
      if (q) {
        const hay = `${r.reported_name || ''} ${r.reported_email || ''} ${
          r.reporter_name || ''
        } ${r.reason || ''} ${r.admin_notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderReportsSection(d = state.data) {
    if (!d) return;
    const k = d.kpis || {};
    $('rep-kpi-open').textContent = fmtNumber(k.open_reports);
    $('rep-kpi-total').textContent = fmtNumber(k.total_reports);
    $('rep-kpi-unique').textContent = fmtNumber(k.unique_reported_users);
    $('rep-kpi-blocks').textContent = fmtNumber(k.total_blocks);

    // Report Reasons Breakdown
    const reasons = asArray(d.report_reasons);
    const reasonsEl = $('report-reasons-list');
    if (reasons.length === 0) {
      reasonsEl.innerHTML =
        '<div class="empty-state"><div class="empty-state-title">No report reasons logged</div><div>Community report categories will be charted here automatically.</div></div>';
    } else {
      const maxR = Math.max(1, ...reasons.map((r) => Number(r.count || 0)));
      reasonsEl.innerHTML = reasons
        .map((r, i) => {
          const cnt = Number(r.count || 0);
          const pct = Math.max(8, Math.round((cnt / maxR) * 100));
          const color = MULTI_BAR_PALETTE[(i + 3) % MULTI_BAR_PALETTE.length];
          return `
            <div class="reason-row">
              <div class="version-head">
                <span style="font-weight:700;font-size:13px">${escapeHtml(r.reason)}</span>
                <span class="chip chip-rose">${fmtNumber(cnt)}</span>
              </div>
              <div class="funnel-track">
                <div class="funnel-fill" style="width:${pct}%;background:${color}"></div>
              </div>
            </div>`;
        })
        .join('');
    }

    // Repeat-Offender Watchlist
    const seenOffenders = new Map();
    for (const r of asArray(d.reports)) {
      const uid = r.reported_user_id;
      if (!uid || seenOffenders.has(uid)) continue;
      seenOffenders.set(uid, {
        id: uid,
        name: r.reported_name,
        email: r.reported_email,
        gender: r.reported_gender,
        active: r.reported_is_active,
        total: Number(r.reported_total_reports || 1),
      });
    }
    const offenders = [...seenOffenders.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
    const offEl = $('repeat-offenders-list');
    if (offenders.length === 0) {
      offEl.innerHTML =
        '<div class="empty-state"><div class="empty-state-title">Zero flagged accounts</div><div>No members currently have community reports on record.</div></div>';
    } else {
      offEl.innerHTML = offenders
        .map(
          (o) => `
          <div class="compact-item">
            <div>
              <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
                <span class="user-name">${escapeHtml(o.name)}</span>
                ${genderBadgeHtml(o.gender)}
                ${
                  o.total >= 2
                    ? '<span class="chip chip-rose">Repeat Offender</span>'
                    : ''
                }
              </div>
              <div class="user-email">${escapeHtml(o.email || 'No email')}</div>
            </div>
            <span class="chip ${o.total >= 2 ? 'chip-rose' : 'chip-amber'}">${fmtNumber(
              o.total
            )} ${o.total === 1 ? 'report' : 'reports'}</span>
          </div>`
        )
        .join('');
    }

    // Moderation Queue Cards
    const rows = getFilteredReports();
    const container = $('reports-container');
    const knownUsers = new Set(asArray(d.users).map((u) => String(u.id)));

    if (rows.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-title">No reports match this view</div>
          <div>When any Penguin member reports another user in-app, it lands here with one-click moderation actions.</div>
        </div>`;
      return;
    }

    container.innerHTML = rows
      .map((r) => {
        const repTotal = Number(r.reported_total_reports || 1);
        const isRepeat = repTotal >= 2;
        const borderCls =
          r.status === 'open' ? (isRepeat ? 'border-rose' : 'border-amber') : 'border-emerald';
        const idStr = String(r.id);
        const canInspect = r.reported_user_id && knownUsers.has(String(r.reported_user_id));

        return `
          <article class="triage-card ${borderCls}" data-report-id="${escapeHtml(idStr)}">
            <div class="triage-head">
              <div>
                <div class="triage-badges-row">
                  ${
                    canInspect
                      ? `<button type="button" class="link-btn" style="font-size:15px;padding:0" data-inspect-user="${escapeHtml(
                          r.reported_user_id
                        )}">${escapeHtml(r.reported_name)}</button>`
                      : `<span class="user-name" style="font-size:15px">${escapeHtml(
                          r.reported_name
                        )}</span>`
                  }
                  ${genderBadgeHtml(r.reported_gender)}
                  <span class="chip ${r.reported_is_active ? 'chip-emerald' : 'chip-rose'}">${
                    r.reported_is_active ? 'Active Account' : 'Deleted Account'
                  }</span>
                  <span class="chip ${isRepeat ? 'chip-rose' : 'chip-amber'}">${
                    isRepeat ? 'High Severity · ' : ''
                  }${fmtNumber(repTotal)} total ${repTotal === 1 ? 'report' : 'reports'}</span>
                </div>
                <div class="muted" style="margin-top:5px">
                  ${escapeHtml(r.reported_email || 'No email')} · Reported by <strong>${escapeHtml(
                    r.reporter_name
                  )}</strong> on ${fmtDateTime(r.created_at)} (${fmtRelative(r.created_at)})
                </div>
              </div>
              <div>${reportStatusChip(r.status)}</div>
            </div>

            <div class="triage-body"><strong>Reason:</strong> ${escapeHtml(r.reason)}</div>

            <div class="triage-actions">
              <input
                type="text"
                class="notes-input"
                placeholder="Add admin moderation note…"
                value="${escapeHtml(r.admin_notes || '')}"
                data-notes-for="${escapeHtml(idStr)}"
              />
              <div class="action-btns">
                <button type="button" class="btn btn-xs btn-cyan" data-mod-status="reviewed" data-mod-id="${escapeHtml(
                  idStr
                )}">Mark Reviewed</button>
                <button type="button" class="btn btn-xs btn-rose" data-mod-status="action_taken" data-mod-id="${escapeHtml(
                  idStr
                )}">Action Taken</button>
                <button type="button" class="btn btn-xs btn-ghost" data-mod-status="dismissed" data-mod-id="${escapeHtml(
                  idStr
                )}">Dismiss</button>
                ${
                  r.status !== 'open'
                    ? `<button type="button" class="btn btn-xs btn-amber" data-mod-status="open" data-mod-id="${escapeHtml(
                        idStr
                      )}">Reopen</button>`
                    : ''
                }
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  async function updateReportStatus(reportIdStr, status) {
    const item = asArray(state.data?.reports).find((x) => String(x.id) === String(reportIdStr));
    const rawId = item ? item.id : reportIdStr;
    const noteEl = document.querySelector(`[data-notes-for="${CSS.escape(String(reportIdStr))}"]`);
    const notes = noteEl ? noteEl.value.trim() : '';

    if (state.isDemo) {
      if (item) {
        item.status = status;
        item.admin_notes = notes;
        state.data.kpis.open_reports = asArray(state.data.reports).filter(
          (r) => r.status === 'open'
        ).length;
        renderAll();
      }
      showToast(`Demo Preview: report marked as ${status.replace('_', ' ')}`);
      return;
    }

    try {
      const { error } = await sb.rpc('eis_update_report_status', {
        p_report_id: rawId,
        p_status: status,
        p_notes: notes || null,
      });
      if (error) throw error;
      showToast(`Report marked as ${status.replace('_', ' ')}`);
      await loadDashboard(true);
    } catch (err) {
      showToast(err?.message || 'Failed to update report status', true);
    }
  }

  /* ------------------------------------------------------------------------
     TAB 5: RETENTION & CHURN (Retention Gauge + Deleted Audit Log)
     ------------------------------------------------------------------------ */
  function renderRetentionGaugeSvg(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct ?? 100)));
    const r = 74;
    const halfCirc = Math.PI * r;
    const dashOffset = (halfCirc - (clamped / 100) * halfCirc).toFixed(2);
    const track =
      state.theme === 'light' ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.16)';

    return `
      <svg viewBox="0 0 190 118" width="190" height="118">
        <defs>
          <linearGradient id="ret-gauge-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#0ea5e9"/>
            <stop offset="55%" stop-color="#10b981"/>
            <stop offset="100%" stop-color="#7c3aed"/>
          </linearGradient>
        </defs>
        <path
          d="M 21 98 A ${r} ${r} 0 0 1 169 98"
          fill="none"
          stroke="${track}"
          stroke-width="14"
          stroke-linecap="round"
        />
        <path
          d="M 21 98 A ${r} ${r} 0 0 1 169 98"
          fill="none"
          stroke="url(#ret-gauge-grad)"
          stroke-width="14"
          stroke-linecap="round"
          stroke-dasharray="${halfCirc.toFixed(2)}"
          stroke-dashoffset="${dashOffset}"
        />
        <text x="95" y="80" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="27" font-weight="800" fill="currentColor">${clamped.toFixed(
          1
        )}%</text>
        <text x="95" y="100" text-anchor="middle" font-size="11" font-weight="600" fill="#64748b">RETAINED COHORT</text>
      </svg>`;
  }

  function getFilteredDeletions() {
    const all = asArray(state.data?.deletions);
    const q = state.filters.deletionsSearch.toLowerCase();
    const g = state.filters.deletionsGender;

    return all.filter((d) => {
      if (g !== 'all' && (d.gender || 'Unspecified') !== g) return false;
      if (q) {
        const hay = `${d.display_name || ''} ${d.email || ''} ${d.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderDeletionsSection(d = state.data) {
    if (!d) return;
    const k = d.kpis || {};
    const retPct = Number(k.retention_pct ?? 100);
    const avgTenure = Number(k.avg_days_before_leaving ?? 0);
    const totalActive = Number(k.total_users || 0);
    const totalLeft = Number(k.deleted_total || 0);

    $('del-kpi-retention').textContent = `${fmtDecimal(retPct, 1)}%`;
    $('del-kpi-tenure').textContent = `${fmtDecimal(avgTenure, 1)}d`;
    $('del-kpi-total').textContent = fmtNumber(totalLeft);
    $('del-kpi-30d').textContent = fmtNumber(k.deleted_30d);

    const healthPill = $('retention-health-pill');
    healthPill.textContent = retPct >= 85 ? 'Strong Loyalty' : retPct >= 65 ? 'Moderate Churn' : 'High Churn';
    healthPill.className = `badge-pill ${
      retPct >= 85 ? 'badge-emerald' : retPct >= 65 ? 'badge-amber' : 'badge-rose'
    }`;

    $('retention-gauge-svg').innerHTML = renderRetentionGaugeSvg(retPct);
    $('retention-gauge-facts').innerHTML = `
      <div class="breakdown-row">
        <span class="breakdown-name">Active Accounts</span>
        <span class="chip chip-emerald">${fmtNumber(totalActive)} members</span>
      </div>
      <div class="breakdown-row">
        <span class="breakdown-name">Left / Deleted All-Time</span>
        <span class="chip chip-rose">${fmtNumber(totalLeft)} accounts</span>
      </div>
      <div class="breakdown-row">
        <span class="breakdown-name">Mean Tenure Before Exit</span>
        <span class="chip chip-cyan">${fmtDecimal(avgTenure, 1)} days</span>
      </div>`;

    if (typeof Chart !== 'undefined') {
      const delGender = asArray(d.deletion_gender_breakdown);
      const ctx = $('chart-del-gender').getContext('2d');
      const t = chartThemeTokens();
      if (charts.delGender) charts.delGender.destroy();

      const labels =
        delGender.length > 0
          ? delGender.map((x) => x.gender)
          : ['Female', 'Male', 'Unspecified'];
      const values =
        delGender.length > 0 ? delGender.map((x) => Number(x.count || 0)) : [0, 0, 0];

      charts.delGender = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Deleted Accounts',
              data: values,
              backgroundColor: labels.map((l) => genderColor(l)),
              borderRadius: 8,
              maxBarThickness: 44,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: t.tooltip },
          scales: baseChartScales(),
        },
      });
    }

    const rows = getFilteredDeletions();
    const tbody = $('deletions-tbody');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="empty-state-title">No deleted or left accounts recorded</div><div>PostgreSQL trigger <code>trg_log_user_account_deletion</code> automatically captures profile, tenure, chat count, and exit reason whenever a user leaves.</div></div></td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map(
        (row) => `
        <tr>
          <td>
            <div class="user-name">${escapeHtml(row.display_name || 'Former Member')}</div>
            <div class="user-email">${escapeHtml(row.email || '—')}</div>
          </td>
          <td>${genderBadgeHtml(row.gender)}</td>
          <td>${row.age_at_deletion ?? '—'}</td>
          <td class="num"><span class="chip chip-cyan">${fmtNumber(row.days_active)}d</span></td>
          <td class="num">${fmtNumber(row.chats_count)}</td>
          <td class="num">${
            Number(row.reports_received || 0) > 0
              ? `<span class="chip chip-rose">${fmtNumber(row.reports_received)}</span>`
              : '<span class="muted">0</span>'
          }</td>
          <td><span class="chip">${escapeHtml(row.reason || 'Account deleted')}</span></td>
          <td class="muted">${fmtDate(row.joined_at)}</td>
          <td class="muted">${fmtDateTime(row.deleted_at)}</td>
        </tr>`
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     TAB 6: SAFETY & LIVE MATCH QUEUE
     ------------------------------------------------------------------------ */
  function getFilteredBlocks() {
    const all = asArray(state.data?.blocks);
    const q = state.filters.blocksSearch.toLowerCase();
    if (!q) return all;
    return all.filter((b) => {
      const hay = `${b.blocker_name || ''} ${b.blocker_email || ''} ${b.blocked_name || ''} ${
        b.blocked_email || ''
      }`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderSafetySection(d = state.data) {
    if (!d) return;
    const k = d.kpis || {};
    const qCount = Number(k.active_queue || 0);
    const online = Number(k.online_now || 0);

    $('safety-kpi-queue').textContent = fmtNumber(qCount);
    $('safety-card-queue').textContent = fmtNumber(qCount);
    $('safety-kpi-blocks').textContent = fmtNumber(k.total_blocks);
    $('safety-kpi-calls').textContent = fmtNumber(k.total_calls);
    $('safety-kpi-voice-mins').textContent = `${fmtDecimal(
      k.total_voice_minutes,
      1
    )} total call minutes`;

    $('safety-online-pool').textContent = `${fmtNumber(online)} online members`;
    $('safety-voice-pill').textContent = `${fmtNumber(k.total_calls)} voice calls · ${fmtDecimal(
      k.total_voice_minutes,
      1
    )}m`;
    $('safety-blocks-pill').textContent = `${fmtNumber(k.total_blocks)} shielded pairs`;
    $('queue-liquidity-copy').textContent =
      qCount >= 2
        ? `${fmtNumber(qCount)} testers are actively searching in the live queue right now — instant pairing ready!`
        : qCount === 1
          ? '1 member is currently waiting in the live match queue for a partner.'
          : `Match queue is currently idle (${fmtNumber(online)} members online in existing chats or browsing).`;

    const blocks = getFilteredBlocks();
    const tbody = $('blocks-tbody');
    if (blocks.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4"><div class="empty-state"><div class="empty-state-title">No blocked pairs match this view</div><div>Peer blocks recorded in <code>public.blocked_users</code> appear here automatically.</div></div></td></tr>`;
      return;
    }

    tbody.innerHTML = blocks
      .map(
        (b) => `
        <tr>
          <td>
            <div class="user-name">${escapeHtml(b.blocker_name)}</div>
            <div class="user-email">${escapeHtml(b.blocker_email)}</div>
          </td>
          <td><span class="chip chip-rose">Blocked →</span></td>
          <td>
            <div class="user-name">${escapeHtml(b.blocked_name)}</div>
            <div class="user-email">${escapeHtml(b.blocked_email)}</div>
          </td>
          <td class="muted">${fmtDateTime(b.created_at)}</td>
        </tr>`
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     TAB 7: GLOBAL OFFICIAL BROADCAST (ALERT ALL MEMBERS AT ONCE)
     ------------------------------------------------------------------------ */
  const BROADCAST_TEMPLATES = {
    update: {
      title: 'New Penguin Update Available! 🐧',
      body: 'We just rolled out a smoother, faster Penguin build with refined rate limits and bug fixes. Open Settings → Check for Updates or visit penguin-app.github.io to grab the latest APK!',
    },
    maintenance: {
      title: 'Scheduled Maintenance Notice 🛠️',
      body: 'Penguin will undergo brief server maintenance tonight for around 10 minutes to upgrade matchmaking speed. Your friends and chats remain completely safe.',
    },
    community: {
      title: 'Welcome to Penguin Alpha! 💜',
      body: 'Thank you for testing Penguin early! Remember: anonymous chats unlock mutual friendship at 15 messages (or 2 minutes on voice calls), and friend chats refresh 15 focused messages daily.',
    },
    safety: {
      title: 'Keeping Penguin Kind & Platonic 🛡️',
      body: 'Penguin is strictly a friendship space — not a dating app. Use the instant Block or Report controls anytime someone breaks the vibe so our team can take action fast.',
    },
  };

  function applyBroadcastTemplate(key) {
    const tpl = BROADCAST_TEMPLATES[key];
    if (!tpl) return;
    if ($('bcast-title')) $('bcast-title').value = tpl.title;
    if ($('bcast-body')) $('bcast-body').value = tpl.body;
    updateBroadcastPreview();
  }

  function updateBroadcastPreview() {
    const titleVal = ($('bcast-title')?.value || '').trim();
    const bodyVal = ($('bcast-body')?.value || '').trim();
    if ($('bcast-title-count')) {
      $('bcast-title-count').textContent = `${($('bcast-title')?.value || '').length} / 140`;
    }
    if ($('bcast-body-count')) {
      $('bcast-body-count').textContent = `${($('bcast-body')?.value || '').length} / 2000`;
    }
    if ($('bcast-preview-title')) {
      $('bcast-preview-title').textContent = titleVal || 'Penguin Official Alert 🐧';
    }
    if ($('bcast-preview-body')) {
      $('bcast-preview-body').textContent =
        bodyVal ||
        "Your official announcement will appear here inside every member's Penguin Official Notifications feed, along with an unread badge in Chats.";
    }
    if ($('bcast-preview-time')) {
      $('bcast-preview-time').textContent = new Date().toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  }

  function setBroadcastStatus(msg, isError = false) {
    const box = $('bcast-status');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.textContent = '';
      return;
    }
    box.className = `bcast-status-box ${isError ? 'bcast-status-err' : 'bcast-status-ok'}`;
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  function renderBroadcastSection(d = state.data) {
    const info = state.broadcastInfo || {};
    const list = asArray(info.broadcasts);
    const totalUsers = Number(info.total_users || d?.kpis?.total_users || 0);
    const pushUsers = Number(info.push_users || 0);

    if ($('nav-badge-broadcast')) $('nav-badge-broadcast').textContent = fmtNumber(list.length);
    if ($('bcast-kpi-users')) $('bcast-kpi-users').textContent = fmtNumber(totalUsers);
    if ($('bcast-kpi-push')) $('bcast-kpi-push').textContent = fmtNumber(pushUsers);
    if ($('bcast-kpi-sent')) $('bcast-kpi-sent').textContent = fmtNumber(list.length);

    const tbody = $('bcast-history-tbody');
    if (!tbody) return;

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="empty-state-title">No global broadcasts sent yet</div><div>Use the composer above to alert every Penguin member at once in their Official Notifications chat and via push notifications.</div></div></td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map(
        (b) => `
        <tr>
          <td style="max-width:440px">
            <div class="user-name">${escapeHtml(b.title)}</div>
            <div class="user-email" style="white-space:pre-wrap;margin-top:3px">${escapeHtml(b.body)}</div>
          </td>
          <td class="muted">${escapeHtml(b.admin_email || 'Super Admin')}</td>
          <td class="num"><span class="chip chip-emerald">${fmtNumber(b.recipients_count)} members</span></td>
          <td class="num">${
            Number(b.push_sent_count || 0) > 0
              ? `<span class="chip chip-cyan">${fmtNumber(b.push_sent_count)} / ${fmtNumber(b.push_tokens_count)}</span>`
              : `<span class="muted">0 / ${fmtNumber(b.push_tokens_count)}</span>`
          }</td>
          <td class="muted">${fmtDateTime(b.created_at)}</td>
        </tr>`
      )
      .join('');
  }

  async function handleSendBroadcast(ev) {
    ev.preventDefault();
    setBroadcastStatus('');

    const title = ($('bcast-title')?.value || '').trim();
    const body = ($('bcast-body')?.value || '').trim();
    const sendPush = Boolean($('bcast-send-push')?.checked);

    if (!title || !body) {
      setBroadcastStatus('Please enter both an Alert Title and an Official Message.', true);
      return;
    }

    if (state.isDemo) {
      setBroadcastStatus('Demo Preview Mode: sign in to Live EIS to broadcast alerts to real members.', true);
      return;
    }

    const totalReach = Number(state.broadcastInfo?.total_users || state.data?.kpis?.total_users || 0);
    const confirmed = window.confirm(
      `Send official Penguin alert "${title}" to all ${totalReach || ''} Penguin members now?`
    );
    if (!confirmed) return;

    const btn = $('bcast-submit');
    const lbl = btn.querySelector('.btn-label');
    const spn = btn.querySelector('.btn-spinner');
    btn.disabled = true;
    lbl.textContent = 'Broadcasting to all members…';
    spn.classList.remove('hidden');

    try {
      const { data: rpcData, error: rpcErr } = await sb.rpc('eis_broadcast_official_message', {
        p_title: title,
        p_body: body,
      });
      if (rpcErr) throw rpcErr;

      const recipientsCount = Number(rpcData?.recipients_count ?? 0);
      const broadcastId = rpcData?.broadcast_id ? String(rpcData.broadcast_id) : '';
      let pushNote = 'In-app Official Chat delivery complete.';

      if (sendPush) {
        lbl.textContent = 'Dispatching phone push notifications…';
        try {
          const { data: pushRes, error: pushErr } = await sb.functions.invoke('send-push', {
            body: {
              mode: 'broadcast',
              title,
              body,
              broadcastId,
            },
          });
          if (pushErr) {
            console.warn('Broadcast push warning:', pushErr);
            pushNote = 'In-app delivered; push dispatch reported a partial warning.';
          } else {
            const sentCount = Number(pushRes?.sentCount ?? 0);
            const totalTokens = Number(pushRes?.totalTokens ?? 0);
            pushNote = `${sentCount}/${totalTokens} active phone push notifications sent.`;
          }
        } catch (pErr) {
          console.warn('Broadcast push invoke exception:', pErr);
          pushNote = 'In-app delivered to everyone (push function skipped).';
        }
      }

      $('bcast-title').value = '';
      $('bcast-body').value = '';
      updateBroadcastPreview();

      setBroadcastStatus(
        `Official alert delivered to ${recipientsCount.toLocaleString()} Penguin members! ${pushNote}`,
        false
      );
      showToast(`Broadcast sent to ${recipientsCount.toLocaleString()} members`);

      const { data: freshHist } = await sb.rpc('eis_get_broadcast_history');
      if (freshHist) {
        state.broadcastInfo = {
          total_users: Number(freshHist.total_users ?? totalReach),
          push_users: Number(freshHist.push_users ?? 0),
          broadcasts: asArray(freshHist.broadcasts),
        };
        renderBroadcastSection();
      }
    } catch (err) {
      console.error('Broadcast error:', err);
      setBroadcastStatus(err?.message || 'Failed to send official broadcast.', true);
      showToast('Broadcast failed', true);
    } finally {
      btn.disabled = false;
      lbl.textContent = 'Broadcast Official Alert to Everyone';
      spn.classList.add('hidden');
    }
  }

  /* ------------------------------------------------------------------------
     CSV EXPORT (Supports All 7 Tabs + Dedicated Users CSV Button)
     ------------------------------------------------------------------------ */
  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsvForTab(targetTab = state.tab) {
    if (!state.data) return;
    let filename = 'penguin-eis.csv';
    let headers = [];
    let rows = [];

    if (targetTab === 'users') {
      filename = 'penguin-users.csv';
      headers = [
        'ID',
        'Display Name',
        'Email',
        'Gender',
        'Age',
        'Online',
        'Chats',
        'Friends',
        'Voice Mins',
        'Reports',
        'Blocks',
        'Joined',
      ];
      rows = getFilteredUsers().map((u) => [
        u.id,
        u.display_name,
        u.email,
        u.gender,
        u.age ?? '',
        u.is_online,
        u.chats_count,
        u.friends_count,
        (Number(u.call_seconds_used || 0) / 60).toFixed(1),
        u.reports_received,
        u.blocks_received,
        u.created_at,
      ]);
    } else if (targetTab === 'bugs') {
      filename = 'penguin-bug-reports.csv';
      headers = [
        'ID',
        'Category',
        'Status',
        'APK Version',
        'Build',
        'Device',
        'OS',
        'Reporter',
        'Email',
        'Message',
        'Admin Notes',
        'Created At',
      ];
      rows = getFilteredBugs().map((b) => [
        b.id,
        b.category,
        b.status,
        b.app_version,
        b.app_build,
        b.device_model,
        b.os_version,
        b.reporter_name,
        b.reporter_email,
        b.message,
        b.admin_notes || '',
        b.created_at,
      ]);
    } else if (targetTab === 'reports') {
      filename = 'penguin-moderation-reports.csv';
      headers = [
        'Report ID',
        'Status',
        'Reported User',
        'Reported Email',
        'Gender',
        'Account Active',
        'Total Reports',
        'Reason',
        'Reporter',
        'Admin Notes',
        'Created At',
      ];
      rows = getFilteredReports().map((r) => [
        r.id,
        r.status,
        r.reported_name,
        r.reported_email,
        r.reported_gender,
        r.reported_is_active,
        r.reported_total_reports,
        r.reason,
        r.reporter_name,
        r.admin_notes || '',
        r.created_at,
      ]);
    } else if (targetTab === 'deletions') {
      filename = 'penguin-churn-deletions.csv';
      headers = [
        'Deleted User ID',
        'Display Name',
        'Email',
        'Gender',
        'Age',
        'Days Active',
        'Chats',
        'Reports',
        'Reason',
        'Joined At',
        'Deleted At',
      ];
      rows = getFilteredDeletions().map((d) => [
        d.deleted_user_id,
        d.display_name,
        d.email,
        d.gender,
        d.age_at_deletion ?? '',
        d.days_active,
        d.chats_count,
        d.reports_received,
        d.reason,
        d.joined_at,
        d.deleted_at,
      ]);
    } else if (targetTab === 'safety') {
      filename = 'penguin-safety-blocks.csv';
      headers = [
        'Block ID',
        'Blocker',
        'Blocker Email',
        'Blocked User',
        'Blocked Email',
        'Blocked At',
      ];
      rows = getFilteredBlocks().map((b) => [
        b.id,
        b.blocker_name,
        b.blocker_email,
        b.blocked_name,
        b.blocked_email,
        b.created_at,
      ]);
    } else if (targetTab === 'broadcast') {
      filename = 'penguin-official-broadcasts.csv';
      headers = ['ID', 'Title', 'Message', 'Sent By', 'In-App Recipients', 'Push Sent', 'Dispatched At'];
      rows = asArray(state.broadcastInfo?.broadcasts).map((b) => [
        b.id,
        b.title,
        b.body,
        b.admin_email || '',
        b.recipients_count ?? 0,
        b.push_sent_count ?? 0,
        b.created_at,
      ]);
    } else {
      filename = 'penguin-eis-kpis.csv';
      headers = ['Metric', 'Value'];
      rows = [
        ...Object.entries(state.data.kpis || {}),
        ...Object.entries(state.insights?.active || {}).map(([k, v]) => [`active_${k}`, v]),
        ...Object.entries(state.insights?.bug_counts || {}).map(([k, v]) => [`bugs_${k}`, v]),
      ];
    }

    const csv = [
      headers.map(csvCell).join(','),
      ...rows.map((r) => r.map(csvCell).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filename}`);
  }

  /* ------------------------------------------------------------------------
     Navigation & Interactive Event Delegation
     ------------------------------------------------------------------------ */
  function switchTab(tabName) {
    if (!TAB_TITLES[tabName]) return;
    state.tab = tabName;
    $('view-title').textContent = TAB_TITLES[tabName];

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
    closeMobileSidebar();

    setTimeout(() => {
      if (tabName === 'overview') {
        charts.growth?.resize();
        charts.gender?.resize();
        charts.age?.resize();
        charts.engagement?.resize();
      } else if (tabName === 'bugs') {
        charts.devices?.resize();
      } else if (tabName === 'deletions') {
        charts.delGender?.resize();
      }
    }, 45);
  }

  function openMobileSidebar() {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.remove('hidden');
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.add('hidden');
  }

  function bindPillGroup(groupId, stateKey, onUpdate) {
    const group = $(groupId);
    if (!group) return;
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-pill');
      if (!btn) return;
      group.querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filters[stateKey] = btn.dataset.val;
      onUpdate();
    });
  }

  function bindEvents() {
    syncThemeLabel();

    $('theme-toggle').addEventListener('click', toggleTheme);
    $('auth-theme-toggle').addEventListener('click', toggleTheme);

    $('login-form').addEventListener('submit', handleLogin);
    $('toggle-password').addEventListener('click', () => {
      const inp = $('login-password');
      const reveal = inp.type === 'password';
      inp.type = reveal ? 'text' : 'password';
      $('toggle-password').setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
    });

    $('btn-logout').addEventListener('click', handleLogout);
    $('btn-refresh').addEventListener('click', async () => {
      if (state.isDemo) {
        renderAll();
        showToast('Demo Preview telemetry refreshed');
        return;
      }
      await loadDashboard(false);
      showToast('Live EIS telemetry synced');
    });
    $('btn-export').addEventListener('click', () => exportCsvForTab(state.tab));
    $('btn-export-users').addEventListener('click', () => exportCsvForTab('users'));

    $('auto-refresh-toggle').addEventListener('change', (e) => {
      if (e.target.checked) startAutoRefresh();
      else stopAutoRefresh();
    });

    // Sidebar tabs
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Static jump elements
    document.querySelectorAll('[data-jump]').forEach((el) => {
      el.addEventListener('click', () => switchTab(el.dataset.jump));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          switchTab(el.dataset.jump);
        }
      });
    });

    // Delegated clicks for Executive Signals & User Inspect triggers
    document.addEventListener('click', (e) => {
      const sigJump = e.target.closest('[data-sig-jump]');
      if (sigJump) {
        switchTab(sigJump.dataset.sigJump);
        return;
      }
      const sigScroll = e.target.closest('[data-sig-scroll]');
      if (sigScroll) {
        const target = $(sigScroll.dataset.sigScroll);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const inspectEl = e.target.closest('[data-inspect-user]');
      if (inspectEl) {
        openUserDrawer(inspectEl.dataset.inspectUser);
      }
    });

    // Mobile drawer
    $('open-sidebar').addEventListener('click', openMobileSidebar);
    $('close-sidebar').addEventListener('click', closeMobileSidebar);
    $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Engagement chart mode toggle
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.engagementMode = btn.dataset.eng;
        renderEngagementChart();
      });
    });

    // Users tab filters
    $('users-search').addEventListener('input', (e) => {
      state.filters.usersSearch = e.target.value;
      renderUsersTable();
    });
    bindPillGroup('users-gender-filter', 'usersGender', renderUsersTable);
    $('users-status-filter').addEventListener('change', (e) => {
      state.filters.usersStatus = e.target.value;
      renderUsersTable();
    });
    $('users-sort').addEventListener('change', (e) => {
      state.filters.usersSort = e.target.value;
      renderUsersTable();
    });
    $('users-tbody').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-user-id]');
      if (tr) openUserDrawer(tr.dataset.userId);
    });

    // Bug reports filters & triage actions
    $('bugs-search').addEventListener('input', (e) => {
      state.filters.bugsSearch = e.target.value;
      renderBugTriageCards();
    });
    bindPillGroup('bugs-category-filter', 'bugsCategory', renderBugTriageCards);
    bindPillGroup('bugs-status-filter', 'bugsStatus', renderBugTriageCards);
    $('bugs-container').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bug-status]');
      if (!btn) return;
      btn.disabled = true;
      updateBugStatus(btn.dataset.bugId, btn.dataset.bugStatus).finally(() => {
        btn.disabled = false;
      });
    });

    // Moderation reports filters & actions
    $('reports-search').addEventListener('input', (e) => {
      state.filters.reportsSearch = e.target.value;
      renderReportsSection();
    });
    bindPillGroup('reports-status-filter', 'reportsStatus', () => renderReportsSection());
    $('reports-container').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mod-status]');
      if (!btn) return;
      btn.disabled = true;
      updateReportStatus(btn.dataset.modId, btn.dataset.modStatus).finally(() => {
        btn.disabled = false;
      });
    });

    // Retention & Deletions filters
    $('deletions-search').addEventListener('input', (e) => {
      state.filters.deletionsSearch = e.target.value;
      renderDeletionsSection();
    });
    bindPillGroup('deletions-gender-filter', 'deletionsGender', () => renderDeletionsSection());

    // Blocks search filter
    $('blocks-search').addEventListener('input', (e) => {
      state.filters.blocksSearch = e.target.value;
      renderSafetySection();
    });

    // Inline password reset & email link sync on login card
    const loginEmailEl = $('login-email');
    const resetLinkEl = $('link-reset-page');
    if (loginEmailEl && resetLinkEl) {
      const syncResetHref = () => {
        const val = loginEmailEl.value.trim();
        resetLinkEl.href = val
          ? `../reset-password/?email=${encodeURIComponent(val)}`
          : '../reset-password/';
      };
      loginEmailEl.addEventListener('input', syncResetHref);
      syncResetHref();
    }
    const inlineResetBtn = $('btn-inline-reset');
    if (inlineResetBtn) {
      inlineResetBtn.addEventListener('click', handleInlinePasswordReset);
    }

    // Official Broadcast composer events
    const bcastTitleEl = $('bcast-title');
    const bcastBodyEl = $('bcast-body');
    if (bcastTitleEl && bcastBodyEl) {
      bcastTitleEl.addEventListener('input', updateBroadcastPreview);
      bcastBodyEl.addEventListener('input', updateBroadcastPreview);
    }
    const bcastTplWrap = $('bcast-templates');
    if (bcastTplWrap) {
      bcastTplWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-tpl]');
        if (!btn) return;
        applyBroadcastTemplate(btn.dataset.tpl);
      });
    }
    const bcastForm = $('bcast-form');
    if (bcastForm) {
      bcastForm.addEventListener('submit', handleSendBroadcast);
    }

    // User drawer close
    $('close-drawer').addEventListener('click', closeUserDrawer);
    $('drawer-backdrop').addEventListener('click', closeUserDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeUserDrawer();
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();

    if (state.isDemo) {
      enterDemoMode();
      return;
    }

    if (!window.supabase || !window.supabase.createClient) {
      showAuthAlert('Supabase client failed to load. Please check your internet connection.');
      return;
    }

    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });

    initSession();
  });
})();
