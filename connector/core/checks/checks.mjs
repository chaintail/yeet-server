// The CoinGecko check: what its onchain data says about a coin, next to the quote the person is about to confirm, and the
// same look-up for any Solana token and for the trending pools (docs/COINGECKO-CHECKS.md).
// It informs and nothing else: no trade path reads it, waits for it or is refused by it.
import {cleanText,mintOf,priceString} from '../market.mjs';
import {WSOL,CASH,num,round,cashPools,quoteGapPct,ageDays,assess,worst} from './math.mjs';
import {createCoinGecko} from './coingecko.mjs';
const MINT=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const hint=m=>`${m.slice(0,4)}…${m.slice(-4)}`;
const iso=ms=>new Date(ms).toISOString().replace(/\.\d+Z$/,'Z');
const usd=v=>{const n=num(v);return n!==null&&n>=0?round(n):null};
/** A token's own symbol and name are third-party text: plain characters, short, or null. */
const symbolText=v=>cleanText(String(v??'').replace(/^\$/,''),16);
const nameText=v=>cleanText(v,48);
const authority=v=>v==='no'||v===null?false:v==='yes'||(typeof v==='string'&&MINT.test(v))?true:null;
export const SOURCE='CoinGecko';

export function createChecks({entries=()=>[],client=createCoinGecko(),now=Date.now}={}){
 const bySymbol=s=>entries().find(e=>e.symbol===s)??null;
 const byMint=m=>entries().find(e=>mintOf(e)===m)??null;
 /** Everything known about one mint. Null when CoinGecko has no answer for it at all. */
 async function facts(mint,{holders=true}={}){
  const [t,i]=await Promise.all([client.token(mint),holders?client.info(mint):null]);
  const a=t?.value?.data?.attributes;
  if(!a)return null;
  let pools=cashPools(t.value.included,mint);
  if(!pools.length){
   const list=(await client.pools(mint))?.value?.data??[],picked=list.filter(p=>cashPools([p],mint).length).map(p=>p.attributes.address).filter(x=>MINT.test(x)).slice(0,5);
   if(picked.length)pools=cashPools((await client.composition(picked))?.value?.data,mint);
  }
  const deep=pools[0]??null;
  const ages=pools.map(p=>ageDays(p.created_at,now())).filter(d=>d!==null);
  const info=i?.value?.data?.attributes??null;
  return {
   at:t.at,price:num(a.price_usd),symbol:symbolText(a.symbol),name:nameText(a.name),
   page:typeof a.coingecko_coin_id==='string'&&/^[a-z0-9-]{1,80}$/.test(a.coingecko_coin_id)?`https://www.coingecko.com/en/coins/${a.coingecko_coin_id}`:null,
   depth_usd:deep?.depth_usd??null,liquidity_usd:deep?.liquidity_usd??null,against:deep?.against??null,
   volume_24h_usd:usd(a.volume_usd?.h24),change_24h_pct:deep?.change_24h_pct??null,
   age_days:ages.length?Math.max(...ages):null,h1:deep?.h1??null,h24:deep?.h24??null,
   top10_pct:info?round(num(info.holders?.distribution_percentage?.top_10),1):null,holders:info?num(info.holders?.count):null,
   holders_at:typeof info?.holders?.last_updated==='string'&&Number.isFinite(Date.parse(info.holders.last_updated))?iso(Date.parse(info.holders.last_updated)):null,
   // An unanswered question stays null; an answer without the field is an unanswered question too.
   can_mint:info&&'mint_authority' in info?authority(info.mint_authority):null,
   can_freeze:info&&'freeze_authority' in info?authority(info.freeze_authority):null,
   honeypot:info?.is_honeypot==='yes'||info?.is_honeypot===true?true:null,
  };
 }
 const shown=f=>({price_usd:priceString(f.price),liquidity_usd:usd(f.liquidity_usd),depth_usd:usd(f.depth_usd),pool_against:f.against,volume_24h_usd:f.volume_24h_usd,
  change_24h_pct:round(f.change_24h_pct),pool_age_days:f.age_days===null?null:round(f.age_days,f.age_days<10?1:0),trades_1h:f.h1,trades_24h:f.h24,
  top10_pct:f.top10_pct,holders:f.holders,holders_at:f.holders_at,can_mint:f.can_mint,can_freeze:f.can_freeze});

 /** Starts reading these coins now, so the numbers are there when the quote is. */
 function warm(symbols){for(const s of new Set(symbols)){const e=bySymbol(s),m=e&&mintOf(e);if(m)facts(m,{holders:e.kind!=='major'}).catch(()=>{})}}
 /** The check for one proposal (the engine's answer): one entry per coin, in the proposal's order. */
 async function forProposal(p){
  const coins=await Promise.all(p.legs.slice(0,5).map(async leg=>{
   const e=bySymbol(leg.symbol),mint=e&&mintOf(e),major=e?.kind==='major';
   const f=mint?await facts(mint,{holders:!major}).catch(()=>null):null;
   if(!f)return {symbol:leg.symbol,level:'unknown',flags:[],missing:['everything: CoinGecko did not answer'],as_of:null};
   const gap=quoteGapPct(p.direction,leg,f.price);
   return {symbol:leg.symbol,...assess({...f,quote_gap_pct:gap},{major}),as_of:iso(f.at),page:f.page,
    quote_gap_pct:round(gap),...shown(f)};
  }));
  const read=coins.filter(c=>c.as_of);
  return {status:read.length===coins.length?'ready':read.length?'partial':'missing',source:SOURCE,as_of:read.map(c=>c.as_of).sort()[0]??null,level:worst(coins.map(c=>c.level)),coins};
 }

 // ---- The look-up tool ----
 const traders=r=>r.trades_24h?.traders??0;
 const included=body=>new Map((Array.isArray(body?.included)?body.included:[]).filter(x=>x?.type==='token').map(x=>[x.id,x.attributes??{}]));
 const idOf=r=>typeof r?.data?.id==='string'?r.data.id:'';
 /** Pools -> one row per token (the pool with the most traders: liquidity alone is easy to fake), never USDC, USDT or SOL themselves. */
 function rows(body){
  const tokens=included(body),out=new Map();
  for(const p of Array.isArray(body?.data)?body.data:[]){
   const a=p?.attributes,b=idOf(p?.relationships?.base_token),q=idOf(p?.relationships?.quote_token);
   const id=Object.hasOwn(CASH,b.slice(7))?q:b,mint=id.slice(7),t=tokens.get(id);
   if(!a||!t||!MINT.test(mint)||Object.hasOwn(CASH,mint))continue;
   const liq=usd(a.reserve_in_usd),age=ageDays(a.pool_created_at,now()),tx=a.transactions?.h24;
   const row={mint,address_hint:hint(mint),symbol:symbolText(t.symbol),name:nameText(t.name),price_usd:priceString(num(id===b?a.base_token_price_usd:a.quote_token_price_usd)),
    // The pool's change is its base token's; for a token on the other side it would be the wrong sign.
    change_24h_pct:id===b?round(num(a.price_change_percentage?.h24)):null,liquidity_usd:liq,volume_24h_usd:usd(a.volume_usd?.h24),pool_age_days:age===null?null:round(age,age<10?1:0),
    trades_24h:tx?{buys:num(tx.buys),sells:num(tx.sells),traders:num(tx.unique_traders)}:null,on_yeet:!!byMint(mint)};
   if(!row.symbol)continue;
   const seen=out.get(mint);if(!seen||traders(row)>traders(seen))out.set(mint,row);
  }
  return [...out.values()];
 }
 async function trending(){
  const r=await client.trending();
  if(!r)return {mode:'unavailable',source:SOURCE,as_of:null};
  return {mode:'trending',source:SOURCE,as_of:iso(r.at),rows:rows(r.value).slice(0,10)};
 }
 async function tokenView(mint){
  const e=byMint(mint),major=e?.kind==='major'||mint===WSOL;
  const [f,tr]=await Promise.all([facts(mint,{holders:!major}),client.trades(mint)]);
  if(!f)return null;
  const list=(Array.isArray(tr?.value?.data)?tr.value.data:[]).map(t=>t?.attributes).filter(t=>t&&t.is_anomalous!==true&&Number.isFinite(Date.parse(t.block_timestamp)));
  const big=list.reduce((m,t)=>(num(t.volume_in_usd)??0)>(num(m?.volume_in_usd)??0)?t:m,null);
  const times=list.map(t=>Date.parse(t.block_timestamp));
  return {mode:'token',source:SOURCE,as_of:iso(f.at),symbol:e?.symbol??f.symbol,name:e?.name??f.name,address_hint:hint(mint),on_yeet:!!e,page:f.page,
   ...assess(f,{major}),...shown(f),
   recent:times.length?{count:list.length,since:iso(Math.min(...times)),last:iso(Math.max(...times)),largest_usd:big?usd(big.volume_in_usd):null,largest_kind:big?.kind==='buy'||big?.kind==='sell'?big.kind:null}:null};
 }
 /** {query, trending} -> a view with a `mode`. A symbol YEET trades is always that coin; another symbol that
  * several tokens share answers the list, never a guess. */
 async function lookup({query=null,trending:top=false}={}){
  const none={mode:'unavailable',source:SOURCE,as_of:null};
  if(top||!query)return trending();
  const q=query.trim().replace(/^\$/,'');
  if(MINT.test(q))return await tokenView(q)??{...none,mode:'not_found',query:hint(q)};
  const own=bySymbol(q.toUpperCase());
  if(own)return await tokenView(mintOf(own))??none;
  const r=await client.search(q);
  if(!r)return none;
  const key=s=>String(s??'').toLowerCase(),all=rows(r.value).sort((a,b)=>traders(b)-traders(a));
  const exact=all.filter(x=>key(x.symbol)===key(q)||key(x.name)===key(q));
  if(exact.length===1)return await tokenView(exact[0].mint)??none;
  const list=(exact.length?exact:all).slice(0,8);
  if(!list.length)return {...none,mode:'not_found',as_of:iso(r.at),query:cleanText(q,40)};
  return {mode:'matches',source:SOURCE,as_of:iso(r.at),query:cleanText(q,40),exact:exact.length>0,rows:list};
 }
 return {warm,forProposal,lookup};
}

