"""Selenium smoke test. Run with browser, build folder, driver path and optional browser executable."""
from selenium import webdriver
from selenium.webdriver.support.ui import WebDriverWait
from pathlib import Path
import json,sys,tempfile,time
browser,folder,driver,*binary=sys.argv[1:]
folder=Path(folder).resolve()
chrome=browser=='chrome'
temp=tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
def launch():
    if chrome:
        o=webdriver.ChromeOptions()
        o.add_experimental_option('enableExtensionTargets',True)
        o.add_argument('--remote-debugging-pipe')
        for arg in ['--headless=new','--disable-extensions-except='+str(folder),'--load-extension='+str(folder),'--user-data-dir='+temp.name,'--no-first-run','--disable-background-networking']:
            o.add_argument(arg)
        if binary:o.binary_location=binary[0]
        d=webdriver.Chrome(service=webdriver.ChromeService(driver),options=o)
    else:
        o=webdriver.FirefoxOptions()
        o.add_argument('-headless')
        o.set_preference('extensions.webextensions.uuids',json.dumps({'flight-focus@local.invalid':'f2f34725-c38f-4427-bbfa-b9139a2182fa'}))
        d=webdriver.Firefox(service=webdriver.FirefoxService(driver,service_args=['--allow-system-access']),options=o)
        d.install_addon(str(folder.with_suffix('.zip')),temporary=True)
    return d
def check(restart=False):
    d=launch()
    try:
        wait=WebDriverWait(d,10)
        js=d.execute_script
        def el(id):return d.find_element('id',id)
        def visible(id):return wait.until(lambda _:el(id).is_displayed())
        if chrome:
            url=wait.until(lambda _:next((t['url'] for t in d.execute_cdp_cmd('Target.getTargets',{})['targetInfos'] if t['url'].endswith('/bg.js')),None)).replace('bg.js','index.html')
        else:url='moz-extension://f2f34725-c38f-4427-bbfa-b9139a2182fa/index.html'
        if chrome:d.get(url)
        else:
            with d.context(d.CONTEXT_CHROME):
                js("gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})",url)
            wait.until(lambda _:d.current_url==url)
        print(browser,d.capabilities['browserVersion'],url,flush=True)
        visible('overlay')
        assert not d.find_elements('id','setup')
        assert not d.find_elements('id','edit')
        assert '꺼짐' in el('enabled').text
        if not restart:
            assert not el('overlay').is_selected()
            el('overlay').click()
            time.sleep(.4)
            d.refresh()
        visible('overlay')
        assert el('overlay').is_selected()
        el('mini').click()
        wait.until(lambda _:len(d.window_handles)>1)
        d.switch_to.window(next(h for h in d.window_handles if h!=d.window_handles[0]))
        visible('overlay')
        assert el('overlay').is_selected()
        print('PASS settings',browser,restart,flush=True)
    except Exception:
        print(d.current_url,d.find_element('tag name','body').text,flush=True)
        raise
    finally:d.quit()
check()
if chrome:
    time.sleep(2)
    check(True)
