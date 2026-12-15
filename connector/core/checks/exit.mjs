// "Can you sell it again?": two price quotes from Jupiter, $100 of USDC into the coin and straight back. A question, never a
// trade: nothing is signed, sent or reserved, and no trade route of YEET's reads this. Never throws.
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',API='https://lite-api.jup.ag/swap/v1/quote';
export const SPEND_USD=100;
const NO_ROUTE=/NOT_TRADABLE|NO_ROUTES|COULD_NOT_FIND_ANY_ROUTE|ROUTE_PLAN/;
/**
 * roundTrip(mint, usdPerRaw) -> {kind, spent_usd, back_usd, at} or null when Jupiter did not answer.
 *   both       bought and sold back: back_usd of the $100
 *   sell_only  no buy quote; $100 worth at CoinGecko's price sold for back_usd
 *   buy_only   a buy quote and no way back          none  no quote either way
 */
export function createExit({fetch:fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=4000,ttl=45_000,perMinute=50,max=500}={}){
 const cache=new Map(),calls=[];
 async function quote(from,to,amount){
  const t=now();while(calls.length&&t-calls[0]>=60_000)calls.shift();
  if(calls.length>=perMinute)throw Error('local rate limit');
  calls.push(t);
  const r=await fetchImpl(`${API}?inputMint=${from}&outputMint=${to}&amount=${amount}&slippageBps=100`,{headers:{accept:'application/json'},signal:AbortSignal.timeout(timeoutMs)});
  const b=await r.json().catch(()=>null);
  if(r.ok&&/^\d+$/.test(b?.outAmount??''))return b.outAmount==='0'?null:b.outAmount;
  if(NO_ROUTE.test(String(b?.errorCode??'')))return null;
  throw Error(`HTTP ${r.status}`);
 }
 async function run(mint,price){
  const spent=BigInt(SPEND_USD*1e6),coins=await quote(USDC,mint,spent),usd=raw=>Number((Number(raw)/1e6).toFixed(2));
  if(coins){const back=await quote(mint,USDC,coins);return back?{kind:'both',back_usd:usd(back)}:{kind:'buy_only',back_usd:null}}
  const p=await price,amount=p>0?Math.floor(SPEND_USD/p):0;
  const back=Number.isSafeInteger(amount)&&amount>0?await quote(mint,USDC,amount):null;
  return back?{kind:'sell_only',back_usd:usd(back)}:{kind:'none',back_usd:null};
 }
 /** `price`: USD for one raw unit, or a promise of it; only asked for when there is no buy quote. */
 return {roundTrip(mint,price=null){
  const hit=cache.get(mint);if(hit&&now()-hit.at<ttl)return hit.promise;
  const promise=run(mint,price).then(v=>({...v,spent_usd:SPEND_USD,at:now()})).catch(()=>{cache.delete(mint);return null});
  cache.set(mint,{at:now(),promise});if(cache.size>max)cache.delete(cache.keys().next().value);
  return promise;
 }};
}
