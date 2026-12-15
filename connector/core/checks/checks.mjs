// Yeet Check and the check on a quote (docs/COINGECKO-CHECKS.md). On a quote: what CoinGecko's onchain data says about the
// coins the person is about to confirm. Yeet Check (lookup): one verdict on any Solana token, from an address, a link or a
// whole message, and the trending pools.
// It informs and nothing else: no trade path reads it, waits for it or is refused by it.
import {cleanText,mintOf,priceString} from '../market.mjs';
import {WSOL,CASH,num,round,cashPools,quoteGapPct,ageDays,assess,worst} from './math.mjs';
import {createCoinGecko} from './coingecko.mjs';
import {readQuery} from './input.mjs';
import {createNames,nameKey,tickerKey,stockIssuer} from './identity.mjs';
import {createSolana} from './solana.mjs';
import {createExit} from './exit.mjs';
import {extraFlags,verdict,rows as sayRows} from './say.mjs';
const MINT=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const hint=m=>`${m.slice(0,4)}…${m.slice(-4)}`;
const iso=ms=>new Date(ms).toISOString().replace(/\.\d+Z$/,'Z');
const usd=v=>{const n=num(v);return n!==null&&n>=0?round(n):null};
/** A token's own symbol and name are third-party text: plain characters, short, or null. */
const symbolText=v=>cleanText(String(v??'').replace(/^\$/,''),16);
const nameText=v=>cleanText(v,48);
const authority=v=>v==='no'||v===null?false:v==='yes'||(typeof v==='string'&&MINT.test(v))?true:null;
export const SOURCE='CoinGecko';