/**
 * Puts the check on a proposal's answer as `card_check`, around the route's own handler.
 * The trade never waits for it: reading starts with the request, and when the quote is ready the check is taken if it
 * has arrived and is `pending` if it has not; the card then asks for it once (POST /check with the proposal's id).
 * `remember`: the last quote of each proposal, by account, for exactly that. Any failure leaves the answer as it was.
 */
export function withCheck({on,checks,symbolsOf=a=>(a?.legs??[]).map(l=>l.symbol),remember=new Map()}){
 return fn=>async(e,ctx,a,q)=>{
  if(!on())return fn(e,ctx,a,q);
  const own=id=>`${ctx?.accountId??''}:${id}`,id=q?.params?.id??null;
  try{checks().warm([...symbolsOf(a),...symbolsOf(q?.body),...(id?remember.get(own(id))?.legs.map(l=>l.symbol)??[]:[])].filter(s=>typeof s==='string'))}catch{/* the quote goes on */}
  const out=await fn(e,ctx,a,q);
  try{
   if(!out||!Array.isArray(out.legs)||typeof out.proposal_id!=='string')return out;
   remember.delete(own(out.proposal_id));remember.set(own(out.proposal_id),{direction:out.direction,revision:out.revision,legs:out.legs});
   if(remember.size>1000)remember.delete(remember.keys().next().value);
   // One turn of the event loop: enough for answers that are already here, nothing for those that are not.
   const check=await Promise.race([checks().forProposal(out).catch(()=>null),new Promise(r=>setImmediate(()=>r('pending')))]);
   return {...out,card_check:check==='pending'?{status:'pending',source:SOURCE,as_of:null,level:'unknown',coins:[]}:check??{status:'missing',source:SOURCE,as_of:null,level:'unknown',coins:[]}};
  }catch{return out}
 };
}

