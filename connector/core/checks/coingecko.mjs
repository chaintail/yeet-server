// CoinGecko's onchain API for the check (docs/COINGECKO-CHECKS.md). Read only, Solana only. The key goes in a request
// header and nowhere else: never in a URL, a log line or an answer.
const BASE='https://pro-api.coingecko.com/api/v3/onchain';
const SECOND=1000,MINUTE=60*SECOND;
export const checksOn=(env=process.env)=>env.YEET_COINGECKO_CHECKS==='on'&&!!env.COINGECKO_API_KEY;
/**
 * read(path, {ttl, stale}) -> {value, at} or null. `at`: when CoinGecko answered. A fresh answer is kept for `ttl`;
 * when a new read fails, an answer up to `stale` old is given with its own time. One request per path at a time,
 * at most `perMinute` a minute, each with a deadline. Never throws.
 */
export function createCoinGecko({fetch:fetchImpl=globalThis.fetch,now=Date.now,env=process.env,timeoutMs=4000,perMinute=50,failTtl=10*SECOND,max=500,log=()=>{}}={}){
 const cache=new Map(),calls=[];
 async function get(path){
  const t=now();
  while(calls.length&&t-calls[0]>=MINUTE)calls.shift();
  if(calls.length>=perMinute)throw Error('local rate limit');
  calls.push(t);
  const r=await fetchImpl(BASE+path,{headers:{accept:'application/json','x-cg-pro-api-key':env.COINGECKO_API_KEY},redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok)throw Error(`HTTP ${r.status}`);
  const body=await r.json();
  if(!body||typeof body!=='object'||!body.data)throw Error('unexpected answer');
  return body;
 }
 function read(path,{ttl=45*SECOND,stale=5*MINUTE}={}){
  const hit=cache.get(path);
  if(hit?.promise)return hit.promise;
  const usable=()=>hit?.value&&now()-hit.at<stale?{value:hit.value,at:hit.at}:null;
  if(hit&&((hit.value&&now()-hit.at<ttl)||now()<(hit.retryAt??0)))return Promise.resolve(usable());
  const promise=(async()=>{
   try{const value=await get(path),at=now();cache.delete(path);cache.set(path,{value,at});if(cache.size>max)cache.delete(cache.keys().next().value);return {value,at}}
   catch(e){log({path:path.split('?')[0].replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g,':mint').slice(0,80),error:String(e?.message??e).slice(0,80)});cache.set(path,{value:hit?.value??null,at:hit?.at??0,retryAt:now()+failTtl});return usable()}
  })();
  cache.set(path,{value:hit?.value??null,at:hit?.at??0,promise});
  return promise;
 }
 const token=mint=>`/networks/solana/tokens/${mint}`;
 return {
  token:mint=>read(`${token(mint)}?include=top_pools&include_composition=true`),
  // The long way to a token's pools, for when its top pools are all against other coins (SOL itself): the list, then
  // the composition of the pools picked from it.
  pools:mint=>read(`${token(mint)}/pools?include=base_token,quote_token&sort=h24_volume_usd_desc`),
  composition:pools=>read(`/networks/solana/pools/multi/${pools.join(',')}?include_composition=true&include=base_token,quote_token`),
  info:mint=>read(`${token(mint)}/info`,{ttl:10*MINUTE,stale:60*MINUTE}),
  trades:mint=>read(`${token(mint)}/trades`,{ttl:30*SECOND,stale:MINUTE}),
  trending:()=>read('/networks/solana/trending_pools?include=base_token,quote_token&duration=24h',{ttl:MINUTE}),
  search:q=>read(`/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token,quote_token`,{ttl:MINUTE}),
 };
}
