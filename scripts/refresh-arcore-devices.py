"""Refresh only the publicly listed Google Play Android ARCore devices."""
import json, re, datetime, sys
from html.parser import HTMLParser
from urllib.request import Request, urlopen
from pathlib import Path

SOURCE = "https://developers.google.com/ar/devices"
class Devices(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_section = False
        self.heading = None
        self.rows = []
        self.row = None
        self.cell = None
        self.brand = ""
    def handle_starttag(self, tag, attrs):
        if tag == "h2": self.heading = []
        if not self.in_section: return
        if tag == "tr": self.row = []
        if tag == "td" and self.row is not None: self.cell = []
        if tag == "br" and self.cell is not None: self.cell.append(" ")
    def handle_data(self, data):
        if self.heading is not None: self.heading.append(data)
        if self.cell is not None: self.cell.append(data)
    def handle_endtag(self, tag):
        if tag == "h2" and self.heading is not None:
            title = " ".join("".join(self.heading).split())
            self.in_section = title == "Android (Google Play)"
            self.heading = None
        if not self.in_section: return
        if tag == "td" and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        if tag == "tr" and self.row is not None:
            if len(self.row) >= 3:
                brand, name, comment = self.row[:3]
                if brand: self.brand = brand
                if self.brand and name:
                    aliases = []
                    for match in re.findall(r"Also known as ([^.;]+)", comment, re.I):
                        aliases.extend(a.strip() for a in re.split(r",| and ",match) if a.strip())
                    self.rows.append({"brand":self.brand,"name":name,"aliases":aliases})
            self.row = None
    def result(self):
        unique = {(r["brand"],r["name"]):r for r in self.rows}
        rows = sorted(unique.values(),key=lambda r:(r["brand"].lower(),r["name"].lower()))
        assert len(rows) >= 500, f"Unexpectedly small Google Play table: {len(rows)}"
        assert any(r["brand"]=="Samsung" and r["name"]=="Galaxy S24 Ultra" for r in rows)
        assert any(r["brand"]=="Google" and r["name"]=="Pixel 8" for r in rows)
        assert not any(r["brand"]=="Apple" for r in rows)
        return rows
def main():
    req=Request(SOURCE+"?hl=en",headers={"User-Agent":"Mozilla/5.0 (compatible; CHIDO device compatibility checker)"})
    with urlopen(req,timeout=45) as response: source=response.read().decode("utf-8")
    p=Devices();p.feed(source);rows=p.result()
    output=Path("website/arcore-devices.json")
    previous=json.loads(output.read_text()) if output.exists() else {}
    if previous.get("devices")==rows:
        print(f"Unchanged: {len(rows)} models")
        return
    output.write_text(json.dumps({"source":SOURCE,"retrieved":datetime.datetime.now(datetime.timezone.utc).date().isoformat(),"devices":rows},ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    print(f"Validated {len(rows)} Google Play Android models")
if __name__=="__main__": main()