export const ATTRIBUTION='Data powered by CoinGecko (https://www.coingecko.com)';
/** The same check on an agent's quote (core/agent/), as plain JSON in the field `coingecko_check`. The quote never waits for
 * it: `pending` means ask agent_check with the quote_id. */
export function withAgentCheck(options){
 return async(subject,coins,run)=>{
  const symbols=(Array.isArray(coins)?coins:[]).filter(c=>typeof c==='string').map(c=>c.trim().replace(/^\$/,'').toUpperCase());
  const out=await withCheck(options)(async()=>{const q=await run();return {...q,proposal_id:q.quote_id,direction:q.side==='sell'?'skeet':'yeet'}})(null,{accountId:subject},{legs:symbols.map(symbol=>({symbol}))},null);
  const {card_check:check,proposal_id:_p,direction:_d,...quote}=out;
  return check?{...quote,coingecko_check:{...check,attribution:ATTRIBUTION,...(check.status==='pending'?{next:'CoinGecko had not answered yet. Call agent_check with this quote_id.'}:{})}}:quote;
 };
}
/** A look-up for an agent: a row's full token address, so that it can tell copies apart. */
export function agentView(v){
 const {card_check:check,...rest}=v;
 return {...rest,...(Array.isArray(v.rows)?{rows:v.rows.map(({mint,...r})=>({...r,address:mint}))}:{}),...(check?{coingecko_check:check}:{}),attribution:ATTRIBUTION};
}
