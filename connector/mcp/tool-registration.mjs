import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod';
import {toolError} from './errors.mjs';
import {toolSchemas,toolSpecs,zodSchema,registrationInput,META_KEYS} from './tool-contract.mjs';
import {registerWidgets,toolMeta,CONFIRM_META_KEY} from './widgets.mjs';
import {instructionsFor} from './instructions.mjs';
import {guidanceFor,styleFor,uiFor,updateNote,newcomer} from './guidance.mjs';
import {SIGNER_META_KEY,signerMetaFromEnv} from '#shared/signing.mjs';
import {staleness as processStaleness,staleKey,appRefresh,withRefresh,BUILD_META_KEY,TOOLS_VERSIONS,classifyToolsVersion,loggedVersion} from './refresh.mjs';
import {refreshGuidance} from './guidance.mjs';
import {hasScope} from '#scope-catalog';
import {log as slog,instrumentToolCalls} from '#shared/log.mjs';
import {withLinkToken} from '#shared/link-token.mjs';
import {CHECK_LINE,CHECK_META_KEY,checkText,checkToolOn,registerCheckTool} from './check-tool.mjs';
/**
 * The card's signer for one result. The trade page address is handed out only bound to the account (the core's
 * signed hint on it); with no hint the card gets the signer without a page address, never an unbound one.
 */
export function boundSigner(signer,hint){
 const {sign_page_url:page,...rest}=signer;
 return hint?{...rest,sign_page_url:withLinkToken(page,'h',hint)}:rest;
}
/** The shape of a signed link token (shared/link-token.mjs); the connector only passes it on, it holds no key. */
const LINK_TOKEN=/^v1\.[A-Za-z0-9_-]{8,300}\.[A-Za-z0-9_-]{43}$/;
/** Card-only `_meta` key for the connected account (contract x-yeet-meta.account): the device check in the trade card. */
export const ACCOUNT_META_KEY='yeet/account';
/** Card-only `_meta` key for the Add funds card's deposit addresses (contract x-yeet-meta.deposit, $defs.deposit). */
export const DEPOSIT_META_KEY='yeet/deposit';
const DEPOSIT_ADDRESS=Object.freeze({solana:/^[1-9A-HJ-NP-Za-km-z]{32,44}$/,base:/^0x[0-9a-fA-F]{40}$/});
/** The core's `card_deposit` as the card gets it, or undefined: one address per known network, each fitting its
 * network, the default among them. Anything else is dropped rather than shown: a wrong address loses the money. */
export function depositMeta(v){
 if(!v||typeof v!=='object'||!Array.isArray(v.networks))return undefined;
 const networks=[];
 for(const n of v.networks.slice(0,2)){
  if(!n||typeof n!=='object'||typeof n.network!=='string'||!Object.hasOwn(DEPOSIT_ADDRESS,n.network)||typeof n.address!=='string'||!DEPOSIT_ADDRESS[n.network].test(n.address)||networks.some(x=>x.network===n.network))return undefined;
  networks.push({network:n.network,address:n.address});
 }
 return networks.length&&networks.some(n=>n.network===v.default)?{default:v.default,networks}:undefined;
}

/** Card-only `_meta` key for the coin card's chart (contract x-yeet-meta.chart): the 24 hourly prices, never read by the model. */
export const CHART_META_KEY=META_KEYS.chart;
export function coinSymbol(value){
 if(typeof value!=='string')return null;
 const s=value.trim().replace(/^\$/,'').toUpperCase();
 return /^[A-Z0-9]{2,12}$/.test(s)?s:null;
}
/** The core's `card_chart` as the card may read it: 2 to 48 positive numbers, or nothing. */
export function chartMeta(value){
 const p=value?.points;
 return Array.isArray(p)&&p.length>=2&&p.length<=48&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0)?{points:p.slice()}:undefined;
}
/** Core route per tool: route(args) -> [core route, body or undefined for GET]. Everything else about a tool (title,
 * description, schemas, annotations, scope, card, visibility, widget access, card-only confirm) is the contract's. */
