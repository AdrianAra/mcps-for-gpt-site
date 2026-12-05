import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { AEMET_MODULE } from '../dist/aemet.js';

const key = 'fixture-key-not-a-secret';
const tools = Object.fromEntries(AEMET_MODULE.tools.map(x => [x.definition.name, x]));
async function run(name, args, env = {AEMET_API_KEY:key}) {
  const x = await tools['aemet_' + name].run(args, {env});
  return {error:x.isError, data:JSON.parse(x.content[0].text)};
}
function fixture(t, routes) {
  t.mock.method(globalThis, 'fetch', async function (url, opts) {
    assert.equal(this, globalThis, 'Workers require the global receiver for fetch');
    const u = new URL(url);
    assert.equal(u.hostname, 'opendata.aemet.es');
    assert.equal(new Headers(opts.headers).get('api_key'), key);
    assert.equal(opts.redirect, 'manual');
    if (u.pathname.startsWith('/opendata/api/')) {
      const path = u.pathname.slice('/opendata/api'.length);
      assert.ok(Object.hasOwn(routes,path), path);
      return Response.json({estado:200, datos:'https://opendata.aemet.es/opendata/sh/' + encodeURIComponent(path)});
    }
    const f = routes[decodeURIComponent(u.pathname.slice('/opendata/sh/'.length))];
    return Buffer.isBuffer(f) ? new Response(f) : Response.json(f);
  });
}
const day='2026-12-05';
const af='46022';
const makeForecast=(d)=>[{elaborado:day+'T06:00:00',prediccion:{dia:d}}];
const xml=(polygon,level='amarillo')=>`<alert><sent>2026-12-05T05:30:00+01:00</sent><status>Actual</status><info><language>es-ES</language><event>Viento</event><onset>2026-12-06T09:00:00+01:00</onset><expires>2099-12-06T18:00:00+01:00</expires><parameter><valueName>AEMET-Meteoalerta nivel</valueName><value>${level}</value></parameter><area><areaDesc>Zona de prueba</areaDesc>${polygon ? '<polygon>'+polygon+'</polygon>' : ''}</area></info></alert>`;
function tar(contents) {
  return Buffer.concat([...contents.flatMap((s, i) => {
    const b=Buffer.from(s), head=Buffer.alloc(512);
    head.write('aviso-'+i+'.xml');
    head.write(b.length.toString(8).padStart(11,'0')+'\0',124);
    head[156]=48;
    return [head,b,Buffer.alloc((512-b.length%512)%512)];
  }), Buffer.alloc(1024)]);
}
test('horaria conserva ceros, separa viento y rachas, y acota la franja', async t=>{
  fixture(t,{['/prediccion/especifica/municipio/horaria/'+af]:makeForecast([{fecha:day,temperatura:[{periodo:'08',value:'9'},{periodo:'09',value:'10'}],precipitacion:[{periodo:'08',value:'0'}],vientoAndRachaMax:[{periodo:'08',velocidad:['20'],direccion:['NO']},{periodo:'08',value:'39'}]}])});
  const {error,data}=await run('prevision_horaria',{municipio:'Alfafar',desde:day,hasta:day,hora_desde:8,hora_hasta:8});
  assert.equal(error,false);
  assert.equal(data.horas.length,1);
  assert.equal(data.horas[0].precipitacion_mm,0);
  assert.equal(data.horas[0].viento_kmh,20);
  assert.equal(data.horas[0].racha_kmh,39);
  assert.equal(data.source.attribution,'Fuente: AEMET');
  assert.equal((await run('prevision_horaria',{municipio:af,hora_desde:9})).data.horas[0].precipitacion_mm,null);
  assert.equal((await run('prevision_horaria',{municipio:af,desde:'2026-12-18'})).data.cobertura,'sin_datos_en_el_intervalo');
});
test('diaria no presenta subperiodos como probabilidad de todo el día', async t=>{
  fixture(t,{['/prediccion/especifica/municipio/diaria/'+af]:makeForecast([{fecha:day,temperatura:{minima:0,maxima:10},probPrecipitacion:[{periodo:'00-24',value:''},{periodo:'12-24',value:60}],viento:[{periodo:'12-24',velocidad:21,direccion:'SO'}]}])});
  const {error,data}=await run('prevision_diaria',{municipio:af,dias:1});
  assert.equal(error,false);
  assert.equal(data.dias[0].temperatura_min_c,0);
  assert.deepEqual(data.dias[0].prob_precipitacion_por_tramo,[{tramo:'12-24',probabilidad_pct:60}]);
});
test('avisos: gzip CAP, filtro por municipio y aviso regional sin geometría', async t=>{
  const archive=gzipSync(tar([xml('39,-1 40,-1 40,0 39,0 39,-1'),xml('43,-1 44,-1 44,0 43,0 43,-1','rojo'),xml('', 'naranja')]));
  fixture(t,{ '/avisos_cap/ultimoelaborado/area/77': archive, '/maestro/municipios':[{id:'id'+af,latitud_dec:'39.42',longitud_dec:'-0.39'}] });
  const result=await run('avisos',{municipio:'Alfafar'});
  assert.equal(result.error,false, JSON.stringify(result));
  assert.deepEqual(result.data.avisos.map(x=>x.nivel),['amarillo']);
  assert.deepEqual(result.data.avisos_sin_confirmacion_local.map(x=>x.nivel),['naranja']);
  assert.equal((await run('avisos',{area:'Comunitat Valenciana'})).data.avisos.length,3);
});
test('distingue boletín válido sin avisos de archivo ilegible',async t=>{
  const routes={'/avisos_cap/ultimoelaborado/area/77': gzipSync(tar([xml('', 'verde')]))};
  fixture(t,routes);
  assert.equal((await run('avisos',{municipio:af})).data.cobertura,'sin_avisos_en_area');
  routes['/avisos_cap/ultimoelaborado/area/77']=gzipSync(Buffer.from('not a CAP bulletin'));
  const r=await run('avisos',{municipio:af});
  assert.equal(r.error,true);
  assert.equal(r.data.code,'PARSE');
});
test('entradas inválidas y secreto ausente no consultan AEMET', async t=>{
  const f=t.mock.method(globalThis,'fetch',async()=>{throw Error('must not fetch')});
  assert.equal((await run('prevision_horaria',{municipio:af,hora_desde:20,hora_hasta:2})).data.code,'INVALID_INPUT');
  assert.equal((await run('prevision_diaria',{municipio:af,desde:'2026-02-31'})).data.code,'INVALID_INPUT');
  assert.equal((await run('avisos',{municipio:af,area:'ESP'})).data.code,'INVALID_INPUT');
  assert.equal((await run('prevision_horaria',{municipio:af},{})).data.code,'MISSING_API_KEY');
  assert.equal(f.mock.callCount(),0);
});
test('no sigue enlaces externos ni expone la clave o el destino', async t=>{
  const f=t.mock.method(globalThis,'fetch',async()=>Response.json({estado:200,datos:'https://outside.invalid/?key='+key}));
  const r=await run('prevision_diaria',{municipio:af});
  assert.equal(r.error,true);
  assert.equal(f.mock.callCount(),1);
  assert.doesNotMatch(JSON.stringify(r),new RegExp(key+'|outside'));
});
