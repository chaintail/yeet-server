// The calculations behind the CoinGecko check (docs/COINGECKO-CHECKS.md). Pure functions: no network, no clock.
export const WSOL='So11111111111111111111111111111111111111112';
/** The assets a trade can come from or go to: a pool against anything else (another meme coin) is not counted. */
export const CASH=Object.freeze({
 EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v:'USDC',
 Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB:'USDT',
 [WSOL]:'SOL',
});
/** A finite number from a number or a decimal string; null for anything else ('' and null included). */
export const num=v=>{if(typeof v!=='number'&&(typeof v!=='string'||v.trim()===''))return null;const n=Number(v);return Number.isFinite(n)?n:null};
const positive=v=>{const n=num(v);return n!==null&&n>0?n:null};
const count=v=>{const n=num(v);return n!==null&&n>=0?Math.trunc(n):null};
export const round=(n,d=2)=>n===null||n===undefined||!Number.isFinite(n)?null:Number(n.toFixed(d));
const mintIn=ref=>{const id=ref?.data?.id;return typeof id==='string'&&id.startsWith('solana_')?id.slice(7):null};

/** CoinGecko's pool objects -> the pools of `mint` against USDC, USDT or SOL, deepest first. `depth_usd` is the USD
 * value of the pool's smaller side: what the impact estimate runs on. */
export function cashPools(list,mint){
 const out=[];
 for(const p of Array.isArray(list)?list:[]){
  const a=p?.attributes,base=mintIn(p?.relationships?.base_token),quote=mintIn(p?.relationships?.quote_token);
  if(!a||(base!==mint&&quote!==mint))continue;
  const other=base===mint?quote:base;
  if(!Object.hasOwn(CASH,other??'')||other===mint)continue;
  const b=positive(a.base_token_liquidity_usd),q=positive(a.quote_token_liquidity_usd);
  const tx=w=>{const t=a.transactions?.[w];return t?{buys:count(t.buys),sells:count(t.sells),traders:count(t.unique_traders)}:null};
  out.push({against:CASH[other],depth_usd:b!==null&&q!==null?Math.min(b,q):null,liquidity_usd:positive(a.reserve_in_usd),
   created_at:typeof a.pool_created_at==='string'&&Number.isFinite(Date.parse(a.pool_created_at))?a.pool_created_at:null,
   h1:tx('h1'),h24:tx('h24'),change_24h_pct:num(a.price_change_percentage?.h24)});
 }
 return out.sort((x,y)=>(y.depth_usd??-1)-(x.depth_usd??-1)||(y.liquidity_usd??0)-(x.liquidity_usd??0));
}
/**
 * Estimated price impact, in percent, of a trade worth `usd` in a pool whose smaller side holds `depthUsd`.
 * Constant product (x*y=k): spending d against a side of D returns D/(D+d) of the value at the current price, so
 * the loss is d/(D+d). Pool fees are left out. A pool with concentrated liquidity can do better or worse than this.
 */
export function impactPct(usd,depthUsd){
 const d=positive(usd),D=positive(depthUsd);
 return d===null||D===null?null:d/(D+d)*100;
}
/** How much worse than CoinGecko's price the quote is, in percent (negative: better). Every cost of the route is in it.
 * A buy pays amount_in USDC for est_out coins; a sale gives amount_in coins for est_out_usd. */
export function quoteGapPct(direction,leg,price){
 const p=positive(price),sent=positive(leg?.amount_in);
 if(p===null||sent===null)return null;
 if(direction==='skeet'){const got=positive(leg.est_out_usd);return got===null?null:(1-got/sent/p)*100}
 const got=positive(leg.est_out);
 return got===null?null:(sent/got/p-1)*100;
}
/** What the leg is worth in USD, for the impact estimate: the USDC spent, or the coins sold at CoinGecko's price. */
export function legUsd(direction,leg,price){
 const sent=positive(leg?.amount_in);if(sent===null)return null;
 if(direction!=='skeet')return sent;
 const p=positive(price);return p===null?positive(leg.est_out_usd):sent*p;
}
export const ageDays=(iso,now)=>{const t=typeof iso==='string'?Date.parse(iso):NaN;return Number.isFinite(t)&&t<=now?(now-t)/86_400_000:null};

