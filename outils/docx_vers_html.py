#!/usr/bin/env python3
"""
Convertit un fichier Word (.docx) ou Markdown (.md) en page de chapitre du site.

Usage :   python outils/docx_vers_html.py  fichier.docx  1-4
          → écrit kitab-1/sub-1-4.html (le titre est pris dans assets/sommaire.js)

Prérequis : Pandoc installé (https://pandoc.org/installing.html).
"""
import re, subprocess, sys, html
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AR = re.compile(r'[؀-ۿﭐ-﷿ﹰ-﻿]')

PAGE = """<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <link rel="icon" href="../favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" sizes="32x32" href="../assets/favicon-32.png">
  <link rel="icon" type="image/png" sizes="192x192" href="../assets/icon-192.png">
  <link rel="apple-touch-icon" sizes="180x180" href="../assets/apple-touch-icon.png">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Al-Moulakhkhas">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="application-name" content="Al-Moulakhkhas">
  <meta name="theme-color" content="#17402f">
  <title>{title} — Al-Moulakhkhas Al-Fiqhi</title>
  <meta name="color-scheme" content="light dark">
  <script>(function(){{try{{var t=localStorage.getItem('fiqh_theme'),d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches),r=document.documentElement;r.dataset.theme=d?'dark':'light';var f=parseInt(localStorage.getItem('fiqh_font')||'0',10)||0;r.style.setProperty('--zoom',[.9,1,1.12,1.26,1.42][Math.max(-1,Math.min(3,f))+1])}}catch(e){{}}}})()</script>
  <link rel="manifest" href="../manifest.webmanifest">
  <link rel="preload" href="../fonts/eb-garamond-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="../fonts/amiri-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../assets/site.css">
</head>
<body data-page="chapter" data-book="{book}" data-id="{cid}">
  <div id="app"></div>

  <!-- ▼ CONTENU DU CHAPITRE ▼ -->
  <template id="chapter-content">
{content}
  </template>

  <script src="../assets/sommaire.js"></script>
  <script src="../assets/app.js"></script>
</body>
</html>
"""

def titre(cid):
    src = (ROOT / 'assets' / 'sommaire.js').read_text(encoding='utf-8')
    m = re.search(r"id:\s*'%s'\s*,\s*titleAr:\s*(?:'([^']*)'|\"([^\"]*)\")\s*,\s*titleFr:\s*(?:'([^']*)'|\"([^\"]*)\")" % re.escape(cid), src)
    if not m:
        sys.exit("Chapitre %s introuvable dans assets/sommaire.js : ajoutez-le d'abord." % cid)
    return (m.group(3) or m.group(4))

def convertir(docx):
    src = str(docx)
    cmd = ['pandoc', src, '-t', 'html', '--wrap=none']
    if src.lower().endswith(('.md', '.markdown')):
        cmd = ['pandoc', src, '-f', 'markdown+pipe_tables+footnotes-smart', '-t', 'html', '--wrap=none']
    out = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    out = out.replace('<span dir="ltr"></span>', '')
    def para(m):
        inner = m.group(2)
        txt = re.sub(r'<[^>]+>', '', inner)
        letters = re.findall(r'[^\W\d_]', html.unescape(txt))
        if letters and sum(1 for c in letters if AR.match(c)) / len(letters) > 0.6:
            return '<p class="ar"%s>%s</p>' % (m.group(1), inner)
        return m.group(0)
    out = re.sub(r'<p([^>]*)>(.*?)</p>', para, out, flags=re.S)
    return out.strip()

def ecrire(cid, content):
    book = cid.split('-')[0]
    d = ROOT / ('kitab-' + book)
    d.mkdir(exist_ok=True)
    f = d / ('sub-%s.html' % cid)
    f.write_text(PAGE.format(title=html.escape(titre(cid)), book=book, cid=cid, content=content), encoding='utf-8')
    return f

if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print('écrit :', ecrire(sys.argv[2], convertir(sys.argv[1])))
