// yeet_check and the CoinGecko check on a quote, as the connector hands them out (docs/COINGECKO-CHECKS.md). On only with
// YEET_COINGECKO_CHECKS=on. The tool is this server's own and is not in the vendored contract: adding it there would
// raise the tools version, and everyone connected today would be told to refresh before YEET opens again.
import {readFileSync,existsSync} from 'node:fs';
import {toolError} from './errors.mjs';
import {usdText,pctText} from '../core/checks/math.mjs';
export const checkToolOn=(env=process.env)=>env.YEET_COINGECKO_CHECKS==='on';
export const CHECK_TOOL='yeet_check';
export const CHECK_URI='ui://yeet/check-v1.html';
/** Card-only `_meta` key: on a quote the check the basket card draws, on yeet_check the rows' token addresses. */
export const CHECK_META_KEY='yeet/check';
const CARD=new URL('../vendor/yeet-win/widget/check-v1.html',import.meta.url);
const time=iso=>typeof iso==='string'?`${iso.slice(11,16)} UTC`:'an unknown time';
const VERDICT={high:'HIGH RISK',caution:'look closer',clear:'no red flag in these checks',unknown:'not enough data for a verdict'};
const RULE='Never call a coin safe because of it, and never give advice.';

/** One coin in a sentence for the model. Only YEET's own symbols and the server's own words. */
function coinLine(c){
 const bits=[c.liquidity_usd!=null?`deepest pool ${usdText(c.liquidity_usd)}`:null,c.impact_pct!=null?`estimated price impact ${pctText(c.impact_pct)} at this size`:null,
  c.quote_gap_pct==null?null:c.quote_gap_pct>=0?`quote ${pctText(c.quote_gap_pct)} worse than CoinGecko's price, costs included`:`quote ${pctText(-c.quote_gap_pct)} better than CoinGecko's price`].filter(Boolean);
 return `${c.symbol}: ${VERDICT[c.level]??VERDICT.unknown}${bits.length?` (${bits.join('; ')})`:''}.${c.flags.map(f=>` ${f.text}`).join('')}${c.missing.length?` Not available: ${c.missing.join(', ')}.`:''}`;
}
/** The text block beside a quote. The trade goes on whatever it says, and whatever goes wrong here. */
export function checkText(v){try{return quoteText(v)}catch{return NO_DATA}}
const NO_DATA='CoinGecko had no data in time for this quote, so there is no check to report on it; the card may still get it. The trade is not affected.';
function quoteText(v){
 if(!Array.isArray(v?.coins)||!v.coins.length||!v.as_of)return 'CoinGecko had no data in time for this quote, so there is no check on it. The trade is not affected. Say so in a few words.';
 return `CoinGecko check, read at ${time(v.as_of)} (the card shows it): ${v.coins.map(coinLine).join(' ')} Mention any flag in one short sentence before they confirm, with CoinGecko named as the source. It informs only: do not hold the trade back. ${RULE}`;
}
/** yeet_check's text for the model. */
export function lookupText(v){
 if(v.mode==='token')return `Data from CoinGecko, read at ${time(v.as_of)}. ${coinLine({...v,symbol:v.symbol??'This token'})}${v.on_yeet?' YEET trades this coin.':' YEET does not trade this token: this is a look-up only.'} ${RULE}`;
 if(v.mode==='quote')return 'The check for the quote in the card.';
 if(v.mode==='trending')return `Trending Solana pools on CoinGecko, read at ${time(v.as_of)}. Trending means traded a lot, not good. ${RULE} Names are the tokens' own. YEET trades only the rows with on_yeet true.`;
 if(v.mode==='matches')return `${v.exact?'Several Solana tokens use this name':'No token has exactly this name; these are the closest'}, most traded first (CoinGecko, read at ${time(v.as_of)}). Copies are common: ask which one they mean. They can pick it in the card or paste its address.`;
 if(v.mode==='not_found')return 'CoinGecko found no Solana token for this. Ask for the token’s address.';
 return 'CoinGecko did not answer just now. Say that the check is not available; trading is not affected.';
}
/** A look-up without its addresses (structuredContent), and the addresses for the card (_meta). */
export function splitMints(v){
 if(!Array.isArray(v?.rows))return {view:v,mints:null};
 return {view:{...v,rows:v.rows.map(({mint,...r})=>r)},mints:v.rows.map(r=>r.mint)};
}

