// The CoinGecko check: calculations, flags, the client, the proposal decorator and the look-up. The fixtures are
// CoinGecko's own answers, recorded 2026-12-15 09:54 UTC (descriptions and trader addresses left out). No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cashPools,quoteGapPct,ageDays,assess,worst,WSOL} from './math.mjs';
import {createCoinGecko,checksOn} from './coingecko.mjs';
import {createChecks,withCheck,withAgentCheck,agentView} from './checks.mjs';
import {tradable} from '../coins.mjs';
const fx=n=>JSON.parse(readFileSync(new URL(`fixtures/${n}.json`,import.meta.url),'utf8'));
const WIF='EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',AT=Date.parse('2026-12-15T09:55:00Z');
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} is not ${b}`);
const client=(over={})=>{const r=n=>async()=>({value:fx(n),at:AT});return {token:r('wif-token'),info:r('wif-info'),trending:r('trending'),search:r('trending'),pools:async()=>null,composition:async()=>null,...over}};
const checks=(over)=>createChecks({entries:()=>tradable(),client:client(over),solana:{account:async()=>null},exit:{roundTrip:async()=>null},now:()=>AT});
const proposal=(over={})=>({proposal_id:'p_abcdefghij0123456789',direction:'yeet',legs:[{symbol:'WIF',amount_in:'20',est_out:'187',est_out_usd:'19.46'}],...over});

test('the quote against CoinGecko: a buy and a sale, worse is positive',()=>{
 near(quoteGapPct('yeet',{amount_in:'105',est_out:'100'},1),5);
 near(quoteGapPct('yeet',{amount_in:'95',est_out:'100'},1),-5);
 near(quoteGapPct('skeet',{amount_in:'100',est_out_usd:'97'},1),3);
 assert.equal(quoteGapPct('yeet',{amount_in:'5',est_out:'0'},1),null);assert.equal(quoteGapPct('yeet',{amount_in:'5',est_out:'5'},null),null);
});
test('pools: only against USDC, USDT or SOL, deepest first, depth is the smaller side',()=>{
 const p=cashPools(fx('wif-token').included,WIF);
 assert.deepEqual(p.map(x=>x.against),['SOL','SOL'],'the pool against another meme coin is left out');
 near(p[0].depth_usd,1523772.88438,1);near(p[1].depth_usd,15502.70001,1);
 assert.deepEqual(p[0].h24,{buys:1060,sells:1287,traders:151});
 assert.deepEqual(cashPools(null,WIF),[]);assert.deepEqual(cashPools([{}],WIF),[]);assert.deepEqual(cashPools(fx('wif-token').included,WSOL),[]);
 near(ageDays('2026-12-14T09:55:00Z',AT),1);assert.equal(ageDays('2027-01-01T00:00:00Z',AT),null);assert.equal(ageDays(null,AT),null);
});
const good={depth_usd:1e6,volume_24h_usd:1e6,age_days:400,h24:{traders:500},quote_gap_pct:1,change_24h_pct:1,top10_pct:20,can_mint:false,can_freeze:false,honeypot:null};
test('flags at their limits; no pool data is never "clear"; missing data is named',()=>{
 assert.deepEqual(assess(good),{level:'clear',flags:[],missing:[]});
 const codes=o=>assess({...good,...o}).flags.map(f=>`${f.level}:${f.code}`);
 assert.deepEqual(codes({depth_usd:49_999}),['caution:THIN_POOL']);assert.deepEqual(codes({depth_usd:4_999}),['high:THIN_POOL']);
 assert.deepEqual(codes({age_days:.5}),['high:NEW_POOL']);assert.deepEqual(codes({top10_pct:80}),['high:CONCENTRATED']);
 assert.deepEqual(codes({h24:{traders:3}}),['high:FEW_TRADERS']);assert.deepEqual(codes({change_24h_pct:-30}),['caution:FALLING']);
 assert.deepEqual(codes({quote_gap_pct:-9}),[],'a better quote is no flag');assert.deepEqual(codes({can_mint:true,quote_gap_pct:9}),['high:QUOTE_WORSE','caution:CAN_MINT'],'worst first');
 const none=assess({...good,depth_usd:null,top10_pct:null});assert.equal(none.level,'unknown');assert.deepEqual(none.missing,['pool liquidity','top holders']);
 assert.deepEqual(assess({...good,top10_pct:null,can_mint:null,can_freeze:null},{major:true}).missing,[]);
 assert.equal(worst(['clear','unknown','caution']),'unknown');
});
test('a proposal: every number comes from the recorded answer',async()=>{
 const v=await checks().forProposal(proposal()),c=v.coins[0];
 assert.equal(v.status,'ready');assert.equal(v.source,'CoinGecko');assert.equal(v.as_of,'2026-12-15T09:55:00Z');
 assert.equal(c.price_usd,'0.104113');assert.equal(c.liquidity_usd,3050974.22);assert.equal(c.volume_24h_usd,536586.05);assert.equal(c.top10_pct,45);assert.equal(c.holders,264917);
 near(c.quote_gap_pct,(20/187/0.104112644-1)*100,.01);assert.doesNotMatch(JSON.stringify(v),/impact/,'no estimate beside a real quote');
 assert.doesNotMatch(JSON.stringify(v),/[1-9A-HJ-NP-Za-km-z]{32,44}/,'no address');
 const gone=await checks({token:async()=>null}).forProposal(proposal());assert.equal(gone.status,'missing');assert.equal(gone.coins[0].level,'unknown');
 const half=await checks({info:async()=>null}).forProposal(proposal());assert.deepEqual(half.coins[0].missing,['top holders','mint control','freeze control']);
});
test('the decorator never waits, never throws, and off it is not there',async()=>{
 const out=proposal(),run=(svc,on=true)=>withCheck({on:()=>on,checks:()=>svc})(async()=>out)({}, {}, {legs:[{symbol:'WIF'}]}, {});
 assert.equal(await run(null,false),out);
 assert.equal((await run(checks())).card_check.status,'ready');
 const hang=new Promise(()=>{}),t=Date.now(),slow=await run({warm(){},forProposal:()=>hang});
 assert.equal(slow.card_check.status,'pending');assert.ok(Date.now()-t<100);
 assert.equal((await run({warm(){throw Error('x')},forProposal:async()=>{throw Error('x')}})).card_check.status,'missing');
 assert.equal(await run({warm(){},forProposal(){throw Error('x')}}),out);
 await assert.rejects(withCheck({on:()=>true,checks:()=>checks()})(async()=>{throw Error('BALANCE_LOW')})({}, {}, {}, {}),/BALANCE_LOW/,'a refusal stays the engine’s');
 // A requote without legs starts reading the coins of the proposal it belongs to.
 const warmed=[],d=withCheck({on:()=>true,checks:()=>({warm:s=>warmed.push(s),forProposal:async()=>null})})(async()=>out);
 await d({}, {}, {legs:[{symbol:'WIF'}]}, {});await d({}, {}, undefined, {params:{id:out.proposal_id},body:{}});assert.deepEqual(warmed,[['WIF'],['WIF']]);
 // Another account's proposal id is not known to this one.
 await d({}, {accountId:'other'}, undefined, {params:{id:out.proposal_id},body:{}});assert.deepEqual(warmed.at(-1),[]);
});
test('look-up: a YEET symbol is that coin; a shared name is a list, most traders first; trending hides nothing',async()=>{
 const v=await checks().lookup({query:'$wif'});
 assert.equal(v.mode,'token');assert.equal(v.on_yeet,true);assert.equal(v.address_hint,'EKpQ…zcjm');assert.equal(v.level,'unknown','no list and no test sale: no verdict');
 const t=await checks().lookup({trending:true});assert.equal(t.mode,'trending');assert.ok(t.rows.some(r=>r.symbol==='TWO'&&r.trades_24h.traders>0));
 const pool=(id,traders,liq)=>({attributes:{reserve_in_usd:String(liq),base_token_price_usd:'1',pool_created_at:'2026-01-01T00:00:00Z',transactions:{h24:{buys:1,sells:1,unique_traders:traders}}},relationships:{base_token:{data:{id:`solana_${id}`}},quote_token:{data:{id:`solana_${WSOL}`}}}});
 const A='A'.repeat(43),B='B'.repeat(43),tok=id=>({id:`solana_${id}`,type:'token',attributes:{symbol:'ZZZ',name:'Z'}});
 const m=await checks({search:async()=>({at:AT,value:{data:[pool(A,1,5e6),pool(B,900,1e5)],included:[tok(A),tok(B)]}})}).lookup({query:'zzz'});
 assert.equal(m.mode,'matches');assert.deepEqual(m.rows.map(r=>r.mint),[B,A]);
 assert.equal((await checks({trending:async()=>null}).lookup({trending:true})).mode,'unavailable');
});
test('the client: key in the header only, one request per path, a cap a minute, an old answer keeps its time',async()=>{
 let t=0,n=0,ok=true;const seen=[],logs=[];
 const c=createCoinGecko({env:{COINGECKO_API_KEY:'test-key'},now:()=>t,perMinute:3,log:e=>logs.push(e),fetch:async(u,o)=>{n++;seen.push([u,o.headers]);if(!ok)throw Error('down');return {ok:true,json:async()=>({data:{}})}}});
 await Promise.all([c.token(WIF),c.token(WIF)]);assert.equal(n,1);
 assert.ok(!seen[0][0].includes('test-key'));assert.equal(seen[0][1]['x-cg-pro-api-key'],'test-key');
 ok=false;t=46_000;assert.deepEqual(await c.token(WIF),{value:{data:{}},at:0});await c.token(WIF);assert.equal(n,2,'not retried at once');
 t=400_000;assert.equal(await c.token(WIF),null,'too old to show');
 ok=true;await c.trending();await c.search('x');assert.equal(await c.search('y'),null,'over the cap');
 assert.doesNotMatch(JSON.stringify(logs),/test-key|EKpQ/);
 assert.equal(checksOn({YEET_COINGECKO_CHECKS:'on'}),false);assert.equal(checksOn({COINGECKO_API_KEY:'k'}),false);assert.equal(checksOn({YEET_COINGECKO_CHECKS:'on',COINGECKO_API_KEY:'k'}),true);
});
test('an agent gets the same check on its quote, and the full addresses in a list',async()=>{
 const quote={quote_id:'p_abcdefghij0123456789',revision:1,side:'buy',legs:proposal().legs},remember=new Map(),run=(svc,on=true)=>withAgentCheck({on:()=>on,checks:()=>svc,remember})('acct',['$wif'],async()=>quote);
 assert.deepEqual(await run(null,false),quote,'off: the quote as it was');
 const v=await run(checks()),{coingecko_check:c,...rest}=v;assert.deepEqual(rest,quote);assert.equal(c.coins[0].symbol,'WIF');assert.match(c.attribution,/CoinGecko/);
 assert.deepEqual(remember.get('acct:p_abcdefghij0123456789').legs,quote.legs);
 const slow=await run({warm(){},forProposal:()=>new Promise(()=>{})});assert.match(slow.coingecko_check.next,/agent_check/);
 await assert.rejects(withAgentCheck({on:()=>true,checks:()=>checks()})('acct','not a list',async()=>{throw Error('LIMIT_EXCEEDED')}),/LIMIT_EXCEEDED/);
 const t=agentView(await checks().lookup({trending:true}));assert.ok(t.rows.every(r=>r.address.length>=32&&!('mint' in r)));assert.match(t.attribution,/CoinGecko/);
});
