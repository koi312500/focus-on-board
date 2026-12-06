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
        self.wfile.write(f'<aside style="width:300px"><h2>JJA141</h2><div style="display:flex;justify-content:space-between"><div><span style="font-size:36px">gmp</span>SEOUL<br>KST (UTC +09:00)</div><div><span style="font-size:36px">cju</span>JEJU<br>KST (UTC +09:00)</div></div><div>SCHEDULED 8:25 PM</div><div id="time">SCHEDULED 9:40 PM</div><div id="journey">1 km, N/A<br>450 km, N/A</div><div id="phase">BAROMETRIC ALT. 0 ft<br>GROUND SPEED 3 kts</div></aside>'.encode())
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
 if(card.title.includes('집중 시작') && (card.fields[3].value!=='0 km' || card.fields[4].value!=='451 km'))throw Error()
 if(!card.url || card.fields.length!==(card.title.includes('집중 시작')?6:3))throw Error()
 if(!card.title.includes('GMP → CJU') || !card.image.url.endsWith(file.name) || file.type!=='image/png' || file.size<3000)throw Error()
 if(card.title.includes('집중 시작') && (!card.title.includes('(예상)') || card.fields[0].value!=='8:25 PM' || card.fields[1].value!=='9:40 PM' || card.fields[2].value!=='451 km'))throw Error()
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(bytes[0]!==137 || bytes[1]!==80)throw Error()
 return {ok:true,json:async()=>({id:'123456789012345678',channel_id:'223456789012345678',guild_id:'323456789012345678'})}
}
""")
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
    d.get(host+'/JJA141/3abc1234')
    def update(code):
        d.switch_to.window(page)
        js(code)
        d.switch_to.window(popup)
    d.switch_to.window(popup)
    el('link').click()
    wait.until(lambda _: '9:40 PM' in label('arrival'))
    wait.until(lambda _: '시작 전송 완료' in label('enabled'))
    assert '예상' in label('arrival') and '8:25 PM' in label('route')
    assert label('distance').count('451 km')==2 and '비행 0 km' in label('distance')
    assert '분' in label('target') and label('status')=='집중 중'
    print('PASS scheduled embed and goal',browser,flush=True)
    el('overlay').click()
    d.switch_to.window(page)
    card=wait.until(lambda _:d.find_element('tag name','flight-focus-card'))
    card.screenshot(browser+'-scheduled.png')
    d.switch_to.window(popup)
    update("document.querySelector('#time').innerHTML='SCHEDULED 9:40 PM<br>ACTUAL 8:41 PM<br>ESTIMATED 9:50 PM';document.querySelector('#journey').innerHTML='20 km, 00:02 ago<br>435 km, in 01:07'")
    wait.until(lambda _: '9:50 PM' in label('arrival'))
    assert '8:41 PM' in label('route') and '예상' not in label('arrival')
    assert '455 km' in label('distance') and label('status')=='집중 중'
    print('PASS live transition',browser,flush=True)
except Exception:
    print(d.find_element('tag name','body').text)
    raise
finally:
    d.quit()
    srv.shutdown()
