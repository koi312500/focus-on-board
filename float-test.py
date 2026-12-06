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
        self.wfile.write(f'<aside style="width:300px"><h2>AAR360</h2><div>ICN</div><div>Seoul</div><div>NRT</div><div>Tokyo</div><div>ETD 12:00 UTC</div><div id="time">ESTIMATED 12:08 AM</div><div id="journey">641 km, 00:50 ago<br>4,061 km, in 05:15</div><div id="phase">Calibrated altitude 35,000 ft<br>Ground speed 300 kt</div></aside>'.encode())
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
    assert label('status')=='집중 중'
    assert '641 km' in label('distance') and '4,061 km' in label('distance')
    assert '315분' in label('target')
    assert 'ICN' in label('route') and 'NRT' in label('route')
    assert not d.find_elements('id','setup')
    d.save_screenshot(browser+'-journey.png')
    d.switch_to.window(page)
    assert not d.find_elements('tag name','flight-focus-card')
    d.switch_to.window(popup)
    el('overlay').click()
    assert '300 kt (556 km/h)' in label('motion') and '35,000 ft (10.67 km)' in label('motion')
    d.switch_to.window(page)
    card=wait.until(lambda _:d.find_element('tag name','flight-focus-card'))
    assert card.rect['width']>200 and card.rect['height']>150,card.rect
    card.screenshot(browser+'-speed.png')
    from selenium.webdriver.common.action_chains import ActionChains
    wait=WebDriverWait(d,6)
    height=card.rect['height']
    ActionChains(d).move_to_element_with_offset(card,128,-int(height/2)+28).click().perform()
    wait.until(lambda _:card.rect['height']<100)
    ActionChains(d).move_to_element_with_offset(card,128,0).click().perform()
    wait.until(lambda _:card.rect['height']>150)
    before=card.rect['x']
    ActionChains(d).move_to_element_with_offset(card,-70,-int(height/2)+28).click_and_hold().move_by_offset(-80,25).release().perform()
    assert card.rect['x']<before-40
    print('PASS fold and drag',browser,flush=True)
    ActionChains(d).move_to_element_with_offset(card,68,int(height/2)-33).click().perform()
    time.sleep(1.5)
    print('after float',browser,len(d.window_handles),js("return [!!window.documentPictureInPicture?.window,document.querySelector('flight-focus-card')===null]"),flush=True)
    if js('return !!window.documentPictureInPicture?.window'):
        assert js("return documentPictureInPicture.window.document.querySelector('flight-focus-card').offsetHeight>100")
        js("documentPictureInPicture.window.close()")
        wait.until(lambda _:js("return !!document.querySelector('flight-focus-card')"))
        print('PASS PIP and return',browser)
    else: assert len(d.window_handles)==3
finally:
    d.quit()
    srv.shutdown()
