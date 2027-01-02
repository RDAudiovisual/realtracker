/* Time Tracker — página de análise.
 * Lê os registros do painel (GET /api/time/records), calcula tudo aqui com o TTModel e grava
 * correções e valores como novos registros (POST /api/time/records). As mesmas rotas vão existir
 * no servidor da Brainstorm, então esta página pode ir para a plataforma sem ser refeita.
 */
(function () {
  "use strict";

  var M = window.TTModel;
  var DAY = 86400000;
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var WEEK_SHORT = (window.RTI18N&&RTI18N.lang()==="en") ? ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"] : (window.RTI18N&&RTI18N.lang()==="es") ? ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"] : ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  var KEY_STORE = "tt.key";

  var S = {
    key: "",
    resolved: null,
    records: [],
    live: null,
    offline: false,
    unauthorized: false,
    period: "month",
    month: null, // mês escolhido no filtro e no calendário: { y, m }
    range: null, // datas escolhidas: { from: "AAAA-MM-DD", to: "AAAA-MM-DD" }
    sel: null,
    armed: null,
    ovAddValue: null, // projeto com o campo de valor aberto no aviso da Visão geral
    ovFocusPending: false,
    lastRender: 0,
  };

  /* --- chave e API ------------------------------------------------------------- */

  (function initKey() {
    var params = new URLSearchParams(location.search);
    var k = params.get("k");
    if (k) {
      S.key = k;
      try {
        localStorage.setItem(KEY_STORE, k);
      } catch (e) {}
      history.replaceState(null, "", location.pathname + location.hash);
    } else {
      try {
        S.key = localStorage.getItem(KEY_STORE) || "";
      } catch (e2) {}
    }
    try {
      var p = localStorage.getItem("tt.period");
      if (p) S.period = p;
      var mo = JSON.parse(localStorage.getItem("tt.month") || "null");
      if (mo && typeof mo.y === "number") S.month = mo;
      if (S.period === "lastMonth") {
        // nome antigo: vira "mês" apontando para o mês passado
        var lm0 = new Date();
        lm0.setDate(1);
        lm0.setMonth(lm0.getMonth() - 1);
        S.period = "month";
        S.month = { y: lm0.getFullYear(), m: lm0.getMonth() };
      }
      var rg = JSON.parse(localStorage.getItem("tt.range") || "null");
      if (rg && rg.from && rg.to) S.range = rg;
    } catch (e3) {}
  })();

  function api(path, opts) {
    opts = opts || {};
    var headers = { "X-TT-Key": S.key };
    if (opts.body) headers["Content-Type"] = "application/json";
    return fetch(path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    }).then(function (res) {
      if (res.status === 401) {
        S.unauthorized = true;
        throw new Error("chave");
      }
      if (!res.ok) throw new Error("erro " + res.status);
      S.offline = false;
      return res.json();
    }, function (err) {
      S.offline = true;
      throw err;
    });
  }

  function loadRecords() {
    return api("/api/time/records").then(function (data) {
      S.records = data.records || [];
      S.resolved = M.resolve(S.records);
    });
  }

  function loadLive() {
    return api("/api/time/live").then(function (live) {
      S.live = live;
      renderLive();
    });
  }

  // Grava e mostra que salvou (indicador em Configurações).
  function post(records, message, opts) {
    opts = opts || {};
    records.forEach(function (r) {
      r.id = r.id || M.uuid();
      r.at = new Date().toISOString();
    });
    setSave("saving");
    return api("/api/time/records", { method: "POST", body: { records: records } })
      .then(function (res) {
        if (!res.saved) throw new Error("nada gravado");
        return Promise.all([loadRecords(), loadLive()]);
      })
      .then(function () {
        setSave("saved");
        render(true);
        if (message) toast(message);
      })
      .catch(function () {
        setSave("error");
        toast("Não deu para salvar. Tente de novo.", true);
      });
  }

  /* --- salvo / desfazer --------------------------------------------------------- */

  var saveTimer = null;
  var saveState = "idle";
  var SAVE_MAP = {
    saving: ["Salvando…", "is-saving"],
    saved: ["Salvo agora", "is-saved"],
    idle: ["Tudo salvo", ""],
    error: ["Não salvou", "is-error"],
  };
  function setSave(state) {
    saveState = SAVE_MAP[state] ? state : "idle";
    var el = document.getElementById("save-state");
    clearTimeout(saveTimer);
    if (!el) return;
    var v = SAVE_MAP[saveState];
    el.textContent = v[0];
    el.className = "save-state " + v[1];
    if (state === "saved") {
      saveTimer = setTimeout(function () {
        setSave("idle");
      }, 4000);
    }
  }

  function lastChange() {
    var h = S.resolved && S.resolved.history;
    return h && h.length ? h[h.length - 1] : null;
  }

  // Volta a alteração mais recente (uma por vez, da mais nova para a mais antiga).
  function undo() {
    var last = lastChange();
    if (!last) {
      toast("Não há nada para desfazer.");
      return;
    }
    post([M.revertOf(last)], "Desfeito: " + M.describeChange(last));
  }


  function postMeta(scope, key, field, value, message) {
    return post([{ type: "meta", scope: scope, key: key, field: field, value: value }], message);
  }

  /* --- utilidades ------------------------------------------------------------- */

  function esc(t) {
    return String(t == null ? "" : t)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function attr(t) {
    return esc(t).replace(/'/g, "&#39;");
  }

  var toastTimer = null;
  // Aviso sem botão: desfazer é só pelo Cmd+Z (decisão do Ruan, 2026-12-31).
  function toast(text, bad) {
    var el = document.getElementById("toast");
    el.textContent = text;
    el.className = "toast" + (bad ? " is-bad" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.hidden = true;
    }, 3200);
  }

  function parseMoney(text) {
    var s = String(text || "").replace(/[R$\s]/g, "");
    if (!s) return null;
    if (s.indexOf(",") !== -1) s = s.replace(/\./g, "").replace(",", ".");
    var n = Number(s);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  }

  function moneyValue(v) {
    return v == null ? "" : String(v).replace(".", ",");
  }

  function hhmm(msValue) {
    var d = new Date(msValue);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }

  function parseHHMM(text, dayStart) {
    var m = String(text || "").trim().match(/^(\d{1,2})[:h.]?(\d{2})$/);
    if (!m) return NaN;
    var h = Number(m[1]);
    var min = Number(m[2]);
    if (h > 24 || min > 59) return NaN;
    var d = new Date(dayStart);
    d.setHours(h, min, 0, 0);
    return d.getTime();
  }

  var fmtLongDay = new Intl.DateTimeFormat(window.RTI18N?RTI18N.locale():"pt-BR", { weekday: "long", day: "numeric", month: "long" });
  var fmtShortDay = new Intl.DateTimeFormat(window.RTI18N?RTI18N.locale():"pt-BR", { day: "2-digit", month: "2-digit" });
  var fmtMonth = new Intl.DateTimeFormat(window.RTI18N?RTI18N.locale():"pt-BR", { month: "long", year: "numeric" });

  function cap(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function stageDot(id) {
    var s = M.STAGE_BY_ID[id];
    return '<i class="sdot" style="background:' + (s ? s.color : "#7c878d") + '"></i>';
  }

  function stack(byStage, thin) {
    var total = 0;
    M.STAGES.forEach(function (s) {
      total += byStage[s.id] || 0;
    });
    var html = '<div class="stack' + (thin ? " thin" : "") + '">';
    if (total > 0) {
      M.STAGES.forEach(function (s) {
        var v = byStage[s.id] || 0;
        if (v > 0) html += '<span title="' + attr(s.label + " · " + M.fmtHM(v)) + '" style="width:' + ((v / total) * 100).toFixed(2) + "%;background:" + s.color + '"></span>';
      });
    }
    return html + "</div>";
  }

  function legend(byStage) {
    var html = '<div class="legend">';
    M.STAGES.forEach(function (s) {
      var v = byStage[s.id] || 0;
      if (v >= 30) html += '<span><i style="background:' + s.color + '"></i>' + esc(s.label) + " " + M.fmtHM(v) + "</span>";
    });
    return html + "</div>";
  }

  /* --- dados (registros + o que está contando agora) ----------------------------- */

  function data() {
    var res = S.resolved;
    if (!res) return null;
    var segments = res.segments.slice();
    var idles = res.idles.slice();
    var live = S.live;
    if (live && live.openSegment) {
      var o = JSON.parse(JSON.stringify(live.openSegment));
      o.s0 = M.ms(o.start);
      // Se o painel parou de responder há mais de 1 min, o trecho termina na última notícia dele.
      o.s1 = Date.now() - live.at > 60000 ? live.at : Date.now();
      o.live = true;
      if (o.s1 > o.s0) segments.push(o);
    }
    if (live && live.idleSegment) {
      var i = JSON.parse(JSON.stringify(live.idleSegment));
      i.s0 = M.ms(i.start);
      i.s1 = Date.now();
      i.live = true;
      if (i.s1 > i.s0) idles.push(i);
    }
    var projects = JSON.parse(JSON.stringify(res.projects));
    var videos = JSON.parse(JSON.stringify(res.videos));
    if (live && live.context) {
      var pc = live.context.project;
      var vc = live.context.video;
      if (pc && pc.key && !projects[pc.key]) projects[pc.key] = { key: pc.key, name: pc.name, last: Date.now() };
      if (vc && vc.key && !videos[vc.key]) videos[vc.key] = { key: vc.key, name: vc.name, project: pc ? pc.key : "", last: Date.now() };
    }
    return { segments: segments, idles: idles, meta: res.meta, projects: projects, videos: videos, state: res };
  }

  function settings() {
    return M.settings(S.resolved || { meta: {} }, "me");
  }

  function monthlyCosts() {
    var costs = window.TTLocal && window.TTLocal.costs ? window.TTLocal.costs() : [];
    return costs.reduce(function(acc,c){
      return acc + (c.period === "year" ? Number(c.value)/12 : Number(c.value));
    }, 0);
  }

  function hoursMonth() {
    var h = Number(settings().hoursMonth);
    return isFinite(h) && h > 0 ? h : 160;
  }

  // Valor da hora não é digitado: sai dos custos operacionais divididos
  // pelas horas trabalhadas no mês. Sem custos, não há valor da hora.
  function metaSetting(field) { var v = Number(settings()[field]); return isFinite(v) && v > 0 ? v : 0; }
  function equipmentItems() { try { return JSON.parse(settings().equipment || "[]"); } catch(e) { return []; } }
  function depreciationTotal() {
    var items = equipmentItems();
    if (items.length) return items.reduce(function(acc,it){ return acc + (Number(it[1])>0 && Number(it[2])>0 ? Number(it[1])/Number(it[2]) : 0); },0);
    return metaSetting("depreciation");
  }
  function monthlyTotal() { return monthlyCosts() + metaSetting("proLabore") + depreciationTotal(); }
  function computedRate() {
    var total = monthlyTotal();
    if (!(total > 0)) return null;
    return total / hoursMonth();
  }
  function priceLevels() {
    var piso = computedRate(); if (piso == null) return null;
    return { piso: piso, saudavel: piso * 1.3, ideal: piso * 1.5 };
  }

  function goalValue() {
    var g = Number(settings().goal);
    return isFinite(g) && g > 0 ? g : null;
  }

  function projectName(d, key) {
    if (d.projects[key]) return d.projects[key].name;
    var local = window.TTLocal ? window.TTLocal.projects().find(function(p){ return p.key === key; }) : null;
    return local ? local.name : "Projeto";
  }

  function videoName(d, key) {
    if (M.isGeneralVideo(key)) return "Geral do projeto";
    return d.videos[key] ? d.videos[key].name : "Sequência";
  }

  /* --- topo: o que o painel está fazendo agora ---------------------------------- */

  var LIVE_TEXT = {
    running: "Contando",
    paused: "Pausado",
    away: "Fora do Premiere",
    idle: "Parado",
    noproject: "Sem projeto aberto",
    ignored: "Sequência que não conta",
    off: "Painel sem login",
  };

  function renderLive() {
    // O topo do timer tem um dono só: local-app.js. Aqui só o ponto de status,
    // para o texto não alternar entre duas fontes e piscar.
    var live = S.live;
    if (!live) return;
    var running = live.status === "running";
    document.getElementById("live-dot").className = "dot" + (running ? " is-running" : live.status === "paused" ? " is-warn" : "");
  }

  document.getElementById("live-pause").addEventListener("click", function () {
    api("/api/time/action", { method: "POST", body: { action: "pause" } })
      .then(function (live) {
        S.live = live;
        renderLive();
      })
      .catch(function () {
        toast("O painel não respondeu.", true);
      });
  });

  /* --- rotas ------------------------------------------------------------------- */

  function route() {
    var h = location.hash.replace(/^#/, "") || "/";
    var q = {};
    var qi = h.indexOf("?");
    if (qi !== -1) {
      new URLSearchParams(h.slice(qi + 1)).forEach(function (v, k) {
        q[k] = v;
      });
      h = h.slice(0, qi);
    }
    var parts = h.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[0] === "projetos") return { name: "projects", q: q };
    if (parts[0] === "custos") return { name: "costs", q: q };
    if (parts[0] === "variaveis") return { name: "variables", q: q };
    if (parts[0] === "equipamentos") return { name: "equipment", q: q };
    if (parts[0] === "orcamento") return { name: "quote", q: q };
    if (parts[0] === "servicos") return { name: "services", q: q };
    if (parts[0] === "resumo") return { name: "summary", q: q };
    if (parts[0] === "planos") return { name: "plans", q: q };
    if (parts[0] === "clientes-fixos") return { name: "fixedClients", q: q };
    if (parts[0] === "freelas") return { name: "freelas", q: q };
    if (parts[0] === "demandas") return { name: "demands", q: q };
    if (parts[0] === "cliente-fixo" && parts[1]) return { name: "fixedClient", key: parts[1], q: q };
    if (parts[0] === "projeto" && parts[1]) return { name: "project", key: parts[1], q: q };
    if (parts[0] === "dia") return { name: "day", day: parts[1] || M.dayKey(Date.now()), q: q };
    if (parts[0] === "opcoes") return { name: "options", q: q };
    return { name: "overview", q: q };
  }

  function go(hash) {
    if (location.hash === hash) render(true);
    else location.hash = hash;
  }

  window.addEventListener("hashchange", function () {
    S.sel = null;
    S.armed = null;
    render(true);
    window.scrollTo(0, 0);
  });

  /* --- visão geral --------------------------------------------------------------- */

  function currentMonth() {
    if (!S.month) {
      var n = new Date();
      S.month = { y: n.getFullYear(), m: n.getMonth() };
    }
    return S.month;
  }

  function isThisMonth(mm) {
    var n = new Date();
    return mm.y === n.getFullYear() && mm.m === n.getMonth();
  }

  function shiftMonth(mm, delta) {
    var d = new Date(mm.y, mm.m + delta, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  }

  var fmtMonthName = new Intl.DateTimeFormat(window.RTI18N?RTI18N.locale():"pt-BR", { month: "long" });

  // "neste mês", "no mês passado", "em outubro", "em outubro de 2025"
  function monthLabel(mm) {
    if (isThisMonth(mm)) return "neste mês";
    var prev = shiftMonth({ y: new Date().getFullYear(), m: new Date().getMonth() }, -1);
    if (mm.y === prev.y && mm.m === prev.m) return "no mês passado";
    var name = fmtMonthName.format(new Date(mm.y, mm.m, 1));
    return "em " + name + (mm.y !== new Date().getFullYear() ? " de " + mm.y : "");
  }

  function saveMonth() {
    try {
      localStorage.setItem("tt.month", JSON.stringify(S.month));
      localStorage.setItem("tt.period", S.period);
    } catch (e) {}
  }

  // Período escolhido: { from, to (exclusivo), days, label (para frases: "neste mês"...) }.
  function periodRange(p, d) {
    var now = new Date();
    var today = M.startOfDay(now.getTime());
    var from = null;
    var to = null;
    var label = "desde o início";
    if (p === "7d") {
      var x = new Date(today);
      x.setDate(x.getDate() - 6);
      from = x.getTime();
      label = "nos últimos 7 dias";
    } else if (p === "month") {
      var mm = currentMonth();
      from = new Date(mm.y, mm.m, 1).getTime();
      to = new Date(mm.y, mm.m + 1, 1).getTime();
      label = monthLabel(mm);
    } else if (p === "year") {
      from = new Date(now.getFullYear(), 0, 1).getTime();
      label = "neste ano";
    } else if (p === "custom" && S.range && S.range.from && S.range.to) {
      var a = M.dayFromKey(S.range.from);
      var b = M.dayFromKey(S.range.to);
      if (b < a) {
        var t = a;
        a = b;
        b = t;
      }
      from = a;
      to = M.nextDay(b);
      label = (window.RTI18N&&RTI18N.lang()==="en" ? "from " : window.RTI18N&&RTI18N.lang()==="es" ? "del " : "de ") + fmtShortDay.format(new Date(a)) + (window.RTI18N&&RTI18N.lang()==="en" ? " to " : window.RTI18N&&RTI18N.lang()==="es" ? " al " : " a ") + fmtShortDay.format(new Date(b));
    }
    var start = from != null ? from : d.segments.length ? M.startOfDay(d.segments[0].s0) : today;
    var lastDay = to != null ? Math.min(to - 1, today) : today;
    var days = Math.round((M.startOfDay(lastDay) - start) / DAY) + 1;
    return { from: from, to: to, days: Math.max(1, days), label: label };
  }

  // Filtro compacto: 7 dias · ‹ mês › · Ano · Tudo · datas
  function periodFilter() {
    var mm = currentMonth();
    var on = function (p) {
      return S.period === p ? " is-on" : "";
    };
    var name = cap(fmtMonthName.format(new Date(mm.y, mm.m, 1))) + (mm.y !== new Date().getFullYear() ? " " + mm.y : "");
    return (
      '<div class="seg" role="group">' +
      '<button type="button" data-action="period" data-value="7d" class="' + on("7d") + '">7 dias</button>' +
      '<span class="seg-month' + on("month") + '">' +
      '<button type="button" class="seg-arrow" data-action="month-step" data-step="-1" aria-label="Mês anterior">‹</button>' +
      '<button type="button" data-action="period" data-value="month" class="seg-month-name">' + esc(name) + "</button>" +
      '<button type="button" class="seg-arrow" data-action="month-step" data-step="1" aria-label="Próximo mês"' + (isThisMonth(mm) ? " disabled" : "") + ">›</button></span>" +
      '<button type="button" data-action="period" data-value="year" class="' + on("year") + '">Ano</button>' +
      '<button type="button" data-action="period" data-value="all" class="' + on("all") + '">Tudo</button>' +
      '<span class="seg-range">' +
      '<button type="button" data-action="range-toggle" class="seg-icon' + on("custom") + '" title="Escolher datas" aria-label="Escolher datas" aria-expanded="' + Boolean(S.rangeOpen) + '">' +
      '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/></svg></button>' +
      rangePopover() +
      "</span></div>"
    );
  }

  // Balão flutuante com as datas: fica por cima da página (não empurra nada) e fecha ao clicar fora.
  function rangePopover() {
    if (!S.rangeOpen) return "";
    var today = M.dayKey(Date.now());
    var rg = S.range || {};
    return (
      '<span class="range-pop" role="dialog" aria-label="Escolher datas">' +
      '<label>De<input type="date" class="input input-sm" data-action="range" data-field="from" value="' + attr(rg.from || "") + '" max="' + today + '"></label>' +
      '<label>Até<input type="date" class="input input-sm" data-action="range" data-field="to" value="' + attr(rg.to || "") + '" max="' + today + '"></label>' +
      '<button type="button" class="btn btn-sm btn-primary" data-action="range-close">Pronto</button>' +
      "</span>"
    );
  }


  /* Tempo por etapa (0.3.2.15): soma os segmentos já guardados com stage,
     incluindo etapas legadas fora da lista atual. Sem entidade nova. */
  function stageLabel(id) {
    if (M.STAGE_BY_ID[id]) return M.STAGE_BY_ID[id].label;
    var t = String(id || "").replace(/[-_]+/g, " ").trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Etapa";
  }
  function stageBreakdown(d, projectKey) {
    var byStage = {}, total = 0;
    d.segments.forEach(function (seg) {
      if (!seg.project || seg.project.key !== projectKey) return;
      var sec = Math.max(0, (seg.s1 - seg.s0) / 1000);
      if (!(sec > 0)) return;
      var id = seg.stage || "montagem";
      byStage[id] = (byStage[id] || 0) + sec;
      total += sec;
    });
    var order = M.STAGES.map(function (st) { return st.id; });
    var ids = Object.keys(byStage).sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a < b ? -1 : 1;
    });
    return { total: total, rows: ids.map(function (id) {
      return { id: id, label: stageLabel(id), seconds: byStage[id],
        color: M.STAGE_BY_ID[id] ? M.STAGE_BY_ID[id].color : "#7C878D" };
    }) };
  }
  function stageBreakdownHtml(bd, currentStageId) {
    if (!bd.rows.length) return '<p class="muted small">Nenhum tempo registrado ainda neste projeto.</p>';
    return bd.rows.map(function (r) {
      var pct = bd.total > 0 ? Math.max(1, Math.round(r.seconds / bd.total * 100)) : 0;
      return '<div class="rt-stage-row"><span class="rt-stage-name">' + esc(r.label) +
        (r.id === currentStageId ? ' <span class="pill is-live">agora</span>' : "") + '</span>' +
        '<span class="rt-stage-bar"><i style="width:' + pct + '%;background:' + r.color + '"></i></span>' +
        '<span class="rt-stage-time">' + M.fmtHM(r.seconds) + "</span></div>";
    }).join("");
  }
  /* Cartão do cronômetro na Visão geral: SÓ com projeto sendo calculado
     (timer rodando ou pausado). O resto da Visão geral não muda. */
  function stageTimerCard(d) {
    var live = window.TTLocal ? window.TTLocal.live() : S.live;
    var t = live && live.localTimer;
    if (!t || !t.active || !t.project) return "";
    var bd = stageBreakdown(d, t.project.key);
    var stageName = t.clientKey && t.activityType
      ? (ACTIVITY_LABEL[t.activityType] || stageLabel(t.stage))
      : stageLabel(t.stage);
    var status = t.paused ? "Pausado" : t.phase === "break" ? "Pausa do ciclo" : "Rodando";
    var elapsedSec = Math.floor((Number(t.stageElapsedMs) || 0) / 1000);
    return '<div class="card rt-stage-card" id="rt-stage-card">' +
      '<div class="rt-stage-head"><div class="rt-stage-title"><span class="rt-stage-kicker">Projeto sendo calculado</span>' +
      '<strong>' + esc(t.project.name) + '</strong></div>' +
      '<span class="pill ' + (t.paused ? "" : "is-live") + '">' + status + "</span></div>" +
      '<div class="rt-stage-grid">' +
      '<div class="rt-stage-cell"><span class="rt-stage-kicker">Etapa atual</span><span class="rt-stage-value">' + esc(stageName) + "</span></div>" +
      '<div class="rt-stage-cell"><span class="rt-stage-kicker">Cronômetro da etapa</span>' +
      '<span class="rt-stage-clock" id="rt-stage-clock" data-elapsed-ms="' + (Number(t.stageElapsedMs) || 0) + '">' + M.fmtClock(elapsedSec) + "</span></div>" +
      '<div class="rt-stage-cell rt-stage-cell-right"><span class="rt-stage-kicker">Total do projeto</span>' +
      '<span class="rt-stage-total" id="rt-stage-total" data-total-seconds="' + bd.total + '" data-elapsed-ms="' + (Number(t.stageElapsedMs) || 0) + '">' + M.fmtHM(bd.total) + "</span></div>" +
      "</div>" +
      '<div class="rt-stage-breakdown"><span class="rt-stage-kicker">Tempo por etapa</span>' +
      stageBreakdownHtml(bd, t.stage) + "</div></div>";
  }
  function viewOverview() {
    var d = data();
    if (S.period === "custom" && !(S.range && S.range.from && S.range.to)) {
      // Primeira vez: sugere o mês atual até hoje.
      var n = new Date();
      S.range = { from: M.dayKey(new Date(n.getFullYear(), n.getMonth(), 1).getTime()), to: M.dayKey(n.getTime()) };
    }
    var r = periodRange(S.period, d);
    var sum = M.summarize(d.segments, { from: r.from, to: r.to });
    var st = d.state;

    // Título da tela é a pergunta que ela responde primeiro: quanto a hora
    // saiu no período escolhido (mês pelo nome; os outros períodos pelo nome deles).
    var title;
    if (S.period === "month") {
      var mmT = currentMonth();
      var monthName = fmtMonthName.format(new Date(mmT.y, mmT.m, 1));
      if (mmT.y !== new Date().getFullYear())
        monthName += (window.RTI18N && RTI18N.lang() === "en" ? " " : " de ") + mmT.y;
      title = ovT("ovHourMonth", { month: monthName });
    } else if (S.period === "7d") title = ovT("ovHour7d");
    else if (S.period === "year") title = ovT("ovHourYear");
    else if (S.period === "custom" && S.range && S.range.from && S.range.to)
      title = ovT("ovHourCustom", {
        from: fmtShortDay.format(new Date(M.dayFromKey(S.range.from))),
        to: fmtShortDay.format(new Date(M.dayFromKey(S.range.to))),
      });
    else title = ovT("ovHourAll");
    var head =
      '<div class="head"><h1>' + esc(title) + '</h1><span class="spacer"></span>' + periodFilter() + "</div>";

    var daysWorked = Object.keys(sum.byDay).filter(function (k) {
      return sum.byDay[k] >= 60;
    }).length;
    var projectKeys = Object.keys(sum.byProject).filter(function (k) {
      return sum.byProject[k].total >= 60 && k.indexOf("client:") !== 0;
    });

    var allSum = M.summarize(d.segments, {});

    // Cards: só fatos objetivos. O dinheiro tem uma seção própria, explicada (moneySection).
    var kpis =
      '<div class="grid kpis">' +
      kpi("Tempo total", M.fmtHM(sum.total)) +
      kpi("Dias trabalhados", daysWorked + " <small>de " + r.days + "</small>") +
      kpi("Média por dia", daysWorked ? M.fmtHM(sum.total / daysWorked) : "—", "nos dias em que trabalhou") +
      kpi("Projetos", String(projectKeys.length)) +
      "</div>";

    // Esqueleto fixo: com ou sem tempo no período, os mesmos blocos no mesmo lugar (o vazio fica dentro deles).
    var empty = sum.total < 60;
    var emptyText = d.segments.length ? "Nenhum tempo " + r.label : "Seu tempo aparece aqui quando você trabalhar com o app aberto";

    // Dias da semana
    var maxW = 0;
    WEEK_ORDER.forEach(function (w) {
      maxW = Math.max(maxW, sum.byWeekday[w]);
    });
    var week =
      '<div class="weekbars">' +
      WEEK_ORDER.map(function (w) {
        var v = sum.byWeekday[w];
        var top = v > 0 && v === maxW;
        return (
          '<div class="wb' + (top ? " is-top" : "") + '"><span class="wb-val">' + (v >= 60 ? M.fmtHM(v).replace(" 00m", "h").replace("h 0", "h ") : "—") +
          '</span><span class="wb-bar" style="height:' + (maxW ? Math.max(3, (v / maxW) * 110) : 3) + 'px"></span><span class="wb-day">' + WEEK_SHORT[w] + "</span></div>"
        );
      }).join("") +
      "</div>";

    var cards =
      '<div class="grid two"><div class="card"><h2>Dias da semana em que você mais trabalha</h2>' +
      week +
      '</div><div class="card">' +
      calendar(d, r) +
      "</div></div>";

    var stages =
      '<div class="card"><h2>Onde vai o seu tempo</h2>' + stack(sum.byStage) +
      (empty ? '<div class="legend"><span class="muted">' + esc(emptyText) + "</span></div>" : legend(sum.byStage)) + "</div>";

    // Projetos
    var rows = projectKeys
      .sort(function (a, b) {
        return sum.byProject[b].last - sum.byProject[a].last;
      })
      .map(function (pk) {
        var bp = sum.byProject[pk];
        // "Sua hora" usa o tempo do projeto inteiro (o valor cobrado paga o projeto todo).
        var pm = M.projectMoney(st, pk, allSum.byProject[pk] ? allSum.byProject[pk].total : bp.total);
        var hourCls = pm.perHour == null || !pm.goal ? "" : pm.status.within ? "is-ok" : "is-bad";
        var status = M.getMeta(st, "project", pk, "status");
        var isLive = S.live && S.live.status === "running" && S.live.context && S.live.context.project.key === pk;
        return (
          '<tr class="is-link" data-action="go" data-href="#/projeto/' + attr(encodeURIComponent(pk)) + '"><td class="name">' + esc(projectName(d, pk)) +
          (isLive ? ' <span class="pill is-live">agora</span>' : status === "entregue" ? ' <span class="pill">Entregue</span>' : "") +
          (isNonBillable(st, pk) && pm.charged == null ? ' <span class="pill">' + esc(ovT("ovNonBillableLabel")) + "</span>" : "") +
          '</td><td class="muted">' + fmtShortDay.format(new Date(bp.last)) + '</td><td class="strip-cell">' + stack(bp.byStage, true) +
          '</td><td class="num">' + M.fmtHM(bp.total) + '</td><td class="num muted">' + (pm.charged != null ? M.fmtMoney(pm.charged) : "—") +
          '</td><td class="num ' + hourCls + '">' + (pm.perHour != null ? M.fmtMoney(pm.perHour) + "/h" : "—") + "</td></tr>"
        );
      })
      .join("");
    var projects =
      '<div class="card"><h2>Projetos</h2><table class="table"><thead><tr><th>Projeto</th><th>Último dia</th><th>Etapas</th><th class="num">Tempo</th><th class="num">Cobrado</th><th class="num">Sua hora</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" class="muted table-empty">' + esc(emptyText) + "</td></tr>") +
      "</tbody></table></div>";

    // A hora no topo (0.3.2.19): cronômetro da etapa quando há projeto sendo
    // calculado, depois o valor da hora com a decomposição e o aviso de
    // projeto sem valor cobrado. KPIs, semana/calendário, etapas e projetos
    // continuam os mesmos, na mesma ordem de antes.
    return head + stageTimerCard(d) + moneySection(d, st, sum, allSum, projectKeys, r, empty ? emptyText : null) + kpis + cards + stages + projects;
  }

  // Textos da Visão geral nova nascem por chave (PT/EN/ES completos, sem
  // depender do dicionário de texto estático). Sem RTI18N, cai no PT da chave.
  var OV_PT = {
    ovHourMonth: "Sua hora em {month}", ovHour7d: "Sua hora nos últimos 7 dias",
    ovHourYear: "Sua hora neste ano", ovHourAll: "Sua hora desde o início",
    ovHourCustom: "Sua hora de {from} a {to}",
    ovChargedIn: "{money} cobrados em {time} de projetos com valor",
    ovNoValued: "Nenhum projeto com valor cobrado neste período.",
    ovYou: "Você: {money}/h", ovYourValue: "Seu valor: {money}/h", ovGoal: "Objetivo: {money}/h",
    ovExplain: "Seu valor é o custo da tua hora. Abaixo dele, o projeto paga menos do que você custa.",
    ovDecompMonth: "Para onde foram as {time} do mês",
    ovDecompPeriod: "Para onde foram as {time} do período",
    ovDecompWith: "{time} com valor cobrado (entram na conta da hora)",
    ovDecompWithout: "{time} sem valor cobrado (fora da conta)",
    ovDecompRest: "{time} de outros registros",
    ovRestFixed: "{time} de cliente fixo",
    ovRestNonBillable: "{time} não cobrável",
    ovRestSmall: "{time} de registros menores que 1min ou sem projeto",
    ovIdleNote: "Tempo parado no período: {time}. Não entra no tempo total acima.",
    ovAlertTitle: "{time} sem valor cobrado",
    ovAlertSub: "Fora da conta da sua hora até você adicionar o valor ou marcar como não cobrável.",
    ovAddValue: "Adicionar valor", ovNotBillable: "Não é cobrável",
    ovSaveValue: "Salvar valor", ovCancel: "Cancelar",
    ovValuePlaceholder: "Valor em R$", ovValueAria: "Valor cobrado",
    ovBillableAgain: "Voltar a cobrar", ovNonBillableLabel: "Não cobrável",
    ovToastValueSaved: "Valor salvo",
    ovToastNonBillable: "Marcado como não cobrável",
    ovToastBillableAgain: "Voltou a ser cobrável",
    ovToastBadValue: "Informe um valor maior que zero.",
  };
  function ovT(key, vars) {
    if (window.RTI18N && RTI18N.t(key, vars) !== key) return RTI18N.t(key, vars);
    var s = OV_PT[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(String(vars[k])); });
    return s;
  }

  // "Não é cobrável" é marcação do projeto (meta project|<key>|nonBillable):
  // persiste, vai no backup pelos records e o Cmd+Z desfaz, como o valor cobrado.
  function isNonBillable(st, pk) {
    var v = M.getMeta(st, "project", pk, "nonBillable");
    return v === "1" || v === true;
  }

  // Valor da hora no topo (0.3.2.19, ilustração aprovada em 2027-01-01):
  // número grande, régua com três marcadores (você / seu valor / objetivo),
  // diferença pro objetivo, explicação do "seu valor" embaixo da régua,
  // decomposição do tempo do período fechando com o tempo total e, logo
  // abaixo do cartão, o aviso acionável de projeto sem valor cobrado.
  // "Seu valor" é o custo da hora calculado em Custos (computedRate).
  // O tempo usado é o do período; o valor cobrado entra proporcional às
  // horas do projeto no período (o valor paga o projeto inteiro).
  function moneySection(d, st, sum, allSum, projectKeys, r, emptyText) {
    var rate = computedRate();
    var goal = goalValue();
    var linkedKeys = {};
    (window.TTLocal ? window.TTLocal.projects() : []).forEach(function (pp) { if (pp.clientKey) linkedKeys[pp.key] = true; });

    // Decomposição: cada segundo do período cai em uma parte só, e as três
    // somam o tempo total. "Outros registros" é o que o modelo realmente
    // guarda fora da conta: cliente fixo (mensalidade, não valor cobrado),
    // projeto marcado não cobrável e registro menor que 1min ou sem projeto.
    // Tempo parado (idle) não entra no tempo total: aparece à parte, nomeado.
    var withValue = [];
    var missing = [];
    var nonBillableList = [];
    var secWith = 0, secMissing = 0, secFixed = 0, secNonBillable = 0, secSmall = 0;
    Object.keys(sum.byProject).forEach(function (pk) {
      var inPeriod = sum.byProject[pk].total;
      if (!(inPeriod > 0)) return;
      if (pk.indexOf("client:") === 0 || linkedKeys[pk]) { secFixed += inPeriod; return; }
      var c = pk ? M.chargedOf(st, pk) : null;
      if (pk && c != null && inPeriod >= 60) {
        var total = allSum.byProject[pk] ? allSum.byProject[pk].total : inPeriod;
        withValue.push({ pk: pk, charged: total > 0 ? (c * inPeriod) / total : c, seconds: inPeriod });
        secWith += inPeriod;
      } else if (pk && c == null && !isNonBillable(st, pk) && inPeriod >= 60) {
        missing.push({ pk: pk, seconds: inPeriod });
        secMissing += inPeriod;
      } else if (pk && c == null && isNonBillable(st, pk) && inPeriod >= 60) {
        nonBillableList.push({ pk: pk, seconds: inPeriod });
        secNonBillable += inPeriod;
      } else {
        secSmall += inPeriod;
      }
    });
    missing.sort(function (a, b) { return b.seconds - a.seconds; });
    nonBillableList.sort(function (a, b) { return b.seconds - a.seconds; });
    var secRest = secFixed + secNonBillable + secSmall;

    var charged = 0;
    withValue.forEach(function (p) { charged += p.charged; });
    var real = withValue.length && secWith > 0 ? charged / (secWith / 3600) : null;
    var tone = real == null || !goal ? "" : real >= goal ? "is-ok" : "is-bad";

    var html = '<div class="card accent ov-hour-card">';

    // Lado esquerdo: o número e a diferença pro objetivo.
    var left = '<div class="hour-big">';
    if (real != null) {
      left += '<div class="hour-num ' + tone + '">' + M.fmtMoney(real) + "<small>/h</small></div>";
      left += '<div class="hour-sub">' + esc(ovT("ovChargedIn", { money: M.fmtMoney(charged), time: M.fmtHM(secWith) })) + "</div>";
      if (goal) {
        var diff = Math.abs(real - goal);
        left +=
          '<span class="hour-badge ' + tone + '">' + (real >= goal ? "▲ " + M.fmtMoney(diff) + " acima do objetivo" : "▼ " + M.fmtMoney(diff) + " abaixo do objetivo") + "</span>";
      } else {
        left += '<span class="hour-badge is-ghost">&nbsp;</span>';
      }
    } else {
      left += '<div class="hour-num muted">R$ —<small>/h</small></div><div class="hour-sub">' +
        esc(emptyText || ovT("ovNoValued")) + "</div>";
      left += '<span class="hour-badge is-ghost">&nbsp;</span>';
    }
    left += "</div>";

    // Lado direito: a régua com os três marcadores e a explicação embaixo.
    var values = [];
    if (real != null) values.push(real);
    if (goal) values.push(goal);
    if (rate != null) values.push(rate);
    var right = "";
    if (values.length) {
      var top = Math.max.apply(null, values) * 1.18;
      var step = top > 400 ? 100 : 50;
      var max = Math.max(step, Math.ceil(top / step) * step);
      var posNum = function (v) { return Math.max(0, Math.min(100, (v / max) * 100)); };
      var pos = function (v) { return posNum(v).toFixed(2) + "%"; };
      var markers = [];
      if (real != null) markers.push({ id: "you", value: real, label: ovT("ovYou", { money: M.fmtMoney(real) }) });
      if (rate != null) markers.push({ id: "rate", value: rate, label: ovT("ovYourValue", { money: M.fmtMoney(rate) }) });
      if (goal) markers.push({ id: "goal", value: goal, label: ovT("ovGoal", { money: M.fmtMoney(goal) }) });
      var track = '<div class="ruler-track">';
      if (real != null) track += '<span class="ruler-fill" style="width:' + pos(real) + '"></span>';
      markers.forEach(function (mk) {
        track += '<span class="ruler-tick is-' + mk.id + '" data-marker="' + mk.id + '" style="left:' + pos(mk.value) + '"></span>';
      });
      track += "</div>";
      // Rótulos embaixo da régua, na posição do marcador; se dois ficarem
      // perto demais, o da direita desce uma linha em vez de cavalgar.
      var sorted = markers.slice().sort(function (a, b) { return a.value - b.value; });
      var rowOf = {}, lastRow0 = -100, rows = 1;
      sorted.forEach(function (mk) {
        var p = posNum(mk.value);
        if (p - lastRow0 < 16) { rowOf[mk.id] = 1; rows = 2; }
        else { rowOf[mk.id] = 0; lastRow0 = p; }
      });
      var labels = '<div class="ruler-labels" style="height:' + rows * 20 + 'px">' +
        markers.map(function (mk) {
          var lp = Math.max(8, Math.min(92, posNum(mk.value)));
          return '<span class="ruler-label is-' + mk.id + '" data-marker-label="' + mk.id +
            '" style="left:' + lp.toFixed(2) + "%;top:" + rowOf[mk.id] * 20 + 'px">' + esc(mk.label) + "</span>";
        }).join("") + "</div>";
      right = '<div class="ruler"><div class="ruler-body">' + track + labels + "</div></div>";
    } else {
      right = '<div class="ruler ruler-empty">Preencha seus custos e defina seu objetivo em <a href="#/opcoes">Custos</a></div>';
    }
    right += '<p class="hour-explain">' + esc(ovT("ovExplain")) + "</p>";

    html += '<div class="hour">' + left + '<div class="ov-ruler-col">' + right + "</div></div>";

    // Decomposição do tempo do período, fechando com o tempo total.
    if (sum.total >= 60) {
      var pct = function (sec) { return sum.total > 0 ? ((sec / sum.total) * 100).toFixed(2) + "%" : "0%"; };
      var restParts = [];
      if (secFixed > 0) restParts.push(ovT("ovRestFixed", { time: M.fmtHM(secFixed) }));
      if (secNonBillable > 0) restParts.push(ovT("ovRestNonBillable", { time: M.fmtHM(secNonBillable) }));
      if (secSmall > 0) restParts.push(ovT("ovRestSmall", { time: M.fmtHM(secSmall) }));
      html += '<div class="ov-decomp" data-ov-decomp data-total="' + Math.round(sum.total) +
        '" data-with="' + Math.round(secWith) + '" data-without="' + Math.round(secMissing) +
        '" data-rest="' + Math.round(secRest) + '">' +
        "<h3>" + esc(ovT(S.period === "month" ? "ovDecompMonth" : "ovDecompPeriod", { time: M.fmtHM(sum.total) })) + "</h3>" +
        '<div class="ov-decomp-bar">' +
        (secWith > 0 ? '<span class="seg-with" style="width:' + pct(secWith) + '"></span>' : "") +
        (secMissing > 0 ? '<span class="seg-without" style="width:' + pct(secMissing) + '"></span>' : "") +
        (secRest > 0 ? '<span class="seg-rest" style="width:' + pct(secRest) + '"></span>' : "") +
        "</div>" +
        '<div class="ov-decomp-legend">' +
        (secWith > 0 ? '<span><i class="ov-dot seg-with"></i>' + esc(ovT("ovDecompWith", { time: M.fmtHM(secWith) })) + "</span>" : "") +
        (secMissing > 0 ? '<span><i class="ov-dot seg-without"></i>' + esc(ovT("ovDecompWithout", { time: M.fmtHM(secMissing) })) + "</span>" : "") +
        (secRest > 0 ? '<span><i class="ov-dot seg-rest"></i>' + esc(ovT("ovDecompRest", { time: M.fmtHM(secRest) })) +
          (restParts.length ? " (" + esc(restParts.join("; ")) + ")" : "") + "</span>" : "") +
        "</div>";
      var idleSec = 0;
      (d.idles || []).forEach(function (s) {
        var a = Math.max(s.s0, r.from == null ? -Infinity : r.from);
        var b = Math.min(s.s1, r.to == null ? Infinity : r.to);
        if (b > a) idleSec += (b - a) / 1000;
      });
      if (idleSec >= 60)
        html += '<p class="ov-idle-note">' + esc(ovT("ovIdleNote", { time: M.fmtHM(idleSec) })) + "</p>";
      // Reversão do não cobrável no mesmo lugar onde ele aparece na conta.
      nonBillableList.forEach(function (p) {
        html += '<div class="ov-nonbill-row"><span>' + esc(ovT("ovNonBillableLabel")) + ": " +
          '<a href="#/projeto/' + attr(encodeURIComponent(p.pk)) + '">' + esc(projectName(d, p.pk)) + "</a> · " +
          M.fmtHM(p.seconds) + '</span><button type="button" class="btn btn-sm" data-action="ov-billable-again" data-key="' +
          attr(p.pk) + '">' + esc(ovT("ovBillableAgain")) + "</button></div>";
      });
      html += "</div>";
    }

    var foot = [];
    if (values.length && (rate == null || !goal)) foot.push('<a href="#/opcoes">' + (rate == null ? "Definir o valor da sua hora" : "Definir o seu objetivo") + "</a>");
    if (!foot.length) foot.push('Valor da hora e objetivo ficam em <a href="#/opcoes">Custos</a>');
    html += '<div class="hour-foot">' + foot.join(" · ") + "</div></div>";

    // Aviso acionável logo abaixo do cartão: um por projeto sem valor
    // cobrado com tempo no período. Adicionar valor abre o campo aqui
    // mesmo (menor mudança que abrir o modal de projeto, que foca o nome
    // e salva o projeto inteiro); grava no mesmo meta "charged" de sempre.
    if (missing.length) {
      html += '<div class="ov-alert" data-ov-alert><div class="ov-alert-head"><div class="ov-alert-title">' +
        esc(ovT("ovAlertTitle", { time: M.fmtHM(secMissing) })) + '</div><div class="ov-alert-sub">' +
        esc(ovT("ovAlertSub")) + "</div></div>";
      missing.forEach(function (p) {
        html += '<div class="ov-alert-row"><span class="ov-alert-name">' +
          '<a href="#/projeto/' + attr(encodeURIComponent(p.pk)) + '">' + esc(projectName(d, p.pk)) + "</a>" +
          ' <span class="muted">· ' + M.fmtHM(p.seconds) + "</span></span>";
        if (S.ovAddValue === p.pk) {
          html += '<span class="ov-alert-actions"><span class="money ov-value-money"><span>R$</span>' +
            '<input id="ov-value-input" class="input" inputmode="decimal" data-ov-value-for="' + attr(p.pk) +
            '" placeholder="' + attr(ovT("ovValuePlaceholder")) + '" aria-label="' + attr(ovT("ovValueAria")) + '"></span>' +
            '<button type="button" class="btn btn-primary" data-action="ov-save-value" data-key="' + attr(p.pk) + '">' +
            esc(ovT("ovSaveValue")) + "</button>" +
            '<button type="button" class="btn" data-action="ov-cancel-value">' + esc(ovT("ovCancel")) + "</button></span>";
        } else {
          html += '<span class="ov-alert-actions">' +
            '<button type="button" class="btn btn-primary" data-action="ov-add-value" data-key="' + attr(p.pk) + '">' +
            esc(ovT("ovAddValue")) + "</button>" +
            '<button type="button" class="btn" data-action="ov-not-billable" data-key="' + attr(p.pk) + '">' +
            esc(ovT("ovNotBillable")) + "</button></span>";
        }
        html += "</div>";
      });
      html += "</div>";
    }
    return html;
  }

  // Ícone de cada card (o visual da plataforma mostra; o visual atual ignora).
  var KPI_ICONS = {
    "Tempo total": "clock",
    "Tempo no dia": "clock",
    "Dias trabalhados": "calendar",
    "Dias de trabalho": "calendar",
    "Média por dia": "avg",
    Projetos: "folder",
    "Etapa mais longa": "layers",
    "Vídeos": "film",
    Parado: "pause",
  };

  function kpi(label, value, sub) {
    return '<div class="kpi" data-icon="' + (KPI_ICONS[label] || "") + '"><div class="label">' + esc(label) + '</div><div class="value">' + value + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") + "</div>";
  }

  // O calendário mostra o mesmo mês do filtro. Em outros períodos, o mês em que o período termina,
  // com os dias fora do período apagados. As setas dele mudam o filtro também.
  function calendarMonth(r) {
    if (S.period === "month") return currentMonth();
    var end = new Date(r.to != null ? Math.min(r.to - 1, Date.now()) : Date.now());
    return { y: end.getFullYear(), m: end.getMonth() };
  }

  function calendar(d, r) {
    var cm = calendarMonth(r);
    var first = new Date(cm.y, cm.m, 1);
    var next = new Date(cm.y, cm.m + 1, 1);
    var sum = M.summarize(d.segments, { from: first.getTime(), to: next.getTime() });
    var todayKey = M.dayKey(Date.now());
    var html =
      '<div class="card-head"><h2>' + esc(cap(fmtMonth.format(first))) + '</h2><span class="spacer"></span><div class="cal-nav">' +
      '<button type="button" class="icon-btn" data-action="cal-step" data-step="-1" aria-label="Mês anterior">‹</button>' +
      '<button type="button" class="icon-btn" data-action="cal-step" data-step="1" aria-label="Próximo mês"' + (isThisMonth(cm) ? " disabled" : "") + '>›</button></div></div><div class="cal">';
    WEEK_ORDER.forEach(function (w) {
      html += '<span class="cal-h">' + WEEK_SHORT[w].charAt(0) + "</span>";
    });
    var lead = (first.getDay() + 6) % 7; // segunda primeiro
    for (var i = 0; i < lead; i += 1) html += '<span class="cal-blank"></span>';
    var day = new Date(first);
    while (day < next) {
      var key = M.dayKey(day.getTime());
      var v = sum.byDay[key] || 0;
      var future = day.getTime() > Date.now();
      var outside = (r.from != null && day.getTime() < r.from) || (r.to != null && day.getTime() >= r.to);
      var lvl = v < 60 ? "" : v < 7200 ? " l1" : v < 14400 ? " l2" : " l3";
      html +=
        '<button type="button" class="cal-d' + lvl + (future ? " is-out" : "") + (outside && !future ? " is-dim" : "") + (key === todayKey ? " is-today" : "") + '"' +
        (future ? " disabled" : ' data-action="go" data-href="#/dia/' + key + '"') +
        ' title="' + attr(fmtShortDay.format(day) + " · " + (v >= 60 ? M.fmtHM(v) : "sem trabalho")) + '">' + day.getDate() + "</button>";
      day.setDate(day.getDate() + 1);
    }
    // Sempre 6 semanas: o calendário tem a mesma altura em todo mês e nada abaixo dele se mexe.
    var cells = lead + Math.round((next - first) / DAY);
    for (var pad = cells; pad < 42; pad += 1) html += '<span class="cal-blank"></span>';
    html +=
      '</div><div class="legend-scale">menos<i style="background:#1a2023"></i><i style="background:rgba(28,207,165,.25)"></i><i style="background:rgba(28,207,165,.55)"></i><i style="background:#1ccfa5"></i>mais</div>';
    return html;
  }

  /* --- projeto ------------------------------------------------------------------- */

  function viewProject(r) {
    var d = data();
    var pk = r.key;
    var st = d.state;
    var sum = M.summarize(d.segments, { project: pk });
    var name = projectName(d, pk);
    var goal = goalValue();
    var back = '<a class="back" href="#/">‹ Todos os projetos</a>';
    if (!sum.total) {
      var pm0 = M.projectMoney(st, pk, 0);
      return back + '<div class="head"><h1>' + esc(name) + '</h1></div>' +
        '<div class="card accent"><h2>Valor do projeto</h2><div class="charge-grid">' +
        '<label class="field">Quanto você cobrou<span class="money"><span>R$</span><input id="charged-input" class="input" inputmode="decimal" data-meta="project|' + attr(pk) + '|charged" value="' + attr(moneyValue(pm0.charged)) + '" placeholder="0"></span></label>' +
        '</div><p class="muted small">Ainda não há tempo neste projeto. O valor cobrado já fica documentado.</p></div>';
    }
    var status = M.getMeta(st, "project", pk, "status") === "entregue" ? "entregue" : "andamento";
    var videoKeys = Object.keys(sum.byVideo).sort(function (a, b) {
      return sum.byVideo[b].last - sum.byVideo[a].last;
    });
    var longest = null;
    M.STAGES.forEach(function (s) {
      if (!longest || sum.byStage[s.id] > sum.byStage[longest.id]) longest = s;
    });

    var head =
      back +
      '<div class="head"><h1>' + esc(name) + '</h1><div class="seg">' +
      '<button type="button" data-action="status" data-value="andamento" class="' + (status === "andamento" ? "is-on" : "") + '">Em andamento</button>' +
      '<button type="button" data-action="status" data-value="entregue" class="' + (status === "entregue" ? "is-on" : "") + '">Entregue</button>' +
      '</div><span class="spacer"></span><span class="muted small">' + fmtShortDay.format(new Date(sum.first)) + " até " + fmtShortDay.format(new Date(sum.last)) + "</span></div>";

    var kpis =
      '<div class="grid kpis">' +
      kpi("Tempo total", M.fmtHM(sum.total)) +
      kpi("Dias de trabalho", String(Object.keys(sum.byDay).filter(function (k) {
        return sum.byDay[k] >= 60;
      }).length)) +
      kpi("Etapa mais longa", longest && sum.byStage[longest.id] > 0 ? '<span style="color:' + longest.color + '">' + esc(longest.label) + "</span>" : "—") +
      kpi("Vídeos", String(videoKeys.filter(function (k) {
        return !M.isGeneralVideo(k);
      }).length)) +
      "</div>";

    // Valor do projeto: o único campo que se edita aqui é "quanto você cobrou".
    // Valor da hora e objetivo vêm das Opções e aparecem só como referência.
    var pm = M.projectMoney(st, pk, sum.total);
    pm.rate = computedRate();
    pm.worth = pm.rate != null ? (sum.total / 3600) * pm.rate : null;
    var hourCls = pm.perHour == null || !pm.goal ? "" : pm.status.within ? (pm.status.leftSec <= 1800 ? "is-warn" : "is-ok") : "is-bad";
    var charge =
      '<div class="card accent"><h2>Valor do projeto</h2><div class="charge-grid">' +
      '<label class="field">Quanto você cobrou<span class="money"><span>R$</span><input id="charged-input" class="input" inputmode="decimal" data-meta="project|' + attr(pk) + '|charged" value="' + attr(moneyValue(pm.charged)) + '" placeholder="0"></span></label>' +
      '<div><div class="muted small">Sua hora neste projeto</div><div class="big-money ' + hourCls + '">' + (pm.perHour != null ? M.fmtMoney(pm.perHour) + "/h" : "—") + "</div></div>" +
      '<div><div class="muted small">Seu objetivo</div><div class="big-money" style="color:var(--text-2)">' + (pm.goal ? M.fmtMoney(pm.goal) + "/h" : '<a href="#/custos" class="small">Definir objetivo</a>') + "</div></div>" +
      "</div>" + chargeNote(pm, status) + "</div>";

    // Vídeos (só tempo e etapas; o valor é do projeto)
    var vrows = videoKeys
      .map(function (vk) {
        var bv = sum.byVideo[vk];
        return (
          '<tr><td class="name">' + esc(videoName(d, vk)) + '</td><td class="strip-cell">' + stack(bv.byStage, true) +
          '</td><td class="num">' + M.fmtHM(bv.total) + "</td></tr>"
        );
      })
      .join("");
    var videos =
      '<div class="card"><h2>Vídeos</h2><table class="table"><thead><tr><th>Vídeo</th><th>Etapas</th><th class="num">Tempo</th></tr></thead><tbody>' +
      vrows +
      "</tbody></table></div>";

    // Etapas e dias
    var maxS = 0;
    M.STAGES.forEach(function (s) {
      maxS = Math.max(maxS, sum.byStage[s.id]);
    });
    var stagesHtml = '<div class="bars">' + M.STAGES.filter(function (s) {
      return sum.byStage[s.id] >= 30;
    }).map(function (s) {
      return '<div class="b-row"><span>' + stageDot(s.id) + " " + esc(s.label) + '</span><span class="b-bar"><span style="width:' + ((sum.byStage[s.id] / maxS) * 100).toFixed(1) + "%;background:" + s.color + '"></span></span><span class="b-val">' + M.fmtHM(sum.byStage[s.id]) + "</span></div>";
    }).join("") + "</div>";
    var dayKeys = Object.keys(sum.byDay).sort().reverse();
    var maxD = 0;
    dayKeys.forEach(function (k) {
      maxD = Math.max(maxD, sum.byDay[k]);
    });
    var daysHtml = '<div class="bars">' + dayKeys.slice(0, 31).map(function (k) {
      var ds = sum.byDayStage[k];
      return '<div class="b-row is-link" data-action="go" data-href="#/dia/' + k + '"><span>' + esc(cap(fmtShortWeek(k))) + '</span><span class="b-bar" style="width:' + Math.max(4, (sum.byDay[k] / maxD) * 100).toFixed(1) + '%">' + stack(ds, true).replace('class="stack thin"', 'class="stack thin" style="height:6px"') + '</span><span class="b-val">' + M.fmtHM(sum.byDay[k]) + "</span></div>";
    }).join("") + "</div>";

    return head + kpis + charge + videos + '<div class="grid two"><div class="card"><h2>Por etapa</h2>' + stagesHtml + '</div><div class="card"><h2>Por dia</h2>' + daysHtml + "</div></div>";
  }

  function fmtShortWeek(key) {
    var t = M.dayFromKey(key);
    return WEEK_SHORT[new Date(t).getDay()] + " " + fmtShortDay.format(new Date(t));
  }

  function chargeNote(pm, status) {
    var lines = [];
    if (pm.charged == null) {
      lines.push(
        status === "entregue"
          ? "Coloque quanto você cobrou para ver quanto a sua hora valeu."
          : "Coloque quanto você cobrou (ou vai cobrar) para acompanhar a sua hora enquanto trabalha.",
      );
    } else if (pm.status) {
      lines.push(
        pm.status.within
          ? "Dentro do objetivo: ainda cabem <b>" + M.fmtHM(pm.status.leftSec) + "</b> de trabalho antes da sua hora ficar abaixo de " + M.fmtMoney(pm.goal) + "."
          : '<span class="is-bad">Abaixo do objetivo:</span> você passou <b>' + M.fmtHM(pm.status.overSec) + "</b> do tempo que esse valor pagava no seu objetivo.",
      );
    }
    if (pm.worth != null) {
      var worth = "Pelo valor da sua hora (" + M.fmtMoney(pm.rate) + "/h), este tempo vale <b>" + M.fmtMoney(pm.worth) + "</b>";
      if (pm.charged != null && Math.abs(pm.worth - pm.charged) >= 1) {
        worth +=
          pm.charged > pm.worth
            ? ". Você cobrou " + M.fmtMoney(pm.charged - pm.worth) + " acima disso"
            : '. Você cobrou <span class="is-bad">' + M.fmtMoney(pm.worth - pm.charged) + " abaixo disso</span>";
      }
      lines.push(worth + ".");
    } else {
      lines.push('Defina o valor da sua hora em <a href="#/opcoes">Custos</a> para ver quanto este tempo vale.');
    }
    return lines
      .map(function (l, i) {
        return '<div class="note' + (i ? " muted" : "") + '"' + (i ? ' style="margin-top:4px"' : "") + ">" + l + "</div>";
      })
      .join("");
  }

  /* --- dia (correções) ---------------------------------------------------------- */

  function viewDay(r) {
    var d = data();
    var dayStart = M.dayFromKey(r.day);
    if (!isFinite(dayStart)) dayStart = M.startOfDay(Date.now());
    var dayEnd = M.nextDay(dayStart);
    var dayKey = M.dayKey(dayStart);
    var prev = new Date(dayStart);
    prev.setDate(prev.getDate() - 1);
    var next = new Date(dayStart);
    next.setDate(next.getDate() + 1);
    var isToday = dayKey === M.dayKey(Date.now());

    var items = [];
    d.segments.forEach(function (s) {
      if (s.s1 > dayStart && s.s0 < dayEnd) items.push(s);
    });
    d.idles.forEach(function (s) {
      if (s.s1 > dayStart && s.s0 < dayEnd) items.push(s);
    });
    // Trechos seguidos do mesmo vídeo e etapa viram um bloco só (os registros continuam separados).
    items = M.mergeBlocks(items);
    S.dayGroups = items;
    var sum = M.summarize(d.segments, { from: dayStart, to: dayEnd });

    var head =
      // Setas primeiro (lugar fixo: o título muda de largura de um dia para outro) e "Hoje" sempre presente.
      '<div class="head"><div class="cal-nav">' +
      '<button type="button" class="icon-btn" data-action="go" data-href="#/dia/' + M.dayKey(prev.getTime()) + '" aria-label="Dia anterior">‹</button>' +
      '<button type="button" class="icon-btn" data-action="go" data-href="#/dia/' + M.dayKey(next.getTime()) + '" aria-label="Próximo dia"' + (next.getTime() > Date.now() ? " disabled" : "") + ">›</button></div>" +
      "<h1>" + esc(cap(fmtLongDay.format(new Date(dayStart)))) + "</h1>" +
      '<span class="spacer"></span><button type="button" class="btn btn-sm" data-action="go" data-href="#/dia/' + M.dayKey(Date.now()) + '"' + (isToday ? " disabled" : "") + ">Hoje</button>" +
      '<input type="date" class="input input-sm" style="width:150px" data-action="day-pick" value="' + dayKey + '" max="' + M.dayKey(Date.now()) + '"></div>';

    // Janela da linha: da primeira à última hora com trabalho (mínimo 3 h). Dia vazio: 9h às 18h.
    var minT = items.length ? Math.max(dayStart, items[0].s0) : dayStart + 9 * 3600000;
    var maxT = items.length ? dayStart : dayStart + 18 * 3600000;
    items.forEach(function (s) {
      maxT = Math.max(maxT, Math.min(dayEnd, s.s1));
    });
    var w0 = new Date(minT);
    w0.setMinutes(0, 0, 0);
    var w1 = new Date(maxT);
    if (w1.getMinutes() || w1.getSeconds()) {
      w1.setMinutes(0, 0, 0);
      w1.setHours(w1.getHours() + 1);
    }
    var a = w0.getTime();
    var b = Math.max(w1.getTime(), a + 3 * 3600000);
    if (b > dayEnd) {
      b = dayEnd;
      a = Math.max(dayStart, Math.min(a, b - 3 * 3600000));
    }
    var span = b - a;

    var blocks = items
      .map(function (s) {
        var x0 = Math.max(s.s0, a);
        var x1 = Math.min(s.s1, b);
        if (x1 <= x0) return "";
        var stg = M.STAGE_BY_ID[s.stage];
        var idle = s.type === "idle";
        var title = hhmm(s.s0) + "–" + hhmm(s.s1) + " · " + M.fmtHM(s.sec) + " · " + (idle ? "Parado" : (s.activityType ? ACTIVITY_LABEL[s.activityType] : stg ? stg.label : "")) + " · " + projectName(d, s.project ? s.project.key : "");
        return (
          '<button type="button" class="tl-block' + (idle ? " is-idle" : "") + (s.live ? " is-live" : "") + (S.sel === s.id ? " is-sel" : "") + '" data-action="block" data-id="' + attr(s.id) +
          '" title="' + attr(title) + '" data-f0="' + ((x0 - a) / span).toFixed(6) + '" data-f1="' + ((x1 - a) / span).toFixed(6) + '" style="left:calc(' + (((x0 - a) / span) * 100).toFixed(3) + "% + 1px);width:calc(" + (((x1 - x0) / span) * 100).toFixed(3) + "% - 2px);" + (idle ? "" : "background:" + (stg ? stg.color : "#7c878d")) + '"></button>'
        );
      })
      .join("");
    var stepH = span > 10 * 3600000 ? 2 : 1;
    var axis = "";
    for (var t = a; t <= b; t += stepH * 3600000) {
      axis += '<span style="left:' + (((t - a) / span) * 100).toFixed(2) + '%">' + hhmm(t) + "</span>";
    }

    var summary =
      '<div class="grid kpis">' + kpi("Tempo no dia", M.fmtHM(sum.total)) +
      kpi("Projetos", String(Object.keys(sum.byProject).filter(function (k) {
        return sum.byProject[k].total >= 60;
      }).length)) +
      kpi("Parado", M.fmtHM(d.idles.reduce(function (acc, s) {
        return acc + Math.max(0, Math.min(s.s1, dayEnd) - Math.max(s.s0, dayStart)) / 1000;
      }, 0)), "não entrou na conta") +
      "</div>";

    S.tl = { a: a, b: b, dayKey: dayKey };
    var line =
      '<div class="card"><div class="card-head"><h2>Linha do dia</h2><span class="spacer"></span><span class="muted small">Clique num bloco para corrigir · arraste na linha para marcar um intervalo</span></div>' +
      '<div class="tl-wrap"><div class="timeline" data-tl="1">' + blocks + selOverlay() + '</div><div class="tl-axis">' + axis + "</div>" + selPopover() + "</div>" +
      legend(sum.byStage) + editor(d, items, dayStart) + "</div>";

    // Lista
    var rows = items
      .map(function (s) {
        var idle = s.type === "idle";
        var stg = M.STAGE_BY_ID[s.stage];
        return (
          '<tr class="is-link' + (S.sel === s.id ? " is-focus" : "") + '" data-action="block" data-id="' + attr(s.id) + '"><td class="muted" style="white-space:nowrap">' + hhmm(s.s0) + " – " + hhmm(s.s1) + "</td><td>" +
          (idle ? '<span class="muted">Parado</span>' : s.activityType ? esc(ACTIVITY_LABEL[s.activityType] || s.activityType) : stageDot(s.stage) + " " + esc(stg ? stg.label : "")) +
          '</td><td><span class="name">' + esc(videoName(d, s.video ? s.video.key : "")) + '</span> <span class="muted small">' + esc(projectName(d, s.project ? s.project.key : "")) + "</span></td><td>" +
          (idle ? (s.live ? '<span class="pill">parado agora</span>' : "") : s.live ? '<span class="pill is-live">contando</span>' : s.hand ? '<span class="pill is-hand">ajustado à mão</span>' : s.recovered ? '<span class="pill">recuperado</span>' : outsidePill(s)) +
          '</td><td class="num">' + M.fmtHM(s.sec) + "</td></tr>"
        );
      })
      .join("");
    var list =
      '<div class="card"><h2>Trechos</h2><table class="table"><tbody>' +
      (rows || '<tr><td class="muted table-empty">Nenhum trecho neste dia</td></tr>') +
      "</tbody></table></div>";

    // Trocar etapa de um intervalo
    var range =
      '<div class="card"><h2>Corrigir um intervalo</h2><div class="ed-row" style="margin-top:0">Das <input class="input time-input" id="rg-from" placeholder="17:30"> às <input class="input time-input" id="rg-to" placeholder="17:40">' +
      '<button type="button" class="btn btn-sm" data-action="range-idle">Eu estava parado</button><span class="muted">ou era</span><select class="select" id="rg-stage" style="min-width:170px">' +
      M.STAGES.map(function (s) {
        return '<option value="' + s.id + '">' + esc(s.label) + "</option>";
      }).join("") +
      '</select><button type="button" class="btn btn-primary btn-sm" data-action="range-retag">Aplicar</button></div></div>';

    return head + summary + line + range + list;
  }

  /* --- blocos da linha do dia em pixels ----------------------------------------- */

  // Posiciona os blocos em pixels: cada bloco tem pelo menos 4px e sempre 2px de respiro do anterior.
  // Um trecho de segundos empurra o seguinte uns pixels, em vez de grudar nele.
  var GAP_PX = 2;
  var MIN_PX = 4;
  function layoutTimeline() {
    var tl = document.querySelector("[data-tl]");
    if (!tl) return;
    var width = tl.clientWidth;
    if (!width) return;
    var prevEnd = -Infinity;
    Array.prototype.forEach.call(tl.querySelectorAll(".tl-block"), function (b) {
      var x0 = Number(b.getAttribute("data-f0")) * width;
      var x1 = Number(b.getAttribute("data-f1")) * width;
      var left = Math.max(x0 + GAP_PX / 2, prevEnd + GAP_PX);
      var right = Math.max(x1 - GAP_PX / 2, left + MIN_PX);
      if (right > width) {
        right = width;
        left = Math.min(left, right - MIN_PX);
      }
      b.style.left = left.toFixed(1) + "px";
      b.style.width = (right - left).toFixed(1) + "px";
      prevEnd = right;
    });
  }
  window.addEventListener("resize", layoutTimeline);

  /* --- seleção de intervalo na linha do dia (arrastar) ------------------------- */

  function tlPos(t) {
    return (((t - S.tl.a) / (S.tl.b - S.tl.a)) * 100).toFixed(3) + "%";
  }

  function selOverlay() {
    if (!S.selRange || !S.tl) return "";
    return '<span class="tl-sel" style="left:' + tlPos(S.selRange.from) + ";width:calc(" + tlPos(S.selRange.to) + " - " + tlPos(S.selRange.from) + ')"></span>';
  }

  // Balão flutuante sob a seleção: por cima da área de correção, não empurra a página.
  function selPopover() {
    if (!S.selRange || !S.tl) return "";
    var r = S.selRange;
    var mid = (r.from + r.to) / 2;
    var pct = Math.max(14, Math.min(86, ((mid - S.tl.a) / (S.tl.b - S.tl.a)) * 100));
    var chips = M.STAGES.map(function (st) {
      return '<button type="button" class="chip chip-sm" data-action="sel-stage" data-stage="' + st.id + '">' + stageDot(st.id) + esc(st.short) + "</button>";
    }).join("");
    return (
      '<div class="tl-pop" style="left:' + pct.toFixed(2) + '%">' +
      '<div class="tl-pop-head"><b>' + hhmm(r.from) + " – " + hhmm(r.to) + "</b> · " + M.fmtHM((r.to - r.from) / 1000) + "</div>" +
      '<button type="button" class="btn btn-sm btn-primary tl-pop-main" data-action="sel-idle">Eu estava parado</button>' +
      '<div class="tl-pop-label">ou eu estava em</div><div class="chips">' + chips + "</div>" +
      '<button type="button" class="link link-muted tl-pop-cancel" data-action="sel-cancel">Cancelar</button></div>'
    );
  }

  // Quanto do bloco foi fora do Premiere (com "contar fora" ligado).
  function outsidePill(g) {
    if (!g.sec || !g.outsideSec) return "";
    var share = g.outsideSec / g.sec;
    if (share >= 0.5) return '<span class="pill" title="' + attr(M.fmtHM(g.outsideSec) + " fora do Premiere") + '">fora do Premiere</span>';
    if (share >= 0.1) return '<span class="pill" title="' + attr(M.fmtHM(g.outsideSec) + " fora do Premiere") + '">parte fora</span>';
    return "";
  }

  function findItem(d, id) {
    var groups = S.dayGroups || [];
    for (var g = 0; g < groups.length; g += 1) if (groups[g].id === id) return groups[g];
    var all = d.segments.concat(d.idles);
    for (var i = 0; i < all.length; i += 1) if (all[i].id === id) return all[i];
    return null;
  }

  function editor(d, items, dayStart) {
    // A área de correção existe sempre (altura reservada): abrir e fechar não empurra a página.
    var s = S.sel ? findItem(d, S.sel) : null;
    if (!s) {
      return (
        '<div class="editor is-idle">' +
        (items.length ? "Clique num bloco da linha para trocar a etapa, o horário ou o vídeo" : "Nenhum tempo registrado neste dia") +
        "</div>"
      );
    }
    var dur = M.fmtHM(s.sec != null ? s.sec : (s.s1 - s.s0) / 1000) + (s.parts && s.parts.length > 1 ? " (" + s.parts.length + " trechos juntos)" : "");
    var where = esc(videoName(d, s.video ? s.video.key : "")) + ' <span class="muted">· ' + esc(projectName(d, s.project ? s.project.key : "")) + "</span>";
    if (s.type === "idle") {
      return (
        '<div class="editor"><div class="ed-head">Parado das <b>' + hhmm(s.s0) + "</b> às <b>" + hhmm(s.s1) + "</b> (" + dur + ") · " + where + "</div>" +
        '<div class="ed-row" style="margin-top:0"><span>Estava trabalhando (assistindo uma referência, pensando)?</span>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="ed-idle-work"' + (s.live ? " disabled" : "") + ">Contar como trabalho</button>" +
        (s.live ? '<span class="muted small">Ainda está parado agora</span>' : "") + "</div></div>"
      );
    }
    var chips = M.STAGES.map(function (st) {
      return '<button type="button" class="chip' + (s.stage === st.id ? " is-on" : "") + '" data-action="ed-stage" data-stage="' + st.id + '">' + stageDot(st.id) + esc(st.label) + "</button>";
    }).join("");
    var pk = s.project ? s.project.key : "";
    var videoOptions = Object.keys(d.videos)
      .filter(function (vk) {
        return d.videos[vk].project === pk && !M.isGeneralVideo(vk);
      })
      .map(function (vk) {
        return '<option value="' + attr(vk) + '"' + (s.video && s.video.key === vk ? " selected" : "") + ">" + esc(d.videos[vk].name) + "</option>";
      });
    var general = M.generalVideo({ key: pk });
    videoOptions.push('<option value="' + attr(general.key) + '"' + (s.video && s.video.key === general.key ? " selected" : "") + ">Geral do projeto</option>");

    return (
      '<div class="editor"><div class="ed-head"><b>' + hhmm(s.s0) + " – " + hhmm(s.s1) + "</b> · " + dur + " · " + where + (s.live ? ' <span class="pill is-live">contando</span>' : "") + "</div>" +
      '<div class="chips">' + chips + "</div>" +
      '<div class="ed-row">Horário <input class="input time-input" id="ed-start" value="' + hhmm(s.s0) + '"> até <input class="input time-input" id="ed-end" value="' + hhmm(s.s1) + '"' + (s.live ? " disabled" : "") + '><button type="button" class="btn btn-sm" data-action="ed-time">Salvar horário</button>' +
      '<span class="muted small" style="margin-left:8px">Para mudar só uma parte, arraste na linha</span></div>' +
      '<div class="ed-row">Vídeo <select class="select" data-action="ed-move">' + videoOptions.join("") + "</select>" +
      '<span class="spacer" style="flex:1"></span><button type="button" class="btn btn-sm btn-danger' + (S.armed === s.id ? " is-armed" : "") + '" data-action="ed-delete">' + (S.armed === s.id ? "Confirmar: apagar este trecho" : "Apagar trecho") + "</button></div></div>"
    );
  }



  function idleNote(d, pk) {
    var idleSec = (d.idles || []).filter(function(i){ return i.project && i.project.key === pk; })
      .reduce(function(acc,i){ return acc + Math.max(0,(i.s1-i.s0)/1000); },0);
    if (!(idleSec > 0)) return "";
    var rate = computedRate();
    var lost = rate != null ? (idleSec/3600)*rate : null;
    return '<p class="muted small">Tempo parado fora do Premiere: <strong>' + M.fmtHM(idleSec) + '</strong>' +
      (lost != null ? ' · pelo valor da sua hora, isso é <strong>' + M.fmtMoney(lost) + '</strong> que você deixou de faturar.' : '.') + '</p>';
  }

  /* Modo seleção: botão Selecionar nas listas com itens excluíveis. */
  var selectMode = {};
  try { selectMode = JSON.parse(sessionStorage.getItem("rt.selectMode") || "{}"); } catch(e) {}
  function selToolbar(list) {
    if (!selectMode[list]) return '<div class="rt-selbar"><button type="button" class="btn btn-sm" data-rt-action="select-toggle" data-list="'+list+'">Selecionar</button></div>';
    return '<div class="rt-selbar"><button type="button" class="btn btn-sm btn-danger" data-rt-action="select-delete" data-list="'+list+'" data-sel-count>Excluir selecionados (0)</button>' +
      '<button type="button" class="btn btn-sm" data-rt-action="select-cancel" data-list="'+list+'">Cancelar</button></div>';
  }
  function selCell(list, id) {
    return selectMode[list] ? '<td class="rt-selcell"><input type="checkbox" data-sel-check="'+list+'" value="'+attr(id)+'"></td>' : '';
  }
  function selHead(list) { return selectMode[list] ? '<th class="rt-selcell"></th>' : ''; }
  window.__rtSelect = { set: function(list,on){ selectMode[list]=!!on; try { sessionStorage.setItem("rt.selectMode", JSON.stringify(selectMode)); } catch(e) {} } };
  /* Linha em edição (botão Editar): estado na sessão para sobreviver ao
     recarregamento que as telas fazem ao salvar. */
  var editingRow = null;
  try { editingRow = JSON.parse(sessionStorage.getItem("rt.editing") || "null"); } catch(e) {}
  function isEditing(list,id){ return !!(editingRow && editingRow.list===list && String(editingRow.id)===String(id)); }
  window.__rtEdit = { set: function(list,id){ editingRow = list ? {list:list,id:String(id)} : null; try { sessionStorage.setItem("rt.editing", JSON.stringify(editingRow)); } catch(e) {} } };
  function editBtn(list,id){ return '<button type="button" class="btn btn-sm" data-rt-action="edit-start" data-list="'+list+'" data-id="'+attr(id)+'">Editar</button> '; }
  function saveCancelBtns(action){ return '<button type="button" class="btn btn-sm btn-primary" data-rt-action="'+action+'">Salvar</button> <button type="button" class="btn btn-sm" data-rt-action="edit-cancel">Cancelar</button>'; }

  /* Pipeline (0.3.2.6, desenho do Ruan): coluna select em Projetos.
     Etapas padrão = workflow dele; lista editável (meta user|me|pipelineStages)
     e valor por projeto em meta project|<key>|pipeline. */
  var PIPELINE_DEFAULT = ["A fazer","Organização","Download","Decupagem","Importação","Sync","Montagem","Revisão","Entrega"];
  function pipelineStages() {
    try {
      var raw = window.TTLocal ? TTLocal.meta("user","me","pipelineStages") : null;
      var list = raw ? JSON.parse(raw) : null;
      if (Array.isArray(list) && list.length) return list.map(String).filter(Boolean);
    } catch(e) {}
    return PIPELINE_DEFAULT.slice();
  }
  function pipelineOf(d, key) {
    var rec = d.state.meta["project|" + key + "|pipeline"];
    var v = rec && rec.value ? String(rec.value) : "";
    return v || pipelineStages()[0];
  }
  function pipelineSelect(d, key) {
    var cur = pipelineOf(d, key);
    var stages = pipelineStages();
    if (stages.indexOf(cur) < 0) stages = [cur].concat(stages);
    return '<select class="select rt-pipeline" data-pipeline="' + attr(key) + '" aria-label="Pipeline">' +
      stages.map(function(s){ return '<option value="' + attr(s) + '"' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join("") + '</select>';
  }
  window.__rtPipeline = { stages: pipelineStages, defaults: PIPELINE_DEFAULT.slice() };

  function fmtDateKey(k) {
    if (!k) return "—";
    var parts = String(k).split("-");
    if (parts.length !== 3) return String(k);
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return new Intl.DateTimeFormat(window.RTI18N ? RTI18N.locale() : "pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  }
  function viewProjects() {
    var d = data();
    var allSum = M.summarize(d.segments, {});
    var list = window.TTLocal ? window.TTLocal.projects() : [];
    var rows = list.map(function(p){
      var bd = stageBreakdown(d, p.key);
      var total = bd.total;
      var stageDetail = bd.rows.length
        ? '<div class="rt-project-stages">' + bd.rows.map(function (r) {
            return '<span>' + esc(r.label) + " " + M.fmtHM(r.seconds) + "</span>";
          }).join("") + "</div>"
        : "";
      var recs = S.records.filter(function(r){ return r.project && r.project.key === p.key; }).length;
      var charged = M.chargedOf(d.state, p.key);
      var perHour = charged != null && total > 0 ? charged / (total / 3600) : null;
      var fcOpts = '<option value="">Projeto avulso (sem cliente fixo)</option>' + fixedClients().map(function(c){
        return '<option value="' + attr(c.id) + '"' + (p.clientKey === c.id ? ' selected' : '') + '>Cliente fixo: ' + esc(c.name) + '</option>';
      }).join("");
      var fcTypeOpts = ["criacao","ajuste","reuniao"].map(function(t){
        return '<option value="' + t + '"' + ((p.activityType || "criacao") === t ? ' selected' : '') + '>' + ACTIVITY_LABEL[t] + '</option>';
      }).join("");
      if (isEditing("projects", p.key)) return '<tr class="rt-editing-row">' + selCell("projects", p.key) +
        '<td><label class="rt-field"><span>Nome do projeto</span><input id="rt-edit-name" class="input" value="' + attr(p.name) + '"></label>' +
        '<label class="rt-field"><span>Cliente fixo</span><select id="rt-edit-client" class="select">' + fcOpts + '</select></label>' +
        '<label class="rt-field"><span>Tipo de atividade</span><select id="rt-edit-activity" class="select">' + fcTypeOpts + '</select></label></td>' +
        '<td>' + pipelineSelect(d, p.key) + '</td>' +
        '<td class="num rt-tempo-cell">' + M.fmtHM(total) + stageDetail + '</td><td class="num muted">' + recs + '</td>' +
        '<td><span class="money rt-charged"><span>R$</span><input class="input input-sm" inputmode="decimal" data-meta="project|' + attr(p.key) + '|charged" value="' + attr(moneyValue(charged)) + '" placeholder="0"></span></td>' +
        '<td class="num">' + (perHour != null ? M.fmtMoney(perHour) + "/h" : "—") + '</td>' +
        '<td colspan="2" class="muted small">Pagamento e entrega ficam na linha do projeto.</td>' +
        '<td class="num rt-actions-cell">' + saveCancelBtns("project-save") + '</td></tr>';
      var fcName = p.clientKey ? (fixedClientById(p.clientKey) || {}).name : null;
      var clientPill = fcName ? ' <span class="pill is-live">Cliente fixo: ' + esc(fcName) + '</span>'
        : (p.clientName ? ' <span class="pill">Freela: ' + esc(p.clientName) + '</span>' : '');
      var svcPill = p.serviceName ? ' <span class="pill">' + esc(p.serviceName) + '</span>' : '';
      var datePill = (p.startDate || p.dueDate)
        ? ' <span class="pill">' + esc(p.startDate ? fmtDateKey(p.startDate) : "—") + " → " + esc(p.dueDate ? fmtDateKey(p.dueDate) : "—") + '</span>' : '';
      var paidRec = d.state.meta['project|' + p.key + '|paid'];
      var paidAtRec = d.state.meta['project|' + p.key + '|paidAt'];
      var deliveredRec = d.state.meta['project|' + p.key + '|deliveredAt'];
      return '<tr class="is-link rt-project-row" data-rt-row-open="' + attr(p.key) + '">' + selCell("projects", p.key) + '<td class="name">' + esc(p.name) +
        (p.status === "completed" ? ' <span class="pill">Concluído</span>' : '') + clientPill + svcPill + datePill +
        '</td><td>' + pipelineSelect(d, p.key) + '</td><td class="num rt-tempo-cell">' + M.fmtHM(total) + stageDetail + '</td><td class="num muted">' + recs +
        '</td><td><span class="money rt-charged"><span>R$</span><input class="input input-sm" inputmode="decimal" data-meta="project|' + attr(p.key) + '|charged" value="' + attr(moneyValue(charged)) + '" placeholder="0"></span></td><td class="num">' + (perHour != null ? M.fmtMoney(perHour) + "/h" : "—") +
        '</td><td class="rt-status-cell"><button type="button" class="btn btn-sm rt-status-btn" data-rt-action="toggle-paid" data-key="' + attr(p.key) + '">' + projectPaymentLabel(p, Boolean(paidRec && paidRec.value), paidAtRec && paidAtRec.value) + '</button></td>' +
        '<td class="rt-status-cell"><button type="button" class="btn btn-sm rt-status-btn" data-rt-action="toggle-delivered" data-key="' + attr(p.key) + '">' + (deliveredRec && deliveredRec.value ? 'Entregue em ' + fmtDateKey(deliveredRec.value) : 'Entregar') + '</button></td>' +
        '<td class="num rt-actions-cell"><button type="button" class="btn btn-sm" data-rt-action="project-edit" data-key="' + attr(p.key) + '">Editar</button> ' +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="delete-project" data-key="' + attr(p.key) + '" data-name="' + attr(p.name) + '">Excluir</button></td></tr>';
    }).join("");
    return '<div class="head"><h1>Projetos</h1></div>' +
      '<div class="card"><h2>Todos os projetos</h2>' + selToolbar("projects") +
      '<div class="rt-selbar"><button type="button" class="btn btn-sm" data-rt-action="pipeline-stages-edit">Editar etapas do pipeline</button></div>' +
      '<div class="rt-table-wrap"><table class="table rt-projects-table"><thead><tr>' + selHead("projects") + '<th>Projeto</th><th>Pipeline</th><th class="num">Tempo</th><th class="num">Registros</th><th>Quanto você cobrou</th><th class="num">Sua hora</th><th>Pagamento</th><th>Entrega</th><th class="num">Ações</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="9" class="muted table-empty">Nenhum projeto criado ainda.</td></tr>') +
      '</tbody></table></div><p class="muted small">Clique na linha para abrir o projeto. Excluir um projeto apaga também os registros de tempo dele. Use para limpar projetos de teste.</p></div>';
  }

  /* Indicadores do topo (desenho do Ruan): pílulas/cards lado a lado.
     Custos: valor da hora, piso, mínimo saudável, ideal — só leitura,
     o custo da hora é o único valor não editável do app.
     Equipamentos: valor total, depreciação, média de vida útil. */
  function statPill(label, value, sub) {
    return '<div class="rt-stat"><div class="rt-stat-label">' + esc(label) + '</div>' +
      '<div class="rt-stat-value">' + value + '</div>' +
      (sub ? '<div class="rt-stat-sub">' + sub + '</div>' : '') + '</div>';
  }
  function moneyPerHour(v) { return v == null ? '—' : M.fmtMoney(v) + '/h'; }

  /* Demandas (0.3.2.11): fila de entrega lida dos próprios Projetos, sem
     entidade duplicada. Ordenada pela data de entrega: atrasadas, hoje,
     próximas e sem data. Entregue/concluído sai da fila. */
  function viewDemands() {
    var d = data();
    var today = M.dayKey(Date.now());
    var list = (window.TTLocal ? window.TTLocal.projects() : []).filter(function (p) {
      if (p.status === "completed") return false;
      if ((d.state.meta["project|" + p.key + "|deliveredAt"] || {}).value) return false;
      if (M.getMeta(d.state, "project", p.key, "status") === "entregue") return false;
      return true;
    });
    function groupOf(p) {
      if (!p.dueDate) return "sem-data";
      if (p.dueDate < today) return "atrasadas";
      if (p.dueDate === today) return "hoje";
      return "proximas";
    }
    var groups = [["atrasadas", "Atrasadas"], ["hoje", "Hoje"], ["proximas", "Próximas"], ["sem-data", "Sem data"]];
    var html = '<div class="head"><h1>Demandas</h1></div>' +
      '<p class="muted small">Fila ordenada pela data de entrega. Início é quando o material chegou; entregue sai da fila.</p>';
    groups.forEach(function (g) {
      var rows = list.filter(function (p) { return groupOf(p) === g[0]; })
        .sort(function (a, b) { return String(a.dueDate || "9999") < String(b.dueDate || "9999") ? -1 : 1; })
        .map(function (p) {
          var charged = M.chargedOf(d.state, p.key);
          var paid = d.state.meta["project|" + p.key + "|paid"];
          var client = p.clientKey ? ((fixedClientById(p.clientKey) || {}).name || "") : (p.clientName || "");
          return '<tr class="is-link rt-project-row" data-rt-row-open="' + attr(p.key) + '"><td class="name">' + esc(p.name) +
            (client ? ' <span class="pill">' + esc(client) + '</span>' : '') +
            (p.serviceName ? ' <span class="pill">' + esc(p.serviceName) + '</span>' : '') +
            '</td><td>' + pipelineSelect(d, p.key) + '</td>' +
            '<td class="num">' + fmtDateKey(p.startDate) + '</td>' +
            '<td class="num">' + fmtDateKey(p.dueDate) + '</td>' +
            '<td class="num">' + (charged != null ? M.fmtMoney(charged) : "—") + '</td>' +
            '<td>' + projectPaymentLabel(p, Boolean(paid && paid.value), (d.state.meta["project|" + p.key + "|paidAt"] || {}).value) + '</td></tr>';
        }).join("");
      html += '<div class="card"><h2>' + g[1] + '</h2><div class="rt-table-wrap"><table class="table"><thead><tr><th>Projeto</th><th>Pipeline</th><th class="num">Início / material</th><th class="num">Entrega</th><th class="num">Quanto você cobrou</th><th>Pagamento</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6" class="muted table-empty">Nada aqui.</td></tr>') +
        '</tbody></table></div></div>';
    });
    return html;
  }

  /* --- Financeiro novo (0.3.2.18): Método 4D, Variáveis, Custos Fixos ---
     Divisão só do que entra de projeto; receita variável não divide.
     Banco próprio: saldo acumulado por divisão, entrada automática ao
     marcar pago/recebido, retirada anotada no próprio banco. */
  var DIVISIONS = [
    { id: "das", label: "DAS", color: "#FB3640" },
    { id: "reserva", label: "Reserva", color: "#3B82C4" },
    { id: "lucro", label: "Lucro", color: "#8E8E99" },
    { id: "prolabore", label: "Pró-labore", color: "#F2F2F2" }
  ];
  function divisionLabel(id) {
    var d = DIVISIONS.find(function (x) { return x.id === id; });
    return d ? d.label : id;
  }
  // Dinheiro com centavos nas telas novas (divisão e contas fecham no centavo).
  function fmtCents(v) {
    if (v == null || !isFinite(v)) return "—";
    try {
      return "R$ " + Number(v).toLocaleString(window.RTI18N ? RTI18N.locale() : "pt-BR",
        { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    } catch (e) { return "R$ " + Number(v).toFixed(2); }
  }
  function pctText(v) { return numVal(Math.round(Number(v) * 100) / 100) + "%"; }
  function finMonth(view) {
    var key = "rt.finMonth." + view;
    try {
      var saved = JSON.parse(sessionStorage.getItem(key) || "null");
      if (saved && typeof saved.y === "number" && typeof saved.m === "number") return saved;
    } catch (e) {}
    var n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  }
  function setFinMonth(view, mm) {
    try { sessionStorage.setItem("rt.finMonth." + view, JSON.stringify(mm)); } catch (e) {}
  }
  function monthNav(view, mm) {
    var prev = shiftMonth(mm, -1), next = shiftMonth(mm, 1);
    return '<div class="cal-nav rt-month-nav">' +
      '<button type="button" class="icon-btn" data-action="fin-month" data-view="' + view + '" data-month="' + ymKey(prev.y, prev.m) + '" aria-label="Mês anterior">‹</button>' +
      '<strong>' + esc(cap(fmtMonth.format(new Date(mm.y, mm.m, 1)))) + '</strong>' +
      '<button type="button" class="icon-btn" data-action="fin-month" data-view="' + view + '" data-month="' + ymKey(next.y, next.m) + '" aria-label="Próximo mês">›</button>' +
      '<input type="month" class="input input-sm rt-month-input" data-action="fin-month-input" data-view="' + view + '" value="' + ymKey(mm.y, mm.m) + '" aria-label="Escolher mês"></div>';
  }
  function todayKey() { return M.dayKey(Date.now()); }
  function defaultEntryDate(mm) {
    var n = new Date();
    if (mm.y === n.getFullYear() && mm.m === n.getMonth()) return todayKey();
    return ymKey(mm.y, mm.m) + "-01";
  }
  function variableTotals(ym) {
    var list = window.TTLocal && TTLocal.variableEntries ? TTLocal.variableEntries() : [];
    var month = list.filter(function (e) { return e.date.slice(0, 7) === ym; });
    var rec = month.filter(function (e) { return e.type === "receita"; })
      .reduce(function (a, e) { return a + (Number(e.value) || 0); }, 0);
    var des = month.filter(function (e) { return e.type === "despesa"; })
      .reduce(function (a, e) { return a + (Number(e.value) || 0); }, 0);
    return { list: month, receitas: rec, despesas: des, saldo: rec - des };
  }
  function costsMonthTotals(ym) {
    var costs = window.TTLocal && TTLocal.costs ? TTLocal.costs() : [];
    var total = 0, pago = 0;
    costs.forEach(function (c) {
      var st = TTLocal.costMonthState(c, ym);
      total += st.value;
      if (st.status === "pago") pago += st.value;
    });
    return { total: total, pago: pago, pendente: total - pago };
  }
  function viewVariables() {
    var mm = finMonth("variaveis");
    var ym = ymKey(mm.y, mm.m);
    var t = variableTotals(ym);
    var rows = t.list.slice().sort(function (a, b) {
      return a.date === b.date ? String(b.id).localeCompare(String(a.id)) : (a.date < b.date ? 1 : -1);
    }).map(function (e) {
      if (isEditing("variables", e.id)) return '<tr class="rt-editing-row">' +
        '<td><label class="rt-field"><span>Nome do lugar, pessoa, etc.</span><input id="rt-edit-name" class="input" value="' + attr(e.name) + '"></label></td>' +
        '<td><label class="rt-field"><span>Data</span><input id="rt-edit-date" type="date" class="input" value="' + attr(e.date) + '"></label></td>' +
        '<td><label class="rt-field"><span>Tipo</span><select id="rt-edit-type" class="select">' +
        '<option value="receita"' + (e.type === "receita" ? " selected" : "") + '>Receita</option>' +
        '<option value="despesa"' + (e.type === "despesa" ? " selected" : "") + '>Despesa</option></select></label></td>' +
        '<td><label class="rt-field"><span>Valor</span><span class="money"><span>R$</span><input id="rt-edit-value" class="input" inputmode="decimal" value="' + attr(moneyValue(e.value)) + '"></span></label></td>' +
        '<td class="num">' + saveCancelBtns("var-save") + '</td></tr>';
      return '<tr><td class="name">' + esc(e.name) + '</td><td class="muted">' + esc(fmtDateKey(e.date)) + '</td>' +
        '<td><select class="select rt-inline-select" data-var-type="' + attr(e.id) + '" aria-label="Tipo">' +
        '<option value="receita"' + (e.type === "receita" ? " selected" : "") + '>Receita</option>' +
        '<option value="despesa"' + (e.type === "despesa" ? " selected" : "") + '>Despesa</option></select></td>' +
        '<td class="num ' + (e.type === "receita" ? "rt-pos" : "rt-neg") + '">' + (e.type === "receita" ? "+ " : "− ") + fmtCents(e.value) + '</td>' +
        '<td class="num">' + editBtn("variables", e.id) +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="var-delete" data-id="' + attr(e.id) + '" data-name="' + attr(e.name) + '">Excluir</button></td></tr>';
    }).join("");
    var stats = '<div class="rt-stats rt-stats-3">' +
      statPill("Receitas do mês", fmtCents(t.receitas), "receita variável não divide no Método 4D") +
      statPill("Despesas do mês", fmtCents(t.despesas), "despesa avulsa do mês") +
      statPill("Saldo variáveis", fmtCents(t.saldo), "receitas menos despesas") + '</div>';
    return '<div class="head"><h1>Variáveis</h1><span class="spacer"></span>' + monthNav("variaveis", mm) + '</div>' + stats +
      '<div class="card"><h2>Variáveis</h2>' +
      '<p class="muted small">Receita sem vínculo com projeto e despesa avulsa. Não entra na divisão do Método 4D.</p>' +
      '<div class="rt-fin-form">' +
      '<label class="rt-field rt-field-name"><span>Nome do lugar, pessoa, etc.</span><input id="rt-var-name" class="input" placeholder="Ex.: Mercado, cliente avulso, Uber"></label>' +
      '<label class="rt-field"><span>Valor</span><span class="money"><span>R$</span><input id="rt-var-value" class="input" inputmode="decimal" placeholder="0,00"></span></label>' +
      '<label class="rt-field"><span>Tipo</span><select id="rt-var-type" class="select"><option value="receita">Receita</option><option value="despesa">Despesa</option></select></label>' +
      '<label class="rt-field"><span>Data</span><input id="rt-var-date" type="date" class="input" value="' + defaultEntryDate(mm) + '"></label>' +
      '<button type="button" class="btn btn-primary rt-cost-add" data-rt-action="var-add">Adicionar</button></div>' +
      '<div class="rt-table-wrap"><table class="table"><thead><tr><th>Nome</th><th>Data</th><th>Tipo</th><th class="num">Valor</th><th class="num">Ações</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="muted table-empty">Nenhum lançamento variável neste mês.</td></tr>') +
      '</tbody></table></div></div>';
  }
  function ledgerInRange(ledger, from, to) {
    var fromKey = from != null ? M.dayKey(from) : null;
    var toKey = to != null ? M.dayKey(to) : null;
    return ledger.filter(function (e) {
      if (fromKey && e.date < fromKey) return false;
      if (toKey && e.date >= toKey) return false;
      return true;
    });
  }
  function method4dCard(r) {
    var L = window.TTLocal;
    var pcts = L && L.method4dPercents ? L.method4dPercents() : { das: 5, reserva: 10, lucro: 20, prolabore: 65 };
    var ledger = L && L.method4dLedger ? L.method4dLedger() : [];
    var balances = L && L.method4dBalances ? L.method4dBalances(ledger) : { das: 0, reserva: 0, lucro: 0, prolabore: 0 };
    var period = ledgerInRange(ledger, r.from, r.to);
    var entradas = period.filter(function (e) { return e.kind === "entrada"; });
    var retiradas = period.filter(function (e) { return e.kind === "retirada"; });
    var sumPct = DIVISIONS.reduce(function (a, d) { return a + (Number(pcts[d.id]) || 0); }, 0);
    var periodSplit = { das: 0, reserva: 0, lucro: 0, prolabore: 0 };
    var periodBase = 0;
    entradas.forEach(function (e) {
      periodBase += Number(e.amount) || 0;
      DIVISIONS.forEach(function (d) { periodSplit[d.id] += Number(e.splits && e.splits[d.id]) || 0; });
    });
    var stats = '<div class="rt-stats rt-stats-4">' + DIVISIONS.map(function (d) {
      return statPill(d.label, fmtCents(periodSplit[d.id]),
        pctText(pcts[d.id]) + ' do recebido · saldo acumulado ' + fmtCents(balances[d.id]));
    }).join("") + '</div>';
    var bar = '<div class="rt-4d-bar" aria-hidden="true">' + DIVISIONS.map(function (d) {
      var w = sumPct > 0 ? (Number(pcts[d.id]) || 0) / sumPct * 100 : 0;
      return '<span style="width:' + w.toFixed(2) + '%;background:' + d.color + '"></span>';
    }).join("") + '</div>' +
      '<div class="rt-4d-legend">' + DIVISIONS.map(function (d) {
        return '<span><i style="background:' + d.color + '"></i><span>' + esc(d.label) + '</span> ' + pctText(pcts[d.id]) + '</span>';
      }).join("") + '</div>';
    var warn = Math.abs(sumPct - 100) > 0.001
      ? '<p class="rt-4d-warn">A soma dos percentuais está em ' + pctText(sumPct) + '. Precisa fechar 100% para dividir todo o recebido. Ajuste em Configurações.</p>' : '';
    var entradaRows = entradas.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (e) {
      return '<tr><td class="name">' + esc(e.label || "Projeto") + '</td><td class="muted">' + esc(fmtDateKey(e.date)) + '</td>' +
        '<td class="num">' + fmtCents(e.amount) + '</td>' +
        DIVISIONS.map(function (d) { return '<td class="num">' + fmtCents(e.splits && e.splits[d.id]) + '</td>'; }).join("") + '</tr>';
    }).join("");
    var retiradaRows = retiradas.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (e) {
      if (isEditing("withdrawals", e.id)) return '<tr class="rt-editing-row">' +
        '<td><label class="rt-field"><span>Divisão</span><select id="rt-edit-division" class="select">' +
        DIVISIONS.map(function (d) { return '<option value="' + d.id + '"' + (e.division === d.id ? " selected" : "") + '>' + esc(d.label) + '</option>'; }).join("") +
        '</select></label></td>' +
        '<td><label class="rt-field"><span>Data</span><input id="rt-edit-date" type="date" class="input" value="' + attr(e.date) + '"></label></td>' +
        '<td><label class="rt-field"><span>Motivo</span><input id="rt-edit-name" class="input" value="' + attr(e.reason || "") + '"></label></td>' +
        '<td><label class="rt-field"><span>Valor</span><span class="money"><span>R$</span><input id="rt-edit-value" class="input" inputmode="decimal" value="' + attr(moneyValue(e.amount)) + '"></span></label></td>' +
        '<td class="num">' + saveCancelBtns("withdrawal-save") + '</td></tr>';
      return '<tr><td class="name">' + esc(divisionLabel(e.division)) + '</td><td class="muted">' + esc(fmtDateKey(e.date)) + '</td>' +
        '<td>' + esc(e.reason || "—") + '</td><td class="num rt-neg">− ' + fmtCents(e.amount) + '</td>' +
        '<td class="num">' + editBtn("withdrawals", e.id) +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="withdrawal-delete" data-id="' + attr(e.id) + '">Excluir</button></td></tr>';
    }).join("");
    // Histórico por mês/ano: todos os meses com movimento no banco.
    var byMonth = {};
    ledger.forEach(function (e) {
      var ym = e.date.slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = { base: 0, das: 0, reserva: 0, lucro: 0, prolabore: 0, retiradas: 0 };
      if (e.kind === "entrada") {
        byMonth[ym].base += Number(e.amount) || 0;
        DIVISIONS.forEach(function (d) { byMonth[ym][d.id] += Number(e.splits && e.splits[d.id]) || 0; });
      } else byMonth[ym].retiradas += Number(e.amount) || 0;
    });
    var historyRows = Object.keys(byMonth).sort().reverse().map(function (ym) {
      var h = byMonth[ym], p = ym.split("-");
      return '<tr><td class="name">' + esc(cap(fmtMonth.format(new Date(Number(p[0]), Number(p[1]) - 1, 1)))) + '</td>' +
        '<td class="num">' + fmtCents(h.base) + '</td>' +
        DIVISIONS.map(function (d) { return '<td class="num">' + fmtCents(h[d.id]) + '</td>'; }).join("") +
        '<td class="num">' + fmtCents(h.retiradas) + '</td></tr>';
    }).join("");
    var retiradaTotal = retiradas.reduce(function (a, e) { return a + (Number(e.amount) || 0); }, 0);
    return '<div class="card"><h2>Método 4D</h2>' +
      '<p class="muted small">Divisão do recebido de projetos no período selecionado. Receita variável não divide. ' +
      'A entrada nasce quando você marca o projeto ou cliente fixo como pago/recebido em dinheiro; permuta não divide e misto divide só a parte em dinheiro. ' +
      'Recebimentos passados não foram divididos retroativamente.</p>' +
      '<p class="muted small"><span>Dividido no período</span>: ' + fmtCents(periodBase) +
      ' · ' + fmtCents(retiradaTotal) + ' <span>em retiradas no período</span>.</p>' + warn + stats + bar +
      '<h3 class="rt-card-sub">Retirada</h3>' +
      '<div class="rt-fin-form rt-4d-form">' +
      '<label class="rt-field"><span>Divisão</span><select id="rt-wd-division" class="select">' +
      DIVISIONS.map(function (d) { return '<option value="' + d.id + '">' + esc(d.label) + '</option>'; }).join("") + '</select></label>' +
      '<label class="rt-field"><span>Valor</span><span class="money"><span>R$</span><input id="rt-wd-value" class="input" inputmode="decimal" placeholder="0,00"></span></label>' +
      '<label class="rt-field rt-field-name"><span>Motivo</span><input id="rt-wd-reason" class="input" placeholder="Ex.: paguei o DAS do mês"></label>' +
      '<label class="rt-field"><span>Data</span><input id="rt-wd-date" type="date" class="input" value="' + todayKey() + '"></label>' +
      '<button type="button" class="btn btn-primary rt-cost-add" data-rt-action="withdrawal-add">Lançar retirada</button></div>' +
      '<div class="rt-table-wrap"><table class="table"><thead><tr><th>Retirada de</th><th>Data</th><th>Motivo</th><th class="num">Valor</th><th class="num">Ações</th></tr></thead><tbody>' +
      (retiradaRows || '<tr><td colspan="5" class="muted table-empty">Nenhuma retirada neste período.</td></tr>') +
      '</tbody></table></div>' +
      '<h3 class="rt-card-sub">Entradas divididas</h3>' +
      '<div class="rt-table-wrap"><table class="table"><thead><tr><th>Recebido de</th><th>Data</th><th class="num">Recebido</th>' +
      DIVISIONS.map(function (d) { return '<th class="num">' + esc(d.label) + '</th>'; }).join("") +
      '</tr></thead><tbody>' +
      (entradaRows || '<tr><td colspan="7" class="muted table-empty">Nenhum recebimento de projeto dividido neste período.</td></tr>') +
      '</tbody></table></div>' +
      '<p class="muted small">Entrada dividida não se edita à mão: desmarcar o pago do projeto estorna a entrada; mudar o valor cobrado com o projeto pago recalcula a divisão.</p>' +
      '<h3 class="rt-card-sub">Histórico por mês</h3>' +
      '<div class="rt-table-wrap"><table class="table"><thead><tr><th>Mês</th><th class="num">Recebido de projetos</th>' +
      DIVISIONS.map(function (d) { return '<th class="num">' + esc(d.label) + '</th>'; }).join("") +
      '<th class="num">Retiradas</th></tr></thead><tbody>' +
      (historyRows || '<tr><td colspan="7" class="muted table-empty">O banco do Método 4D ainda está vazio.</td></tr>') +
      '</tbody></table></div></div>';
  }
  function monthGlanceCard() {
    var n = new Date();
    var ym = ymKey(n.getFullYear(), n.getMonth());
    var mc = summaryCalc(new Date(n.getFullYear(), n.getMonth(), 1).getTime(),
      new Date(n.getFullYear(), n.getMonth() + 1, 1).getTime());
    var vt = variableTotals(ym);
    var ct = costsMonthTotals(ym);
    return '<div class="card"><h2>O mês em uma olhada</h2>' +
      '<div class="rt-stats rt-stats-3 rt-glance">' +
      statPill("Recebido de projetos", fmtCents(mc.faturado), "dinheiro recebido neste mês") +
      statPill("Saldo variáveis", fmtCents(vt.saldo), "receitas menos despesas variáveis") +
      statPill("Custos fixos pendentes", fmtCents(ct.pendente), "ainda não pagos neste mês") +
      '</div></div>';
  }

  /* Custos Fixos é um só (0.3.2.18): esta aba continua precificando a
     hora e ganha vencimento + Pago/Pendente por mês, repetindo todo mês
     com histórico preservado. Mês pago guarda o valor daquele mês. */
  function viewCosts() {
    var s = settings();
    var costs = window.TTLocal && window.TTLocal.costs ? window.TTLocal.costs() : [];
    var monthly = monthlyCosts();
    var lv = priceLevels();
    var mm = finMonth("custos");
    var ym = ymKey(mm.y, mm.m);
    var now = new Date();
    var curYm = ymKey(now.getFullYear(), now.getMonth());
    var totals = costsMonthTotals(ym);
    var costCats = ["Assinaturas e programas","Equipamentos","Internet e telefone","Impostos e MEI","Transporte","Alimentação","Marketing","Outros"];
    var costRows = costs.map(function(c){
      var st = TTLocal.costMonthState(c, ym);
      if (isEditing("costs", c.id)) return '<tr class="rt-editing-row">' + selCell("costs", c.id) +
        '<td><label class="rt-field"><span>Nome do custo</span><input id="rt-edit-name" class="input" value="' + attr(c.name) + '"></label></td>' +
        '<td><label class="rt-field"><span>Categoria</span><select id="rt-edit-category" class="select">' + costCats.map(function(cat){ return '<option' + (cat===(c.category||"Outros") ? ' selected' : '') + '>' + esc(cat) + '</option>'; }).join("") + '</select></label></td>' +
        '<td><label class="rt-field"><span>Valor</span><span class="money"><span>R$</span><input id="rt-edit-value" class="input" inputmode="decimal" value="' + attr(moneyValue(c.value)) + '"></span></label></td>' +
        '<td><label class="rt-field"><span>Período</span><select id="rt-edit-period" class="select"><option value="month"' + (c.period!=="year" ? ' selected' : '') + '>por mês</option><option value="year"' + (c.period==="year" ? ' selected' : '') + '>por ano</option></select></label></td>' +
        '<td><label class="rt-field"><span>Vence dia</span><input id="rt-edit-dueday" class="input" inputmode="numeric" placeholder="—" value="' + attr(c.dueDay != null ? c.dueDay : "") + '"></label></td>' +
        '<td class="muted">' + (st.status === "pago" ? "Pago" : "Pendente") + '</td>' +
        '<td class="num">' + saveCancelBtns("cost-save") + '</td></tr>';
      var cadastroMonthly = c.period === "year" ? Number(c.value) / 12 : Number(c.value);
      var valueNote = Math.abs(st.value - cadastroMonthly) > 0.004
        ? '<div class="muted small">valor pago neste mês · cadastro ' + fmtCents(cadastroMonthly) + '/mês</div>' : '';
      var late = st.status !== "pago" && c.dueDay != null &&
        (ym < curYm || (ym === curYm && Number(c.dueDay) < now.getDate()));
      var venc = c.dueDay != null
        ? '<span class="' + (late ? "rt-neg" : "muted") + '">dia ' + esc(c.dueDay) + (late ? " · vencido" : "") + '</span>'
        : '<span class="muted">—</span>';
      return '<tr>' + selCell("costs", c.id) + '<td class="name">' + esc(c.name) + '</td><td><span class="pill">' + esc(c.category || "Outros") + '</span></td>' +
        '<td class="num">' + fmtCents(st.value) + valueNote + '</td>' +
        '<td class="muted">' + (c.period === "year" ? "por ano" : "por mês") + '</td>' +
        '<td>' + venc + '</td>' +
        '<td><select class="select rt-inline-select" data-cost-status="' + attr(c.id) + '" data-month="' + ym + '" aria-label="Situação">' +
        '<option value="pendente"' + (st.status !== "pago" ? " selected" : "") + '>Pendente</option>' +
        '<option value="pago"' + (st.status === "pago" ? " selected" : "") + '>Pago</option></select></td>' +
        '<td class="num">' + editBtn("costs", c.id) + '<button type="button" class="btn btn-sm btn-danger" data-rt-action="delete-cost" data-id="' + attr(c.id) + '">Excluir</button></td></tr>';
    }).join("");
    var byCategory = {};
    costs.forEach(function(c){
      var cat = c.category || "Outros";
      byCategory[cat] = (byCategory[cat] || 0) + (c.period === "year" ? Number(c.value)/12 : Number(c.value));
    });
    var categoryTotals = Object.keys(byCategory).length ?
      '<p class="muted small">' + Object.keys(byCategory).sort().map(function(cat){
        return esc(cat) + ': ' + M.fmtMoney(byCategory[cat]) + '/mês';
      }).join(' · ') + '</p>' : '';
    var stats = '<div class="rt-stats rt-stats-4">' +
      statPill("Valor da hora", moneyPerHour(computedRate()),
        computedRate() != null ? M.fmtMoney(monthlyTotal()) + '/mês ÷ ' + hoursMonth() + 'h faturáveis' : 'Preencha os custos abaixo') +
      statPill("Valor do piso", moneyPerHour(lv && lv.piso), 'Empate: abaixo disso você paga para trabalhar') +
      statPill("Mínimo saudável", moneyPerHour(lv && lv.saudavel), lv ? '+30% · meia diária ' + M.fmtMoney(lv.saudavel*4) + ' · diária ' + M.fmtMoney(lv.saudavel*8) : '+30% sobre o piso') +
      statPill("Ideal", moneyPerHour(lv && lv.ideal), lv ? '+50% · meia diária ' + M.fmtMoney(lv.ideal*4) + ' · diária ' + M.fmtMoney(lv.ideal*8) : '+50% sobre o piso') +
      '</div>';
    /* Insumos do cálculo, compactos e discretos dentro do bloco:
       horas faturáveis, pró-labore e objetivo continuam editáveis. */
    var inputs = '<div class="rt-cost-inputs">' +
      '<label class="rt-field"><span>Horas faturáveis/mês</span><input class="input" inputmode="decimal" data-meta="user|me|hoursMonth" value="' + attr(hoursMonth()) + '" placeholder="88"></label>' +
      '<label class="rt-field"><span>Pró-labore mensal</span><span class="money"><span>R$</span><input class="input" inputmode="decimal" data-meta="user|me|proLabore" value="' + attr(moneyValue(s.proLabore)) + '" placeholder="0"></span></label>' +
      '<label class="rt-field"><span>Objetivo de valor da hora</span><span class="money"><span>R$</span><input class="input" inputmode="decimal" data-meta="user|me|goal" value="' + attr(moneyValue(s.goal)) + '" placeholder="100"></span></label>' +
      '<p class="muted small rt-cost-inputs-note">Custo mensal completo: ' + M.fmtMoney(monthlyTotal()) + '/mês (operação ' + M.fmtMoney(monthly) + ' + pró-labore ' + M.fmtMoney(metaSetting("proLabore")) + ' + depreciação ' + M.fmtMoney(depreciationTotal()) + '). O valor da hora sai dessa conta e não é editável.</p>' +
      '</div>';
    var monthStats = '<div class="rt-stats rt-stats-3 rt-month-stats">' +
      statPill("Total do mês", fmtCents(totals.total), "equivalente mensal dos custos fixos") +
      statPill("Já pago", fmtCents(totals.pago), "pago neste mês") +
      statPill("Pendente", fmtCents(totals.pendente), "ainda não pago neste mês") + '</div>';
    return '<div class="head"><h1>Custos operacionais</h1><span class="spacer"></span>' + monthNav("custos", mm) + '</div>' + stats +
      '<div class="card"><h2>Custos operacionais</h2>' + inputs + monthStats +
      '<p class="muted small">Custos fixos repetem todo mês: marque Pago ou Pendente em cada mês, sem apagar o histórico. Editar o valor do cadastro não reescreve mês passado já pago.</p>' +
      '<div class="rt-cost-form rt-cost-form-6">' +
      '<label class="rt-field rt-field-name"><span>Nome do custo</span><input id="rt-cost-name" class="input" placeholder="Ex.: Premiere"></label>' +
      '<label class="rt-field"><span>Categoria</span><select id="rt-cost-category" class="select"><option>Assinaturas e programas</option><option>Equipamentos</option><option>Internet e telefone</option><option>Impostos e MEI</option><option>Transporte</option><option>Alimentação</option><option>Marketing</option><option>Outros</option></select></label>' +
      '<label class="rt-field rt-field-value"><span>Valor</span><span class="money"><span>R$</span><input id="rt-cost-value" class="input" inputmode="decimal" placeholder="0,00"></span></label>' +
      '<label class="rt-field rt-field-period"><span>Período</span><select id="rt-cost-period" class="select"><option value="month">por mês</option><option value="year">por ano</option></select></label>' +
      '<label class="rt-field"><span>Vence dia</span><input id="rt-cost-dueday" class="input" inputmode="numeric" placeholder="10"></label>' +
      '<button type="button" class="btn btn-primary rt-cost-add" data-rt-action="add-cost">Adicionar</button>' +
      '</div>' +
      selToolbar("costs") + '<div class="rt-table-wrap"><table class="table"><thead><tr>' + selHead("costs") + '<th>Custo</th><th>Categoria</th><th class="num">Valor no mês</th><th>Período</th><th>Vencimento</th><th>Situação</th><th class="num">Ações</th></tr></thead><tbody>' +
      (costRows || '<tr><td colspan="7" class="muted table-empty">Nenhum custo cadastrado ainda.</td></tr>') +
      '</tbody></table></div>' +
      categoryTotals +
      '<p><strong>Total mensal equivalente: ' + M.fmtMoney(monthly) + '/mês</strong></p></div>';
  }

  function viewEquipment() {
    var s = settings();
    var items = equipmentItems();
    var totalValue = items.reduce(function(acc,it){ return acc + (Number(it[1]) || 0); }, 0);
    var avgLife = items.length ? items.reduce(function(acc,it){ return acc + (Number(it[2]) || 0); }, 0) / items.length : null;
    var fmtNum = function(v){ return String(Math.round(v*10)/10).replace(".", ","); };
    var stats = '<div class="rt-stats rt-stats-3">' +
      statPill("Valor total", items.length ? M.fmtMoney(totalValue) : '—',
        items.length ? items.length + (items.length === 1 ? ' equipamento' : ' equipamentos') + ' no inventário' : 'Nenhum equipamento cadastrado') +
      statPill("Depreciação", M.fmtMoney(depreciationTotal()) + '/mês',
        items.length ? 'Calculada item a item, entra no valor da hora' : 'Valor manual, entra no valor da hora') +
      statPill("Média de dias útil", avgLife != null ? fmtNum(avgLife) + ' meses' : '—',
        avgLife != null ? '≈ ' + Math.round(avgLife*30) + ' dias de vida útil média' : 'Média da vida útil dos itens') +
      '</div>';
    var table = items.length ?
      selToolbar("equipment") + '<table class="table"><thead><tr>' + selHead("equipment") + '<th>Equipamento</th><th class="num">Valor</th><th class="num">Vida útil</th><th class="num">Depreciação/mês</th><th class="num">Ações</th></tr></thead><tbody>' +
      items.map(function(it,ix){
        if (isEditing("equipment", ix)) return '<tr class="rt-editing-row">'+selCell("equipment",ix)+
          '<td><label class="rt-field"><span>Nome do equipamento</span><input id="rt-edit-name" class="input" value="'+attr(it[0])+'"></label></td>'+
          '<td><label class="rt-field"><span>Valor de reposição</span><span class="money"><span>R$</span><input id="rt-edit-value" class="input" inputmode="decimal" value="'+attr(moneyValue(it[1]))+'"></span></label></td>'+
          '<td><label class="rt-field"><span>Vida útil (meses)</span><input id="rt-edit-life" class="input" inputmode="numeric" value="'+attr(it[2])+'"></label></td>'+
          '<td class="num">'+M.fmtMoney(Number(it[2])>0 ? Number(it[1])/Number(it[2]) : 0)+'</td>'+
          '<td class="num">'+saveCancelBtns("equip-save")+'</td></tr>';
        return '<tr>'+selCell("equipment",ix)+'<td class="name">'+esc(it[0])+'</td><td class="num">'+M.fmtMoney(Number(it[1]))+'</td><td class="num">'+esc(it[2])+' meses</td><td class="num">'+M.fmtMoney(Number(it[2])>0 ? Number(it[1])/Number(it[2]) : 0)+'</td><td class="num">'+editBtn("equipment",ix)+'<button type="button" class="btn btn-sm btn-danger" data-rt-action="equip-delete" data-id="'+ix+'" data-name="'+attr(it[0])+'">Excluir</button></td></tr>'; }).join("") +
      '</tbody></table>' :
      '<p class="muted">Nenhum equipamento cadastrado. Com inventário, a depreciação é calculada item a item e substitui o valor manual.</p>';
    /* Depreciação manual só quando não há inventário, discreta. */
    var manual = items.length ? '' :
      '<div class="rt-cost-inputs"><label class="rt-field"><span>Depreciação manual (R$/mês)</span><span class="money"><span>R$</span><input class="input" inputmode="decimal" data-meta="user|me|depreciation" value="' + attr(moneyValue(s.depreciation)) + '" placeholder="0"></span></label>' +
      '<p class="muted small rt-cost-inputs-note">Reserva mensal para repor seu setup enquanto não há inventário. Ao cadastrar equipamentos, a depreciação passa a ser calculada item a item.</p></div>';
    var equipForm = '<div class="rt-equip-form rt-equip-form-top">' +
      '<label class="rt-field rt-field-name"><span>Nome do equipamento</span><input id="rt-equip-name" class="input" placeholder="Ex.: Mac mini"></label>' +
      '<label class="rt-field"><span>Valor de reposição</span><span class="money"><span>R$</span><input id="rt-equip-value" class="input" inputmode="decimal" placeholder="3.000"></span></label>' +
      '<label class="rt-field"><span>Vida útil (meses)</span><input id="rt-equip-life" class="input" inputmode="numeric" value="36"></label>' +
      '<button type="button" class="btn btn-primary rt-cost-add" data-rt-action="equip-add">Adicionar</button></div>';
    return '<div class="head"><h1>Equipamentos</h1></div>' + stats +
      '<div class="card"><h2>Equipamentos</h2>' + equipForm + table + manual + '</div>';
  }

  /* Serviços: lista editável e persistida (meta user|me|services). Os 18 da
     planilha são só o ponto de partida da primeira abertura; depois tudo é
     editável. O único valor não editável do app é o custo da hora (Custos). */
  var SERVICE_SEED = [
    ["cap6","Captação","Diária Completa de Captação (6h)",8,60,"6h gravação + 2h logística/backup (sem edição)"],
    ["cap8","Captação","Diária Completa de Captação (8h)",10,60,"8h gravação + 2h logística/backup, luz e áudio + cláusula alimentação"],
    ["cap12","Captação","Diária Completa de Captação (12h)",14,60,"12h gravação + 2h logística/backup + adicional hora extra e alimentação"],
    ["cap4","Captação","Diária Completa de Captação (4h)",6,60,"4h gravação + 2h logística/backup (sem edição)"],
    ["cap6s","Captação","Diária Completa de Captação (6h) - Storymaker",8,60,"6h gravação + 2h logística/backup (sem edição)"],
    ["cap8s","Captação","Diária Completa de Captação (8h) - Storymaker",10,60,"8h gravação + 2h logística/backup, luz e áudio + cláusula alimentação"],
    ["cap12s","Captação","Diária Completa de Captação - Storymaker",14,60,"12h gravação + 2h logística/backup + adicional hora extra e alimentação"],
    ["reels-simples","Edição","Reels / TikTok Simples (até 60s)",2.5,60,"Cortes dinâmicos, legenda simples, trilha e cor básica"],
    ["reels-highlights","Edição","Reels / Highlights Dinâmico (até 90s)",4.5,60,"Sound design, speed ramps, color grading e legendas animadas"],
    ["youtube","Edição","Vídeo YouTube / Institucional (3 a 8 min)",7,60,"Decupagem de bruto longo, narrativa, letterings e mixagem"],
    ["aftermovie","Edição","Aftermovie / Casamento Documental",14,60,"Seleção minuciosa, storytelling, color grading e mixagem"],
    ["realtime-curto","Realtime","Realtime Jogo / Turno Curto (até 3h)",3,100,"Captação + 2 a 3 pílulas/Reels editados no local (urgência)"],
    ["realtime-estendido","Realtime","Realtime Turno Estendido / Torneio (6h)",6,100,"Cobertura contínua + 4 a 6 vídeos curtos + 1 resumo final"],
    ["realtime-full","Realtime","Realtime Diária Full (8h a 10h)",9,100,"Cobertura integral de evento/torneio com entregas constantes"],
    ["post-estatico","Design","Post Estático / Story Avulso",1,60,"Arte única na identidade visual (até 2 alterações)"],
    ["carrossel","Design","Carrossel Estratégico (5 a 8 lâminas)",2.5,60,"Diagramação, hierarquia de leitura e tratamento de imagem"],
    ["thumbnail","Design","Thumbnail YouTube / Capa de Vídeo",1.25,60,"Recorte, composição, luz/cor e tipografia de contraste"],
    ["pacote-social","Design","Pacote Social Media (12 artes/mês)",10,55,"3 artes/semana (mix de estáticos e carrosséis)"]
  ].map(function(a){ return {id:a[0],cat:a[1],name:a[2],hours:a[3],base:a[4],scope:a[5]}; });
  var servicesCache = null;
  /* Sem preço comercial: o valor do serviço é sempre horas × base.
     Registros antigos com o campo price são limpos na leitura. */
  function cleanService(sv){
    return {id:String(sv.id||"svc-"+Date.now()),cat:String(sv.cat||"Personalizado"),
      name:String(sv.name||"Serviço"),hours:Number(sv.hours)||0,base:Number(sv.base)||0,
      scope:String(sv.scope||"")};
  }
  function serviceList() {
    if (servicesCache) return servicesCache;
    var raw = settings().services;
    if (raw) { try {
      var parsed = JSON.parse(raw);
      servicesCache = parsed.map(cleanService);
      if (window.TTLocal && parsed.some(function(sv){ return sv && "price" in sv; }))
        window.TTLocal.setMeta("user","me","services",JSON.stringify(servicesCache));
      return servicesCache;
    } catch(e) {} }
    // Primeira abertura: semeia da planilha e migra customServices antigos.
    var list = JSON.parse(JSON.stringify(SERVICE_SEED));
    if (window.RTI18N && RTI18N.lang() !== "pt") list.forEach(function(sv){ sv.cat=RTI18N.translateText(sv.cat); sv.name=RTI18N.translateText(sv.name); sv.scope=RTI18N.translateText(sv.scope); });
    var extra = [];
    try { extra = JSON.parse(settings().customServices || "[]"); } catch(e) {}
    extra.forEach(function(c,i){
      var h = Number(c[1]) || 0, pr = Number(c[2]) || 0;
      list.push({id:"custom-"+Date.now()+"-"+i,cat:"Personalizado",name:String(c[0]||"Serviço"),hours:h,base:h>0?Math.round(pr/h*100)/100:60,scope:""});
    });
    servicesCache = list;
    if (window.TTLocal) {
      window.TTLocal.setMeta("user","me","services",JSON.stringify(list));
      if (extra.length) window.TTLocal.setMeta("user","me","customServices","[]");
    }
    return list;
  }
  function svcCalc(sv){ return (Number(sv.hours)||0) * (Number(sv.base)||0); }
  function numVal(v){ var s=String(v==null?"":v); return (window.RTI18N&&RTI18N.lang()==="en") ? s : s.replace(".",","); }

  function viewServices() {
    var sel = !!selectMode.services;
    var rows = serviceList().map(function(sv){
      function inp(field,val,cls,mode){ return '<input class="rt-svc-in '+(cls||"")+'" inputmode="'+(mode||"text")+'" data-svc-id="'+attr(sv.id)+'" data-svc-field="'+field+'" value="'+attr(val)+'" aria-label="'+field+'">'; }
      function area(field,val,cls){ var rows = Math.min(4, Math.max(1, Math.ceil(String(val||"").length/(field==="scope"?40:34)))); return '<textarea class="rt-svc-in rt-svc-area '+(cls||"")+'" rows="'+rows+'"'+(field==="scope"?' placeholder="Escopo incluso"':'')+' data-svc-id="'+attr(sv.id)+'" data-svc-field="'+field+'" aria-label="'+field+'">'+esc(val)+'</textarea>'; }
      return '<tr>'+selCell("services",sv.id)+
      '<td class="rt-svc-catcell">'+inp("cat",sv.cat,"rt-svc-cat")+'</td>'+
      '<td class="rt-svc-main">'+area("name",sv.name,"rt-svc-name")+
        (sv.scope ? area("scope",sv.scope,"rt-svc-scope") : area("scope","","rt-svc-scope rt-svc-scope-empty"))+'</td>'+
      '<td class="num"><span class="rt-svc-numwrap">'+inp("hours",numVal(sv.hours),"rt-svc-num","decimal")+'<span class="rt-svc-suffix">h</span></span></td>'+
      '<td class="num"><span class="rt-svc-numwrap"><span class="rt-svc-prefix">R$</span>'+inp("base",numVal(sv.base),"rt-svc-num","decimal")+'</span></td>'+
      '<td class="num rt-svc-value" data-svc-calc="'+attr(sv.id)+'">'+M.fmtMoney(svcCalc(sv))+'</td>'+
      '<td class="num rt-svc-actions"><button type="button" class="btn btn-sm" data-rt-action="service-edit" data-id="'+attr(sv.id)+'">Editar</button> <button type="button" class="btn btn-sm btn-danger" data-rt-action="service-delete" data-id="'+attr(sv.id)+'" data-name="'+attr(sv.name)+'">Excluir</button></td></tr>';
    }).join("");
    var cols = (sel ? '<col class="rt-col-sel">' : '') +
      '<col class="rt-col-cat"><col><col class="rt-col-hours"><col class="rt-col-base"><col class="rt-col-value"><col class="rt-col-actions">';
    var newServiceCard = '<div class="card"><h2>Novo serviço</h2><div class="rt-form-grid">' +
    '<label class="rt-field"><span>Categoria</span><input id="rt-newsvc-cat" class="input" placeholder="Ex.: Edição"></label>' +
    '<label class="rt-field rt-span2"><span>Nome do serviço</span><input id="rt-newsvc-name" class="input" placeholder="Ex.: Cobertura de casamento 6h"></label>' +
    '<label class="rt-field"><span>Horas estimadas</span><input id="rt-newsvc-hours" class="input" inputmode="decimal" placeholder="4"></label>' +
    '<label class="rt-field"><span>Base hora (R$)</span><input id="rt-newsvc-base" class="input" inputmode="decimal" value="60"></label>' +
    '<label class="rt-field rt-span2"><span>Escopo incluso</span><input id="rt-newsvc-scope" class="input" placeholder="O que está incluído"></label>' +
    '<div class="rt-field"><span>Valor calculado</span><div class="rt-svc-preview" id="rt-newsvc-calc">horas × base</div></div>' +
    '</div><button type="button" class="btn btn-primary" data-rt-action="service-add">Adicionar serviço</button></div>';
    return '<div class="head"><h1>Serviços</h1></div>' + newServiceCard +
    '<div class="card rt-svc-card"><h2>Tabela de serviços avulsos</h2>' +
    '<p class="muted small rt-svc-intro">O valor de cada serviço é <strong>horas estimadas × base hora</strong>. Categoria, nome, escopo, horas e base são editáveis direto na tabela: edite um campo e saia dele para salvar.</p>' +
    selToolbar("services") +
    '<div class="rt-table-wrap"><table class="table rt-svc-table"><colgroup>'+cols+'</colgroup><thead><tr>' + selHead("services") +
    '<th>Categoria</th><th>Serviço</th><th class="num">Horas est.</th><th class="num">Base hora</th><th class="num">Valor calculado</th><th class="num"><span class="rt-sr">Ações</span></th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="'+(sel?7:6)+'" class="muted table-empty">Nenhum serviço. Crie o primeiro acima.</td></tr>') +
    '</tbody></table></div></div>';
  }

  function viewQuote() {
    var opts = serviceList().map(function(sv,i){ return '<option value="'+i+'">'+esc(sv.name)+' — '+M.fmtMoney(svcCalc(sv))+' ('+numVal(sv.hours)+'h)</option>'; }).join("");
    var lv = priceLevels();
    return '<div class="head"><h1>Orçamento</h1></div>' +
    '<div class="card"><h2>Calcular orçamento</h2><div class="rt-form-grid">' +
    '<label class="rt-field rt-span2"><span>Cliente / projeto</span><input id="rt-quote-name" class="input" placeholder="Nome do cliente ou projeto"></label>' +
    '<label class="rt-field rt-span2"><span>Serviço</span><select id="rt-quote-service" class="select">'+opts+'</select><span class="rt-hint">Da sua aba Serviços: valor calculado de horas estimadas × base hora.</span></label>' +
    '<label class="rt-field"><span>Quantidade</span><input id="rt-quote-qty" class="input" inputmode="numeric" value="1"></label>' +
    '<label class="rt-field"><span>Urgência (%)</span><input id="rt-quote-urgency" class="input" inputmode="numeric" value="0"><span class="rt-hint">Entrega em menos de 48h: sua regra é +30% a +50%.</span></label>' +
    '<label class="rt-field"><span>Custos extras (R$)</span><input id="rt-quote-extras" class="input" inputmode="decimal" value="0"><span class="rt-hint">Deslocamento, alimentação, equipe.</span></label>' +
    '<label class="rt-field"><span>Desconto (%)</span><input id="rt-quote-discount" class="input" inputmode="numeric" value="0"></label>' +
    '<div class="rt-field rt-span2"><span>Adicionais da sua regra</span><span class="rt-checks"><label><input type="checkbox" id="rt-quote-revision"> Alteração extra +20%</label><label><input type="checkbox" id="rt-quote-raw"> Liberar brutos +40%</label></span><span class="rt-hint">Alimentação R$ 50/dia entra nos custos extras.</span></div>' +
    '</div>' +
    '<p id="rt-quote-result" class="muted">Escolha o serviço para ver o diagnóstico.</p>' +
    '<button type="button" class="btn btn-primary" data-rt-action="quote-create">Criar projeto com este valor</button>' +
    (lv ? '<p class="muted small">Seu piso: '+M.fmtMoney(lv.piso)+'/h · saudável: '+M.fmtMoney(lv.saudavel)+'/h · ideal: '+M.fmtMoney(lv.ideal)+'/h</p>' : '<p class="muted small">Preencha Custos para o diagnóstico comparar com seu piso.</p>') +
    '</div>';
  }
  window.__rtQuote = { services: serviceList, levels: priceLevels, setServices: function(list){ servicesCache = list; } };


  /* --- Clientes fixos ---------------------------------------------------------
     Cadastro em meta user|me|fixedClients; entregas e alterações em meta
     user|me|fixedClientEvents. Tempo é segmento com clientKey + activityType
     (criacao/ajuste/reuniao, sem captação). Alterações incluídas são POR
     ENTREGA: cada entrega concede N incluídas, consumidas em ordem (FIFO);
     o que passar é extra = percentual editável (padrão 20%) do valor mensal.
     Entrega abre janela de 24h: aguardando retorno; sem alteração em 24h,
     arquivo final. */
  var ACTIVITY_LABEL = { criacao: "Criação", ajuste: "Ajuste", reuniao: "Reunião" };
  var FIXED_STATUS = { ativo: "Ativo", pausado: "Pausado", encerrado: "Encerrado" };
  function fixedClients() {
    try { var x = JSON.parse(settings().fixedClients || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; }
  }
  function fixedEvents() {
    try { var x = JSON.parse(settings().fixedClientEvents || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; }
  }
  function fixedClientById(id) { return fixedClients().find(function (c) { return c.id === id; }) || null; }
  /* Permuta (0.3.2.12): cliente fixo pode pagar em dinheiro, permuta ou
     misto. monthlyValue continua sendo a parte em DINHEIRO (legado nasce
     dinheiro); barterValue é só valor equivalente do benefício e nunca
     entra em faturado/previsão de caixa. */
  var PAYMENT_TYPES = { dinheiro: "Dinheiro", permuta: "Permuta", misto: "Misto" };
  function fixedPaymentType(client) {
    var t = client && client.paymentType;
    return PAYMENT_TYPES[t] ? t : "dinheiro";
  }
  function fixedCashMonthly(client) {
    return fixedPaymentType(client) === "permuta" ? 0 : Math.max(0, Number(client && client.monthlyValue) || 0);
  }
  function fixedBarterMonthly(client) {
    return fixedPaymentType(client) === "dinheiro" ? 0 : Math.max(0, Number(client && client.barterValue) || 0);
  }
  function fixedContractMonthly(client) { return fixedCashMonthly(client) + fixedBarterMonthly(client); }
  function fixedBarterText(client) {
    if (!client || fixedPaymentType(client) === "dinheiro") return "";
    var qty = Number(client.barterQty) || 0;
    var period = client.barterPeriod === "semana" ? "semana" : "mês";
    var parts = [];
    if (qty > 0) parts.push(numVal(qty) + "x/" + period);
    if (client.barterDescription) parts.push(String(client.barterDescription));
    return parts.join(" · ");
  }
  function fixedPaymentSummary(client) {
    var t = fixedPaymentType(client);
    if (t === "dinheiro") return M.fmtMoney(fixedCashMonthly(client));
    if (t === "permuta") return "Permuta · " + M.fmtMoney(fixedBarterMonthly(client)) + " equivalente";
    return M.fmtMoney(fixedCashMonthly(client)) + " + permuta " + M.fmtMoney(fixedBarterMonthly(client));
  }
  function projectPaymentLabel(p, paid, paidAt) {
    var client = p && p.clientKey ? fixedClientById(p.clientKey) : null;
    var t = client ? fixedPaymentType(client) : "dinheiro";
    if (t === "permuta") return paid ? (paidAt ? "Permuta recebida em " + fmtDateKey(paidAt) : "Permuta recebida") : "Permuta pendente";
    if (t === "misto") return paid ? (paidAt ? "Misto recebido em " + fmtDateKey(paidAt) : "Misto recebido") : "Misto pendente";
    return paid ? (paidAt ? "Pago em " + fmtDateKey(paidAt) : "Pago") : "A receber";
  }
  function ymKey(y, m) { return y + "-" + ("0" + (m + 1)).slice(-2); }
  function ymOf(ts) { var d = new Date(ts); return ymKey(d.getFullYear(), d.getMonth()); }
  function deliveryStatus(ev, events, now) {
    now = now || Date.now();
    var alt = (events || []).find(function (e) { return e.kind === "alteration" && e.deliveryId === ev.id; });
    if (alt) return { id: "alteracao", label: "Alteração recebida", cls: "is-warn" };
    if (now < ev.at + 24 * 3600000) return { id: "aguardando", label: "Aguardando retorno (24h)", cls: "is-live" };
    return { id: "final", label: "Arquivo final", cls: "" };
  }
  function fixedStats(client, y, m, segments, events, now) {
    var ym = ymKey(y, m);
    var byType = { criacao: 0, ajuste: 0, reuniao: 0 };
    var total = 0;
    var acts = (segments || []).filter(function (s) { return s.clientKey === client.id; });
    acts.forEach(function (s) {
      if (ymOf(s.s0) !== ym) return;
      var sec = (s.s1 - s.s0) / 1000;
      total += sec;
      if (byType[s.activityType] != null) byType[s.activityType] += sec;
    });
    var evs = (events || []).filter(function (e) { return e.clientKey === client.id; })
      .slice().sort(function (a, b) { return a.at - b.at; });
    var deliveries = evs.filter(function (e) { return e.kind === "delivery"; });
    var alterations = evs.filter(function (e) { return e.kind === "alteration"; });
    // FIFO das incluídas por entrega, sobre todo o histórico até cada alteração.
    var grants = [];
    var extraById = {};
    evs.forEach(function (e) {
      if (e.kind === "delivery") {
        var n = e.included != null ? Number(e.included) : Number(client.alterationsPerDelivery) || 0;
        grants.push({ deliveryId: e.id, remaining: Math.max(0, n) });
      } else if (e.kind === "alteration") {
        var g = null;
        if (e.deliveryId) g = grants.find(function (x) { return x.deliveryId === e.deliveryId && x.remaining > 0; });
        if (!g) g = grants.find(function (x) { return x.remaining > 0; });
        if (g) { g.remaining -= 1; extraById[e.id] = false; }
        else extraById[e.id] = true;
      }
    });
    var monthDeliveries = deliveries.filter(function (e) { return ymOf(e.at) === ym; });
    var monthAlterations = alterations.filter(function (e) { return ymOf(e.at) === ym; });
    var deliveredByItem = {};
    monthDeliveries.forEach(function (e) {
      var k = e.scopeItemId || e.scopeItemName || "";
      deliveredByItem[k] = (deliveredByItem[k] || 0) + 1;
    });
    var includedGranted = monthDeliveries.reduce(function (acc, e) {
      return acc + Math.max(0, e.included != null ? Number(e.included) : Number(client.alterationsPerDelivery) || 0);
    }, 0);
    var extras = monthAlterations.filter(function (e) { return extraById[e.id]; }).length;
    var monthlyCash = fixedCashMonthly(client);
    var monthlyBarter = fixedBarterMonthly(client);
    var monthly = monthlyCash + monthlyBarter;
    var pct = client.extraPercent != null ? Number(client.extraPercent) : 20;
    var extraUnit = monthly * pct / 100;
    var extrasValue = extras * extraUnit;
    var cashShare = monthly > 0 ? monthlyCash / monthly : 1;
    var extrasCash = extrasValue * cashShare;
    var extrasBarter = extrasValue - extrasCash;
    var perHourWith = total > 0 ? (monthly + extrasValue) / (total / 3600) : null;
    var perHourWithout = total > 0 ? monthly / (total / 3600) : null;
    var lv = priceLevels();
    var diag = null;
    if (perHourWith != null && lv) {
      diag = perHourWith < lv.piso ? { label: "Abaixo do piso · prejuízo", cls: "is-bad" }
        : perHourWith < lv.saudavel ? { label: "Acima do piso, abaixo do saudável", cls: "is-warn" }
        : perHourWith < lv.ideal ? { label: "Saudável, abaixo do ideal", cls: "is-ok" }
        : { label: "Acima do ideal", cls: "is-ok" };
    }
    return {
      ym: ym, total: total, byType: byType, activities: acts.filter(function (s) { return ymOf(s.s0) === ym; }),
      deliveries: monthDeliveries, allDeliveries: deliveries, alterations: monthAlterations,
      deliveredByItem: deliveredByItem, includedGranted: includedGranted,
      used: monthAlterations.length, includedUsed: monthAlterations.length - extras,
      extras: extras, extraUnit: extraUnit, extraPercent: pct, extrasValue: extrasValue,
      extrasCash: extrasCash, extrasBarter: extrasBarter,
      monthly: monthly, monthlyCash: monthlyCash, monthlyBarter: monthlyBarter,
      paymentType: fixedPaymentType(client),
      perHourWith: perHourWith, perHourWithout: perHourWithout,
      levels: lv, diag: diag, extraById: extraById,
      remainingIncluded: grants.reduce(function (a, g) { return a + g.remaining; }, 0)
    };
  }
  function fixedMonthlyCounts(client, y, m) {
    var ym = ymKey(y, m);
    var now = new Date();
    if (ym > ymKey(now.getFullYear(), now.getMonth())) return false;
    if (client.startMonth && ym < client.startMonth) return false;
    if ((client.status || "ativo") === "ativo") return true;
    return Boolean(client.statusSinceMonth && ym < client.statusSinceMonth);
  }
  function fixedRevenueMonthParts(client, y, m, segments, events) {
    var st = fixedStats(client, y, m, segments, events);
    var counts = fixedMonthlyCounts(client, y, m);
    return {
      cash: (counts ? st.monthlyCash : 0) + st.extrasCash,
      barter: (counts ? st.monthlyBarter : 0) + st.extrasBarter
    };
  }
  function fixedRevenueMonth(client, y, m, segments, events) {
    var parts = fixedRevenueMonthParts(client, y, m, segments, events);
    return parts.cash + parts.barter;
  }
  window.__rtFixed = { clients: fixedClients, events: fixedEvents, stats: fixedStats,
    deliveryStatus: deliveryStatus, revenueMonth: fixedRevenueMonth,
    revenueMonthParts: fixedRevenueMonthParts, paymentType: fixedPaymentType,
    cashMonthly: fixedCashMonthly, barterMonthly: fixedBarterMonthly,
    contractMonthly: fixedContractMonthly, labels: ACTIVITY_LABEL, form: null };

  function scopeRowHtml(item) {
    item = item || { name: "", qty: "" };
    return '<div class="rt-fc-scope-row">' +
      '<label class="rt-field"><span>Item do escopo</span><input class="input rt-fc-scope-name" value="' + attr(item.name || "") + '" placeholder="Ex.: Vídeos"></label>' +
      '<label class="rt-field"><span>Quantidade/mês</span><input class="input rt-fc-scope-qty" inputmode="numeric" value="' + attr(item.qty != null ? item.qty : "") + '" placeholder="0"></label>' +
      '<button type="button" class="btn btn-sm btn-danger" data-rt-action="fixed-scope-remove">Remover item</button></div>';
  }
  function fixedForm(prefix, client, saveAction, saveLabel) {
    client = client || {};
    var scope = Array.isArray(client.scope) && client.scope.length ? client.scope
      : [{ name: "Vídeos", qty: "" }, { name: "Artes", qty: "" }];
    var planOpts = [["", "Nenhum"], ["presenca", "Plano Presença"], ["autoridade", "Plano Autoridade"], ["escala", "Plano Escala"]]
      .map(function (o) { return '<option value="' + o[0] + '"' + ((client.planOrigin || "") === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("");
    var statusOpts = Object.keys(FIXED_STATUS).map(function (k) {
      return '<option value="' + k + '"' + ((client.status || "ativo") === k ? " selected" : "") + ">" + FIXED_STATUS[k] + "</option>";
    }).join("");
    var paymentType = fixedPaymentType(client);
    var paymentOpts = Object.keys(PAYMENT_TYPES).map(function (k) {
      return '<option value="' + k + '"' + (paymentType === k ? " selected" : "") + ">" + PAYMENT_TYPES[k] + "</option>";
    }).join("");
    var barterPeriodOpts = [["semana", "por semana"], ["mes", "por mês"]].map(function (o) {
      return '<option value="' + o[0] + '"' + ((client.barterPeriod || "mes") === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
    }).join("");
    return '<div class="rt-form-grid">' +
      '<label class="rt-field rt-span2"><span>Nome do cliente</span><input id="' + prefix + '-name" class="input" value="' + attr(client.name || "") + '" placeholder="Nome do cliente fixo"></label>' +
      '<label class="rt-field"><span>Forma de pagamento</span><select id="' + prefix + '-payment-type" class="select" data-fc-payment-type="' + prefix + '">' + paymentOpts + '</select><span class="rt-hint">Permuta não entra como dinheiro em caixa.</span></label>' +
      '<label class="rt-field" data-fc-cash-field="' + prefix + '"><span>Valor mensal em dinheiro (R$)</span><span class="money"><span>R$</span><input id="' + prefix + '-monthly" class="input" inputmode="decimal" value="' + attr(moneyValue(client.monthlyValue)) + '" placeholder="0"></span></label>' +
      '<label class="rt-field" data-fc-barter-field="' + prefix + '"><span>Valor equivalente da permuta (R$/mês)</span><span class="money"><span>R$</span><input id="' + prefix + '-barter-value" class="input" inputmode="decimal" value="' + attr(moneyValue(client.barterValue)) + '" placeholder="0"></span></label>' +
      '<label class="rt-field rt-span2" data-fc-barter-field="' + prefix + '"><span>O que você recebe na permuta</span><input id="' + prefix + '-barter-description" class="input" value="' + attr(client.barterDescription || "") + '" placeholder="Ex.: aula de inglês de 1h"></label>' +
      '<label class="rt-field" data-fc-barter-field="' + prefix + '"><span>Quantidade da permuta</span><input id="' + prefix + '-barter-qty" class="input" inputmode="decimal" value="' + attr(client.barterQty != null ? numVal(client.barterQty) : "") + '" placeholder="Ex.: 1"></label>' +
      '<label class="rt-field" data-fc-barter-field="' + prefix + '"><span>Periodicidade da permuta</span><select id="' + prefix + '-barter-period" class="select">' + barterPeriodOpts + '</select></label>' +
      '<label class="rt-field"><span>Dia de vencimento</span><input id="' + prefix + '-due" class="input" inputmode="numeric" min="1" max="31" value="' + attr(client.dueDay || "") + '" placeholder="Ex.: 10"></label>' +
      '<label class="rt-field"><span>Situação</span><select id="' + prefix + '-status" class="select">' + statusOpts + "</select></label>" +
      '<label class="rt-field"><span>Plano de origem</span><select id="' + prefix + '-plan" class="select" data-fc-plan="' + prefix + '">' + planOpts + '</select><span class="rt-hint">Só pré-preenche escopo e valor ao cadastrar; depois o cliente é independente.</span></label>' +
      '<label class="rt-field"><span>Início do contrato</span><input id="' + prefix + '-start" type="month" class="input" value="' + attr(client.startMonth || "") + '"></label>' +
      '<label class="rt-field"><span>Alterações incluídas por entrega</span><input id="' + prefix + '-per-delivery" class="input" inputmode="numeric" value="' + attr(client.alterationsPerDelivery != null ? client.alterationsPerDelivery : 1) + '"></label>' +
      '<label class="rt-field"><span>Alteração extra (% do contrato)</span><input id="' + prefix + '-extra-percent" class="input" inputmode="decimal" value="' + attr(numVal(client.extraPercent != null ? client.extraPercent : 20)) + '"><span class="rt-hint">Padrão 20% do valor total do contrato, dinheiro + permuta.</span></label>' +
      '<label class="rt-field rt-span2"><span>Regra de alteração / pagamento (texto)</span><input id="' + prefix + '-rule" class="input" value="' + attr(client.ruleText || "") + '" placeholder="Ex.: 1 rodada por vídeo, retorno em 24h"></label>' +
      "</div>" +
      '<div class="rt-fc-scope" id="' + prefix + '-scope"><div class="rt-fc-scope-head"><strong>Escopo mensal</strong>' +
      '<button type="button" class="btn btn-sm" data-rt-action="fixed-scope-add" data-prefix="' + prefix + '">Adicionar item</button></div>' +
      scope.map(scopeRowHtml).join("") + "</div>" +
      '<p class="muted small">Ao registrar uma entrega, abre a janela de 24h para o cliente pedir alteração. Sem retorno em 24h, considera-se arquivo final.</p>' +
      '<button type="button" class="btn btn-primary" data-rt-action="' + saveAction + '" data-prefix="' + prefix + '" data-id="' + attr(client.id || "") + '">' + saveLabel + "</button>" +
      ' <button type="button" class="btn" data-rt-action="fixed-modal-cancel">Cancelar</button>';
  }
  window.__rtFixed.form = fixedForm;
  function scopeSummary(client, st) {
    var parts = (client.scope || []).filter(function (it) { return Number(it.qty) > 0; }).map(function (it) {
      var done = st.deliveredByItem[it.id] || st.deliveredByItem[it.name] || 0;
      return esc(it.name) + " " + done + "/" + Number(it.qty);
    });
    return parts.length ? parts.join(" · ") : "—";
  }
  function freelaClients() {
    try { var x = JSON.parse(settings().freelaClients || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; }
  }
  function freelaById(id) { return freelaClients().find(function (c) { return c.id === id; }) || null; }
  /* Freelas (0.3.2.7): lista simples do cliente avulso cadastrado.
     Editar/arquivar e o vínculo pelo modal de projeto entram na rodada
     seguinte; aqui já nasce persistido e reutilizável. */
  function viewFreelas() {
    var list = freelaClients();
    var projects = window.TTLocal ? window.TTLocal.projects() : [];
    var rows = list.map(function (c) {
      var n = projects.filter(function (p) { return p.freelaKey === c.id; }).length;
      if (isEditing("freelas", c.id)) return '<tr class="rt-editing-row"><td><label class="rt-field"><span>Nome do cliente</span><input id="rt-edit-name" class="input" value="' + attr(c.name) + '"></label></td>' +
        '<td class="num muted">' + n + '</td><td class="num">' + saveCancelBtns("freela-save") + '</td></tr>';
      return '<tr><td class="name">' + esc(c.name) + (c.archived ? ' <span class="pill">Arquivado</span>' : '') +
        '</td><td class="num muted">' + n + '</td><td class="num">' + editBtn("freelas", c.id) +
        '<button type="button" class="btn btn-sm" data-rt-action="freela-archive" data-id="' + attr(c.id) + '">' + (c.archived ? "Desarquivar" : "Arquivar") + '</button> ' +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="freela-delete" data-id="' + attr(c.id) + '" data-name="' + attr(c.name) + '">Excluir</button></td></tr>';
    }).join("");
    return '<div class="head"><h1>Freelas</h1></div>' +
      '<div class="card"><h2>Novo freela</h2><div class="rt-freela-form">' +
      '<label class="rt-field"><span>Nome do cliente</span><input id="rt-freela-name" class="input" placeholder="Ex.: João — casamento"></label>' +
      '<button type="button" class="btn btn-primary" data-rt-action="freela-add">Adicionar freela</button></div>' +
      '<p class="muted small">Cliente avulso com cadastro próprio: o projeto se vincula a ele e o histórico fica guardado.</p></div>' +
      '<div class="card"><h2>Clientes freelas</h2><div class="rt-table-wrap"><table class="table"><thead><tr><th>Cliente</th><th class="num">Projetos</th><th class="num">Ações</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="3" class="muted table-empty">Nenhum freela cadastrado ainda.</td></tr>') +
      '</tbody></table></div><p class="muted small">Arquivar tira o freela das sugestões sem apagar nada. Excluir apaga só o cadastro: projetos e tempo continuam, com o nome do cliente guardado no projeto.</p></div>';
  }

  function viewFixedClients() {
    var d = data();
    var now = new Date();
    var list = fixedClients();
    var rows = list.map(function (c) {
      var st = fixedStats(c, now.getFullYear(), now.getMonth(), d.segments, fixedEvents());
      return "<tr>" + selCell("fixedClients", c.id) +
        '<td class="name">' + esc(c.name) + ' <span class="pill">' + esc(FIXED_STATUS[c.status || "ativo"] || c.status) + "</span>" +
        (fixedPaymentType(c) !== "dinheiro" ? ' <span class="pill is-live">' + esc(PAYMENT_TYPES[fixedPaymentType(c)]) + "</span>" : "") +
        (fixedBarterText(c) ? '<div class="muted small">' + esc(fixedBarterText(c)) + "</div>" : "") +
        (c.dueDay ? '<div class="muted small">Vence dia ' + esc(c.dueDay) + "</div>" : "") + "</td>" +
        '<td class="num">' + esc(fixedPaymentSummary(c)) + "</td>" +
        "<td>" + scopeSummary(c, st) + "</td>" +
        '<td class="num">' + M.fmtHM(st.total) + "</td>" +
        '<td class="num ' + (st.diag ? st.diag.cls : "") + '">' + (st.perHourWith != null ? M.fmtMoney(st.perHourWith) + "/h" : "—") +
        (st.perHourWithout != null ? '<div class="muted small">só contrato ' + M.fmtMoney(st.perHourWithout) + "/h</div>" : "") + "</td>" +
        '<td class="num">' + st.used + " usada(s) · " + st.includedGranted + " incluída(s)" +
        (st.extras ? '<div class="is-bad small">' + st.extras + " extra(s) · " + M.fmtMoney(st.extrasValue) + "</div>" : "") + "</td>" +
        '<td class="num"><button type="button" class="btn btn-sm" data-rt-action="fixed-edit" data-id="' + attr(c.id) + '">Editar</button> ' +
        '<button type="button" class="btn btn-sm" data-rt-action="open-fixed" data-id="' + attr(c.id) + '">Abrir</button> ' +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="fixed-delete" data-id="' + attr(c.id) + '" data-name="' + attr(c.name) + '">Excluir</button></td></tr>';
    }).join("");
    return '<div class="head"><h1>Clientes fixos</h1><span class="spacer"></span>' +
      '<button type="button" class="btn btn-primary" data-rt-action="fixed-new">+ Novo cliente fixo</button></div>' +
      '<div class="card"><h2>Clientes</h2>' + selToolbar("fixedClients") +
      '<div class="rt-table-wrap"><table class="table"><thead><tr>' + selHead("fixedClients") +
      '<th>Cliente</th><th class="num">Contrato mensal</th><th>Escopo entregue (mês)</th><th class="num">Tempo no mês</th><th class="num">Hora real</th><th class="num">Alterações</th><th class="num">Ações</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="muted table-empty">Nenhum cliente fixo cadastrado ainda.</td></tr>') +
      '</tbody></table></div><p class="muted small">Excluir um cliente fixo apaga também os registros de tempo, entregas e alterações dele.</p></div>';
  }
  function viewFixedClient(r) {
    var d = data();
    var client = fixedClientById(r.key);
    var back = '<a class="back" href="#/clientes-fixos">‹ Clientes fixos</a>';
    if (!client) return back + '<div class="card"><h2>Cliente fixo não encontrado</h2></div>';
    var now = new Date();
    var ym = (r.q && r.q.month) || ymKey(now.getFullYear(), now.getMonth());
    var parts = ym.split("-");
    var y = Number(parts[0]) || now.getFullYear();
    var m = (Number(parts[1]) || now.getMonth() + 1) - 1;
    if (ym > ymKey(now.getFullYear(), now.getMonth())) { y = now.getFullYear(); m = now.getMonth(); ym = ymKey(y, m); }
    var prev = shiftMonth({ y: y, m: m }, -1);
    var next = shiftMonth({ y: y, m: m }, 1);
    var isCurrent = ym === ymKey(now.getFullYear(), now.getMonth());
    var events = fixedEvents();
    var st = fixedStats(client, y, m, d.segments, events);
    var monthName = cap(fmtMonth.format(new Date(y, m, 1)));
    var head = back + '<div class="head"><h1>' + esc(client.name) + '</h1><span class="pill">' +
      esc(FIXED_STATUS[client.status || "ativo"] || client.status) + '</span><span class="spacer"></span>' +
      '<div class="cal-nav"><button type="button" class="icon-btn" data-rt-action="fixed-month" data-id="' + attr(client.id) + '" data-month="' + ymKey(prev.y, prev.m) + '" aria-label="Mês anterior">‹</button>' +
      '<strong>' + esc(monthName) + '</strong>' +
      '<button type="button" class="icon-btn" data-rt-action="fixed-month" data-id="' + attr(client.id) + '" data-month="' + ymKey(next.y, next.m) + '" aria-label="Próximo mês"' + (isCurrent ? " disabled" : "") + ">›</button></div>" +
      '<input type="month" class="input input-sm" style="width:170px" data-fc-month="' + attr(client.id) + '" value="' + ym + '" max="' + ymKey(now.getFullYear(), now.getMonth()) + '"></div>';
    var lv = st.levels;
    var stats = '<div class="rt-stats rt-stats-4">' +
      statPill("Hora real (com extras)", st.perHourWith != null ? M.fmtMoney(st.perHourWith) + "/h" : "—",
        st.diag ? '<span class="' + st.diag.cls + '">' + esc(st.diag.label) + "</span>" : "Sem tempo neste mês") +
      statPill("Hora real (só contrato)", st.perHourWithout != null ? M.fmtMoney(st.perHourWithout) + "/h" : "—",
        esc(fixedPaymentSummary(client)) + "/mês" + (fixedBarterText(client) ? " · " + esc(fixedBarterText(client)) : "") + (client.dueDay ? " · vence dia " + client.dueDay : "")) +
      statPill("Tempo total", M.fmtHM(st.total),
        lv ? "Piso " + M.fmtMoney(lv.piso) + "/h · saudável " + M.fmtMoney(lv.saudavel) + "/h · ideal " + M.fmtMoney(lv.ideal) + "/h" : "Preencha Custos para o diagnóstico") +
      statPill("Alterações extras", st.extras + " · " + M.fmtMoney(st.extrasValue),
        "Extra = " + numVal(st.extraPercent) + "% do contrato (" + M.fmtMoney(st.extraUnit) + " cada)") +
      "</div>";
    var editCard = '<div class="card"><h2>Cadastro</h2><p class="muted">' +
        esc((client.scope || []).map(function (it) { return it.name + " " + (Number(it.qty) || 0) + "/mês"; }).join(" · ") || "Sem escopo") +
        " · " + esc(PAYMENT_TYPES[fixedPaymentType(client)]) + ": " + esc(fixedPaymentSummary(client)) +
        (fixedBarterText(client) ? " · " + esc(fixedBarterText(client)) : "") +
        " · " + (Number(client.alterationsPerDelivery) || 0) + " alteração(ões) incluída(s) por entrega · extra " +
        numVal(st.extraPercent) + "% do contrato" + (client.ruleText ? " · " + esc(client.ruleText) : "") +
        '</p><button type="button" class="btn btn-sm" data-rt-action="fixed-edit" data-id="' + attr(client.id) + '">Editar</button></div>';
    var typeRows = ["criacao", "ajuste", "reuniao"].map(function (t) {
      var sec = st.byType[t] || 0;
      var pct = st.total > 0 ? Math.round(sec / st.total * 100) : 0;
      return '<div class="b-row"><span>' + ACTIVITY_LABEL[t] + '</span><span class="b-bar"><span style="width:' +
        (st.total > 0 ? (sec / st.total * 100).toFixed(1) : 0) + '%;background:var(--primary)"></span></span>' +
        '<span class="b-val">' + M.fmtHM(sec) + " · " + pct + "%</span></div>";
    }).join("");
    var scopeRows = (client.scope || []).map(function (it) {
      var done = st.deliveredByItem[it.id] || st.deliveredByItem[it.name] || 0;
      var qty = Number(it.qty) || 0;
      var over = qty > 0 && done > qty;
      return '<div class="opt"><div class="opt-text"><div class="opt-title">' + esc(it.name) + " — " + done + "/" + qty +
        (over ? ' <span class="pill is-bad">+' + (done - qty) + " além do escopo</span>" : "") + "</div>" +
        '<div class="b-bar" style="margin-top:8px"><span style="width:' + (qty > 0 ? Math.min(100, done / qty * 100) : 0) + '%;background:' + (over ? "#FB3640" : "var(--primary)") + '"></span></div></div>' +
        '<button type="button" class="btn btn-sm" data-rt-action="fixed-scope-minus" data-id="' + attr(client.id) + '" data-item="' + attr(it.id || it.name) + '" data-month="' + ym + '" aria-label="Tirar entrega">−</button>' +
        '<button type="button" class="btn btn-sm" data-rt-action="fixed-scope-plus" data-id="' + attr(client.id) + '" data-item="' + attr(it.id || it.name) + '" data-month="' + ym + '" aria-label="Registrar entrega">+ entrega</button></div>';
    }).join("") || '<p class="muted">Nenhum item de escopo. Edite o cadastro para adicionar.</p>';
    var deliveryRows = st.deliveries.slice().sort(function (a, b) { return b.at - a.at; }).map(function (ev) {
      var ds = deliveryStatus(ev, events);
      var when = fmtShortDay.format(new Date(ev.at)) + " " + hhmm(ev.at);
      var until = fmtShortDay.format(new Date(ev.at + 24 * 3600000)) + " " + hhmm(ev.at + 24 * 3600000);
      return '<div class="opt"><div class="opt-text"><div class="opt-title">' + esc(ev.scopeItemName || "Entrega") +
        ' <span class="pill ' + ds.cls + '">' + esc(ds.label) + "</span></div>" +
        '<div class="opt-sub">Entregue em ' + when + (ds.id === "aguardando" ? " · janela até " + until : "") +
        " · " + (ev.origin === "timer" ? "pelo timer" : "manual") + "</div></div>" +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="fixed-delivery-delete" data-event="' + attr(ev.id) + '">Excluir entrega</button></div>';
    }).join("") || '<p class="muted">Nenhuma entrega registrada neste mês.</p>';
    var altCard = '<div class="card"><h2>Alterações</h2>' +
      '<p>Usadas: <strong>' + st.used + "</strong> · incluídas concedidas no mês: <strong>" + st.includedGranted +
      "</strong> (" + (Number(client.alterationsPerDelivery) || 0) + " por entrega) · incluídas usadas: <strong>" + st.includedUsed +
      '</strong> · extras: <strong class="' + (st.extras ? "is-bad" : "") + '">' + st.extras + "</strong> · a cobrar: <strong>" +
      M.fmtMoney(st.extrasValue) + "</strong> (" + numVal(st.extraPercent) + "% de " + M.fmtMoney(st.monthly) + " do contrato = " +
      M.fmtMoney(st.extraUnit) + " por extra)</p>" +
      (client.ruleText ? '<p class="muted small">Regra: ' + esc(client.ruleText) + "</p>" : "") +
      '<button type="button" class="btn btn-sm" data-rt-action="fixed-alteration-add" data-id="' + attr(client.id) + '" data-month="' + ym + '">+ Registrar alteração</button></div>';
    var scopeOpts = (client.scope || []).map(function (it) {
      return '<option value="' + attr(it.id || it.name) + '">' + esc(it.name) + "</option>";
    }).join("");
    var deliveryOpts = st.allDeliveries.slice().sort(function (a, b) { return b.at - a.at; }).slice(0, 20).map(function (ev) {
      var ds = deliveryStatus(ev, events);
      return '<option value="' + attr(ev.id) + '">' + esc(ev.scopeItemName || "Entrega") + " · " +
        fmtShortDay.format(new Date(ev.at)) + " " + hhmm(ev.at) + " · " + esc(ds.label) + "</option>";
    }).join("");
    var today = M.dayKey(Date.now());
    var manual = '<div class="card"><h2>Lançamento manual</h2><div class="rt-form-grid">' +
      '<label class="rt-field"><span>Data</span><input id="rt-fc-manual-date" type="date" class="input" value="' + today + '" max="' + today + '"></label>' +
      '<label class="rt-field"><span>Hora de início</span><input id="rt-fc-manual-time" type="time" class="input" value="09:00"></label>' +
      '<label class="rt-field"><span>Duração (minutos)</span><input id="rt-fc-manual-min" class="input" inputmode="numeric" placeholder="Ex.: 40"></label>' +
      '<label class="rt-field"><span>Tipo de atividade</span><select id="rt-fc-manual-type" class="select">' +
      ["criacao", "ajuste", "reuniao"].map(function (t) { return '<option value="' + t + '">' + ACTIVITY_LABEL[t] + "</option>"; }).join("") + "</select></label>" +
      '<label class="rt-field"><span>Item entregue (criação)</span><select id="rt-fc-manual-item" class="select">' + scopeOpts + "</select></label>" +
      '<label class="rt-field"><span>Entrega da alteração (ajuste)</span><select id="rt-fc-manual-delivery" class="select"><option value="">Sem entrega vinculada</option>' + deliveryOpts + "</select></label>" +
      '<div class="rt-field rt-span2"><span>Marcar também</span><span class="rt-checks">' +
      '<label><input type="checkbox" id="rt-fc-manual-is-delivery"> Isso entregou o item acima (abre janela de 24h)</label>' +
      '<label><input type="checkbox" id="rt-fc-manual-is-alteration"> Isso foi uma alteração pedida pelo cliente</label></span></div>' +
      '</div><button type="button" class="btn btn-primary" data-rt-action="fixed-manual-add" data-id="' + attr(client.id) + '">Lançar atividade</button></div>';
    var actRows = st.activities.slice().sort(function (a, b) { return b.s0 - a.s0; }).map(function (s) {
      var evD = events.find(function (e) { return e.kind === "delivery" && e.segmentId === s.id; });
      var evA = events.find(function (e) { return e.kind === "alteration" && e.segmentId === s.id; });
      if (isEditing("fixedActivities", s.id)) {
        return '<tr class="rt-editing-row"><td colspan="6"><div class="rt-form-grid">' +
          '<label class="rt-field"><span>Data</span><input id="rt-act-date" type="date" class="input" value="' + M.dayKey(s.s0) + '"></label>' +
          '<label class="rt-field"><span>Início</span><input id="rt-act-start" type="time" class="input" value="' + hhmm(s.s0) + '"></label>' +
          '<label class="rt-field"><span>Fim</span><input id="rt-act-end" type="time" class="input" value="' + hhmm(s.s1) + '"></label>' +
          '<label class="rt-field"><span>Tipo</span><select id="rt-act-type" class="select">' +
          ["criacao", "ajuste", "reuniao"].map(function (t) { return '<option value="' + t + '"' + (s.activityType === t ? " selected" : "") + ">" + ACTIVITY_LABEL[t] + "</option>"; }).join("") + "</select></label>" +
          '<label class="rt-field"><span>Entrega vinculada</span><select id="rt-act-item" class="select"><option value="">Nenhuma</option>' +
          (client.scope || []).map(function (it) { return '<option value="' + attr(it.id || it.name) + '"' + (evD && (evD.scopeItemId === it.id || evD.scopeItemName === it.name) ? " selected" : "") + ">" + esc(it.name) + "</option>"; }).join("") + "</select></label>" +
          '<div class="rt-field"><span>Alteração pedida</span><span class="rt-checks"><label><input type="checkbox" id="rt-act-alteration"' + (evA ? " checked" : "") + "> Foi alteração do cliente</label></span></div>" +
          '</div><button type="button" class="btn btn-sm btn-primary" data-rt-action="fixed-activity-save" data-id="' + attr(s.id) + '" data-client="' + attr(client.id) + '">Salvar</button> ' +
          '<button type="button" class="btn btn-sm" data-rt-action="edit-cancel">Cancelar</button></td></tr>';
      }
      var link = evD ? "Entrega: " + esc(evD.scopeItemName || "") : evA ? (st.extraById[evA.id] ? "Alteração extra" : "Alteração incluída") : "—";
      return "<tr><td>" + fmtShortDay.format(new Date(s.s0)) + '</td><td>' + esc(ACTIVITY_LABEL[s.activityType] || s.activityType || "—") +
        '</td><td class="muted">' + hhmm(s.s0) + " – " + hhmm(s.s1) + '</td><td class="num">' + M.fmtHM((s.s1 - s.s0) / 1000) +
        "</td><td>" + link + '</td><td class="num">' + editBtn("fixedActivities", s.id) +
        '<button type="button" class="btn btn-sm btn-danger" data-rt-action="fixed-activity-delete" data-id="' + attr(s.id) + '">Excluir</button></td></tr>';
    }).join("");
    var acts = '<div class="card"><h2>Atividades do mês</h2><div class="rt-table-wrap"><table class="table"><thead><tr>' +
      '<th>Data</th><th>Tipo</th><th>Horário</th><th class="num">Duração</th><th>Vínculo</th><th class="num">Ações</th></tr></thead><tbody>' +
      (actRows || '<tr><td colspan="6" class="muted table-empty">Nenhuma atividade neste mês. Use o timer (destino Cliente fixo) ou o lançamento manual.</td></tr>') +
      "</tbody></table></div></div>";
    var histMonths = [];
    var cursor = { y: now.getFullYear(), m: now.getMonth() };
    for (var i = 0; i < 24; i += 1) {
      var key = ymKey(cursor.y, cursor.m);
      if (client.startMonth && key < client.startMonth) break;
      histMonths.push({ y: cursor.y, m: cursor.m });
      cursor = shiftMonth(cursor, -1);
    }
    var histRows = histMonths.map(function (mm) {
      var hs = fixedStats(client, mm.y, mm.m, d.segments, events);
      return "<tr><td>" + esc(cap(fmtMonth.format(new Date(mm.y, mm.m, 1)))) + '</td><td class="num">' + esc(fixedPaymentSummary(client)) +
        '</td><td class="num">' + M.fmtHM(hs.total) + '</td><td class="num">' + (hs.perHourWith != null ? M.fmtMoney(hs.perHourWith) + "/h" : "—") +
        "</td><td>" + scopeSummary(client, hs) + '</td><td class="num">' + hs.extras + " · " + M.fmtMoney(hs.extrasValue) + "</td></tr>";
    }).join("");
    var hist = '<div class="card"><h2>Histórico mês a mês</h2><div class="rt-table-wrap"><table class="table"><thead><tr>' +
      '<th>Mês</th><th class="num">Contrato mensal</th><th class="num">Tempo</th><th class="num">Hora real</th><th>Escopo entregue</th><th class="num">Extras</th></tr></thead><tbody>' +
      histRows + "</tbody></table></div></div>";
    return head + stats + editCard +
      '<div class="grid two"><div class="card"><h2>Tempo por tipo</h2><div class="bars">' + typeRows + "</div></div>" +
      '<div class="card"><h2>Escopo entregue</h2>' + scopeRows + "</div></div>" +
      '<div class="card"><h2>Entregas e janela de 24h</h2>' + deliveryRows + "</div>" +
      altCard + manual + acts + hist;
  }

  /* Resumo (desenho do Ruan, 2026-12-19): filtro de período no topo direito
     (dia, semana, mês, 15/30/90 dias, ano) mudando indicadores, pizza e
     tabela. REGRA: faturado é só o RECEBIDO (projeto marcado Pago;
     mensalidade/extras de cliente fixo de mês já vencido). A receber é
     PREVISTO, nunca faturado. Previsão = faturado + previsto. Tempo médio
     editando = tempo total do período ÷ (projetos com tempo + entregas de
     cliente fixo no período). */
  var SUMMARY_PERIODS = [["dia","Dia"],["semana","Semana"],["mes","Mês"],["15d","15 dias"],["30d","30 dias"],["90d","90 dias"],["ano","Ano"]];
  function summaryPeriod() {
    var v = S.summaryPeriod;
    if (!v) { try { v = localStorage.getItem("tt.summaryPeriod"); } catch (e) {} }
    if (!SUMMARY_PERIODS.some(function (o) { return o[0] === v; })) v = "ano";
    S.summaryPeriod = v;
    return v;
  }
  function summaryRange(p) {
    var now = new Date();
    var today = M.startOfDay(now.getTime());
    function back(days) { var x = new Date(today); x.setDate(x.getDate() - (days - 1)); return x.getTime(); }
    if (p === "dia") return { from: today, to: null, label: "hoje" };
    if (p === "semana") return { from: back(7), to: null, label: "nos últimos 7 dias" };
    if (p === "15d") return { from: back(15), to: null, label: "nos últimos 15 dias" };
    if (p === "30d") return { from: back(30), to: null, label: "nos últimos 30 dias" };
    if (p === "90d") return { from: back(90), to: null, label: "nos últimos 90 dias" };
    if (p === "mes") return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime(), label: "neste mês" };
    return { from: new Date(now.getFullYear(), 0, 1).getTime(), to: null, label: "neste ano" };
  }
  // Mensalidade/extras de um mês: recebido se o mês já passou, ou se é o mês
  // atual e o dia de vencimento já chegou. Sem vencimento no mês atual = previsto.
  function fixedMonthReceived(client, y, m) {
    var now = new Date();
    var ym = ymKey(y, m), cur = ymKey(now.getFullYear(), now.getMonth());
    if (ym < cur) return true;
    if (ym > cur) return false;
    return Boolean(client.dueDay && now.getDate() >= Number(client.dueDay));
  }
  function summaryCalc(from, to) {
    var d = data();
    var list = window.TTLocal ? window.TTLocal.projects() : [];
    var fClients = fixedClients(), fEvents = fixedEvents();
    var secs = 0, active = {};
    d.segments.forEach(function (sg) {
      if (from != null && sg.s0 < from) return;
      if (to != null && sg.s0 >= to) return;
      secs += (sg.s1 - sg.s0) / 1000;
      if (sg.project && !sg.clientKey) active[sg.project.key] = true;
    });
    /* Faturado pelo recebimento (0.3.2.9): projeto pago entra no período
       da data "pago em" (paidAt), tenha ou não tempo editado ali.
       Legado pago sem data: não se inventa data — cai no período do tempo
       editado, como antes, até ele preencher o "pago em" no modal.
       Previsto (a receber): entra no período da data de entrega; vencido e
       ainda não recebido entra no período que contém hoje; sem data de
       entrega, no período do tempo editado. */
    var faturado = 0, previsto = 0, permutaRecebida = 0, permutaPrevista = 0;
    var todayStart = M.startOfDay(Date.now());
    var containsToday = (from == null || from <= todayStart) && (to == null || to > todayStart);
    function dateKeyInPeriod(k) {
      if (!k) return false;
      var parts = String(k).split("-");
      if (parts.length !== 3) return false;
      var t = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
      return (from == null || t >= from) && (to == null || t < to);
    }
    list.forEach(function (pr) {
      if (pr.clientKey) return;
      var v = M.chargedOf(d.state, pr.key) || 0;
      if (!v) return;
      var paid = d.state.meta["project|" + pr.key + "|paid"];
      var paidAt = d.state.meta["project|" + pr.key + "|paidAt"];
      if (paid && paid.value) {
        if (paidAt && paidAt.value) { if (dateKeyInPeriod(paidAt.value)) faturado += v; }
        else if (active[pr.key]) faturado += v;
      } else if (pr.dueDate) {
        if (dateKeyInPeriod(pr.dueDate)) previsto += v;
        else if (containsToday && !dateKeyInPeriod(pr.dueDate) && String(pr.dueDate) < M.dayKey(Date.now())) previsto += v;
      } else if (active[pr.key]) previsto += v;
    });
    // Meses que cruzam o período entram com mensalidade + extras do mês.
    var end = to != null ? to - 1 : Date.now();
    var cur = new Date(from != null ? from : end);
    cur = { y: cur.getFullYear(), m: cur.getMonth() };
    var last = { y: new Date(end).getFullYear(), m: new Date(end).getMonth() };
    var guard = 0;
    while ((cur.y < last.y || (cur.y === last.y && cur.m <= last.m)) && guard < 600) {
      guard += 1;
      fClients.forEach(function (c) {
        var parts = fixedRevenueMonthParts(c, cur.y, cur.m, d.segments, fEvents);
        if (fixedMonthReceived(c, cur.y, cur.m)) {
          faturado += parts.cash; permutaRecebida += parts.barter;
        } else {
          previsto += parts.cash; permutaPrevista += parts.barter;
        }
      });
      cur = shiftMonth(cur, 1);
    }
    var deliveries = fEvents.filter(function (e) {
      return e.kind === "delivery" && (from == null || e.at >= from) && (to == null || e.at < to);
    }).length;
    var units = Object.keys(active).length + deliveries;
    // Tempo fora do programa (idle já registrado por projeto, pausa
    // automática fora do Premiere): somado no período, valor perdido pelo
    // valor da hora calculado, total editando + fora com a proporção.
    var idleSecs = 0;
    (d.idles || []).forEach(function (i) {
      if (from != null && i.s0 < from) return;
      if (to != null && i.s0 >= to) return;
      idleSecs += Math.max(0, (i.s1 - i.s0) / 1000);
    });
    var rate = computedRate();
    var totalSecs = secs + idleSecs;
    return { secs: secs, faturado: faturado, previsto: previsto,
      permutaRecebida: permutaRecebida, permutaPrevista: permutaPrevista,
      previsao: faturado + previsto, units: units,
      tempoMedio: units > 0 ? secs / units : null,
      horaMedia: secs > 0 ? faturado / (secs / 3600) : null,
      idleSecs: idleSecs, totalSecs: totalSecs,
      idlePct: totalSecs > 0 ? idleSecs / totalSecs * 100 : null,
      perdido: rate != null ? idleSecs / 3600 * rate : null, rate: rate };
  }
  function summaryPie(c) {
    // Pizza em anel (donut) com respiro entre fatias, cores Delmut como
    // acento sobre vantablack: vermelho faturado, azul previsto, cinza tempo.
    var parts = [
      { label: "Faturado", value: c.faturado, display: M.fmtMoney(c.faturado), color: "#FB3640", deep: "#7A1220" },
      { label: "Previsto", value: c.previsto, display: M.fmtMoney(c.previsto), color: "#3B82C4", deep: "#173F63" },
      { label: "Tempo médio editando", value: c.tempoMedio != null ? c.tempoMedio / 3600 : 0,
        display: c.tempoMedio != null ? M.fmtHM(c.tempoMedio) : "—", color: "#5A5A63", deep: "#26262B" }
    ];
    var total = parts.reduce(function (a, x) { return a + x.value; }, 0);
    var cx = 110, cy = 106, r = 86, circ = 2 * Math.PI * r, gap = 5, offset = circ * 0.25, arcs = "", depth = "";
    if (total > 0) {
      parts.forEach(function (x) {
        if (x.value <= 0) return;
        var len = Math.max(0, x.value / total * circ - gap);
        var cap = len > 40 ? "round" : "butt";
        // Profundidade 3D leve: mesma fatia deslocada pra baixo em tom
        // escuro da cor, atrás da fatia principal (extrusão), sem poluir.
        depth += '<circle cx="' + cx + '" cy="' + (cy + 9) + '" r="' + r + '" fill="none" stroke="' + x.deep +
          '" stroke-width="34" stroke-linecap="' + cap + '" stroke-dasharray="' + len.toFixed(1) + " " + (circ - len).toFixed(1) +
          '" stroke-dashoffset="' + offset.toFixed(1) + '"/>';
        arcs += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + x.color +
          '" stroke-width="34" stroke-linecap="' + cap + '" stroke-dasharray="' + len.toFixed(1) + " " + (circ - len).toFixed(1) +
          '" stroke-dashoffset="' + offset.toFixed(1) + '"><title>' + esc(x.label) + ": " + esc(x.display) + "</title></circle>";
        offset -= x.value / total * circ;
      });
    } else {
      arcs = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--border-soft,#2a2a2e)" stroke-width="34"/>';
    }
    var center = '<text x="' + cx + '" y="' + (cy - 8) + '" text-anchor="middle" class="rt-pie-center-label">PREVISÃO</text>' +
      '<text x="' + cx + '" y="' + (cy + 22) + '" text-anchor="middle" class="rt-pie-center-value">' + esc(M.fmtMoney(c.previsao)) + "</text>";
    var legend = parts.map(function (x) {
      var pct = total > 0 ? Math.round(x.value / total * 100) : 0;
      return '<div class="rt-pie-legend-row"><span class="rt-pie-dot" style="background:' + x.color + '"></span>' +
        '<span class="rt-pie-legend-label">' + esc(x.label) + '</span><span class="spacer"></span><strong>' + esc(x.display) + "</strong>" +
        '<span class="rt-pie-pct">' + pct + "%</span></div>";
    }).join("");
    return '<div class="rt-pie-wrap"><svg class="rt-pie" viewBox="0 0 220 220" role="img" aria-label="Gráfico Faturado, Previsto e Tempo médio editando">' +
      depth + arcs + center + '</svg><div class="rt-pie-legend">' + legend + "</div></div>";
  }
  /* Ranking anual (0.3.2.10): dinheiro RECEBIDO no ano, por cliente e por
     serviço. Fixo entra pela mensalidade+extras dos meses recebidos e o
     projeto vinculado a ele NÃO soma de novo. Freela/avulso entra pelo
     projeto pago, na data "pago em" (legado sem data: ano do tempo
     editado). Serviço idem: só projeto pago, sem ratear mensalidade. */
  function annualRanking(year) {
    var d = data();
    var byClient = {}, byService = {};
    function add(map, name, value, barter) {
      if (!map[name]) map[name] = { name: name, value: 0, barter: 0, count: 0 };
      map[name].value += value || 0; map[name].barter += barter || 0; map[name].count += 1;
    }
    fixedClients().forEach(function (c) {
      var cash = 0, barter = 0, months = 0;
      for (var m = 0; m < 12; m++) {
        if (!fixedMonthReceived(c, year, m)) continue;
        var parts = fixedRevenueMonthParts(c, year, m, d.segments, fixedEvents());
        if (parts.cash + parts.barter > 0) { cash += parts.cash; barter += parts.barter; months += 1; }
      }
      if (cash + barter > 0) {
        byClient[c.name] = { name: c.name, value: cash, barter: barter, count: months, fixed: true,
          paymentType: fixedPaymentType(c) };
      }
    });
    var activeYear = {};
    d.segments.forEach(function (sg) {
      if (sg.project && new Date(sg.s0).getFullYear() === year) activeYear[sg.project.key] = true;
    });
    (window.TTLocal ? window.TTLocal.projects() : []).forEach(function (pr) {
      if (pr.clientKey) return;
      var v = M.chargedOf(d.state, pr.key) || 0;
      if (!v) return;
      var paid = d.state.meta["project|" + pr.key + "|paid"];
      if (!paid || !paid.value) return;
      var paidAt = (d.state.meta["project|" + pr.key + "|paidAt"] || {}).value;
      var inYear = paidAt ? Number(String(paidAt).slice(0, 4)) === year : Boolean(activeYear[pr.key]);
      if (!inYear) return;
      var freela = pr.freelaKey ? freelaById(pr.freelaKey) : null;
      add(byClient, freela ? freela.name : (pr.clientName || "Sem cliente"), v);
      add(byService, pr.serviceName || "Sem serviço", v);
    });
    function sorted(map) {
      return Object.keys(map).map(function (k) { return map[k]; })
        .sort(function (a, b) { return (b.value + (b.barter || 0)) - (a.value + (a.barter || 0)); });
    }
    return { byClient: sorted(byClient), byService: sorted(byService) };
  }
  function rankingCard(title, rows, countLabel, splitBarter) {
    var total = rows.reduce(function (a, r) { return a + r.value + (r.barter || 0); }, 0);
    var body = rows.map(function (r) {
      var rowTotal = r.value + (r.barter || 0);
      var pct = total > 0 ? Math.round(rowTotal / total * 100) : 0;
      var paymentPill = r.paymentType && r.paymentType !== "dinheiro"
        ? ' <span class="pill">' + esc(PAYMENT_TYPES[r.paymentType]) + '</span>' : '';
      return '<tr><td class="name">' + esc(r.name) + (r.fixed ? ' <span class="pill is-live">Fixo</span>' : '') + paymentPill +
        '</td><td class="num muted">' + r.count + '</td><td class="num">' + M.fmtMoney(r.value) + '</td>' +
        (splitBarter ? '<td class="num">' + M.fmtMoney(r.barter || 0) + '</td><td class="num">' + M.fmtMoney(rowTotal) + '</td>' : '') +
        '<td class="num muted">' + pct + '%</td></tr>';
    }).join("");
    var cols = splitBarter ? 6 : 4;
    return '<div class="card"><h2>' + esc(title) + '</h2><div class="rt-table-wrap"><table class="table"><thead><tr><th>Nome</th><th class="num">' +
      esc(countLabel) + '</th><th class="num">Dinheiro recebido</th>' +
      (splitBarter ? '<th class="num">Permuta recebida</th><th class="num">Total equivalente</th>' : '') +
      '<th class="num">%</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="' + cols + '" class="muted table-empty">Nada recebido neste ano ainda.</td></tr>') +
      '</tbody></table></div></div>';
  }
  function viewSummary() {
    var year = new Date().getFullYear();
    var p = summaryPeriod();
    var r = summaryRange(p);
    var c = summaryCalc(r.from, r.to);
    var filter = '<div class="seg" role="group" aria-label="Período do resumo">' + SUMMARY_PERIODS.map(function (o) {
      return '<button type="button" data-action="summary-period" data-value="' + o[0] + '" class="' + (p === o[0] ? "is-on" : "") + '">' + o[1] + "</button>";
    }).join("") + "</div>";
    function stat(label, value, sub) {
      return '<div class="rt-stat"><div class="rt-stat-label">' + esc(label) + '</div><div class="rt-stat-value">' + value + "</div>" +
        (sub ? '<div class="rt-stat-sub">' + esc(sub) + "</div>" : "") + "</div>";
    }
    var stats = '<div class="rt-stats rt-stats-4">' +
      stat("Previsão de faturamento", M.fmtMoney(c.previsao), "só dinheiro: faturado + previsto " + r.label) +
      stat("Faturado", M.fmtMoney(c.faturado), "só dinheiro já recebido") +
      stat("Tempo editado", M.fmtHM(c.secs), r.label) +
      stat("Valor da hora média", c.horaMedia != null ? M.fmtMoney(c.horaMedia) + "/h" : "—", "faturado ÷ tempo editado") +
      "</div>";
    var barterStats = '<div class="rt-stats rt-stats-4">' +
      stat("Permuta recebida", M.fmtMoney(c.permutaRecebida), "valor equivalente, fora do caixa") +
      stat("Permuta prevista", M.fmtMoney(c.permutaPrevista), "benefício ainda não recebido") +
      stat("Previsão de caixa", M.fmtMoney(c.previsao), "faturado + previsto em dinheiro") +
      stat("Total equivalente recebido", M.fmtMoney(c.faturado + c.permutaRecebida), "dinheiro + permuta, sem misturar caixa") +
      "</div>";
    var idleStats = '<div class="rt-stats rt-stats-4">' +
      stat("Tempo fora do programa", M.fmtHM(c.idleSecs), "parado fora do Premiere " + r.label) +
      stat("Valor perdido", c.perdido != null ? M.fmtMoney(c.perdido) : "—", c.rate != null ? "tempo parado × " + M.fmtMoney(c.rate) + "/h" : "cadastre seus custos pra calcular") +
      stat("Tempo total", M.fmtHM(c.totalSecs), "editando + fora do programa") +
      stat("Fora do programa", c.idlePct != null ? Math.round(c.idlePct) + "%" : "—", "do tempo total " + r.label) +
      "</div>";
    var months = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
    var rows = months.map(function (label, m) {
      var mc = summaryCalc(new Date(year, m, 1).getTime(), new Date(year, m + 1, 1).getTime());
      var cost = monthlyTotal();
      return '<tr><td class="name">' + label + '</td><td class="num">' + M.fmtHM(mc.secs) +
        '</td><td class="num">' + M.fmtHM(mc.idleSecs) +
        '</td><td class="num">' + (mc.perdido != null ? M.fmtMoney(mc.perdido) : "—") +
        '</td><td class="num">' + M.fmtMoney(mc.faturado) + '</td><td class="num">' + M.fmtMoney(mc.permutaRecebida) + '</td><td class="num">' + M.fmtMoney(mc.previsto) +
        '</td><td class="num">' + M.fmtMoney(cost) + '</td><td class="num">' + M.fmtMoney(mc.faturado - cost) +
        '</td><td class="num">' + (mc.horaMedia != null ? M.fmtMoney(mc.horaMedia) + "/h" : "—") + "</td></tr>";
    }).join("");
    return '<div class="head"><h1>Resumo anual</h1><span class="spacer"></span>' + filter + "</div>" +
      stats + barterStats + idleStats + monthGlanceCard() + method4dCard(r) +
      '<div class="card"><h2>Faturado × Previsto × Tempo médio ' + esc(r.label) + "</h2>" + summaryPie(c) +
      '<p class="muted small">Faturado é só dinheiro recebido, no mês do recebimento: projeto pago entra pela data "pago em" e a parte em dinheiro da mensalidade/extras de cliente fixo pelo mês vencido. Permuta recebida aparece separada pelo valor equivalente e nunca entra na previsão de caixa. Projeto pago antigo sem data entra pelo mês do tempo editado, até você preencher o "pago em". A receber em dinheiro entra como previsto pela data de entrega (vencido e não recebido conta no período atual). Tempo médio editando é o tempo total do período dividido pelos projetos com tempo e entregas de cliente fixo do período.</p></div>' +
      '<div class="grid two">' + rankingCard("Ranking por cliente " + year, annualRanking(year).byClient, "Projetos/meses", true) +
      rankingCard("Ranking por serviço " + year, annualRanking(year).byService, "Projetos") + '</div>' +
      '<p class="muted small">Ranking separa dinheiro recebido de permuta recebida pelo valor equivalente: cliente fixo pela mensalidade e extras dos meses vencidos, sem somar de novo o projeto vinculado; freela pelo projeto pago na data "pago em". A mensalidade e a permuta não são rateadas entre serviços.</p>' +
      '<div class="card"><h2>Mês a mês ' + year + '</h2><div class="rt-table-wrap"><table class="table"><thead><tr><th>Mês</th><th class="num">Tempo</th><th class="num">Fora do programa</th><th class="num">Perdido</th><th class="num">Faturado</th><th class="num">Permuta recebida</th><th class="num">Previsto</th><th class="num">Custo mensal</th><th class="num">Resultado</th><th class="num">Hora média</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<p class="muted small">Resultado é faturado em dinheiro menos o custo mensal completo de Custos (operação, pró-labore e depreciação). Permuta e previsto não entram no resultado de caixa.</p></div>';
  }



  /* Planos: quantidades editáveis e persistidas (meta user|me|planQty).
     Avulso equivalente sai dos valores calculados (horas × base) dos
     serviços vigentes: visita = 3h × base do primeiro serviço de
     Captação; vídeo = Reels simples; arte = Post estático. Se o serviço de referência for
     excluído, usa o fallback documentado (visita R$ 180/3h, vídeo
     R$ 150/2,5h, arte R$ 60/1h) e avisa na tela. */
  var PLANS = [
    {id:"presenca",name:"Plano Presença",focus:"Manter perfil ativo",qty:{visitas:1,videos:4,artes:4},factor:850/960},
    {id:"autoridade",name:"Plano Autoridade",focus:"Crescimento e conversão",qty:{visitas:2,videos:8,artes:8},factor:1690/1980},
    {id:"escala",name:"Plano Escala",focus:"Domínio e alta frequência",qty:{visitas:3,videos:12,artes:16},factor:2490/3000}
  ];
  function planQty() {
    var saved = {};
    try { saved = JSON.parse(settings().planQty || "{}"); } catch(e) {}
    var out = {};
    PLANS.forEach(function(pl){
      var q = saved[pl.id] || {};
      out[pl.id] = {
        visitas: q.visitas != null ? Math.max(0,Number(q.visitas)||0) : pl.qty.visitas,
        videos: q.videos != null ? Math.max(0,Number(q.videos)||0) : pl.qty.videos,
        artes: q.artes != null ? Math.max(0,Number(q.artes)||0) : pl.qty.artes
      };
    });
    return out;
  }
  function planRefs() {
    var list = serviceList();
    var cap = list.filter(function(sv){ return /capta/i.test(sv.cat||""); })[0];
    var vid = list.filter(function(sv){ return sv.id === "reels-simples"; })[0];
    var art = list.filter(function(sv){ return sv.id === "post-estatico"; })[0];
    return {
      visita: cap ? {value: 3*(Number(cap.base)||0), hours: 3} : {value: 180, hours: 3, fallback: true},
      video: vid ? {value: svcCalc(vid), hours: Number(vid.hours)||0} : {value: 150, hours: 2.5, fallback: true},
      arte: art ? {value: svcCalc(art), hours: Number(art.hours)||0} : {value: 60, hours: 1, fallback: true}
    };
  }
  function planCalc(pl, q, refs) {
    var avulso = q.visitas*refs.visita.value + q.videos*refs.video.value + q.artes*refs.arte.value;
    var hours = q.visitas*refs.visita.hours + q.videos*refs.video.hours + q.artes*refs.arte.hours;
    var mensal = avulso * pl.factor;
    return {avulso: avulso, hours: hours, mensal: mensal,
      discount: avulso > 0 ? (1-pl.factor)*100 : 0,
      perHour: hours > 0 ? mensal/hours : 0};
  }
  function viewPlans() {
    var cost = monthlyTotal();
    var refs = planRefs();
    var qtys = planQty();
    var fallback = refs.visita.fallback || refs.video.fallback || refs.arte.fallback;
    var rows = PLANS.map(function(pl){
      var q = qtys[pl.id];
      var c = planCalc(pl, q, refs);
      var clients = cost > 0 && c.mensal > 0 ? Math.ceil(cost/c.mensal) : null;
      function qtyField(field,label){
        return '<label class="rt-field"><span>'+label+'</span><input class="input" inputmode="numeric" min="0" data-plan-id="'+pl.id+'" data-plan-qty="'+field+'" value="'+q[field]+'"></label>';
      }
      return '<div class="card" data-plan-card="'+pl.id+'" data-plan-factor="'+pl.factor+'"><h2>'+esc(pl.name)+'</h2><p class="muted">'+esc(pl.focus)+'</p>' +
      '<div class="rt-form-grid rt-plan-qty">' + qtyField("visitas","Visitas de captação (3h)") + qtyField("videos","Vídeos editados") + qtyField("artes","Artes / carrosséis") + '</div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Mensalidade</div><div class="opt-sub">Avulso equivalente <span data-plan-out="avulso">'+M.fmtMoney(c.avulso)+'</span> · desconto de <span data-plan-out="discount">'+c.discount.toFixed(1).replace(".",",")+'%</span></div></div><div class="big-money"><span data-plan-out="mensal">'+M.fmtMoney(c.mensal)+'</span>/mês</div></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Hora líquida real</div><div class="opt-sub"><span data-plan-out="hours">'+numVal(Math.round(c.hours*100)/100)+'</span>h estimadas por mês</div></div><div class="big-money"><span data-plan-out="perHour">'+M.fmtMoney(c.perHour)+'</span>/h</div></div>' +
      '<p class="muted small" data-plan-out="clients">' + (clients ? clients+' cliente(s) neste plano cobrem seu custo mensal completo de '+M.fmtMoney(cost)+'.' : 'Preencha Custos para saber quantos clientes cobrem seu mês.') + '</p></div>';
    }).join("");
    return '<div class="head"><h1>Planos recorrentes</h1></div>' + rows +
    (fallback ? '<p class="muted small">Aviso: um serviço de referência dos planos foi excluído da aba Serviços, então o cálculo usa os valores de reserva (visita R$ 180, vídeo R$ 150, arte R$ 60).</p>' : '') +
    '<p class="muted small">Quantidades editáveis: mensalidade, desconto e hora líquida recalculam a partir dos seus serviços. Fidelidade mínima de 3 meses. Entregas não acumulam para o mês seguinte.</p>';
  }
  window.__rtPlans = { plans: PLANS, qty: planQty, refs: planRefs, calc: planCalc };

  /* --- opções ------------------------------------------------------------------- */

  /* Configurações em três seções (0.3.2.18): Geral, Ritmo de trabalho
     e Método 4D. O indicador "Tudo salvo" mora na Geral. */
  function viewOptions() {
    var s = settings();
    var pcts = window.TTLocal && TTLocal.method4dPercents ? TTLocal.method4dPercents()
      : { das: 5, reserva: 10, lucro: 20, prolabore: 65 };
    var sumPct = DIVISIONS.reduce(function (a, d) { return a + (Number(pcts[d.id]) || 0); }, 0);
    var sumOk = Math.abs(sumPct - 100) <= 0.001;
    var pctRows = DIVISIONS.map(function (d) {
      return '<div class="opt"><div class="opt-text"><div class="opt-title"><i class="rt-4d-dot" style="background:' + d.color + '"></i>' + esc(d.label) + '</div></div>' +
        '<span class="money rt-unit rt-pct"><input class="input" inputmode="decimal" data-method4d-pct="' + d.id + '" value="' + attr(numVal(pcts[d.id])) + '" aria-label="' + attr(d.label) + '"><span>%</span></span></div>';
    }).join("");
    return (
      '<div class="head"><h1>Configurações</h1></div>' +
      '<div class="card" id="rt-config-geral"><h2>Geral</h2>' +
      '<p class="muted small">Linguagem, atualização, aparência e dados.</p>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Idioma</div><div class="opt-sub">Português, inglês ou espanhol.</div></div>' +
      '<button type="button" class="btn btn-sm" data-rt-action="lang-pt">Português</button>' +
      '<button type="button" class="btn btn-sm" data-rt-action="lang-en">English</button>' +
      '<button type="button" class="btn btn-sm" data-rt-action="lang-es">Español</button></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Tema</div><div class="opt-sub">Claro, escuro vantablack ou automático pelo sistema.</div></div>' +
      '<button type="button" class="btn btn-sm" data-rt-action="theme-light">Claro</button>' +
      '<button type="button" class="btn btn-sm" data-rt-action="theme-dark">Escuro</button>' +
      '<button type="button" class="btn btn-sm" data-rt-action="theme-auto">Automático</button></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Versão do app</div><div class="opt-sub" id="rt-update-status">Versão 0.3.2.19. Aperte para verificar se tem versão nova; se tiver, o app baixa, instala e reinicia sozinho.</div></div>' +
      '<button type="button" class="btn btn-sm btn-primary" data-rt-action="app-update">Atualizar</button></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Salvamento</div><div class="opt-sub">Estado da gravação dos seus registros neste Mac. Para desfazer a última alteração, use Cmd+Z.</div></div><span id="save-state" class="save-state ' + SAVE_MAP[saveState][1] + '">' + SAVE_MAP[saveState][0] + '</span></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Armazenamento local</div><div class="opt-sub">Seus registros ficam salvos neste Mac, no banco local do app. Use o arquivo JSON para fazer backup.</div></div><span class="pill is-live">Só neste Mac</span></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Baixar meus dados</div><div class="opt-sub">Uma cópia de tudo o que está neste computador. A planilha abre no Excel ou no Google Planilhas.</div></div>' +
      '<button type="button" class="btn btn-sm" data-action="download-csv">Planilha (.csv)</button><button type="button" class="btn btn-sm" data-action="download-json">Arquivo completo (.json)</button></div></div>' +
      '<div class="card"><h2>Ritmo de trabalho</h2>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Tempo trabalhando</div><div class="opt-sub">Minutos de foco por ciclo. Padrão 45.</div></div>' +
      '<span class="money rt-unit"><input class="input" inputmode="numeric" data-meta="user|me|workMinutes" value="' + attr(moneyValue((window.TTLocal&&TTLocal.meta("user","me","workMinutes"))||45)) + '"><span>min</span></span></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Tempo de pausa</div><div class="opt-sub">Minutos de descanso entre ciclos. Padrão 15.</div></div>' +
      '<span class="money rt-unit"><input class="input" inputmode="numeric" data-meta="user|me|breakMinutes" value="' + attr(moneyValue((window.TTLocal&&TTLocal.meta("user","me","breakMinutes"))||15)) + '"><span>min</span></span></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Horas de trabalho por dia</div><div class="opt-sub">Sua jornada diária, para comparar com o tempo real no programa.</div></div>' +
      '<span class="money rt-unit"><input class="input" inputmode="decimal" data-meta="user|me|dailyHours" value="' + attr(moneyValue((window.TTLocal&&TTLocal.meta("user","me","dailyHours"))||8)) + '"><span>h</span></span></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Jornada de hoje</div><div class="opt-sub" id="rt-day-plan-summary">Jornada e almoço do dia.</div></div>' +
      '<button type="button" class="btn btn-sm" data-rt-action="day-plan-open">Como vai ser hoje?</button></div>' +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Tempo real no programa hoje</div><div class="opt-sub" id="rt-today-actual">Calculando…</div></div></div></div>' +
      '<div class="card"><h2>Método 4D</h2>' +
      '<p class="muted small">Divisão percentual do que entra de projeto. Receita variável não divide. A soma precisa fechar 100%.</p>' +
      pctRows +
      '<div class="opt"><div class="opt-text"><div class="opt-title">Soma</div><div class="opt-sub">' +
      (sumOk ? 'Fecha 100%.' : 'A soma está em ' + pctText(sumPct) + '. Precisa fechar 100% para dividir todo o recebido.') +
      '</div></div><span class="' + (sumOk ? 'rt-sum-ok' : 'rt-sum-bad') + '">' + pctText(sumPct) + '</span></div></div>'
    );
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      link.remove();
    }, 1000);
  }

  function csv() {
    var d = data();
    var cell = function (v) {
      var t = String(v == null ? "" : v);
      return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    var lines = [["Data", "Início", "Fim", "Minutos", "Projeto", "Vídeo", "Sequência aberta", "Etapa", "Como a etapa foi definida", "Onde", "Cliente fixo", "Tipo de atividade"].join(";")];
    var BY = { auto: "automático", manual: "escolhida", plugin: "plugin", hand: "ajustada à mão" };
    var WHERE = { premiere: "Premiere", "after-effects": "After Effects", outside: "fora do Premiere" };
    d.segments.forEach(function (s) {
      var stg = M.STAGE_BY_ID[s.stage];
      lines.push(
        [
          fmtShortDay.format(new Date(s.s0)) + "/" + new Date(s.s0).getFullYear(),
          hhmm(s.s0),
          hhmm(s.s1),
          String(Math.round(((s.s1 - s.s0) / 60000) * 10) / 10).replace(".", ","),
          projectName(d, s.project ? s.project.key : ""),
          videoName(d, s.video ? s.video.key : ""),
          s.open ? s.open.name : "",
          stg ? stg.label : "",
          BY[s.stageBy] || "",
          WHERE[s.where] || "",
          s.clientKey ? ((fixedClientById(s.clientKey) || {}).name || "") : "",
          s.activityType ? (ACTIVITY_LABEL[s.activityType] || s.activityType) : "",
        ]
          .map(cell)
          .join(";"),
      );
    });
    return "﻿" + lines.join("\r\n");
  }

  /* --- eventos ------------------------------------------------------------------- */

  var view = document.getElementById("view");

  view.addEventListener("click", function (e) {
    if (S.justDragged) return;
    var el = e.target.closest("[data-action]");
    if (!el || el.disabled) return;
    var action = el.getAttribute("data-action");
    var d = data();
    var r = route();
    var sel = S.sel ? findItem(d, S.sel) : null;

    if (action === "go") return go(el.getAttribute("data-href"));
    if (action === "range-toggle") {
      S.rangeOpen = !S.rangeOpen;
      if (S.rangeOpen) S.period = "custom";
      saveMonth();
      return render(true);
    }
    if (action === "range-close") {
      S.rangeOpen = false;
      return render(true);
    }
    if (action === "fin-month") {
      var fmParts = String(el.getAttribute("data-month") || "").split("-");
      if (fmParts.length === 2) setFinMonth(el.getAttribute("data-view"),
        { y: Number(fmParts[0]), m: Number(fmParts[1]) - 1 });
      return render(true);
    }
    if (action === "summary-period") {
      S.summaryPeriod = el.getAttribute("data-value");
      try { localStorage.setItem("tt.summaryPeriod", S.summaryPeriod); } catch (e) {}
      return render(true);
    }
    if (action === "period") {
      S.rangeOpen = false;
      S.period = el.getAttribute("data-value");
      saveMonth();
      return render(true);
    }
    if (action === "month-step" || action === "cal-step") {
      // Setas do filtro e do calendário fazem a mesma coisa: vão para o mês ao lado e filtram por ele.
      var base = S.period === "month" || action === "month-step" ? currentMonth() : calendarMonth(periodRange(S.period, data()));
      var next = shiftMonth(base, Number(el.getAttribute("data-step")));
      if (next.y > new Date().getFullYear() || (next.y === new Date().getFullYear() && next.m > new Date().getMonth())) return;
      S.month = next;
      S.period = "month";
      S.rangeOpen = false;
      saveMonth();
      return render(true);
    }
    if (action === "status") {
      var statusValue = el.getAttribute("data-value");
      postMeta("project", r.key, "status", statusValue, "Status salvo");
      if (statusValue === "entregue" && !M.getMeta(d.state, "project", r.key, "deliveredAt"))
        return postMeta("project", r.key, "deliveredAt", M.dayKey(Date.now()), "Entregue em salvo");
      if (statusValue !== "entregue")
        return postMeta("project", r.key, "deliveredAt", "", "Status salvo");
      return;
    }
    if (action === "block") {
      S.sel = S.sel === el.getAttribute("data-id") ? null : el.getAttribute("data-id");
      S.armed = null;
      return render(true);
    }
    if (action === "setting-toggle") {
      var field = el.getAttribute("data-field");
      return postMeta("user", "me", field, !(settings()[field] === true), "Opção salva");
    }
    if (action === "download-csv") return download("time-tracker.csv", csv(), "text/csv;charset=utf-8");
    if (action === "download-json") {
      var exportObj = window.TTLocal && window.TTLocal.exportData ? window.TTLocal.exportData() : { records: S.records };
      return download("realtracker-backup.json", JSON.stringify(Object.assign({ schema: M.SCHEMA, exportedAt: new Date().toISOString() }, exportObj), null, 1), "application/json");
    }
    if (action === "sel-cancel") {
      S.selRange = null;
      return render(true);
    }
    if (action === "sel-idle" || action === "sel-stage") {
      var sr = S.selRange;
      S.selRange = null;
      if (!sr) return;
      var rsel = action === "sel-idle" ? M.toIdle(d.segments, sr.from, sr.to) : M.retag(d.segments, sr.from, sr.to, { stage: el.getAttribute("data-stage") }, "edit");
      if (!rsel) {
        render(true);
        return toast("Não há tempo contado nesse intervalo.", true);
      }
      return post([rsel], action === "sel-idle" ? "Marcado como parado" : "Etapa trocada");
    }
    if (action === "range-idle") {
      var ds0 = M.dayFromKey(r.day);
      var f0 = parseHHMM(document.getElementById("rg-from").value, ds0);
      var t0 = parseHHMM(document.getElementById("rg-to").value, ds0);
      if (!(t0 > f0)) return toast("Confira os horários (ex.: 17:30 e 17:40).", true);
      var ri = M.toIdle(d.segments, f0, t0);
      if (!ri) return toast("Não há tempo contado nesse intervalo.", true);
      return post([ri], "Marcado como parado");
    }
    if (action === "range-retag") {
      var dayStart = M.dayFromKey(r.day);
      var from = parseHHMM(document.getElementById("rg-from").value, dayStart);
      var to = parseHHMM(document.getElementById("rg-to").value, dayStart);
      if (!(to > from)) return toast("Confira os horários (ex.: 14:00 e 15:30).", true);
      var rec = M.retag(d.segments, from, to, { stage: document.getElementById("rg-stage").value }, "edit");
      if (!rec) return toast("Não há tempo nesse intervalo.", true);
      return post([rec], "Etapa trocada");
    }
    if (action === "ov-add-value") {
      S.ovAddValue = el.getAttribute("data-key");
      S.ovFocusPending = true;
      return render(true);
    }
    if (action === "ov-cancel-value") {
      S.ovAddValue = null;
      return render(true);
    }
    if (action === "ov-save-value") {
      var ovKey = el.getAttribute("data-key");
      var ovInput = document.getElementById("ov-value-input");
      var ovValue = parseMoney(ovInput ? ovInput.value : "");
      if (!(ovValue > 0)) {
        toast(ovT("ovToastBadValue"), true);
        if (ovInput) ovInput.focus();
        return;
      }
      S.ovAddValue = null;
      return postMeta("project", ovKey, "charged", ovValue, ovT("ovToastValueSaved"));
    }
    if (action === "ov-not-billable") {
      if (S.ovAddValue === el.getAttribute("data-key")) S.ovAddValue = null;
      return postMeta("project", el.getAttribute("data-key"), "nonBillable", "1", ovT("ovToastNonBillable"));
    }
    if (action === "ov-billable-again") {
      return postMeta("project", el.getAttribute("data-key"), "nonBillable", "", ovT("ovToastBillableAgain"));
    }
    if (!sel) return;
    if (action === "ed-stage") {
      var rs = sel.parts ? M.editGroup(sel, { stage: el.getAttribute("data-stage") }) : M.editOne(sel, { stage: el.getAttribute("data-stage") });
      if (rs) post([rs], "Etapa trocada");
      return;
    }
    if (action === "ed-time") {
      var ds = M.startOfDay(sel.s0);
      var a = parseHHMM(document.getElementById("ed-start").value, ds);
      var b = sel.live ? sel.s1 : parseHHMM(document.getElementById("ed-end").value, M.startOfDay(sel.s1));
      if (!(b > a)) return toast("Confira os horários.", true);
      if (b > Date.now()) return toast("O fim não pode ficar no futuro.", true);
      var times = sel.live ? { start: M.iso(a) } : { start: M.iso(a), end: M.iso(b) };
      var rt = sel.parts ? M.editGroup(sel, times) : M.editOne(sel, times);
      if (rt) post([rt], "Horário salvo");
      return;
    }
    if (action === "ed-split") {
      var at = parseHHMM(document.getElementById("ed-split").value, M.startOfDay(sel.s0));
      var sp = M.splitOne(sel, at);
      if (!sp) return toast("Escolha um horário dentro do trecho.", true);
      S.sel = sp.segments[0].id;
      return post([sp], "Trecho dividido");
    }
    if (action === "ed-delete") {
      if (S.armed !== sel.id) {
        S.armed = sel.id;
        return render(true);
      }
      S.armed = null;
      S.sel = null;
      return post([sel.parts ? M.removeGroup(sel) : M.removeOne(sel)], "Trecho apagado");
    }
    if (action === "ed-idle-work") {
      S.sel = null;
      return post([sel.parts ? M.idleGroupToWork(sel) : M.idleToWork(sel)], "Contado como trabalho");
    }
  });

  document.addEventListener("click", function (e) {
    if (S.rangeOpen && !e.target.closest(".seg-range")) {
      S.rangeOpen = false;
      render(true);
    }
    if (S.selRange && !S.justDragged && !e.target.closest(".tl-pop")) {
      S.selRange = null;
      render(true);
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && (S.rangeOpen || S.selRange)) {
      S.rangeOpen = false;
      S.selRange = null;
      render(true);
    }
  });

  // Arrastar na linha do dia marca um intervalo (de minuto em minuto). Um clique sem arrastar
  // continua selecionando o bloco.
  var drag = null;
  view.addEventListener("mousedown", function (e) {
    var tl = e.target.closest && e.target.closest("[data-tl]");
    if (!tl || !S.tl || e.button !== 0) return;
    var rect = tl.getBoundingClientRect();
    drag = { rect: rect, x0: e.clientX, moved: false, el: tl };
    e.preventDefault();
  });
  function timeAt(x) {
    var f = Math.max(0, Math.min(1, (x - drag.rect.left) / drag.rect.width));
    var t = S.tl.a + f * (S.tl.b - S.tl.a);
    t = Math.round(t / 60000) * 60000;
    return Math.min(t, Date.now());
  }
  document.addEventListener("mousemove", function (e) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 5) return;
    drag.moved = true;
    var t0 = timeAt(drag.x0);
    var t1 = timeAt(e.clientX);
    var from = Math.min(t0, t1);
    var to = Math.max(t0, t1);
    // Desenha a seleção direto no elemento (sem redesenhar a página enquanto arrasta).
    var sel = drag.el.querySelector(".tl-sel");
    if (!sel) {
      sel = document.createElement("span");
      sel.className = "tl-sel";
      drag.el.appendChild(sel);
    }
    sel.style.left = tlPos(from);
    sel.style.width = "calc(" + tlPos(to) + " - " + tlPos(from) + ")";
    sel.setAttribute("data-label", hhmm(from) + " – " + hhmm(to));
    drag.from = from;
    drag.to = to;
  });
  document.addEventListener("mouseup", function () {
    if (!drag) return;
    var dd = drag;
    drag = null;
    if (!dd.moved || !(dd.to - dd.from >= 60000)) return;
    S.justDragged = true;
    setTimeout(function () {
      S.justDragged = false;
    }, 0);
    S.sel = null;
    S.armed = null;
    S.selRange = { from: dd.from, to: dd.to };
    render(true);
  });

  view.addEventListener("change", function (e) {
    var el = e.target;
    var metaSpec = el.getAttribute("data-meta");
    if (metaSpec) {
      var parts = metaSpec.split("|");
      var value = parseMoney(el.value);
      if (Number.isNaN(value)) {
        toast("Use só números, como 150 ou 1.200,50.", true);
        return;
      }
      return postMeta(parts[0], parts.slice(1, -1).join("|"), parts[parts.length - 1], value, value == null ? "Valor apagado" : "Valor salvo");
    }
    var action = el.getAttribute("data-action");
    if (action === "setting-select") {
      return postMeta("user", "me", el.getAttribute("data-field"), Number(el.value), "Opção salva");
    }
    if (action === "fin-month-input" && el.value) {
      var fiParts = String(el.value).split("-");
      if (fiParts.length === 2) setFinMonth(el.getAttribute("data-view"),
        { y: Number(fiParts[0]), m: Number(fiParts[1]) - 1 });
      return render(true);
    }
    if (action === "day-pick" && el.value) return go("#/dia/" + el.value);
    if (action === "range" && el.value) {
      S.range = S.range || {};
      S.range[el.getAttribute("data-field")] = el.value;
      try {
        localStorage.setItem("tt.range", JSON.stringify(S.range));
      } catch (err) {}
      return render(true);
    }
    if (action === "ed-move") {
      var d = data();
      var sel = S.sel ? findItem(d, S.sel) : null;
      if (!sel) return;
      var vk = el.value;
      var mv = { video: { key: vk, name: videoName(d, vk) } };
      var rec = sel.parts ? M.editGroup(sel, mv) : M.editOne(sel, mv);
      if (rec) post([rec], "Movido para " + videoName(d, vk));
    }
  });

  document.addEventListener("keydown", function (e) {
    // Cmd+Z / Ctrl+Z desfaz (fora de campos de texto, onde o atalho é do próprio campo).
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === "z" || e.key === "Z") && !busyTyping()) {
      e.preventDefault();
      undo();
    }
  });

  view.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target.matches("input[data-meta]")) e.target.blur();
    if (e.key === "Enter" && e.target.id === "ov-value-input") {
      var ovSave = view.querySelector('[data-action="ov-save-value"]');
      if (ovSave) ovSave.click();
    }
  });

  /* --- desenho -------------------------------------------------------------------- */

  function busyTyping() {
    var a = document.activeElement;
    return a && (a.tagName === "INPUT" || a.tagName === "SELECT" || a.tagName === "TEXTAREA");
  }

  function render(force) {
    if (!force && busyTyping()) return;
    var r = route();
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      var n = a.getAttribute("data-nav");
      a.classList.toggle("is-on", n === r.name || (n === "overview" && r.name === "project") || (n === "fixedClients" && r.name === "fixedClient"));
    });
    if (S.unauthorized) {
      view.innerHTML =
        '<div class="gone"><h1>RealTracker</h1><p>Não foi possível carregar seus dados locais.</p></div>';
      return;
    }
    if (!S.resolved) {
      view.innerHTML = S.offline
        ? '<div class="gone"><h1>Dados indisponíveis</h1><p>Feche e abra o RealTracker e tente novamente.</p></div>'
        : '<p class="loading">Carregando…</p>';
      return;
    }
    if ((r.name === "projects" || r.name === "costs" || r.name === "variables" || r.name === "equipment" || r.name === "quote" || r.name === "services" || r.name === "plans" || r.name === "fixedClients" || r.name === "fixedClient" || r.name === "freelas" || r.name === "demands") && !force) return;
    var html;
    if (r.name === "projects") html = viewProjects();
    else if (r.name === "costs") html = viewCosts();
    else if (r.name === "variables") html = viewVariables();
    else if (r.name === "equipment") html = viewEquipment();
    else if (r.name === "quote") html = viewQuote();
    else if (r.name === "services") html = viewServices();
    else if (r.name === "summary") html = viewSummary();
    else if (r.name === "plans") html = viewPlans();
    else if (r.name === "fixedClients") html = viewFixedClients();
    else if (r.name === "freelas") html = viewFreelas();
    else if (r.name === "demands") html = viewDemands();
    else if (r.name === "fixedClient") html = viewFixedClient(r);
    else if (r.name === "project") html = viewProject(r);
    else if (r.name === "day") html = viewDay(r);
    else if (r.name === "options") html = viewOptions();
    else html = viewOverview();
    var y = window.scrollY;
    view.innerHTML = html;
    window.scrollTo(0, y);
    S.lastRender = Date.now();
    layoutTimeline();
    if (S.ovFocusPending) {
      S.ovFocusPending = false;
      var ovInputEl = document.getElementById("ov-value-input");
      if (ovInputEl) ovInputEl.focus();
    }
    if (r.name === "project" && r.q.focus === "cobrado" && force) {
      var input = document.getElementById("charged-input");
      if (input) {
        input.scrollIntoView({ block: "center" });
        input.focus();
      }
    }
  }

  /* --- início e atualização ----------------------------------------------------------- */

  Promise.all([loadRecords(), loadLive()])
    .catch(function () {})
    .then(function () {
      render(true);
    });

  // Ao vivo: topo a cada 2 s; números da tela a cada 10 s (sem atrapalhar quem está digitando).
  setInterval(function () {
    loadLive()
      .then(function () {
        if (Date.now() - S.lastRender > 10000) render(false);
      })
      .catch(function () {
        renderLive();
      });
  }, 2000);
  setInterval(function () {
    loadRecords()
      .then(function () {
        render(false);
      })
      .catch(function () {});
  }, 30000);
})();
