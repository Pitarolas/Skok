// Symulacja partii z botami: node test/sim.js [liczba_partii]
const E = require('../engine.js');
const N = +process.argv[2] || 300;
const stats = { crew: 0, mole: 0, reasons: {}, honestFails: 0, fails: 0, layers: 0, ok: 0, byType: {} };
function bot(s, now, rng) {
  const ids = s.players.map(p => p.id);
  for (const id of ids) {
    const v = E.viewFor(s, id, now); const me = v.me; if (!me) continue;
    const r = () => rng();
    switch (v.phase) {
      case 'roles': E.act(s, id, { a: 'ready' }, now); break;
      case 'plan': if (v.boss === id) { const L = v.layers[v.cur]; const act = v.players.filter(p => !p.ghost).map(p => p.id); const sq = act.sort(() => r() - 0.5).slice(0, L.size); E.act(s, id, { a: 'plan', squad: sq, route: r() < 0.5 ? 'quiet' : 'loud' }, now); } break;
      case 'vote': if (!me.ghost && v.myVote == null) E.act(s, id, { a: 'vote', v: r() < 0.7 }, now); break;
      case 'prep': if (v.canSabot) E.act(s, id, { a: 'sabot', use: r() < 0.6 }, now); break;
      case 'action':
        if (v.mg) {
          const t = s.mg.type; const mg = s.mg;
          if (t === 'sejf') { if (r() < 0.3) E.act(s, id, { a: 'code', code: r() < 0.5 ? mg.code.join('') : Array.from({ length: mg.D }, () => Math.floor(r() * 10)).join('') }, now); }
          if (t === 'wiercenie') { E.act(s, id, { a: 'power', v: Math.floor(r() * 6) }, now); E.act(s, id, { a: 'lock' }, now); }
          if (t === 'kamery') { const w = 5 + r() * 30; E.act(s, id, { a: 'loop', t: w }, now); }
          if (t === 'os') { E.act(s, id, { a: 'num', v: mg.a * (0.8 + r() * 0.4) }, now); E.act(s, id, { a: 'lock' }, now); }
        } else if (v.van && !v.van.sent) E.act(s, id, { a: 'van', text: 'Spieszcie się' }, now);
        break;
      case 'narada':
        if (v.narada.motion && !v.narada.motion.closed) { if (v.myEjVote == null && !me.ghost) E.act(s, id, { a: 'ejvote', v: r() < 0.5 }, now); }
        else if (!v.narada.used && r() < 0.05 && !me.ghost) { const t = v.players.filter(p => !p.ghost && p.id !== id); E.act(s, id, { a: 'accuse', target: t[Math.floor(r() * t.length)].id }, now); }
        else E.act(s, id, { a: 'ready' }, now);
        break;
      case 'final': if (!v.myFinal) { const t = v.players.filter(p => p.id !== id); E.act(s, id, { a: 'final', target: t[Math.floor(r() * t.length)].id }, now); } break;
    }
    if (s.phase === 'end') return;
  }
}
const rng = E.makeRng(42);
for (let g = 0; g < N; g++) {
  const n = 4 + (g % 4);
  const s = E.createGame({ seed: g + 1, hostPid: 'p0' });
  for (let i = 0; i < n; i++) E.addPlayer(s, 'p' + i, 'Gracz' + i);
  s.settings.length = g % 5 === 0 ? 'short' : 'full'; s.settings.questions = g % 3; s.settings.diff = ['calm', 'normal', 'brutal'][g % 3];
  let now = 1000; E.act(s, 'p0', { a: 'start' }, now);
  let steps = 0;
  while (s.phase !== 'end' && steps++ < 5000) {
    const before = JSON.stringify([s.phase, s.cur, s.deadline]);
    bot(s, now, rng);
    now += 1000; E.tick(s, now);
    if (s.phase === 'action' && s.mg && steps % 7 === 0) { /* czas leci */ }
  }
  if (s.phase !== 'end') { console.log('ZAWIESZENIE', g, s.phase, s.cur); process.exit(1); }
  stats[s.result.winner]++; stats.reasons[s.result.reason.split(' ')[0]] = (stats.reasons[s.result.reason.split(' ')[0]] || 0) + 1;
  JSON.stringify(s); // musi się serializować
}
console.log(JSON.stringify(stats, null, 1));

// sprawdzenie generatorów minigier
const G = E.GAMES;
let sejfBad = 0, kamBad = 0;
for (let i = 0; i < 200; i++) {
  const r = E.makeRng(i + 7); const squad = ['a', 'b', 'c'].slice(0, 2 + (i % 2));
  const mg = G.sejf.create({ rng: r, squad, route: i % 2 ? 'quiet' : 'loud', state: { usedQ: [] }, time: 120000 });
  const total = Object.values(mg.hold).flat().length; if (total < 2 || Object.values(mg.hold).some(l => !l.length)) sejfBad++;
  const k = G.kamery.create({ rng: r, squad, route: i % 2 ? 'quiet' : 'loud', state: {}, time: 45000 });
  let found = false; for (let t = 5; t < 42; t += 0.05) if (Object.values(k.cams).every(c => E.away(c, t))) { found = true; break; }
  if (!found) kamBad++;
}
console.log('sejf bez wskazówek:', sejfBad, '| kamery bez wspólnego okna:', kamBad);
const mg = G.sejf.create({ rng: E.makeRng(5), squad: ['a', 'b', 'c'], route: 'loud', state: {}, time: 1 });
console.log('Przykład Sejfu, kod', mg.code.join(''), JSON.stringify(mg.hold, null, 1));
