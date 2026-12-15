// yeet_check and the check beside a quote, through the connector: off changes nothing; on, the card gets the numbers in
// _meta and the model one text block; a broken check never costs the person their quote.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createMcpServer} from '../tool-registration.mjs';
import {createAgentMcpServer,AGENT_TOOL_NAMES} from '../agent.mjs';
import {allScopes} from '#scope-catalog';
import {createChecks} from '../../core/checks/checks.mjs';
import {tradable} from '../../core/coins.mjs';
const fx=n=>JSON.parse(readFileSync(new URL(`../../core/checks/fixtures/${n}.json`,import.meta.url),'utf8'));
const r=n=>async()=>({value:fx(n),at:Date.parse('2026-12-15T09:55:00Z')});
const checks=createChecks({entries:()=>tradable(),client:{token:r('wif-token'),info:r('wif-info'),trending:r('trending')},solana:{account:async()=>null},exit:{roundTrip:async()=>null},now:()=>Date.parse('2026-12-15T09:55:00Z')});
const quote={proposal_id:'p_k3m9x2q7v4b8n1c5z6wa',revision:1,direction:'yeet',amount_usdc:'20',legs:[{symbol:'WIF',parts:1,amount_in:'20',est_out:'187',est_out_usd:'19.46',min_out:'185'}],totals:{in_usd:'20',out_usd:'19.46',cost_pct:2.7,time_estimate_s:45},quoted_at:'2026-12-15T09:55:00Z',warnings:[],next:'⚡ YEET is ready in the card.'};
const args={request_id:'6f1c2b1e-6d0f-4a57-9a53-0c4f0f3f1a11',amount_usdc:'20',legs:[{symbol:'WIF',parts:1}]};
const ADDRESS=/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/;
async function connect(callCore,{env={},scope=allScopes.join(' ')}={}){
 const server=createMcpServer({token:{scope,sub:'x'},callCore,env}),client=new Client({name:'t',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 await server.connect(a);await client.connect(b);return {client,close:async()=>{await client.close();await server.close()}};
}
const ON={env:{YEET_COINGECKO_CHECKS:'on'}};
test('off: no tool, and a quote is answered exactly as before',async()=>{
 const a=await connect(async()=>quote),b=await connect(async()=>({...quote,card_check:{status:'ready'}}));
 try{assert.ok(!(await a.client.listTools()).tools.some(t=>t.name==='yeet_check'));
  assert.deepEqual(await b.client.callTool({name:'yeet_propose',arguments:args}),await a.client.callTool({name:'yeet_propose',arguments:args}))}finally{await a.close();await b.close()}
});
test('on: every other tool is listed unchanged; the check is the card’s, the model reads one block',async()=>{
 const off=await connect(async()=>quote),on=await connect(async()=>({...quote,card_check:await checks.forProposal(quote)}),ON);
 try{
  const A=(await off.client.listTools()).tools,B=(await on.client.listTools()).tools;assert.deepEqual(B.filter(t=>t.name!=='yeet_check'),A);
  assert.equal(B.find(t=>t.name==='yeet_check').annotations.readOnlyHint,true);
  const x=await off.client.callTool({name:'yeet_propose',arguments:args}),y=await on.client.callTool({name:'yeet_propose',arguments:args});
  assert.deepEqual(y.structuredContent,x.structuredContent);assert.equal(y._meta['yeet/check'].coins[0].symbol,'WIF');
  assert.deepEqual(y.content.slice(0,-1),x.content);assert.match(y.content.at(-1).text,/^CoinGecko check, read at 09:55 UTC.*WIF: no red flag/);assert.match(y.content.at(-1).text,/do not hold the trade back/);
 }finally{await off.close();await on.close()}
});
test('the card: the tool names the new address, and the address before it serves the same card',async()=>{
 const c=await connect(async()=>({}),ON);
 try{
  const t=(await c.client.listTools()).tools.find(t=>t.name==='yeet_check'),read=async uri=>(await c.client.readResource({uri})).contents[0];
  assert.equal(t._meta['openai/outputTemplate'],'ui://yeet/check-v2.html');assert.equal(t._meta.ui.resourceUri,'ui://yeet/check-v2.html');
  const now=await read('ui://yeet/check-v2.html'),before=await read('ui://yeet/check-v1.html');
  assert.match(now.text,/See all checks/);assert.equal(before.uri,'ui://yeet/check-v1.html');assert.deepEqual({...before,uri:now.uri},now);
 }finally{await c.close()}
});
test('a malformed or missing check never costs the quote',async()=>{
 for(const card_check of [{},{coins:[{}],as_of:'x'},{coins:'no'},{status:'pending',as_of:null,coins:[]}]){
  const c=await connect(async()=>({...quote,card_check}),ON);
  try{const x=await c.client.callTool({name:'yeet_propose',arguments:args});assert.equal(x.isError,undefined);assert.equal(x.structuredContent.proposal_id,quote.proposal_id);assert.match(x.content.at(-1).text,/not affected/)}finally{await c.close()}
 }
});
test('yeet_check: the model reads no address, the card gets them; the read scope is needed',async()=>{
 const c=await connect(async(route,body)=>{assert.equal(route,'/check');return checks.lookup(body)},ON);
 try{
  const t=await c.client.callTool({name:'yeet_check',arguments:{query:'WIF'}});assert.equal(t.structuredContent.mode,'token');assert.doesNotMatch(JSON.stringify([t.structuredContent,t.content]),ADDRESS);
  assert.equal(t.isError,undefined);assert.match(t._meta['yeet/check'].address,ADDRESS);assert.equal(t.structuredContent.rows[0].question.length>0,true);assert.match(t.content[0].text,/go straight to yeet_propose with WIF/);
  const l=await c.client.callTool({name:'yeet_check',arguments:{trending:true}});assert.doesNotMatch(JSON.stringify([l.structuredContent,l.content]),ADDRESS);
  assert.equal(l._meta['yeet/check'].mints.length,l.structuredContent.rows.length);assert.match(l._meta['yeet/check'].mints[0],ADDRESS);
 }finally{await c.close()}
 const n=await connect(async()=>{throw Error('not asked')},{...ON,scope:'openid'});
 try{assert.equal(JSON.parse((await n.client.callTool({name:'yeet_check',arguments:{query:'WIF'}})).content[0].text).error,'REAUTH_REQUIRED')}finally{await n.close()}
});
test('the agent host: agent_check only with the switch, read only, and it asks the agent route',async()=>{
 for(const env of [{},{YEET_COINGECKO_CHECKS:'on'}]){
  const asked=[],server=createAgentMcpServer({token:{scope:'yeet:read'},env,callCore:async(p,b)=>{asked.push([p,b]);return {mode:'trending'}}}),client=new Client({name:'t',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  try{
   const {tools}=await client.listTools(),names=tools.map(t=>t.name);
   if(!env.YEET_COINGECKO_CHECKS){assert.deepEqual(names,[...AGENT_TOOL_NAMES]);continue}
   assert.deepEqual(names,[...AGENT_TOOL_NAMES,'agent_check']);assert.equal(tools.at(-1).annotations.readOnlyHint,true);
   await client.callTool({name:'agent_check',arguments:{trending:true}});assert.deepEqual(asked,[['/agent/check',{trending:true}]]);
  }finally{await client.close();await server.close()}
 }
});
test('routing: the description and the instructions send an address, a link or "is this safe" to yeet_check, only with the switch on',async()=>{
 const on=await connect(async()=>({}),ON),off=await connect(async()=>({}));
 try{
  const d=(await on.client.listTools()).tools.find(t=>t.name==='yeet_check');
  for(const w of [/Look before you yeet/,/token address or a link/,/is this safe\?/,/check this coin/,/in the same turn/,/Not for a price.*yeet_coin/,/not for buying \(yeet_propose\)/,/never calls a coin safe/])assert.match(d.description,w);
  assert.match(on.client.getInstructions(),/Yeet Check \(yeet_check\) comes first, before yeet_coin/);assert.doesNotMatch(off.client.getInstructions(),/yeet_check/);
 }finally{await on.close();await off.close()}
});
