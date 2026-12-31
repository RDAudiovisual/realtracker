/* Camada offline do Real Tracker: armazena registros no navegador e simula a API local.
   Não faz requisições externas e não requer login, conta ou servidor. */
(function (w) {
  "use strict";
  var M = w.TTModel;
  M.SETTINGS_DEFAULTS.sync = false;
  var DB = w.RealTrackerDB;

var records = DB.records || [];

var timer = DB.timer || null;
  var projects = Array.isArray(DB.projects) ? DB.projects : [];
  var costs = Array.isArray(DB.costs) ? DB.costs : [];
  var knownIds = Object.create(null);
  records.forEach(function (r) { if (r && r.id) knownIds[r.id] = true; });

  var resolvedCache = null;
  function resolved() {
    if (!resolvedCache) resolvedCache = M.resolve(records);
    return resolvedCache;
  }
  function saveRecords() {
  resolvedCache = null;
  DB.saveRecords(records);
}

function saveTimer() {
  DB.saveTimer(timer);
}
  function metaNum(field, fallback) {
    var recs = records.filter(function(r){ return r.type === "meta" && r.scope === "user" && r.key === "me" && r.field === field; });
    var v = recs.length ? Number(recs[recs.length - 1].value) : NaN;
    return isFinite(v) && v > 0 ? v : fallback;
  }
  function duration() {
    return timer && timer.phase === "break" ? metaNum("breakMinutes", 15) * 60000 : metaNum("workMinutes", 45) * 60000;
  }
  function refProject(p) { return { key: p.key, name: p.name }; }
  var ACTIVITY_STAGE = { criacao: "montagem", ajuste: "revisao", reuniao: "organizacao" };
  function isClientKey(k) { return typeof k === "string" && k.indexOf("client:") === 0; }
  function metaLatest(field) {
    // Pelo resolved: respeita Cmd+Z (revert) e a ordem por "at", igual à tela.
    return M.getMeta(resolved(), "user", "me", field);
  }
  function parseJsonList(v) { try { var x = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? x : []; } catch(e) { return []; } }
  function fixedClients() { return parseJsonList(metaLatest("fixedClients")); }
  function fixedEvents() { return parseJsonList(metaLatest("fixedClientEvents")); }
  function setMetaRecord(field, value) {
    return addRecords([{ v: M.SCHEMA, id: M.uuid(), type: "meta", at: new Date().toISOString(),
      device: "local-mac", user: "", tz: M.timeZone(), scope: "user", key: "me", field: field, value: value }]);
  }
  function saveFixedClients(list) { return setMetaRecord("fixedClients", JSON.stringify(list || [])); }
  function saveFixedEvents(list) { return setMetaRecord("fixedClientEvents", JSON.stringify(list || [])); }
  /* Freelas (0.3.2.7): cliente avulso com cadastro próprio, em meta
     user|me|freelaClients (vai no backup JSON via records, como fixos).
     Arquivar em vez de apagar preserva o histórico dos projetos. */
  function freelaClients() { return parseJsonList(metaLatest("freelaClients")); }
  function saveFreelaClients(list) { return setMetaRecord("freelaClients", JSON.stringify(list || [])); }
  /* --- Método 4D + Variáveis (0.3.2.18) ----------------------------------
     Persistência no modelo atual: listas JSON em meta user|me (vão no
     backup pelos records, importação não duplica porque o record tem id,
     Cmd+Z desfaz a última gravação da lista). Migração segura: campo
     ausente = lista vazia/percentuais padrão, nada é inventado e nenhum
     recebimento passado é dividido retroativamente — a entrada nasce só
     no ato de marcar um projeto/cliente fixo como pago/recebido. */
  var METHOD4D_DIVISIONS = ["das", "reserva", "lucro", "prolabore"];
  var METHOD4D_DEFAULTS = { das: 5, reserva: 10, lucro: 20, prolabore: 65 };
  function roundCents(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function todayKeyLocal() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function validDateKey(k) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(k || ""))) return false;
    var p = String(k).split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return d.getFullYear() === Number(p[0]) && d.getMonth() === Number(p[1]) - 1 && d.getDate() === Number(p[2]);
  }
  function method4dPercents() {
    var saved = {};
    try { saved = JSON.parse(metaLatest("method4dPercents") || "{}") || {}; } catch (e) { saved = {}; }
    var out = {};
    METHOD4D_DIVISIONS.forEach(function (k) {
      var v = Number(saved[k]);
      out[k] = isFinite(v) && saved[k] != null && saved[k] !== "" ? Math.min(100, Math.max(0, v)) : METHOD4D_DEFAULTS[k];
    });
    return out;
  }
  function setMethod4dPercents(pcts) {
    var cur = method4dPercents();
    METHOD4D_DIVISIONS.forEach(function (k) {
      if (pcts && pcts[k] != null) {
        var v = Number(pcts[k]);
        if (isFinite(v)) cur[k] = Math.min(100, Math.max(0, Math.round(v * 100) / 100));
      }
    });
    setMetaRecord("method4dPercents", JSON.stringify(cur));
    return cur;
  }
  function method4dSplits(amount, pcts) {
    var splits = {}, sum = 0;
    METHOD4D_DIVISIONS.forEach(function (k) {
      splits[k] = roundCents(amount * (Number(pcts[k]) || 0) / 100);
      sum += Number(pcts[k]) || 0;
    });
    // Soma 100%: o resíduo de centavos vai para o pró-labore, para a
    // divisão fechar exatamente o valor recebido.
    if (Math.abs(sum - 100) < 0.001) {
      var total = METHOD4D_DIVISIONS.reduce(function (a, k) { return a + splits[k]; }, 0);
      splits.prolabore = roundCents(splits.prolabore + (roundCents(amount) - roundCents(total)));
    }
    return splits;
  }
  function method4dLedger() {
    return parseJsonList(metaLatest("method4dLedger")).filter(function (e) {
      return e && e.id && (e.kind === "entrada" || e.kind === "retirada") && validDateKey(e.date);
    });
  }
  function saveMethod4dLedger(list) { return setMetaRecord("method4dLedger", JSON.stringify(list || [])); }
  function method4dBalances(ledger) {
    var bal = { das: 0, reserva: 0, lucro: 0, prolabore: 0 };
    (ledger || method4dLedger()).forEach(function (e) {
      if (e.kind === "entrada" && e.splits) {
        METHOD4D_DIVISIONS.forEach(function (k) { bal[k] = roundCents(bal[k] + (Number(e.splits[k]) || 0)); });
      } else if (e.kind === "retirada" && bal[e.division] != null) {
        bal[e.division] = roundCents(bal[e.division] - (Number(e.amount) || 0));
      }
    });
    return bal;
  }
  function addWithdrawal(data) {
    data = data || {};
    var division = METHOD4D_DIVISIONS.indexOf(data.division) >= 0 ? data.division : null;
    var amount = roundCents(data.amount);
    var date = validDateKey(data.date) ? data.date : todayKeyLocal();
    if (!division || !(amount > 0)) return { ok: false, error: "Escolha a divisão e informe o valor da retirada." };
    var entry = { id: "m4d:" + M.uuid(), kind: "retirada", date: date, amount: amount,
      division: division, reason: String(data.reason || "").trim(), createdAt: new Date().toISOString() };
    var list = method4dLedger(); list.push(entry); saveMethod4dLedger(list);
    return { ok: true, entry: entry };
  }
  function updateWithdrawal(id, data) {
    data = data || {};
    var list = method4dLedger();
    var entry = list.find(function (e) { return e.id === id && e.kind === "retirada"; });
    if (!entry) return { ok: false, error: "Retirada não encontrada." };
    var division = METHOD4D_DIVISIONS.indexOf(data.division) >= 0 ? data.division : entry.division;
    var amount = roundCents(data.amount);
    if (!(amount > 0)) return { ok: false, error: "Informe o valor da retirada." };
    entry.division = division; entry.amount = amount;
    entry.reason = String(data.reason || "").trim();
    if (validDateKey(data.date)) entry.date = data.date;
    saveMethod4dLedger(list);
    return { ok: true, entry: entry };
  }
  function deleteWithdrawal(id) {
    var list = method4dLedger();
    var next = list.filter(function (e) { return !(e.id === id && e.kind === "retirada"); });
    if (next.length === list.length) return { ok: false, error: "Retirada não encontrada." };
    saveMethod4dLedger(next);
    return { ok: true };
  }
  /* Entrada automática: reconcilia o banco com o estado pago do projeto.
     - Freela/avulso pago: divide o valor cobrado (dinheiro).
     - Projeto de cliente fixo permuta: não divide. Misto: só a parte em
       dinheiro (proporção dinheiro ÷ contrato sobre o cobrado).
     - Cliente fixo sem valor cobrado no projeto: divide a parte em
       dinheiro da mensalidade, uma vez por mês (source fixed-monthly).
     - Desmarcar pago apaga a entrada daquele recebimento (estorno).
     - Mudar cobrado/data com pago mantém os percentuais da entrada. */
  function syncMethod4dProject(key) {
    if (!key) return;
    var paid = M.getMeta(resolved(), "project", key, "paid");
    var paidAt = M.getMeta(resolved(), "project", key, "paidAt");
    var charged = Number(M.getMeta(resolved(), "project", key, "charged")) || 0;
    var project = projectList().find(function (p) { return p.key === key; }) || null;
    var ledger = method4dLedger();
    var mine = ledger.filter(function (e) { return e.kind === "entrada" && e.projectKey === key; });
    var desired = null;
    if (paid && project) {
      var date = validDateKey(paidAt) ? paidAt : todayKeyLocal();
      var client = project.clientKey
        ? fixedClients().find(function (c) { return c.id === project.clientKey; }) || null : null;
      if (client) {
        var type = ["dinheiro", "permuta", "misto"].indexOf(client.paymentType) >= 0 ? client.paymentType : "dinheiro";
        var cash = type === "permuta" ? 0 : Math.max(0, Number(client.monthlyValue) || 0);
        var barter = type === "dinheiro" ? 0 : Math.max(0, Number(client.barterValue) || 0);
        if (type !== "permuta") {
          if (charged > 0) {
            var share = type === "misto" ? (cash + barter > 0 ? cash / (cash + barter) : 0) : 1;
            if (charged * share > 0) desired = { source: "project:" + key, amount: roundCents(charged * share), date: date, label: project.name };
          } else if (cash > 0) {
            desired = { source: "fixed-monthly:" + client.id + ":" + date.slice(0, 7), amount: roundCents(cash), date: date, label: client.name };
          }
        }
      } else if (charged > 0) {
        desired = { source: "project:" + key, amount: roundCents(charged), date: date, label: project.name };
      }
    }
    var changed = false;
    if (!desired) {
      if (mine.length) {
        // Mensalidade: se outro projeto do mesmo cliente continua pago no
        // mesmo mês sem cobrado, a entrada passa para ele em vez de sumir.
        mine.forEach(function (entry) {
          var heir = null;
          if (String(entry.source || "").indexOf("fixed-monthly:") === 0 && project && project.clientKey) {
            heir = projectList().find(function (p) {
              return p.key !== key && p.clientKey === project.clientKey &&
                M.getMeta(resolved(), "project", p.key, "paid") &&
                !(Number(M.getMeta(resolved(), "project", p.key, "charged")) > 0) &&
                String(M.getMeta(resolved(), "project", p.key, "paidAt") || todayKeyLocal()).slice(0, 7) === entry.date.slice(0, 7);
            }) || null;
          }
          if (heir) { entry.projectKey = heir.key; changed = true; }
          else { entry.__drop = true; changed = true; }
        });
        ledger = ledger.filter(function (e) { return !e.__drop; });
      }
    } else {
      var existing = ledger.find(function (e) { return e.kind === "entrada" && e.source === desired.source; }) || null;
      // Troca de forma (cobrado <-> mensalidade): remove a entrada antiga do projeto.
      ledger = ledger.filter(function (e) {
        if (e.kind === "entrada" && e.projectKey === key && e.source !== desired.source) { changed = true; return false; }
        return true;
      });
      if (existing && ledger.indexOf(existing) < 0) existing = null;
      if (!existing) {
        var pcts = method4dPercents();
        ledger.push({ id: "m4d:" + M.uuid(), kind: "entrada", date: desired.date,
          amount: desired.amount, splits: method4dSplits(desired.amount, pcts), percents: pcts,
          source: desired.source, projectKey: key, label: desired.label,
          createdAt: new Date().toISOString() });
        changed = true;
      } else if (existing.projectKey === key &&
          (existing.amount !== desired.amount || existing.date !== desired.date || existing.label !== desired.label)) {
        existing.amount = desired.amount; existing.date = desired.date; existing.label = desired.label;
        existing.splits = method4dSplits(desired.amount, existing.percents || method4dPercents());
        changed = true;
      }
      // Entrada da mensalidade já criada por outro projeto do mês: não duplica.
    }
    if (changed) saveMethod4dLedger(ledger);
  }
  function syncMethod4dFromRecords(list) {
    var keys = {};
    (list || []).forEach(function (r) {
      if (r && r.type === "meta" && r.scope === "project" &&
          (r.field === "paid" || r.field === "paidAt" || r.field === "charged")) keys[r.key] = true;
      // Cmd+Z (revert) sobre pago/pago em/cobrado também reconcilia o banco.
      if (r && r.type === "revert") {
        (r.targets || []).forEach(function (id) {
          var target = records.find(function (x) { return x.id === id; });
          if (target && target.type === "meta" && target.scope === "project" &&
              (target.field === "paid" || target.field === "paidAt" || target.field === "charged")) keys[target.key] = true;
        });
      }
    });
    Object.keys(keys).forEach(syncMethod4dProject);
  }
  /* Variáveis: receita sem vínculo com projeto e despesa avulsa.
     Nunca entram na divisão do Método 4D. */
  function variableEntries() {
    return parseJsonList(metaLatest("variableEntries")).filter(function (e) {
      return e && e.id && (e.type === "receita" || e.type === "despesa") && validDateKey(e.date);
    });
  }
  function saveVariableEntries(list) { return setMetaRecord("variableEntries", JSON.stringify(list || [])); }
  function cleanVariable(data, existing) {
    data = data || {};
    var name = String(data.name || "").trim();
    var value = roundCents(data.value);
    if (!name || !(value > 0)) return null;
    return { id: existing ? existing.id : "var:" + M.uuid(), name: name, value: value,
      type: data.type === "despesa" ? "despesa" : "receita",
      date: validDateKey(data.date) ? data.date : (existing ? existing.date : todayKeyLocal()) };
  }
  function addVariable(data) {
    var entry = cleanVariable(data, null);
    if (!entry) return { ok: false, error: "Informe nome e valor do lançamento variável." };
    var list = variableEntries(); list.push(entry); saveVariableEntries(list);
    return { ok: true, entry: entry };
  }
  function updateVariable(id, data) {
    var list = variableEntries();
    var ix = list.findIndex(function (e) { return e.id === id; });
    if (ix < 0) return { ok: false, error: "Lançamento não encontrado." };
    var entry = cleanVariable(data, list[ix]);
    if (!entry) return { ok: false, error: "Informe nome e valor do lançamento variável." };
    list[ix] = entry; saveVariableEntries(list);
    return { ok: true, entry: entry };
  }
  function deleteVariable(id) {
    var list = variableEntries();
    var next = list.filter(function (e) { return e.id !== id; });
    if (next.length === list.length) return { ok: false, error: "Lançamento não encontrado." };
    saveVariableEntries(next);
    return { ok: true };
  }
  /* Custos Fixos (mesma aba Custos): vencimento + Pago/Pendente por mês
     dentro do próprio custo. months["AAAA-MM"] = {status, value} com o
     valor equivalente mensal congelado ao marcar pago, para editar o
     cadastro não reescrever mês passado pago. Legado sem dueDay/months:
     vencimento vazio, pendente, sem data inventada. */
  function cleanDueDay(v) {
    var n = Math.round(Number(v));
    return isFinite(n) && n >= 1 && n <= 31 ? n : null;
  }
  function costMonthlyValue(cost) {
    return roundCents(cost && cost.period === "year" ? (Number(cost.value) || 0) / 12 : Number(cost && cost.value) || 0);
  }
  function costMonthState(cost, ym) {
    var m = cost && cost.months && typeof cost.months === "object" ? cost.months[ym] : null;
    if (m && m.status === "pago") {
      return { status: "pago", value: isFinite(Number(m.value)) ? roundCents(m.value) : costMonthlyValue(cost) };
    }
    return { status: "pendente", value: costMonthlyValue(cost) };
  }
  var audioContext = null;
  function primeAudio() {
    try {
      var C = w.AudioContext || w.webkitAudioContext;
      if (C && !audioContext) audioContext = new C();
      if (audioContext && audioContext.state === "suspended") audioContext.resume();
    } catch (_) {}
  }
  function tone() {
    try {
      var C = w.AudioContext || w.webkitAudioContext;
      if (!C) return;
      if (!audioContext) audioContext = new C();
      var ctx = audioContext;
      if (ctx.state === "suspended") ctx.resume();
      [0, 0.28, 0.56, 0.84].forEach(function (delay, i) {
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "square"; osc.frequency.value = i === 1 ? 1040 : 880;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.85, ctx.currentTime + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.24);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(ctx.currentTime + delay); osc.stop(ctx.currentTime + delay + 0.26);
      });
    } catch (_) {}
  }
  /* Som da pergunta "Você ainda está editando?" (0.3.2.16): duas notas
     subindo, diferente do bipe de 4 notas do ciclo 45/15. */
  function askTone() {
    try {
      var C = w.AudioContext || w.webkitAudioContext;
      if (!C) return;
      if (!audioContext) audioContext = new C();
      var ctx = audioContext;
      if (ctx.state === "suspended") ctx.resume();
      [659, 988].forEach(function (freq, i) {
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "sine"; osc.frequency.value = freq;
        var at = ctx.currentTime + i * 0.22;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.7, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(at); osc.stop(at + 0.32);
      });
    } catch (_) {}
  }
  function addSegment(start, end, project, stage, extra) {
    if (!project || !(end > start)) return null;
    var rec = {
      v: M.SCHEMA, id: M.uuid(), type: "segment", at: new Date().toISOString(),
      device: "local-mac", user: "", tz: M.timeZone(),
      project: refProject(project), video: M.generalVideo(project), stage: stage || "montagem", stageBy: "manual",
      where: "outside", start: M.iso(start), end: M.iso(end)
    };
    if (extra && extra.clientKey) rec.clientKey = extra.clientKey;
    if (extra && extra.activityType) rec.activityType = extra.activityType;
    if (!M.validateRecord(rec).length) { records.push(rec); knownIds[rec.id] = true; saveRecords(); return rec.id; }
    return null;
  }
  function timerExtra() {
    return timer && timer.clientKey ? { clientKey: timer.clientKey, activityType: timer.activityType || "criacao" } : null;
  }
  /* Cronômetro da etapa (0.3.2.15): tempo contínuo na etapa atual.
     stageBaseMs guarda o já acumulado nesta etapa (pausas/ciclo não contam);
     stageSince marca desde quando está contando. Trocar de etapa zera. */
  function stageAccumulate(until) {
    if (!timer) return;
    if (timer.stageSince && until > timer.stageSince) {
      timer.stageBaseMs = (Number(timer.stageBaseMs) || 0) + (until - timer.stageSince);
    }
    timer.stageSince = null;
  }
  function stageElapsedMs(now) {
    if (!timer || !timer.active) return 0;
    if (timer.stageBaseMs == null && !timer.stageSince) {
      // Timer legado (antes da 0.3.2.15): aproxima pelo trecho atual.
      return !timer.paused && timer.phase === "work" && timer.currentStart
        ? Math.max(0, now - timer.currentStart) : 0;
    }
    var base = Number(timer.stageBaseMs) || 0;
    if (timer.stageSince && !timer.paused && timer.phase === "work") base += Math.max(0, now - timer.stageSince);
    return base;
  }
  function advance(shouldBeep) {
    if (!timer || !timer.active || timer.paused) return;
    // Reunião nunca pausa sozinha: sem ciclo trabalho/pausa, conta contínuo até encerrar/pausar à mão.
    if (timer.activityType === "reuniao") return;
    var now = Date.now(), loops = 0, sounded = false;
    while (now >= timer.phaseStart + duration() && loops++ < 1000) {
      var edge = timer.phaseStart + duration();
      if (timer.phase === "work") {
        var sid = addSegment(timer.currentStart || timer.phaseStart, edge, timer.project, timer.stage, timerExtra());
        if (sid) { timer.segmentIds = timer.segmentIds || []; timer.segmentIds.push(sid); }
        timer.phase = "break"; timer.currentStart = null; stageAccumulate(edge);
      } else {
        timer.phase = "work"; timer.currentStart = edge; timer.stageSince = edge;
      }
      timer.phaseStart = edge;
      if (shouldBeep && now - edge < 10000) { tone(); sounded = true; }
    }
    if (loops) saveTimer();
    return sounded;
  }
  function projectList() {
    var state = resolved();
    var derived = Object.keys(state.projects).map(function (k) {
      return state.projects[k];
    });

    var byKey = Object.create(null);

    projects.forEach(function (p) {
      if (p && p.key && p.name) byKey[p.key] = p;
    });

    derived.forEach(function (p) {
      if (!p || !p.key || isClientKey(p.key)) return; // cliente fixo não é projeto avulso

      if (!byKey[p.key]) {
        byKey[p.key] = p;
      } else if ((p.last || 0) > (byKey[p.key].last || 0)) {
        byKey[p.key].last = p.last;
      }
    });

    var list = Object.keys(byKey).map(function (k) {
      return byKey[k];
    });

    list.sort(function (a, b) {
      return (b.last || 0) - (a.last || 0);
    });

    return list;
  }
  function start(project, stage, opts) {
    opts = opts || {};
    if (!project || !project.name) return { ok:false, error:"Escolha ou crie um projeto ou cliente fixo." };
    var clientKey = opts.clientKey || project.clientKey || null;
    var activityType = opts.activityType || project.activityType || null;
    if (clientKey) {
      var client = fixedClients().find(function(c){ return c.id === clientKey; });
      if (!client) return { ok:false, error:"Cliente fixo não encontrado." };
      if (client.status === "encerrado") return { ok:false, error:"Este cliente fixo está encerrado." };
      if (M.ACTIVITY_TYPES.indexOf(activityType) === -1) activityType = "criacao";
      stage = ACTIVITY_STAGE[activityType];
    }

    var registered = projectList().find(function(p) {
      return p.key === project.key;
    });

    if (registered && registered.status === "completed") {
      return {ok:false, error:"Este projeto já foi concluído."};
    }

    if (timer && timer.active) return { ok:false, error:"Já existe um timer ativo." };
    var now = Date.now();
    timer = { active:true, paused:false, phase:"work", phaseStart:now, currentStart:now, remainingMs:45*60000, project:project, stage:stage || "montagem", createdAt:now, clientKey:clientKey, activityType:clientKey ? activityType : null, segmentIds:[], stageBaseMs:0, stageSince:now };
    saveTimer(); primeAudio(); return {ok:true};
  }
  function pause() {
    if (!timer || !timer.active) return;
    var now = Date.now();
    if (!timer.paused) {
      advance(false);
      if (timer.phase === "work" && timer.currentStart && now > timer.currentStart) { var psid = addSegment(timer.currentStart, now, timer.project, timer.stage, timerExtra()); if (psid) { timer.segmentIds = timer.segmentIds || []; timer.segmentIds.push(psid); } }
      timer.remainingMs = Math.max(0, duration() - (now - timer.phaseStart));
      stageAccumulate(now);
      timer.paused = true; timer.pausedAt = now; timer.currentStart = null;
    } else {
      var elapsed = duration() - (timer.remainingMs == null ? duration() : timer.remainingMs);
      timer.phaseStart = now - elapsed; timer.paused = false; timer.currentStart = timer.phase === "work" ? now : null; delete timer.pausedAt;
      if (timer.phase === "work") timer.stageSince = now;
    }
    saveTimer(); return live();
  }
  function stop() {
    if (!timer || !timer.active) return;
    var now = Date.now(); advance(false);
    if (timer.active && !timer.paused && timer.phase === "work" && timer.currentStart && now > timer.currentStart) { var ssid = addSegment(timer.currentStart, now, timer.project, timer.stage, timerExtra()); if (ssid) { timer.segmentIds = timer.segmentIds || []; timer.segmentIds.push(ssid); } }
    var info = { project: timer.project, clientKey: timer.clientKey || null, activityType: timer.activityType || null,
      segmentIds: (timer.segmentIds || []).slice(), startedAt: timer.createdAt || null, endedAt: now };
    timer.active = false; timer.paused = false; timer.currentStart = null; saveTimer();
    var out = live(); out.stopped = info; return out;
  }
  // 0.3.2.3 (regra do Ruan): seletor de projeto só trava com timer RODANDO.
  // Pausado, o segmento já foi fechado no pause(), então trocar de projeto/cliente
  // fixo não mistura tempo registrado. Ciclo novo no destino, segmentIds limpos.
  function switchPaused(project, stage, opts) {
    opts = opts || {};
    if (!timer || !timer.active) return { ok:false, error:"Nenhum timer ativo." };
    if (!timer.paused) return { ok:false, error:"Pause o timer para trocar de projeto." };
    if (!project || !project.name) return { ok:false, error:"Escolha um projeto ou cliente fixo." };
    var clientKey = opts.clientKey || project.clientKey || null;
    var activityType = opts.activityType || project.activityType || null;
    if (clientKey) {
      var client = fixedClients().find(function(c){ return c.id === clientKey; });
      if (!client) return { ok:false, error:"Cliente fixo não encontrado." };
      if (client.status === "encerrado") return { ok:false, error:"Este cliente fixo está encerrado." };
      if (M.ACTIVITY_TYPES.indexOf(activityType) === -1) activityType = "criacao";
      stage = ACTIVITY_STAGE[activityType];
    } else if (!M.STAGE_BY_ID[stage]) {
      stage = "montagem";
    }
    var registered = projectList().find(function(p){ return p.key === project.key; });
    if (registered && registered.status === "completed") return { ok:false, error:"Este projeto já foi concluído." };
    var now = Date.now();
    timer.project = project; timer.stage = stage; timer.clientKey = clientKey;
    timer.activityType = clientKey ? activityType : null;
    timer.phase = "work"; timer.phaseStart = now; timer.currentStart = null;
    timer.remainingMs = metaNum("workMinutes", 45) * 60000;
    timer.createdAt = now; timer.pausedAt = now; timer.segmentIds = [];
    timer.stageBaseMs = 0; timer.stageSince = null;
    saveTimer(); return { ok:true };
  }
  function changeStage(stage) {
    var isType = M.ACTIVITY_TYPES.indexOf(stage) !== -1;
    if (!isType && !M.STAGE_BY_ID[stage]) return;
    if (timer && timer.active) {
      advance(false);
      var now = Date.now();
      if (!timer.paused && timer.phase === "work" && timer.currentStart && now > timer.currentStart) { var csid = addSegment(timer.currentStart, now, timer.project, timer.stage, timerExtra()); if (csid) { timer.segmentIds = timer.segmentIds || []; timer.segmentIds.push(csid); } }
      var changed = isType && timer.clientKey
        ? timer.activityType !== stage
        : timer.stage !== stage;
      if (isType && timer.clientKey) { timer.activityType = stage; timer.stage = ACTIVITY_STAGE[stage]; timer.phase = "work"; timer.phaseStart = now; }
      else timer.stage = stage;
      if (changed) {
        timer.stageBaseMs = 0;
        timer.stageSince = !timer.paused && timer.phase === "work" ? now : null;
      }
      if (!timer.paused && timer.phase === "work") timer.currentStart = now;
      saveTimer();
    }
  }
  function live() {
    advance(true);
    var resolvedState = resolved(), now = Date.now();
    var active = timer && timer.active, project = active ? timer.project : null;
    var phase = active ? timer.phase : "work";
    var remain = active ? (timer.paused ? timer.remainingMs : timer.activityType === "reuniao" ? Math.max(0, now - (timer.createdAt || timer.phaseStart)) : Math.max(0, duration() - (now - timer.phaseStart))) : 45*60000;
    var video = project ? M.generalVideo(project) : null;
    var all = M.summarize(resolvedState.segments, {});
    var ptotal = project ? (all.byProject[project.key] ? all.byProject[project.key].total : 0) : 0;
    var vtotal = project ? (all.byVideo[video.key] ? all.byVideo[video.key].total : 0) : 0;
    var runningMs = active && !timer.paused && phase === "work" ? Math.max(0, now - timer.currentStart) : 0;
    var openSegment = null;
    if (runningMs > 0 && project) openSegment = {
      v:M.SCHEMA, id:"live:"+project.key, type:"segment", at:new Date(now).toISOString(), device:"local-mac", user:"", tz:M.timeZone(),
      project:refProject(project), video:video, stage:timer.stage, stageBy:"manual", where:"outside", start:M.iso(timer.currentStart), end:M.iso(now),
      clientKey: timer.clientKey || undefined, activityType: timer.activityType || undefined
    };
    var day = M.startOfDay(now), today = M.summarize(resolvedState.segments,{from:day}).total;
    if (runningMs && timer.currentStart >= day) today += runningMs/1000; else if (runningMs) today += Math.max(0,now-day)/1000;
    var money = project ? M.projectMoney(resolvedState, project.key, ptotal+runningMs/1000) : null;
    var stages = project && vtotal ? M.summarize(resolvedState.segments,{video:video.key}).byStage : (project ? M.STAGES.reduce(function(o,s){o[s.id]=0;return o;},{}) : null);
    if (stages && runningMs && stages[timer.stage] !== undefined) stages[timer.stage] += runningMs/1000;
    return {
      status: active ? (timer.paused ? "paused" : "running") : "noproject",
      stage: active ? timer.stage : "montagem", stageMode:"manual", context:project ? {project:refProject(project),video:video} : null,
      openSegment:openSegment, idleSegment:null,
      totals:{video:vtotal+runningMs/1000, project:ptotal+runningMs/1000, today:today}, videoStages:stages,
      money:money, goal:money && money.status, settings:M.settings(resolvedState,"me"), manualPause:Boolean(active && timer.paused),
      sync:{status:"off",pending:0,lastAt:0}, access:true, user:"local", at:now,
      localTimer: {active:Boolean(active),paused:Boolean(active&&timer.paused),phase:phase,remainingMs:remain,project:project,stage:active?timer.stage:"montagem",clientKey:active?(timer.clientKey||null):null,activityType:active?(timer.activityType||null):null,createdAt:active?(timer.createdAt||null):null,currentStart:active?(timer.currentStart||null):null,stageElapsedMs:active?stageElapsedMs(now):0}
    };
  }
  function addRecords(incoming) {
    var n=0;
    (Array.isArray(incoming)?incoming:[]).slice(0,10000).forEach(function(r){
      if (!r || !r.id || knownIds[r.id] || M.validateRecord(r).length) return;
      records.push(r); knownIds[r.id]=true; n++;
    });
    if(n) saveRecords(); return n;
  }
  function result(data,status) { return Promise.resolve({status:status||200,ok:(status||200)<400,json:function(){return Promise.resolve(data);}}); }
  function localFetch(input, init) {
    var path = typeof input === "string" ? input : input.url;
    if (path.indexOf("/api/time/") !== 0) return Promise.reject(new Error("Este aplicativo não acessa a internet."));
    init = init || {}; var method=(init.method||"GET").toUpperCase(), body={};
    try { body=init.body?JSON.parse(init.body):{}; } catch (_) {}
    if(path.indexOf("/api/time/records")===0 && method==="GET") return result({schema:M.SCHEMA,records:records.slice()});
    if(path.indexOf("/api/time/records")===0 && method==="POST") {
      var incoming = (Array.isArray(body.records) ? body.records : []).map(function(r){
        r = Object.assign({}, r);
        if (r.v == null) r.v = M.SCHEMA;
        if (!r.id) r.id = M.uuid();
        if (!r.at) r.at = new Date().toISOString();
        if (r.device == null) r.device = "local-mac";
        if (r.user == null) r.user = "";
        if (r.tz == null) r.tz = M.timeZone();
        return r;
      });
      var savedN = addRecords(incoming);
      if (savedN) syncMethod4dFromRecords(incoming);
      return result({saved:savedN});
    }
    if(path.indexOf("/api/time/live")===0 && method==="GET") return result(live());
    if(path.indexOf("/api/time/action")===0 && method==="POST") {
      var res={ok:true}; if(body.action==="pause") pause(); else if(body.action==="stop") stop();
      return result(Object.assign(live(),{result:res}));
    }
    if(path.indexOf("/api/time/feedback")===0) return result({ok:false,reason:"local"});
    return result({error:"Não encontrado"},404);
  }
  w.fetch = localFetch;
  w.TTLocal = {
    live: live,
    projects: projectList,
    start: start,
    pause: pause,
    stop: stop,
    changeStage: changeStage,
    switchPaused: switchPaused,

    createProject: function(name, charged, opts) {
      opts = opts || {};
      name = String(name || "").trim();
      if (!name) return null;
      /* Idempotência do modal (0.3.2.12): o mesmo clique repetido carrega
         o mesmo clientRequestId e devolve o projeto já criado, em vez de
         duplicar. */
      if (opts.clientRequestId) {
        var already = projects.find(function(x){ return x.clientRequestId === opts.clientRequestId; });
        if (already) return already;
      }

      var p = {
        key: "local:" + M.uuid(),
        name: name,
        status: "active"
      };
      if (opts.clientKey) { p.clientKey = opts.clientKey; p.activityType = M.ACTIVITY_TYPES.indexOf(opts.activityType) !== -1 ? opts.activityType : "criacao"; }
      ["freelaKey","clientName","serviceId","serviceName","startDate","dueDate","clientRequestId"].forEach(function(f){
        if (opts[f]) p[f] = opts[f];
      });

      projects.push(p);
      DB.saveProjects(projects);
      charged = Number(charged);
      if (isFinite(charged) && charged > 0) {
        addRecords([{
          v: M.SCHEMA,
          id: M.uuid(),
          type: "meta",
          at: new Date().toISOString(),
          device: "local-mac",
          user: "",
          tz: M.timeZone(),
          scope: "project",
          key: p.key,
          field: "charged",
          value: charged
        }]);
      }
      return p;
    },

    /* Editar projeto (0.3.2.8): mesmos campos do modal de criar.
       Campo null apaga o vínculo/dado; nome sincroniza registros e timer. */
    updateProject: function(key, fields) {
      fields = fields || {};
      var found = projectList().find(function(x){ return x.key === key; });
      if (!found) return { ok:false, error:"Projeto não encontrado." };
      var stored = projects.find(function(x){ return x.key === key; });
      if (!stored) { stored = { key:key, name:found.name, status:found.status || "active" }; projects.push(stored); }
      if (fields.name != null) {
        var nm = String(fields.name).trim();
        if (!nm) return { ok:false, error:"Informe um nome válido." };
        stored.name = nm;
        records.forEach(function(r){ if (r.project && r.project.key === key) r.project.name = nm; });
        if (timer && timer.project && timer.project.key === key) { timer.project.name = nm; saveTimer(); }
        saveRecords();
      }
      ["clientKey","activityType","freelaKey","clientName","serviceId","serviceName","startDate","dueDate"].forEach(function(f){
        if (f in fields) {
          if (fields[f]) stored[f] = f === "activityType" && M.ACTIVITY_TYPES.indexOf(fields[f]) === -1 ? "criacao" : fields[f];
          else delete stored[f];
        }
      });
      DB.saveProjects(projects);
      return { ok:true, project: stored };
    },

    /* Freela pelo nome (modal): reutiliza cadastro ativo com o mesmo nome
       (sem diferenciar maiúsculas) ou cria um novo, já persistido. */
    ensureFreela: function(name) {
      name = String(name || "").trim();
      if (!name) return null;
      var list = freelaClients();
      var found = list.find(function(c){ return !c.archived && c.name.toLowerCase() === name.toLowerCase(); });
      if (found) return found;
      var c = { id: "freela:" + M.uuid(), name: name, archived: false };
      list.push(c);
      saveFreelaClients(list);
      return c;
    },
    /* Cliente fixo pelo modal (0.3.2.12): reutiliza cadastro com o mesmo
       nome (sem diferenciar maiúsculas/espaços) ou cria um novo com os
       campos mínimos; escopo/valores continuam editáveis em Clientes Fixos. */
    ensureFixedClient: function(data) {
      data = data || {};
      var name = String(data.name || "").trim();
      if (!name) return { ok:false, error:"Informe o nome do cliente fixo." };
      var list = fixedClients();
      var found = list.find(function(c){
        return String(c.name || "").trim().toLowerCase() === name.toLowerCase();
      });
      if (found) return { ok:true, client:found, reused:true };
      var now = new Date();
      var client = {
        id: "fc:" + M.uuid(),
        name: name,
        paymentType: ["dinheiro","permuta","misto"].indexOf(data.paymentType) >= 0 ? data.paymentType : "dinheiro",
        monthlyValue: Math.max(0, Number(data.monthlyValue) || 0),
        barterValue: Math.max(0, Number(data.barterValue) || 0),
        barterDescription: String(data.barterDescription || "").trim(),
        barterQty: Math.max(0, Number(data.barterQty) || 0),
        barterPeriod: data.barterPeriod === "semana" ? "semana" : "mes",
        dueDay: data.dueDay ? Number(data.dueDay) : null,
        status: "ativo",
        planOrigin: "",
        startMonth: data.startMonth || (now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0")),
        alterationsPerDelivery: data.alterationsPerDelivery != null ? Math.max(0, Math.round(Number(data.alterationsPerDelivery) || 0)) : 1,
        extraPercent: data.extraPercent != null ? Math.max(0, Number(data.extraPercent) || 0) : 20,
        ruleText: String(data.ruleText || "").trim(),
        scope: Array.isArray(data.scope) ? data.scope : []
      };
      list.push(client);
      saveFixedClients(list);
      return { ok:true, client:client, reused:false };
    },
    renameFreela: function(id, name) {
      name = String(name || "").trim();
      if (!name) return { ok:false, error:"Informe o nome do cliente freela." };
      var list = freelaClients();
      var c = list.find(function(x){ return x.id === id; });
      if (!c) return { ok:false, error:"Freela não encontrado." };
      c.name = name;
      saveFreelaClients(list);
      projects.forEach(function(p){ if (p.freelaKey === id) p.clientName = name; });
      DB.saveProjects(projects);
      return { ok:true };
    },
    setFreelaArchived: function(id, archived) {
      var list = freelaClients();
      var c = list.find(function(x){ return x.id === id; });
      if (!c) return { ok:false, error:"Freela não encontrado." };
      c.archived = Boolean(archived);
      saveFreelaClients(list);
      return { ok:true };
    },
    /* Excluir cadastro de freela NÃO apaga projeto nem tempo: o projeto
       guarda o nome do cliente (clientName) e perde só o vínculo. */
    deleteFreela: function(id) {
      var list = freelaClients().filter(function(c){ return c.id !== id; });
      saveFreelaClients(list);
      projects.forEach(function(p){ if (p.freelaKey === id) delete p.freelaKey; });
      DB.saveProjects(projects);
      return { ok:true };
    },

    renameProject: function(key, name) {
      name = String(name || "").trim();
      if (!key || !name) {
        return {ok:false, error:"Informe um nome válido."};
      }

      var p = projectList().find(function(x) {
        return x.key === key;
      });

      if (!p) return {ok:false, error:"Projeto não encontrado."};

      var stored = projects.find(function(x) {
        return x.key === key;
      });

      if (!stored) {
        stored = {key:key, name:p.name, status:p.status || "active"};
        projects.push(stored);
      }

      stored.name = name;

      records.forEach(function(r) {
        if (r.project && r.project.key === key) {
          r.project.name = name;
        }
      });

      if (timer && timer.project && timer.project.key === key) {
        timer.project.name = name;
        saveTimer();
      }

      saveRecords();
      DB.saveProjects(projects);
      return {ok:true};
    },

    completeProject: function(key) {
      if (!key) return {ok:false, error:"Escolha um projeto."};

      if (timer && timer.active && timer.project &&
          timer.project.key === key) {
        return {
          ok:false,
          error:"Encerre o timer deste projeto antes de concluí-lo."
        };
      }

      var p = projectList().find(function(x) {
        return x.key === key;
      });

      if (!p) return {ok:false, error:"Projeto não encontrado."};

      var stored = projects.find(function(x) {
        return x.key === key;
      });

      if (!stored) {
        stored = {key:key, name:p.name};
        projects.push(stored);
      }

      stored.status = "completed";
      DB.saveProjects(projects);
      return {ok:true};
    },

    deleteProject: function(key) {
      if (!key) return {ok:false, error:"Escolha um projeto."};
      if (timer && timer.active && timer.project && timer.project.key === key) {
        return {ok:false, error:"Encerre o timer deste projeto antes de excluí-lo."};
      }
      var beforeProjects = projects.length;
      projects = projects.filter(function(x){ return x.key !== key; });
      var segIds = {};
      records.forEach(function(r){ if (r.project && r.project.key === key) segIds[r.id] = true; });
      var evs = fixedEvents().filter(function(ev){ return !(ev.segmentId && segIds[ev.segmentId]); });
      if (evs.length !== fixedEvents().length) saveFixedEvents(evs);
      var beforeRecords = records.length;
      records = records.filter(function(r){
        return !(r.project && r.project.key === key);
      });
      Object.keys(knownIds).forEach(function(id){
        if (!records.some(function(r){ return r.id === id; })) delete knownIds[id];
      });
      DB.saveProjects(projects);
      saveRecords();
      return {ok:true, removedProjects: beforeProjects - projects.length, removedRecords: beforeRecords - records.length};
    },

    costs: function() {
      return costs.slice();
    },

    addCost: function(name, value, period, category, dueDay) {
      name = String(name || "").trim();
      value = Number(value);
      if (!name || !(value > 0)) return {ok:false, error:"Informe nome e valor do custo."};
      var cost = { id: "cost:" + M.uuid(), name: name, value: value, period: period === "year" ? "year" : "month", category: String(category || "Outros").trim() || "Outros", dueDay: cleanDueDay(dueDay), months: {} };
      costs.push(cost);
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok:true, cost: cost};
    },

    updateCost: function(id, name, value, period, category, dueDay) {
      name = String(name || "").trim();
      value = Number(value);
      if (!name || !(value > 0)) return {ok:false, error:"Informe nome e valor do custo."};
      var cost = costs.find(function(c){ return c.id === id; });
      if (!cost) return {ok:false, error:"Custo não encontrado."};
      cost.name = name; cost.value = value;
      cost.period = period === "year" ? "year" : "month";
      cost.category = String(category || "Outros").trim() || "Outros";
      if (dueDay !== undefined) cost.dueDay = cleanDueDay(dueDay);
      if (!cost.months || typeof cost.months !== "object") cost.months = {};
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok:true, cost: cost};
    },

    deleteCost: function(id) {
      var before = costs.length;
      costs = costs.filter(function(c){ return c.id !== id; });
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok: costs.length < before};
    },

    setCostMonth: function(id, ym, status) {
      var cost = costs.find(function(c){ return c.id === id; });
      if (!cost) return {ok:false, error:"Custo não encontrado."};
      if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return {ok:false, error:"Mês inválido."};
      if (!cost.months || typeof cost.months !== "object") cost.months = {};
      if (status === "pago") {
        // Congela o equivalente mensal deste mês: editar o cadastro
        // depois não reescreve mês passado pago.
        cost.months[ym] = { status: "pago", value: costMonthlyValue(cost) };
      } else {
        cost.months[ym] = { status: "pendente" };
      }
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok:true, cost: cost};
    },
    costMonthState: costMonthState,

    /* Método 4D e Variáveis (0.3.2.18) */
    method4dPercents: method4dPercents,
    setMethod4dPercents: setMethod4dPercents,
    method4dLedger: method4dLedger,
    method4dBalances: method4dBalances,
    method4dSplits: method4dSplits,
    addWithdrawal: addWithdrawal,
    updateWithdrawal: updateWithdrawal,
    deleteWithdrawal: deleteWithdrawal,
    variableEntries: variableEntries,
    addVariable: addVariable,
    updateVariable: updateVariable,
    deleteVariable: deleteVariable,

    importRecords: function(list) {
      return addRecords(list);
    },

    exportData: function() {
      return { records: records.slice(), projects: projects.slice(), costs: costs.slice() };
    },

    importData: function(data) {
      data = data || {};
      var n = addRecords(data.records || []);
      (Array.isArray(data.projects) ? data.projects : []).forEach(function(p){
        if (p && p.key && p.name && !projects.some(function(x){ return x.key === p.key; })) projects.push(p);
      });
      (Array.isArray(data.costs) ? data.costs : []).forEach(function(c){
        if (!c || !c.id || !c.name) return;
        var existing = costs.find(function(x){ return x.id === c.id; });
        if (!existing) { costs.push(c); return; }
        // Mesmo custo: não duplica; só completa vencimento e meses que faltam.
        if (existing.dueDay == null && c.dueDay != null) existing.dueDay = cleanDueDay(c.dueDay);
        if (c.months && typeof c.months === "object") {
          if (!existing.months || typeof existing.months !== "object") existing.months = {};
          Object.keys(c.months).forEach(function(ym){
            if (!existing.months[ym]) existing.months[ym] = c.months[ym];
          });
        }
      });
      DB.saveProjects(projects);
      if (DB.saveCosts) DB.saveCosts(costs);
      return n;
    },

    records: function() {
      return records.slice();
    },

    meta: function(scope, key, field) {
      return M.getMeta(resolved(), scope, key, field);
    },

    setMeta: function(scope, key, field, value) {
      var rec = {
        v: M.SCHEMA, id: M.uuid(), type: "meta", at: new Date().toISOString(),
        device: "local-mac", user: "", tz: M.timeZone(),
        scope: scope, key: key, field: field, value: value
      };
      var n = addRecords([rec]);
      if (n) syncMethod4dFromRecords([rec]);
      return n;
    },

    askTone: askTone,
    pauseAt: function(timestamp) {
      if (timer && timer.activityType === "reuniao") return live(); // reunião nunca pausa sozinha
      if (!timer || !timer.active || timer.paused) return live();
      var end = Math.min(timestamp, Date.now());
      if (timer.phase === "work" && timer.currentStart && end > timer.currentStart) {
        var asid = addSegment(timer.currentStart, end, timer.project, timer.stage, timerExtra());
        if (asid) { timer.segmentIds = timer.segmentIds || []; timer.segmentIds.push(asid); }
      }
      timer.remainingMs = Math.max(0, duration() - (end - timer.phaseStart));
      stageAccumulate(end);
      timer.paused = true;
      timer.pausedAt = end;
      timer.currentStart = null;
      saveTimer();
      return live();
    },

    addIdle: function(project, start, end) {
      if (timer && timer.activityType === "reuniao") return 0; // reunião não gera tempo parado
      if (!project || !(end > start)) return 0;
      var rec = {
        v: M.SCHEMA, id: M.uuid(), type: "idle", at: new Date().toISOString(),
        device: "local-mac", user: "", tz: M.timeZone(),
        project: refProject(project), video: M.generalVideo(project),
        stage: timer ? timer.stage : "montagem", stageBy: "auto", where: "outside",
        clientKey: timer && timer.clientKey ? timer.clientKey : undefined,
        activityType: timer && timer.activityType ? timer.activityType : undefined,
        start: M.iso(start), end: M.iso(end)
      };
      if (M.validateRecord(rec).length) return 0;
      records.push(rec);
      knownIds[rec.id] = true;
      saveRecords();
      return 1;
    },

    /* --- Clientes fixos: cadastro em meta fixedClients, entregas/alterações
       em meta fixedClientEvents (ambos vão no backup JSON via records). --- */
    fixedClients: fixedClients,
    fixedEvents: fixedEvents,
    freelaClients: freelaClients,
    saveFreelaClients: saveFreelaClients,
    saveFixedClients: function(list) {
      var old = {};
      fixedClients().forEach(function(c){ old[c.id] = c.name; });
      (list || []).forEach(function(c){
        if (old[c.id] && old[c.id] !== c.name) {
          records.forEach(function(r){ if (r.project && r.project.key === "client:" + c.id) r.project.name = c.name; });
          if (timer && timer.project && timer.project.key === "client:" + c.id) { timer.project.name = c.name; saveTimer(); }
          saveRecords();
        }
      });
      return saveFixedClients(list);
    },
    saveFixedEvents: saveFixedEvents,
    addFixedEvent: function(ev) {
      ev = Object.assign({}, ev); ev.id = ev.id || ("ev:" + M.uuid());
      var list = fixedEvents(); list.push(ev); saveFixedEvents(list); return ev;
    },
    deleteFixedClient: function(id) {
      if (!id) return { ok:false, error:"Escolha um cliente fixo." };
      if (timer && timer.active && timer.clientKey === id) return { ok:false, error:"Encerre o timer deste cliente fixo antes de excluí-lo." };
      var list = fixedClients().filter(function(c){ return c.id !== id; });
      saveFixedClients(list);
      saveFixedEvents(fixedEvents().filter(function(ev){ return ev.clientKey !== id; }));
      var before = records.length;
      records = records.filter(function(r){
        return !(r.clientKey === id || (r.project && r.project.key === "client:" + id));
      });
      Object.keys(knownIds).forEach(function(rid){ if (!records.some(function(r){ return r.id === rid; })) delete knownIds[rid]; });
      projects.forEach(function(p){ if (p.clientKey === id) { delete p.clientKey; delete p.activityType; } });
      DB.saveProjects(projects);
      saveRecords();
      return { ok:true, removedRecords: before - records.length };
    },
    addManualActivity: function(client, activityType, start, end) {
      if (!client || !client.id || !(end > start)) return { ok:false, error:"Confira cliente, data e duração." };
      if (M.ACTIVITY_TYPES.indexOf(activityType) === -1) return { ok:false, error:"Tipo de atividade inválido." };
      var proj = { key: "client:" + client.id, name: client.name };
      var sid = addSegment(start, end, proj, ACTIVITY_STAGE[activityType], { clientKey: client.id, activityType: activityType });
      return sid ? { ok:true, segmentId: sid } : { ok:false, error:"Não deu para lançar a atividade." };
    },
    updateActivity: function(id, changes) {
      var rec = records.find(function(r){ return r.id === id && r.type === "segment"; });
      if (!rec) return { ok:false, error:"Atividade não encontrada." };
      var a = changes.start != null ? changes.start : Date.parse(rec.start);
      var b = changes.end != null ? changes.end : Date.parse(rec.end);
      if (!(b > a)) return { ok:false, error:"O fim precisa ser depois do início." };
      rec.start = M.iso(a); rec.end = M.iso(b);
      if (changes.activityType && M.ACTIVITY_TYPES.indexOf(changes.activityType) !== -1) {
        rec.activityType = changes.activityType; rec.stage = ACTIVITY_STAGE[changes.activityType];
      }
      if (M.validateRecord(rec).length) return { ok:false, error:"Atividade inválida." };
      saveRecords();
      return { ok:true };
    },
    deleteActivity: function(id) {
      var before = records.length;
      records = records.filter(function(r){ return r.id !== id; });
      if (records.length === before) return { ok:false, error:"Atividade não encontrada." };
      delete knownIds[id];
      saveFixedEvents(fixedEvents().filter(function(ev){ return ev.segmentId !== id; }));
      saveRecords();
      return { ok:true };
    },
    linkProjectClient: function(key, clientKey, activityType) {
      var p = projects.find(function(x){ return x.key === key; });
      if (!p) {
        var found = projectList().find(function(x){ return x.key === key; });
        if (!found) return { ok:false, error:"Projeto não encontrado." };
        p = { key: key, name: found.name, status: found.status || "active" };
        projects.push(p);
      }
      if (clientKey) { p.clientKey = clientKey; p.activityType = M.ACTIVITY_TYPES.indexOf(activityType) !== -1 ? activityType : "criacao"; }
      else { delete p.clientKey; delete p.activityType; }
      DB.saveProjects(projects);
      return { ok:true };
    }
  };
  // Processa os ciclos ao voltar do repouso do navegador/Mac; o som só pode tocar com a página aberta.
  w.addEventListener("focus",function(){live();});
})(window);
