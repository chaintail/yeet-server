// What a person sends to Yeet Check: an address, a link, a ticker, or a whole chat message with one of them inside.
// Pure: no network.
import {CASH} from './math.mjs';
const ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** A Solana address: base58 that decodes to exactly 32 bytes. A lost or swapped-in character usually fails this. */
export function isAddress(s){
 if(typeof s!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s))return false;
 let n=0n;for(const c of s)n=n*58n+BigInt(ALPHABET.indexOf(c));
 let bytes=0;while(n>0n){n>>=8n;bytes++}
 return bytes+/^1*/.exec(s)[0].length===32;
}
// Words around a coin's name in a question. What is left of a short message is the name.
const FILLER=new Set(('a an the this that these it its is are was be do does did can could should would will i me my we you he she they friend guy someone somebody sent send told tells says said gave '+
 'safe real legit fake scam scams rug rugged rugpull honeypot copy copycat official good bad ok okay worth risky risk sus suspicious trust dump '+
 'check look lookup at up into about what whats who how why when where tell show find please pls plz hey hi yo yeet yeets skeet look before here now today '+
 'coin coins token tokens meme memecoin memecoins shitcoin crypto solana sol address contract ca link one ones thing on of for to in and or if not no yes out again back '+
 'buy buying sell selling sold ape aping get got dm im id ive isnt any by with from chatgpt coingecko').split(' '));
/**
 * text -> {kind:'address', address, others} | {kind:'coin', id} | {kind:'name', name} | {kind:'other_chain'} |
 * {kind:'damaged'} | {kind:'nothing'}. `others`: how many more addresses the message holds.
 */
export function readQuery(raw){
 const text=String(raw??'').normalize('NFKC').replace(/[​-‏⁠﻿]/g,'').trim().slice(0,2000);
 if(!text)return {kind:'nothing'};
 const words=text.match(/[A-Za-z0-9]+/g)??[],found=[...new Set(words.filter(isAddress))];
 // USDC, USDT or SOL in a swap link is what the person pays with, never the question, unless it is all there is.
 const asked=found.filter(a=>!Object.hasOwn(CASH,a)),list=asked.length?asked:found;
 if(list.length)return {kind:'address',address:list[0],others:list.length-1};
 const page=/coingecko\.com\/(?:[a-z-]{2,5}\/)?coins\/([a-z0-9-]{1,80})/i.exec(text);
 if(page)return {kind:'coin',id:page[1].toLowerCase()};
 if(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])|\b(?:EQ|UQ)[A-Za-z0-9_-]{46}|\bT[1-9A-HJ-NP-Za-km-z]{33}\b/.test(text))return {kind:'other_chain'};
 // A long mix of letters and digits is an address that lost a character or its capitals.
 if(words.some(w=>w.length>=28&&/\d/.test(w)&&/[a-z]/i.test(w)))return {kind:'damaged'};
 const plain=text.replace(/https?:\/\/\S+/gi,' '),ticker=/\$([\p{L}][\p{L}\p{N}]{0,19})/u.exec(plain);
 if(ticker)return {kind:'name',name:ticker[1]};
 // Of a sentence, what is left between the filler at its two ends: "is book of meme safe?" -> "book of meme".
 const all=plain.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu)??[],filler=w=>FILLER.has(w.toLowerCase().replace(/['’.-]/g,''));
 if(all.every(filler))return all.some(w=>/^sol(ana)?$/i.test(w))?{kind:'name',name:'SOL'}:{kind:'nothing'};
 const from=all.findIndex(w=>!filler(w));let to=all.findLastIndex(w=>!filler(w));
 if(/^of$/i.test(all[to+1]??'')&&all[to+2])to+=2;
 const name=all.slice(from,Math.min(to+1,from+4)).join(' ').slice(0,40);
 return {kind:'name',name};
}
