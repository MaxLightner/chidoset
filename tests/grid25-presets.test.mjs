import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('grid25 uses the real header, with no separate repeated title',()=>{
 const html=read('index.html'),app=read('app.js');
 assert.match(html,/<div class="ar-sheet-head"><strong id="arSheetTitle"[^<]*<\/strong><div id="arPresetHeader" hidden><\/div><button id="arSheetClose"/);
 assert.match(app,/title\.textContent='';\$\('#arToolSheet'\)\.classList\.add\('set-preset-sheet'\)/);
 assert.match(app,/if\(admin\)header\.append\(admin\)/);
 assert.match(app,/const control=name=>header\.querySelector/);
});
test('grid25 is a three-column vertical grid, not a horizontal carousel',()=>{
 const css=read('style.css');
 assert.match(css,/\.layout-presets\{\s*display:grid!important;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important;grid-auto-flow:row/);
 assert.match(css,/\.layout-presets\{[^}]*overflow:visible!important;scroll-snap-type:none!important;touch-action:pan-y!important/);
 const app=read('app.js'),start=app.indexOf("$('#arToolSheet').addEventListener('wheel'"),end=app.indexOf('function renderSetPresets',start);
 const source=app.slice(start,end);
 let wheel;
 const sheet={hidden:false,classList:{contains:()=>true},scrollTop:0,clientHeight:180};
 new Function('$',source)(()=>({addEventListener:(type,fn)=>{wheel=fn;}}));
 wheel({currentTarget:sheet,deltaY:120,deltaMode:0,stopPropagation(){},preventDefault(){}});
 assert.equal(sheet.scrollTop,120);
 assert.doesNotMatch(source,/scrollLeft/);
});
