# Test w przeglądarce: ekran stołu + 5 graczy w trybie lokalnym (?local), sterowanie przez prawdziwe UI.
import sys, time, subprocess, os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
os.makedirs(OUT, exist_ok=True)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
BASE = 'http://localhost:8765/'
errors = []
shots = set()

def shot(page, name):
    if name in shots: return
    shots.add(name); page.screenshot(path=f'{OUT}/{name}.png', full_page=True)

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = b.new_context()
        ctx.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        T = ctx.new_page(); T.set_viewport_size({'width': 1280, 'height': 800})
        T.on('pageerror', lambda e: errors.append('T: ' + str(e)))
        H = ctx.new_page(); H.set_viewport_size({'width': 390, 'height': 844}); H.goto(BASE + '?local'); time.sleep(0.8); shot(H, 'phone_home'); H.close()
        T.goto(BASE + '?local'); time.sleep(0.5); shot(T, 'table_home'); T.click('[data-ui=hostTable]'); time.sleep(0.5)
        code = T.evaluate('window.__skok.view.code'); print('kod', code)
        names = ['Ola', 'Bartek', 'Kasia', 'Marek', 'Zosia']
        P = []
        for n in names:
            pg = ctx.new_page(); pg.set_viewport_size({'width': 360, 'height': 780})
            pg.on('pageerror', lambda e, n=n: errors.append(n + ': ' + str(e)))
            pg.goto(BASE + f'?local&r={code}'); pg.fill('#jname', n); pg.click('[data-ui=join]'); P.append(pg)
        time.sleep(1.5)
        shot(T, 'table_lobby'); shot(P[0], 'phone_lobby')
        T.click('[data-act=\'{"a":"start"}\']'); time.sleep(0.8)
        G = lambda: T.evaluate('window.__skok.G')
        rounds = 0; t0 = time.time(); kam_done = set()
        while time.time() - t0 < 400:
            g = G(); ph = g['phase']
            if ph == 'end': break
            for i, pg in enumerate(P):
                v = pg.evaluate('window.__skok.view')
                if not v or v.get('phase') != ph: continue
                me = v['me']
                try:
                    if ph == 'roles':
                        shot(pg, 'phone_roles')
                        btn = pg.locator('[data-act=\'{"a":"ready"}\']')
                        if btn.is_enabled(): btn.click()
                    elif ph == 'plan' and v['boss'] == me['id'] and not me['ghost']:
                        shot(pg, 'phone_plan_boss')
                        L = v['layers'][v['cur']]
                        boxes = pg.locator('input[data-ui=pick]')
                        for k in range(L['size']): boxes.nth(k).check(); time.sleep(0.05)
                        if v['cur'] % 2: pg.click('[data-ui=route][data-v=loud]')
                        pg.click('[data-ui=submitPlan]')
                    elif ph == 'vote' and not me['ghost'] and v.get('myVote') is None:
                        shot(pg, 'phone_vote')
                        pg.click('[data-act=\'{"a":"vote","v":true}\']')
                    elif ph == 'prep' and v.get('canSabot'):
                        shot(pg, 'phone_prep_mole')
                        pg.click('[data-act=\'{"a":"sabot","use":true}\']')
                    elif ph == 'action':
                        mg = g['mg']; typ = mg['type']
                        if v.get('inSquad'):
                            shot(pg, 'phone_' + typ)
                            if typ == 'sejf' and i == [j for j, q in enumerate(P) if q.evaluate('window.__skok.view.inSquad')][0]:
                                pg.fill('#codeIn', ''.join(map(str, mg['code']))); pg.click('#codeBtn')
                            elif typ == 'wiercenie' and not v['mg']['locked']:
                                n = len(g['plan']['squad']); per = mg['lo'] // n; extra = mg['lo'] - per * n
                                idx = g['plan']['squad'].index(me['id']); val = min(5, per + (1 if idx < extra else 0))
                                pg.click(f'#pw [data-p="{val}"]'); time.sleep(0.1); pg.click('#lockBtn')
                            elif typ == 'os' and not v['mg']['locked']:
                                pg.fill('#numIn', str(mg['a']).replace('.', ',')); pg.click('#numBtn')
                            elif typ == 'kamery' and mg['id'] not in kam_done:
                                # znajdź wspólne okno i naciśnij wszyscy jednocześnie
                                w = T.evaluate('''(mg)=>{for(let t=Math.max(3,(Date.now()-mg.startedAt)/1000+1.5);t<mg.T-1;t+=0.05){let ok=true;for(let d=0;d<=0.3;d+=0.05){if(!Object.values(mg.cams).every(c=>SkokEngine.away(c,t+d)))ok=false;} if(ok) return t+0.1;} return null}''', mg)
                                kam_done.add(mg['id'])
                                if w is not None:
                                    wait = w - (T.evaluate('Date.now()') - mg['startedAt']) / 1000
                                    if wait > 0: time.sleep(wait)
                                    for q in P:
                                        if q.evaluate('window.__skok.view.inSquad'): q.click('#loopBtn')
                                break
                        elif v.get('van') and not v['van']['sent']:
                            shot(pg, 'phone_van'); pg.click('#vanSend')
                    elif ph == 'narada':
                        shot(pg, 'phone_narada')
                        if rounds == 1 and i == 0 and not v['narada']['used'] and not v['narada'].get('motion'):
                            pg.click('#accuseBox summary'); pg.click('[data-ui=accuse]'); shot(pg, 'phone_motion')
                        mo = v['narada'].get('motion')
                        if mo and not mo['closed']:
                            if v.get('myEjVote') is None and not me['ghost']: pg.click('[data-act=\'{"a":"ejvote","v":false}\']')
                        else:
                            btn = pg.locator('[data-act=\'{"a":"ready"}\']')
                            if btn.is_enabled(): btn.click()
                    elif ph == 'final' and not v.get('myFinal'):
                        shot(pg, 'phone_final')
                        mole = [x for x in g['players'] if x['role'] == 'mole'][0]
                        target = mole['id'] if mole['id'] != me['id'] else [x for x in g['players'] if x['id'] != me['id']][0]['id']
                        pg.click(f'[data-act=\'{{"a":"final","target":"{target}"}}\']')
                except Exception as e:
                    errors.append(f'{ph} {names[i]}: {str(e)[:200]}')
            if ph in ('action', 'narada', 'vote', 'plan'): shot(T, 'table_' + ph)
            if ph == 'narada': rounds = max(rounds, g['cur'] + 1)
            time.sleep(0.4)
        g = G(); print('faza', g['phase'], 'wynik', g.get('result'), 'warstwy', [l['status'] for l in g['layers']], 'alarm', g['alarm'])
        shot(T, 'table_end'); shot(P[0], 'phone_end')
        b.close()
finally:
    srv.terminate()
print('BŁĘDY:', len(errors)); [print(' ', e) for e in errors[:20]]