const ROUTES={
 yeet_overview:()=>['/overview'],
 // The device step on its own card, on request: the same answer as the overview.
 yeet_profile:()=>['/overview'],
 yeet_terms:()=>['/terms'],
 // Keys, custody and the key export: the same for every account (core how-it-works.mjs holds the words).
 yeet_how_it_works:()=>['/how-it-works'],
 // `session`: ChatGPT's anonymized conversation id, recorded with the acceptance (never an argument of the tool).
 yeet_accept_terms:(args,session)=>['/terms/accept',{...args,source:'chat',...(session?{session}:{})}],
 yeet_referral:()=>['/referral'],
 apply_referral:args=>['/referral',args],
 yeet_home:()=>['/home'],
 yeet_coins:()=>['/coins'],
 // One coin by its symbol as a person may write it ("wif", "$WIF"); anything that cannot be a symbol is the coin refusal.
 yeet_coin:({symbol})=>{const s=coinSymbol(symbol);if(!s)throw {error:'COIN_NOT_SUPPORTED'};return [`/coins/${s}`]},
 yeet_propose:args=>['/proposals',args],
 yeet_quote:({proposal_id,...rest})=>[`/proposals/${proposal_id}/quote`,rest],
 execute_trade:args=>['/trades',args],
 submit_trade_signature:({trade_id,...rest})=>[`/trades/${trade_id}/signature`,rest],
 trade_status:({trade_id})=>[`/trades/${trade_id}`],
 yeet_portfolio:()=>['/portfolio'],
 // `method` (crypto | card) only picks the card's view: the connector echoes it, the core is not asked.
 yeet_fund:()=>['/fund'],
 skeet_propose:args=>['/proposals/skeet',args],
 yeet_leaderboard:({board='xp',window})=>[`/leaderboard/${board}${window?`/${window}`:''}`],
 yeet_checkin:()=>['/checkin'],
 // The fair wheel's seed and spin id, when the card sends them (the contract lists them from the fair-wheel tools version).
 daily_spin:({client_seed,spin_id}={})=>['/spin',{...(client_seed!==undefined?{client_seed}:{}),...(spin_id!==undefined?{spin_id}:{})}],
 lucky_wheel:()=>['/lucky'],
 lucky_spin:({lucky_id})=>['/lucky/spin',{lucky_id}],
 // Registered once the pinned contract lists the tool.
 yeet_set_username:({username})=>['/username',{username}],
};
/** daily_spin's text for the model: one plain sentence (the card reads structuredContent). */
export function spinText(r){
 const s=r?.stamp;
 if(!s)return `You won ${r.xp_won} XP.`;
 const set=s.set_completed?`, completing a ${s.coin} set${r.set_bonus_xp>0?` YEET spin.head.bonus: ${r.set_bonus_xp}.`:''}`:'';
 const more=r.spins_available>0?`, and you have ${r.spins_available} more spin${r.spins_available===1?'':'s'} today`:'';
 return `You won ${r.xp_won} XP and a ${s.coin} stamp (${s.filled} of ${s.slots})${set}${more}.`;
}
/** Tools whose core result may carry fields the pinned contract does not list yet (stamps): cut to the contract's
 * top-level properties so the closed output schema still passes; the fields flow through once the contract lists them. */
// yeet_home and the proposals carry `limits` (XP tier caps: tier, per_trade_usdc, daily_limit_usdc, left_today_usdc).
const CUT_TO_CONTRACT=new Set(['yeet_overview','yeet_profile','daily_spin','yeet_home','yeet_propose','yeet_quote','skeet_propose']);
/** Leaves out of `data.sign_requests` (in place) every request whose kind the output schema does not list. Returns data. */
export function cutSignRequests(outputSchema,data){
 const kinds=outputSchema?.properties?.sign_requests?.items?.properties?.kind?.enum;
 if(Array.isArray(data?.sign_requests)&&Array.isArray(kinds))data.sign_requests=data.sign_requests.filter(r=>kinds.includes(r?.kind));
 return data;
}
/** lucky_wheel and lucky_spin: one plain sentence for the model (the card reads structuredContent). */
export function luckyText(r){
 const l=r?.lucky;
 if(!l)return "YEET luckyText.";
 const coins=l.wheel.map(w=>w.coin).join(', ');
 if(l.claimed)return `Lucky wheel claimed: your bonus spin is ready in the card.`;
 if(l.slice===null)return `Today's lucky wheel: ${coins}. Spin it in the card.`;
 return `The lucky wheel landed on ${l.wheel[l.slice].coin}: YEET ${l.amount_usdc} USDC into ${l.wheel[l.slice].coin} for a bonus spin and a ${l.wheel[l.slice].coin} stamp.`;
}
/** yeet_overview's text for the model: the person in one line (one USDC number, no wallet, no chain), then the
 * follow-ups to offer. */
