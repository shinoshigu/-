(function(root){
  'use strict';
  let blockedUntil = 0;
  function validate(data, api) {
    if (!Array.isArray(data?.chars) || data.chars.length !== 7) throw Error('Invalid party length');
    return data.chars.map(row => {
      const entry = api.catalog.find(c => c.id === row?.catalogId);
      const options = entry ? api.mutations[entry.category] || [{id:'normal'}] : [];
      const integer = (v,min,max) => Number.isInteger(v) && v>=min && v<=max ? v : '';
      return {catalogId:entry?.id || '', mutation:options.some(m=>m.id===row?.mutation)?row.mutation:'', level:integer(row?.level,1,150), limitBreak:entry && !api.supportsLimitBreak(entry.category)?0:integer(row?.limitBreak,0,10), attack:typeof row?.attack==='string'?row.attack:''};
    });
  }
  function inferMutation(api, entry, row, attack, paired) {
    const options = api.mutations[entry.category] || [{id:'normal'}];
    if (!attack?.value || row.level === '' || row.limitBreak === '') return {mutation:options.length===1?options[0].id:'', warning:true};
    const matches = options.filter(m=>{
      const value=api.attackAtLevel(entry,m.id,row.level,row.limitBreak,paired);
      const adjusted=value+Number.EPSILON*Math.max(value,attack.value)*4;
      return adjusted>=attack.value && adjusted<attack.value+attack.step;
    });
    if(matches.length===1) return {mutation:matches[0].id,inferred:matches[0].id!==row.mutation};
    if(matches.length>1 && matches.some(m=>m.id===row.mutation)) return {mutation:row.mutation,warning:true};
    return {mutation:options.length===1?options[0].id:'',warning:true};
  }

  async function recognize(endpoint, image, mode, api, fetcher=fetch) {
    if (!endpoint || Date.now()<blockedUntil) throw Error('Gemini unavailable');
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(), 50000);
    try {
      const response = await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image,mode}),signal:controller.signal,cache:'no-store'});
      if (!response.ok) {
        if (response.status===429 || response.status===503) {
          const delay=Number(response.headers.get('Retry-After')) || 60;
          blockedUntil=Date.now()+Math.min(86400,Math.max(10,delay))*1000;
        }
        throw Error('Gemini HTTP '+response.status);
      }
      return validate(await response.json(),api);
    } finally { clearTimeout(timeout); }
  }
  const exported={validate,recognize,inferMutation};
  if (typeof module==='object' && module.exports) module.exports=exported;
  else root.moncolleGemini=exported;
})(typeof window==='undefined'?globalThis:window);
