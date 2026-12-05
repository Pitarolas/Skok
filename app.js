// Skok – interfejs i sieć
(function () {
  'use strict';
  const E = window.SkokEngine;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const params = new URLSearchParams(location.search);
  const LOCAL = params.has('local');
  const PREFIX = 'skok7-';
  const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const rid = n => Array.from({ length: n }, () => 'abcdefghijkmnopqrstuvwxyz23456789'[Math.floor(Math.random() * 33)]).join('');
  const ST = () => (LOCAL ? sessionStorage : localStorage);
  const store = { get(k) { try { return JSON.parse(ST().getItem(k)); } catch (e) { return null; } }, set(k, v) { try { ST().setItem(k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { ST().removeItem(k); } catch (e) { } } };

  let mode = null;          // 'host' | 'client'
  let isTable = false;
  let myPid = null;
  let lastView = null;
  let sendAct = () => { };
  let deadlineAt = null;
  const ui = { plan: null, mgKey: null, mg: null, motionTarget: null };

  // ---------- drobiazgi UI ----------
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }
  function joinUrl(code) { return location.origin + location.pathname + '?r=' + code + (LOCAL ? '&local' : ''); }
  function qrSvg(text) { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch (e) { return ''; } }
  function plural(n, a, b, c) { return n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c); }
  const routeName = r => r === 'quiet' ? 'cicha' : 'głośna';

  let wake = null;
  async function wakeLock() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } } catch (e) { } }
  document.addEventListener('pointerdown', wakeLock, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeLock(); });

  setInterval(() => {
    const c = $('#clock'); if (deadlineAt == null) { c.textContent = ''; return; }
    const ms = Math.max(0, deadlineAt - performance.now()); const s = Math.ceil(ms / 1000);
    c.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); c.classList.toggle('low', s <= 10);
  }, 200);

  // ---------- transport ----------
  function hostTransport(code, onConn, onReady, onError) {
    if (LOCAL) {
      const bc = new BroadcastChannel('skok-' + code); const conns = {};
      const mk = id => { const h = { data: [], close: [], open: [] }; return { id, open: true, send: d => bc.postMessage({ to: id, from: 'host', kind: 'data', data: d }), on: (ev, f) => h[ev] && h[ev].push(f), _e: (ev, x) => h[ev].forEach(f => f(x)), close() { } }; };
      bc.onmessage = e => { const m = e.data; if (m.to !== 'host') return; let c = conns[m.from]; if (m.kind === 'open') { if (c) return; c = conns[m.from] = mk(m.from); onConn(c); c._e('open'); return; } if (!c) return; if (m.kind === 'data') c._e('data', m.data); if (m.kind === 'close') { c._e('close'); delete conns[m.from]; } };
      setTimeout(onReady, 0); return { destroy() { bc.close(); } };
    }
    const peer = new Peer(PREFIX + code, { debug: 0 });
    peer.on('open', () => onReady()); peer.on('connection', c => onConn(c)); peer.on('error', e => onError(e));
    peer.on('disconnected', () => { setTimeout(() => { try { if (!peer.destroyed) peer.reconnect(); } catch (e) { } }, 1000); });
    return { destroy() { peer.destroy(); } };
  }
  function clientTransport(code, h) {
    if (LOCAL) {
      const id = 'c' + rid(6); const bc = new BroadcastChannel('skok-' + code); let got = false;
      bc.onmessage = e => { const m = e.data; if (m.to !== id) return; if (!got) { got = true; } if (m.kind === 'data') h.data(m.data); };
      const hello = () => { if (got) return; bc.postMessage({ to: 'host', from: id, kind: 'open' }); h.open(); setTimeout(hello, 1500); };
      setTimeout(hello, 30);
      addEventListener('pagehide', () => bc.postMessage({ to: 'host', from: id, kind: 'close' }));
      return { send: d => bc.postMessage({ to: 'host', from: id, kind: 'data', data: d }), destroy() { bc.close(); } };
    }
    const peer = new Peer({ debug: 0 }); let conn = null;
    peer.on('open', () => { conn = peer.connect(PREFIX + code, { reliable: true }); conn.on('open', h.open); conn.on('data', h.data); conn.on('close', h.close); conn.on('error', h.error); });
    peer.on('error', e => h.error(e));
    return { send: d => { if (conn && conn.open) conn.send(d); }, destroy() { try { peer.destroy(); } catch (e) { } } };
  }

  // ---------- gospodarz ----------
  let G = null, code = null, tokens = {}, conns = new Map(), hostTr = null, pushQ = false;
  function hostStart(asTable, name, resume) {
    mode = 'host'; isTable = asTable; document.body.classList.toggle('table', asTable);
    if (resume) { G = resume.G; code = resume.code; tokens = resume.tokens || {}; }
    else {
      code = Array.from({ length: 4 }, () => CH[Math.floor(Math.random() * CH.length)]).join('');
      G = E.createGame({ hostPid: asTable ? 'TABLE' : 'h', tableMode: asTable }); tokens = {};
      if (!asTable) E.addPlayer(G, 'h', name);
    }
    myPid = asTable ? 'TABLE' : 'h';
    G.players.forEach(p => { if (p.id !== 'h') p.connected = false; });
    sendAct = a => { const r = E.act(G, myPid, a, Date.now()); if (r && r.err) toast(r.err); push(); };
    let tries = 0;
    const open = () => {
      hostTr = hostTransport(code, onConn, () => { push(); }, err => {
        if (err && err.type === 'unavailable-id' && tries++ < 25) { toast('Przejmuję pokój ' + code + '…'); hostTr.destroy(); setTimeout(open, 3000); return; }
        if (err && err.type === 'peer-unavailable') return;
        toast('Problem z połączeniem: ' + (err && err.type || err));
      });
    };
    open();
    setInterval(() => { if (E.tick(G, Date.now())) push(); }, 250);
    push();
  }
  function onConn(c) {
    c.on('data', d => hostMsg(c, d));
    c.on('close', () => { const pid = conns.get(c); conns.delete(c); if (pid && ![...conns.values()].includes(pid)) { const p = G.players.find(x => x.id === pid); if (p) p.connected = false; } push(); });
  }
  function hostMsg(c, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'hello') {
      let pid = tokens[d.token];
      if (pid && !G.players.some(p => p.id === pid)) pid = null;
      if (!pid) {
        if (G.phase !== 'lobby') { c.send({ t: 'err', fatal: true, msg: 'Ta gra już trwa. Dołączyć można tylko przed startem.' }); return; }
        pid = 'p' + rid(5); const r = E.addPlayer(G, pid, d.name); if (r.err) { c.send({ t: 'err', fatal: true, msg: r.err }); return; }
        tokens[d.token] = pid;
      }
      for (const [cc, p] of conns) if (p === pid && cc !== c) conns.delete(cc);
      conns.set(c, pid); const p = G.players.find(x => x.id === pid); if (p) p.connected = true;
      c.send({ t: 'welcome', pid }); push(); return;
    }
    if (d.t === 'act') { const pid = conns.get(c); if (!pid) return; const r = E.act(G, pid, d.a || {}, Date.now()); if (r && r.err) c.send({ t: 'err', msg: r.err }); push(); }
  }
  function push() {
    if (pushQ) return; pushQ = true;
    queueMicrotask(() => {
      pushQ = false; const now = Date.now();
      for (const [c, pid] of conns) {
        if (!G.players.some(p => p.id === pid)) { try { c.send({ t: 'err', fatal: true, msg: 'Gospodarz usunął cię z pokoju.' }); } catch (e) { } conns.delete(c); continue; }
        try { c.send({ t: 'view', v: E.viewFor(G, pid, now) }); } catch (e) { }
      }
      const v = isTable ? E.tableView(G, now) : E.viewFor(G, myPid, now);
      v.code = code; render(v);
      store.set('skok-host', { code, G, tokens, asTable: isTable, t: now });
    });
  }

  // ---------- klient ----------
  let tr = null, sess = null, retryT = null;
  function clientStart(c, name) {
    mode = 'client'; const old = store.get('skok-sess');
    sess = { code: c, name, token: old && old.code === c ? old.token : rid(12) };
    store.set('skok-sess', sess); connect();
    sendAct = a => tr && tr.send({ t: 'act', a });
  }
  function connect() {
    if (tr) tr.destroy(); clearTimeout(retryT);
    if (!lastView) $('#screen').innerHTML = `<div class="card center"><h2>Łączę z pokojem ${esc(sess.code)}…</h2><p class="muted">Sprawdź, czy gospodarz ma otwartą grę.</p></div>`;
    const again = () => { clearTimeout(retryT); retryT = setTimeout(connect, 2000); };
    tr = clientTransport(sess.code, {
      open: () => tr.send({ t: 'hello', token: sess.token, name: sess.name }),
      data: d => {
        if (d.t === 'welcome') myPid = d.pid;
        else if (d.t === 'view') { d.v.code = sess.code; render(d.v); }
        else if (d.t === 'err') { if (d.fatal) { store.del('skok-sess'); if (tr) tr.destroy(); tr = null; renderHome(d.msg); } else toast(d.msg); }
      },
      close: () => { toast('Utracono połączenie. Łączę ponownie…'); again(); },
      error: e => { if (e && e.type === 'peer-unavailable') { if (!lastView) $('#screen').innerHTML = `<div class="card center"><h2>Nie widzę pokoju ${esc(sess.code)}</h2><p class="muted">Ponawiam co 2 sekundy. Sprawdź kod.</p><button class="btn sec" data-ui="home">Wróć</button></div>`; } again(); }
    });
  }

  // ---------- ekran startowy ----------
  function renderHome(msg) {
    mode = null; lastView = null; deadlineAt = null; $('#bar').hidden = true; $('#hostbar').hidden = true; document.body.classList.remove('table');
    const r = (params.get('r') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const s = store.get('skok-sess'); const h = store.get('skok-host');
    const canResume = h && h.G && h.G.phase !== 'lobby' && h.G.phase !== 'end' && Date.now() - h.t < 6 * 3600e3;
    $('#screen').innerHTML = `
      <section class="hero"><h1><span class="glow">Skok</span></h1>
      <p>Nocny napad na skarbiec pod sopockim hotelem. Ktoś z ekipy pracuje dla ochrony.</p></section>
      ${msg ? `<div class="card bad">${esc(msg)}</div>` : ''}
      ${s && s.code && !r ? `<button class="btn" data-ui="rejoin">Wróć do gry ${esc(s.code)}</button>` : ''}
      ${canResume ? `<button class="btn sec" data-ui="resume">Wznów prowadzoną grę ${esc(h.code)}</button>` : ''}
      <div class="card ${r ? 'hot' : ''}"><h3>Dołącz do gry</h3>
        <label class="f" for="jcode">Kod pokoju</label><input id="jcode" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(r)}" placeholder="np. KRBN">
        <label class="f" for="jname">Twoje imię</label><input id="jname" maxlength="16" autocomplete="nickname" value="${esc(s && s.name || '')}">
        <button class="btn" data-ui="join">Dołącz</button></div>
      <div class="card"><h3>Załóż grę</h3>
        <label class="f" for="hname">Twoje imię (jeśli grasz na tym telefonie)</label><input id="hname" maxlength="16" value="${esc(s && s.name || '')}">
        <button class="btn sec" data-ui="hostPhone">Załóż grę i graj na tym telefonie</button>
        <button class="btn sec" data-ui="hostTable">Ten ekran to stół (telewizor lub tablet)</button>
        <p class="muted small">Ekran stołu pokazuje plan budynku, alarm i raporty dla wszystkich. Telewizor: otwórz grę na tablecie lub telefonie i prześlij ekran na Chromecast w aplikacji Google Home.</p></div>
      <button class="btn sec" data-ui="rules">Zasady</button>`;
  }

  // ---------- render ----------
  function render(v) {
    lastView = v; deadlineAt = v.remaining != null ? performance.now() + v.remaining : null;
    const host = isTable || (v.me && v.me.isHost);
    $('#hostbar').hidden = !(host && !['lobby', 'end'].includes(v.phase));
    renderBar(v);
    const fn = isTable ? T[v.phase] : S[v.phase];
    if (!fn) return;
    if (v.phase !== 'action') { ui.mgKey = null; ui.mg = null; }
    fn(v);
  }
  function renderBar(v) {
    const show = v.phase !== 'lobby'; $('#bar').hidden = !show; if (!show) return;
    const p = $('#panels'); p.style.setProperty('--n', v.layers.length);
    p.innerHTML = v.layers.map((l, i) => `<div class="pnl ${l.status} ${i === v.cur && l.status === 'todo' ? 'cur' : ''}" title="${esc(l.name)}">${l.status === 'ok' ? '+' + l.value : l.status === 'fail' ? '✕' : esc(l.label)}</div>`).join('');
    $('#alarm').innerHTML = Array.from({ length: v.alarmMax }, (_, i) => `<span class="bulb ${i < v.alarm ? 'on' : ''}"></span>`).join('') + `<span class="small muted">&nbsp;alarm${v.patrol ? ' · patrol' : ''}</span>`;
    $('#loot').textContent = `Łup: ${v.pool} szt.`;
  }
  const scr = h => {
    const el = $('#screen'); if (el._h === h && el.innerHTML === el._raw) return;
    const keep = {}, sv = {}; el.querySelectorAll('details[id]').forEach(d => keep[d.id] = d.open); el.querySelectorAll('select[id]').forEach(x => sv[x.id] = x.value);
    el.innerHTML = h; el._h = h; el._raw = el.innerHTML;
    for (const id in keep) { const d = document.getElementById(id); if (d) d.open = keep[id]; }
    for (const id in sv) { const x = document.getElementById(id); if (x) x.value = sv[id]; }
  };
  const layer = v => v.layers[v.cur];
  const nm = (v, id) => { const p = v.players.find(x => x.id === id); return p ? p.name : '?'; };
  function layerLine(v) { const L = layer(v); return `<p class="muted">Poziom ${v.cur + 1} z ${v.layers.length}: <b>${esc(L.name)}</b> · ${esc(L.label)} · skład ${L.size} · wartość ${L.value} szt.</p>`; }
  function voteResult(v) {
    const lv = v.lastVote; if (!lv) return '';
    const yes = lv.votes.filter(x => x.v).length;
    return `<div class="card small"><b>${lv.ok ? 'Plan przyjęty' : 'Plan odrzucony'}</b> (${yes} za, ${lv.votes.length - yes} przeciw). Szef ${esc(lv.boss)}: ${lv.squad.map(esc).join(', ')}, trasa ${routeName(lv.route)}.<br><span class="muted">${lv.votes.map(x => esc(x.name) + (x.v ? ' za' : ' przeciw')).join(' · ')}</span></div>`;
  }
  function reportCard(r) {
    if (!r) return '';
    return `<div class="card ${r.success ? 'hot' : 'bad'}"><h2>${esc(r.layer)}: ${r.success ? 'zaliczone' : 'porażka'}</h2>
      <p class="muted">Skład: ${r.squad.map(esc).join(', ')} · trasa ${routeName(r.route)} · ${r.success ? '+' + r.value + ' szt.' : 'bez łupu'}${r.alarmAdd ? ' · alarm +' + r.alarmAdd : ''}</p>
      <ul class="plain trace">${r.trace.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      ${r.analysis ? `<p><b>${esc(r.analysis)}</b></p>` : ''}</div>`;
  }

  // ekrany telefonu
  const S = {
    lobby(v) {
      const host = v.me && v.me.isHost; const n = v.players.length; const st = v.settings;
      scr(`<div class="card center"><p class="muted">Kod pokoju</p><div class="code">${esc(v.code)}</div>
        ${host ? `<div class="qr">${qrSvg(joinUrl(v.code))}</div><p class="small muted">Niech reszta zeskanuje kod albo wpisze go na stronie gry.</p>` : ''}</div>
        <div class="card"><h3>Ekipa (${n}/7)</h3><ul class="plain">${v.players.map(p => `<li>${esc(p.name)}${p.id === (v.me && v.me.id) ? ' <span class="tag amber">ty</span>' : ''}${!p.connected ? ' <span class="tag red">rozłączony</span>' : ''}${host && p.id !== v.me.id ? `<button class="ghostbtn" style="margin-left:auto" data-act='${JSON.stringify({ a: 'kick', id: p.id })}'>Usuń</button>` : ''}</li>`).join('')}</ul></div>
        ${settingsCard(v, host)}
        ${host ? `<button class="btn" data-act='{"a":"start"}' ${n < 4 ? 'disabled' : ''}>${n < 4 ? `Potrzeba jeszcze ${4 - n} ${plural(4 - n, 'osoby', 'osób', 'osób')}` : 'Zaczynamy skok'}</button>` : '<p class="muted center">Gospodarz zaczyna grę, gdy wszyscy dołączą.</p>'}
        <button class="btn sec" data-ui="rules">Zasady</button>`);
    },
    roles(v) {
      const mole = v.me.role === 'mole';
      scr(`<h2>Twoja rola</h2><p class="muted">Przytrzymaj kartę, żeby zobaczyć rolę. Nikomu jej nie pokazuj.</p>
        <div class="card role" id="roleCard"><div id="roleIn"><p class="muted">Przytrzymaj</p></div></div>
        ${planList(v)}
        <button class="btn" data-act='{"a":"ready"}' ${v.ready ? 'disabled' : ''}>${v.ready ? 'Czekamy na resztę ekipy' : 'Znam swoją rolę'}</button>`);
      const card = $('#roleCard'), inn = $('#roleIn');
      const showR = () => { card.classList.add(mole ? 'mole' : 'crew'); inn.innerHTML = mole ? `<h2>Jesteś kretem</h2><p>Pracujesz dla ochrony. Masz ${v.me.tokens} ${plural(v.me.tokens, 'żeton', 'żetony', 'żetonów')} sabotażu i znasz część odpowiedzi. Wygrywasz, gdy napad się nie uda albo nikt cię nie wskaże w finale.</p>` : `<h2>Jesteś w ekipie</h2><p>Otwórzcie skarbiec i znajdźcie kreta. Jedno i drugie jest potrzebne do wygranej.</p>`; };
      const hideR = () => { card.classList.remove('mole', 'crew'); inn.innerHTML = '<p class="muted">Przytrzymaj</p>'; };
      card.addEventListener('pointerdown', showR); ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => card.addEventListener(e, hideR));
    },
    plan(v) {
      const L = layer(v); const boss = v.boss === v.me.id;
      if (!boss || v.me.ghost) { scr(`<h2>Szef ${esc(v.bossName)} układa plan</h2>${layerLine(v)}${v.rejects ? `<p class="muted">Odrzucone plany z rzędu: ${v.rejects}. Trzecie odrzucenie podnosi alarm.</p>` : ''}${voteResult(v)}${moleNote(v)}`); return; }
      const key = v.cur + ':' + v.rejects; if (!ui.plan || ui.plan.key !== key) ui.plan = { key, sel: [], route: 'quiet' };
      const act = v.players.filter(p => !p.ghost);
      scr(`<h2>Jesteś szefem</h2>${layerLine(v)}
        <div class="card"><h3>Skład (${ui.plan.sel.length}/${L.size})</h3>${act.map(p => `<label class="pick ${ui.plan.sel.includes(p.id) ? 'on' : ''}"><input type="checkbox" data-ui="pick" value="${esc(p.id)}" ${ui.plan.sel.includes(p.id) ? 'checked' : ''}>${esc(p.name)}${p.id === v.me.id ? ' (ty)' : ''}</label>`).join('')}</div>
        <div class="card"><h3>Trasa</h3><div class="seg"><button data-ui="route" data-v="quiet" class="${ui.plan.route === 'quiet' ? 'on' : ''}">Cicha</button><button data-ui="route" data-v="loud" class="${ui.plan.route === 'loud' ? 'on' : ''}">Głośna</button></div>
        <p class="small muted">${ui.plan.route === 'quiet' ? 'Trudniejsza minigra. Porażka: alarm +1.' : 'Łatwiejsza minigra, ale zawsze alarm +1, a porażka +2.'}</p></div>
        <button class="btn" data-ui="submitPlan" ${ui.plan.sel.length !== L.size ? 'disabled' : ''}>Przedstaw plan do głosowania</button>${voteResult(v)}${moleNote(v)}`);
    },
    vote(v) {
      const voted = v.voted || [];
      scr(`<h2>Głosowanie nad planem</h2>${layerLine(v)}
        <div class="card hot"><p>Szef <b>${esc(v.bossName)}</b> wysyła: <b>${v.plan.names.map(esc).join(', ')}</b></p><p>Trasa: <b>${routeName(v.plan.route)}</b></p></div>
        ${v.me.ghost ? '<p class="muted">Jako duch nie głosujesz nad planami.</p>' : `<div class="row"><button class="btn" data-act='{"a":"vote","v":true}'>Za</button><button class="btn no" data-act='{"a":"vote","v":false}'>Przeciw</button></div>
        <p class="center">${v.myVote == null ? 'Oddaj głos.' : 'Twój głos: <b>' + (v.myVote ? 'za' : 'przeciw') + '</b> (możesz zmienić, dopóki wszyscy nie zagłosują).'}</p>`}
        <p class="muted small">Zagłosowali: ${voted.map(id => esc(nm(v, id))).join(', ') || 'nikt'}</p>${v.rejects ? `<p class="muted small">Odrzucone plany z rzędu: ${v.rejects}.</p>` : ''}${moleNote(v)}`);
    },
    prep(v) {
      const cs = v.canSabot;
      scr(`<h2>${v.inSquad ? 'Wchodzisz do budynku' : 'Zostajesz w furgonetce'}</h2>${layerLine(v)}${voteResult(v)}
        ${cs ? `<div class="card molepeek peek"><h3>Sabotaż w tej akcji?</h3><p>${esc(cs.desc)}</p><p class="small muted">Zostało ${v.me.tokens} ${plural(v.me.tokens, 'żeton', 'żetony', 'żetonów')}.</p>
        <div class="seg"><button data-act='{"a":"sabot","use":false}' class="${!cs.on ? 'on' : ''}">Nie</button><button data-act='{"a":"sabot","use":true}' class="${cs.on ? 'on' : ''}">Tak</button></div></div>` : `<div class="card"><p>Za chwilę akcja. ${v.inSquad ? 'Każdy w składzie zobaczy tylko część informacji – czytajcie je sobie na głos.' : 'W furgonetce dostaniesz podgląd i jedną wiadomość dla składu.'}</p></div>`}`);
    },
    action(v) { mountAction(v); },
    narada(v) {
      const n = v.narada; const mo = n.motion; const me = v.me;
      let motion = '';
      if (mo && !mo.closed) {
        motion = `<div class="card hot"><h3>Wniosek o wyrzucenie</h3><p>${esc(mo.by)} chce wyrzucić <b>${esc(mo.targetName)}</b>.</p>${me.ghost ? '<p class="muted">Duchy nie głosują.</p>' : `<div class="row"><button class="btn" data-act='{"a":"ejvote","v":true}'>Wyrzucić</button><button class="btn no" data-act='{"a":"ejvote","v":false}'>Zostaje</button></div><p class="center">${v.myEjVote == null ? '' : 'Twój głos: <b>' + (v.myEjVote ? 'wyrzucić' : 'zostaje') + '</b>'}</p>`}<p class="small muted">Zagłosowało: ${mo.voted.length}</p></div>`;
      } else if (mo && mo.closed) {
        motion = `<div class="card ${mo.outcome && mo.outcome.includes('KRET') ? 'hot' : ''}"><h3>Wynik wniosku</h3><p>${esc(mo.outcome)}</p><p class="small muted">${(mo.votes || []).map(x => esc(x.name) + (x.v ? ' za' : ' przeciw')).join(' · ')}</p></div>`;
      } else if (!n.used && v.ejectionsLeft > 0 && !me.ghost) {
        const others = v.players.filter(p => !p.ghost && p.id !== me.id);
        motion = `<details class="card" id="accuseBox"><summary>Złóż wniosek o wyrzucenie (zostało ${v.ejectionsLeft} w grze)</summary><p class="small muted">Trafienie demaskuje kreta. Pomyłka kosztuje sztabkę i alarm +1, a niewinny zostaje duchem.</p>
          <select id="accuseSel">${others.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select><button class="btn no" data-ui="accuse">Składam wniosek</button></details>`;
      }
      const readyN = n.ready.length;
      scr(`<h2>Narada</h2>${reportCard(v.report)}${motion}
        <button class="btn sec" data-act='{"a":"ready"}' ${(mo && !mo.closed) || v.myReady ? 'disabled' : ''}>${v.myReady ? 'Czekamy na resztę' : 'Gotowy, dalej'}</button>
        <p class="muted small center">Gotowych: ${readyN}. Narada kończy się, gdy wszyscy są gotowi albo minie czas.</p>${moleNote(v)}`);
    },
    final(v) {
      const others = v.players.filter(p => p.id !== v.me.id);
      scr(`<h2>Skarbiec otwarty</h2><p>Teraz najważniejsze: kto jest kretem? Głosujecie w tajemnicy, wszyscy, także duchy.</p>
        ${others.map(p => `<button class="btn ${v.myFinal === p.id ? '' : 'sec'}" data-act='${JSON.stringify({ a: 'final', target: p.id })}'>${esc(p.name)}${p.ghost ? ' (duch)' : ''}</button>`).join('')}
        <p class="muted small center">Zagłosowało: ${(v.finalVoted || []).length} z ${v.players.filter(p => p.connected).length}.</p>`);
    },
    end(v) { scr(endHtml(v, v.me && v.me.isHost)); }
  };
  function moleNote(v) { return v.me && v.me.role === 'mole' && v.me.tokens != null && !v.me.ghost ? `<p class="small muted center">Kret: zostało ${v.me.tokens} ${plural(v.me.tokens, 'żeton', 'żetony', 'żetonów')} sabotażu.</p>` : ''; }
  function planList(v) { return `<div class="card"><h3>Plan budynku</h3><ul class="plain">${v.layers.map((l, i) => `<li><span class="tag">${i + 1}</span> ${esc(l.name)} <span class="tag amber" style="margin-left:auto">${esc(l.label)}</span><span class="tag">skład ${l.size}</span><span class="tag">${l.value} szt.</span></li>`).join('')}</ul>
    <p class="small muted">Wygrana ekipy: ${v.need} zaliczone zabezpieczenia i wskazany kret. ${v.four ? 'Wariant 4-osobowy: usterki, brak wyrzucania.' : ''}</p></div>`; }
  function settingsCard(v, host) {
    const st = v.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(([val, lab]) => `<button ${host ? `data-ui="set" data-k="${key}" data-v="${val}"` : 'disabled'} class="${String(st[key]) === String(val) ? 'on' : ''}">${lab}</button>`).join('')}</div>`;
    return `<div class="card"><h3>Ustawienia</h3>
      <label class="f">Długość</label>${seg('length', [['full', 'Pełna (5 poziomów)'], ['short', 'Krótka (3)']])}
      <label class="f">Trudność minigier</label>${seg('diff', [['calm', 'Spokojna'], ['normal', 'Normalna'], ['brutal', 'Bezlitosna']])}
      <label class="f">Poziomy z pytaniami</label>${seg('questions', [[0, '0'], [1, '1'], [2, '2']])}
      <p class="small muted">Przy 4 graczach gra przechodzi w wariant z usterkami i bez wyrzucania.</p></div>`;
  }
  function endHtml(v, host) {
    const r = v.result; const crew = r.winner === 'crew';
    return `<div class="card ${crew ? 'hot' : 'bad'} center"><h1 style="font-size:44px">${crew ? 'Ekipa wygrywa' : 'Kret wygrywa'}</h1><p>${esc(r.reason)}</p>
      <p>Łup w puli: <b>${r.pool} szt.</b>${crew ? ` · na osobę: <b>${String(r.share).replace('.', ',')} szt.</b>` : ''}</p></div>
      <div class="card"><h3>Role</h3><ul class="plain">${v.roles.map(x => `<li>${esc(x.name)} <span class="tag ${x.role === 'mole' ? 'red' : 'green'}" style="margin-left:auto">${x.role === 'mole' ? 'kret' : 'ekipa'}</span></li>`).join('')}</ul></div>
      ${v.finalTally ? `<div class="card"><h3>Głosy w finale</h3><ul class="plain">${v.finalTally.map(x => `<li>${esc(x.name)}<span style="margin-left:auto">${x.n}</span></li>`).join('')}</ul></div>` : ''}
      ${v.report ? reportCard(v.report) : ''}
      ${host ? `<button class="btn" data-act='{"a":"restart"}'>Nowa partia w tym samym składzie</button>` : '<p class="muted center">Gospodarz może zacząć nową partię.</p>'}
      <button class="btn sec" data-ui="leave">Wyjdź do menu</button>`;
  }

  // ekrany stołu
  const T = {
    lobby(v) {
      const n = v.players.length;
      scr(`<div class="tablegrid"><div><h1><span class="glow">Skok</span></h1><p>Zeskanujcie kod telefonem albo wejdźcie na stronę gry i wpiszcie:</p><div class="code" style="text-align:left;font-size:72px">${esc(v.code)}</div><div class="qr" style="margin:0;width:300px">${qrSvg(joinUrl(v.code))}</div><p class="muted small">${esc(location.host + location.pathname)}</p></div>
        <div><div class="card"><h3>Ekipa (${n}/7)</h3><ul class="plain">${v.players.map(p => `<li>${esc(p.name)}${!p.connected ? ' <span class="tag red">rozłączony</span>' : ''}<button class="ghostbtn" style="margin-left:auto" data-act='${JSON.stringify({ a: 'kick', id: p.id })}'>Usuń</button></li>`).join('') || '<li class="muted">Czekamy na graczy…</li>'}</ul></div>
        ${settingsCard(v, true)}<button class="btn" data-act='{"a":"start"}' ${n < 4 ? 'disabled' : ''}>${n < 4 ? 'Potrzeba od 4 do 7 graczy' : 'Zaczynamy skok'}</button></div></div>`);
    },
    roles(v) { scr(`<div class="tablegrid"><div><h2>Sprawdźcie swoje role</h2><p>Każdy przytrzymuje kartę na swoim telefonie. Wśród was jest kret.</p>${statusList(v)}</div><div>${planList(v)}</div></div>`); },
    plan(v) { scr(`<div class="tablegrid"><div><h2>Szef ${esc(v.bossName)} układa plan</h2>${layerLine(v)}${v.rejects ? `<p>Odrzucone plany z rzędu: <b>${v.rejects}</b>. Trzecie podnosi alarm.</p>` : ''}${voteResult(v)}</div><div>${planList(v)}${logCard(v)}</div></div>`); },
    vote(v) { scr(`<div class="tablegrid"><div><h2>Głosowanie</h2>${layerLine(v)}<div class="card hot"><p>Szef <b>${esc(v.bossName)}</b> wysyła: <b>${v.plan.names.map(esc).join(', ')}</b></p><p>Trasa: <b>${routeName(v.plan.route)}</b></p></div><p class="muted">Zagłosowało: ${(v.voted || []).length} z ${v.players.filter(p => !p.ghost).length}</p></div><div>${statusList(v)}</div></div>`); },
    prep(v) { scr(`<div class="tablegrid"><div><h2>Skład wchodzi do budynku</h2>${layerLine(v)}${voteResult(v)}</div><div>${statusList(v)}</div></div>`); },
    action(v) { scr(`<div class="tablegrid"><div><h2>Akcja: ${esc(layer(v).name)}</h2><p>Minigra: <b>${esc(layer(v).label)}</b>. W środku: <b>${v.plan.names.map(esc).join(', ')}</b>. Trasa ${routeName(v.plan.route)}.</p><p class="muted">Furgonetka może wysłać składowi po jednej wiadomości.</p></div><div>${statusList(v)}</div></div>`); },
    narada(v) {
      const mo = v.narada.motion;
      scr(`<div class="tablegrid"><div>${reportCard(v.report)}</div><div><h2>Narada</h2>${mo ? `<div class="card ${mo.closed ? '' : 'hot'}"><p>${esc(mo.by)} chce wyrzucić <b>${esc(mo.targetName)}</b>.</p>${mo.closed ? `<p><b>${esc(mo.outcome)}</b></p>` : `<p class="muted">Zagłosowało: ${mo.voted.length}</p>`}</div>` : ''}<p class="muted">Gotowych: ${v.narada.ready.length}</p>${statusList(v)}</div></div>`);
    },
    final(v) { scr(`<div class="center"><h1>Kto jest kretem?</h1><p>Skarbiec otwarty. Każdy w tajemnicy wskazuje kreta na swoim telefonie.</p><p class="code">${(v.finalVoted || []).length} / ${v.players.filter(p => p.connected).length}</p></div>`); },
    end(v) { scr(`<div class="tablegrid"><div>${endHtml(v, true)}</div><div>${logCard(v)}</div></div>`); }
  };
  function statusList(v) { return `<div class="card"><h3>Ekipa</h3><ul class="plain">${v.players.map(p => `<li>${esc(p.name)}${p.boss ? ' <span class="tag amber">szef</span>' : ''}${p.ghost ? ` <span class="tag ${p.revealed === 'mole' ? 'red' : ''}">${p.revealed === 'mole' ? 'kret' : 'duch'}</span>` : ''}${!p.connected ? ' <span class="tag red">rozłączony</span>' : ''}</li>`).join('')}</ul></div>`; }
  function logCard(v) { return v.log && v.log.length ? `<div class="card"><h3>Przebieg</h3><ul class="plain small">${v.log.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''; }

  // ---------- akcja i minigry ----------
  function mountAction(v) {
    const key = v.mgInfo.id + (v.inSquad ? ':s' : ':v');
    if (ui.mgKey !== key) {
      ui.mgKey = key; const L = layer(v);
      const head = `<h2>${esc(L.name)}</h2><p class="muted">${esc(L.label)} · trasa ${routeName(v.plan.route)} · w środku: ${v.plan.names.map(esc).join(', ')}</p>`;
      const molep = v.molePeek ? `<div class="peek molepeek"><b>Wiedza kreta:</b> ${esc(v.molePeek)}</div>` : '';
      if (v.inSquad) {
        scr(head + molep + '<div id="mgbox"></div><div id="vanfeed"></div>');
        ui.mg = MG[v.mgInfo.type]($('#mgbox'), v);
      } else {
        scr(head + `<div class="card"><h3>Furgonetka</h3><div class="peek">${esc(v.van.peek)}</div></div>` + molep + '<div id="vanbox"></div>');
        ui.mg = vanUi($('#vanbox'), v);
      }
    }
    if (ui.mg && ui.mg.update) ui.mg.update(v);
    const f = $('#vanfeed'); if (f && v.vanMsgs) f.innerHTML = v.vanMsgs.length ? `<div class="card"><h3>Z furgonetki</h3>${v.vanMsgs.map(m => `<div class="msg"><b>${esc(m.from)}:</b> ${esc(m.text)}</div>`).join('')}</div>` : '';
  }
  function vanUi(el, v) {
    const presets = ['Ufajcie: {x}', 'Uważajcie na: {x}', 'Spieszcie się', 'Zwolnijcie, coś się nie zgadza', 'Sprawdźcie swoje informacje jeszcze raz'];
    el.innerHTML = `<div class="card"><h3>Wiadomość dla składu</h3><p class="small muted">Możesz wysłać jedną. Kret też siedzi czasem w furgonetce.</p>
      <select id="vanMsg">${presets.map((p, i) => `<option value="${i}">${esc(p.replace('{x}', '…'))}</option>`).join('')}</select>
      <label class="f" for="vanWho">Kogo dotyczy</label><select id="vanWho">${v.van.squad.map(s => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('')}</select>
      <button class="btn" id="vanSend">Wyślij</button></div>`;
    $('#vanSend').onclick = () => { const p = presets[+$('#vanMsg').value]; sendAct({ a: 'van', text: p.replace('{x}', $('#vanWho').value) }); };
    return { update(v) { if (v.van && v.van.sent) { const b = $('#vanSend'); if (b) { b.disabled = true; b.textContent = 'Wiadomość wysłana'; } } } };
  }
  const MG = {
    sejf(el, v) {
      const g = v.mg;
      el.innerHTML = `<div class="card"><h3>Twoje wskazówki</h3>${g.clues.map(c => `<div class="clue">${esc(c)}</div>`).join('') || '<p class="muted">Brak wskazówek.</p>'}<p class="small muted">Kod ma ${g.D} cyfr. Po każdej próbie sejf podaje, ile cyfr stoi na swoim miejscu.</p></div>
        <div class="card"><h3>Próby</h3><ul class="plain" id="att"></ul>
        <input id="codeIn" class="digits" inputmode="numeric" maxlength="${g.D}" autocomplete="off" placeholder="${'·'.repeat(g.D)}">
        <button class="btn" id="codeBtn">Wpisz kod</button><p class="small muted">Uzgodnijcie kod przed wpisaniem. Każdy ze składu może wpisać próbę.</p></div>`;
      $('#codeBtn').onclick = () => { const c = $('#codeIn').value.replace(/\D/g, ''); if (c.length !== g.D) { toast(`Kod musi mieć ${g.D} cyfr.`); return; } sendAct({ a: 'code', code: c }); $('#codeIn').value = ''; };
      return { update(v) { const g = v.mg; $('#att').innerHTML = g.attempts.map(a => `<li><span class="digits" style="font-size:22px">${esc(a.code)}</span> <span class="muted small">${esc(a.by)}</span><span class="tag ${a.hits === g.D ? 'green' : 'amber'}" style="margin-left:auto">${a.hits} na miejscu</span></li>`).join('') || '<li class="muted">Jeszcze nic.</li>'; const left = g.maxAttempts - g.attempts.length; $('#codeBtn').textContent = `Wpisz kod (zostało ${left} ${plural(left, 'próba', 'próby', 'prób')})`; } };
    },
    wiercenie(el, v) {
      const g = v.mg;
      el.innerHTML = `<div class="card"><h3>Twoja informacja</h3><div class="clue">${esc(g.hint)}</div><p class="small muted">Każdy w tajemnicy ustawia moc wiertła od 0 do 5. Suma mocy całego składu musi trafić w przedział. Rozmawiać wolno, ustawień nikt nie widzi.</p></div>
        <div class="card"><h3>Twoja moc</h3><div class="pw" id="pw">${[0, 1, 2, 3, 4, 5].map(i => `<button data-p="${i}">${i}</button>`).join('')}</div><button class="btn" id="lockBtn">Zatwierdź</button><p class="small muted center" id="lk"></p></div>`;
      $('#pw').onclick = e => { const b = e.target.closest('[data-p]'); if (b) sendAct({ a: 'power', v: +b.dataset.p }); };
      $('#lockBtn').onclick = () => sendAct({ a: 'lock' });
      return { update(v) { const g = v.mg; document.querySelectorAll('#pw button').forEach(b => { b.classList.toggle('on', +b.dataset.p === g.power); b.disabled = g.locked; }); const lb = $('#lockBtn'); lb.disabled = g.locked; lb.textContent = g.locked ? 'Zatwierdzone' : `Zatwierdź moc ${g.power}`; $('#lk').textContent = `Zatwierdziło: ${g.lockedCount} z ${g.n}`; } };
    },
    os(el, v) {
      const g = v.mg;
      el.innerHTML = `<div class="card hot"><h3>${esc(g.q)}</h3>${g.u ? `<p class="muted">Jednostka: ${esc(g.u)}</p>` : ''}<div class="clue">${esc(g.hint)}</div><p class="small muted">Odpowiedzią ekipy jest mediana waszych liczb. Po akcji wszyscy zobaczą, kto co wpisał.</p></div>
        <div class="card"><input id="numIn" inputmode="decimal" autocomplete="off" placeholder="Twoja liczba"><button class="btn" id="numBtn">Zatwierdź odpowiedź</button><p class="small muted center" id="lk"></p></div>`;
      $('#numBtn').onclick = () => { const x = $('#numIn').value.trim(); if (!x || !isFinite(parseFloat(x.replace(',', '.')))) { toast('Wpisz liczbę.'); return; } sendAct({ a: 'num', v: x }); sendAct({ a: 'lock' }); };
      return { update(v) { const g = v.mg; if (g.locked) { $('#numIn').disabled = true; $('#numIn').value = String(g.num).replace('.', ','); $('#numBtn').disabled = true; $('#numBtn').textContent = 'Zatwierdzone'; } $('#lk').textContent = `Zatwierdziło: ${g.lockedCount} z ${g.n}`; } };
    },
    kamery(el, v) {
      const g = v.mg; const start = performance.now() - v.mgInfo.elapsed; let raf, pressedAt = null;
      el.innerHTML = `<div class="card"><p class="small muted">Widzisz tylko swoją kamerę. Pętla zadziała, jeśli cały skład naciśnie ją w tej samej chwili (rozrzut najwyżej ${v.plan.route === 'quiet' ? '0,6' : '1'} s), gdy <b>wszystkie</b> kamery są odwrócone. Zegar akcji jest wspólny – umawiajcie się na konkretną sekundę.</p>
        <div class="bigclock" id="kclk">0,0 s</div><div class="cam"><canvas id="kcv"></canvas></div><p class="center" id="kst" style="font-weight:700;margin:8px 0"></p>
        <p class="small muted">Ostatnie 12 sekund twojej kamery (od lewej do teraz):</p><div class="strip" id="kstrip"></div>
        <button class="btn loopbtn" id="loopBtn">Pętla – teraz</button><p class="small muted center" id="lk"></p></div>`;
      const cv = $('#kcv'), cx = cv.getContext('2d'), strip = $('#kstrip');
      strip.innerHTML = Array.from({ length: 24 }, () => '<i></i>').join('');
      const cells = [...strip.children];
      const cam = g.cam;
      const frame = () => {
        if (!document.body.contains(cv)) return;
        const t = (performance.now() - start) / 1000; const tt = Math.min(t, g.T);
        $('#kclk').textContent = tt.toFixed(1).replace('.', ',') + ' s';
        const W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== W * 2) { cv.width = W * 2; cv.height = H * 2; }
        cx.setTransform(2, 0, 0, 2, 0, 0); cx.clearRect(0, 0, W, H);
        const away = E.away(cam, tt); const u = ((((tt + cam.phi) % cam.P) + cam.P) % cam.P) / cam.P;
        const ang = away ? -Math.PI / 2 + Math.sin(u / cam.f * Math.PI * 2) * 0.25 : Math.PI / 2 + Math.sin(((u - cam.f) / (1 - cam.f)) * Math.PI * 2) * 0.9;
        cx.fillStyle = '#0b1a1f'; cx.fillRect(0, H * 0.55, W, H * 0.45);
        for (let i = 0; i < 7; i++) { cx.fillStyle = '#e9a53b' + (i % 2 ? '22' : '11'); cx.fillRect(W * 0.2 + i * W * 0.09, H * 0.62, W * 0.06, H * 0.3); }
        const ox = W / 2, oy = H * 0.3, len = H * 1.2;
        cx.save(); cx.translate(ox, oy); cx.rotate(ang);
        const grad = cx.createRadialGradient(0, 0, 4, 0, 0, len); grad.addColorStop(0, away ? '#e9a53b66' : '#ff4d4daa'); grad.addColorStop(1, '#0000');
        cx.fillStyle = grad; cx.beginPath(); cx.moveTo(0, 0); cx.arc(0, 0, len, -0.35, 0.35); cx.closePath(); cx.fill(); cx.restore();
        cx.fillStyle = '#c9d3d2'; cx.beginPath(); cx.arc(ox, oy, 12, 0, Math.PI * 2); cx.fill(); cx.fillStyle = away ? '#e9a53b' : '#ff4d4d'; cx.beginPath(); cx.arc(ox, oy, 5, 0, Math.PI * 2); cx.fill();
        $('#kst').textContent = away ? 'Kamera odwrócona' : 'Kamera patrzy na korytarz'; $('#kst').style.color = away ? 'var(--resin)' : '#ff8c82';
        cells.forEach((c, i) => { const ts = tt - (23 - i) * 0.5; c.style.background = ts < 0 ? '#0c1d22' : (E.away(cam, ts) ? '#e9a53b' : '#7a2a2a'); });
        if (t < g.T + 0.5) raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      $('#loopBtn').onclick = () => { const t = (performance.now() - start) / 1000; if (t > g.T) return; pressedAt = t; sendAct({ a: 'loop', t }); };
      return { update(v) { const g = v.mg; const b = $('#loopBtn'); if (g.pressed) { b.disabled = true; b.textContent = pressedAt != null ? `Naciśnięto przy ${pressedAt.toFixed(1).replace('.', ',')} s` : 'Naciśnięto'; } $('#lk').textContent = `Nacisnęło: ${g.pressedCount} z ${g.n}`; } };
    }
  };

  // ---------- zdarzenia ----------
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'); if (a && !a.disabled) { try { sendAct(JSON.parse(a.dataset.act)); } catch (err) { } return; }
    const u = e.target.closest('[data-ui]'); if (!u || u.disabled) return;
    const k = u.dataset.ui;
    if (k === 'rules') { $('#rules').showModal(); return; }
    if (k === 'home' || k === 'leave') { if (tr) tr.destroy(); tr = null; if (k === 'leave') { store.del('skok-sess'); if (mode === 'host') store.del('skok-host'); location.href = location.pathname + (LOCAL ? '?local' : ''); return; } renderHome(); return; }
    if (k === 'join') { const c = $('#jcode').value.toUpperCase().replace(/[^A-Z]/g, ''); const n = $('#jname').value.trim(); if (c.length !== 4) { toast('Kod pokoju ma 4 litery.'); return; } if (!n) { toast('Wpisz swoje imię.'); return; } clientStart(c, n); return; }
    if (k === 'rejoin') { const s = store.get('skok-sess'); clientStart(s.code, s.name); return; }
    if (k === 'hostPhone') { const n = $('#hname').value.trim(); if (!n) { toast('Wpisz swoje imię.'); return; } store.set('skok-sess', { name: n }); hostStart(false, n); return; }
    if (k === 'hostTable') { hostStart(true, null); return; }
    if (k === 'resume') { const h = store.get('skok-host'); hostStart(h.asTable, null, h); return; }
    if (k === 'set') { const st = Object.assign({}, lastView.settings); const val = u.dataset.v; st[u.dataset.k] = u.dataset.k === 'questions' ? +val : val; sendAct({ a: 'settings', settings: st }); return; }
    if (k === 'route') { ui.plan.route = u.dataset.v; render(lastView); return; }
    if (k === 'submitPlan') { sendAct({ a: 'plan', squad: ui.plan.sel, route: ui.plan.route }); return; }
    if (k === 'accuse') { const t = $('#accuseSel').value; sendAct({ a: 'accuse', target: t }); return; }
  });
  document.addEventListener('change', e => {
    if (e.target.dataset && e.target.dataset.ui === 'pick') {
      const id = e.target.value; const L = layer(lastView); const sel = ui.plan.sel;
      if (e.target.checked) { if (sel.length >= L.size) { e.target.checked = false; toast(`Skład liczy ${L.size} osoby.`); return; } sel.push(id); } else ui.plan.sel = sel.filter(x => x !== id);
      render(lastView);
    }
  });
  $('#forceBtn').onclick = () => { if (confirmForce()) sendAct({ a: 'force' }); };
  $('#rulesBtn2').onclick = () => $('#rules').showModal();
  let forceArm = 0;
  function confirmForce() { const now = Date.now(); if (now - forceArm < 3000) { forceArm = 0; return true; } forceArm = now; toast('Naciśnij jeszcze raz, żeby przejść dalej bez czekania na resztę.'); return false; }

  // ---------- start ----------
  const r = (params.get('r') || '').toUpperCase();
  const s = store.get('skok-sess');
  if (r && s && s.code === r && s.token) clientStart(s.code, s.name);
  else renderHome();
  window.__skok = { get view() { return lastView; }, get G() { return G; } };
})();