export function overviewText(r){
 const bits=[r.usdc===null?null:`${r.usdc} USDC`,r.xp===null?null:`${r.xp} XP (${r.tier})`,r.streak_days===null?null:`${r.streak_days}-day streak`,
  r.holdings_count===null?null:`${r.holdings_count} coin${r.holdings_count===1?'':'s'} held`].filter(Boolean);
 const win=r.top_winner?` Biggest winner: ${r.top_winner.symbol}, up ${r.top_winner.pct}% on their average YEET price.`:'';
 const open=r.checkin_open===true?' Today\'s daily check-in is still open.':'';
 const paused=r.trading==='paused'?' Trading is paused right now.':'';
 // The current terms not accepted: the terms come first, and no next step is offered until they are (owner, 2026-11-15).
 if(r.terms?.accepted===false)return `YEET overviewText: ${r.username} ${bits.join(', ')} ${paused} ${r.terms.mode==='page'?', which they accept on the YEET terms page':': the YEET terms card is up'}.`;
 // Someone with no landed trade yet gets the two first-steps buttons of the layout note, not the suggestions.
 if(newcomer(r)&&r.trading!=='paused')return `${r.username}: ${bits.join(', ')}.${open}${paused} Offer next: the two first-steps buttons of the YEET layout note.`;
 return `${r.username}: ${bits.join(', ')}.${open}${win}${paused} Offer next: ${r.suggestions.filter(s=>s?.id!=='referral').map(s=>`${s.label} ("${s.say}")`).join('; ')}.`;
}
/** yeet_checkin's text for the model: the streak, the XP and whether a spin is waiting. */
export function checkinText(r){
 const c=r?.checkin;if(!c)return 'The daily check-in is not available right now.';
 const left=Number.isInteger(c.spins_available)?c.spins_available:c.spin_available?1:0;
 return `Daily check-in: ${c.streak_days}-day streak, ${c.total} XP. ${left>0?`${left} spin${left===1?' is':'s are'} waiting in the card.`:'Today\'s spin is done.'}`;
}

export const fundText=(r,networks)=>`YEET fundText.`;
/** The stated minimum of one deposit, for the model: the card names the network ("Send at least 5 USDC on Solana to
 * this address."); the model reads the same with the network name(s) the card offers and never an address. No reason, no warning. */