/** The limits behind every flag, in one place. [look closer, high risk]; null: that step does not exist. */
export const LIMITS=Object.freeze({
 depth_usd:[50_000,5_000],      // below: the pool's smaller side
 volume_24h_usd:[10_000,1_000], // below
 traders_24h:[50,10],         // below: different wallets trading in the deepest pool
 age_days:[7,1],                // below: the oldest pool found
 impact_pct:[1,5],              // at or above
 quote_gap_pct:[3,8],           // at or above
 top10_pct:[50,80],             // at or above
 drop_24h_pct:[30,60],          // at or above, as a fall
});
const below=(v,[a,b])=>v===null?null:v<b?'high':v<a?'caution':null;
const above=(v,[a,b])=>v===null?null:v>=b?'high':v>=a?'caution':null;
const dollars=n=>n>=1e9?`$${round(n/1e9,1)}B`:n>=1e6?`$${round(n/1e6,1)}M`:n>=1e3?`$${round(n/1e3,n<1e4?1:0)}K`:`$${Math.round(n)}`;
export const usdText=n=>n===null?null:dollars(n);
export const pctText=n=>n===null?null:n>0&&n<0.01?'under 0.01%':`${round(n,n<0.1?2:n<10?1:0)}%`;
const ageText=d=>d<1?`${Math.max(1,Math.round(d*24))} h`:`${Math.floor(d)} day${Math.floor(d)===1?'':'s'}`;
/**
 * facts -> {level, flags, missing}. level: high | caution | clear | unknown. `clear` means only that no limit above was
 * crossed. Without pool data there is no verdict (unknown), whatever else is known. `missing` names what could not be read.
 * `major`: holder share and token controls are not judged (SOL).
 */
export function assess(f,{major=false}={}){
 const flags=[],missing=[],add=(level,code,text)=>{if(level)flags.push({level,code,text})};
 const need=(v,name)=>{if(v===null||v===undefined)missing.push(name);return v??null};
 const depth=need(f.depth_usd,'pool liquidity');
 add(below(depth,LIMITS.depth_usd),'THIN_POOL',depth===null?'':`Thin market: the smaller side of its deepest pool holds ${dollars(depth)}.`);
 const vol=need(f.volume_24h_usd,'24 h volume');
 add(below(vol,LIMITS.volume_24h_usd),'LOW_VOLUME',vol===null?'':`Little trading: ${dollars(vol)} in 24 hours.`);
 const traders=need(f.h24?.traders,'number of traders');
 add(below(traders,LIMITS.traders_24h),'FEW_TRADERS',traders===null?'':`Only ${traders} wallet${traders===1?'':'s'} traded in its deepest pool in 24 hours.`);
 const age=need(f.age_days,'pool age');
 add(below(age,LIMITS.age_days),'NEW_POOL',age===null?'':`New: its oldest pool we found is ${ageText(age)} old.`);
 if(f.impact_pct!==undefined){const i=need(f.impact_pct,'price impact');add(above(i,LIMITS.impact_pct),'HIGH_IMPACT',i===null?'':`Your size could move the price about ${pctText(i)}.`)}
 if(f.quote_gap_pct!==undefined){const g=need(f.quote_gap_pct,'price comparison');add(above(g,LIMITS.quote_gap_pct),'QUOTE_WORSE',g===null?'':`Your quote is ${pctText(g)} worse than CoinGecko's price, costs included.`)}
 const ch=f.change_24h_pct??null;
 add(ch===null?null:above(-ch,LIMITS.drop_24h_pct),'FALLING',ch===null?'':`Down ${pctText(-ch)} in 24 hours.`);
 if(!major){
  const top=need(f.top10_pct,'top holders');
  add(above(top,LIMITS.top10_pct),'CONCENTRATED',top===null?'':`The 10 largest wallets hold ${pctText(top)}. Exchanges and pools can be among them.`);
  if(need(f.can_mint,'mint control')===true)add('caution','CAN_MINT','More of this token can still be created, by whoever controls it (for a bridged coin, the bridge).');
  if(need(f.can_freeze,'freeze control')===true)add('caution','CAN_FREEZE','Whoever controls this token can freeze it in a wallet.');
  if(f.honeypot===true)add('high','HONEYPOT','CoinGecko marks it as a token you may not be able to sell.');
 }
 flags.sort((a,b)=>(a.level==='high'?0:1)-(b.level==='high'?0:1));
 const level=flags.some(x=>x.level==='high')?'high':depth===null?'unknown':flags.length?'caution':'clear';
 return {level,flags,missing};
}
const RANK={high:3,unknown:2,caution:1,clear:0};
export const worst=levels=>levels.reduce((a,b)=>RANK[b]>RANK[a]?b:a,'clear');
