// Skok – silnik gry. Działa u gospodarza (przeglądarka) i w Node (testy).
(function (root) {
  'use strict';
  const QUESTIONS = (typeof module !== 'undefined' && module.exports) ? require('./questions.js') : root.SKOK_QUESTIONS;

  // ---------- narzędzia ----------
  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const ri = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
  function shuffle(rng, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const fmt = (x) => (Math.round(x * 1000) / 1000).toLocaleString('pl-PL');

  const SQUAD = { 4: [2, 2, 3, 2, 3], 5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4] };
  const LAYER_NAMES = ['Recepcja i windy', 'Serwerownia', 'Korytarz laserów', 'Sala kolekcji', 'Skarbiec'];
  const SHORT_IDX = [0, 3, 4];
  const VALUES = [1, 1, 2, 2, 3];
  const DIFF = { calm: 1.3, normal: 1, brutal: 0.75 };
  const TYPE_LABEL = { sejf: 'Sejf', wiercenie: 'Wiercenie', kamery: 'Kamery', os: 'Pytanie' };
  const NARADA_MS = 90000, PREP_MS = 8000, MOTION_MS = 30000, FINAL_MS = 60000;

  // ---------- minigry ----------
  const GAMES = {};

  // SEJF – dedukcja kodu z rozproszonych wskazówek
  (function () {
    const P = ['pierwsza', 'druga', 'trzecia', 'czwarta', 'piąta'];
    function clueGen(rng, D) {
      const p = ri(rng, 0, D - 1); let q = ri(rng, 0, D - 2); if (q >= p) q++;
      const k = rng();
      if (k < 0.14) { const par = ri(rng, 0, 1); return { t: `${cap(P[p])} cyfra jest ${par ? 'nieparzysta' : 'parzysta'}.`, f: c => c[p] % 2 === par }; }
      if (k < 0.32) { return { t: `${cap(P[p])} cyfra jest większa niż ${P[q]}.`, f: c => c[p] > c[q] }; }
      if (k < 0.44) { const s = ri(rng, 3, 15); return { t: `${cap(P[p])} i ${P[q]} cyfra dają razem ${s}.`, f: c => c[p] + c[q] === s }; }
      if (k < 0.54) { const s = ri(rng, D * 2, D * 7); return { t: `Suma wszystkich cyfr to ${s}.`, f: c => c.reduce((a, b) => a + b, 0) === s }; }
      if (k < 0.66) { const d = ri(rng, 0, 9); return { t: `W kodzie nie ma cyfry ${d}.`, f: c => !c.includes(d) }; }
      if (k < 0.78) { const v = ri(rng, 2, 7); return { t: `${cap(P[p])} cyfra jest większa niż ${v}.`, f: c => c[p] > v }; }
      if (k < 0.88) { const v = ri(rng, 2, 7); return { t: `${cap(P[p])} cyfra jest mniejsza niż ${v}.`, f: c => c[p] < v }; }
      const n = ri(rng, 0, D); return { t: `Kod ma dokładnie ${n} ${n === 1 ? 'cyfrę nieparzystą' : (n >= 2 && n <= 4 ? 'cyfry nieparzyste' : 'cyfr nieparzystych')}.`, f: c => c.filter(x => x % 2).length === n };
    }
    function cap(s) { return s[0].toUpperCase() + s.slice(1); }
    function allCodes(D) { const out = []; const N = Math.pow(10, D); for (let i = 0; i < N; i++) { const c = []; let x = i; for (let j = 0; j < D; j++) { c.unshift(x % 10); x = Math.floor(x / 10); } out.push(c); } return out; }
    GAMES.sejf = {
      time: 120000,
      create(ctx) {
        const { rng, squad, route } = ctx; const D = route === 'quiet' ? 5 : 4;
        const code = Array.from({ length: D }, () => ri(rng, 0, 9));
        let S = allCodes(D); const clues = []; const target = route === 'quiet' ? 4 : 3; const maxClues = Math.max(squad.length * 2 + (D === 5 ? 3 : 1), D === 5 ? 7 : 5);
        let guard = 0;
        while (S.length > target && clues.length < maxClues && guard++ < 200) {
          let best = null, bestLen = Infinity;
          for (let k = 0; k < 60; k++) {
            const c = clueGen(rng, D); if (!c.f(code) || clues.some(x => x.t === c.t)) continue;
            const len = S.filter(c.f).length; if (len === S.length || len < S.length * 0.06) continue;
            if (len < bestLen) { best = c; bestLen = len; }
          }
          if (!best) break; clues.push(best); S = S.filter(best.f);
        }
        while (S.length > target) { const p = ri(rng, 0, D - 1); const c = { t: `${cap(P[p])} cyfra to ${code[p]}.`, f: x => x[p] === code[p] }; if (clues.some(x => x.t === c.t)) continue; clues.push(c); S = S.filter(c.f); }
        const hold = {}; squad.forEach(id => hold[id] = []);
        shuffle(rng, clues).forEach((c, i) => hold[squad[i % squad.length]].push({ t: c.t, fake: false }));
        const mg = { type: 'sejf', D, code, hold, attempts: [], maxAttempts: 3, done: false, success: false };
        const vp = ri(rng, 0, D - 1); mg.vanPeek = `${cap(P[vp])} cyfra kodu to ${code[vp]}.`;
        const mp = ri(rng, 0, D - 1); mg.molePeek = `${cap(P[mp])} cyfra kodu to ${code[mp]}.`;
        return mg;
      },
      sabotage(mg, ctx, victim) {
        const list = mg.hold[victim]; if (!list || !list.length) return false;
        let c, g = 0; do { c = clueGen(ctx.rng, mg.D); } while (c.f(mg.code) && g++ < 500);
        const i = ri(ctx.rng, 0, list.length - 1); list[i] = { t: c.t, fake: true }; return true;
      },
      act(mg, pid, a, ctx) {
        if (a.a !== 'code' || mg.done || !ctx.squad.includes(pid)) return;
        const s = String(a.code || '').replace(/\D/g, ''); if (s.length !== mg.D) return;
        const g = s.split('').map(Number); const hits = g.filter((d, i) => d === mg.code[i]).length;
        mg.attempts.push({ by: pid, code: s, hits });
        if (hits === mg.D) { mg.done = true; mg.success = true; } else if (mg.attempts.length >= mg.maxAttempts) mg.done = true;
      },
      view(mg, pid, ctx) {
        return { D: mg.D, clues: (mg.hold[pid] || []).map(c => c.t), attempts: mg.attempts.map(x => ({ by: ctx.name(x.by), code: x.code, hits: x.hits })), maxAttempts: mg.maxAttempts };
      },
      finish(mg, ctx) {
        const tr = [`Zużyto ${mg.attempts.length} z ${mg.maxAttempts} prób.`];
        mg.attempts.forEach((x, i) => tr.push(`Próba ${i + 1}: ${ctx.name(x.by)} wpisał(a) ${x.code} (trafione miejsca: ${x.hits}).`));
        tr.push(`Prawidłowy kod: ${mg.code.join('')}.`);
        return { success: mg.success, trace: tr };
      }
    };
  })();

  // WIERCENIE – tajne moce, suma w przedziale
  GAMES.wiercenie = {
    time: 60000,
    create(ctx) {
      const { rng, squad, route } = ctx; const n = squad.length; const W = route === 'quiet' ? 2 : 4;
      const lo = ri(rng, Math.ceil(n * 1.5), Math.max(Math.ceil(n * 1.5), Math.floor(n * 3.5) - W + 1)); const hi = lo + W - 1;
      const hints = {}; const order = shuffle(rng, squad);
      order.forEach((id, i) => {
        const isLo = i % 2 === 0; const v = isLo ? lo : hi; const fuzzy = route === 'quiet' ? i >= 1 : i >= 2;
        if (fuzzy) { const a = v - ri(rng, 0, 2); hints[id] = { kind: isLo ? 'lo' : 'hi', text: `${isLo ? 'Dolna' : 'Górna'} granica jest między ${a} a ${a + 2}.` }; }
        else hints[id] = { kind: isLo ? 'lo' : 'hi', text: `${isLo ? 'Dolna' : 'Górna'} granica to dokładnie ${v}.` };
      });
      const mg = { type: 'wiercenie', lo, hi, W, hints, power: {}, locked: {}, done: false, shift: 0 };
      mg.vanPeek = rng() < 0.5 ? `Dolna granica to ${lo}.` : `Górna granica to ${hi}.`;
      mg.molePeek = `Przedział to ${lo}–${hi}.`;
      squad.forEach(id => { mg.power[id] = 0; mg.locked[id] = false; });
      return mg;
    },
    sabotage(mg, ctx, victim) { mg.sabotShift = true; return true; },
    act(mg, pid, a, ctx) {
      if (mg.done || !ctx.squad.includes(pid)) return;
      if (a.a === 'power' && !mg.locked[pid]) mg.power[pid] = Math.max(0, Math.min(5, a.v | 0));
      if (a.a === 'lock') mg.locked[pid] = true;
      if (ctx.squad.every(id => mg.locked[id])) mg.done = true;
    },
    view(mg, pid, ctx) {
      return { hint: mg.hints[pid] ? mg.hints[pid].text : null, power: mg.power[pid], locked: mg.locked[pid], lockedCount: Object.values(mg.locked).filter(Boolean).length, n: ctx.squad.length };
    },
    finish(mg, ctx) {
      const sum = ctx.squad.reduce((s, id) => s + mg.power[id], 0);
      let lo = mg.lo, hi = mg.hi;
      if (mg.sabotShift) { const d = sum - lo <= hi - sum ? 1 : -1; lo += d; hi += d; }
      const success = sum >= lo && sum <= hi;
      const sorted = ctx.squad.map(id => mg.power[id]).sort((a, b) => b - a).join(', ');
      return { success, trace: [`Suma mocy: ${sum}. Przedział w chwili wiercenia: ${lo}–${hi}.`, `Ustawione moce (bez nazwisk): ${sorted}.`] };
    }
  };

  // KAMERY – wspólne okno, w którym wszystkie kamery patrzą w bok
  GAMES.kamery = {
    time: 45000,
    create(ctx) {
      const { rng, squad, route } = ctx; const T = ctx.time / 1000; const f = route === 'quiet' ? 0.4 : 0.5;
      const wmin = route === 'quiet' ? 0.9 : 1.4; let cams, wins, tries = 0;
      do {
        cams = {}; squad.forEach(id => { cams[id] = { P: ri(rng, 8, 18) / 2, phi: Math.round(rng() * 90) / 10, f }; });
        wins = commonWindows(cams, 5, T - 3); tries++;
      } while ((!wins.some(w => w[1] - w[0] >= wmin) || wins.reduce((s, w) => s + w[1] - w[0], 0) > T * 0.2) && tries < 400);
      const mg = { type: 'kamery', cams, T, spread: route === 'quiet' ? 0.6 : 1.0, presses: {}, offset: {}, done: false };
      const vid = pick(rng, squad); mg.vanPeek = { pid: vid, P: cams[vid].P };
      const best = wins.filter(w => w[1] - w[0] >= wmin * 0.8); const w = best.length ? pick(rng, best) : wins[0];
      mg.molePeek = w ? `Wspólne okno: od ${w[0].toFixed(1).replace('.', ',')} do ${w[1].toFixed(1).replace('.', ',')} s.` : 'Nie znaleziono wspólnego okna.';
      return mg;
    },
    sabotage(mg, ctx, victim) { mg.offset[victim] = 1.0; return true; },
    act(mg, pid, a, ctx) {
      if (a.a !== 'loop' || mg.done || !ctx.squad.includes(pid) || mg.presses[pid] != null) return;
      mg.presses[pid] = Math.max(0, Math.min(mg.T, +a.t || 0));
      if (ctx.squad.every(id => mg.presses[id] != null)) mg.done = true;
    },
    view(mg, pid, ctx) {
      const c = mg.cams[pid]; const off = mg.offset[pid] || 0;
      return { cam: c ? { P: c.P, phi: c.phi + off, f: c.f } : null, T: mg.T, pressed: mg.presses[pid] != null, pressedCount: Object.keys(mg.presses).length, n: ctx.squad.length };
    },
    finish(mg, ctx) {
      const ts = ctx.squad.map(id => mg.presses[id]).filter(x => x != null);
      const bad = ts.filter(t => !allAway(mg.cams, t)).length;
      const spread = ts.length ? Math.max(...ts) - Math.min(...ts) : 0;
      const success = ts.length === ctx.squad.length && bad === 0 && spread <= mg.spread;
      const tr = [`Naciśnięcia: ${ts.length} z ${ctx.squad.length}.`, `Naciśnięcia, przy których któraś kamera patrzyła: ${bad}.`];
      if (ts.length > 1) tr.push(`Rozrzut naciśnięć: ${spread.toFixed(1).replace('.', ',')} s (dozwolone ${String(mg.spread).replace('.', ',')} s).`);
      return { success, trace: tr };
    }
  };
  function away(c, t) { return (((t + c.phi) % c.P) + c.P) % c.P / c.P < c.f; }
  function allAway(cams, t) { return Object.values(cams).every(c => away(c, t)); }
  function commonWindows(cams, a, b) { const out = []; let s = null; for (let t = a; t <= b; t += 0.05) { const ok = allAway(cams, t); if (ok && s == null) s = t; if (!ok && s != null) { out.push([s, t]); s = null; } } if (s != null) out.push([s, b]); return out; }

  // OŚ – pytanie liczbowe, odpowiedzią ekipy jest mediana
  GAMES.os = {
    time: 60000,
    create(ctx) {
      const { rng, squad, route, state } = ctx;
      const pool = QUESTIONS.map((q, i) => i).filter(i => !state.usedQ.includes(i)); const qi = pick(rng, pool.length ? pool : QUESTIONS.map((q, i) => i)); state.usedQ.push(qi);
      const Q = QUESTIONS[qi]; const tol = Q.tol * (route === 'quiet' ? 0.7 : 1.3);
      const hints = {};
      squad.forEach(id => { const up = rng() < 0.5; const k = 1 + (0.15 + rng() * 0.6) * (up ? 1 : -1); const x = round2(Q.a * k); hints[id] = { text: up ? `Odpowiedź jest mniejsza niż ${fmt(x)}.` : `Odpowiedź jest większa niż ${fmt(x)}.`, up, x }; });
      const mg = { type: 'os', qi, q: Q.q, a: Q.a, u: Q.u, tol, hints, nums: {}, locked: {}, done: false };
      const k = 0.5 + rng() * 0.35; mg.vanPeek = `Odpowiedź jest większa niż ${fmt(round2(Q.a * k))}.`;
      mg.molePeek = `Prawidłowa odpowiedź: ${fmt(Q.a)} ${Q.u}.`;
      return mg;
    },
    sabotage(mg, ctx, victim) { const h = mg.hints[victim]; if (!h) return false; const k = 1 + (0.2 + ctx.rng() * 0.5) * (h.up ? 1 : -1); const wrongX = round2(mg.a * (h.up ? 1 / k : k)); h.text = h.up ? `Odpowiedź jest mniejsza niż ${fmt(wrongX)}.` : `Odpowiedź jest większa niż ${fmt(wrongX)}.`; h.fake = true; return true; },
    act(mg, pid, a, ctx) {
      if (mg.done || !ctx.squad.includes(pid)) return;
      if (a.a === 'num' && !mg.locked[pid]) { const v = parseFloat(String(a.v).replace(',', '.')); if (isFinite(v)) mg.nums[pid] = v; }
      if (a.a === 'lock' && mg.nums[pid] != null) mg.locked[pid] = true;
      if (ctx.squad.every(id => mg.locked[id])) mg.done = true;
    },
    view(mg, pid, ctx) { return { q: mg.q, u: mg.u, hint: mg.hints[pid] ? mg.hints[pid].text : null, num: mg.nums[pid], locked: !!mg.locked[pid], lockedCount: Object.values(mg.locked).filter(Boolean).length, n: ctx.squad.length }; },
    finish(mg, ctx) {
      const vals = ctx.squad.filter(id => mg.nums[id] != null).map(id => mg.nums[id]);
      const med = vals.length ? median(vals) : null; const success = med != null && Math.abs(med - mg.a) <= mg.tol;
      const tr = [`Pytanie: ${mg.q}`]; ctx.squad.forEach(id => tr.push(`${ctx.name(id)}: ${mg.nums[id] != null ? fmt(mg.nums[id]) : 'brak odpowiedzi'}`));
      tr.push(`Mediana: ${med == null ? '—' : fmt(med)}. Prawidłowo: ${fmt(mg.a)} ${mg.u} (tolerancja ±${fmt(round2(mg.tol))}).`);
      return { success, trace: tr };
    }
  };
  function round2(x) { const m = Math.pow(10, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(x) || 1)))); return Math.round(x * m) / m; }

  // ---------- gra ----------
  function createGame(opts) {
    const seed = opts.seed != null ? opts.seed : Math.floor(Math.random() * 1e9);
    return {
      v: 1, seed, rngState: seed, phase: 'lobby', hostPid: opts.hostPid || null, tableMode: !!opts.tableMode,
      settings: { length: 'full', diff: 'normal', questions: 1 },
      players: [], layers: [], cur: 0, boss: null, rejects: 0, alarm: 0, pool: 0, ejections: 0,
      tokens: 0, disturb: 0, plan: null, votes: {}, lastVote: null, prep: null, mg: null, report: null,
      narada: null, final: null, result: null, usedQ: [], vanMsgs: [], log: [], deadline: null, ready: {}
    };
  }
  function rngOf(s) { const r = makeRng(s.rngState); return () => { const v = r(); s.rngState = (s.rngState + 1 + Math.floor(v * 1e6)) >>> 0; return v; }; }
  const P = (s, id) => s.players.find(p => p.id === id);
  const nameOf = (s, id) => { const p = P(s, id); return p ? p.name : '?'; };
  const active = s => s.players.filter(p => !p.ghost);
  const mole = s => s.players.find(p => p.role === 'mole');
  const is4 = s => s.players.length === 4;
  const need = s => s.settings.length === 'short' ? 2 : 3;
  const failLimit = s => s.settings.length === 'short' ? 2 : 3;
  const alarmMax = s => s.settings.length === 'short' ? 4 : 5;
  const log = (s, t) => { s.log.push(t); if (s.log.length > 40) s.log.shift(); };

  function addPlayer(s, id, name) {
    if (s.phase !== 'lobby') return { err: 'Gra już trwa.' };
    if (s.players.length >= 7) return { err: 'Pokój jest pełny (7 graczy).' };
    name = String(name || '').trim().slice(0, 16) || 'Gracz';
    if (s.players.some(p => p.name.toLowerCase() === name.toLowerCase())) name = name + ' ' + (s.players.length + 1);
    s.players.push({ id, name, role: null, ghost: false, connected: true });
    return { ok: true };
  }

  function startGame(s, now) {
    const n = s.players.length; if (n < 4 || n > 7) return { err: 'Potrzeba od 4 do 7 graczy.' };
    const rng = rngOf(s);
    const m = ri(rng, 0, n - 1); s.players.forEach((p, i) => { p.role = i === m ? 'mole' : 'crew'; p.ghost = false; });
    s.tokens = is4(s) ? 2 : 3;
    const idx = s.settings.length === 'short' ? SHORT_IDX : [0, 1, 2, 3, 4];
    const q = Math.min(s.settings.questions, idx.length - 1);
    const mgTypes = shuffle(rng, ['sejf', 'wiercenie', 'kamery', 'sejf', 'wiercenie', 'kamery']);
    const types = idx.map((_, i) => i < q ? 'os' : mgTypes[i - q]);
    const order = shuffle(rng, types);
    s.layers = idx.map((li, i) => ({ name: LAYER_NAMES[li], type: order[i], value: VALUES[li], size: SQUAD[n][li], status: 'todo' }));
    s.cur = 0; s.alarm = 0; s.pool = 0; s.rejects = 0; s.ejections = 0; s.disturb = 0; s.usedQ = [];
    s.boss = s.players[ri(rng, 0, n - 1)].id; s.ready = {}; s.phase = 'roles'; s.deadline = null; s.log = [];
    log(s, 'Ekipa zebrała się w furgonetce. Wśród was jest kret.');
    return { ok: true };
  }

  function nextBoss(s) { const ids = s.players.map(p => p.id); let i = ids.indexOf(s.boss); for (let k = 0; k < ids.length; k++) { i = (i + 1) % ids.length; if (!P(s, ids[i]).ghost) { s.boss = ids[i]; return; } } }
  const connectedActive = s => active(s).filter(p => p.connected);

  function toPlan(s) { s.phase = 'plan'; s.plan = null; s.votes = {}; s.deadline = null; s.vanMsgs = []; }

  function addAlarm(s, k, now) { s.alarm = Math.min(alarmMax(s), s.alarm + k); if (s.alarm >= alarmMax(s)) { endGame(s, 'mole', 'Alarm osiągnął maksimum – przyjechała policja.'); return true; } return false; }

  function endGame(s, winner, reason) {
    s.phase = 'end'; s.deadline = null;
    const crew = s.players.filter(p => p.role === 'crew' && !p.ghost);
    s.result = { winner, reason, share: winner === 'crew' && crew.length ? Math.floor((s.pool / crew.length) * 10) / 10 : 0, pool: s.pool };
    log(s, reason);
  }

  function startPrep(s, now) {
    s.phase = 'prep'; s.deadline = now + PREP_MS; s.prep = { sabot: null };
  }

  function startAction(s, now) {
    const rng = rngOf(s); const L = s.layers[s.cur]; const G = GAMES[L.type];
    const mul = DIFF[s.settings.diff] * (s.alarm >= 3 ? 0.8 : 1);
    const time = Math.round(G.time * mul);
    const ctx = { rng, squad: s.plan.squad, route: s.plan.route, state: s, time, name: id => nameOf(s, id) };
    const mg = G.create(ctx); mg.id = 'mg' + now + '_' + s.cur; mg.startedAt = now; mg.time = time;
    const m = mole(s); let sabot = false, glitch = false;
    const innocents = s.plan.squad.filter(id => id !== (m && m.id));
    if (s.prep && s.prep.sabot && m && !m.ghost && s.plan.squad.includes(m.id) && s.tokens > 0 && innocents.length) {
      if (G.sabotage(mg, ctx, pick(rng, innocents))) { sabot = true; s.tokens--; s.disturb++; }
    }
    if (is4(s) && !sabot && rng() < 0.25) { if (G.sabotage(mg, ctx, pick(rng, s.plan.squad))) { glitch = true; s.disturb++; } }
    mg.sabot = sabot; mg.glitch = glitch;
    s.mg = mg; s.vanMsgs = []; s.phase = 'action'; s.deadline = now + time;
  }

  function finishAction(s, now) {
    const L = s.layers[s.cur]; const G = GAMES[L.type];
    const ctx = { squad: s.plan.squad, name: id => nameOf(s, id), state: s };
    const r = G.finish(s.mg, ctx); const loud = s.plan.route === 'loud';
    L.status = r.success ? 'ok' : 'fail';
    let alarmAdd = 0;
    if (r.success) { s.pool += L.value; if (loud) alarmAdd = 1; } else alarmAdd = loud ? 2 : 1;
    const rep = { layer: L.name, type: L.type, success: r.success, value: L.value, alarmAdd, route: s.plan.route, squad: s.plan.squad.map(id => nameOf(s, id)), trace: r.trace, analysis: null };
    if (s.cur >= 2) rep.analysis = `Analiza zakłóceń: od początku napadu zakłócono ${s.disturb} ${s.disturb === 1 ? 'akcję' : (s.disturb >= 2 && s.disturb <= 4 ? 'akcje' : 'akcji')}${is4(s) ? ' (sabotaże i usterki razem)' : ''}.`;
    s.report = rep; s.mg = null;
    log(s, `${L.name}: ${r.success ? 'zaliczone' : 'porażka'}.`);
    if (alarmAdd && addAlarm(s, alarmAdd, now)) return;
    s.phase = 'narada'; s.deadline = now + NARADA_MS; s.narada = { motion: null, ready: {}, used: false };
  }

  function afterNarada(s, now) {
    const ok = s.layers.filter(l => l.status === 'ok').length; const fail = s.layers.filter(l => l.status === 'fail').length;
    if (ok >= need(s)) {
      const m = mole(s);
      if (m.ghost) return endGame(s, 'crew', 'Skarbiec otwarty, a kret został zdemaskowany wcześniej.');
      s.phase = 'final'; s.deadline = now + FINAL_MS; s.final = { votes: {}, boss: s.boss }; return;
    }
    if (fail >= failLimit(s) || s.cur >= s.layers.length - 1) return endGame(s, 'mole', 'Zbyt wiele zabezpieczeń zawiodło – napad się nie udał.');
    s.cur++; nextBoss(s); s.rejects = 0; toPlan(s);
  }

  function resolveMotion(s, now) {
    const mo = s.narada.motion; const voters = active(s).length;
    const yes = Object.values(mo.votes).filter(Boolean).length;
    const t = P(s, mo.target); mo.result = yes > voters / 2;
    if (mo.result) {
      t.ghost = true; s.ejections++;
      if (t.role === 'mole') { s.tokens = 0; mo.outcome = `${t.name} był(a) KRETEM. Kret wypada z gry.`; }
      else { s.pool = Math.max(0, s.pool - 1); mo.outcome = `${t.name} był(a) niewinny(a). Z puli znika 1 sztabka, alarm +1.`; if (addAlarm(s, 1, now)) return; }
      log(s, mo.outcome);
      if (s.boss === t.id) nextBoss(s);
    } else mo.outcome = `Wniosek odrzucony (${yes} za, potrzeba więcej niż ${voters / 2}).`;
    s.deadline = now + Math.max(15000, mo.pausedLeft || 0); mo.closed = true;
  }

  function resolveFinal(s) {
    const tally = {}; Object.values(s.final.votes).forEach(v => tally[v] = (tally[v] || 0) + 1);
    const max = Math.max(0, ...Object.values(tally)); let top = Object.keys(tally).filter(k => tally[k] === max);
    if (top.length > 1) { const bv = s.final.votes[s.final.boss]; top = top.includes(bv) ? [bv] : []; }
    const m = mole(s); const caught = top.length === 1 && top[0] === m.id && (!is4(s) || max >= 2);
    s.final.tally = tally;
    if (caught) endGame(s, 'crew', `Skarbiec otwarty, a ${m.name} został(a) wskazany(a) jako kret.`);
    else endGame(s, 'mole', `Skarbiec otwarty, ale kret (${m.name}) uciekł z całym łupem.`);
  }

  // akcje graczy
  function act(s, pid, a, now) {
    const isHost = pid === s.hostPid; const me = P(s, pid);
    if (a.a === 'settings' && isHost && s.phase === 'lobby') { const st = a.settings || {}; if (['full', 'short'].includes(st.length)) s.settings.length = st.length; if (DIFF[st.diff]) s.settings.diff = st.diff; if ([0, 1, 2].includes(st.questions)) s.settings.questions = st.questions; return; }
    if (a.a === 'start' && isHost && s.phase === 'lobby') return startGame(s, now);
    if (a.a === 'kick' && isHost && s.phase === 'lobby') { s.players = s.players.filter(p => p.id !== a.id); return; }
    if (a.a === 'force' && isHost) return force(s, now);
    if (a.a === 'restart' && isHost && s.phase === 'end') { s.phase = 'lobby'; s.players.forEach(p => { p.role = null; p.ghost = false; }); s.result = null; s.report = null; s.final = null; s.lastVote = null; s.log = []; s.narada = null; s.plan = null; return; }
    if (!me) return;
    switch (s.phase) {
      case 'roles': if (a.a === 'ready') { s.ready[pid] = true; if (s.players.filter(p => p.connected).every(p => s.ready[p.id])) toPlan(s); } return;
      case 'plan': {
        if (a.a !== 'plan' || pid !== s.boss) return;
        const L = s.layers[s.cur]; const sq = [...new Set(a.squad || [])].filter(id => P(s, id) && !P(s, id).ghost);
        if (sq.length !== Math.min(L.size, active(s).length)) return { err: `Wybierz dokładnie ${L.size} osoby.` };
        s.plan = { squad: sq, route: a.route === 'loud' ? 'loud' : 'quiet' }; s.votes = {}; s.phase = 'vote'; return;
      }
      case 'vote': {
        if (a.a !== 'vote' || me.ghost) return; s.votes[pid] = !!a.v;
        if (connectedActive(s).every(p => s.votes[p.id] != null)) resolveVote(s, now); return;
      }
      case 'prep': { const m = mole(s); if (a.a === 'sabot' && m && m.id === pid && s.plan.squad.includes(pid)) s.prep.sabot = !!a.use; return; }
      case 'action': {
        if (a.a === 'van') { if (s.plan.squad.includes(pid) || s.vanMsgs.some(x => x.from === pid)) return; s.vanMsgs.push({ from: pid, text: String(a.text || '').slice(0, 60) }); return; }
        const G = GAMES[s.mg.type]; G.act(s.mg, pid, a, { squad: s.plan.squad, name: id => nameOf(s, id) });
        if (s.mg.done) finishAction(s, now); return;
      }
      case 'narada': {
        const n = s.narada;
        if (a.a === 'ready') { n.ready[pid] = true; if (!n.motion || n.motion.closed) { if (connectedActive(s).every(p => n.ready[p.id])) afterNarada(s, now); } return; }
        if (a.a === 'accuse' && !me.ghost && !n.used && !is4(s) && s.ejections < 2) {
          const t = P(s, a.target); if (!t || t.ghost || t.id === pid) return;
          n.used = true; n.motion = { by: pid, target: t.id, votes: {}, pausedLeft: s.deadline - now, closed: false }; s.deadline = now + MOTION_MS; n.ready = {}; return;
        }
        if (a.a === 'ejvote' && n.motion && !n.motion.closed && !me.ghost) { n.motion.votes[pid] = !!a.v; if (connectedActive(s).every(p => n.motion.votes[p.id] != null)) resolveMotion(s, now); }
        return;
      }
      case 'final': {
        if (a.a !== 'final' || !P(s, a.target) || a.target === pid) return;
        s.final.votes[pid] = a.target; if (s.players.filter(p => p.connected).every(p => s.final.votes[p.id])) resolveFinal(s); return;
      }
    }
  }

  function resolveVote(s, now) {
    const voters = active(s).length; const yes = Object.values(s.votes).filter(Boolean).length;
    const ok = yes > voters / 2;
    s.lastVote = { boss: nameOf(s, s.boss), squad: s.plan.squad.map(id => nameOf(s, id)), route: s.plan.route, ok, votes: Object.keys(s.votes).map(id => ({ name: nameOf(s, id), v: s.votes[id] })) };
    if (ok) { s.rejects = 0; startPrep(s, now); }
    else { s.rejects++; if (s.rejects % 3 === 0) { log(s, 'Trzeci odrzucony plan z rzędu – alarm +1.'); if (addAlarm(s, 1, now)) return; } nextBoss(s); toPlan(s); }
  }

  function force(s, now) {
    if (s.phase === 'roles') return toPlan(s);
    if (s.phase === 'vote') return resolveVote(s, now);
    if (s.phase === 'narada') { if (s.narada.motion && !s.narada.motion.closed) return resolveMotion(s, now); return afterNarada(s, now); }
    if (s.phase === 'final') return resolveFinal(s);
    if (s.phase === 'prep') return startAction(s, now);
    if (s.phase === 'action') return finishAction(s, now);
  }

  function tick(s, now) {
    if (s.deadline == null || now < s.deadline) return false;
    if (s.phase === 'prep') startAction(s, now);
    else if (s.phase === 'action') finishAction(s, now);
    else if (s.phase === 'narada') { if (s.narada.motion && !s.narada.motion.closed) resolveMotion(s, now); else afterNarada(s, now); }
    else if (s.phase === 'final') resolveFinal(s);
    else return false;
    return true;
  }

  // widoki
  function common(s, now) {
    const okN = s.layers.filter(l => l.status === 'ok').length, failN = s.layers.filter(l => l.status === 'fail').length;
    const v = {
      phase: s.phase, settings: s.settings, tableMode: s.tableMode, remaining: s.deadline ? Math.max(0, s.deadline - now) : null,
      players: s.players.map(p => ({ id: p.id, name: p.name, ghost: p.ghost, connected: p.connected, revealed: (p.ghost || s.phase === 'end') ? p.role : null, boss: p.id === s.boss })),
      layers: s.layers.map(l => ({ name: l.name, type: l.type, label: TYPE_LABEL[l.type], value: l.value, size: l.size, status: l.status })),
      cur: s.cur, alarm: s.alarm, alarmMax: alarmMax(s), pool: s.pool, rejects: s.rejects, boss: s.boss, bossName: nameOf(s, s.boss),
      okN, failN, need: need(s), failLimit: failLimit(s), patrol: s.alarm >= 3, four: is4(s), ejectionsLeft: is4(s) ? 0 : 2 - s.ejections,
      lastVote: s.lastVote, report: s.report, log: s.log.slice(-6), result: s.result, hostPid: s.hostPid
    };
    if (s.plan && ['vote', 'prep', 'action'].includes(s.phase)) v.plan = { squad: s.plan.squad, names: s.plan.squad.map(id => nameOf(s, id)), route: s.plan.route };
    if (s.phase === 'vote') v.voted = Object.keys(s.votes);
    if (s.phase === 'action' && s.mg) v.mgInfo = { id: s.mg.id, type: s.mg.type, time: s.mg.time, elapsed: now - s.mg.startedAt };
    if (s.phase === 'narada') { const n = s.narada; v.narada = { ready: Object.keys(n.ready), used: n.used }; if (n.motion) v.narada.motion = { by: nameOf(s, n.motion.by), target: n.motion.target, targetName: nameOf(s, n.motion.target), voted: Object.keys(n.motion.votes), closed: n.motion.closed, outcome: n.motion.outcome || null, votes: n.motion.closed ? Object.keys(n.motion.votes).map(id => ({ name: nameOf(s, id), v: n.motion.votes[id] })) : null }; }
    if (s.phase === 'final') v.finalVoted = Object.keys(s.final.votes);
    if (s.phase === 'end' && s.final && s.final.tally) v.finalTally = Object.keys(s.final.tally).map(id => ({ name: nameOf(s, id), n: s.final.tally[id] }));
    if (s.phase === 'end') v.roles = s.players.map(p => ({ name: p.name, role: p.role }));
    return v;
  }

  function viewFor(s, pid, now) {
    const v = common(s, now); const me = P(s, pid);
    if (!me) return v;
    v.me = { id: pid, name: me.name, role: s.phase === 'lobby' ? null : me.role, ghost: me.ghost, isHost: pid === s.hostPid, tokens: me.role === 'mole' ? s.tokens : null };
    if (s.phase === 'vote') v.myVote = s.votes[pid];
    if (s.phase === 'roles') v.ready = !!s.ready[pid];
    if (s.phase === 'prep') { v.inSquad = s.plan.squad.includes(pid); if (me.role === 'mole' && v.inSquad && s.tokens > 0) v.canSabot = { on: !!s.prep.sabot, desc: SABOT_DESC[s.layers[s.cur].type] }; }
    if (s.phase === 'action' && s.mg) {
      const inSq = s.plan.squad.includes(pid); v.inSquad = inSq; const ctx = { squad: s.plan.squad, name: id => nameOf(s, id) };
      if (inSq) { v.mg = GAMES[s.mg.type].view(s.mg, pid, ctx); v.vanMsgs = s.vanMsgs.map(m => ({ from: nameOf(s, m.from), text: m.text })); }
      else { const vp = s.mg.vanPeek; v.van = { peek: typeof vp === 'string' ? vp : `Kamera gracza ${nameOf(s, vp.pid)} obraca się co ${vp.P} s.`, sent: s.vanMsgs.some(m => m.from === pid), squad: s.plan.squad.map(id => ({ id, name: nameOf(s, id) })) }; }
      if (me.role === 'mole') v.molePeek = s.mg.molePeek;
    }
    if (s.phase === 'narada') { v.myReady = !!s.narada.ready[pid]; if (s.narada.motion) v.myEjVote = s.narada.motion.votes[pid]; }
    if (s.phase === 'final') v.myFinal = s.final.votes[pid] || null;
    return v;
  }
  const SABOT_DESC = {
    sejf: 'Jedna wskazówka u losowego członka składu zostanie przekłamana.',
    wiercenie: 'Po zatwierdzeniu przedział przesunie się o 1 w niekorzystną stronę.',
    kamery: 'Kamera losowego członka składu pokaże obraz przesunięty o 1 sekundę.',
    os: 'Podpowiedź losowego członka składu zostanie przekłamana.'
  };

  const API = { createGame, addPlayer, act, tick, viewFor, tableView: (s, now) => common(s, now), away, makeRng, GAMES, SQUAD, TYPE_LABEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SkokEngine = API;
})(typeof self !== 'undefined' ? self : this);
