/*! PalmWeb Live Scoring — organizer admin. Requires pw-scoring.js (load this file first). */
(function () {
  'use strict';
  var P;
  function esc(s) { return P.esc(s); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('pwsa:' + k)); localStorage.setItem('pwsa:' + k, JSON.stringify(v)); } catch (e) { return null; } }
  var DEFAULT_PARS = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5];

  function parsePlayers(s) {
    return String(s || '').split(',').map(function (x) {
      x = x.trim(); if (!x) return null;
      var m = x.match(/^(.*?)\s*\((-?\d+(?:\.\d+)?)\)\s*$/);
      return m ? { name: m[1].trim(), hcp: parseFloat(m[2]) } : { name: x, hcp: 0 };
    }).filter(Boolean);
  }
  function playersText(ps, withHcp) { return (ps || []).map(function (p) { return p.name + (withHcp && p.hcp ? ' (' + p.hcp + ')' : ''); }).join(', '); }

  window.PWScoringAdmin = function (el, initialId) {
    P = window.PWScoring;
    var S = { id: initialId || store('id') || '', key: store('key') || '', cfg: null, scores: {}, master: false, events: null, msg: '', err: '', tab: 'setup', fixTeam: null, dirty: false };
    var u = new URL(location.href);
    if (u.searchParams.get('k')) { S.key = u.searchParams.get('k'); u.searchParams.delete('k'); history.replaceState(null, '', u.pathname + u.search); }

    function call(action, extra) {
      var d = { action: action, e: S.id, key: S.key }; for (var k in extra) d[k] = extra[k];
      return P.api('/api/admin', d);
    }
    function flash(msg, err) { S.msg = err ? '' : msg; S.err = err ? msg : ''; draw(); if (!err) setTimeout(function () { if (S.msg === msg) { S.msg = ''; draw(); } }, 3000); }
    function login() {
      store('key', S.key);
      if (!S.id) {
        return call('list').then(function (r) { S.master = true; S.events = r.events; S.cfg = null; flash(''); }).catch(function (e) { flash(e.message, true); });
      }
      return call('get').then(function (r) { S.cfg = r.config; S.scores = r.scores || {}; S.master = r.master; store('id', S.id); S.dirty = false; flash(''); })
        .catch(function (e) { S.cfg = null; flash(e.message, true); });
    }

    function readForm() {
      var f = el.querySelector('form[data-setup]'); if (!f || !S.cfg) return;
      var c = S.cfg, g = function (n) { return f.elements[n] ? f.elements[n].value : ''; };
      c.name = g('name'); c.date = g('date'); c.course = g('course'); c.note = g('note');
      c.format = g('format'); c.countBest = parseInt(g('countBest'), 10) || 1; c.scoring = g('scoring'); c.tiebreak = g('tiebreak');
      var holes = parseInt(g('holes'), 10) === 9 ? 9 : 18;
      c.pars = []; c.yards = [];
      for (var i = 0; i < holes; i++) { c.pars.push(parseInt(g('par' + i), 10) || 4); c.yards.push(parseInt(g('yd' + i), 10) || null); }
      c.holes = holes;
      c.flights = g('flights').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      var rows = f.querySelectorAll('[data-team-row]');
      c.teams = [].map.call(rows, function (r) {
        var q = function (n) { return r.querySelector('[name="' + n + '"]').value; };
        return { id: r.getAttribute('data-team-row'), code: r.getAttribute('data-code'), name: q('tname'), flight: q('tflight'), players: parsePlayers(q('tplayers')), hcp: parseFloat(q('thcp')) || 0, start: parseInt(q('tstart'), 10) || 1 };
      });
      c.contests = [].map.call(f.querySelectorAll('[data-contest-row]'), function (r) {
        var q = function (n) { return r.querySelector('[name="' + n + '"]').value; };
        return { name: q('cname'), hole: parseInt(q('chole'), 10) || null, winner: q('cwinner'), detail: q('cdetail') };
      });
    }
    function save() {
      readForm();
      return call('update', { config: S.cfg }).then(function (r) { S.cfg = r.config; S.dirty = false; flash('Saved.'); }).catch(function (e) { flash(e.message, true); });
    }

    function sel(name, opts, val) { return '<select name="' + name + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }

    function drawLogin() {
      return '<div class="pws-box pws-login"><div class="pws-title">Live scoring admin</div><p>Organizers: use the event ID and key PalmWeb sent you. PalmWeb: leave the event blank and use the master key to see every event.</p>' +
        '<form data-login><label>Event ID<input name="id" value="' + esc(S.id) + '" placeholder="e.g. smile-mass-2027" autocomplete="off"></label><label>Key<input name="key" type="password" value="' + esc(S.key) + '" required></label><button class="pws-btn">Sign in</button></form>' +
        (S.err ? '<div class="pws-err">' + esc(S.err) + '</div>' : '') + '</div>';
    }
    function drawEvents() {
      var h = '<div class="pws-head"><div><div class="pws-title">All scoring events</div><div class="pws-meta">Signed in with the master key</div></div><button class="pws-link" data-signout>Sign out</button></div>';
      h += '<form class="pws-box pws-new" data-create><b>New event</b><label>Outing name<input name="name" required placeholder="2027 SMILE Mass Golf Classic"></label><label>Event ID (in links)<input name="id" placeholder="smile-mass-2027"></label>' +
        '<label>Format' + sel('format', [['scramble', 'Scramble'], ['bestball', 'Best ball'], ['shamble', 'Shamble'], ['stroke', 'Stroke play']], 'scramble') + '</label><button class="pws-btn">Create event</button></form>';
      h += '<table class="pws-lb pws-evlist"><thead><tr><th>Event</th><th>Status</th><th>Updated</th></tr></thead><tbody>' + (S.events || []).map(function (e) {
        return '<tr><td><button class="pws-link" data-open="' + esc(e.id) + '"><b>' + esc(e.name) + '</b></button><small>' + esc(e.id) + (e.date ? ' \u00b7 ' + esc(e.date) : '') + '</small></td><td>' + esc(e.status) + '</td><td>' + esc(String(e.updated_at).slice(0, 10)) + '</td></tr>';
      }).join('') + '</tbody></table>';
      return h;
    }
    function drawSetup() {
      var c = S.cfg, h = '<form data-setup class="pws-form">';
      h += '<fieldset><legend>Event</legend><div class="pws-grid2"><label>Outing name<input name="name" value="' + esc(c.name) + '"></label><label>Date<input name="date" value="' + esc(c.date) + '" placeholder="Friday, June 11, 2027"></label>' +
        '<label>Course<input name="course" value="' + esc(c.course) + '"></label><label>Note on leaderboard (optional)<input name="note" value="' + esc(c.note) + '"></label></div></fieldset>';
      h += '<fieldset><legend>Format</legend><div class="pws-grid4"><label>Format' + sel('format', [['scramble', 'Scramble'], ['bestball', 'Best ball'], ['shamble', 'Shamble'], ['stroke', 'Stroke play']], c.format) + '</label>' +
        '<label>Balls counted per hole' + sel('countBest', [[1, 'Best 1'], [2, 'Best 2'], [3, 'Best 3'], [4, 'All 4']], c.countBest) + '<small>Best ball and shamble only</small></label>' +
        '<label>Scoring' + sel('scoring', [['gross', 'Gross'], ['net', 'Net (uses handicaps)']], c.scoring) + '</label>' +
        '<label>Ties for final places' + sel('tiebreak', [['card', 'Card-off (back 9, 6, 3, 18)'], ['share', 'Share the place']], c.tiebreak) + '</label></div></fieldset>';
      h += '<fieldset><legend>Course</legend><label class="pws-inline">Holes ' + sel('holes', [[18, '18 holes'], [9, '9 holes']], c.holes) + '</label><div class="pws-pars"><span>Hole</span><span>Par</span><span>Yards</span>';
      for (var i = 0; i < c.holes; i++) h += '<i>' + (i + 1) + '</i><input name="par' + i + '" inputmode="numeric" value="' + (c.pars[i] || 4) + '"><input name="yd' + i + '" inputmode="numeric" value="' + (c.yards && c.yards[i] ? c.yards[i] : '') + '">';
      h += '</div><small>Par total: ' + c.pars.slice(0, c.holes).reduce(function (a, b) { return a + b; }, 0) + '</small></fieldset>';
      h += '<fieldset><legend>Flights</legend><label>Flight names, separated by commas (leave blank for one field)<input name="flights" value="' + esc(c.flights.join(', ')) + '" placeholder="Championship, A Flight, B Flight"></label></fieldset>';
      var fl = [['', '\u2014']].concat(c.flights.map(function (f) { return [f, f]; }));
      h += '<fieldset><legend>Teams (' + c.teams.length + ')</legend><p class="pws-hint">Players are comma separated. For net events add handicaps in brackets: <code>Mike Sullivan (12), Dave Ricci (18)</code>. Start hole is for shotgun starts. Codes are created automatically when you save.</p>' +
        '<div class="pws-teams"><div class="pws-trow pws-thead"><span>Team</span><span>Flight</span><span>Players</span><span>Team hcp</span><span>Start</span><span>Code</span><span></span></div>';
      c.teams.forEach(function (t) {
        h += '<div class="pws-trow" data-team-row="' + esc(t.id) + '" data-code="' + esc(t.code || '') + '"><input name="tname" value="' + esc(t.name) + '" aria-label="Team name">' + sel('tflight', fl, t.flight) + '<input name="tplayers" value="' + esc(playersText(t.players, true)) + '" aria-label="Players">' +
          '<input name="thcp" inputmode="decimal" value="' + (t.hcp || '') + '" aria-label="Team handicap"><input name="tstart" inputmode="numeric" value="' + (t.start || 1) + '" aria-label="Start hole"><code>' + esc(t.code || 'new') + '</code><button type="button" class="pws-x" data-del-team="' + esc(t.id) + '" aria-label="Remove team">\u00d7</button></div>';
      });
      h += '</div><div class="pws-row-actions"><button type="button" class="pws-btn pws-btn-line" data-add-team>Add team</button></div>' +
        '<details class="pws-bulk"><summary>Paste a list of teams</summary><p class="pws-hint">One team per line: <code>Team name | Flight | Player 1, Player 2, Player 3 | Start hole</code></p><textarea name="bulk" rows="6"></textarea><button type="button" class="pws-btn pws-btn-line" data-bulk>Add these teams</button></details></fieldset>';
      h += '<fieldset><legend>Contests</legend><div class="pws-teams">';
      (c.contests || []).forEach(function (x, i) {
        h += '<div class="pws-trow pws-crow" data-contest-row><input name="cname" value="' + esc(x.name) + '" placeholder="Closest to the pin"><input name="chole" inputmode="numeric" value="' + (x.hole || '') + '" placeholder="Hole"><input name="cwinner" value="' + esc(x.winner) + '" placeholder="Winner"><input name="cdetail" value="' + esc(x.detail) + '" placeholder="Detail (4 ft 2 in)"><button type="button" class="pws-x" data-del-contest="' + i + '">\u00d7</button></div>';
      });
      h += '</div><div class="pws-row-actions"><button type="button" class="pws-btn pws-btn-line" data-add-contest>Add contest</button></div></fieldset>';
      h += '<div class="pws-savebar"><button class="pws-btn" data-save>Save changes</button>' + (S.msg ? '<span class="pws-ok">' + esc(S.msg) + '</span>' : '') + (S.err ? '<span class="pws-err">' + esc(S.err) + '</span>' : '') + '</div></form>';
      return h;
    }
    function drawRound() {
      var c = S.cfg, id = S.id, h = '';
      var st = [['setup', 'Not started', 'Teams can sign in but not save scores.'], ['live', 'Live', 'Teams enter scores; leaderboard updates.'], ['final', 'Final', 'Scoring locked; results page is official.']];
      h += '<div class="pws-status">' + st.map(function (s) { return '<button type="button" data-status="' + s[0] + '" class="' + (c.status === s[0] ? 'on' : '') + '"><b>' + s[1] + '</b><small>' + s[2] + '</small></button>'; }).join('') + '</div>';
      var board = P.pageUrl('leaderboard', id), res = P.pageUrl('results', id), score = P.pageUrl('score', id);
      h += '<div class="pws-box"><b>Links</b><ul class="pws-links"><li>Leaderboard: <a href="' + esc(board) + '" target="_blank">' + esc(board) + '</a></li><li>Clubhouse TV: <a href="' + esc(board + '&tv=1') + '" target="_blank">' + esc(board + '&tv=1') + '</a></li><li>Results: <a href="' + esc(res) + '" target="_blank">' + esc(res) + '</a></li><li>Score entry: <a href="' + esc(score) + '" target="_blank">' + esc(score) + '</a> (each team card has its own QR code)</li></ul>' +
        '<button type="button" class="pws-btn" data-print>Print team cards with QR codes</button></div>';
      var snip = '<link rel="stylesheet" href="' + P.BASE + 'pw-scoring.css">\n<div data-pw-scoring="leaderboard" data-event="' + id + '"></div>\n<script src="' + P.BASE + 'pw-scoring.js" defer></' + 'script>';
      h += '<div class="pws-box"><b>Add the leaderboard to the outing website</b><p class="pws-hint">Paste this where the leaderboard should appear. Swap <code>leaderboard</code> for <code>results</code> or <code>score</code> for the other pages.</p><textarea readonly rows="4" onclick="this.select()">' + esc(snip) + '</textarea></div>';
      // score fixes
      h += '<div class="pws-box"><b>Fix a score</b><p class="pws-hint">Pick a team, change any hole, and it saves right away.</p>' + sel('fixTeam', [['', 'Choose a team\u2026']].concat(c.teams.map(function (t) { return [t.id, t.name]; })), S.fixTeam || '');
      var t = S.fixTeam && c.teams.filter(function (x) { return x.id === S.fixTeam; })[0];
      if (t) {
        var card = S.scores[t.id] || {}, rows = c.format === 'scramble' ? [t.name] : t.players.map(function (p) { return p.name; });
        h += '<div class="pws-cardwrap"><table class="pws-card pws-fix"><thead><tr><th></th>';
        for (var i = 1; i <= c.holes; i++) h += '<th>' + i + '</th>';
        h += '</tr></thead><tbody><tr class="pws-par"><th>Par</th>'; for (i = 1; i <= c.holes; i++) h += '<td>' + c.pars[i - 1] + '</td>'; h += '</tr>';
        rows.forEach(function (name, r) {
          h += '<tr><th>' + esc(name) + '</th>';
          for (var i = 1; i <= c.holes; i++) { var v = card[i], val = c.format === 'scramble' ? v : (Array.isArray(v) ? v[r] : null); h += '<td><input data-fix="' + i + '" data-r="' + r + '" inputmode="numeric" value="' + (val == null ? '' : val) + '"></td>'; }
          h += '</tr>';
        });
        h += '</tbody></table></div>';
      }
      h += '</div>';
      h += '<div class="pws-box pws-danger"><b>Start over</b><p class="pws-hint">Clears every score for this event (use after a practice run). Teams and setup stay.</p><button type="button" class="pws-btn pws-btn-line" data-clear>Clear all scores</button>' + (S.master && /^demo-/.test(id) ? ' <button type="button" class="pws-btn pws-btn-line" data-resetdemo>Reset demo</button>' : '') + '</div>';
      return h + (S.msg ? '<div class="pws-ok">' + esc(S.msg) + '</div>' : '') + (S.err ? '<div class="pws-err">' + esc(S.err) + '</div>' : '');
    }
    function draw() {
      var h;
      if (!S.cfg && !S.events) h = drawLogin();
      else if (!S.cfg) h = drawEvents() + (S.err ? '<div class="pws-err">' + esc(S.err) + '</div>' : '');
      else {
        h = '<div class="pws-head"><div><div class="pws-title">' + esc(S.cfg.name) + '</div><div class="pws-meta">Event ID: ' + esc(S.id) + (S.master ? ' \u00b7 Organizer key: <code>' + esc(S.cfg.organizerKey) + '</code>' : '') + '</div></div>' +
          '<div>' + (S.master ? '<button class="pws-link" data-allevents>All events</button> ' : '') + '<button class="pws-link" data-signout>Sign out</button></div></div>';
        h += '<div class="pws-tabs">' + [['setup', 'Setup & teams'], ['round', 'Run the round']].map(function (t) { return '<button data-tab="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>';
        h += S.tab === 'setup' ? drawSetup() : drawRound();
      }
      el.innerHTML = '<div class="pws pws-admin">' + h + '</div>';
    }
    function printCards() {
      var c = S.cfg, w = window.open('', '_blank');
      if (!w) return flash('Allow pop-ups to print team cards.', true);
      var cards = c.teams.map(function (t) {
        var url = P.pageUrl('score', S.id, '&t=' + t.code), qr = '';
        if (window.qrcode) { var q = window.qrcode(0, 'M'); q.addData(url); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
        return '<div class="card"><div class="ev">' + esc(c.name) + '</div><h2>' + esc(t.name) + '</h2><div class="pl">' + esc(playersText(t.players)) + '</div><div class="qr">' + qr + '</div><p>Scan to enter your scores<br>or go to <b>palmweb.net/golf/scoring/score/?e=' + esc(S.id) + '</b></p><div class="code">Team code <b>' + esc(t.code) + '</b></div>' + (t.start > 1 ? '<div class="st">Start on hole ' + t.start + '</div>' : '') + '</div>';
      }).join('');
      w.document.write('<!doctype html><title>Team cards \u2013 ' + esc(c.name) + '</title><style>body{font-family:-apple-system,Segoe UI,sans-serif;margin:0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:0}.card{border:1px dashed #999;padding:22px;text-align:center;page-break-inside:avoid;height:4.9in;box-sizing:border-box}.ev{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#555}h2{margin:6px 0 2px;font-size:22px}.pl{font-size:12px;color:#444;min-height:16px}.qr{width:1.9in;height:1.9in;margin:12px auto}.qr svg{width:100%;height:100%}p{font-size:12px;margin:6px 0}.code{font-size:15px;margin-top:6px}.code b{font-family:monospace;font-size:22px;letter-spacing:.12em}.st{font-weight:700;margin-top:6px}@page{margin:.4in}</style><div class="grid">' + cards + '</div><script>setTimeout(function(){print()},400)<\/script>');
      w.document.close();
    }

    el.addEventListener('submit', function (ev) {
      ev.preventDefault(); var f = ev.target;
      if (f.hasAttribute('data-login')) { S.id = f.id.value.trim().toLowerCase(); S.key = f.key.value.trim(); S.events = null; login(); }
      else if (f.hasAttribute('data-create')) {
        var cfg = { name: f.name.value, format: f.format.value, pars: DEFAULT_PARS, holes: 18, teams: [], flights: [], contests: [{ name: 'Closest to the Pin' }, { name: 'Longest Drive' }], status: 'setup' };
        P.api('/api/admin', { action: 'create', key: S.key, e: f.id.value || f.name.value, config: cfg }).then(function (r) { S.id = r.id; S.cfg = r.config; S.scores = {}; S.master = true; store('id', S.id); S.tab = 'setup'; flash('Event created. Add teams below.'); }).catch(function (e) { flash(e.message, true); });
      } else if (f.hasAttribute('data-setup')) save();
    });
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-tab')) { if (S.tab === 'setup') readForm(); S.tab = b.getAttribute('data-tab'); S.msg = S.err = ''; draw(); }
      else if (b.hasAttribute('data-signout')) { S.cfg = null; S.events = null; S.key = ''; S.id = ''; store('key', ''); store('id', ''); draw(); }
      else if (b.hasAttribute('data-allevents')) { S.id = ''; S.cfg = null; login(); }
      else if (b.hasAttribute('data-open')) { S.id = b.getAttribute('data-open'); login(); }
      else if (b.hasAttribute('data-add-team')) { readForm(); S.cfg.teams.push({ id: 't' + Date.now().toString(36), name: 'Team ' + (S.cfg.teams.length + 1), flight: S.cfg.flights[0] || '', players: [], hcp: 0, start: 1 }); draw(); }
      else if (b.hasAttribute('data-del-team')) { readForm(); var tid = b.getAttribute('data-del-team'); S.cfg.teams = S.cfg.teams.filter(function (t) { return t.id !== tid; }); draw(); }
      else if (b.hasAttribute('data-add-contest')) { readForm(); S.cfg.contests.push({ name: '', hole: null, winner: '', detail: '' }); draw(); }
      else if (b.hasAttribute('data-del-contest')) { readForm(); S.cfg.contests.splice(+b.getAttribute('data-del-contest'), 1); draw(); }
      else if (b.hasAttribute('data-bulk')) {
        var txt = el.querySelector('[name="bulk"]').value; readForm();
        txt.split(/\n/).forEach(function (line, i) {
          var p = line.split('|').map(function (x) { return x.trim(); }); if (!p[0]) return;
          S.cfg.teams.push({ id: 't' + Date.now().toString(36) + i, name: p[0], flight: p[1] || S.cfg.flights[0] || '', players: parsePlayers(p[2]), hcp: 0, start: parseInt(p[3], 10) || 1 });
        });
        draw();
      }
      else if (b.hasAttribute('data-status')) { var s = b.getAttribute('data-status'); call('status', { status: s }).then(function (r) { S.cfg = r.config; flash(s === 'live' ? 'Scoring is open.' : s === 'final' ? 'Scoring closed. Results are official.' : 'Set to not started.'); }).catch(function (e) { flash(e.message, true); }); }
      else if (b.hasAttribute('data-print')) printCards();
      else if (b.hasAttribute('data-clear')) { if (confirm('Clear every score for ' + S.cfg.name + '?')) call('clearScores').then(function (r) { S.scores = {}; flash('All scores cleared.'); }).catch(function (e) { flash(e.message, true); }); }
      else if (b.hasAttribute('data-resetdemo')) call('resetDemo').then(function (r) { S.cfg = r.config; S.scores = r.scores; flash('Demo reset.'); }).catch(function (e) { flash(e.message, true); });
    });
    el.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.name === 'fixTeam') { S.fixTeam = t.value; setTimeout(draw, 0); return; }
      if (t.hasAttribute('data-fix')) {
        var hole = +t.getAttribute('data-fix'), c = S.cfg, team = c.teams.filter(function (x) { return x.id === S.fixTeam; })[0], val;
        if (c.format === 'scramble') val = t.value === '' ? null : parseInt(t.value, 10);
        else { val = [].map.call(el.querySelectorAll('[data-fix="' + hole + '"]'), function (i) { return i.value === '' ? null : parseInt(i.value, 10); }); }
        call('setScore', { team: team.id, hole: hole, value: val }).then(function (r) { S.scores[team.id] = r.card; t.classList.add('pws-saved'); }).catch(function (e) { flash(e.message, true); });
      }
      if (t.name === 'format' || t.name === 'holes' || t.name === 'flights') { readForm(); setTimeout(draw, 0); }
    });
    if (S.key && (S.id || S.key)) login(); else draw();
  };
})();
