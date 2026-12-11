#!/usr/bin/env python3
"""Put ⬢ Hexmarch, the apps' front page, at the site's root (the Launcher, Heph 2026-11-10; "Hexmarch is your table",
2026-12-11): links to the three apps, the campaigns this device holds, the referee's table server, and backup, restore
and reset of what the apps keep in the browser. The apps sit beside it in companion/, atlas/ and scribe/.

usage: (cd launcher && npm ci && npm run build) && python3 -I launcher/launcher.py <site dir>
       (after scripts/changes.py stamp, so the versions are current)
"""
import json, os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(HERE)
site = os.path.abspath(sys.argv[1])
read = lambda *p: open(os.path.join(REPO, *p), encoding='utf-8').read()
NAME = json.loads(read('site.json')).get('name', 'Hexmarch')
versions = {
    'COMPANION': json.loads(read('companion-app', 'package.json'))['version'],
    'ATLAS': read('modules', 'tools', 'ATLAS_VERSION').strip(),
    'SCRIBE': read('scribe', 'VERSION').strip(),
    'HEXMARCH': read('launcher', 'VERSION').strip(),
}
DIST = os.path.join(HERE, 'dist')
if not os.path.isfile(os.path.join(DIST, 'index.html')): sys.exit('launcher/dist/ is missing: run npm ci && npm run build in launcher/ first')
html = read('launcher', 'dist', 'index.html').replace('{{NAME}}', NAME)
for k, v in versions.items(): html = html.replace('{{' + k + '}}', v)
os.makedirs(site, exist_ok=True)
open(os.path.join(site, 'index.html'), 'w', encoding='utf-8').write(html)
shutil.copytree(os.path.join(DIST, 'assets'), os.path.join(site, 'assets'), dirs_exist_ok=True)
shutil.copy(os.path.join(HERE, 'sw.js'), os.path.join(site, 'sw.js'))
# Heph 2026-11-10: the die that was the Companion's icon is now the Launcher's (icons/launcher.svg)
shutil.copy(os.path.join(REPO, 'icons', 'launcher.svg'), os.path.join(site, 'launcher.svg'))
shutil.copy(os.path.join(REPO, 'icons', 'png', 'launcher-180.png'), os.path.join(site, 'apple-touch-icon.png'))
for n in (192, 512): shutil.copy(os.path.join(REPO, 'icons', 'png', f'launcher-{n}.png'), os.path.join(site, f'launcher-{n}.png'))
# Installable too (Heph 2026-11-11), as "⬢ Hexmarch". Its scope is the page itself, not the folder: a scope of the whole
# site would cover companion/, atlas/ and scribe/, and phones would then call those "already installed" (the Companion
# had that scope before it moved).
# No 'id' (Heph 2026-11-15): a manifest id is resolved against the ORIGIN, not the manifest's folder, so 'id': './'
# gave all three apps the same id (https://ialdabaoth.github.io/) and installing one replaced another. Without an id,
# the id is the start URL, which is each app's own folder.
json.dump({'name': f'⬢ {NAME}', 'short_name': NAME, 'description': 'Hexcrawl Campaign Manager: open the apps, switch campaigns, back up or reset this device.',
           'start_url': './index.html', 'scope': './index.html', 'display': 'standalone',
           'launch_handler': {'client_mode': ['navigate-existing', 'auto']}, 'theme_color': '#2b2118', 'background_color': '#f4ecdc',
           'icons': [{'src': 'launcher-192.png', 'sizes': '192x192', 'type': 'image/png'}, {'src': 'launcher-512.png', 'sizes': '512x512', 'type': 'image/png'},
                     {'src': 'launcher-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'}]},
          open(os.path.join(site, 'manifest.webmanifest'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'{NAME} {versions["HEXMARCH"]} -> {site}/index.html ({", ".join(f"{k.title()} {v}" for k, v in versions.items())})')
