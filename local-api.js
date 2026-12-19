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
  function addSegment(start, end, project, stage) {
    if (!project || !(end > start)) return;
    var rec = {
      v: M.SCHEMA, id: M.uuid(), type: "segment", at: new Date().toISOString(),
      device: "local-mac", user: "", tz: M.timeZone(),
      project: refProject(project), video: M.generalVideo(project), stage: stage || "montagem", stageBy: "manual",
      where: "outside", start: M.iso(start), end: M.iso(end)
    };
    if (!M.validateRecord(rec).length) { records.push(rec); knownIds[rec.id] = true; saveRecords(); }
  }
  function advance(shouldBeep) {
    if (!timer || !timer.active || timer.paused) return;
    var now = Date.now(), loops = 0, sounded = false;
    while (now >= timer.phaseStart + duration() && loops++ < 1000) {
      var edge = timer.phaseStart + duration();
      if (timer.phase === "work") {
        addSegment(timer.currentStart || timer.phaseStart, edge, timer.project, timer.stage);
        timer.phase = "break"; timer.currentStart = null;
      } else {
        timer.phase = "work"; timer.currentStart = edge;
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
      if (!p || !p.key) return;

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
  function start(project, stage) {
    if (!project || !project.name) return { ok:false, error:"Escolha ou crie um projeto." };

    var registered = projectList().find(function(p) {
      return p.key === project.key;
    });

    if (registered && registered.status === "completed") {
      return {ok:false, error:"Este projeto já foi concluído."};
    }

    if (timer && timer.active) return { ok:false, error:"Já existe um timer ativo." };
    var now = Date.now();
    timer = { active:true, paused:false, phase:"work", phaseStart:now, currentStart:now, remainingMs:45*60000, project:project, stage:stage || "montagem", createdAt:now };
    saveTimer(); primeAudio(); return {ok:true};
  }
  function pause() {
    if (!timer || !timer.active) return;
    var now = Date.now();
    if (!timer.paused) {
      advance(false);
      if (timer.phase === "work" && timer.currentStart && now > timer.currentStart) addSegment(timer.currentStart, now, timer.project, timer.stage);
      timer.remainingMs = Math.max(0, duration() - (now - timer.phaseStart));
      timer.paused = true; timer.pausedAt = now; timer.currentStart = null;
    } else {
      var elapsed = duration() - (timer.remainingMs == null ? duration() : timer.remainingMs);
      timer.phaseStart = now - elapsed; timer.paused = false; timer.currentStart = timer.phase === "work" ? now : null; delete timer.pausedAt;
    }
    saveTimer(); return live();
  }
  function stop() {
    if (!timer || !timer.active) return;
    var now = Date.now(); advance(false);
    if (timer.active && !timer.paused && timer.phase === "work" && timer.currentStart && now > timer.currentStart) addSegment(timer.currentStart, now, timer.project, timer.stage);
    timer.active = false; timer.paused = false; timer.currentStart = null; saveTimer(); return live();
  }
  function changeStage(stage) {
    if (!M.STAGE_BY_ID[stage]) return;
    if (timer && timer.active) {
      advance(false);
      var now = Date.now();
      if (!timer.paused && timer.phase === "work" && timer.currentStart && now > timer.currentStart) addSegment(timer.currentStart, now, timer.project, timer.stage);
      timer.stage = stage;
      if (!timer.paused && timer.phase === "work") timer.currentStart = now;
      saveTimer();
    }
  }
  function live() {
    advance(true);
    var resolvedState = resolved(), now = Date.now();
    var active = timer && timer.active, project = active ? timer.project : null;
    var phase = active ? timer.phase : "work";
    var remain = active ? (timer.paused ? timer.remainingMs : Math.max(0, duration() - (now - timer.phaseStart))) : 45*60000;
    var video = project ? M.generalVideo(project) : null;
    var all = M.summarize(resolvedState.segments, {});
    var ptotal = project ? (all.byProject[project.key] ? all.byProject[project.key].total : 0) : 0;
    var vtotal = project ? (all.byVideo[video.key] ? all.byVideo[video.key].total : 0) : 0;
    var runningMs = active && !timer.paused && phase === "work" ? Math.max(0, now - timer.currentStart) : 0;
    var openSegment = null;
    if (runningMs > 0 && project) openSegment = {
      v:M.SCHEMA, id:"live:"+project.key, type:"segment", at:new Date(now).toISOString(), device:"local-mac", user:"", tz:M.timeZone(),
      project:refProject(project), video:video, stage:timer.stage, stageBy:"manual", where:"outside", start:M.iso(timer.currentStart), end:M.iso(now)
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
      localTimer: {active:Boolean(active),paused:Boolean(active&&timer.paused),phase:phase,remainingMs:remain,project:project,stage:active?timer.stage:"montagem"}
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
      return result({saved:addRecords(incoming)});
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

    createProject: function(name, charged) {
      name = String(name || "").trim();
      if (!name) return null;

      var p = {
        key: "local:" + M.uuid(),
        name: name,
        status: "active"
      };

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

    addCost: function(name, value, period, category) {
      name = String(name || "").trim();
      value = Number(value);
      if (!name || !(value > 0)) return {ok:false, error:"Informe nome e valor do custo."};
      var cost = { id: "cost:" + M.uuid(), name: name, value: value, period: period === "year" ? "year" : "month", category: String(category || "Outros").trim() || "Outros" };
      costs.push(cost);
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok:true, cost: cost};
    },

    updateCost: function(id, name, value, period, category) {
      name = String(name || "").trim();
      value = Number(value);
      if (!name || !(value > 0)) return {ok:false, error:"Informe nome e valor do custo."};
      var cost = costs.find(function(c){ return c.id === id; });
      if (!cost) return {ok:false, error:"Custo não encontrado."};
      cost.name = name; cost.value = value;
      cost.period = period === "year" ? "year" : "month";
      cost.category = String(category || "Outros").trim() || "Outros";
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok:true, cost: cost};
    },

    deleteCost: function(id) {
      var before = costs.length;
      costs = costs.filter(function(c){ return c.id !== id; });
      if (DB.saveCosts) DB.saveCosts(costs);
      return {ok: costs.length < before};
    },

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
        if (c && c.id && c.name && !costs.some(function(x){ return x.id === c.id; })) costs.push(c);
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
      return addRecords([{
        v: M.SCHEMA, id: M.uuid(), type: "meta", at: new Date().toISOString(),
        device: "local-mac", user: "", tz: M.timeZone(),
        scope: scope, key: key, field: field, value: value
      }]);
    },

    pauseAt: function(timestamp) {
      if (!timer || !timer.active || timer.paused) return live();
      var end = Math.min(timestamp, Date.now());
      if (timer.phase === "work" && timer.currentStart && end > timer.currentStart) {
        addSegment(timer.currentStart, end, timer.project, timer.stage);
      }
      timer.remainingMs = Math.max(0, duration() - (end - timer.phaseStart));
      timer.paused = true;
      timer.pausedAt = end;
      timer.currentStart = null;
      saveTimer();
      return live();
    },

    addIdle: function(project, start, end) {
      if (!project || !(end > start)) return 0;
      var rec = {
        v: M.SCHEMA, id: M.uuid(), type: "idle", at: new Date().toISOString(),
        device: "local-mac", user: "", tz: M.timeZone(),
        project: refProject(project), video: M.generalVideo(project),
        stage: timer ? timer.stage : "montagem", stageBy: "auto", where: "outside",
        start: M.iso(start), end: M.iso(end)
      };
      if (M.validateRecord(rec).length) return 0;
      records.push(rec);
      knownIds[rec.id] = true;
      saveRecords();
      return 1;
    }
  };
  // Processa os ciclos ao voltar do repouso do navegador/Mac; o som só pode tocar com a página aberta.
  w.addEventListener("focus",function(){live();});
})(window);
