// Yeet Check: what people paste, which coin it is, and the verdict. fixtures/yeet-check.json holds the answers of CoinGecko,
// Solana and Jupiter as they came on 15 December 2026, for a token that calls itself "Circle xStock", one that calls itself
// BOOK OF MEME, and the real WIF. No network. Every dollar in a verdict comes from the quotes, none from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createChecks,agentView} from './checks.mjs';
import {createExit} from './exit.mjs';
import {readParsed} from './solana.mjs';
import {readQuery,isAddress} from './input.mjs';
import {createNames,tickerKey,nameKey} from './identity.mjs';
import {createCoinGecko} from './coingecko.mjs';
import {lookupText,splitMints} from '../../mcp/check-tool.mjs';
import {tradable} from '../coins.mjs';
const FX=JSON.parse(readFileSync(new URL('fixtures/yeet-check.json',import.meta.url),'utf8')),AT=Date.parse(FX.recorded_at);
const FAKE='44NtssE4miUssr6vdEi4Te75X19SUrS5amAd8pPLfWoT',REAL='XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1',FAKE_BOME='vJQxUDJvvgw2tAr4upWVUqtzpSiStjygMD813Fmpump',WIF='EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',BOME='ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82';
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const jupiter=(change=x=>x)=>async url=>{const u=new URL(url),from=u.searchParams.get('inputMint'),to=u.searchParams.get('outputMint'),q=from===USDC?FX.tokens[to]?.buy:FX.tokens[from]?.sell,a=change(q??{status:400,body:{errorCode:'NO_ROUTES_FOUND'}},from);return {ok:a.status===200,status:a.status,json:async()=>a.body}};
function service({client={},account,quotes}={}){
 const has=k=>async m=>FX.tokens[m]?.[k]?.data?{value:FX.tokens[m][k],at:AT}:null;
 return createChecks({entries:()=>tradable(),now:()=>AT,
  client:{token:has('token'),info:has('info'),holders:has('holders'),search:async()=>({at:AT,value:{data:[],included:[]}}),pools:async()=>null,composition:async()=>null,pool:async()=>null,coin:async()=>null,
   directory:async()=>({at:AT,value:new Map(Object.entries(FX.directory))}),memes:async()=>({at:AT,value:['official-trump','bonk','dogwifcoin','popcat','book-of-meme']}),...client},
  solana:{account:account??(async m=>m in FX.tokens?readParsed(FX.tokens[m].account):null)},exit:createExit({fetch:jupiter(quotes),now:()=>AT})});
}
const ANY=/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/;

