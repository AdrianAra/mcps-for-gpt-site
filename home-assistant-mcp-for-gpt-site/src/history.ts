// Read-only adapter for Home Assistant's official History REST endpoint.
// Transport and SafeState projection are supplied by the existing authenticated Hub.
type Row = Record<string, unknown>;
type ErrorCode = 'BAD_ARGUMENTS' | 'BAD_RESPONSE' | 'HISTORY_CURSOR_STALE';
type Reject = (code: ErrorCode) => never;
type Get = (path: string) => Promise<unknown>;
type SafeState = {entity_id:string;state:string|null;availability:string;state_redacted?:boolean;attributes?:Row};
const isoPattern = '(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2}):(\\d{2})(?:\\.(\\d{1,6}))?(Z|[+-]\\d{2}:\\d{2})';
const ISO = new RegExp('^'+isoPattern+'$');
const INPUT_ISO = new RegExp('^(?!.*\\.\\d{4,})'+isoPattern+'$');
const CURSOR = /^v1\.[1-9]\d{0,7}\.[a-f0-9]{64}$/;
export const HISTORY_MAX_BYTES = 4_194_304;
const DAY = 86_400_000;
const PAGE_BYTES = 32_000;
export const historyProperties = {
  start_time:{type:'string',pattern:INPUT_ISO.source,maxLength:29,description:'Inicio inclusivo ISO 8601 con Z o desfase explícito, hasta milisegundos. Para «hoy», medianoche local del usuario con su desfase de esa fecha.'},
  end_time:{type:'string',pattern:INPUT_ISO.source,maxLength:29,description:'Fin exclusivo ISO 8601 con zona, máximo siete días de intervalo. Para «hoy hasta ahora», fija el instante actual y reutilízalo al paginar.'},
  include_attributes:{type:'boolean',default:false,description:'Incluye solo los atributos de telemetría permitidos, nunca datos sensibles.'},
  changes_only:{type:'boolean',default:true,description:'Omite actualizaciones sin cambio efectivo de estado. false incluye también registros de atributos del Recorder.'},
  limit:{type:'integer',minimum:1,maximum:100,default:50,description:'Máximo total de eventos por página entre todas las entidades; el estado inicial se devuelve aparte.'},
  cursor:{type:'string',maxLength:80,pattern:CURSOR.source,description:'Copia next_cursor con los mismos IDs, intervalo y opciones hasta que sea null.'},
} as const;

const record = (x:unknown):x is Row => !!x && typeof x==='object' && !Array.isArray(x);
function parseTime(value:unknown, input=false) {
  if(typeof value!=='string') return null;
  const m=(input?INPUT_ISO:ISO).exec(value);
  if(!m || m[0]!==value) return null;
  const [,y,mo,d,h,min,s,frac='',zone]=m;
  if(Number(y)<1000 || Number(mo)<1 || Number(mo)>12 || Number(d)<1 ||
    Number(d)>new Date(Date.UTC(+y,+mo,0)).getUTCDate() || +h>23 || +min>59 || +s>59 ||
    (zone!=='Z' && (+zone.slice(1,3)>23 || +zone.slice(4)>59))) return null;
  const ms=Date.parse(value);
  if(!Number.isFinite(ms)) return null;
  // Home Assistant serializes microseconds. Preserve them in comparisons and output.
  const us=ms*1000+Number(frac.padEnd(6,'0').slice(3));
  const utc=new Date(ms).toISOString().slice(0,19)+'.'+frac.padEnd(6,'0')+'Z';
  return {ms,us,utc};
}

