// Unified legacy + v3 product and material registry. Product identity is database catalog_index/product_code.
import { ASSET_BASE_URL, SUPABASE_URL } from './backend-config.js';

const products = new Map();
const productsByCode = new Map();
const catalogInfo = new Map();
const materialFamilies = new Map();
const materialSwatches = new Map();
let materialOwner='';
const syncManifest = new Map();
let unifiedCatalogLoaded = false;
const liveLegacyIndexes = new Set();
const categories = ['seating','low-tables','dining','workspace','bedroom','decor','rugs','wall-art'];
export const getCloudProduct = key => products.get(key) || productsByCode.get(key);
export const getCloudProductByCode = code => productsByCode.get(code);
export const getCloudProductInfo = index => catalogInfo.get(index);
export const cloudProductInfoList = () => [...catalogInfo.values()];
export const cloudProductList = () => [...products.values()];
export const cloudProductsByCodeList = () => [...productsByCode.values()];
export const getCloudMaterialFamily = code => materialFamilies.get(code);
export const getCloudMaterialSwatch = code => materialSwatches.get(code);
export const listCloudMaterialFamilies = kind => [...materialFamilies.values()].filter(f=>!kind||f.kind===kind);
export const getAssetSyncHash = storagePath => syncManifest.get(storagePath)?.file_hash || '';
export const isUnifiedCatalogLoaded = () => unifiedCatalogLoaded;
export const isLegacyCatalogLive = index => index < 22 || index > 32 || !unifiedCatalogLoaded || liveLegacyIndexes.has(index);
const privateHost = new URL(SUPABASE_URL).host;
const trustedModelUrl = value => {try{const u=new URL(value);return u.protocol==='https:' && ((u.host===privateHost && u.pathname.startsWith('/storage/v1/object/sign/chido-assets/models/')) || (ASSET_BASE_URL && u.href.startsWith(ASSET_BASE_URL+'/models/')) || (u.origin===new URL(import.meta.url).origin && /\/assets\/(chido|library)\/[^?#]+\.glb$/i.test(u.pathname)));}catch{return false;}};

export function resolveStorageUrl(pathOrUrl, hash='') {
  if(typeof pathOrUrl !== 'string' || !pathOrUrl) return '';
  let url = pathOrUrl.trim();
  if (!/^https:\/\//i.test(url)) {
    if (/^assets\/(chido|library)\//.test(url)) url = new URL(url, import.meta.url).href;
    else if (ASSET_BASE_URL && !url.includes('..')) url=ASSET_BASE_URL+'/'+url.replace(/^\/+/, '');
    else return ''; // The private bucket requires a signed URL.
  }
  if (!hash) return url;
  const u=new URL(url);u.searchParams.set('v',hash);return u.href;
}

// Resolve a known private path even if signing is temporarily unavailable.
// This is only an asset identity, not an authorization token.
export function catalogAssetURL(value,path,hash=''){
 const revision=hash||(/^assets\/chido\/.*\.glb$/i.test(String(path||''))?'0.16.17':'');
 const existing=resolveStorageUrl(value,revision);if(existing)return existing;
 const storagePath=String(path||'').replace(/^storage:\/\/chido-assets\//,'');
 if(!storagePath)return '';
 if(/^assets\/(chido|library)\//.test(storagePath))return resolveStorageUrl(storagePath,revision);
 if(!/^(models|images|materials)\//.test(storagePath)||storagePath.includes('..'))return '';
 const u=new URL('/storage/v1/object/sign/chido-assets/'+storagePath.split('/').map(encodeURIComponent).join('/'),SUPABASE_URL);
 if(hash)u.searchParams.set('v',hash);return u.href;
}
export function registerSyncManifest(rows=[]) {
  syncManifest.clear();
  for(const row of rows) if(row?.storage_path&&row?.file_hash) syncManifest.set(row.storage_path,row);
}
export function registerCloudMaterials(families=[],{owner='',preserveUnavailable=false}={}) {
  const preserve=!!owner&&owner===materialOwner&&preserveUnavailable;
  const previous=preserve?new Map(materialSwatches):new Map();
  materialOwner=owner;materialFamilies.clear();materialSwatches.clear();
  for(const fam of families) {
    if(!fam?.code)continue;
    const json=fam.kalite_json;const slotMap=new Map((json?.slots||[]).map(x=>[x.code,x]));const settings=json?.settings||{};
    const swatches=(fam.material_swatches||[]).filter(s=>s.active!==false&&!s.deleted_at&&(!json||slotMap.has(s.code))).map(sw=>{
      const slot=slotMap.get(sw.code);const colorOnly=slot?slot.colorOnly===true:!sw.albedo_url&&!sw.albedo_path&&!sw.legacy_albedo_path;
      const sHash=sw.file_hash||getAssetSyncHash(sw.albedo_path)||fam.material_json_hash||'';
      const prior=previous.get(sw.code),same=prior?.familyCode===fam.code&&prior?.fileHash===sHash;
      const item={code:sw.code,familyCode:fam.code,kind:fam.kind,name:sw.name,legacySource:sw.legacy_source||'',
        hexColor:slot?.hex||sw.hex_color||'#D6CFC7',colorOnly,sortOrder:Number(slot?.slot??sw.sort_order)||0,albedoPath:sw.albedo_path||'',
        albedoUrl:colorOnly?'':catalogAssetURL(sw.albedo_url,sw.albedo_path||sw.legacy_albedo_path,sHash)||(same?prior.albedoUrl:''),
        thumbUrl:catalogAssetURL(sw.thumb_url||sw.albedo_url,sw.thumb_path||sw.albedo_path||sw.legacy_thumb_path||sw.legacy_albedo_path,sHash)||(same?prior.thumbUrl:''),
        fileHash:sHash};
      materialSwatches.set(sw.code,item);return item;
    });
    const familyVersion=fam.material_json_hash||(fam.kalite_revision>0?[fam.kalite_revision,fam.updated_at].filter(Boolean).join('-'):fam.content_hash);
    materialFamilies.set(fam.code,{code:fam.code,name:fam.name,kind:fam.kind,
      scope:fam.scope||'shared',groupName:fam.group_name||'',manufacturer:fam.manufacturer||'',tileCm:Number(settings.tileCm??fam.tile_cm)||70,
      roughnessFactor:Number(settings.roughness??fam.roughness_factor??.85),normalScale:Number(settings.normalStrength??fam.normal_scale??1),metalnessFactor:Number(settings.metalness??fam.metalness_factor??0),sheenFactor:Number(settings.sheen??fam.sheen_factor??0),
      paletteUrl:catalogAssetURL(fam.palette_url,fam.palette_path,fam.palette_hash||getAssetSyncHash(fam.palette_path)),paletteCount:Number(json?.count??fam.palette_count)||0,paletteBounds:fam.palette_bounds,revision:Number(fam.kalite_revision)||0,manifestHash:fam.material_json_hash||'',
      normalUrl:catalogAssetURL(fam.normal_url,fam.normal_path,familyVersion||getAssetSyncHash(fam.normal_path)),
      roughnessUrl:catalogAssetURL(fam.roughness_url,fam.roughness_path,familyVersion||getAssetSyncHash(fam.roughness_path)),
      swatches});
  }
}

// Shared General models are readable by showrooms; private furniture remains account-scoped.
export function showroomProducts(rows=[],{companyId,companyCode,sets=[]}={}){
 const assigned=new Set(sets.flatMap(s=>(s.products||[]).map(p=>p.id)).filter(Boolean));
 const indexes=new Set(sets.flatMap(s=>(s.products||[]).map(p=>Number(p.catalog_index))));
 return rows.filter(p=>{
  if(p.active===false||(p.status&&p.status!=='live'))return false;
  const own=!!companyId&&p.company_id===companyId;
  const legacyOwn=!!companyCode&&!Object.hasOwn(p,'company_id')&&p.companies?.code===companyCode;
  const shared=p.metadata?.chido_placement_kind==='accessory'&&p.metadata?.show_all_companies===true;
  const general=p.company_id===null||p.companies?.code==='GEN';
  return own||legacyOwn||general||assigned.has(p.id)||indexes.has(Number(p.catalog_index))||shared;
 });
}
export const CATALOG_GROUPS=['living','bedroom','dining','office','accessories','other'];
export function productDisplayCategory(p={}){
 const m=p.metadata||{}, explicit=m.catalog_category;
 if(m.chido_placement_kind==='accessory')return 'accessories';
 if(CATALOG_GROUPS.includes(explicit))return explicit;
 const type=p.category||m.category;
 return ({seating:'living','low-tables':'living',bedroom:'bedroom',dining:'dining',workspace:'office',decor:'accessories',rugs:'accessories','wall-art':'accessories'})[type]||'other';
}
export function isSetMember(p={}){
 return p.active!==false&&(!p.status||p.status==='live')&&!['accessory','standalone'].includes(p.metadata?.chido_placement_kind);
}
export function registerCloudProducts(records=[],{unified=false}={}) {
  if (unified) { unifiedCatalogLoaded=true; liveLegacyIndexes.clear(); products.clear();productsByCode.clear();catalogInfo.clear(); }
  for(const p of records) {
    const index=Number(p.catalog_index);
    if(!Number.isInteger(index)||index<0||typeof p.name!=='string')continue;
    const category=categories.includes(p.category)?p.category:categories.includes(p.metadata?.category)?p.metadata.category:'decor';
    // Explicit Studio placement wins over old name-based accessory guesses.
    const placement=p.metadata?.chido_placement_kind,accessory=p.metadata?.accessory_category;
    const metadata={category,catalog_category:productDisplayCategory(p),...(['set','standalone'].includes(placement)?{chido_placement_kind:placement}:placement==='accessory'?{chido_placement_kind:'accessory',...(['rug','lamp','vase','sculpture'].includes(accessory)?{accessory_category:accessory}:{})}:{}),...(p.metadata?.show_all_companies===true?{show_all_companies:true}:{})};
    const prior=products.get(index);
    const sourceSignedAt=Number(p.signed_at);
    if(prior&&Number.isFinite(sourceSignedAt)&&Number(prior.signed_at)>sourceSignedAt)continue;
    const thumbPath=p.live_thumb_path||p.thumbnail_path||'';
    const thumbnail=catalogAssetURL(p.thumbnail_url,thumbPath,getAssetSyncHash(thumbPath));
    const status=p.status||(p.active===false?'archived':'live');
    if(unified && index>=22 && index<=32 && status==='live') liveLegacyIndexes.add(index);
    catalogInfo.set(index,{catalog_index:index,product_code:p.product_code||null,
      name:p.name.slice(0,160),thumbnail_url:thumbnail,metadata,status,company_id:p.company_id??null,asset_path:p.live_glb_path||p.asset_path||''});
    // Legacy bundled GLBs are still loaded by imported-models.js.
    if(p.status==='archived'||p.active===false){products.delete(index);if(p.product_code)productsByCode.delete(p.product_code);continue;}
    const path=p.live_glb_path||p.asset_path||'';
    const assetUrl=catalogAssetURL(p.asset_url,path,p.glb_hash||getAssetSyncHash(path)||'');
    if(!assetUrl || !trustedModelUrl(assetUrl))continue;
    const size=Array.isArray(p.size_m)&&p.size_m.length===3&&p.size_m.every(n=>Number.isFinite(Number(n))&&Number(n)>.004&&Number(n)<=20)?p.size_m.map(Number):[2,.85,.9];
    const entry={catalog_index:index,product_code:p.product_code||null,name:p.name.slice(0,160),size_m:size,
      asset_url:assetUrl,asset_path:p.live_glb_path||p.asset_path||'',glb_hash:p.glb_hash||'',
      thumbnail_url:thumbnail,metadata,authoredScale:!!(p.live_glb_path||p.authoredScale||String(p.asset_path||'').startsWith('storage://chido-assets/models/')),signed_at:Number.isFinite(sourceSignedAt)&&sourceSignedAt>0&&sourceSignedAt<=Date.now()+60000?sourceSignedAt:Date.now()};
    products.set(index,entry);if(p.product_code)productsByCode.set(p.product_code,entry);
  }
}

const liveMaterialURL=value=>{if(typeof value!=='string'||!value)return '';try{const u=new URL(value);if(u.protocol!=='https:')return '';if(u.host===privateHost&&u.pathname.startsWith('/storage/v1/object/sign/chido-assets/'))return u.href;if(ASSET_BASE_URL&&u.href.startsWith(ASSET_BASE_URL+'/'))return u.href;const here=new URL(import.meta.url);if(u.origin===here.origin&&/\/assets\/(chido|library)\//.test(u.pathname))return u.href;}catch{}return '';};
export function exportLiveMaterials(items=[]){
 const selected=new Set();for(const item of items)for(const style of [...Object.values(item.materialStyles||{}),...Object.values(item.materialSlotStyles||{})])if(typeof style?.source==='string'&&style.source.startsWith('cloud:'))selected.add(style.source.slice(6));
 const result=[];for(const code of selected){const sw=materialSwatches.get(code),f=sw&&materialFamilies.get(sw.familyCode);if(!f)continue;result.push({swatch:{code:sw.code,familyCode:sw.familyCode,kind:sw.kind,name:sw.name,hexColor:sw.hexColor,colorOnly:sw.colorOnly,albedoUrl:liveMaterialURL(sw.albedoUrl),fileHash:sw.fileHash},family:{code:f.code,kind:f.kind,name:f.name,tileCm:f.tileCm,roughnessFactor:f.roughnessFactor,normalScale:f.normalScale,metalnessFactor:f.metalnessFactor,sheenFactor:f.sheenFactor,normalUrl:liveMaterialURL(f.normalUrl),roughnessUrl:liveMaterialURL(f.roughnessUrl),manifestHash:f.manifestHash,revision:f.revision}});}return result;
}
export function registerLiveMaterials(records=[]){
 if(!Array.isArray(records))return;
 for(const record of records.slice(0,1000)){const s=record?.swatch,f=record?.family;if(typeof s?.code!=='string'||typeof f?.code!=='string'||s.familyCode!==f.code||!['fabric','wood','metal','gold','glass'].includes(f.kind))continue;
 const colorOnly=s.colorOnly===true,albedoUrl=liveMaterialURL(s.albedoUrl);if(!albedoUrl&&!colorOnly)continue;
 const sw={code:s.code,familyCode:f.code,kind:f.kind,name:String(s.name||s.code),hexColor:/^#[0-9a-f]{6}$/i.test(s.hexColor||'')?s.hexColor:'#D6CFC7',colorOnly,albedoUrl,fileHash:String(s.fileHash||'')};
 const old=materialFamilies.get(f.code),num=(x,def)=>Number.isFinite(Number(x))?Number(x):def;
 materialSwatches.set(sw.code,sw);materialFamilies.set(f.code,{...old,code:f.code,kind:f.kind,name:String(f.name||f.code),tileCm:num(f.tileCm,70),roughnessFactor:num(f.roughnessFactor,.85),normalScale:num(f.normalScale,1),metalnessFactor:num(f.metalnessFactor,0),sheenFactor:num(f.sheenFactor,0),normalUrl:liveMaterialURL(f.normalUrl),roughnessUrl:liveMaterialURL(f.roughnessUrl),manifestHash:String(f.manifestHash||''),revision:num(f.revision,0),swatches:[...(old?.swatches||[]).filter(x=>x.code!==sw.code),sw]});
 }
}

