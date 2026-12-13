import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {STATIC_FILES,STATIC_VERSION} from '../offline-files.js';
const path=new URL('../offline-files.js',import.meta.url);
const source=await readFile(path,'utf8');
const hashes={};
for(const name of STATIC_FILES){
 if(name==='offline-files.js')continue;
 hashes[name]=createHash('sha256').update(await readFile(new URL('../'+name,import.meta.url))).digest('hex');
}
const line='export const STATIC_HASHES='+JSON.stringify(hashes)+';';
const updated=source.replace(/^export const STATIC_HASHES=.*;$/m,line);
if(updated===source&& !source.includes(line))throw Error('Missing hash declaration');
if(process.argv.includes('--check')){
 if(updated!==source)throw Error('Offline file hashes stale; bump release version and run node scripts/update-offline-hashes.mjs');
}else if(process.argv.includes('--print')){
 console.log('CHIDO_HASHES='+JSON.stringify(hashes));
}else await writeFile(path,updated);
console.log('Release '+STATIC_VERSION+': '+Object.keys(hashes).length+' verified files');
