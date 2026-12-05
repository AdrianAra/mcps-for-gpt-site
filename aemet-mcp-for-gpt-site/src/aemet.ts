import { AemetClient } from './vendor/aemet/client.js';
import { AemetError } from './vendor/aemet/errors.js';
import { resolverMunicipio } from './vendor/aemet/municipios.js';
import { areaParaMunicipio, resolverArea } from './vendor/aemet/areas.js';
import { avisosParaPunto, obtenerAvisos, type Aviso } from './vendor/aemet/avisos.js';
import { coordenadasMunicipio } from './vendor/aemet/geo.js';
import type { PrediccionDiariaMunicipio, PrediccionHorariaMunicipio } from './vendor/aemet/types.js';

const source = { name: 'AEMET OpenData', attribution: 'Fuente: AEMET', url: 'https://opendata.aemet.es/' };
type Args = Record<string, unknown>;
type Context = { env: { AEMET_API_KEY?: string }; request?: Request };
const text = (description: string, maxLength = 100) => ({ type: 'string', minLength: 1, maxLength, description });
const municipio = text('Nombre de municipio español o código INE de 5 dígitos.');
const date = (description: string) => ({ ...text(description, 10), pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const desde = date('Primera fecha local incluida, AAAA-MM-DD.');
const hasta = date('Última fecha local incluida, AAAA-MM-DD.');
const hour = (description: string) => ({ type: 'integer', minimum: 0, maximum: 23, description });
const ok = (payload: unknown) => ({ isError: false, content: [{ type: 'text', text: JSON.stringify(payload) }] });
const fail = (code: string, message: string, details?: unknown) => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, ...(details ? { details } : {}), source }) }] });
class InputError extends Error {}
const list = <T>(a: T[] | undefined | null): T[] => Array.isArray(a) ? a : [];
const number = (x: unknown) => {
  if (typeof x !== 'number' && (typeof x !== 'string' || !x.trim())) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
function getString(a: Args, key: string, limit = 100): string | undefined {
  const x = a[key];
  if (x === undefined) return undefined;
  if (typeof x !== 'string' || !x.trim() || x.length > limit) throw new InputError(`Campo inválido: ${key}.`);
  return x.trim();
}
function getInt(a: Args, key: string, min: number, max: number): number | undefined {
  const x = a[key];
  if (x === undefined) return undefined;
  if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) throw new InputError(`Campo inválido: ${key}.`);
  return x;
}
function getDate(a: Args, key: string): string | undefined {
  const s = getString(a, key, 10);
  if (!s) return undefined;
  const t = Date.parse(s);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) {
    throw new InputError(`Fecha inválida: ${key} (AAAA-MM-DD).`);
  }
  return s;
}
function location(a: Args) {
  const value = getString(a, 'municipio');
  if (!value) throw new InputError('Indica un municipio o su código INE.');
  try {
    const m = resolverMunicipio(value);
    return { nombre: m.nombreNatural, codigo_ine: m.codigo, provincia: m.provincia };
  } catch (error) {
    const message = (error as Error).message?.split(' Usa buscar_municipio')[0]?.split(' Prueba con buscar_municipio')[0];
    throw new InputError((message ?? 'Municipio no reconocido.').slice(0, 700));
  }
}
function createClient(env: Context['env']) {
  return new AemetClient({ apiKey: env.AEMET_API_KEY?.trim() ?? '', maxRetries: 1, timeoutMs: 6500, maxBytes: 8 * 1024 * 1024 });
}
function keyed<T extends { periodo?: string }>(x?: T[]) {
  return new Map(list(x).filter(y => y?.periodo != null).map(y => [y.periodo!.padStart(2, '0'), y]));
}
const ymd = (s: string) => s.slice(0, 10);
function notice(a: Aviso) {
  return { nivel: a.nivel, fenomeno: a.fenomeno, zonas: a.zonas.length ? a.zonas.map(z => ({ nombre: z.descripcion, codigo: z.codigo ?? null })) : [{ nombre: a.zona, codigo: null }],
    desde: a.onset ?? null, hasta: a.expires ?? null, descripcion: a.descripcion ?? null, probabilidad: a.probabilidad ?? null };
}

