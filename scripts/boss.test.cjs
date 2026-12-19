const test=require('node:test'),assert=require('node:assert/strict');
const rules=require('../assets/js/characters.js')(require('../assets/data/characters.json')),M=require('../assets/js/boss-model.js');
const c=(catalogId,level=1,mutation='normal',limitBreak=0)=>({catalogId,level,mutation,limitBreak});
test('降臨は日本時間の月曜0時にツクヨミ、火曜0時にタイプ・ゼロへ切り替わる',()=>{
  assert.deepEqual(M.raidHours,[0,5,7,16,18,20]);
  const next=s=>M.nextRaid(Date.parse(s+'+09:00'));
  assert.deepEqual(next('2026-12-20T23:59:59'),{boss:'tsukuyomi',start:Date.parse('2026-12-20T15:00Z')});
  assert.equal(next('2026-12-21T00:00:00').start,Date.parse('2026-12-20T20:00Z'));
  assert.equal(next('2026-12-21T20:00:00').boss,'typeZero');
});
function check(char,hp,attack){const r=M.resolveParty([char],rules)[0];assert.equal(Math.round(r.hp),hp);assert.equal(Math.round(r.attack),attack);}
test('normal measurements',()=>{for(const [n,mut,h,a] of [[1,'normal',10000,250],[8,'rainbow',20709,589],[10,'rainbow',20911,614],[20,'normal',10964,370],[21,'normal',11015,377],[30,'normal',11493,437],[40,'normal',12119,515],[50,'normal',13050,631],[60,'normal',14723,840],[61,'rainbow',29915,1739],[75,'rainbow',41004,3125],[78,'normal',22473,1809],[79,'normal',23214,1902],[80,'normal',24000,2000],[80,'shiny',30000,2500]])check(c(rules.catalogEntries('normal').find(e=>e.no===n).id,1,mut),h,a);});
test('level measurements',()=>{for(const [l,h,a] of [[30,20034,1605],[50,21484,1856],[70,22933,2107]])check(c('n70',l),h,a);for(const [l,h,a] of [[144,84096,11520],[145,84480,11600],[147,85248,11760],[150,86400,12000]])check(c('n80',l,'rainbow'),h,a);for(const [l,h,a] of [[1,35866,2483],[100,50213,4967],[120,55951,5960],[130,58821,6457],[142,62264,7053]])check(c('yamata',l),h,a);check(c('jk',150),66183,7788);check(c('lovril',150,'awakened'),67913,8148);});
test('catalog, pair, traits, limit breaks',()=>{for(const e of rules.CATALOG)assert.ok(M.resolveParty([c(e.id)],rules)[0].attack>0,e.id);const rows=M.resolveParty([c('mikon'),c('ponja'),c('mikon')],rules);assert.deepEqual(rows.map(r=>r.paired),[true,true,false]);assert.equal(rows[0].attack,2*M.baseAttack(72));assert.equal(rows[2].attack,2*M.baseAttack(62));const [oro,nidra]=M.resolveParty([c('yamata',1,'normal',10),c('kingNidra')],rules);assert.equal(oro.expected,oro.attack*1.5);assert.equal(nidra.expected,nidra.attack*1.15);assert.equal(oro.attack,2*M.baseAttack(70));assert.equal(oro.hp,(8000+8*M.baseAttack(70))*2*1.5);});
test('clear time',()=>{assert.equal(M.estimate(147000,0),null);assert.deepEqual(M.estimate(147000,30000),{attacks:5,seconds:10,dps:15000});assert.deepEqual(M.estimate(147000,20000,5000),{attacks:5,seconds:10,dps:15000});});

test('投票画面で記録した3編成の合計DPS', () => {
  const rainbow80 = c('n80',150,'rainbow'), lovril = c('lovril',150,'awakened',10);
  const recordings = [
    [[rainbow80,c('jk',150),lovril],27936],
    [[c('ponja',150,'normal',10),c('mikon',150,'normal',10),lovril],24444],
    [[rainbow80,c('n79',120,'rainbow'),c('n79',100,'rainbow')],28735],
  ];
  for (const [party,reading] of recordings) {
    assert.equal(M.totals(M.resolveParty(party,rules)).attack,reading);
  }
});

test('バッグとボスの攻撃力および共有APIの一致', () => {
  for (const [slot,bag,attack] of [[c('n01'),'3',250],[c('n80',150,'rainbow'),'365M',12000]]) {
    const entry = rules.CATALOG_BY_ID[slot.catalogId];
    const char = {...slot,category:entry.category};
    const [boss] = M.resolveParty([char],rules);
    const [raid] = rules.resolveParty([char],'boss');
    assert.equal(rules.formatStat(rules.resolveParty([char])[0].power,'bag'),bag);
    assert.equal(raid.power,attack);
    assert.equal(raid.hp,boss.hp);
    assert.equal(rules.attackAtLevel(entry,char.mutation,char.level,0,false,'boss'),boss.attack);
  }
});

test('出目が変わっても投票値と他プレイヤーの秒間ダメージは同じ', () => {
  const [row] = M.resolveParty([c('n80',150,'rainbow')],rules);
  assert.equal(Math.round(row.attack*2.2),26400);
  for (const multiplier of M.diceMultipliers) {
    const result = M.estimate(4003300,row.expected,1000,multiplier);
    assert.equal(result.dps,6000*multiplier+1000);
    assert.equal(result.seconds,2*Math.ceil(4003300/(12000*multiplier+2000)));
  }
  assert.equal(M.difficulties[2].hp[2],4003300);
  assert.equal(M.difficulties[2].estimated[2],false);
  assert.deepEqual(M.difficulties.map(d=>d.voteThreshold),[2874,6045,14901,36000]);
});
