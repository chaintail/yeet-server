// The check card on its own, outside ChatGPT, with live CoinGecko data: the same look-up and the same template that
// yeet_check serves. Read only, this computer only. It knows no account and no trade.
//   COINGECKO_API_KEY=... node scripts/check-preview.mjs     then http://127.0.0.1:38890/
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createChecks} from '../connector/core/checks/checks.mjs';
import {createCoinGecko} from '../connector/core/checks/coingecko.mjs';
import {tradable} from '../connector/core/coins.mjs';
import {splitMints,CHECK_META_KEY} from '../connector/mcp/check-tool.mjs';
if(!process.env.COINGECKO_API_KEY)throw Error('COINGECKO_API_KEY is not set');
const PORT=Number(process.env.PREVIEW_PORT||38890),HOST=`127.0.0.1:${PORT}`;
const checks=createChecks({entries:()=>tradable(),client:createCoinGecko({log:e=>console.log(JSON.stringify(e))})});
const card=readFileSync(new URL('../connector/vendor/yeet-win/widget/check-v1.html',import.meta.url),'utf8');
const json=v=>JSON.stringify(v).replaceAll('<','\\u003c');
const answer=async a=>{const {view,mints}=splitMints(await checks.lookup(a));return {structuredContent:view,_meta:mints?{[CHECK_META_KEY]:{mints}}:{}}};
const argsOf=(q,usd)=>{const query=typeof q==='string'?q.trim().slice(0,64):'',n=Number(usd);return {...(query?{query}:{trending:true}),...(n>0&&n<=1e6?{amount_usd:n}:{})}};
const page=(q,usd)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>YEET coin check</title>
<style>:root{color-scheme:dark}body{margin:0;background:#09071C;color:#F4F2FF;font:16px/1.4 system-ui,sans-serif}main{max-width:460px;margin:auto;padding:16px 12px}
form{display:grid;grid-template-columns:1fr 92px auto;gap:8px;margin-bottom:12px}input,button{min-width:0;min-height:46px;box-sizing:border-box;border:1px solid #37316E;border-radius:14px;padding:0 12px;background:#131032;color:inherit;font:inherit}button{background:#E5FF3C;border:0;color:#09071C;font-weight:700}
label{display:grid;gap:4px;font-size:13px;color:#9C98C8}label input{color:#F4F2FF;font-size:16px}button{align-self:end}a{color:#E5FF3C}iframe{width:100%;border:0;height:720px;display:block}</style>
<main><form><label>Token or address<input name="q" value="${q.replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`)}" autocomplete="off"></label><label>Size, $<input name="usd" inputmode="decimal" value="${usd}"></label><button>Check</button></form>
<p><a href="/">Trending pools</a></p><iframe title="Coin check" src="/card?${new URLSearchParams({q,usd})}"></iframe></main>
<script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.source===f.contentWindow&&e.data?.height>0)f.style.height=e.data.height+24+'px'})</script>`;
createServer(async(q,r)=>{
 const send=(code,type,body)=>{r.writeHead(code,{'content-type':`${type}; charset=utf-8`,'cache-control':'no-store','x-content-type-options':'nosniff'});r.end(body)};
 try{
  if(q.headers.host!==HOST)return send(421,'text/plain','wrong host');
  const u=new URL(q.url,`http://${HOST}`),query=(u.searchParams.get('q')??'').slice(0,64),n=Number(u.searchParams.get('usd')),usd=n>0?String(n):'';
  if(q.method!=='GET')return send(405,'text/plain','GET only');
  if(u.pathname==='/')return send(200,'text/html',page(query,usd));
  if(u.pathname==='/api')return send(200,'application/json',JSON.stringify(await answer(argsOf(query,usd))));
  if(u.pathname==='/card'){
   const a=await answer(argsOf(query,usd));
   return send(200,'text/html',card.replace('<script>',()=>`<script>window.openai={theme:'dark',toolOutput:${json(a.structuredContent)},toolResponseMetadata:${json(a._meta)},notifyIntrinsicHeight:h=>parent.postMessage({height:h},'*'),openExternal:({href})=>window.open(href,'_blank','noopener'),callTool:(_n,a)=>fetch('/api?'+new URLSearchParams({q:a.query})).then(x=>x.json())};</script><script>`));
  }
  send(404,'text/plain','not found');
 }catch(e){console.error(String(e?.message??e).slice(0,200));send(500,'text/plain','error')}
}).listen(PORT,'127.0.0.1',()=>console.log(`http://${HOST}/`));
