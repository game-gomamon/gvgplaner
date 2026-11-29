/* =========================================================
   defence.js — the Defence Team and Opponent Team tabs.

   One engine, two boards. Each reads its own workbook once, on the
   first visit to its tab, and answers one question: which
   three-Animus defence teams win most?

     Defence Team   ->  data/def_stat.xlsx       (DEF_Win) -> window.EtheriaDefence
     Opponent Team  ->  data/opponent_team.xlsx  (Def_Win) -> window.EtheriaOpponent

   Both workbooks share the same layout: an "Animus" sheet plus one
   W-numbered sheet per week with Animus_A / Animus_B / Animus_C and
   a win column. The opponent workbook adds an "Opponent_Team" sheet
   naming who was faced each week, which retitles the tab to
   "Strongest defence teams of <Team_name>". Everything that differs
   between the two tabs is in the BOARDS table at the bottom of this file.

   Nothing here touches the statistics half of the site. If
   master.xlsx and the weekly files are missing, this tab still works,
   exactly as the planner does.
   ========================================================= */

(function (global) {
  'use strict';

  var CFG = global.APP_CONFIG || {};

  function createBoard(opts) {

  /* This board's settings. Portrait settings fall back to the defence
     block, so both tabs share one assets/animus/ folder. bustCache falls
     back to the site-wide setting (see bust() below). */
  var BASE = CFG.defence || {};
  var OWN = CFG[opts.configKey] || {};
  var DCFG = {};
  ['animusSheet', 'weekSheetPattern', 'profileDir', 'profileIndex', 'profileExt'].forEach(function (k) {
    DCFG[k] = OWN[k] !== undefined ? OWN[k] : BASE[k];
  });
  DCFG.bustCache = OWN.bustCache;

  /* Candidate paths, tried in order until one answers. dataPath (a single
     string) still works; dataPaths (a list) adds fallbacks, so a renamed or
     misplaced workbook is still found instead of the tab failing outright.
     GitHub Pages is case-sensitive, which is the usual reason a file that
     is plainly in the repo still 404s. */
  var PATHS = [];
  [].concat(OWN.dataPath || [], OWN.dataPaths || [], opts.defaultPaths || []).forEach(function (p) {
    if (p && PATHS.indexOf(p) === -1) PATHS.push(p);
  });

  var DATA_PATH = PATHS[0];                 // replaced by whichever path loads
  var FILE = DATA_PATH.split('/').pop();   // e.g. def_stat.xlsx, for messages
  var P = opts.prefix;                      // element id prefix: dt / op

  /* Sheets to treat as weekly data: "W" followed by digits, nothing else.
     W011, W12, W1 all qualify; "Animus", "Notes", "W1 draft" do not.
     Overridable from config.js so the naming can change without touching JS. */
  var WEEK_SHEET = new RegExp(DCFG.weekSheetPattern || '^W\\d+$', 'i');

  var TEAM_SIZE = 3;

  /* ---------------------------------------------------------
     Small helpers
     --------------------------------------------------------- */

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function trim(v) { return v == null ? '' : String(v).trim(); }

  /* Header matching, borrowed from data.js so both halves of the site
     tolerate the same spelling drift ("DEF_Win", "def win", "DEFWins"). */
  var normKey = (global.EtheriaData && global.EtheriaData.normKey) || function (s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  };

  /* Case- and spacing-insensitive identity for an Animus name, so that
     "nathenn", "Nathenn" and "Nathenn " are one and the same. */
  function nameKey(s) {
    return trim(s).toLowerCase().replace(/\s+/g, ' ');
  }

  function slug(s) {
    return trim(s).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'animus';
  }

  function initials(name) {
    var parts = trim(name).split(/[\s\[\]]+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  /* The win column must never reach the UI as NaN. Anything unreadable counts as 0
     and is tallied so the footnote can admit how many cells were skipped. */
  function toWins(raw) {
    if (raw === null || raw === undefined || trim(raw) === '') return { value: 0, ok: false };
    if (typeof raw === 'number') {
      return isFinite(raw) ? { value: Math.max(0, Math.round(raw)), ok: true } : { value: 0, ok: false };
    }
    var cleaned = trim(raw).replace(/[,\s]/g, '');
    var n = Number(cleaned);
    if (cleaned !== '' && isFinite(n)) return { value: Math.max(0, Math.round(n)), ok: true };
    return { value: 0, ok: false };
  }

  function bust(url) {
    var on = DCFG.bustCache === undefined ? CFG.bustCache : DCFG.bustCache;
    if (!on) return url;
    return url + (url.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now();
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* ---------------------------------------------------------
     Fetching

     The workbook can be large — the portraits Excel stores in the
     Profile column are megabytes each — so the download is streamed
     and the tab reports progress rather than sitting blank.
     --------------------------------------------------------- */

  /* Tries each candidate path; the first that loads wins. A 404 moves on
     to the next path. Any other failure (network, server error) stops, since
     another filename would not fix it. */
  function fetchFirst(paths, onProgress) {
    var tried = [];
    function next(i) {
      if (i >= paths.length) {
        var err = new Error('Not found');
        err.status = 404;
        err.tried = tried;
        return Promise.reject(err);
      }
      tried.push(paths[i]);
      return fetchWorkbook(paths[i], onProgress).then(function (buf) {
        DATA_PATH = paths[i];
        FILE = DATA_PATH.split('/').pop();
        return buf;
      }, function (err) {
        if (err && (err.status === 404 || err.status === 403)) return next(i + 1);
        throw err;
      });
    }
    return next(0);
  }

  function fetchWorkbook(url, onProgress) {
    return fetch(bust(url), { cache: (DCFG.bustCache === undefined ? CFG.bustCache : DCFG.bustCache) ? 'no-store' : 'default' })
      .then(function (res) {
        if (!res.ok) {
          var err = new Error('HTTP ' + res.status);
          err.status = res.status;
          throw err;
        }
        var total = Number(res.headers.get('content-length')) || 0;
        if (!res.body || !res.body.getReader) return res.arrayBuffer();

        var reader = res.body.getReader();
        var chunks = [];
        var received = 0;

        return (function pump() {
          return reader.read().then(function (r) {
            if (r.done) {
              var out = new Uint8Array(received);
              var at = 0;
              chunks.forEach(function (c) { out.set(c, at); at += c.length; });
              return out.buffer;
            }
            chunks.push(r.value);
            received += r.value.length;
            if (onProgress) onProgress(received, total);
            return pump();
          });
        })();
      });
  }

  /* ---------------------------------------------------------
     Sheet reading
     --------------------------------------------------------- */

  function sheetRows(wb, name) {
    var sheet = wb.Sheets[name];
    if (!sheet) return [];
    return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, blankrows: false, defval: '' });
  }

  /* Finds the header row in the first few rows and maps each wanted field
     to a column index. Sheets often open with a title or a blank line. */
  function mapColumns(rows, aliases, required) {
    var best = null;
    var limit = Math.min(rows.length, 10);

    for (var r = 0; r < limit; r++) {
      var row = rows[r] || [];
      var map = {};
      var hits = 0;
      for (var c = 0; c < row.length; c++) {
        var key = normKey(row[c]);
        if (!key) continue;
        for (var f in aliases) {
          if (map[f] !== undefined) continue;
          if (aliases[f].indexOf(key) !== -1) { map[f] = c; hits++; break; }
        }
      }
      var got = required.filter(function (f) { return map[f] !== undefined; }).length;
      if (!best || got > best.got || (got === best.got && hits > best.hits)) {
        best = { headerRow: r, map: map, hits: hits, got: got };
      }
      if (got === required.length) break;
    }
    return best || { headerRow: 0, map: {}, hits: 0, got: 0 };
  }

  function cell(row, map, field) {
    if (map[field] === undefined) return '';
    var v = row[map[field]];
    return v === undefined ? '' : v;
  }

  var ANIMUS_ALIASES = {
    name:    ['animus', 'animusname', 'name', 'unit', 'character'],
    profile: ['profile', 'image', 'img', 'portrait', 'icon', 'picture', 'avatar']
  };

  var WEEK_ALIASES = {
    a:   ['animusa', 'animus1', 'a', 'slot1', 'first'],
    b:   ['animusb', 'animus2', 'b', 'slot2', 'second'],
    c:   ['animusc', 'animus3', 'c', 'slot3', 'third'],
    win: opts.winAliases
  };

  /* ---------------------------------------------------------
     Animus sheet -> name -> { name, profile }

     The Profile column is read if it holds usable text (a relative path or
     a URL). In this workbook it does not: Excel stores those pictures as
     in-cell rich values, which SheetJS reports as empty. The portraits are
     therefore resolved against assets/animus/ instead — see
     scripts/extract-animus.mjs, which unpacks them from the workbook.
     Supporting both means the sheet can be switched to plain paths later
     without any change here.
     --------------------------------------------------------- */

  function parseAnimus(rows, stats) {
    var found = mapColumns(rows, ANIMUS_ALIASES, ['name']);
    var map = found.map;
    var byKey = new Map();

    if (map.name === undefined) {
      stats.notes.push('The Animus sheet has no "Animus" column, so portraits could not be matched to names.');
      return byKey;
    }

    for (var r = found.headerRow + 1; r < rows.length; r++) {
      var name = trim(cell(rows[r] || [], map, 'name'));
      if (!name) continue;
      var key = nameKey(name);
      if (byKey.has(key)) continue;             // first spelling wins

      var raw = trim(cell(rows[r] || [], map, 'profile'));
      // An in-cell picture surfaces as an error string, not a path.
      var usable = raw && !/^#(VALUE!|N\/A|REF!|NAME\?|NULL!|DIV\/0!)$/i.test(raw);

      byKey.set(key, { name: name, profile: usable ? raw : null });
    }

    stats.animusCount = byKey.size;
    return byKey;
  }

  /* Portrait index written by scripts/extract-animus.mjs. Optional: without
     it the tab falls back to a slug guess, then to initials. */
  function loadProfileIndex() {
    var path = DCFG.profileIndex;
    if (!path) return Promise.resolve(null);
    return fetch(bust(path), { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (json) { return (json && json.profiles) || null; })
      .catch(function () { return null; });
  }

  /* ---------------------------------------------------------
     Weekly sheets -> aggregated teams

     One pass over every row of every weekly sheet. Each row is folded
     straight into the Map, so nothing is scanned twice and rendering
     never re-reads the source data.
     --------------------------------------------------------- */

  /* THE NORMALISED KEY.

     A defence team is a *set* of three Animus, not an ordered list.
     Nathenn|Sharon|Areal and Areal|Nathenn|Sharon are the same team, so
     the names are lowercased and sorted before being joined:

        [Nathenn, Sharon, Areal]  ->  areal|nathenn|sharon
        [Areal, Nathenn, Sharon]  ->  areal|nathenn|sharon

     Both land on the same Map entry and their DEF_Win values add up.
     The key is only ever used for aggregation — what gets displayed is
     the order the team was first written in. */
  function teamKey(names) {
    return names.map(nameKey).sort().join('|');
  }

  function parseWeek(rows, sheetName, teams, stats) {
    var found = mapColumns(rows, WEEK_ALIASES, ['a', 'b', 'c', 'win']);
    var map = found.map;

    if (map.a === undefined || map.b === undefined || map.c === undefined) {
      stats.notes.push('Sheet "' + sheetName + '" has no Animus_A / Animus_B / Animus_C columns and was skipped.');
      return 0;
    }
    if (map.win === undefined) {
      stats.notes.push('Sheet "' + sheetName + '" has no ' + opts.winColumn + ' column; its rows count as 0 wins.');
    }

    var used = 0;

    for (var r = found.headerRow + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var names = [trim(cell(row, map, 'a')), trim(cell(row, map, 'b')), trim(cell(row, map, 'c'))];

      // A row needs all three Animus. Anything short is skipped, not fatal.
      if (names.filter(Boolean).length !== TEAM_SIZE) {
        if (names.some(Boolean)) stats.badRows++;
        continue;
      }

      var wins = toWins(cell(row, map, 'win'));
      if (!wins.ok && trim(cell(row, map, 'win')) !== '') stats.badWins++;

      var key = teamKey(names);
      var entry = teams.get(key);

      if (!entry) {
        entry = {
          key: key,
          members: names.slice(),     // display order = first spelling seen
          wins: 0,
          rows: 0,
          weeks: new Set(),
          /* Per-sheet totals, kept alongside the running total so the week
             tabs never have to re-read the workbook. */
          weekWins: Object.create(null),
          weekRows: Object.create(null)
        };
        teams.set(key, entry);
      }

      // Duplicate rows are never dropped — they are summed, here and across sheets.
      entry.wins += wins.value;
      entry.rows += 1;
      entry.weeks.add(sheetName);
      entry.weekWins[sheetName] = (entry.weekWins[sheetName] || 0) + wins.value;
      entry.weekRows[sheetName] = (entry.weekRows[sheetName] || 0) + 1;
      used++;
    }

    stats.rowsBySheet[sheetName] = (stats.rowsBySheet[sheetName] || 0) + used;
    if (!used) stats.emptySheets.push(sheetName);
    return used;
  }

  /* ---------------------------------------------------------
     Opponent sheet -> week number -> { team, server }

     Only the Opponent Team board sets opponentSheet. Rows are keyed by
     week NUMBER, so "W19" on this sheet names the sheet called "W019".
     A missing or unreadable sheet is a note, never a failure: the tab
     simply falls back to the plain title.
     --------------------------------------------------------- */

  var OPPONENT_ALIASES = {
    week:   ['data', 'week', 'weekid', 'sheet', 'w'],
    team:   ['teamname', 'team', 'opponent', 'opponentteam', 'guild', 'guildname', 'name'],
    server: ['server', 'region', 'realm']
  };

  function weekNum(name) {
    var m = /^\s*W?0*(\d+)\s*$/i.exec(trim(name));
    return m ? parseInt(m[1], 10) : NaN;
  }

  function parseOpponents(rows, stats) {
    var found = mapColumns(rows, OPPONENT_ALIASES, ['week', 'team']);
    var map = found.map;
    var byNum = Object.create(null);

    if (map.week === undefined || map.team === undefined) {
      stats.notes.push('The ' + OWN.opponentSheet + ' sheet needs "Data" and "Team_name" columns, so opponent names are not shown.');
      return byNum;
    }

    for (var r = found.headerRow + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var num = weekNum(cell(row, map, 'week'));
      var team = trim(cell(row, map, 'team'));
      if (isNaN(num) || !team || byNum[num]) continue;   // blanks, notes, duplicates
      byNum[num] = { team: team, server: trim(cell(row, map, 'server')) };
    }
    return byNum;
  }

  function opponentOf(data, sheet) {
    var opp = data.stats.opponents;
    return opp ? (opp[weekNum(sheet)] || null) : null;
  }

  /* ---------------------------------------------------------
     Load + build, once
     --------------------------------------------------------- */

  var cache = null;

  function build() {
    if (cache) return cache;

    var stats = {
      animusCount: 0, weekSheets: [], emptySheets: [], rowsBySheet: Object.create(null),
      badRows: 0, badWins: 0, totalRows: 0, notes: []
    };

    /* Buff per week, from the Record_Date sheet of player_stat.xlsx.
       Optional: weekMeta() never rejects, so a missing file only hides
       the Buff line — it can never break this tab. */
    var metaPromise = (opts.showBuff && global.EtheriaData && global.EtheriaData.weekMeta)
      ? global.EtheriaData.weekMeta()
      : Promise.resolve(null);

    cache = Promise.all([
      fetchFirst(PATHS, reportProgress),
      loadProfileIndex(),
      metaPromise
    ]).then(function (res) {
      stats.weekMeta = res[2];
      var bytes = new Uint8Array(res[0]);
      // An .xlsx is a zip and starts with "PK". Anything else is usually a
      // Git LFS pointer, an HTML error page, or an Excel lock file (~$name.xlsx).
      if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
        var head = new TextDecoder().decode(bytes.slice(0, 200));
        var bad = new Error(/git-lfs/i.test(head)
          ? FILE + ' on the server is a Git LFS pointer, not the workbook. Commit it as a normal file (git lfs untrack) and push again.'
          : FILE + ' on the server is not an Excel workbook (' + bytes.length + ' bytes). Re-upload the real file.');
        bad.readable = true;
        throw bad;
      }
      var wb = XLSX.read(bytes, { type: 'array' });
      var index = res[1];

      var animusSheet = (DCFG.animusSheet || 'Animus');
      var actualAnimus = wb.SheetNames.filter(function (n) { return normKey(n) === normKey(animusSheet); })[0];
      var animus = actualAnimus
        ? parseAnimus(sheetRows(wb, actualAnimus), stats)
        : new Map();

      if (!actualAnimus) {
        stats.notes.push('No "' + animusSheet + '" sheet found, so names are shown without portraits.');
      }

      // Weekly sheets are discovered, never listed. New weeks appear on their own.
      var weekNames = wb.SheetNames.filter(function (n) { return WEEK_SHEET.test(trim(n)); })
        .sort(function (a, b) {
          var na = parseInt(String(a).replace(/^\D+/, ''), 10);
          var nb = parseInt(String(b).replace(/^\D+/, ''), 10);
          return (na - nb) || String(a).localeCompare(String(b));
        });

      stats.weekSheets = weekNames;

      // Opponent Team board only: who was faced on each weekly sheet.
      if (OWN.opponentSheet) {
        var actualOpp = wb.SheetNames.filter(function (n) { return normKey(n) === normKey(OWN.opponentSheet); })[0];
        if (actualOpp) {
          stats.opponents = parseOpponents(sheetRows(wb, actualOpp), stats);
        } else {
          stats.opponents = Object.create(null);
          stats.notes.push('No "' + OWN.opponentSheet + '" sheet found, so opponent names are not shown.');
        }
      }

      var teams = new Map();
      weekNames.forEach(function (name) {
        stats.totalRows += parseWeek(sheetRows(wb, name), name, teams, stats);
      });

      // Resolve each name to a portrait exactly once, not per render.
      var list = [];
      teams.forEach(function (entry) {
        list.push({
          key: entry.key,
          wins: entry.wins,
          rows: entry.rows,
          weeks: entry.weeks.size,
          weekWins: entry.weekWins,
          weekRows: entry.weekRows,
          members: entry.members.map(function (raw) {
            var rec = animus.get(nameKey(raw));
            return {
              name: rec ? rec.name : raw,        // canonical spelling from the Animus sheet
              src: profileSrc(rec ? rec.name : raw, rec, index),
              known: !!rec
            };
          })
        });
      });

      /* Descending by wins; ties broken by the normalised key, so the order
         is identical on every load and every machine. */
      list.sort(function (a, b) {
        return (b.wins - a.wins) || a.key.localeCompare(b.key);
      });

      return { teams: list, stats: stats, sheets: wb.SheetNames.slice() };
    });

    return cache;
  }

  /* Portrait lookup, best source first:
       1. a real path or URL typed into the Profile column
       2. assets/animus/index.json, written by scripts/extract-animus.mjs
       3. a slug guess in the same folder
       4. nothing — the initials placeholder takes over on error   */
  function profileSrc(name, rec, index) {
    if (rec && rec.profile) return rec.profile;
    var dir = DCFG.profileDir || 'assets/animus/';
    if (index) {
      var file = index[name] || index[trim(name)];
      if (!file) {
        var want = nameKey(name);
        for (var k in index) { if (nameKey(k) === want) { file = index[k]; break; } }
      }
      if (file) return dir + file;
    }
    return dir + slug(name) + '.' + (DCFG.profileExt || 'png');
  }

  /* ---------------------------------------------------------
     Rendering
     --------------------------------------------------------- */

  function reportProgress(received, total) {
    var el = $(P + 'Progress');
    if (!el) return;
    var mb = function (n) { return (n / 1048576).toFixed(1) + ' MB'; };
    el.textContent = total
      ? 'Reading ' + FILE + ' — ' + mb(received) + ' of ' + mb(total) +
        ' (' + Math.round((received / total) * 100) + '%)'
      : 'Reading ' + FILE + ' — ' + mb(received);
  }

  function setState(name) {
    var view = $(opts.viewId);
    if (view) view.setAttribute('data-state', name);
  }

  function portrait(member) {
    var alt = esc(member.name);
    return '<figure class="dt-animus">' +
             '<span class="dt-animus__frame" data-fallback="' + esc(initials(member.name)) + '">' +
             (member.src ? '<img src="' + esc(member.src) + '" alt="' + alt + '" loading="lazy" decoding="async">' : '') +
           '</span>' +
           '<figcaption class="dt-animus__name">' + alt +
             (member.known ? '' : ' <span class="tag tag--unknown" title="Not listed on the Animus sheet">?</span>') +
           '</figcaption>' +
         '</figure>';
  }

  function teamCard(team, position) {
    return '<li class="dt-team' + (position <= 3 ? ' is-podium' : '') + '">' +
        '<div class="dt-team__rank">' + position + '</div>' +
        '<div class="dt-team__line">' + team.members.map(portrait).join('') + '</div>' +
        '<div class="dt-team__score">' +
          '<b>' + team.wins + '</b>' +
          '<span>' + (team.wins === 1 ? opts.winNoun : opts.winNounPlural) + '</span>' +
        '</div>' +
      '</li>';
  }

  /* ---------------------------------------------------------
     Scope: "overall" (every sheet added up) or one sheet name.

     The workbook is still read once. A week tab is a view over the
     per-sheet totals already folded into each team, so switching tabs
     costs nothing but a re-render.
     --------------------------------------------------------- */

  var OVERALL = 'overall';
  var scope = OVERALL;
  var built = null;                 // the last built data, kept for re-renders
  var tabsBound = false;

  /* The list for one scope. Teams that never appear in that week drop out,
     and the wins shown are that week's wins, so the ranking is the week's
     own — not the overall order filtered down. */
  function teamsFor(data, which) {
    if (which === OVERALL) return data.teams;

    return data.teams
      .filter(function (t) { return t.weekRows[which]; })
      .map(function (t) {
        return {
          key: t.key,
          members: t.members,
          wins: t.weekWins[which] || 0,
          rows: t.weekRows[which] || 0,
          weeks: 1
        };
      })
      .sort(function (a, b) { return (b.wins - a.wins) || a.key.localeCompare(b.key); });
  }

  /* A dropdown rather than a row of tabs: a workbook with twenty weekly
     sheets stays one control, and the select keeps its own keyboard and
     touch behaviour. The options are refilled only when the workbook
     changes — switching week just repaints what is below it. */
  function renderTabs(data) {
    var sel = $(P + 'Scope');
    if (!sel) return;

    var options = [{ id: OVERALL, label: 'Overall' }].concat(
      data.stats.weekSheets
        .slice()
        .sort(function (a, b) {
          var na = parseInt(String(a).replace(/\D/g, ''), 10);
          var nb = parseInt(String(b).replace(/\D/g, ''), 10);
          return nb - na;
        })
        .map(function (w) {
          var opp = opponentOf(data, w);
          return { id: w, label: opp ? w + ' · ' + opp.team : w };
        })
    );

    sel.innerHTML = options.map(function (o) {
      return '<option value="' + esc(o.id) + '">' + esc(o.label) + '</option>';
    }).join('');
    sel.value = scope;

    if (tabsBound) return;
    tabsBound = true;

    sel.addEventListener('change', function () {
      if (this.value === scope) return;
      scope = this.value;
      if (built) paint(built);
    });
  }

  /* Everything below the tab bar: the stat strip, the ranked list, the note. */
  /* The Opponent Team board names who it is showing:
       "Strongest defence teams of 火 Gokai". On Overall that is the one
       opponent if every week faced the same guild, otherwise all of them.
       The Defence Team board has no titleBase and is left alone. */
  function paintHeading(data) {
    if (!opts.titleBase) return;
    var title = $(P + 'Title');
    var eyebrow = $(P + 'Eyebrow');
    var subject = '', server = '';

    if (scope !== OVERALL) {
      var opp = opponentOf(data, scope);
      if (opp) { subject = opp.team; server = opp.server; }
    } else {
      var names = [], servers = [];
      data.stats.weekSheets.forEach(function (w) {
        var o = opponentOf(data, w);
        if (!o) return;
        if (names.indexOf(o.team) === -1) names.push(o.team);
        if (o.server && servers.indexOf(o.server) === -1) servers.push(o.server);
      });
      if (names.length === 1) subject = names[0];
      else if (names.length > 1) subject = 'all opponents';
      if (servers.length === 1) server = servers[0];
    }

    if (title) title.textContent = opts.titleBase + (subject ? ' of ' + subject : '');
    if (eyebrow) eyebrow.textContent = opts.eyebrowBase + (server ? ' · ' + server : '');
  }

  /* "Buff: Heal" under the Weeks picker, for the week chosen. Hidden on
     Overall (every week has its own buff) and when player_stat.xlsx
     could not be read. A week with no row on Record_Date reads "—". */
  function paintBuff(data) {
    var el = $(P + 'Buff');
    if (!el) return;
    var meta = data.stats.weekMeta;
    if (!opts.showBuff || scope === OVERALL || !meta || !meta.size) { el.hidden = true; return; }
    var m = meta.get(weekNum(scope));
    el.innerHTML = '<span class="dt-buff__label">Buff:</span> ' +
      '<span class="dt-buff__value">' + esc(m && m.buff ? m.buff : '—') + '</span>';
    el.hidden = false;
  }

  function paint(data) {
    var stats = data.stats;
    paintHeading(data);
    paintBuff(data);
    var teams = teamsFor(data, scope);
    var isWeek = scope !== OVERALL;
    var totalWins = teams.reduce(function (n, t) { return n + t.wins; }, 0);
    var best = teams[0];

    /* On a single week the strip carries three cards: the row count that
       used to sit here said nothing the ranked list below does not. */
    $(P + 'Stats').innerHTML =
      stat('Teams', teams.length, 'distinct three-Animus sets') +
      (isWeek
        ? ''
        : stat('Weeks read', stats.weekSheets.length,
               stats.weekSheets.length
                 ? (stats.weekSheets.length === 1
                     ? esc(stats.weekSheets[0])
                     : esc(stats.weekSheets[0]) + '–' + esc(stats.weekSheets[stats.weekSheets.length - 1]))
                 : '—')) +
      stat(opts.winStat, totalWins, isWeek ? 'on ' + esc(scope) : 'across every sheet') +
      stat('Best team', best ? best.wins : 0,
           best ? esc(best.members.map(function (m) { return m.name; }).join(' · ')) : '—');

    var empty = $(P + 'ScopeEmpty');
    if (!teams.length) {
      $(P + 'List').innerHTML = '';
      if (empty) {
        empty.hidden = false;
        empty.innerHTML = 'No rows with all three Animus filled in on <code>' + esc(scope) + '</code>.';
      }
    } else {
      if (empty) empty.hidden = true;
      $(P + 'List').innerHTML = teams.map(function (t, i) { return teamCard(t, i + 1); }).join('');

      // Portraits that 404 fall back to the initials drawn on the frame.
      $(P + 'List').querySelectorAll('.dt-animus__frame img').forEach(function (img) {
        img.addEventListener('error', function () { img.remove(); }, { once: true });
      });
    }

    var notes = stats.notes.slice();
    if (stats.badRows) {
      notes.push(plural(stats.badRows, 'row was', 'rows were') + ' missing an Animus and skipped.');
    }
    if (stats.badWins) {
      notes.push(plural(stats.badWins, opts.winColumn + ' cell', opts.winColumn + ' cells') + ' could not be read as a number and counted as 0.');
    }
    if (stats.emptySheets.length) {
      notes.push('No usable rows on ' + esc(stats.emptySheets.join(', ')) + '.');
    }

    $(P + 'Note').innerHTML =
      'Rows are matched on the set of three Animus, so the same team counts once however the names are ordered. ' +
      (isWeek
        ? 'Showing <b>' + esc(scope) + '</b> only.'
        : 'Totals add up ' + plural(stats.totalRows, 'row', 'rows') + ' from ' +
          plural(stats.weekSheets.length, 'sheet', 'sheets') + '.') +
      (notes.length ? '<br>' + notes.map(esc).join(' ') : '');
  }

  function render(data) {
    var stats = data.stats;
    built = data;

    if (!data.teams.length) {
      setState('empty');
      $(P + 'Empty').innerHTML = stats.weekSheets.length
        ? 'The ' + plural(stats.weekSheets.length, 'weekly sheet', 'weekly sheets') +
          ' in <code>' + esc(FILE) + '</code> (' + esc(stats.weekSheets.join(', ')) +
          ') hold no rows with all three Animus filled in.'
        : 'No weekly sheets were found in <code>' + esc(FILE) + '</code>. Weekly sheets are named <code>W</code> followed by digits — <code>W011</code>, <code>W012</code>, and so on.';
      return;
    }

    // A remembered week that is no longer in the workbook falls back to Overall.
    if (scope !== OVERALL && stats.weekSheets.indexOf(scope) === -1) scope = OVERALL;

    renderTabs(data);
    paint(data);
    setState('ready');
  }

  function stat(label, value, sub) {
    return '<div class="stat"><p class="stat__label">' + esc(label) + '</p>' +
           '<p class="stat__value">' + esc(String(value)) + '</p>' +
           '<p class="stat__sub">' + sub + '</p></div>';
  }

  function fail(err) {
    setState('error');
    var path = DATA_PATH;
    var why;
    if (err && err.status === 404) {
      var tried = (err.tried || [path]).map(function (p) { return '<code>' + esc(p) + '</code>'; }).join(', ');
      why = 'No workbook found. Tried ' + tried + '. Check it is committed, and that the name matches exactly — GitHub Pages is case-sensitive (<code>Opponent_team.xlsx</code> is not <code>opponent_team.xlsx</code>).';
    } else if (err instanceof TypeError) {
      why = 'The file could not be fetched. If you opened <code>index.html</code> straight from disk, run a local web server instead — browsers block <code>file://</code> reads.';
    } else {
      why = esc(err && err.message ? err.message : String(err));
    }
    $(P + 'ErrorBody').innerHTML = '<p class="panel__note">' + why + '</p>';
    if (global.console) global.console.error(err);
  }

  /* ---------------------------------------------------------
     Entry point — called by the router on every visit to the tab.
     The workbook is fetched on the first visit only.
     --------------------------------------------------------- */

  var painted = false;

  function init() {
    if (painted) return;

    if (typeof XLSX === 'undefined') {
      setState('error');
      $(P + 'ErrorBody').innerHTML =
        '<p class="panel__note">The spreadsheet reader (SheetJS) did not load, so <code>' + esc(FILE) + '</code> cannot be opened.</p>';
      painted = true;
      return;
    }

    setState('loading');
    build().then(function (data) {
      painted = true;
      render(data);
    }).catch(function (err) {
      painted = true;
      cache = null;              // let a later visit try again
      fail(err);
    });
  }

  /* Drops the cache so the next visit re-reads the workbook. */
  function refresh() {
    cache = null;
    painted = false;
    init();
  }

  return { init: init, refresh: refresh, teamKey: teamKey };
  }

  /* ---------------------------------------------------------
     BOARDS — the only place the two tabs differ.
     To add a third board: add a block to config.js, a section to
     index.html with its own id prefix, and one entry here.
     --------------------------------------------------------- */

  global.EtheriaDefence = createBoard({
    configKey:     'defence',
    defaultPaths:  ['data/def_stat.xlsx', 'data/team_stat.xlsx', 'def_stat.xlsx', 'team_stat.xlsx'],
    viewId:        'view-defence',
    prefix:        'dt',
    winColumn:     'DEF_Win',
    winAliases:    ['defwin', 'defwins', 'defencewin', 'defencewins', 'defensewin', 'defensewins', 'wins', 'win'],
    winNoun:       'defence win',
    winNounPlural: 'defence wins',
    winStat:       'Defence wins',
    showBuff:      true            // Buff line from player_stat.xlsx › Record_Date
  });

  global.EtheriaOpponent = createBoard({
    configKey:     'opponent',
    defaultPaths:  ['data/opponent_team.xlsx', 'data/Opponent_team.xlsx', 'data/Opponent_Team.xlsx', 'opponent_team.xlsx'],
    viewId:        'view-opponent',
    prefix:        'op',
    winColumn:     'Def_Win',
    winAliases:    ['defwin', 'defwins', 'defencewin', 'defencewins', 'defensewin', 'defensewins', 'wins', 'win'],
    winNoun:       'defence win',
    winNounPlural: 'defence wins',
    winStat:       'Defence wins',
    titleBase:     'Strongest defence teams',
    eyebrowBase:   'Opponent'
  });

})(window);
