const test=require('node:test');
const assert=require('node:assert/strict');
const {fieldFarm}=require('../assets/js/field-farm.js');
const {fieldBosses,field,lootAverages}=require('../assets/js/equipment.js');
const team=times=>fieldBosses.map((b,i)=>({...b,seconds:times[i]}));
const all=fieldBosses.map(b=>b.kind);
function close(a,b){assert.ok(Math.abs(a-b)<1e-8,a+' ≠ '+b);}

test('装備と各書の平均入手数・必要討伐数は鈴の倍率を含む',()=>{
  for(const multiplier of [1,1.29,1.47]){
    const {rates,bookRate}=field([{gear:[{kind:'bell',ticks:Math.round(multiplier*100)}]}],100,3);
    const base=[.125,.30,.20,.05,.55];
    [...rates,bookRate].forEach((p,i)=>{
      const result=lootAverages(100,3,p);
      close(result.amount,100*base[i]*multiplier);
      close(result.required,3/(base[i]*multiplier));
      close(lootAverages(0,1,p).amount,0);
    });
  }
});

test('重複なし3体で5分に各0.6体、1時間で計36体。終了時刻の湧きは含めない',()=>{
  for(const time of [0,12.5]){
    const rows=team(all.map(()=>time));
    for(const k of all){
      close(fieldFarm(rows,all,300)[k],.6);
      close(fieldFarm(rows,all,3600)[k],7.2);
    }
  }
});

test('アンブリクスが最後で5分に間に合わない場合は、それ以前の討伐のみを数える',()=>{
  const rows=team([25,35,45,120,240]);
  const kills=fieldFarm(rows,all,300);
  for(const k of all.slice(0,4))close(kills[k],.6);
  close(kills.bell,0); // Even the fastest pair plus Umbryx takes exactly 300s.
  rows[4].seconds=239.99;
  close(fieldFarm(rows,all,300).bell,.1);
  close(fieldFarm(rows,all,300,null,1).bell,0);
  close(fieldFarm(rows,['bell'],300).bell,.6);
  close(fieldFarm(rows,all,300,30).bell,.1);
});

test('周回終了までに討伐できた分だけを数える。5分で未討伐の相手や対象外は常に0体',()=>{
  const rows=team([10,20,30,40,null]);
  close(fieldFarm(rows,['arm'],329.99).arm,.6);
  close(fieldFarm(rows,['arm'],330).arm,1.2);
  close(fieldFarm(rows,['bell'],3600,30).bell,0);
  close(fieldFarm(rows,['arm'],600).heart,0);
  close(fieldFarm(rows,[],600,30).arm,0);
  close(fieldFarm(rows,all,0).heart,0);
});

test('対象がいないときも入り直し時間を消費し、倒せたときは討伐後から計時する',()=>{
  const rows=team([10,30,45,60,120]);
  close(fieldFarm(rows,['heart'],39,30).heart,.6);
  close(fieldFarm(rows,['heart'],40,30).heart,.6+.4*.6);
  close(fieldFarm(rows,['heart'],50,30).heart,1.2);
  close(fieldFarm(rows,['heart'],50,60).heart,.6);
  close(fieldFarm(rows,['heart'],50,30,1).heart,.84);
});

test('複数の対象を倒すまで入り直さず、抽選ごとの討伐時間で残り時間が変わる',()=>{
  const rows=team([10,20,30,40,50]);
  // 10% neither, 30% first only, 30% second only, 30% both.
  const kills=fieldFarm(rows,['heart','pouch'],50,30);
  close(kills.heart,.6+.1*.6+.3*.6);
  close(kills.pouch,.6+.1*.3);
});
