// Yeet Check on its own, outside ChatGPT, with live data: the same look-up and the same card that yeet_check serves.
// Read only, this computer only. It knows no account and no trade.
//   COINGECKO_API_KEY=... node scripts/check-preview.mjs
//   http://127.0.0.1:38995/       the card; ?q=<address, link, ticker or message>&theme=light
//   http://127.0.0.1:38995/mcp    YEET's whole tool list for any MCP client; only yeet_check answers, the rest say so
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createChecks} from '../connector/core/checks/checks.mjs';
import {createCoinGecko} from '../connector/core/checks/coingecko.mjs';
import {tradable} from '../connector/core/coins.mjs';
import {splitMints,CHECK_META_KEY} from '../connector/mcp/check-tool.mjs';
import {createMcpServer} from '../connector/mcp/tool-registration.mjs';
import {allScopes} from '../connector/scope-catalog.mjs';
import {StreamableHTTPServerTransport} from '../connector/node_modules/@modelcontextprotocol/sdk/dist/esm/server/streamableHttp.js';
if(!process.env.COINGECKO_API_KEY)throw Error('COINGECKO_API_KEY is not set');
const PORT=Number(process.env.PREVIEW_PORT||38995),HOST=`127.0.0.1:${PORT}`;
const checks=createChecks({entries:()=>tradable(),client:createCoinGecko({log:e=>console.log(JSON.stringify(e))})});
checks.ready();
const card=readFileSync(new URL('../connector/vendor/yeet-win/widget/check-v2.html',import.meta.url),'utf8');
const json=v=>JSON.stringify(v).replaceAll('<','\\u003c');
const answer=async a=>{const {view,addresses}=splitMints(await checks.lookup(a));return {structuredContent:view,_meta:addresses?{[CHECK_META_KEY]:addresses}:{}}};
const argsOf=q=>q.trim()?{query:q.trim()}:{trending:true};
const page=(q,theme)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yeet Check</title>
<style>:root{color-scheme:${theme}}body{margin:0;background:${theme==='light'?'#fff':'#212121'};color:${theme==='light'?'#09071C':'#F4F2FF'};font:16px/1.4 system-ui,sans-serif}main{max-width:460px;margin:auto;padding:16px 12px}
form{display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:12px}input,button{min-width:0;min-height:46px;box-sizing:border-box;border:1px solid #8E77FF;border-radius:14px;padding:0 12px;background:transparent;color:inherit;font:inherit}button{background:#E5FF3C;border:0;color:#09071C;font-weight:700}
label{display:grid;gap:4px;font-size:13px;opacity:.85}label input{font-size:16px}button{align-self:end}a{color:inherit}iframe{width:100%;border:0;height:720px;display:block}</style>
<main><form><label>Address, link, ticker or message<input name="q" value="${q.replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`)}" autocomplete="off"></label><input type="hidden" name="theme" value="${theme}"><button>Check</button></form>
<p><a href="/?theme=${theme}">Trending pools</a></p><iframe title="Yeet Check" src="/card?${new URLSearchParams({q,theme})}"></iframe></main>
<script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.source===f.contentWindow&&e.data?.height>0)f.style.height=e.data.height+24+'px'})</script>`;
// A connected account's tool list, with the core's answers replaced: /check is live, everything else refuses.
async function mcp(q,r){
 const callCore=async(path,body)=>{if(path==='/check'){const t=Date.now(),v=await checks.lookup(body);console.log(JSON.stringify({yeet_check:body.query??'trending',mode:v.mode,level:v.level,ms:Date.now()-t}));return v}console.log(JSON.stringify({other:path}));throw {error:'TEMPORARILY_UNAVAILABLE'}};
 const server=createMcpServer({token:{scope:allScopes.join(' '),sub:'preview'},callCore,env:{...process.env,YEET_COINGECKO_CHECKS:'on',YEET_P2:'1',YEET_HOW_IT_WORKS:'1'}}),transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
 r.on('close',()=>{transport.close();server.close()});await server.connect(transport);await transport.handleRequest(q,r);
}
createServer(async(q,r)=>{
 const send=(code,type,body)=>{r.writeHead(code,{'content-type':`${type}; charset=utf-8`,'cache-control':'no-store','x-content-type-options':'nosniff'});r.end(body)};
 try{
  if(q.headers.host!==HOST)return send(421,'text/plain','wrong host');
  const u=new URL(q.url,`http://${HOST}`),query=(u.searchParams.get('q')??'').slice(0,2000),theme=u.searchParams.get('theme')==='light'?'light':'dark';
  if(u.pathname==='/mcp'&&q.method==='POST')return mcp(q,r);
  if(q.method!=='GET')return send(405,'text/plain','GET only');
  if(u.pathname==='/')return send(200,'text/html',page(query,theme));
  if(u.pathname==='/api')return send(200,'application/json',JSON.stringify(await answer(argsOf(query))));
  if(u.pathname==='/card'){
   const a=await answer(argsOf(query));
   return send(200,'text/html',card.replace('<script>',()=>`<script>window.openai={theme:'${theme}',toolOutput:${json(a.structuredContent)},toolResponseMetadata:${json(a._meta)},notifyIntrinsicHeight:h=>parent.postMessage({height:h},'*'),openExternal:({href})=>window.open(href,'_blank','noopener'),sendFollowUpMessage:async({prompt})=>alert('To the chat: '+prompt),callTool:(_n,a)=>fetch('/api?'+new URLSearchParams({q:a.query})).then(x=>x.json())};</script><script>`));
  }
  send(404,'text/plain','not found');
 }catch(e){console.error(String(e?.message??e).slice(0,200));send(500,'text/plain','error')}
}).listen(PORT,'127.0.0.1',()=>console.log(`http://${HOST}/`));
