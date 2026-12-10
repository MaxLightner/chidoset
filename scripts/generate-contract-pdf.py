"""Generate a paginated A4 PDF directly from the current website contract."""
from pathlib import Path
from bs4 import BeautifulSoup
from weasyprint import HTML
from pypdf import PdfReader
import hashlib, re

root=Path(__file__).resolve().parents[1]
site=root/'website'
source=site/'contract.html'
soup=BeautifulSoup(source.read_text(encoding='utf-8'),'html.parser')
main=soup.select_one('main.paper')
if main is None: raise RuntimeError('Contract content not found')
for n in main.select('.actions, script, style'): n.decompose()
# Keep every word and table cell from the source; only split at a clause boundary.
sections=[[],[]]
page=0
for node in main.find_all(recursive=False):
    if node.name=='h2' and node.get_text(strip=True).startswith('۴.'): page=1
    sections[page].append(str(node))
assert all(sections), 'Expected clause 4 page boundary missing'
css=(root/'scripts/contract-print.css').read_text(encoding='utf-8')
doc='<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>قرارداد خدمات چیدو</title><style>'+css+'</style></head><body>'+''.join('<section class="sheet">'+''.join(parts)+'</section>' for parts in sections)+'</body></html>'
generated=BeautifulSoup(doc,'html.parser')
assert ' '.join(main.stripped_strings)==' '.join(generated.body.stripped_strings), 'Contract text changed'
out=site/'contract.pdf'
HTML(string=doc,base_url=str(site)+'/').write_pdf(out, optimize_images=True)
reader=PdfReader(out)
assert len(reader.pages)==2, f'Expected 2 A4 pages, got {len(reader.pages)}'
for p in reader.pages:
    assert abs(float(p.mediabox.width)-595.28)<1 and abs(float(p.mediabox.height)-841.89)<1
    assert len(p.extract_text().strip())>200, 'Unexpected empty page'
print(f'Validated {len(reader.pages)} A4 pages; source content preserved; {out.stat().st_size} bytes')