export function createChecks({entries=()=>[],client=createCoinGecko(),solana=createSolana(),exit=createExit(),now=Date.now}={}){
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
   at:t.at,price:num(a.price_usd),decimals:num(a.decimals),listed_id:typeof a.coingecko_coin_id==='string'?a.coingecko_coin_id:null,raw_symbol:a.symbol,raw_name:a.name,
   creator_pct:info?round(num(info.developer_holding_percentage),1):null,symbol:symbolText(a.symbol),name:nameText(a.name),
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
 /** The names everything is compared with; rebuilt only when CoinGecko's lists were read again. */
 let names=null;
 async function known(){
  const [d,m]=await Promise.all([client.directory?.(),client.memes?.()]);
  if(names&&names.d===d?.value&&names.m===m?.value)return names.it;
  const own=entries().map(e=>({symbol:e.symbol,name:e.name,mint:mintOf(e)})).filter(e=>e.mint);
  names={d:d?.value,m:m?.value,it:createNames({directory:d?.value??null,memes:m?.value??[],own})};
  return names.it;
 }
 /** Other tokens that trade under a listed coin's name right now, most traders first. */
 async function copiesOf({mint,symbol,name},book){
  // Nice to know, never worth waiting long for.
  const t=tickerKey(symbol),late=new Promise(ok=>setTimeout(ok,2500,null).unref?.()),r=t?await Promise.race([client.search?.(symbol),late]):null;
  if(!r||!book.ready)return null;
  return rows(r.value).filter(x=>x.mint!==mint&&!book.isListed(x.mint)&&(tickerKey(x.symbol)===t||nameKey(x.name)===nameKey(name))).sort((a,b)=>traders(b)-traders(a));
 }
 const noticeOf=c=>cleanText([c?.public_notice,...(c?.additional_notices??[])].filter(x=>typeof x==='string'&&x.trim()).map(x=>x.replace(/<br\s*\/?>/gi,' ')).join(' ').replace(/&amp;/g,'&').replace(/&#39;|&rsquo;/g,'’').replace(/&quot;/g,'"').replace(/&nbsp;/g,' '),500);
 /** Yeet Check on one token: every reader at once, one verdict. Null when CoinGecko has nothing on it. */
 async function tokenView(mint,{others=0}={}){
  const e=byMint(mint),cash=Object.hasOwn(CASH,mint),major=e?.kind==='major'||cash;
  const data=facts(mint,{holders:!major}),account=solana.account(mint).catch(()=>null);
  const sale=cash?null:exit.roundTrip(mint,data.then(f=>f&&f.price>0&&f.decimals!==null?f.price/10**f.decimals:null)).catch(()=>null);
  const book=await known(),entry=book.listed(mint);
  // A listed coin's own page and its copies can be asked for before anything else has answered.
  const page=entry?client.coin?.(entry.id):null,copies=entry||e?copiesOf({mint,symbol:e?.symbol??entry.symbol,name:e?.name??entry.name},book):null;
  const [f,chain,trip,held,coin,twins]=await Promise.all([data,account,sale,major?null:client.holders?.(mint),page,copies]);
  if(!f)return null;
  const power=chain?.kind==='mint'?chain:null;
  let found=book.identify({mint,symbol:f.raw_symbol,name:f.raw_name,keys:power?.keys});
  // Two tokens the same wallets control are not a copy of each other.
  if(found.state==='copy'&&power?.keys.length){const real=await solana.account(found.real.mint).catch(()=>null);found=book.identify({mint,symbol:f.raw_symbol,name:f.raw_name,keys:power.keys,keysOf:()=>real?.keys??[]})}
  if(found.state==='unlisted'&&f.listed_id)found={state:'listed',real:null};
  const real=found.real?{mint:found.real.mint,symbol:symbolText(found.real.symbol)?.toUpperCase()??null,name:nameText(found.real.name),address_hint:hint(found.real.mint),on_yeet:byMint(found.real.mint)?.kind==='meme',yeet_symbol:byMint(found.real.mint)?.kind==='meme'?byMint(found.real.mint).symbol:null}:null;
  const top=(Array.isArray(held?.value?.data?.attributes?.holders)?held.value.data.attributes.holders:[]).map(h=>({pct:round(num(h?.percentage),1),label:/^wallet \d+$/i.test(h?.label??'')?null:cleanText(h?.label,24),address_hint:MINT.test(h?.address??'')?hint(h.address):null})).filter(h=>h.pct>0&&h.address_hint).slice(0,5);
  const symbol=e?.symbol??f.symbol,name=e?.name??f.name;
  const v={mode:'token',source:SOURCE,as_of:iso(f.at),checked_at:iso(now()),symbol,name,address_hint:hint(mint),mint,on_yeet:!!e&&e.kind==='meme',page:f.page,...shown(f),
   creator_pct:f.creator_pct,top_holders:top,top_wallet_pct:top.find(h=>!h.label)?.pct??null,
   identity:{state:found.state,same_ends:found.same_ends===true,by_name:found.real?nameKey(f.raw_name)===nameKey(found.real.name):false,real,rank:coin?.value?.rank??null,copies:twins?twins.length:null,stock:stockIssuer(f.raw_name)!==null},
   exit:trip?{kind:trip.kind,spent_usd:trip.spent_usd,back_usd:trip.back_usd,as_of:iso(trip.at)}:null,
   power:power?{can_mint:power.can_mint,can_freeze:power.can_freeze,can_take:power.can_take,tax_pct:power.tax_pct,starts_frozen:power.starts_frozen,paused:power.paused,hook:power.hook}:null,
   notice:noticeOf(coin?.value),others,
   copies:(twins??[]).slice(0,3).map(x=>({mint:x.mint,symbol:x.symbol,name:x.name,address_hint:x.address_hint,traders_24h:x.trades_24h?.traders??null}))};
  if(power){v.can_mint=power.can_mint;v.can_freeze=power.can_freeze}
  const base=assess({...f,can_mint:v.can_mint,can_freeze:v.can_freeze},{major}),flags=[...base.flags,...extraFlags({...v,exit:v.exit&&{...v.exit,sells_24h:f.h24?.sells??0}},{major})];
  v.missing=[...base.missing,...(v.exit||cash?[]:['the test sale']),...(found.state==='unknown'?['CoinGecko’s list']:[])];
  const unsure=base.level==='unknown'||(!v.exit&&!cash)||found.state==='unknown';
  // No flag is only an answer when every question that matters was answered.
  v.level=flags.some(x=>x.level==='high')?'high':unsure&&!flags.length||base.level==='unknown'?'unknown':flags.length?'caution':'clear';
  v.flags=flags;Object.assign(v,verdict(v));v.rows=sayRows(v).filter(x=>!(cash&&x.id==='exit'));
  return v;
 }
 /**
  * {query, trending} -> a view with a `mode`. `query` is whatever the person sent: an address, a link, a ticker, a message.
  * A name everybody means one coin by is that coin; a name several unknown tokens share answers the list, never a guess.
  */
 async function lookup({query=null,trending:top=false}={}){
  const none={mode:'unavailable',source:SOURCE,as_of:null},miss=(reason,q=null)=>({...none,mode:'not_found',reason,query:q});
  if(top||!query)return trending();
  const q=readQuery(query);
  if(q.kind==='nothing')return {...none,mode:'which'};
  if(q.kind==='other_chain'||q.kind==='damaged')return miss(q.kind);
  if(q.kind==='coin'){
   const c=(await known()).byId(q.id);
   return c?await tokenView(c.mint)??none:miss('not_on_solana',cleanText(q.id.replace(/-/g,' '),40));
  }
  if(q.kind==='address'){
   let mint=q.address;
   if(!byMint(mint)&&!Object.hasOwn(CASH,mint)){
    const a=await solana.account(mint).catch(()=>null);
    if(a?.kind==='wallet'||a?.kind==='missing')return miss(a.kind,hint(mint));
    if(a?.kind==='holding')mint=a.mint;
    if(a?.kind==='program'){
     const d=(await client.pool?.(mint))?.value?.data,sides=[idOf(d?.relationships?.base_token),idOf(d?.relationships?.quote_token)].map(x=>x.slice(7)).filter(x=>MINT.test(x)&&!Object.hasOwn(CASH,x));
     if(!sides.length)return miss('not_a_token',hint(mint));
     mint=sides[0];
    }
   }
   return await tokenView(mint,{others:q.others})??miss('no_data',hint(mint));
  }
  const own=bySymbol(tickerKey(q.name).toUpperCase());
  if(own)return await tokenView(mintOf(own))??none;
  const meant=(await known()).meant(q.name);
  if(meant)return await tokenView(meant.mint)??none;
  const r=await client.search(q.name);
  if(!r)return none;
  const key=tickerKey(q.name),all=rows(r.value).sort((a,b)=>traders(b)-traders(a));
  const exact=all.filter(x=>tickerKey(x.symbol)===key||tickerKey(x.name)===key);
  if(exact.length===1)return await tokenView(exact[0].mint)??none;
  const list=(exact.length?exact:all).slice(0,8);
  if(!list.length)return {...miss('no_match',cleanText(q.name,40)),as_of:iso(r.at)};
  return {mode:'matches',source:SOURCE,as_of:iso(r.at),query:cleanText(q.name,40),exact:exact.length>0,rows:list};
 }
 /** Reads CoinGecko's lists ahead of the first question. */
 const ready=()=>known().then(()=>{},()=>{});
 return {warm,forProposal,lookup,ready};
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
/** A look-up for an agent: full token addresses, so that it can tell copies apart. */
export function agentView(v){
 const {card_check:check,mint,identity,copies,...rest}=v,full=({mint:m,...r})=>({...r,address:m});
 return {...rest,...(mint?{address:mint}:{}),...(identity?{identity:{...identity,real:identity.real?full(identity.real):null}}:{}),...(copies?{copies:copies.map(full)}:{}),
  ...(v.mode!=='token'&&Array.isArray(v.rows)?{rows:v.rows.map(full)}:{}),...(check?{coingecko_check:check}:{}),attribution:ATTRIBUTION};
}