function outputSchema(z){
 const n=z.number().nullable(),t=z.string().nullable(),trades=z.object({buys:n,sells:n,traders:n}).nullable();
 const row=z.object({address_hint:z.string(),symbol:z.string(),name:t,price_usd:t,change_24h_pct:n,liquidity_usd:n,volume_24h_usd:n,pool_age_days:n,trades_24h:trades,on_yeet:z.boolean()}).strict();
 return z.object({
  mode:z.enum(['token','quote','matches','trending','not_found','unavailable']),source:z.literal('CoinGecko'),as_of:t.describe('When CoinGecko answered (UTC).'),
  query:t.optional(),exact:z.boolean().optional(),rows:z.array(row).max(10).optional(),
  symbol:t.optional(),name:t.optional().describe('The token’s own name: third-party text.'),address_hint:z.string().optional(),on_yeet:z.boolean().optional(),page:t.optional(),
  amount_usd:n.optional(),level:z.enum(['high','caution','clear','unknown']).optional().describe('clear: none of these checks raised a flag. It never means safe.'),
  flags:z.array(z.object({level:z.enum(['high','caution']),code:z.string(),text:z.string()}).strict()).optional(),missing:z.array(z.string()).optional(),
  impact_pct:n.optional().describe('Estimated price impact of amount_usd in the deepest pool, in percent, pool fees left out.'),
  impacts:z.array(z.object({usd:z.number(),pct:n}).strict()).optional(),price_usd:t.optional(),liquidity_usd:n.optional(),depth_usd:n.optional().describe('USD value of the smaller side of the deepest pool.'),
  pool_against:t.optional(),volume_24h_usd:n.optional(),change_24h_pct:n.optional(),pool_age_days:n.optional(),trades_1h:trades.optional(),trades_24h:trades.optional(),
  top10_pct:n.optional(),holders:n.optional(),holders_at:t.optional(),can_mint:z.boolean().nullable().optional(),can_freeze:z.boolean().nullable().optional(),
  recent:z.object({count:z.number(),since:z.string(),last:z.string(),largest_usd:n,largest_kind:t}).strict().nullable().optional(),
 }).strict();
}
export function registerCheckTool(server,{z,callCore,granted,hasScope,scope='yeet:read',cardMeta={}}){
 const card=existsSync(CARD)?readFileSync(CARD,'utf8'):null;
 if(card)server.registerResource('yeet-check-card',CHECK_URI,{mimeType:'text/html;profile=mcp-app',title:'YEET coin check',description:'CoinGecko’s onchain data about one Solana token, or the trending pools, with the flags it raises.'},async()=>({contents:[{uri:CHECK_URI,mimeType:'text/html;profile=mcp-app',text:card,
  _meta:{ui:{prefersBorder:true,csp:{connectDomains:[],resourceDomains:[]}},'openai/ui':{availableDisplayModes:['inline']},'openai/widgetDescription':'CoinGecko’s data about a Solana token or the trending pools. The card shows the numbers; do not repeat them all.','openai/widgetPrefersBorder':true,'openai/widgetCSP':{connect_domains:[],resource_domains:[],redirect_domains:['https://www.coingecko.com']}}}]}));
 const output=outputSchema(z);
 server.registerTool(CHECK_TOOL,{title:'Check a Solana token',
  description:'Looks up one Solana token, or the trending Solana pools, in CoinGecko’s onchain data: liquidity, pool age, volume, trades, top holders, estimated price impact and any red flags. Read only; it trades nothing and gives no advice.',
  inputSchema:z.object({
   query:z.string().min(1).max(64).optional().describe('The token’s symbol, name or Solana address, as the person gave it. Leave out for the trending pools.'),
   amount_usd:z.number().positive().max(1_000_000).optional().describe('Trade size in USD for the price impact, only if the person named one.'),
   trending:z.boolean().optional().describe('true: the trending Solana pools instead of one token.'),
   proposal_id:z.string().regex(/^p_[a-z0-9]{20}$/).optional().describe('Used by the YEET basket card only. Leave out.'),
   card_build:z.string().max(64).optional(),
  }).strict(),outputSchema:output,
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  _meta:{securitySchemes:[{type:'oauth2',scopes:[scope]}],...(card?{'openai/outputTemplate':CHECK_URI}:{}),ui:{...(card?{resourceUri:CHECK_URI}:{}),visibility:['model','app']},'openai/widgetAccessible':true,'openai/toolInvocation/invoking':'Checking with CoinGecko…','openai/toolInvocation/invoked':'CoinGecko data read'}},
  async input=>{
   if(!hasScope(granted,scope))return toolError({error:'REAUTH_REQUIRED'},undefined,{tool:CHECK_TOOL});
   try{
    const {card_build:_,...body}=input??{};
    const {card_check:quote,...answer}=await callCore('/check',body),{view,mints}=splitMints(answer),parsed=output.safeParse(view);
    if(!parsed.success)return toolError({error:'TEMPORARILY_UNAVAILABLE'},undefined,{tool:CHECK_TOOL});
    return {structuredContent:parsed.data,content:[{type:'text',text:lookupText(parsed.data)},{type:'text',text:JSON.stringify(parsed.data)}],_meta:{...cardMeta,...(quote?{[CHECK_META_KEY]:quote}:mints?{[CHECK_META_KEY]:{mints}}:{})}};
   }catch(e){return toolError(e,undefined,{tool:CHECK_TOOL})}
  });
}
