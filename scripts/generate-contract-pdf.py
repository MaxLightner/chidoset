"""Generate the public, handwriting-ready A4 contract from current website clauses.
First-party details supplied and approved by the contract owner for publication.
"""
from pathlib import Path
from bs4 import BeautifulSoup
from weasyprint import HTML
from pypdf import PdfReader

root=Path(__file__).resolve().parents[1]
site=root/'website'
soup=BeautifulSoup((site/'contract.html').read_text(encoding='utf-8'),'html.parser')
main=soup.select_one('main.paper')
if main is None: raise RuntimeError('Contract content not found')
clauses=[]
for h in main.find_all('h2',recursive=False):
    p=h.find_next_sibling('p')
    assert p is not None
    clauses.append((h.get_text(strip=True),p.get_text(strip=True)))
assert len(clauses)==7
clauses[1]=(clauses[1][0],'نوع و مدت اشتراک، تعداد کاربران و شعب، مبلغ و شرایط توسعه اشتراک مطابق جزئیات توافق‌شده در این قرارداد تعیین می‌شود. مبالغ به تومان است. پیشنهادهای اختصاصی صرفاً با تأیید طرفین معتبرند.')
replacements={
 'مشتری معرفی‌شده در فرم سفارش':'مشتری معرفی‌شده در این قرارداد',
 'مدل‌سازی مستقل از اشتراک و بدون تخفیف جشنواره است.':'مدل‌سازی مستقل از اشتراک است.',
 'موعد ثبت‌شده در فرم سفارش':'موعد ثبت‌شده در قرارداد',
 'در فرم سفارش درج می‌شود':'در جزئیات توافق درج می‌شود',
 'در فرم سفارش ثبت می‌شود':'در جزئیات توافق ثبت می‌شود',
 'در فرم سفارش مشخص می‌شود':'در جزئیات توافق مشخص می‌شود',
 'این متن و فرم سفارش نهایی':'این قرارداد و پیوست‌های مورد تأیید طرفین'
}
clauses=[(h,p) for h,p in clauses]
for i,(h,p) in enumerate(clauses):
    for old,new in replacements.items(): p=p.replace(old,new)
    clauses[i]=(h,p)
def td(label,value='',span=1):
    return f'<td colspan="{span}"><b>{label}:</b> <span class="value">{value}</span></td>'
def row(*cells):return '<tr>'+''.join(cells)+'</tr>'
def table(*rows):return '<table class="fields">'+''.join(rows)+'</table>'
fields=table(row(td('تاریخ انعقاد','____ / ____ / ____'),td('شماره قرارداد')))
fields+='<h2>مشخصات طرف اول | ارائه‌دهنده خدمات چیدو</h2>'+table(row(td('نام و نام خانوادگی','محمد محمدزاده'),td('شماره ملی','<bdi dir="ltr">0945225709</bdi>')),row(td('شماره تماس','<bdi dir="ltr">09152061541</bdi>'),td('نشانی','معلم ۴۶، پلاک ۱۹')))
fields+='<h2>مشخصات طرف دوم | مجموعه / نمایشگاه</h2>'+table(row(td('نام نمایشگاه / مجموعه'),td('نام مدیر یا نماینده')),row(td('شماره ملی'),td('شماره تماس')),row(td('نشانی','',2)),row(td('تعداد شعب'),td('سمت نماینده / مدیر')))
fields+='<h2>جزئیات توافق و اشتراک</h2>'+table(row(td('نوع طرح / شرح اشتراک'),td('مدت اشتراک')),row(td('تعداد کاربران / لایسنس'),td('شعب مشمول قرارداد')),row(td('تاریخ فعال‌سازی'),td('مبلغ اشتراک (تومان)')))
fields+='<h2>سفارش مدل‌سازی و خدمات</h2><table class="products"><tr><th>شرح محصول / خدمت</th><th>تعداد</th><th>مبلغ (تومان)</th><th>زمان تحویل</th></tr>'+''.join('<tr><td></td><td></td><td></td><td></td></tr>' for _ in range(4))+'</table>'
fields+='<h2>شرایط مالی و اجرایی مورد توافق</h2>'+table(row(td('جمع مدل‌سازی (تومان)'),td('مبلغ کل قرارداد (تومان)')),row(td('نحوه پرداخت / اقساط','',2)),row(td('شرایط تحویل، اصلاحات و انصراف','',2)),row(td('سایر توافقات / پیوست‌ها','',2)))
terms=''.join(f'<h2>{h}</h2><p>{p}</p>' for h,p in clauses)
terms+='<table class="signatures"><tr><td><b>طرف اول | محمد محمدزاده</b><div class="sigline">تاریخ: ................................................</div><div class="sigline">امضا:</div></td><td><b>طرف دوم | مدیر / نماینده مجموعه</b><div class="sigline">تاریخ: ................................................</div><div class="sigline">امضا و مهر:</div></td></tr></table>'
css=(root/'scripts/contract-print.css').read_text(encoding='utf-8')
doc=f'<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>قرارداد خدمات چیدو</title><style>{css}</style></head><body><section class="sheet"><h1>قرارداد خدمات چیدو</h1>{fields}</section><section class="sheet terms"><h1>شرایط و تعهدات طرفین</h1>{terms}</section></body></html>'
assert 'نسخه پیشنهادی شرایط همکاری' not in doc
assert '۵ میلیون' not in doc and '۴٬۵۰۰٬۰۰۰' not in doc
out=site/'contract.pdf'
HTML(string=doc,base_url=str(site)+'/').write_pdf(out,optimize_images=True)
reader=PdfReader(out)
assert len(reader.pages)==2, f'Expected 2 A4 pages, got {len(reader.pages)}'
for p in reader.pages:
    assert abs(float(p.mediabox.width)-595.28)<1 and abs(float(p.mediabox.height)-841.89)<1
    assert len(p.extract_text().strip())>100
print(f'Validated {len(reader.pages)} A4 pages; blank agreed terms and signatures; {out.stat().st_size} bytes')
