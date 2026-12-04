// Minimal, dependency-free JSON Schema validator for the subset used by contract/*.json.
// Supported: type (string|array), enum, const, pattern, minLength, maxLength, minimum, maximum,
// required, properties, additionalProperties (bool|schema), propertyNames, minProperties/maxProperties,
// items, minItems, maxItems, uniqueItems, $ref (#/$defs/...), format date-time. Unknown keywords are
// rejected at compile time so the schema cannot silently use something we do not enforce.
const KNOWN=new Set(['$schema','$id','$defs','$ref','title','description','default','type','enum','const','pattern','minLength','maxLength','minimum','maximum','required','properties','additionalProperties','propertyNames','minProperties','maxProperties','items','minItems','maxItems','uniqueItems','format']);
const typeOf=v=>v===null?'null':Array.isArray(v)?'array':Number.isInteger(v)?'integer':typeof v;
const isType=(v,t)=>t==='number'?(typeof v==='number'&&Number.isFinite(v)):t==='integer'?Number.isInteger(v):typeOf(v)===t;
const DT=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
export function checkSchemaKeywords(schema,path='#'){
  const bad=[];(function walk(s,p){ if(!s||typeof s!=='object')return;
    for(const k of Object.keys(s)){ if(!KNOWN.has(k)) bad.push(`${p}: nieobslugiwane slowo kluczowe ${k}`); }
    for(const k of ['properties','$defs']) for(const [n,c] of Object.entries(s[k]||{})) walk(c,`${p}/${k}/${n}`);
    if(s.items)walk(s.items,p+'/items'); if(typeof s.additionalProperties==='object')walk(s.additionalProperties,p+'/ap'); if(s.propertyNames)walk(s.propertyNames,p+'/pn');
  })(schema,path);return bad;
}
export function validate(schema,data){
  const errors=[];const root=schema;
  const resolve=r=>{if(!r.startsWith('#/'))throw Error('unsupported $ref '+r);return r.slice(2).split('/').reduce((o,k)=>o[k],root);};
  function v(s,d,p){
    if(s.$ref){ const t=resolve(s.$ref); const {$ref,...rest}=s; v(t,d,p); if(Object.keys(rest).some(k=>!['description','default','title'].includes(k)))v(rest,d,p); return; }
    if(s.type){const ts=Array.isArray(s.type)?s.type:[s.type]; if(!ts.some(t=>isType(d,t))){errors.push(`${p}: zly typ (oczekiwano ${ts.join('|')})`);return;}}
    if('const' in s&&d!==s.const)errors.push(`${p}: wartosc musi byc ${JSON.stringify(s.const)}`);
    if(s.enum&&!s.enum.includes(d))errors.push(`${p}: wartosc spoza listy`);
    if(typeof d==='string'){
      if(s.minLength!==undefined&&d.length<s.minLength)errors.push(`${p}: za krotki`);
      if(s.maxLength!==undefined&&d.length>s.maxLength)errors.push(`${p}: za dlugi`);
      if(s.pattern&&!new RegExp(s.pattern,'u').test(d))errors.push(`${p}: zly format`);
      if(s.format==='date-time'&&(!DT.test(d)||Number.isNaN(Date.parse(d))))errors.push(`${p}: zly date-time`);
    }
    if(typeof d==='number'){ if(s.minimum!==undefined&&d<s.minimum)errors.push(`${p}: poza zakresem`); if(s.maximum!==undefined&&d>s.maximum)errors.push(`${p}: poza zakresem`); }
    if(Array.isArray(d)){
      if(s.minItems!==undefined&&d.length<s.minItems)errors.push(`${p}: za malo elementow`);
      if(s.maxItems!==undefined&&d.length>s.maxItems)errors.push(`${p}: za duzo elementow`);
      if(s.uniqueItems&&new Set(d.map(x=>JSON.stringify(x))).size!==d.length)errors.push(`${p}: duplikaty`);
      if(s.items)d.forEach((x,i)=>v(s.items,x,`${p}/${i}`));
    }
    if(d&&typeof d==='object'&&!Array.isArray(d)){
      const keys=Object.keys(d);
      if(s.minProperties!==undefined&&keys.length<s.minProperties)errors.push(`${p}: za malo pol`);
      if(s.maxProperties!==undefined&&keys.length>s.maxProperties)errors.push(`${p}: za duzo pol`);
      for(const r of s.required||[])if(!Object.prototype.hasOwnProperty.call(d,r))errors.push(`${p}: brak pola ${r}`);
      if(s.propertyNames)keys.forEach(k=>v(s.propertyNames,k,`${p}/{${k}}`));
      for(const k of keys){
        if(s.properties&&Object.prototype.hasOwnProperty.call(s.properties,k))v(s.properties[k],d[k],`${p}/${k}`);
        else if(s.additionalProperties===false)errors.push(`${p}: nieznane pole ${k}`);
        else if(typeof s.additionalProperties==='object')v(s.additionalProperties,d[k],`${p}/${k}`);
      }
    }
  }
  v(schema,data,'');return errors;
}
