// "Is it the real one?": a token against the Solana coins CoinGecko lists. Pure: no network.
// A copy is called a copy only on evidence: it is not listed, it carries a listed coin's name (or its ticker and its
// issuer's name), the listed one lives at another address, and the wallets that control the two are not the same.
import {CASH} from './math.mjs';
// Letters of other alphabets and digits that pass for Latin ones in a name.
const LOOKS=new Map(Object.entries({а:'a',е:'e',о:'o',р:'p',с:'c',у:'y',х:'x',і:'i',ѕ:'s',к:'k',м:'m',т:'t',н:'h',в:'b',ο:'o',α:'a',ε:'e',ι:'i',κ:'k',ν:'v',ρ:'p',τ:'t',υ:'u'}));
const plain=s=>[...String(s??'').normalize('NFKD').toLowerCase()].map(c=>LOOKS.get(c)??c).join('').replace(/\p{M}/gu,'');
/** "$WIF", "wif", "WІF" (with a Cyrillic letter) -> "wif". */
export const tickerKey=s=>plain(s).replace(/[^\p{L}\p{N}]/gu,'');
/** A name without the words people add to make it sound genuine. */
export const nameKey=s=>plain(s).replace(/\b(the|official|real|original|coin|token|on solana)\b/g,' ').replace(/[^\p{L}\p{N}]/gu,'')||tickerKey(s);
// Companies that issue stock tokens. A token with one of these names in its own claims to be theirs.
const ISSUERS=[/x\s?stocks?\b/i,/\bondo\b/i,/backpack sec/i,/\bpre\s?stocks?\b/i,/tessera/i,/securitize/i];
export const stockIssuer=name=>{const i=ISSUERS.findIndex(r=>r.test(String(name??'')));return i<0?null:i};
/** The same first and last four characters: the only part of an address most apps show. */
export const sameEnds=(a,b)=>a!==b&&a.slice(0,4)===b.slice(0,4)&&a.slice(-4)===b.slice(-4);
/**
 * directory: mint -> {id,name,symbol} (CoinGecko's Solana coins) or null when it could not be read.
 * memes: CoinGecko ids of Solana meme coins, largest first. own: YEET's own coins, [{symbol,name,mint}].
 */
export function createNames({directory,memes=[],own=[]}){
 const rank=new Map(memes.map((id,i)=>[id,i])),ownMints=new Set(own.map(o=>o.mint)),byName=new Map(),byTicker=new Map();
 // YEET's coins first, then CoinGecko's meme coins by size, then the rest of the list.
 const place=x=>ownMints.has(x.mint)?-1:rank.get(x.id)??1e6;
 const put=(m,k,x)=>{if(!k)return;const a=m.get(k);if(a)a.push(x);else m.set(k,[x])};
 const all=[...(directory??new Map())].map(([mint,c])=>({mint,...c}));
 for(const o of own)if(!directory?.has(o.mint))all.push({mint:o.mint,id:null,name:o.name,symbol:o.symbol});
 for(const x of all){put(byName,nameKey(x.name),x);put(byTicker,tickerKey(x.symbol),x)}
 for(const m of [byName,byTicker])for(const a of m.values())a.sort((x,y)=>place(x)-place(y));
 const known=x=>place(x)<1e6||Object.hasOwn(CASH,x.mint);
 return {
  ready:!!directory,
  listed:mint=>directory?.get(mint)??null,
  byId:id=>all.find(x=>x.id===id)??null,
  /** The well-known coin a person means by a ticker or a name, or null. */
  meant(q){const t=byTicker.get(tickerKey(q))?.find(known),n=byName.get(nameKey(q))?.find(known);return t&&n?(place(t)<=place(n)?t:n):t??n??null},
  /** {state, real}. state: listed | copy | same_ticker | unlisted | unknown. */
  identify({mint,name,symbol,keys=[],keysOf=()=>[]}){
   if(directory?.has(mint)||ownMints.has(mint))return {state:'listed',real:null};
   if(!directory)return {state:'unknown',real:null};
   const t=tickerKey(symbol),n=nameKey(name),issuer=stockIssuer(name),other=x=>x.mint!==mint;
   const named=(n?byName.get(n)??[]:[]).filter(other),ticked=(t?byTicker.get(t)??[]:[]).filter(other);
   const both=named.find(x=>tickerKey(x.symbol)===t);
   const ends=all.find(x=>sameEnds(mint,x.mint)&&(tickerKey(x.symbol)===t||nameKey(x.name)===n));
   const real=ends??both??(issuer===null?null:ticked.find(x=>stockIssuer(x.name)===issuer)??null)
    // SOL, USDC and USDT: the ticker alone is the claim. A known meme coin: its full name is.
    ??ticked.find(x=>Object.hasOwn(CASH,x.mint))??named.find(x=>known(x)&&n.length>3)??null;
   if(real){const theirs=new Set(keysOf(real.mint));return keys.some(k=>theirs.has(k))?{state:'unlisted',real:null}:{state:'copy',real,same_ends:real===ends}}
   const ticker=ticked.find(known);
   return ticker?{state:'same_ticker',real:ticker}:{state:'unlisted',real:null};
  },
  isListed:mint=>!!directory?.has(mint)||ownMints.has(mint),
 };
}
