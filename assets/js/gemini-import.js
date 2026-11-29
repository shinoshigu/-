(function(root){
  'use strict';
  let blockedUntil = 0;
  function validate(data, api) {
    if (!Array.isArray(data?.chars) || data.chars.length !== 7) throw Error('Invalid party length');
    return data.chars.map(row => {
      const entry = api.catalog.find(c => c.id === row?.catalogId);
      if (!entry || !(api.mutations[entry.category] || [{id:'normal'}]).some(m=>m.id===row.mutation)
        || !Number.isInteger(row.level) || row.level<1 || row.level>150
        || !Number.isInteger(row.limitBreak) || row.limitBreak<0 || row.limitBreak>10
        || (!api.supportsLimitBreak(entry.category) && row.limitBreak!==0)) throw Error('Invalid party entry');
      return {catalogId:entry.id, mutation:row.mutation, level:row.level, limitBreak:row.limitBreak, attack:typeof row.attack==='string'?row.attack:''};
    });
  }
  async function recognize(endpoint, image, mode, api, fetcher=fetch) {
    if (!endpoint || Date.now()<blockedUntil) throw Error('Gemini unavailable');
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(), 15000);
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
  const exported={validate,recognize};
  if (typeof module==='object' && module.exports) module.exports=exported;
  else root.moncolleGemini=exported;
})(typeof window==='undefined'?globalThis:window);
