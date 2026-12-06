"""Local-only integration fixture. Patches a scratch copy, never a release build."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import threading,shutil,zipfile
exec(Path(__file__).with_name('smoke.py').read_text(encoding='utf8').split('\ncheck()')[0])
from datetime import datetime,timedelta
base=datetime.now().replace(second=0,microsecond=0)
times=[(base+timedelta(minutes=n)).strftime('%I:%M %p').lstrip('0') for n in [12,11,10]]
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(f'<aside style="width:300px"><h2>AAR360</h2><div style="display:flex;justify-content:space-between"><div><span style="font-size:36px">cju</span>JEJU<br>KST (UTC +09:00)</div><div><span style="font-size:36px">tae</span>DAEGU<br>KST (UTC +09:00)</div></div><div>SCHEDULED 7:15 PM</div><div>ACTUAL 7:02 PM</div><div id="time">ESTIMATED 12:08 AM</div><div id="journey">641 km, 00:50 ago<br>4,061 km, in 05:15</div><div id="phase">BAROMETRIC ALT. 5,400 ft<br>GROUND SPEED 231 kts</div></aside>'.encode())
srv=ThreadingHTTPServer(('127.0.0.1',0),Page)
threading.Thread(target=srv.serve_forever,daemon=True).start()
host='http://127.0.0.1:'+str(srv.server_port)
scratch=tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
folder=Path(shutil.copytree(folder,Path(scratch.name)/'fixture'))
manifest=json.loads((folder/'manifest.json').read_text(encoding='utf8'))
manifest['host_permissions']=['http://127.0.0.1/*']
(folder/'manifest.json').write_text(json.dumps(manifest),encoding='utf8')
def patch(file,a,b):
    p=folder/file
    code=p.read_text(encoding='utf8')
    assert a in code
    p.write_text(code.replace(a,b),encoding='utf8')
patch('ui.js','{active:true,currentWindow:true}',"{url:'http://127.0.0.1/*'}")
patch('ui.js',"tab?.url||''","tab.url.replace('"+host+"','https://www.flightradar24.com')")
patch('reader.js','identity(location.href)',"identity(location.href.replace('"+host+"','https://www.flightradar24.com'))")
patch('bg.js','sender.tab.url||sender.url',"(sender.tab.url||sender.url).replace('"+host+"','https://www.flightradar24.com')")
# Simulate already granted access on loopback, including tab lookup and reopen.
patch('ui.js',"api.permissions.request({origins:[origin]})","api.permissions.contains({origins:['http://127.0.0.1/*']})")
patch('bg.js',"const address=s.map","const address=s.map.replace('https://www.flightradar24.com','"+host+"')")
patch('bg.js',"const origin=new URL(address).origin+'/*'","const origin='http://127.0.0.1/*'")
patch('bg.js',"  const m=/^https:", "  if(url)url=url.replace('"+host+"','https://www.flightradar24.com')\n  const m=/^https:")
# Exercise real PNG encoding and multipart assembly entirely inside a temporary build.
patch('bg.js',"const {state={}} = await api.storage.local.get('state')","const {state={}} = await api.storage.local.get('state'); if(msg.type==='bind')state.hookHost='discord.com'")
patch('bg.js',"const u=hookURL(endpoint)","const u=hookURL('https://discord.com/api/webhooks/test/offline')")
patch('bg.js',"!await api.permissions.contains(hookPermission(u))","false")
patch('bg.js',"result=await fetch(u.href","result=await offlineReceiver(u.href")
with (folder/'bg.js').open('a',encoding='utf8') as file:
    file.write("""