async function forecast(a: Args, env: Context['env'], hourly: boolean) {
  const m = location(a);
  const from = getDate(a, 'desde'), to = getDate(a, 'hasta');
  const start = hourly ? getInt(a, 'hora_desde', 0, 23) ?? 0 : 0;
  const end = hourly ? getInt(a, 'hora_hasta', 0, 23) ?? 23 : 23;
  const days = hourly ? 3 : getInt(a, 'dias', 1, 7) ?? (from || to ? 7 : 3);
  if ((from && to && from > to) || start > end) throw new InputError('El final no puede ser anterior al inicio.');
  const client = createClient(env);
  const path = `/prediccion/especifica/municipio/${hourly ? 'horaria' : 'diaria'}/${m.codigo_ine}`;
  function select<T extends {fecha: string}>(data: T[]) {
    return list(data).filter(x => typeof x?.fecha === 'string').sort((x,y) => x.fecha.localeCompare(y.fecha))
      .filter(x => (!from || ymd(x.fecha) >= from) && (!to || ymd(x.fecha) <= to)).slice(0, days);
  }
  if (hourly) {
    const [pred] = await client.fetchJson<PrediccionHorariaMunicipio[]>(path);
    if (!Array.isArray(pred?.prediccion?.dia)) throw new AemetError('PARSE', 'Formato inesperado de previsión horaria.');
    const horas = select(pred.prediccion.dia).flatMap(d => {
      const t = keyed(d.temperatura), p = keyed(d.precipitacion), sky = keyed(d.estadoCielo);
      const wind = new Map<string, {velocidad?: number | null; direccion?: string | null; racha?: number | null}>();
      for (const x of list(d.vientoAndRachaMax)) {
        const h = x.periodo?.padStart(2, '0');
        if (h === undefined) continue;
        const entry = wind.get(h) ?? {};
        if (Array.isArray(x.velocidad)) { entry.velocidad = number(x.velocidad[0]); entry.direccion = x.direccion?.[0] || null; }
        if (x.value !== undefined) entry.racha = number(x.value);
        wind.set(h, entry);
      }
      return [...new Set([...t.keys(), ...p.keys(), ...sky.keys(), ...wind.keys()])].sort()
        .filter(h => /^\d{2}$/.test(h) && +h >= start && +h <= end).map(h => {
          const w = wind.get(h), precip = p.get(h)?.value;
          return { fecha: ymd(d.fecha), hora_local: h + ':00', temperatura_c: number(t.get(h)?.value), cielo: sky.get(h)?.descripcion || null,
            precipitacion_mm: number(precip), precipitacion_traza: typeof precip === 'string' && /^ip$/i.test(precip.trim()),
            viento_kmh: w?.velocidad ?? null, direccion_viento: w?.direccion ?? null, racha_kmh: w?.racha ?? null };
        });
    });
    return {source, municipio:m, zona_horaria: m.codigo_ine.startsWith('35') || m.codigo_ine.startsWith('38') ? 'Atlantic/Canary' : 'Europe/Madrid', elaborado_aemet: pred.elaborado ?? null,
      cobertura: horas.length ? 'datos_disponibles' : 'sin_datos_en_el_intervalo', horas};
  }
  const [pred] = await client.fetchJson<PrediccionDiariaMunicipio[]>(path);
  if (!Array.isArray(pred?.prediccion?.dia)) throw new AemetError('PARSE', 'Formato inesperado de previsión diaria.');
  const dias = select(pred.prediccion.dia).map(d => ({
    fecha: ymd(d.fecha), temperatura_min_c: number(d.temperatura?.minima), temperatura_max_c: number(d.temperatura?.maxima),
    prob_precipitacion_por_tramo: list(d.probPrecipitacion).flatMap(x => number(x.value) !== null ? [{ tramo: x.periodo || '00-24', probabilidad_pct: number(x.value) }] : []),
    viento_por_tramo: list(d.viento).flatMap(x => number(x.velocidad) !== null && x.direccion ? [{ tramo: x.periodo || '00-24', direccion: x.direccion, velocidad_kmh: number(x.velocidad) }] : []),
    racha_por_tramo: list(d.rachaMax).flatMap(x => number(x.value) !== null ? [{ tramo: x.periodo || '00-24', racha_kmh: number(x.value) }] : []),
  }));
  return {source, municipio:m, elaborado_aemet: pred.elaborado ?? null, cobertura: dias.length ? 'datos_disponibles' : 'sin_datos_en_el_intervalo', dias};
}