const NETWORK_NAME={solana:'Solana',base:'Base'};
export function minimumText(r,networks){
 if(typeof r?.min_deposit_usdc!=='string'||!/^\d{1,6}(\.\d{1,2})?$/.test(r.min_deposit_usdc)||!Array.isArray(r.methods)||!r.methods.includes('crypto'))return '';
 // the networks the card offers (their names only, from the card-only block; never an address)
 const names=(Array.isArray(networks)?networks:[]).map(n=>NETWORK_NAME[n?.network]).filter(Boolean);
 return ` Send at least ${r.min_deposit_usdc} USDC${names.length===1?` on ${names[0]}`:names.length===2?` on ${names[0]} or ${names[1]}, whichever is chosen in the card,`:''} to the address in the card.`;
}
/** yeet_terms and yeet_accept_terms: what the model reads first, in one line; the JSON follows in structuredContent. */
/** yeet_profile's text for the model: the name, XP, tier and streak. Nothing else of the overview is in it. */
export const profileText=r=>`Profile: ${r.username}${r.xp===null?'':`, ${r.xp} XP`} (${r.tier})${r.streak_days===null?'':`, ${r.streak_days}-day streak`}.`;
export const termsText=r=>r.terms.accepted?`The person accepted the YEET terms.`:`The person has not accepted the YEET terms.${r.terms.mode==='page'?'':"YEET termsText."} For your yeet_accept_terms call only, never shown to the person: version ${r.terms.version} and the id in brackets before each statement. Statements: ${r.terms.statements.map(s=>`[${s.id}${s.required?'':', optional'}] ${s.text} ${s.url}`).join(' | ')}`;
export const acceptText=r=>`Recorded: the person accepted the YEET terms. They are in.${r.overview?` ${overviewText(r.overview)}`:''}`;
/** yeet_how_it_works: each section as one line, with its link when it has one. */
export const howText=r=>`How YEET works. ${r.how_it_works.sections.map(s=>`${s.title}: ${s.text}${s.url?` (${s.url})`:''}`).join(' | ')}`;
export const referralText=r=>r.status==='applied'?`YEET referralText: ${r.code}.`:r.status==='skipped'?'They skipped the win code. The card is up if they want to type one.':"YEET referralText.";
const TEXT={yeet_how_it_works:howText,yeet_terms:termsText,yeet_accept_terms:acceptText,yeet_referral:referralText,apply_referral:referralText,yeet_overview:overviewText,yeet_profile:profileText,yeet_fund:fundText,yeet_checkin:checkinText,daily_spin:spinText,lucky_wheel:luckyText,lucky_spin:luckyText};
/** Tools registered only when their own switch is 1 (default off: tools/list then lists them nowhere). */
export const OPT_IN=Object.freeze({yeet_how_it_works:'YEET_HOW_IT_WORKS'});
/** P0 and P1 are always registered; P2 (leaderboard, spin) only with YEET_P2=1; an OPT_IN tool only with its switch. */
export const registeredTools=(env=process.env)=>Object.values(toolSpecs).filter(t=>(t.priority!=='P2'||env.YEET_P2==='1')&&(!Object.hasOwn(OPT_IN,t.name)||env[OPT_IN[t.name]]==='1'));
export const TOOLS=Object.freeze(Object.values(toolSpecs).map(t=>Object.freeze({...t,route:ROUTES[t.name]})));
for(const t of TOOLS)if(!t.route)throw Error(`No core route for contract tool ${t.name}`);

/** Results that carry `_meta['yeet/signer']` (CARD-SIGNING.md section 2.3a): the overview (its card checks the device
 * sign-in and shows the sign-in when needed), the proposals the card trades from and the trade answers it follows. Card-only, like the confirm code; never in structuredContent or content. */
