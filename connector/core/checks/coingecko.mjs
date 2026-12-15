// CoinGecko's API for Yeet Check and the check on a quote (docs/COINGECKO-CHECKS.md). Read only, Solana only. The key goes in a request
// header and nowhere else: never in a URL, a log line or an answer.
const BASE='https://pro-api.coingecko.com/api/v3';
const SECOND=1000,MINUTE=60*SECOND,HOUR=60*MINUTE;
const MINT=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const checksOn=(env=process.env)=>env.YEET_COINGECKO_CHECKS==='on'&&!!env.COINGECKO_API_KEY;
/**
 * read(path, {ttl, stale, timeout, take}) -> {value, at} or null. `take`: checks an answer and picks what is kept of it. `at`: when CoinGecko answered. A fresh answer is kept for `ttl`;
 * when a new read fails, an answer up to `stale` old is given with its own time. One request per path at a time,
 * at most `perMinute` a minute, each with a deadline. Never throws.
 */
export function createCoinGecko({fetch:fetchImpl=globalThis.fetch,now=Date.now,env=process.env,timeoutMs=4000,perMinute=150,failTtl=10*SECOND,max=500,log=()=>{}}={}){
 const cache=new Map(),calls=[];
 async function get(path,{timeout=timeoutMs,take}){
  const t=now();
  while(calls.length&&t-calls[0]>=MINUTE)calls.shift();
  if(calls.length>=perMinute)throw Error('local rate limit');
  calls.push(t);
  const r=await fetchImpl(BASE+path,{headers:{accept:'application/json','x-cg-pro-api-key':env.COINGECKO_API_KEY},redirect:'error',signal:AbortSignal.timeout(timeout)});
  if(!r.ok)throw Error(`HTTP ${r.status}`);
  const body=await r.json(),kept=take?take(body):body?.data?body:null;
  if(!kept||typeof kept!=='object')throw Error('unexpected answer');
  return kept;
 }
 function read(path,{ttl=45*SECOND,stale=5*MINUTE,...how}={}){
  const hit=cache.get(path);
  if(hit?.promise)return hit.promise;
  const usable=()=>hit?.value&&now()-hit.at<stale?{value:hit.value,at:hit.at}:null;
  if(hit&&((hit.value&&now()-hit.at<ttl)||now()<(hit.retryAt??0)))return Promise.resolve(usable());
  const promise=(async()=>{
   try{const value=await get(path,how),at=now();cache.delete(path);cache.set(path,{value,at});if(cache.size>max)cache.delete(cache.keys().next().value);return {value,at}}
   catch(e){log({path:path.split('?')[0].replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g,':mint').slice(0,80),error:String(e?.message??e).slice(0,80)});cache.set(path,{value:hit?.value??null,at:hit?.at??0,retryAt:now()+failTtl});return usable()}
  })();
  cache.set(path,{value:hit?.value??null,at:hit?.at??0,promise});
  return promise;
 }
 const token=mint=>`/onchain/networks/solana/tokens/${mint}`;
 return {
  token:mint=>read(`${token(mint)}?include=top_pools&include_composition=true`),
  // The long way to a token's pools, for when its top pools are all against other coins (SOL itself): the list, then
  // the composition of the pools picked from it.
  pools:mint=>read(`${token(mint)}/pools?include=base_token,quote_token&sort=h24_volume_usd_desc`),
  composition:pools=>read(`/onchain/networks/solana/pools/multi/${pools.join(',')}?include_composition=true&include=base_token,quote_token`),
  info:mint=>read(`${token(mint)}/info`,{ttl:10*MINUTE,stale:60*MINUTE}),
  holders:mint=>read(`${token(mint)}/top_holders?holders=10`,{ttl:10*MINUTE,stale:60*MINUTE}),
  pool:address=>read(`/onchain/networks/solana/pools/${address}?include=base_token,quote_token`,{ttl:HOUR,stale:HOUR}),
  trending:()=>read('/onchain/networks/solana/trending_pools?include=base_token,quote_token&duration=24h',{ttl:MINUTE}),
  search:q=>read(`/onchain/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token,quote_token`,{ttl:MINUTE}),
  // One coin's page: CoinGecko's notice about it and its rank.
  coin:id=>read(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`,{ttl:10*MINUTE,stale:HOUR,take:b=>typeof b?.id==='string'?{id:b.id,public_notice:b.public_notice??null,additional_notices:Array.isArray(b.additional_notices)?b.additional_notices:[],rank:b.market_cap_rank??null}:null}),
  // Every Solana address CoinGecko lists (about 6,900 coins): what "the real one" is compared with. All of it or
  // nothing: a short list would make a real coin look like a copy.
  directory:()=>read('/coins/list?include_platform=true',{ttl:3*HOUR,stale:48*HOUR,timeout:15*SECOND,take:b=>{
   const m=new Map();
   for(const c of Array.isArray(b)?b:[]){const mint=c?.platforms?.solana;if(typeof mint==='string'&&MINT.test(mint)&&typeof c.id==='string')m.set(mint,{id:c.id,name:String(c.name??''),symbol:String(c.symbol??'')})}
   return m.size>1000?m:null;
  }}),
  // CoinGecko's Solana meme coins, largest first: the names worth copying.
  memes:()=>read('/coins/markets?vs_currency=usd&category=solana-meme-coins&order=market_cap_desc&per_page=250',{ttl:3*HOUR,stale:48*HOUR,timeout:8*SECOND,take:b=>Array.isArray(b)&&b.length>20?b.map(c=>c?.id).filter(x=>typeof x==='string'):null}),
 };
}