async function alerts(a: Args, env: Context['env']) {
  const areaArg = getString(a, 'area');
  if (!!a.municipio === !!areaArg) throw new InputError('Indica municipio o área, pero no ambos.');
  const m = areaArg ? undefined : location(a);
  const area = (() => {
    try { return m ? areaParaMunicipio(m.codigo_ine) : resolverArea(areaArg!); }
    catch { throw new InputError('Indica una comunidad autónoma válida o ESP para toda España.'); }
  })();
  if (!area) throw new InputError('No se pudo determinar el área de avisos del municipio.');
  const client = createClient(env);
  const data = await obtenerAvisos(client, area.codigo);
  const common = {source, area:area.nombre, municipio:m ?? null, elaborado_aemet: data.elaborado ?? null};
  if (!m) return {...common, cobertura: 'area', avisos: data.avisos.map(notice), avisos_sin_confirmacion_local: []};
  if (!data.avisos.length) return {...common, cobertura: 'sin_avisos_en_area', avisos: [], avisos_sin_confirmacion_local: []};
  const point = await coordenadasMunicipio(client, m.codigo_ine).catch(() => undefined);
  if (!point) return {...common, cobertura: 'sin_coordenadas_del_municipio', avisos: [], avisos_sin_confirmacion_local:data.avisos.map(notice)};
  const { dentro, sinGeometria } = avisosParaPunto(data.avisos, point);
  return {...common, cobertura: sinGeometria.length ? 'punto_municipal_y_avisos_sin_geometria' : 'punto_municipal',
    nota: 'El filtro comprueba el punto de referencia del municipio, no todo su término municipal.',
    avisos: dentro.map(notice), avisos_sin_confirmacion_local: sinGeometria.map(notice)};
}

function tool(name: string, title: string, description: string, properties: Record<string, unknown>,
  required: string[], run: (args: Args, env: Context['env']) => Promise<unknown>) {
  return {
    definition: {name, title, description, inputSchema: {type: 'object', properties, required, additionalProperties: false},
      annotations: {title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true}},
    async run(args: unknown, {env}: Context) {
      if (!args || typeof args !== 'object' || Array.isArray(args) ||
          Object.keys(args).some(k => !Object.hasOwn(properties, k))) return fail('INVALID_INPUT', 'Revisa los argumentos de la herramienta.');
      try { return ok(await run(args as Args, env)); }
      catch (error) {
        if (error instanceof InputError) return fail('INVALID_INPUT', error.message);
        if (error instanceof AemetError) {
          const messages: Record<string,string> = {
            MISSING_API_KEY: 'El Site no tiene configurado el secreto AEMET_API_KEY.',
            UNAUTHORIZED: 'AEMET rechazó la clave del Site.',
            RATE_LIMITED: 'AEMET ha limitado temporalmente las peticiones.',
            NOT_FOUND: 'AEMET no ha devuelto el recurso solicitado. No se puede confirmar el resultado.',
            PARSE: 'AEMET ha devuelto un recurso en un formato que no se ha podido interpretar.',
          };
          return fail(error.code, messages[error.code] ?? 'No se pudo completar la consulta oficial a AEMET.');
        }
        return fail('UPSTREAM', 'No se pudo completar la consulta oficial a AEMET.');
      }
    },
  };
}

export const AEMET_MODULE = {
  integration: { id:'aemet', name:'AEMET OpenData', status:'active',
    description:'Previsión horaria y diaria por municipio y avisos oficiales, con filtro por punto municipal.',
    source_url:source.url },
  tools: [
    tool('aemet_prevision_horaria', 'Previsión horaria de AEMET', 'Lluvia prevista en mm, temperatura, viento y rachas en km/h por hora local para hoy y mañana, según cobertura oficial. No es una observación.', { municipio, desde, hasta, hora_desde:hour('Primera hora local incluida (0–23).'), hora_hasta:hour('Última hora local incluida (0–23).') }, ['municipio'], (a,e)=>forecast(a,e,true)),
    tool('aemet_prevision_diaria', 'Previsión diaria de AEMET', 'Previsión oficial por municipio, hasta siete días según cobertura: temperaturas, probabilidad de lluvia, viento y rachas por tramos.', {municipio, desde, hasta, dias:{type:'integer', minimum:1, maximum:7, description:'Máximo de días devueltos.'}}, ['municipio'], (a,e)=>forecast(a,e,false)),
    tool('aemet_avisos', 'Avisos meteorológicos de AEMET', 'Avisos CAP vigentes o previstos. Indica municipio (filtro por su punto de referencia, no todo el término) o área (comunidad o ESP). Los avisos sin confirmación local van por separado. No confundir error de AEMET con ausencia de avisos.', {municipio, area:text('Comunidad autónoma, código de área o ESP para toda España.')}, [], alerts),
  ],
};