async function offlineReceiver(url,opts){
 const form=opts.body
 const payload=JSON.parse(form.get('payload_json'))
 const file=form.get('files[0]')
 const card=payload.embeds[0]
 if(!card.url || card.fields.length!==(card.title.includes('집중 시작')?6:3))throw Error()
 if(!card.title.includes('CJU → TAE') || !card.image.url.endsWith(file.name) || file.type!=='image/png' || file.size<3000)throw Error()
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes[0]!==137 || bytes[1]!==80)throw Error()
 return {ok:true,json:async()=>({id:'123456789012345678',channel_id:'223456789012345678',guild_id:'323456789012345678'})}
}
""")
expectation = "s.actualArrival !== '9:37 PM'" if chrome else "!s.detectedAt || s.actualArrival"
patch('ticket.js','  const c=new OffscreenCanvas',f'  if(s.landed && ({expectation}))throw Error()\n  const c=new OffscreenCanvas')
with zipfile.ZipFile(folder.with_suffix('.zip'),'w') as z:
    for p in folder.iterdir():z.write(p,p.name)
d=launch()
try:
    wait=WebDriverWait(d,48)
    js=d.execute_script
    def el(id):return d.find_element('id',id)
    def label(id):return el(id).text
    if chrome:
        url=wait.until(lambda _:next((t['url'] for t in d.execute_cdp_cmd('Target.getTargets',{})['targetInfos'] if t['url'].endswith('/bg.js')),None)).replace('bg.js','index.html')
        d.get(url)
    else:
        url='moz-extension://f2f34725-c38f-4427-bbfa-b9139a2182fa/index.html'
        with d.context(d.CONTEXT_CHROME):
            js("gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})",url)
        wait.until(lambda _:d.current_url==url)
    popup=d.current_window_handle
    d.switch_to.new_window('tab')
    page=d.current_window_handle
    d.get(host+'/AAR360/3abc1234')
    def update(code):
        d.switch_to.window(page)
        js(code)
        d.switch_to.window(popup)
    d.switch_to.window(popup)
    el('link').click()
    wait.until(lambda _: '12:08 AM' in label('arrival'))
    wait.until(lambda _: '시작 전송 완료' in label('enabled'))
    assert label('status')=='집중 중'
    assert '4,702 km' in label('distance')
    assert '641 km' in label('distance') and '4,061 km' in label('distance')
    assert '315분' in label('target')
    assert 'CJU' in label('route') and 'TAE' in label('route')
    assert not d.find_elements('id','setup')
    d.save_screenshot(browser+'-journey.png')
    d.switch_to.window(page)
    assert not d.find_elements('tag name','flight-focus-card')
    d.switch_to.window(popup)
    el('overlay').click()
    assert '231 kt' in label('motion') and '5,400 ft' in label('motion')
    d.switch_to.window(page)
    card=wait.until(lambda _:d.find_element('tag name','flight-focus-card'))
    assert card.rect['width']>200 and card.rect['height']>150,card.rect
    d.save_screenshot(browser+'-card.png')
    d.switch_to.window(popup)
    el('unlink').click()
    wait.until(lambda _: el('link').is_displayed())
    el('link').click()
    wait.until(lambda _: el('unlink').is_displayed() or label('error'))
    assert not label('error'),label('error')
    assert len(d.window_handles)==2
    d.switch_to.window(page)
    assert len(d.find_elements('tag name','flight-focus-card'))==1
    d.close()
    d.switch_to.window(popup)
    wait.until(lambda _: el('link').is_displayed())
    el('link').click()
    wait.until(lambda _: el('unlink').is_displayed() or label('error'))
    assert not label('error'),label('error')
    page=next(h for h in d.window_handles if h!=popup)
    d.switch_to.window(page)
    card=wait.until(lambda _:d.find_element('tag name','flight-focus-card'))
    from selenium.webdriver.common.action_chains import ActionChains
    assert card.rect['height']>150
    d.switch_to.window(popup)
    print('PASS overlay, reuse, reopen',browser,flush=True)
    wait.until(lambda _:label('status')=='집중 중')
    assert 'CJU' in label('route') and 'TAE' in label('route')
    el('pause').click()
    wait.until(lambda _: '기내식 먹는 중' in label('status'))
    paused=label('clock')
    time.sleep(1.3)
    d.refresh()
    wait.until(lambda _: '기내식 먹는 중' in label('status'))
    assert label('clock')==paused
    d.save_screenshot(browser+'-break.png')
    el('pause').click()
    wait.until(lambda _:label('status')=='집중 중')
    reading='BAROMETRIC ALT. 0 ft · Ground speed 120 kt' if chrome else 'BAROMETRIC ALT. 450 ft · Ground speed 0 kt'
    reading=reading.replace(' · ',r'\n')
    update(f"document.querySelector('#phase').innerText='{reading}';document.querySelector('#journey').innerText='4,690 km, 05:55 ago 12 km, in 00:02';document.querySelector('#time').innerText='ETA {times[1]}'")
    wait.until(lambda _: '재확인 중' in label('motion'))
    if chrome:
        update("document.querySelector('#time').innerText='ACTUAL ARRIVAL 9:37 PM'")
    assert times[1] in label('arrival')
    assert label('status')=='집중 중'
    assert '3초' in label('mode')
    d.save_screenshot(browser+'-zero.png')
    wait.until(lambda _: '1건' in label('count'))
    wait.until(lambda _: '종료 전송 완료' in label('enabled'))
    el('count').click()
    wait.until(lambda _: '착륙했어요!!' in d.find_element('tag name','ol').text)
    assert ('고도 0' if chrome else '속도 0') in d.find_element('tag name','ol').text
    print('PASS independent automatic stop',browser)
    print('PASS simulated flight',browser)
except Exception:
    print(d.find_element('tag name','body').text)
    raise
finally:
    d.quit()
    srv.shutdown()