test('the fake Circle stock: red, what it pretends to be, the money that comes back, and no offer to buy it',async()=>{
 const v=await service().lookup({query:`My friend says buy this Circle stock. Is it real? ${FAKE}`}),sold=Number(FX.tokens[FAKE].sell.body.outAmount)/1e6;
 assert.equal(v.mode,'token');assert.equal(v.level,'high');assert.equal(v.status,'Copycat');assert.equal(v.identity.state,'copy');
 assert.equal(v.identity.real.mint,REAL);assert.equal(v.identity.real.name,'Circle xStock');assert.equal(v.identity.stock,true);
 assert.match(v.headline,/^That’s not Circle xStock\./);assert.match(v.summary,/It calls itself Circle xStock\./);
 assert.equal(v.exit.back_usd,Number(sold.toFixed(2)));assert.ok(sold>1&&sold<2);
 const row=id=>v.rows.find(r=>r.id===id);
 assert.equal(row('exit').answer,`Put in $100, get back $${sold.toFixed(2)}`);assert.equal(row('exit').level,'high');
 assert.equal(row('real').level,'high');assert.match(row('holders').answer,/One wallet holds 96%/);assert.equal(v.on_yeet,false);
 const {view,addresses}=splitMints(v),text=lookupText(view);
 assert.match(text,/Do not offer to buy this token/);assert.match(text,/only as what this token pretends to be/);assert.doesNotMatch(text,/yeet_propose/);
 assert.doesNotMatch(JSON.stringify(view)+text,ANY,'the model reads no address');assert.deepEqual(addresses,{address:FAKE,real:REAL,copies:[]});
 assert.equal(agentView(v).address,FAKE);assert.equal(agentView(v).identity.real.address,REAL);
});
test('the amount is live: other quotes, other words; no answer from Jupiter is said, not guessed',async()=>{
 const more=await service({quotes:(q,from)=>from===FAKE?{status:200,body:{outAmount:'42500000'}}:q}).lookup({query:FAKE});
 assert.equal(more.rows.find(r=>r.id==='exit').answer,'Put in $100, get back $42.50');
 const down=await service({quotes:()=>({status:500,body:{}})}).lookup({query:FAKE});
 assert.equal(down.exit,null);assert.equal(down.level,'high','the copy is still a copy');assert.ok(down.missing.includes('the test sale'));
 assert.equal((await service({quotes:()=>({status:500,body:{}})}).lookup({query:'WIF'})).level,'unknown','no clean verdict without the test sale');
});
test('a copy of a meme coin YEET sells: a way in, none out, and the way to the real one',async()=>{
 const v=await service().lookup({query:`check this coin ${FAKE_BOME}`});
 assert.equal(v.identity.state,'copy');assert.equal(v.identity.real.mint,BOME);assert.equal(v.identity.real.yeet_symbol,'BOME');
 assert.equal(v.exit.kind,'buy_only');assert.ok(v.flags.some(f=>f.code==='NO_EXIT'&&f.level==='high'));
 assert.match(lookupText(splitMints(v).view),/YEET sells the real BOME/);
});
test('a genuine coin: no red flag is not "safe", and the buy stays one step away',async()=>{
 const v=await service().lookup({query:'is $WIF safe?'}),text=lookupText(splitMints(v).view);
 assert.equal(v.level,'clear');assert.equal(v.identity.state,'listed');assert.equal(v.status,'No red flag');assert.equal(v.on_yeet,true);
 assert.match(text,/go straight to yeet_propose with WIF/);assert.match(text,/Never call a coin safe, legit or low risk/);
 assert.doesNotMatch(JSON.stringify([v.headline,v.summary,v.rows]),/\bsafe\b/i);
 assert.equal(v.top_holders.length,5);assert.ok(v.top_holders[0].pct>10);
});
test('what people send: addresses, links, tickers, sentences, and things that are not a coin',()=>{
 for(const t of [FAKE,`is this safe? ${FAKE}`,`https://solscan.io/token/${FAKE}`,`https://pump.fun/coin/${FAKE}?x=1`,`https://jup.ag/swap/${USDC}-${FAKE}`,`“${FAKE}”.`])assert.deepEqual(readQuery(t),{kind:'address',address:FAKE,others:0},t);
 assert.equal(readQuery(`${FAKE} or ${WIF}?`).others,1);
 assert.deepEqual(readQuery('https://www.coingecko.com/en/coins/dogwifcoin'),{kind:'coin',id:'dogwifcoin'});
 for(const [t,name] of [['WIF','WIF'],['is bonk safe?','bonk'],['$wif legit?','wif'],['can I sell popcat again','popcat'],['book of meme','book of meme'],['is SOL ok','SOL']])assert.deepEqual(readQuery(t),{kind:'name',name},t);
 for(const t of ['','check this coin','is this safe?','my friend says buy this'])assert.equal(readQuery(t).kind,'nothing',t);
 assert.equal(readQuery('0x8dc686928241e69d693a7a7a7270429e3c6c509c').kind,'other_chain');
 assert.equal(readQuery(FAKE.slice(0,-1)).kind,'damaged');assert.equal(readQuery(FAKE.toLowerCase()).kind,'damaged');
 assert.equal(isAddress(FAKE),true);assert.equal(isAddress('1'.repeat(44)),false);
});
test('an address that is not a token: a pool leads to its coin, a token account to its mint, a wallet is named',async()=>{
 const POOL='EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx',is=x=>async m=>m===POOL?x:m in FX.tokens?readParsed(FX.tokens[m].account):null;
 const pool=async()=>({at:AT,value:{data:{relationships:{base_token:{data:{id:`solana_${WIF}`}},quote_token:{data:{id:`solana_${USDC}`}}}}}});
 assert.equal((await service({account:is({kind:'program'}),client:{pool}}).lookup({query:POOL})).symbol,'WIF');
 assert.equal((await service({account:is({kind:'holding',mint:WIF})}).lookup({query:POOL})).symbol,'WIF');
 for(const kind of ['wallet','missing'])assert.equal((await service({account:is({kind})}).lookup({query:POOL})).reason,kind);
 assert.equal((await service().lookup({query:'check this coin'})).mode,'which');
});
test('a copy needs evidence: the list must be there, and shared keys clear a token',async()=>{
 const book=createNames({directory:new Map(Object.entries(FX.directory)),memes:['dogwifcoin','popcat'],own:[]});
 const id=(name,symbol,over={})=>book.identify({mint:FAKE,name,symbol,...over}).state;
 assert.equal(id('Circle xStock','CRCLX'),'copy');assert.equal(id('Сircle xStосk','CRCLХ'),'copy','Cyrillic letters in it');assert.equal(id('Circle Internet xStock','CRCLx'),'copy','its ticker and its issuer’s name');
 assert.equal(id('Circle xStock','CRCLX',{keys:['K'],keysOf:m=>m===REAL?['K']:[]}),'unlisted','the same wallet controls both');
 assert.equal(id('Anything','USDC'),'copy','a dollar coin’s ticker is the claim');assert.equal(id('Santa Hat Wif','WIF'),'same_ticker');assert.equal(id('Crop Circle Cat','CCC'),'unlisted');
 assert.equal(createNames({directory:null}).identify({mint:FAKE,name:'Circle xStock',symbol:'CRCLX'}).state,'unknown');
 assert.equal(book.meant('popcat').id,'popcat');assert.equal(book.meant('nothing like it'),null);
 assert.equal(tickerKey('$WIF'),'wif');assert.equal(nameKey('The Official Popcat Coin'),'popcat');
});
test('Solana’s record: the powers a controller can keep',()=>{
 const mint=(info,program='spl-token-2022')=>readParsed({owner:'x',data:{program,parsed:{type:'mint',info:{decimals:6,mintAuthority:null,freezeAuthority:null,...info}}}});
 assert.deepEqual([mint({}).can_mint,mint({}).can_freeze,mint({}).can_take,mint({}).tax_pct],[false,false,false,0]);
 const x=mint({mintAuthority:WIF,extensions:[{extension:'permanentDelegate',state:{delegate:BOME}},{extension:'transferFeeConfig',state:{olderTransferFee:{transferFeeBasisPoints:0},newerTransferFee:{transferFeeBasisPoints:1200}}},{extension:'defaultAccountState',state:{accountState:'frozen'}}]});
 assert.equal(x.can_mint,true);assert.equal(x.can_take,true);assert.equal(x.tax_pct,12);assert.equal(x.starts_frozen,true);assert.deepEqual(x.keys,[WIF,BOME]);
 assert.equal(readParsed(null).kind,'missing');
});
test('CoinGecko’s list of Solana coins: whole or not at all',async()=>{
 const rows=n=>Array.from({length:n},(_,i)=>({id:`c${i}`,name:'N',symbol:'s',platforms:{solana:WIF.slice(0,-3)+String(1111+i).replace(/0/g,'x').slice(-3)}}));
 const read=async n=>createCoinGecko({env:{COINGECKO_API_KEY:'k'},fetch:async()=>({ok:true,json:async()=>rows(n)})}).directory();
 assert.equal(await read(20),null,'a short list would turn real coins into copies');
});
