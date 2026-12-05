/*! PalmWeb Live Scoring v1 — https://palmweb.net/golf/scoring/
 * Drop-in for any outing site:
 *   <link rel="stylesheet" href="https://palmweb.net/golf/scoring/pw-scoring.css">
 *   <div data-pw-scoring="leaderboard" data-event="EVENT-ID"></div>
 *   <script src="https://palmweb.net/golf/scoring/pw-scoring.js" defer></script>
 * Views: leaderboard | score | results | admin.  Options: data-tv="1", data-switch="id:Label,id:Label"
 */
(function () {
  'use strict';
  var SCRIPT = document.currentScript;
  var API = (SCRIPT && SCRIPT.getAttribute('data-api')) || window.PW_SCORING_API || 'https://palmweb-scoring.vercel.app';
  var BASE = (SCRIPT && SCRIPT.src ? SCRIPT.src.replace(/pw-scoring\.js.*$/, '') : 'https://palmweb.net/golf/scoring/');
  var FORMAT_NAMES = { scramble: 'Scramble', bestball: 'Best Ball', shamble: 'Shamble', stroke: 'Stroke Play' };
  var POLL_MS = 15000;

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function qs(name) { return new URLSearchParams(location.search).get(name); }
  function toPar(n) { return n === 0 ? 'E' : (n > 0 ? '+' + n : '\u2212' + Math.abs(n)); }
  function parClass(n) { return n < 0 ? 'pws-under' : (n > 0 ? 'pws-over' : 'pws-even'); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('pws:' + k)); localStorage.setItem('pws:' + k, JSON.stringify(v)); } catch (e) { return null; } }
  function ago(ts) {
    var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 10) return 'just now'; if (s < 60) return s + 's ago'; return Math.round(s / 60) + ' min ago';
  }
  function api(path, data) {
    var opt = data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {};
    return fetch(API + path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function getEvent(id) { return api('/api/event?e=' + encodeURIComponent(id)); }
  function pageUrl(view, id, extra) {
    return BASE + ({ leaderboard: 'board/', score: 'score/', results: 'results/', admin: 'admin/' }[view]) + '?e=' + encodeURIComponent(id) + (extra || '');
  }

  // ---------- scoring engine ----------
  function bestN(v, n) {
    if (!Array.isArray(v)) return null;
    var nums = v.filter(isNum).sort(function (a, b) { return a - b; });
    if (nums.length < Math.min(n, v.length || n)) return null;
    var s = 0; for (var i = 0; i < Math.min(n, nums.length); i++) s += nums[i];
    return nums.length ? s : null;
  }
  // Par for a team hole: best-2 shamble counts par twice, etc.
  function mult(cfg) { return (cfg.format === 'bestball' || cfg.format === 'shamble') ? cfg.countBest : 1; }

  function buildEntries(cfg, scores) {
    var H = cfg.holes, out = [];
    cfg.teams.forEach(function (t) {
      var card = scores[t.id] || {};
      if (cfg.format === 'stroke') {
        var players = t.players.length ? t.players : [{ name: t.name, hcp: t.hcp }];
        players.forEach(function (p, i) {
          var holes = [];
          for (var h = 1; h <= H; h++) { var v = card[h]; holes.push(Array.isArray(v) && isNum(v[i]) ? v[i] : (isNum(v) && i === 0 ? v : null)); }
          out.push({ id: t.id + ':' + i, team: t, name: p.name, sub: t.name, flight: t.flight, hcp: p.hcp || 0, holes: holes, raw: null });
        });
      } else {
        var holes = [];
        for (var h = 1; h <= H; h++) { var v = card[h]; holes.push(cfg.format === 'scramble' ? (isNum(v) ? v : null) : bestN(v, cfg.countBest)); }
        out.push({ id: t.id, team: t, name: t.name, sub: t.players.map(function (p) { return p.name; }).join(', '), flight: t.flight, hcp: t.hcp || 0, holes: holes, raw: card });
      }
    });
    var m = mult(cfg);
    out.forEach(function (e) {
      var gross = 0, par = 0, played = 0, birdies = 0;
      e.holes.forEach(function (s, i) { if (isNum(s)) { gross += s; par += cfg.pars[i] * m; played++; if (s < cfg.pars[i] * m) birdies++; } });
      e.played = played; e.gross = gross; e.parPlayed = par; e.toPar = gross - par; e.birdies = birdies;
      e.allow = cfg.scoring === 'net' ? Math.round(e.hcp * played / H) : 0;
      e.score = e.toPar - e.allow; // what we rank by (to par, net if net event)
      e.total = gross - e.allow;
      e.done = played === H;
    });
    return out;
  }

  // Card-off: back 9, back 6, back 3, last hole (handicap prorated for net events).
  function cardSegments(cfg) { return cfg.holes === 18 ? [9, 6, 3, 1] : [6, 3, 1]; }
  function segScore(cfg, e, seg) {
    var s = 0; for (var i = cfg.holes - seg; i < cfg.holes; i++) s += e.holes[i];
    return s - (cfg.scoring === 'net' ? e.hcp * seg / cfg.holes : 0);
  }
  function rank(cfg, list, useCard) {
    var arr = list.slice();
    function cmp(a, b) {
      if (!a.played !== !b.played) return a.played ? -1 : 1;
      if (a.score !== b.score) return a.score - b.score;
      if (useCard && a.done && b.done) {
        var segs = cardSegments(cfg);
        for (var i = 0; i < segs.length; i++) { var d = segScore(cfg, a, segs[i]) - segScore(cfg, b, segs[i]); if (d) return d; }
      }
      return 0;
    }
    arr.sort(function (a, b) { return cmp(a, b) || (b.played - a.played) || a.name.localeCompare(b.name); });
    arr.forEach(function (e, i) {
      e.pos = (i > 0 && cmp(arr[i - 1], e) === 0) ? arr[i - 1].pos : i + 1;
      e.cardNote = '';
    });
    arr.forEach(function (e, i) {
      e.tied = arr.some(function (o) { return o !== e && o.pos === e.pos && o.played; });
      if (!e.played) { e.pos = null; e.tied = false; }
      // explain card-off winners
      if (useCard && e.played && i + 1 < arr.length && arr[i + 1].score === e.score && arr[i + 1].pos !== e.pos && e.done && arr[i + 1].done) {
        var segs = cardSegments(cfg);
        for (var k = 0; k < segs.length; k++) {
          if (segScore(cfg, e, segs[k]) !== segScore(cfg, arr[i + 1], segs[k])) { e.cardNote = 'Won card-off (' + (segs[k] === 1 ? 'last hole' : 'back ' + segs[k]) + ')'; break; }
        }
      }
    });
    return arr;
  }
  function posLabel(e) { return e.pos == null ? '\u2014' : (e.tied ? 'T' + e.pos : String(e.pos)); }
  function thruLabel(e, cfg) { return !e.played ? (e.team.start > 1 ? 'Starts ' + e.team.start : '\u2014') : (e.done ? 'F' : e.played); }

  // ---------- shared fragments ----------
  function header(cfg, extra) {
    var pill = cfg.status === 'live' ? '<span class="pws-pill pws-live"><i></i>Live</span>' : (cfg.status === 'final' ? '<span class="pws-pill pws-final">Final</span>' : '<span class="pws-pill">Not started</span>');
    var bits = [FORMAT_NAMES[cfg.format] + ((cfg.format === 'bestball' || cfg.format === 'shamble') ? ' (best ' + cfg.countBest + ')' : ''), cfg.scoring === 'net' ? 'Net' : 'Gross', cfg.course, cfg.date].filter(Boolean);
    return '<div class="pws-head"><div><div class="pws-title">' + esc(cfg.name) + '</div><div class="pws-meta">' + bits.map(esc).join(' \u00b7 ') + '</div></div>' + pill + (extra || '') + '</div>';
  }
  function tabs(cfg, active) {
    if (!cfg.flights || cfg.flights.length < 2) return '';
    var t = ['Overall'].concat(cfg.flights);
    return '<div class="pws-tabs" role="tablist">' + t.map(function (f) { return '<button role="tab" data-flight="' + esc(f) + '" class="' + (f === active ? 'on' : '') + '">' + esc(f) + '</button>'; }).join('') + '</div>';
  }
  function scoreCell(s, par) {
    if (!isNum(s)) return '<td></td>';
    var d = s - par, c = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'dbl' : '';
    return '<td><span class="pws-s ' + c + '">' + s + '</span></td>';
  }
  function scorecard(cfg, e, scores) {
    var H = cfg.holes, m = mult(cfg), halves = H === 18 ? [[1, 9, 'Out'], [10, 18, 'In']] : [[1, 9, 'Tot']];
    var rows = [];
    function sum(arr, a, b) { var s = 0, any = false; for (var h = a; h <= b; h++) if (isNum(arr[h - 1])) { s += arr[h - 1]; any = true; } return any ? s : ''; }
    var html = '<div class="pws-cardwrap">';
    halves.forEach(function (hf) {
      html += '<table class="pws-card"><thead><tr><th>Hole</th>';
      for (var h = hf[0]; h <= hf[1]; h++) html += '<th>' + h + '</th>';
      html += '<th>' + hf[2] + '</th></tr></thead><tbody><tr class="pws-par"><th>Par</th>';
      var ps = 0; for (h = hf[0]; h <= hf[1]; h++) { html += '<td>' + cfg.pars[h - 1] + '</td>'; ps += cfg.pars[h - 1]; }
      html += '<td>' + ps + '</td></tr>';
      if (cfg.format !== 'scramble' && cfg.format !== 'stroke' && e.raw) {
        e.team.players.forEach(function (p, i) {
          html += '<tr class="pws-pl"><th>' + esc(p.name.split(' ')[0]) + '</th>';
          var arr = []; for (h = 1; h <= H; h++) { var v = e.raw[h]; arr.push(Array.isArray(v) && isNum(v[i]) ? v[i] : null); }
          for (h = hf[0]; h <= hf[1]; h++) html += scoreCell(arr[h - 1], cfg.pars[h - 1]);
          html += '<td>' + sum(arr, hf[0], hf[1]) + '</td></tr>';
        });
      }
      html += '<tr class="pws-team"><th>' + (cfg.format === 'scramble' || cfg.format === 'stroke' ? 'Score' : 'Team') + '</th>';
      for (h = hf[0]; h <= hf[1]; h++) html += scoreCell(e.holes[h - 1], cfg.pars[h - 1] * m);
      html += '<td><b>' + sum(e.holes, hf[0], hf[1]) + '</b></td></tr></tbody></table>';
    });
    html += '<div class="pws-legend"><span class="pws-s eagle">3</span> eagle or better <span class="pws-s birdie">4</span> birdie <span class="pws-s bogey">6</span> bogey <span class="pws-s dbl">7</span> double+' + (cfg.scoring === 'net' && e.hcp ? ' \u00b7 Handicap ' + e.hcp : '') + '</div></div>';
    return html;
  }

  // ---------- leaderboard ----------
  function Leaderboard(el, id) {
    var state = { flight: 'Overall', open: {}, data: null, fetched: 0, err: '' };
    var tv = el.getAttribute('data-tv') === '1' || qs('tv') === '1', noHead = el.hasAttribute('data-nohead');
    if (tv) el.classList.add('pws-tv');
    function load() {
      return getEvent(id).then(function (d) { state.data = d; state.fetched = Date.now(); state.err = ''; draw(); })
        .catch(function (e) { state.err = e.message; draw(); });
    }
    function draw() {
      var d = state.data;
      if (!d) { el.innerHTML = '<div class="pws-box pws-msg">' + (state.err ? esc(state.err) : 'Loading leaderboard\u2026') + '</div>'; return; }
      var cfg = d.config, all = buildEntries(cfg, d.scores);
      var flight = state.flight;
      if (flight !== 'Overall' && cfg.flights.indexOf(flight) < 0) flight = state.flight = 'Overall';
      var list = rank(cfg, flight === 'Overall' ? all : all.filter(function (e) { return e.flight === flight; }), cfg.status === 'final' && cfg.tiebreak === 'card');
      var showFlight = cfg.flights.length > 1 && flight === 'Overall';
      var html = (noHead ? '' : header(cfg)) + tabs(cfg, flight);
      html += '<div class="pws-board"><table class="pws-lb"><thead><tr><th class="pws-c-pos">Pos</th><th class="pws-c-name">' + (cfg.format === 'stroke' ? 'Player' : 'Team') + '</th><th class="pws-c-par">To par</th><th class="pws-c-thru">Thru</th><th class="pws-c-tot">' + (cfg.scoring === 'net' ? 'Net' : 'Total') + '</th></tr></thead><tbody>';
      if (!list.length) html += '<tr><td colspan="5" class="pws-msg">No teams yet.</td></tr>';
      list.forEach(function (e) {
        var open = state.open[e.id];
        html += '<tr class="pws-row' + (open ? ' open' : '') + '" data-id="' + esc(e.id) + '" tabindex="0" aria-expanded="' + !!open + '"><td class="pws-c-pos">' + posLabel(e) + '</td><td class="pws-c-name"><b>' + esc(e.name) + '</b>' +
          (showFlight && e.flight ? '<em class="pws-flight">' + esc(e.flight) + '</em>' : '') + (e.sub ? '<small>' + esc(e.sub) + '</small>' : '') + (e.cardNote ? '<small class="pws-note">' + esc(e.cardNote) + '</small>' : '') +
          '</td><td class="pws-c-par ' + (e.played ? parClass(e.score) : '') + '">' + (e.played ? toPar(e.score) : '\u2014') + '</td><td class="pws-c-thru">' + thruLabel(e, cfg) + '</td><td class="pws-c-tot">' + (e.played ? e.total : '') + '</td></tr>';
        if (open) html += '<tr class="pws-detail"><td colspan="5">' + scorecard(cfg, e) + '</td></tr>';
      });
      html += '</tbody></table></div>';
      var tied = list.some(function (e) { return e.tied; });
      html += '<div class="pws-foot"><span>' + (state.err ? '<b class="pws-warn">Offline \u2014 showing last update.</b> ' : '') + (cfg.status === 'live' ? 'Updates automatically \u00b7 <span class="pws-ago">' + ago(state.fetched) + '</span>' : (cfg.status === 'final' ? 'Final results' : 'Scoring has not started')) + '</span>' +
        '<span>' + (tied ? (cfg.tiebreak === 'card' ? 'T = tied. Final ties are broken by card-off (back 9, 6, 3, 18).' : 'T = tied. Ties share the position.') + ' ' : '') + 'Tap a row for the scorecard.</span></div>';
      el.innerHTML = '<div class="pws">' + html + '</div>';
    }
    el.addEventListener('click', function (ev) {
      var tab = ev.target.closest('[data-flight]');
      if (tab) { state.flight = tab.getAttribute('data-flight'); draw(); return; }
      var row = ev.target.closest('.pws-row');
      if (row && !tv) { var k = row.getAttribute('data-id'); state.open[k] = !state.open[k]; draw(); }
    });
    el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.classList.contains('pws-row')) ev.target.click(); });
    load();
    setInterval(function () { if (!document.hidden) load(); else draw(); }, POLL_MS);
    setInterval(function () { var a = el.querySelector('.pws-ago'); if (a) a.textContent = ago(state.fetched); }, 5000);
    if (tv) setInterval(function () { // clubhouse TV: rotate through flights
      var c = state.data && state.data.config; if (!c || c.flights.length < 2) return;
      var t = ['Overall'].concat(c.flights); state.flight = t[(t.indexOf(state.flight) + 1) % t.length]; draw();
    }, 12000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  }

  // ---------- results ----------
  function Results(el, id) {
    getEvent(id).then(function (d) {
      var cfg = d.config, all = buildEntries(cfg, d.scores), useCard = cfg.tiebreak === 'card';
      var html = header(cfg);
      if (cfg.status !== 'final') html += '<div class="pws-banner">Results become official when the organizer closes scoring. These are current standings.</div>';
      var groups = cfg.flights.length > 1 ? cfg.flights : ['Overall'];
      html += '<div class="pws-podiums">';
      groups.forEach(function (f) {
        var list = rank(cfg, f === 'Overall' ? all : all.filter(function (e) { return e.flight === f; }), useCard).filter(function (e) { return e.played; });
        html += '<div class="pws-podium"><h3>' + esc(f === 'Overall' ? 'Final standings' : f) + '</h3><ol>';
        list.slice(0, 3).forEach(function (e) {
          html += '<li><span class="pws-medal m' + e.pos + '">' + posLabel(e) + '</span><div><b>' + esc(e.name) + '</b>' + (e.sub ? '<small>' + esc(e.sub) + '</small>' : '') + (e.cardNote ? '<small class="pws-note">' + esc(e.cardNote) + '</small>' : '') + '</div><span class="pws-big ' + parClass(e.score) + '">' + toPar(e.score) + '<small>' + e.total + (e.done ? '' : ' \u00b7 thru ' + e.played) + '</small></span></li>';
        });
        if (!list.length) html += '<li class="pws-msg">No scores yet.</li>';
        html += '</ol></div>';
      });
      html += '</div>';
      var contests = (cfg.contests || []).filter(function (c) { return c.name; });
      if (contests.length) {
        html += '<h3 class="pws-h3">Contests</h3><div class="pws-contests">' + contests.map(function (c) {
          return '<div><span>' + esc(c.name) + (c.hole ? ' \u00b7 Hole ' + c.hole : '') + '</span><b>' + (c.winner ? esc(c.winner) : '<i>To be announced</i>') + '</b>' + (c.detail ? '<small>' + esc(c.detail) + '</small>' : '') + '</div>';
        }).join('') + '</div>';
      }
      // hole stats
      var m = mult(cfg), stats = [];
      for (var h = 0; h < cfg.holes; h++) {
        var vals = all.map(function (e) { return e.holes[h]; }).filter(isNum);
        if (vals.length) stats.push({ h: h + 1, avg: vals.reduce(function (a, b) { return a + b; }, 0) / vals.length - cfg.pars[h] * m, n: vals.length, b: vals.filter(function (v) { return v < cfg.pars[h] * m; }).length });
      }
      if (stats.length) {
        var sorted = stats.slice().sort(function (a, b) { return b.avg - a.avg; });
        var birdies = stats.reduce(function (a, s) { return a + s.b; }, 0);
        html += '<h3 class="pws-h3">By the numbers</h3><div class="pws-stats">' +
          '<div><b>' + birdies + '</b><span>birdies or better</span></div>' +
          '<div><b>' + sorted[0].h + '</b><span>hardest hole (' + (sorted[0].avg >= 0 ? '+' : '') + sorted[0].avg.toFixed(2) + ')</span></div>' +
          '<div><b>' + sorted[sorted.length - 1].h + '</b><span>easiest hole (' + (sorted[sorted.length - 1].avg >= 0 ? '+' : '') + sorted[sorted.length - 1].avg.toFixed(2) + ')</span></div>' +
          '<div><b>' + all.filter(function (e) { return e.played; }).length + '</b><span>' + (cfg.format === 'stroke' ? 'players' : 'teams') + ' posted scores</span></div></div>';
      }
      html += '<h3 class="pws-h3">Full leaderboard</h3><div class="pws-lbhost"></div>';
      el.innerHTML = '<div class="pws">' + html + '</div>';
      var host = el.querySelector('.pws-lbhost');
      host.setAttribute('data-nohead', '1');
      Leaderboard(host, id);
    }).catch(function (e) { el.innerHTML = '<div class="pws"><div class="pws-box pws-msg">' + esc(e.message) + '</div></div>'; });
  }

  // ---------- score entry (phones) ----------
  function ScoreEntry(el, id) {
    var codeKey = id + ':code', qKey = id + ':queue';
    var S = { code: (qs('t') || store(codeKey) || '').toUpperCase(), team: null, card: {}, cfg: null, scores: null, hole: null, draft: null, msg: '', err: '', sending: false };
    function queue(v) { if (v === undefined) return store(qKey) || []; store(qKey, v); }
    function merged() {
      var c = JSON.parse(JSON.stringify(S.card || {}));
      queue().forEach(function (q) { if (q.value === null) delete c[q.hole]; else c[q.hole] = q.value; });
      return c;
    }
    function order() { var o = [], s = S.team.start || 1; for (var i = 0; i < S.cfg.holes; i++) o.push(((s - 1 + i) % S.cfg.holes) + 1); return o; }
    function nextHole(card) { var o = order(); for (var i = 0; i < o.length; i++) if (card[o[i]] == null) return o[i]; return o[o.length - 1]; }
    function nPlayers() { return Math.max(1, S.team.players.length); }
    function defaultDraft(h, card) {
      var par = S.cfg.pars[h - 1], v = card[h];
      if (S.cfg.format === 'scramble') return isNum(v) ? v : par;
      var a = []; for (var i = 0; i < nPlayers(); i++) a.push(Array.isArray(v) ? (v[i] === undefined ? par : v[i]) : par);
      return a;
    }
    function login(code) {
      S.err = ''; S.code = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
      draw('Checking code\u2026');
      return Promise.all([api('/api/score', { e: id, code: S.code, action: 'auth' }), getEvent(id)]).then(function (r) {
        S.team = r[0].team; S.card = r[0].card || {}; S.cfg = r[1].config; S.scores = r[1].scores; store(codeKey, S.code);
        var c = merged(); S.hole = nextHole(c); S.draft = defaultDraft(S.hole, c); draw(); flush();
      }).catch(function (e) {
        if (!e.status && store(id + ':cache')) { // offline, restore last session
          var c = store(id + ':cache'); S.team = c.team; S.cfg = c.cfg; S.card = c.card; S.scores = c.scores || {}; var m = merged(); S.hole = nextHole(m); S.draft = defaultDraft(S.hole, m); S.err = 'No signal. Scores will save on this phone and send automatically.'; draw(); return;
        }
        S.team = null; if (e.status === 403) store(codeKey, ''); S.err = e.message; draw();
      });
    }
    function cache() { store(id + ':cache', { team: S.team, cfg: S.cfg, card: S.card, scores: S.scores }); }
    function flush() {
      var q = queue();
      if (!q.length || S.sending) return;
      S.sending = true;
      var item = q[0];
      api('/api/score', { e: id, code: S.code, hole: item.hole, value: item.value }).then(function (r) {
        S.card = r.card || S.card; S.sending = false;
        var rest = queue().filter(function (x) { return x.ts !== item.ts; }); queue(rest);
        S.err = ''; cache(); refreshBoard(); draw(); flush();
      }).catch(function (e) {
        S.sending = false;
        if (e.status && e.status < 500) { queue(queue().filter(function (x) { return x.ts !== item.ts; })); S.err = e.message; draw(); flush(); }
        else { S.err = 'No signal right now. ' + q.length + ' score' + (q.length > 1 ? 's are' : ' is') + ' saved on this phone and will send automatically.'; draw(); }
      });
    }
    function refreshBoard() { getEvent(id).then(function (d) { S.scores = d.scores; S.cfg = d.config; cache(); draw(); }).catch(function () {}); }
    function save() {
      var v = S.draft;
      if (Array.isArray(v) && v.every(function (x) { return x == null; })) v = null;
      var q = queue().filter(function (x) { return x.hole !== S.hole; });
      q.push({ hole: S.hole, value: v, ts: Date.now() + Math.random() }); queue(q);
      var saved = S.hole, c = merged();
      S.msg = 'Hole ' + saved + ' saved.';
      S.hole = nextHole(c); if (c[S.hole] != null) S.hole = saved; S.draft = defaultDraft(S.hole, c);
      draw(); flush();
      setTimeout(function () { S.msg = ''; draw(); }, 2500);
    }
    function standing() {
      if (!S.scores) return null;
      var scores = JSON.parse(JSON.stringify(S.scores)); scores[S.team.id] = merged();
      var list = rank(S.cfg, buildEntries(S.cfg, scores), false);
      return list.filter(function (e) { return e.team.id === S.team.id; });
    }
    function stepper(label, val, idx, par) {
      return '<div class="pws-step"><span class="pws-step-l">' + esc(label) + '</span><div class="pws-step-c"><button type="button" data-step="-1" data-i="' + idx + '" aria-label="Minus one">\u2212</button><output class="' + (val == null ? '' : parClass(val - par)) + '">' + (val == null ? '\u2013' : val) + '</output><button type="button" data-step="1" data-i="' + idx + '" aria-label="Plus one">+</button></div></div>';
    }
    function draw(loading) {
      var html;
      if (!S.team) {
        html = '<div class="pws-box pws-login"><div class="pws-title">Enter scores</div><p>Type the team code from your cart card.</p>' +
          '<form data-login><input name="code" autocomplete="off" autocapitalize="characters" inputmode="text" maxlength="8" placeholder="e.g. K7Q2M" value="' + esc(S.code) + '" required><button class="pws-btn" type="submit">' + (loading ? esc(loading) : 'Start scoring') + '</button></form>' +
          (S.err ? '<div class="pws-err">' + esc(S.err) + '</div>' : '') + '</div>';
        el.innerHTML = '<div class="pws pws-entry">' + html + '</div>'; return;
      }
      var cfg = S.cfg, card = merged(), par = cfg.pars[S.hole - 1], m = mult(cfg), q = queue();
      var st = standing() || [];
      html = '<div class="pws-teambar"><div><b>' + esc(S.team.name) + '</b><small>' + esc(FORMAT_NAMES[cfg.format]) + (S.team.flight ? ' \u00b7 ' + esc(S.team.flight) : '') + '</small></div><button type="button" class="pws-link" data-logout>Switch team</button></div>';
      if (cfg.status !== 'live') html += '<div class="pws-banner">' + (cfg.status === 'final' ? 'Scoring is closed. See the final results.' : 'Scoring opens when the organizer starts the round. You can look around, but scores will not save yet.') + '</div>';
      html += '<div class="pws-holes" role="tablist">' + order().map(function (h) { return '<button type="button" data-hole="' + h + '" class="' + (h === S.hole ? 'on ' : '') + (card[h] != null ? 'done' : '') + '">' + h + '</button>'; }).join('') + '</div>';
      var y = cfg.yards && cfg.yards[S.hole - 1];
      html += '<div class="pws-holecard"><div class="pws-holehead"><span>Hole</span><b>' + S.hole + '</b><span>Par ' + par + (y ? ' \u00b7 ' + y + ' yds' : '') + '</span></div>';
      if (cfg.format === 'scramble') html += stepper('Team score', S.draft, 0, par);
      else S.team.players.forEach(function (p, i) { html += stepper(p.name, S.draft[i], i, par); });
      if (cfg.format === 'bestball' || cfg.format === 'shamble') {
        var b = bestN(S.draft, cfg.countBest);
        html += '<div class="pws-counts">Team counts best ' + cfg.countBest + ': <b>' + (b == null ? '\u2013' : b) + '</b> (par ' + par * m + ')</div>';
      }
      if (cfg.format !== 'scramble') html += '<p class="pws-hint">Picked up? Tap minus until it shows \u2013.</p>';
      html += '<button type="button" class="pws-btn pws-save" data-save' + (cfg.status !== 'live' ? ' disabled' : '') + '>' + (card[S.hole] != null ? 'Update' : 'Save') + ' hole ' + S.hole + '</button>';
      html += (S.msg ? '<div class="pws-ok">' + esc(S.msg) + '</div>' : '') + (S.err ? '<div class="pws-err">' + esc(S.err) + '</div>' : '') + (q.length && !S.err ? '<div class="pws-pending">Sending ' + q.length + '\u2026</div>' : '') + '</div>';
      if (st.length) {
        html += '<div class="pws-mystats">' + st.map(function (e) {
          return '<div><small>' + esc(cfg.format === 'stroke' ? e.name : 'Your team') + '</small><b class="' + (e.played ? parClass(e.score) : '') + '">' + (e.played ? toPar(e.score) : 'E') + '</b><span>' + (e.pos ? (e.tied ? 'T' : '') + ordinal(e.pos) : '\u2014') + ' \u00b7 thru ' + (e.done ? '18' : e.played) + '</span></div>';
        }).join('') + '</div>';
      }
      html += '<div class="pws-entrylinks"><a href="' + esc(el.getAttribute('data-board') || pageUrl('leaderboard', id)) + '">View full leaderboard \u2192</a></div>';
      el.innerHTML = '<div class="pws pws-entry">' + html + '</div>';
    }
    function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
    el.addEventListener('submit', function (ev) { if (ev.target.hasAttribute('data-login')) { ev.preventDefault(); login(ev.target.code.value); } });
    el.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-hole')) { S.hole = +t.getAttribute('data-hole'); S.draft = defaultDraft(S.hole, merged()); S.msg = ''; draw(); }
      else if (t.hasAttribute('data-step')) {
        var d = +t.getAttribute('data-step'), i = +t.getAttribute('data-i'), par = S.cfg.pars[S.hole - 1];
        var cur = S.cfg.format === 'scramble' ? S.draft : S.draft[i], nv;
        if (cur == null) nv = d > 0 ? par : null;
        else { nv = cur + d; if (nv < 1) nv = S.cfg.format === 'scramble' ? 1 : null; if (nv > 15) nv = 15; }
        if (S.cfg.format === 'scramble') S.draft = nv; else S.draft[i] = nv;
        draw();
      } else if (t.hasAttribute('data-save')) save();
      else if (t.hasAttribute('data-logout')) { S.team = null; S.code = ''; store(codeKey, ''); draw(); }
    });
    window.addEventListener('online', flush);
    setInterval(function () { flush(); }, 10000);
    setInterval(function () { if (S.team && !document.hidden) refreshBoard(); }, 30000);
    if (S.code) login(S.code); else draw();
  }

  // ---------- boot ----------
  function mount(el) {
    if (el.__pws) return; el.__pws = true;
    var view = el.getAttribute('data-pw-scoring'), id = (el.getAttribute('data-event') || qs('e') || '').toLowerCase();
    var sw = el.getAttribute('data-switch');
    if (sw) { // demo format switcher
      var opts = sw.split(',').map(function (x) { var p = x.split(':'); return { id: p[0].trim(), label: (p[1] || p[0]).trim() }; });
      var cur = qs('format') && opts.filter(function (o) { return o.label.toLowerCase().replace(/\s+/g, '') === qs('format'); })[0];
      id = (cur || opts[0]).id;
      var bar = document.createElement('div'); bar.className = 'pws pws-switch';
      bar.innerHTML = '<span>Try a format:</span>' + opts.map(function (o) { return '<button type="button" data-id="' + esc(o.id) + '" class="' + (o.id === id ? 'on' : '') + '">' + esc(o.label) + '</button>'; }).join('');
      el.parentNode.insertBefore(bar, el);
      bar.addEventListener('click', function (ev) {
        var b = ev.target.closest('button'); if (!b) return;
        var n = document.createElement('div'); ['data-pw-scoring', 'data-tv', 'data-board'].forEach(function (a) { if (el.hasAttribute(a)) n.setAttribute(a, el.getAttribute(a)); });
        n.setAttribute('data-event', b.getAttribute('data-id')); n.className = el.className;
        el.parentNode.replaceChild(n, el); el = n;
        [].forEach.call(bar.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
        n.__pws = true; start(view, n, b.getAttribute('data-id'));
      });
    }
    if (!id && view !== 'admin') { el.innerHTML = '<div class="pws"><div class="pws-box pws-msg">No event selected.</div></div>'; return; }
    start(view, el, id);
  }
  function start(view, el, id) {
    if (view === 'leaderboard') Leaderboard(el, id);
    else if (view === 'results') Results(el, id);
    else if (view === 'score') ScoreEntry(el, id);
    else if (view === 'admin' && window.PWScoringAdmin) window.PWScoringAdmin(el, id);
  }
  window.PWScoring = { api: api, getEvent: getEvent, buildEntries: buildEntries, rank: rank, toPar: toPar, esc: esc, pageUrl: pageUrl, FORMAT_NAMES: FORMAT_NAMES, API: API, BASE: BASE, mount: mount, scorecard: scorecard };
  function boot() { [].forEach.call(document.querySelectorAll('[data-pw-scoring]'), mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
