// Yeet Check's verdict and its rows, in words. Pure: facts in, sentences out. The card, the model and agents all get these
// same sentences. They say what was found. None of them says that a coin is safe.
import {LIMITS,above,usdText,pctText,ageText} from './math.mjs';
const n=v=>new Intl.NumberFormat('en-US').format(v);
const money=v=>v===null||v===undefined?null:v>=1000?usdText(v):`$${v.toFixed(2)}`;
const RANK={high:0,caution:1,unknown:2,clear:3};
const s=(k,one,many=`${one}s`)=>`${n(k)} ${k===1?one:many}`;
/** The flags only a look-up has (math.mjs assess has the rest): identity, the way out, who has power, CoinGecko's notice. */
export function extraFlags({identity,exit,power,creator_pct,notice},{major=false}={}){
 const out=[],add=(level,code,text)=>{if(level)out.push({level,code,text})};
 const real=identity.real&&(identity.real.name||identity.real.symbol);
 if(identity.state==='copy')add('high','COPY',`It uses the ${identity.by_name?'name':'ticker'} of ${real}, but CoinGecko lists ${real} at another address.${identity.same_ends?' Even the ends of the two addresses match.':''}`);
 if(identity.state==='same_ticker')add('caution','SAME_TICKER',`It uses the ticker ${identity.real.symbol}. ${real} is a different coin.`);
 if(identity.state==='unlisted')add('caution','UNLISTED','CoinGecko does not list it.');
 if(exit){
  const lost=exit.back_usd===null?null:(1-exit.back_usd/exit.spent_usd)*100;
  if(exit.kind==='buy_only')add('high','NO_EXIT',`Jupiter quotes a way to put $${exit.spent_usd} in, and no way to get it back out.`);
  else if(exit.kind==='none')add(exit.sells_24h>0?'caution':'high','NO_EXIT','Jupiter found no way to sell it.');
  else add(above(lost,LIMITS.round_trip_pct),'EXIT_COST',exit.kind==='both'?`Put in $${exit.spent_usd}, get back ${money(exit.back_usd)}.`:`$${exit.spent_usd} worth of it sells for ${money(exit.back_usd)}.`);
 }
 if(power&&!major){
  // The issuer of a listed stock token keeps these powers on purpose. With anyone else they are the trap itself.
  const worst=identity.state==='listed'&&identity.stock?'caution':'high';
  if(power.can_take)add(worst,'CAN_TAKE','Whoever controls this token can take it back out of any wallet.');
  if(power.starts_frozen)add(worst,'STARTS_FROZEN','It arrives frozen: its controller decides who may sell.');
  if(power.paused)add('high','PAUSED','Its controller has paused all transfers.');
  if(power.tax_pct>0)add(power.tax_pct>=10?'high':'caution','TAX',`Every transfer costs ${pctText(power.tax_pct)}, paid to its controller.`);
  if(power.hook)add('caution','HOOK','Every transfer runs extra code its maker chose.');
 }
 if(!major)add(creator_pct==null?null:above(creator_pct,LIMITS.creator_pct),'CREATOR_HOLDS',`Its creator still holds ${pctText(creator_pct)}.`);
 if(notice)add('caution','NOTICE','CoinGecko has published a notice about it.');
 return out;
}
// Which finding leads, worst kind first.
const LEAD=['COPY','NO_EXIT','CAN_TAKE','STARTS_FROZEN','PAUSED','HONEYPOT','EXIT_COST','TAX','SAME_TICKER','NOTICE','CONCENTRATED','CREATOR_HOLDS','THIN_POOL','LOW_VOLUME','FEW_TRADERS','NEW_POOL','FALLING','CAN_MINT','CAN_FREEZE','HOOK','QUOTE_WORSE','UNLISTED'];
const ROW_OF={COPY:'real',SAME_TICKER:'real',UNLISTED:'real',NOTICE:'notice',NO_EXIT:'exit',EXIT_COST:'exit',HONEYPOT:'exit',CAN_TAKE:'power',STARTS_FROZEN:'power',PAUSED:'power',TAX:'power',HOOK:'power',CAN_MINT:'power',CAN_FREEZE:'power',
 CONCENTRATED:'holders',CREATOR_HOLDS:'holders',THIN_POOL:'market',LOW_VOLUME:'market',FEW_TRADERS:'market',NEW_POOL:'market',FALLING:'market'};