export const SIGNER_TOOLS=new Set(['yeet_propose','yeet_quote','skeet_propose','execute_trade','submit_trade_signature','trade_status']);
/** The answers with a quote: they can carry the core's `card_check`. */
const CHECKED_TOOLS=new Set(['yeet_propose','yeet_quote','skeet_propose']);
/** The default for createMcpServer's `log` (one JSON line per event): through the shared logger. */
const sharedLine=line=>{try{const {event,...fields}=JSON.parse(line);slog.info(event,fields)}catch{}};
/** toolsVersions: {current, past} (refresh.mjs TOOLS_VERSIONS, the contract's); log: one JSON line per event. */
export function createMcpServer({token,callCore,env=process.env,staleness=processStaleness,toolsVersions=TOOLS_VERSIONS,log=sharedLine}) {
 const server=new McpServer({name:'yeet',version:'0.2.0'},{instructions:checkToolOn(env)?`${instructionsFor(env)} ${CHECK_LINE}`:instructionsFor(env)});
 // Signing set up here (https RESOURCE, PRIVY_APP_ID, vendored signer): the signing cards declare the signing domains
 // and the trade results tell the card where the signer and the signing page are. Otherwise both stay off.
 const signer=signerMetaFromEnv(env);
 registerWidgets(server,{signOrigin:signer?new URL(signer.sign_page_url).origin:null});
 const meta=scope=>({securitySchemes:[{type:'oauth2',scopes:[scope]}]});
 // Guidance offers the wheel and the leaderboard only when they are registered (P2).
 const ctx={tools:new Set(registeredTools(env).map(t=>t.name))};
 for(const tool of registeredTools(env)){
  const {name,scope}=tool,schemas=toolSchemas[name],route=ROUTES[name];
  const output=zodSchema(z,schemas.output);
  const versioned=Object.hasOwn(schemas.advertisedInput.properties??{},'app_version');
  server.registerTool(name,{title:tool.title,description:tool.description,inputSchema:registrationInput(z,name),outputSchema:output,
   annotations:tool.annotations,_meta:{...meta(scope),...toolMeta(name)}},async(input,extra)=>{
   const granted=token.scope?.split(' ')??[];
   // An old scope name counts as its current one (yeet:trade is yeet:prepare).
   if(!hasScope(granted,scope))return toolError({error:'REAUTH_REQUIRED'},ctx,{tool:name});
   // card_build (refresh.mjs): which card build made this call. Never sent on to core. A call without it on a tool the
   // model can see is the model's own call: its result is where the model is told about a stale app, once.
   const {card_build:cardBuild,app_version:appVersion,...args}=input??{};
   const key=staleKey(token,extra?._meta);
   staleness.note(key,{cardBuild,cardOnly:!tool.visible});
   // app_version (refresh.mjs classifyToolsVersion): which tool list the model's own entry call comes from. A card's
   // call carries its build instead and is not judged here. Never sent on to core.
   if(versioned&&cardBuild===undefined){
    const version=classifyToolsVersion(appVersion,toolsVersions);
    if(version!=='current')log(JSON.stringify({event:'tools_version',tool:name,class:version,value:loggedVersion(appVersion),current:toolsVersions.current}));
    if(version==='outdated'){
     // A list this server advertised before: nothing is loaded. The model is told to say they refresh YEET and start a
     // new chat; the welcome card shows "Update YEET" (an error result: the text, no structuredContent). The card's
     // build rides along so that a card from an older build marks itself too.
     staleness.mark(key,{told:true});
     const refused=toolError({error:'APP_OUTDATED'},ctx,{tool:name});
     return {...refused,_meta:{...refused._meta,[BUILD_META_KEY]:staleness.build}};
    }
    // No value, not a version, or one this server never advertised: never refused. The overview answers as always and
    // carries the soft refresh hint (once per conversation, below).
    if(version!=='current')staleness.mark(key);
   }
   const tellRefresh=tool.visible&&cardBuild===undefined&&staleness.take(key);
   try{
    const session=typeof extra?._meta?.['openai/session']==='string'?extra._meta['openai/session'].slice(0,200):undefined;
    const [path,body]=route(args,session);
    const result=await callCore(path,body);
    // The one-time confirm code goes to the card only (_meta). content repeats structuredContent, so neither may carry it.
    const isObject=result&&typeof result==='object'&&!Array.isArray(result);
    const confirm=tool.confirm&&isObject?result.confirm:undefined;
    const listed=CUT_TO_CONTRACT.has(name)&&schemas.output.properties?new Set(Object.keys(schemas.output.properties)):null;
    // The connected account (user id, email for the device code, wallets) goes to the card only, like the confirm code.
    const account=isObject&&result.card_account&&typeof result.card_account==='object'?result.card_account:undefined;
    // The signed hint for the trade page link (core account-login.mjs hintFor): card only, on the signer's page address.
    const hint=isObject&&typeof result.card_hint==='string'&&LINK_TOKEN.test(result.card_hint)?result.card_hint:undefined;
    // The Add funds card's deposit addresses: card only, and only on yeet_fund. No address is ever in what the model reads.
    const deposit=name==='yeet_fund'&&isObject?depositMeta(result.card_deposit):undefined;
    // The coin card's chart points: card only (they would only make the model's result longer).
    const chart=CHART_META_KEY&&isObject?chartMeta(result.card_chart):undefined;
    // The CoinGecko check beside a quote (check-tool.mjs): the card draws it, the model reads one text block. Never in structuredContent.
    const check=CHECKED_TOOLS.has(name)&&checkToolOn(env)&&isObject&&result.card_check&&typeof result.card_check==='object'?result.card_check:undefined;
    const shown=isObject?Object.fromEntries(Object.entries(result).filter(([k])=>k!=='confirm'&&k!=='guidance'&&k!=='card_account'&&k!=='card_hint'&&k!=='card_deposit'&&k!=='card_chart'&&k!=='card_check'&&(!listed||listed.has(k)))):result;
    
    const data=name==='yeet_fund'&&isObject&&(args.method==='crypto'||args.method==='card')?{...shown,method:args.method}:shown;
    // A sign request of a kind the pinned contract does not list yet (the ledger route's near_intent,
    // docs/LEDGER-ROUTE.md) is left out, so the closed output schema still passes: the trade stays open and is
    // approved on the YEET page, which reads its requests from core directly. Once the contract lists the kind the
    // request flows through. Every kind of the chain route is listed: nothing of it is ever cut.
    if(isObject)cutSignRequests(schemas.output,data);
    // Owner ruling 2026-11-14: no "Got a win code?" button among the overview's suggestions; codes come up as a tour
    // step and once after the first daily spin or first landed YEET (guidance.mjs). The field stays as the core sends it.
    if(isObject&&name==='yeet_overview'&&Array.isArray(data.suggestions))data.suggestions=data.suggestions.filter(s=>s?.id!=='referral');
    // Agent guidance (guidance.mjs): for the model, in structuredContent (the card ignores it) and in the text it reads.
    const own=isObject?guidanceFor(name,data,ctx):undefined;
    const guidance=tellRefresh&&isObject?withRefresh(refreshGuidance(),own):own;
    const refresh=tellRefresh&&name==='yeet_overview'&&isObject?{app_refresh:appRefresh()}:{};
    const parsed=output.safeParse(guidance?{...data,...refresh,guidance}:data);
    if(!parsed.success){slog.error('output_rejected',{tool:name,issues:parsed.error.issues.slice(0,4).map(i=>({path:i.path.join('.'),code:i.code,message:String(i.message).slice(0,80)}))});return toolError({error:'TEMPORARILY_UNAVAILABLE'},ctx,{tool:name});}
    const text=TEXT[name]?TEXT[name](name==='yeet_fund'?parsed.data:result,name==='yeet_fund'?deposit?.networks:undefined):JSON.stringify(parsed.data);
    // Card only: the server's card build, so a card built from another commit can tell it is stale.
    const cardMeta={[BUILD_META_KEY]:staleness.build,...(confirm?{[CONFIRM_META_KEY]:confirm}:{}),...(account?{[ACCOUNT_META_KEY]:account}:{}),...(deposit?{[DEPOSIT_META_KEY]:deposit}:{}),...(chart?{[CHART_META_KEY]:chart}:{}),...(check?{[CHECK_META_KEY]:check}:{}),...(signer&&SIGNER_TOOLS.has(name)?{[SIGNER_META_KEY]:boundSigner(signer,hint)}:{})};
    // The one-sentence tools (spin, lucky wheel) carry the guidance as a second text block; JSON text already has it.
    // The style reminder (guidance.mjs STYLED): its own text block after the guidance, on read-type results only.
    // Text only, never structuredContent: the output schemas are closed and stay as they are.
    const style=isObject?styleFor(name,data):undefined;
    // The layout notes (guidance.mjs UI), text only like the style reminder: the update card right after the JSON on the
    // result that tells the model the app is out of date, the result's own layout (welcome, consent, next steps) after
    // the guidance.
    const update=tellRefresh&&isObject?updateNote():undefined;
    const ui=isObject?uiFor(name,data,ctx):undefined;
    const content=[{type:'text',text},...(update?[{type:'text',text:update}]:[]),...(TEXT[name]&&parsed.data.guidance?[{type:'text',text:parsed.data.guidance}]:[]),...(ui?[{type:'text',text:ui}]:[]),...(style?[{type:'text',text:style}]:[]),...(check?[{type:'text',text:checkText(check)}]:[])];
    return {structuredContent:parsed.data,...(Object.keys(cardMeta).length?{_meta:cardMeta}:{}),content};
   }catch(e){return toolError(e,ctx,{tool:name})}
  });
 }
 if(checkToolOn(env))registerCheckTool(server,{z,callCore,granted:token.scope?.split(' ')??[],hasScope,cardMeta:{[BUILD_META_KEY]:staleness.build}});
 // One tool_call line per tools/call, at dispatch (shared/log.mjs): also the calls the SDK refuses before a handler.
 instrumentToolCalls(server,{endpoint:'chatgpt',token});
 return server;
}