export async function readHistory(args:Row, deps:{
  get:Get; reject:Reject; validId:(v:unknown)=>v is string;
  project:(row:Row,id:string,include:boolean)=>SafeState|null;
}) {
  const {get,reject,validId,project}=deps;
  const ids=args.entity_ids;
  const start=parseTime(args.start_time,true), end=parseTime(args.end_time,true);
  const limit=Object.hasOwn(args,'limit')?args.limit:50;
  const include=Object.hasOwn(args,'include_attributes')?args.include_attributes:false;
  const changes=Object.hasOwn(args,'changes_only')?args.changes_only:true;
  const cursor=args.cursor;
  if(!Array.isArray(ids)||ids.length<1||ids.length>10||new Set(ids).size!==ids.length||!ids.every(validId)||
     !start||!end||end.ms<=start.ms||end.ms-start.ms>7*DAY||
     typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>100||
     typeof include!=='boolean'||typeof changes!=='boolean'||
     (Object.hasOwn(args,'cursor')&&(typeof cursor!=='string'||!CURSOR.test(cursor)||cursor.trim()!==cursor))) return reject('BAD_ARGUMENTS');

  const query=new URLSearchParams({filter_entity_id:ids.join(','),end_time:new Date(end.ms).toISOString(),
    significant_changes_only:'0'});
  // Recorder uses strict > start and synthesizes a baseline at the requested start.
  // Read one millisecond earlier, classify all pre-start rows as context only, and
  // preserve a real transition exactly at the user's requested start.
  const raw=await get('/api/history/period/'+encodeURIComponent(new Date(start.ms-1).toISOString())+'?'+query);
  if(!Array.isArray(raw)) return reject('BAD_RESPONSE');
  const requested=new Set(ids);
  type Value={state:string|null;availability:string;state_redacted?:boolean;attributes?:Row};
  type Event=Value & {entity_id:string;timestamp:string;kind:'state_change'|'attribute_update'};
  type Initial=Value & {timestamp:string;kind:'initial'};
  const byId=new Map<string,{initial_state:Initial|null;event_count:number}>();
  const timeline:{us:number;order:number;event:Event}[]=[];
  let order=0;
  for(const rows of raw){
    if(!Array.isArray(rows)||!rows.length||!record(rows[0])||typeof rows[0].entity_id!=='string'||
      !requested.has(rows[0].entity_id)||byId.has(rows[0].entity_id)) return reject('BAD_RESPONSE');
    const id=rows[0].entity_id;
    const series={initial_state:null as Initial|null,event_count:0};
    byId.set(id,series);
    let previous:string|undefined, priorTime=(start.ms-1)*1000;
    for(const row of rows){
      if(!record(row)||row.entity_id!==id||typeof row.state!=='string') return reject('BAD_RESPONSE');
      const updated=parseTime(row.last_updated);
      const changed=parseTime(row.last_changed);
      if(!updated||!changed||updated.us<priorTime||updated.us>=end.us||changed.us>updated.us) return reject('BAD_RESPONSE');
      priorTime=updated.us;
      const safe=project(row,id,include);
      if(!safe) return reject('BAD_RESPONSE');
      const value:Value={state:safe.state,availability:safe.availability,
        ...(safe.state_redacted?{state_redacted:true}:{}),...(include?{attributes:safe.attributes??{}}:{})};
      const isChange=previous===undefined ? changed.us===updated.us : previous!==row.state;
      previous=row.state;
      if(updated.us<start.us){
        series.initial_state={...value,timestamp:start.utc,kind:'initial'};
      }else if(!changes||isChange){
        timeline.push({us:updated.us,order:order++,event:{entity_id:id,...value,timestamp:updated.utc,
          kind:isChange?'state_change':'attribute_update'}});
        series.event_count++;
      }
    }
  }

  let live: Set<string>|undefined;
  if(ids.some(id=>!byId.has(id))){
    const states=await get('/api/states');
    if(!Array.isArray(states)) return reject('BAD_RESPONSE');
    live=new Set(states.flatMap(x=>record(x)&&typeof x.entity_id==='string'&&requested.has(x.entity_id)?[x.entity_id]:[]));
  }
  timeline.sort((a,b)=>a.us-b.us||a.order-b.order);
  const entities=ids.map(id=>{
    const s=byId.get(id);
    return {entity_id:id,
      status:s?.event_count?'ok':s?.initial_state?'initial_only':s||live?.has(id)?'no_records':'entity_not_found',
      initial_state:s?.initial_state??null,event_count:s?.event_count??0};
  });
  const events=timeline.map(x=>x.event);
  // Bind the cursor to query and projected snapshot. If Recorder changes that
  // snapshot between calls, fail explicitly instead of skipping or duplicating rows.
  const snapshot=new TextEncoder().encode(JSON.stringify([ids,start.utc,end.utc,include,changes,entities,events]));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',snapshot)),
    b=>b.toString(16).padStart(2,'0')).join('');
  let offset=0;
  if(typeof cursor==='string'){
    const [,at,expected]=cursor.split('.');
    offset=Number(at);
    if(expected!==hash||offset>=events.length) return reject('HISTORY_CURSOR_STALE');
  }
  const encoder=new TextEncoder();
  const items:Event[]=[];
  let size=encoder.encode(JSON.stringify(entities)).byteLength, next=offset;
  while(next<events.length&&items.length<limit){
    const event=events[next];
    size+=encoder.encode(JSON.stringify(event)).byteLength+1;
    if(items.length&&size>PAGE_BYTES) break;
    items.push(event);
    next++;
  }
  return {start_time:start.utc,end_time:end.utc,changes_only:changes,include_attributes:include,
    entities,events:items,returned:items.length,total_events:events.length,
    truncated:next<events.length,next_cursor:next<events.length?'v1.'+next+'.'+hash:null};
}
