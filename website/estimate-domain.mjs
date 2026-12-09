import {annualPrice} from '../subscription-plans.mjs?v=20261209c';
export const PRODUCT_RATES=Object.freeze({modern:4500000,classic:7000000,bedroom:3500000,office:2000000,dining:2000000});
export const normalizeCount=(value,min=0)=>Math.min(999,Math.max(min,Math.trunc(Number(value)||0)));
export function estimate(users,quantities={}){const licenses=normalizeCount(users,1),license=annualPrice(licenses);const subtotals=Object.fromEntries(Object.entries(PRODUCT_RATES).map(([key,price])=>[key,normalizeCount(quantities[key])*price]));const models=Object.values(subtotals).reduce((a,b)=>a+b,0);const sets=Object.keys(PRODUCT_RATES).reduce((sum,key)=>sum+normalizeCount(quantities[key]),0);return {licenses,license,subtotals,models,sets,total:license+models};}
