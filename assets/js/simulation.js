function createMoncolleSimulation(rules, fullAccuracy) {
  'use strict';
  const { CHARACTERS, BOSS_MODEL, ATTACK_PERIODS, stageAttackPeriod } = rules;

  const enemyHpAtStage = stage => 30 * Math.pow(1.2, (stage - 1) + Math.floor(stage / 2));
  const HP = Array.from({ length: 75 }, (_, index) => enemyHpAtStage(index + 1));
  const MODEL = {
    enemyPeriod: 1 / 0.7,
    fullAccuracy: Number.isInteger(fullAccuracy) && fullAccuracy % 5 === 0 && fullAccuracy >= 35 && fullAccuracy <= 100 ? fullAccuracy : 60,
    replacementMin: 3,
    replacementMax: 5,
    revival: 5,
    acquireDelay: 1.5,
    seconds: 600,
    runs: 12,
  };

  // Only living teammates obstruct the attacker. Target concentration comes from nearest().
  const normalHitRates = Array.from({ length: 8 }, (_, attackers) =>
    attackers === 0 ? 0 : (100 - (100 - MODEL.fullAccuracy) * (attackers - 1) / 6) / 100);
  function normalHitChance(attackers) {
    return normalHitRates[Math.min(7, Math.max(0, attackers))];
  }

  const baseline = {
    chars: [
      { power:360.7e6, hp:360.7e6*20, type:'normal', character:'none' },
      { power:150.1e6, hp:150.1e6*20, type:'normal', character:'none' },
      { power:150.1e6, hp:150.1e6*20, type:'normal', character:'none' },
      { power:144.8e6, hp:144.8e6*20, type:'normal', character:'none' },
      { power:144.8e6, hp:144.8e6*20, type:'normal', character:'none' },
      { power:2.4e6, hp:2.4e6*20, type:'legend', character:'kyonshina' },
      { power:1.6e6, hp:1.6e6*20, type:'legend', character:'awakenedNyarowin' },
    ],
    rebirth: 61,
    skill: 4.75,
  };

  function xorshift(seed) {
    let x = seed >>> 0;
    return () => {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  }

  function traitFor(character) { return CHARACTERS[character]?.trait || 'none'; }
  function attackPower(ally) {
    if (ally.trait === 'lowHpAttack') {
      const effect = CHARACTERS[ally.character];
      if (ally.hp <= ally.max * effect.hpThreshold) return ally.power * effect.damage;
    }
    return ally.power;
  }
  function zeusFactor(kills) {
    return Math.min(CHARACTERS.zeus.cap, 1 + kills * CHARACTERS.zeus.perKill);
  }
  function heraFactor(unit, living) {
    return living.some(a => a !== unit && a.character === 'hera' && a.power > 0)
      ? 1 + CHARACTERS.hera.stageBonus : 1;
  }
  function targetAttackPower(ally, enemyHp, enemyMaxHp, enemyType = 'normal') {
    const power = attackPower(ally);
    return enemyType === 'normal' && ally.trait === 'tsukuyomi' &&
      enemyHp <= enemyMaxHp * CHARACTERS.tsukuyomi.hpThreshold
      ? power * CHARACTERS.tsukuyomi.damage : power;
  }
  // Expected damage against a single stage target while its HP stays in one band.
  // Start at the first shot and exclude the shot at the end of the window.
  function stageOpeningDamage(unit, seconds, attackers, halfHp = false) {
    return openingDamage(unit, seconds, normalHitChance(attackers), halfHp);
  }
  function fieldOpeningDamage(unit, seconds, halfHp = false) {
    return openingDamage(unit, seconds, 1, halfHp);
  }
  function openingDamage(unit, seconds, chance, halfHp) {
    const ally = { ...unit, trait:traitFor(unit.character), max:unit.hp };
    const power = targetAttackPower(ally, halfHp ? 0.5 : 1, 1);
    const attempts = seconds === 0 ? 1 : Math.ceil(seconds / stageAttackPeriod(unit));
    let expected = attempts * chance;
    if (unit.character === 'jk') {
      // A miss leaves the first successful hit bonus available.
      expected += (1 - (1 - chance) ** attempts) * (CHARACTERS.jk.firstStrike - 1);
    }
    if (unit.character === 'kingNidra') {
      const proc = CHARACTERS.kingNidra;
      expected *= 1 + proc.chance * (proc.damage - 1);
    }
    return power * expected;
  }
  function uniqueActiveCharacters(chars) {
    return new Set(chars.filter(c => Number(c.power) > 0 && c.character !== 'none').map(c => c.character));
  }
  function partyBonus(chars) {
    const unique = uniqueActiveCharacters(chars);
    return unique.has('awakenedNyarowin') || unique.has('kyonshina') ? 1 : 0;
  }
  function foodYield(kills, rates) {
    const total = kills * rates.dropRate;
    const premium = total * rates.premiumRate;
    const normal = total - premium;
    return { total, premium, normal, exp: normal * 100 + premium * 1000 };
  }
  function foodRates(chars, basePremiumPercent) {
    const unique = uniqueActiveCharacters(chars);
    const dropRate = Math.min(1, 0.05 + (unique.has('kabochild') ? CHARACTERS.kabochild.dropBonus : 0));
    const premiumRate = Math.min(1, basePremiumPercent / 100 + (unique.has('ayatsuritch') ? CHARACTERS.ayatsuritch.premiumBonus : 0));
    return { dropRate, premiumRate };
  }

  function simulate(stage, party, seed, seconds, enemyType = 'normal') {
    const H = HP[stage - 1];
    const enemyDamage = H / 20;
    const random = xorshift(seed);
    const allyHitRandom = xorshift(seed ^ 0x85ebca6b);
    const traitRandom = xorshift(seed ^ 0x9e3779b9);
    const combatParty = enemyType === 'boss' ? party.slice(0, BOSS_MODEL.charactersPerPlayer) : party;
    const activeJkCount = combatParty.filter(c => Number(c.power) > 0 && c.character === 'jk').length;
    const jkTeamDodge = enemyType === 'boss' && activeJkCount > 0 ? BOSS_MODEL.jkOwnTeamDodge : 0;
    const allies = combatParty.map(c => {
      const power = Number(c.power) || 0;
      const maxHp = Number(c.hp) || power * 20;
      return {
        power, hp:maxHp, max:maxHp, reduction:c.reduction || 0,
        period: enemyType === 'normal' ? stageAttackPeriod(c) : (ATTACK_PERIODS[c.type] ?? ATTACK_PERIODS.normal),
        zeusKills: 0, alive: power > 0, token: 0, pos: random() * 10,
        target: -1, waitingForSpawn: false, character: c.character, trait: traitFor(c.character),
        bossDodge: Math.min(0.95, Math.max(0, Number(c.bossDodge) || 0)),
        jkFirstStrike: power > 0 && c.character === 'jk' && enemyType === 'normal',
        kingNidraProc: power > 0 && c.character === 'kingNidra',
      };
    });
    let livingAllies = allies.filter(ally => ally.alive).length;
    let livingHera = allies.filter(a => a.alive && a.trait === 'hera').length;
    const enemies = Array.from({ length: 7 }, () => ({ hp: H, alive: true, token: 0, target: -1, pos: random() * 10, jkHitBy: new Set() }));
    let livingEnemies = enemies.length;
    const heap = [];
    const less = (a, b) => a.t < b.t || (a.t === b.t && a.type > b.type);
    function add(t, type, id, token) {
      let k = heap.length;
      heap.push({ t, type, id, token });
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (!less(heap[k], heap[p])) break;
        [heap[k], heap[p]] = [heap[p], heap[k]];
        k = p;
      }
    }
    function pop() {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        while (true) {
          const l = k * 2 + 1, r = l + 1;
          let m = k;
          if (l < heap.length && less(heap[l], heap[m])) m = l;
          if (r < heap.length && less(heap[r], heap[m])) m = r;
          if (m === k) break;
          [heap[k], heap[m]] = [heap[m], heap[k]];
          k = m;
        }
      }
      return top;
    }
    function nearest(group, pos) {
      let chosen = -1, distance = Infinity;
      for (let i = 0; i < group.length; i++) {
        if (!group[i].alive) continue;
        const d = Math.abs(group[i].pos - pos);
        if (d < distance) { distance = d; chosen = i; }
      }
      return chosen;
    }
    function activeHealer() {
      return allies.some(a => a.alive && a.character === 'lovril');
    }
    // A defeated primary target cancels the pending shot for every ally aiming at it.
    // Leave the target unassigned until the search finishes, even on a multi-kill.
    function resetTarget(index, time, oneShot) {
      const delay = oneShot ? MODEL.acquireDelay : 0;
      for (let id = 0; id < allies.length; id++) {
        const unit = allies[id];
        if (!unit.alive || unit.target !== index) continue;
        unit.target = -1;
        if (oneShot) unit.pos = random() * 10;
        unit.token++;
        add(time + delay, 0, id, unit.token);
      }
    }

    for (let i = 0; i < allies.length; i++) {
      if (!allies[i].alive) continue;
      allies[i].target = nearest(enemies, allies[i].pos);
      add(random() * allies[i].period, 0, i, 0);
    }
    for (let i = 0; i < enemies.length; i++) {
      enemies[i].target = nearest(allies, enemies[i].pos);
      add(random() * MODEL.enemyPeriod, 1, i, 0);
    }
    const heal = CHARACTERS.lovril;
    const healFraction = enemyType === 'boss' ? heal.bossHeal : heal.stageHeal;
    add(heal.interval, 4, 0, 0);

    let kills = 0, deaths = 0, jkBoosts = 0, kingProcAttempts = 0, kingProcSuccesses = 0, enemyHitAttempts = 0, enemyHits = 0;
    let allyHitAttempts = 0, allyHits = 0;
    while (heap.length) {
      const event = pop();
      const time = event.t;
      if (time > seconds) break;

      if (event.type === 0) {
        const ally = allies[event.id];
        if (event.token !== ally.token || !ally.alive) continue;
        if (enemyType === 'normal') {
          if (!livingEnemies) {
            ally.waitingForSpawn = true;
            continue;
          }
        } else if (ally.target < 0 || !enemies[ally.target].alive) {
          ally.pos = random() * 10;
          ally.target = nearest(enemies, ally.pos);
          add(time + MODEL.acquireDelay, 0, event.id, ally.token);
          continue;
        }
        const normal = enemyType === 'normal';
        const targetCount = normal ? (CHARACTERS[ally.character]?.targets || 1) : 1;
        // Snapshot the bonus before the entire swing.
        const zeus = normal && ally.trait === 'zeus';
        const bonus = (zeus ? zeusFactor(ally.zeusKills) : 1) *
          (livingHera > Number(ally.trait === 'hera') ? 1 + (normal ? CHARACTERS.hera.stageBonus : CHARACTERS.hera.bossBonus) : 1);
        const targets = targetCount > 1
          ? enemies.map((enemy, index) => index).filter(index => enemies[index].alive)
              .sort((a, b) => Math.abs(enemies[a].pos - ally.pos) - Math.abs(enemies[b].pos - ally.pos))
              .slice(0, targetCount)
          : [nearest(enemies, ally.pos)];
        if (enemyType === 'normal') ally.target = targets[0];
        for (const index of targets) {
          allyHitAttempts++;
          if (enemyType === 'normal' && allyHitRandom() >= normalHitChance(livingAllies)) continue;
          allyHits++;
          const enemy = enemies[index];
          let damage = targetAttackPower(ally, enemy.hp, H, enemyType) * bonus;
          if (!normal && ally.trait === 'zeus' && traitRandom() < CHARACTERS.zeus.bossChance)
            damage *= CHARACTERS.zeus.bossDamage;
          if (ally.jkFirstStrike && !enemy.jkHitBy.has(event.id)) {
            damage *= CHARACTERS.jk.firstStrike;
            enemy.jkHitBy.add(event.id);
            jkBoosts++;
          }
          if (ally.kingNidraProc) {
            kingProcAttempts++;
            if (traitRandom() < CHARACTERS.kingNidra.chance) {
              damage *= CHARACTERS.kingNidra.damage;
              kingProcSuccesses++;
            }
          }
          const wasFull = enemy.hp === H;
          enemy.hp -= damage;
          if (enemy.hp <= 0) {
            kills++;
            if (zeus) ally.zeusKills++;
            enemy.alive = false;
            livingEnemies--;
            enemy.token++;
            const replacement = MODEL.replacementMin + random() * (MODEL.replacementMax - MODEL.replacementMin);
            add(time + replacement, 3, index, enemy.token);
            if (enemyType === 'normal') resetTarget(index, time, wasFull);
            else if (ally.target === index) ally.target = -1;
          }
        }
        // A reset during this attack has already scheduled the next action.
        if (event.token === ally.token) add(time + ally.period, 0, event.id, ally.token);
      } else if (event.type === 1) {
        const enemy = enemies[event.id];
        if (event.token !== enemy.token || !enemy.alive) continue;
        if (enemy.target < 0 || !allies[enemy.target].alive) {
          enemy.pos = random() * 10;
          enemy.target = nearest(allies, enemy.pos);
        }
        if (enemy.target >= 0) {
          enemyHitAttempts++;
          const ally = allies[enemy.target];
          const dodgeRate = enemyType === 'boss' ? Math.min(0.95, ally.bossDodge + jkTeamDodge) : 0;
          const enemyHitChance = enemyType === 'boss' ? BOSS_MODEL.baseHitRate * (1 - dodgeRate) : normalHitChance(livingEnemies);
          if (random() >= enemyHitChance) {
            add(time + MODEL.enemyPeriod, 1, event.id, enemy.token);
            continue;
          }
          enemyHits++;
          ally.hp -= enemyDamage * (1-ally.reduction);
          if (ally.hp <= 0) {
            deaths++;
            ally.zeusKills = 0;
            if (ally.trait === 'hera') livingHera--;
            ally.alive = false;
            ally.waitingForSpawn = false;
            livingAllies--;
            ally.hp = 0;
            ally.token++;
            add(time + MODEL.revival, 2, enemy.target, ally.token);
          }
        }
        add(time + MODEL.enemyPeriod, 1, event.id, enemy.token);
      } else if (event.type === 2) {
        const ally = allies[event.id];
        if (event.token !== ally.token) continue;
        ally.alive = true;
        livingAllies++;
        if (ally.trait === 'hera') livingHera++;
        ally.hp = ally.max;
        ally.pos = random() * 10;
        ally.target = nearest(enemies, ally.pos);
        add(time + ally.period, 0, event.id, ally.token);
      } else if (event.type === 3) {
        const enemy = enemies[event.id];
        if (event.token !== enemy.token) continue;
        enemy.alive = true;
        livingEnemies++;
        enemy.hp = H;
        enemy.jkHitBy.clear();
        enemy.pos = random() * 10;
        enemy.target = nearest(allies, enemy.pos);
        add(time + MODEL.enemyPeriod, 1, event.id, enemy.token);
        if (enemyType === 'normal' && livingEnemies === 1) {
          for (let id = 0; id < allies.length; id++) {
            const unit = allies[id];
            if (!unit.alive || !unit.waitingForSpawn) continue;
            unit.waitingForSpawn = false;
            add(time, 0, id, unit.token);
          }
        }
      } else {
        if (activeHealer()) {
          for (const ally of allies) if (ally.alive) ally.hp = Math.min(ally.max, ally.hp + ally.max * healFraction);
        }
        add(time + heal.interval, 4, 0, 0);
      }
    }
    return {
      killsPerSecond: kills / seconds,
      deathsPerSecond: deaths / seconds,
      jkBoosts,
      kingProcAttempts,
      kingProcSuccesses,
      allyHitAttempts, allyHits,
      enemyHitAttempts,
      enemyHits,
    };
  }

  function estimate(stage, party, runs = MODEL.runs, seconds = MODEL.seconds, salt = 0, enemyType = 'normal') {
    let kills = 0, deaths = 0, jkBoosts = 0, kingProcAttempts = 0, kingProcSuccesses = 0, enemyHitAttempts = 0, enemyHits = 0;
    let allyHitAttempts = 0, allyHits = 0;
    for (let i = 0; i < runs; i++) {
      const seed = (stage * 2654435761 + (i + salt) * 1013904223) >>> 0;
      const result = simulate(stage, party, seed, seconds, enemyType);
      kills += result.killsPerSecond;
      deaths += result.deathsPerSecond;
      jkBoosts += result.jkBoosts;
      kingProcAttempts += result.kingProcAttempts;
      kingProcSuccesses += result.kingProcSuccesses;
      allyHitAttempts += result.allyHitAttempts;
      allyHits += result.allyHits;
      enemyHitAttempts += result.enemyHitAttempts;
      enemyHits += result.enemyHits;
    }
    return {
      kills: kills / runs,
      deaths: deaths / runs,
      jkBoostsPerSecond: jkBoosts / (runs * seconds),
      kingProcRate: kingProcAttempts ? kingProcSuccesses / kingProcAttempts : null,
      allyHitRate: allyHitAttempts ? allyHits / allyHitAttempts : null,
      enemyHitRate: enemyHitAttempts ? enemyHits / enemyHitAttempts : null,
    };
  }
  const BASE_HOURLY = 3.6 / (6 + 20 / 60);
  const MEASURED_72_HOURLY = 5.5 / (12 - 0.5 / 60);

  let calibration;
  function getCalibration() {
    if (calibration) return calibration;
    const base63 = estimate(63, baseline.chars).kills;
    const base72 = estimate(72, baseline.chars).kills;
    const rawMeasuredRatio = (base72 / base63) * Math.pow(1.3, 9);
    const highStageStepCorrection = Math.pow((MEASURED_72_HOURLY / BASE_HOURLY) / rawMeasuredRatio, 1 / 9);

    function stageRewardFactor(stage) {
      const base = Math.pow(1.3, stage - 1);
      return stage <= 63 ? base : base * Math.pow(highStageStepCorrection, stage - 63);
    }
    const baseScore = base63 * stageRewardFactor(63);
    calibration = { baseScore, stageRewardFactor };
    return calibration;
  }

  function gemMultiplier(party, rebirth, skill) {
    const bonus = partyBonus(party);
    const logFactor = (rebirth - 61) * Math.log(3.5) + Math.log(skill / 4.75) + Math.log((1 + 0.1 * bonus) / 1.1);
    return Math.exp(logFactor);
  }

  function rankStages(simulationRows, factor, rates) {
    const { baseScore, stageRewardFactor } = getCalibration();
    const stageRows = simulationRows.map(result => {
      const stage = result.stage;
      const gemScore = result.kills * stageRewardFactor(stage);
      const hour = BASE_HOURLY * (gemScore / baseScore) * factor;
      const foodEligible = stage >= 46;
      const { total: foodHour, premium: premiumHour, normal: normalHour, exp: foodExpHour } =
        foodYield(foodEligible ? result.kills * 3600 : 0, rates);
      return { ...result, gemScore, hour, foodEligible, foodHour, premiumHour, normalHour, foodExpHour };
    });
    const gemRows = [...stageRows].sort((a, b) => b.gemScore - a.gemScore || a.stage - b.stage);
    const feedRows = stageRows.filter(row => row.foodEligible).sort((a, b) => b.foodExpHour - a.foodExpHour || a.stage - b.stage);
    const bestGem = gemRows[0], bestFeed = feedRows[0];
    if (!bestGem || bestGem.gemScore <= 0) return { gemRows, feedRows, combinedRows: [] };
    const combinedRows = stageRows.map(row => {
      const gemRelative = row.gemScore / bestGem.gemScore;
      if (!row.foodEligible) return { ...row, gemRelative, foodRelative: null, combined: null };
      const foodRelative = bestFeed.foodHour > 0 ? row.foodHour / bestFeed.foodHour : 0;
      return { ...row, gemRelative, foodRelative, combined: Math.sqrt(gemRelative * foodRelative) };
    }).sort((a, b) => (b.combined ?? -1) - (a.combined ?? -1) || a.stage - b.stage);
    return { gemRows, feedRows, combinedRows };
  }

  return { normalHitChance, stageOpeningDamage, fieldOpeningDamage, rankStages, gemMultiplier, stageCount: HP.length, MODEL, BASE_HOURLY, estimate, getCalibration, partyBonus, foodRates, foodYield, attackPower, targetAttackPower, heraFactor, zeusFactor };
}

if (typeof module === 'object' && module.exports) module.exports = createMoncolleSimulation;