const HEAD={
 COPY:v=>`That’s not ${v.identity.real.name??v.identity.real.symbol}. Nice costume, though.`,
 NO_EXIT:v=>v.exit.kind==='buy_only'?`$${v.exit.spent_usd} in. No way out.`:'No way out that anyone can quote.',
 CAN_TAKE:v=>v.identity.state==='listed'&&v.identity.stock?'The real one. Its issuer keeps the keys.':'Someone can take these coins back.',
 STARTS_FROZEN:()=>'You can hold it. Selling it is up to someone else.',
 PAUSED:()=>'Nobody can move this coin right now.',
 HONEYPOT:()=>'CoinGecko smells a honeypot.',
 EXIT_COST:v=>v.level==='high'?`Put in $${v.exit.spent_usd}, get back ${money(v.exit.back_usd)}.`:`The way out costs ${pctText((1-v.exit.back_usd/v.exit.spent_usd)*100)}.`,
 TAX:()=>'Every move pays a toll.',
 SAME_TICKER:v=>`Same ticker as ${v.identity.real.name??v.identity.real.symbol}. Different coin.`,
 NOTICE:v=>`CoinGecko left a note on ${v.symbol??'this one'}. Read it.`,
 CONCENTRATED:v=>(v.top_wallet_pct??0)>=50?`One wallet owns ${pctText(v.top_wallet_pct)} of this party.`:v.level==='high'?'Ten wallets own this party.':'Ten wallets hold most of it.',
 CREATOR_HOLDS:()=>'Its creator is still holding a big bag.',
 THIN_POOL:v=>v.level==='high'?'That’s a puddle, not a pool.':'Shallow pool. No diving.',
 LOW_VOLUME:v=>v.level==='high'?'Tumbleweeds. Almost nobody trades it.':'Quiet in here.',
 FEW_TRADERS:()=>'That’s a group chat, not a market.',
 NEW_POOL:v=>v.level==='high'?'Born yesterday. Literally.':'Still smells of fresh paint.',
 FALLING:v=>`Down ${pctText(-v.change_24h_pct)} today. Gravity is winning.`,
 CAN_MINT:()=>'Someone still has the money printer.',
 CAN_FREEZE:()=>'Someone still has the freeze button.',
 HOOK:()=>'It runs its own code on every move.',
 UNLISTED:()=>'CoinGecko doesn’t list this one.',
};
export function verdict(v){
 const order=f=>RANK[f.level]*100+LEAD.indexOf(f.code),flags=[...v.flags].sort((a,b)=>order(a)-order(b)),lead=flags[0],name=v.symbol??'This token';
 if(v.level==='unknown')return {flags,status:'No verdict',headline:'Not enough to call it.',summary:`Missing: ${v.missing.join(', ')}.`};
 if(!lead)return {flags,status:'No red flag',headline:'Nothing weird turned up.',summary:v.identity.stock||['USDC','USDT','SOL'].includes(name)?`It’s the ${name} CoinGecko lists.`:`It’s the ${name} CoinGecko lists. Still a meme coin, so pack a parachute.`};
 const id=v.identity,more=flags.filter(f=>f!==lead).length,summary=[];
 if(lead.code==='COPY')summary.push(`${id.by_name&&v.name?`It calls itself ${v.name}`:`It uses the ticker ${name}`}. The one CoinGecko lists lives at another address.`);
 else if(id.state==='listed')summary.push(`It’s the ${name} CoinGecko lists.`);
 if(lead.code==='NO_EXIT')summary.push(lead.text);
 if(!summary.length&&lead.code!=='EXIT_COST')summary.push(lead.text);
 if(more>0)summary.push(`${more===1?'One more thing':`${more} more things`} to look at below.`);
 return {flags,status:lead.code==='COPY'?'Copycat':lead.level==='high'?'High risk':'Look closer',headline:HEAD[lead.code]?.(v)??lead.text,summary:summary.join(' ')};
}
/** The rows under the verdict: a question, a short answer, and what opens under it. Rows with a flag come first. */
export function rows(v){
 const out=[],flagged=id=>v.flags.filter(f=>ROW_OF[f.code]===id);
 const row=(id,question,answer,details,known=true)=>{const f=flagged(id),level=f.some(x=>x.level==='high')?'high':f.length?'caution':known?'clear':'unknown';
  // A flag the answer already says word for word is not said twice.
  out.push({id,level,question,answer,details:[...f.map(x=>x.text).filter(t=>t!==answer&&t!==`${answer}.`),...details].filter(Boolean)})};
 const id=v.identity,x=v.exit,p=v.power,real=id.real&&(id.real.name??id.real.symbol),tr=v.trades_24h;
 if(v.notice)row('notice','CoinGecko’s notice','Read this one first',[v.notice]);
 row('real','Is it the real one?',{listed:`Yes, it’s the ${v.symbol??'coin'} CoinGecko lists`,copy:`No. The real ${real} lives elsewhere`,same_ticker:`It’s not ${real}`,unlisted:'Not on CoinGecko’s list',unknown:'Couldn’t check the list'}[id.state],[
  id.state==='listed'&&id.rank?`Number ${n(id.rank)} by market value on CoinGecko.`:null,
  id.state==='listed'?'The address matches. That tells you which coin it is, not what it will do.':null,
  id.state==='unlisted'?'New coins start out unlisted, and so do most that go nowhere.':null,
  id.copies>0?`${s(id.copies,'other token')} on Solana ${id.copies===1?'borrows':'borrow'} the name right now. Check the address, not the ticker.`:null],id.state!=='unknown');
 if(!x)row('exit','Can you sell it again?','The test sale didn’t go through',['Jupiter did not answer. That says nothing about the coin.'],false);
 else row('exit','Can you sell it again?',x.kind==='both'?`Put in $${x.spent_usd}, get back ${money(x.back_usd)}`:x.kind==='sell_only'?`$${x.spent_usd} worth sells for ${money(x.back_usd)}`:x.kind==='buy_only'?'There’s a way in, and no way out':'No way to sell it found',[
  x.kind==='both'?`A test with live Jupiter quotes: $${x.spent_usd} of USDC in, and straight back out. Nothing was traded.`:'Tested with live Jupiter quotes. Nothing was traded.',
  tr&&Number.isFinite(tr.sells)?`${tr.sells?s(tr.sells,'sale'):'Not one sale'} in its deepest pool in the last 24 hours.`:null]);
 const mint=p?p.can_mint:v.can_mint,freeze=p?p.can_freeze:v.can_freeze,knows=typeof mint==='boolean'&&typeof freeze==='boolean';
 if(v.symbol!=='SOL'){
  const powers=flagged('power').length;
  row('power','Who controls it?',p?.can_take?'Someone can take it back':powers>1?`Its controller still has ${powers} powers`:mint===true?'Someone can print more':freeze===true?'Someone can freeze it':powers?'Someone still has a say':knows?'Nobody can print or freeze it':'Couldn’t read that',[
   mint===false?'No more can ever be created.':null,freeze===false?'Nobody can freeze it in your wallet.':null,
   p&&!p.can_take&&!p.starts_frozen&&!p.tax_pct?'No transfer tax, and no way to pull it out of your wallet.':null,knows?`Read from ${p?'Solana itself':'CoinGecko'}.`:null],knows);
  const top=v.top10_pct,one=v.top_wallet_pct;
  row('holders','Who holds it?',one!=null&&one>=50?`One wallet holds ${pctText(one)}`:top!=null?`The top 10 hold ${pctText(top)}`:v.holders!=null?s(v.holders,'wallet'):'Couldn’t read that',[
   one!=null&&one>=50&&top!=null&&!v.flags.some(f=>f.code==='CONCENTRATED')?`The top 10 together hold ${pctText(top)}.`:null,
   v.holders!=null?`${s(v.holders,'wallet')} in all.`:null,v.creator_pct!=null&&v.creator_pct<LIMITS.creator_pct[0]?`Its creator’s wallet holds ${v.creator_pct===0?'none':pctText(v.creator_pct)}.`:null],top!=null);
 }
 row('market','Is anyone trading it?',v.volume_24h_usd==null?'No trading data':v.volume_24h_usd<1?'Nobody today':`${usdText(v.volume_24h_usd)} today`,[
  v.liquidity_usd==null?null:v.depth_usd!=null&&v.depth_usd<v.liquidity_usd/100?`Its deepest pool claims ${usdText(v.liquidity_usd)}. Nearly all of that is the token itself.`:`${usdText(v.liquidity_usd)} in its deepest pool, against ${v.pool_against}.`,
  tr&&tr.traders>0&&Number.isFinite(tr.buys)?`${s(tr.traders,'wallet')} there in 24 hours: ${s(tr.buys,'buy')}, ${s(tr.sells??0,'sale')}.`:null,
  v.pool_age_days!=null&&!v.flags.some(f=>f.code==='NEW_POOL')?`Its oldest pool found is ${v.pool_age_days<60?ageText(v.pool_age_days):v.pool_age_days<730?`${Math.floor(v.pool_age_days/30.4)} months`:`${Math.floor(v.pool_age_days/365)} years`} old.`:null],v.liquidity_usd!=null);
 return out.sort((a,b)=>(a.id==='notice'?-1:b.id==='notice'?1:0)||(Math.min(RANK[a.level],2)-Math.min(RANK[b.level],2)));
}
