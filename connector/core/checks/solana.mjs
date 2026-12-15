// What Solana itself says about an address, for Yeet Check: is it a token, and who still has power over it. One read-only
// call (getAccountInfo); nothing is signed or sent. Never throws: null when no node answers.
const SYSTEM='11111111111111111111111111111111',PROGRAMS=new Set(['spl-token','spl-token-2022']);
const key=v=>typeof v==='string'&&v&&v!==SYSTEM?v:null;
/** A jsonParsed account -> {kind: missing | wallet | holding (a token account, with its mint) | mint (with its facts) | program}. */
export function readParsed(v){
 if(v===null)return {kind:'missing'};
 const d=v?.data,info=d?.parsed?.info;
 if(PROGRAMS.has(d?.program)&&d.parsed?.type==='account'&&typeof info?.mint==='string')return {kind:'holding',mint:info.mint};
 if(PROGRAMS.has(d?.program)&&d.parsed?.type==='mint'&&info){
  const ext=new Map((Array.isArray(info.extensions)?info.extensions:[]).map(e=>[e?.extension,e?.state??{}]));
  const fee=ext.get('transferFeeConfig'),bps=f=>Number(f?.transferFeeBasisPoints)||0;
  return {kind:'mint',decimals:Number(info.decimals),
   /** Who controls it. Two tokens of one issuer share these; a copy does not. */
   keys:[info.mintAuthority,info.freezeAuthority,ext.get('permanentDelegate')?.delegate].map(key).filter(Boolean),
   can_mint:key(info.mintAuthority)!==null,can_freeze:key(info.freezeAuthority)!==null,
   // Extensions of the newer token program. Each of them can undo a sale or a holding after the fact.
   can_take:key(ext.get('permanentDelegate')?.delegate)!==null,tax_pct:fee?Math.max(bps(fee.olderTransferFee),bps(fee.newerTransferFee))/100:0,
   starts_frozen:ext.get('defaultAccountState')?.accountState==='frozen',paused:ext.get('pausableConfig')?.paused===true,
   hook:key(ext.get('transferHook')?.programId)!==null};
 }
 return {kind:v?.owner===SYSTEM?'wallet':'program'};
}
export function createSolana({fetch:fetchImpl=globalThis.fetch,now=Date.now,env=process.env,timeoutMs=3000,ttl=60_000,max=500}={}){
 const cache=new Map(),urls=[...new Set([env.SOLANA_RPC_URL?.trim(),'https://api.mainnet-beta.solana.com','https://solana-rpc.publicnode.com'].filter(Boolean))];
 async function ask(address){
  for(const url of urls){
   try{
    const r=await fetchImpl(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:[address,{encoding:'jsonParsed'}]}),signal:AbortSignal.timeout(timeoutMs)});
    const b=await r.json();
    if(r.ok&&b?.result&&'value' in b.result)return {...readParsed(b.result.value),at:now()};
   }catch{/* the next node */}
  }
  return null;
 }
 return {account(address){
  const hit=cache.get(address);if(hit&&now()-hit.at<ttl)return hit.promise;
  const promise=ask(address).then(v=>{if(!v)cache.delete(address);return v});
  cache.set(address,{at:now(),promise});if(cache.size>max)cache.delete(cache.keys().next().value);
  return promise;
 }};
}
