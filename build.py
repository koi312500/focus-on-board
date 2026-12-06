from pathlib import Path
import zipfile,sys
root=Path(__file__).resolve().parent
out=Path(sys.argv[1] if len(sys.argv)>1 else root/'dist')
out.mkdir(exist_ok=True,parents=True)
files=['core.js','bg.js','ui.js','index.html','style.css','icon.png','reader.js','overlay.js','ticket.js']
for browser in ['chrome','firefox']:
    dest=out/('Focus-On-Board-'+browser)
    dest.mkdir(exist_ok=True)
    with zipfile.ZipFile(dest.with_suffix('.zip'),'w',zipfile.ZIP_DEFLATED) as z:
        for name in files+['manifest.json']:
            src=root/(browser+'.json') if name=='manifest.json' else root/'src'/name
            (dest/name).write_bytes(src.read_bytes())
            z.write(src,name)
with zipfile.ZipFile(out/'Focus-On-Board-source.zip','w',zipfile.ZIP_DEFLATED) as z:
    for name in ['src/'+f for f in files]+['docs/arrival.png','docs/discord.png','LICENSE','.gitignore','chrome.json','firefox.json','build.py','test.cjs','README.md','smoke.py','test-bg.cjs','test-watch.cjs','fixture.py','float-test.py','schedule-test.py']:
        if (root/name).exists(): z.write(root/name,name)
