/* Time Tracker — modelo de dados compartilhado pelo painel e pela página de análise.
 *
 * Tudo é um REGISTRO que só cresce (nunca se apaga nem se reescreve uma linha):
 *   segment  trecho de trabalho: projeto, vídeo (sequência mãe), sequência aberta, etapa, início e fim
 *   idle     trecho parado (pausa automática por falta de atividade)
 *   replace  correção: troca alguns registros (targets) por outros (segments). O original fica guardado.
 *   meta     um valor: valor da hora, quanto cobrou, status, opções. Vale o mais recente (campo at).
 *
 * Campos comuns: v (versão do formato), id (único), type, at (quando foi criado), device, user.
 * O mesmo formato vai para o servidor da Brainstorm depois: como cada registro tem id único,
 * enviar duas vezes não duplica, e juntar o que veio de dois computadores é só somar as listas.
 */
(function (root) {
  "use strict";

  var SCHEMA = 1;

  var STAGES = [
    { id: "organizacao", label: "Organização", short: "Organização", color: "#7C878D" },
    { id: "decupagem", label: "Decupagem", short: "Decupagem", color: "#5DA9E9" },
    { id: "montagem", label: "Montagem", short: "Montagem", color: "#1ccfa5" },
    { id: "motion", label: "Motion e Efeitos", short: "Motion", color: "#F08FB0" },
    { id: "color", label: "Color grading", short: "Color", color: "#F5B94A" },
    { id: "audio", label: "Áudio", short: "Áudio", color: "#B08CF0" },
    { id: "revisao", label: "Revisão", short: "Revisão", color: "#E9EEF0" },
  ];
  var STAGE_BY_ID = {};
  STAGES.forEach(function (s) {
    STAGE_BY_ID[s.id] = s;
  });

  // Opções da pessoa (guardadas como meta de escopo "user"). Valores padrão:
  var SETTINGS_DEFAULTS = {
    rate: null, // valor da hora padrão (R$)
    goal: null, // objetivo de valor da hora (R$)
    idleMinutes: 5, // pausa sozinho depois de X min sem mexer
    countOutside: false, // continuar contando fora do Premiere
    countInAE: true, // continuar contando com o After Effects na frente
    autoStage: true, // descobrir a etapa sozinho
    sync: true, // guardar na conta da pessoa no site (Opções → Seus dados)
  };

  var GENERAL_SUFFIX = "#geral";

  function uuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    var b = new Uint8Array(16);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(b);
    } else {
      for (var i = 0; i < 16; i += 1) b[i] = Math.floor(Math.random() * 256);
    }
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map
      .call(b, function (x) {
        return ("0" + x.toString(16)).slice(-2);
      })
      .join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  function iso(ms) {
    return new Date(ms).toISOString();
  }

  function ms(value) {
    if (typeof value === "number") return value;
    var t = Date.parse(value);
    return isNaN(t) ? 0 : t;
  }

  function generalVideo(project) {
    return { key: (project && project.key ? project.key : "") + GENERAL_SUFFIX, name: "Geral do projeto" };
  }

  function isGeneralVideo(key) {
    return typeof key === "string" && key.slice(-GENERAL_SUFFIX.length) === GENERAL_SUFFIX;
  }

  /* ----------------------------------------------------------------------------
   * Resolver: aplica as correções e devolve o estado "efetivo".
   * -------------------------------------------------------------------------- */

  function cloneTimed(rec) {
    var copy = {};
    for (var k in rec) if (Object.prototype.hasOwnProperty.call(rec, k)) copy[k] = rec[k];
    copy.s0 = ms(rec.start);
    copy.s1 = ms(rec.end);
    return copy;
  }

  function resolve(records) {
    var list = (records || []).slice();
    // Ordem estável por "at" (quando o registro foi criado).
    list.forEach(function (r, i) {
      r.__i = i;
    });
    list.sort(function (a, b) {
      var d = ms(a.at) - ms(b.at);
      return d !== 0 ? d : a.__i - b.__i;
    });

    var timed = {}; // id -> segment/idle efetivo
    var meta = {}; // scope|key|field -> { value, at }
    var seenIds = {};
    var history = []; // correções e valores que ainda valem (o "Desfazer" volta o mais recente)

    // "revert" desfaz correções (replace) e valores (meta): o registro desfeito é ignorado.
    // Desfazer é sempre do mais recente para o mais antigo, então uma correção nunca fica
    // apontando para pedaços de outra que já foi desfeita.
    var reverted = {};
    list.forEach(function (r) {
      if (r && r.type === "revert") {
        (r.targets || []).forEach(function (id) {
          reverted[id] = r.id;
        });
      }
    });

    list.forEach(function (r) {
      delete r.__i;
      if (!r || !r.id || seenIds[r.id]) return;
      seenIds[r.id] = true;
      if (reverted[r.id]) return;
      if (r.type === "segment" || r.type === "idle") {
        var item = cloneTimed(r);
        if (item.s1 > item.s0) timed[r.id] = item;
      } else if (r.type === "replace") {
        var span0 = Infinity;
        var span1 = -Infinity;
        (r.targets || []).forEach(function (id) {
          if (timed[id]) {
            span0 = Math.min(span0, timed[id].s0);
            span1 = Math.max(span1, timed[id].s1);
          }
          delete timed[id];
        });
        // O intervalo mostrado no "Desfazer": o que a pessoa marcou (range) ou o dos trechos afetados.
        if (r.range) {
          span0 = ms(r.range.start);
          span1 = ms(r.range.end);
        }
        history.push({ id: r.id, type: "replace", reason: r.reason || "edit", at: r.at, s0: span0, s1: span1, n: (r.targets || []).length });
        (r.segments || []).forEach(function (seg) {
          if (!seg || !seg.id || timed[seg.id]) return;
          var copy = cloneTimed(seg);
          copy.type = seg.type || "segment";
          copy.hand = true;
          copy.at = r.at;
          if (copy.s1 > copy.s0) timed[seg.id] = copy;
        });
      } else if (r.type === "meta") {
        var mk = r.scope + "|" + r.key + "|" + r.field;
        var prev = meta[mk];
        history.push({ id: r.id, type: "meta", scope: r.scope, key: r.key, field: r.field, value: r.value, at: r.at });
        if (!prev || ms(prev.at) <= ms(r.at)) meta[mk] = { value: r.value, at: r.at };
      }
    });

    var segments = [];
    var idles = [];
    Object.keys(timed).forEach(function (id) {
      var t = timed[id];
      if (t.type === "idle") idles.push(t);
      else segments.push(t);
    });
    var byStart = function (a, b) {
      return a.s0 - b.s0;
    };
    segments.sort(byStart);
    idles.sort(byStart);

    // Nomes mais recentes de projetos e vídeos.
    var projects = {};
    var videos = {};
    segments.forEach(function (s) {
      if (s.project && s.project.key) {
        var p = projects[s.project.key];
        var names = p ? p.names : {};
        // nome -> quando apareceu pela primeira vez (o arquivo original costuma aparecer antes da cópia)
        if (s.project.name && !(names[s.project.name] <= s.s0)) names[s.project.name] = s.s0;
        if (!p || p.last <= s.s1) {
          projects[s.project.key] = {
            key: s.project.key,
            name: s.project.name || "Projeto sem nome",
            path: s.project.path || "",
            last: s.s1,
            names: names, // todos os nomes que este projeto já teve, com a primeira vez de cada
          };
        }
      }
      if (s.video && s.video.key) {
        var v = videos[s.video.key];
        if (!v || v.last <= s.s1) {
          videos[s.video.key] = {
            key: s.video.key,
            name: s.video.name || "Sequência sem nome",
            project: s.project ? s.project.key : "",
            last: s.s1,
          };
        }
      }
    });

    return { segments: segments, idles: idles, meta: meta, projects: projects, videos: videos, history: history };
  }

  function getMeta(state, scope, key, field) {
    var m = state.meta[scope + "|" + key + "|" + field];
    return m ? m.value : undefined;
  }

  function settings(state, user) {
    var out = {};
    Object.keys(SETTINGS_DEFAULTS).forEach(function (k) {
      var v = getMeta(state, "user", user || "me", k);
      out[k] = v === undefined || v === null || v === "" ? SETTINGS_DEFAULTS[k] : v;
    });
    // Campos fora dos padrões (services, equipment, proLabore, hoursMonth,
    // planQty etc.) também são configurações do usuário: sem isto eles eram
    // descartados na leitura e cada recarregamento perdia o que foi salvo.
    var prefix = "user|" + (user || "me") + "|";
    Object.keys(state.meta || {}).forEach(function (mk) {
      if (mk.indexOf(prefix) === 0) out[mk.slice(prefix.length)] = state.meta[mk].value;
    });
    return out;
  }

  /* ----------------------------------------------------------------------------
   * Datas. No painel e na página: no fuso do computador da pessoa. No servidor (que roda em
   * outro fuso): no fuso da pessoa, escolhido com withTimeZone.
   * -------------------------------------------------------------------------- */

  var tzFmt = null; // null = fuso do computador

  function makeTzFormat(tz) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch (e) {
      return null;
    }
  }

  function validTimeZone(tz) {
    return typeof tz === "string" && tz.length > 0 && tz.length < 64 && makeTzFormat(tz) !== null;
  }

  /**
   * Roda fn (SÍNCRONA) com as datas no fuso tz (ex. "America/Sao_Paulo") e volta ao anterior.
   * Fuso vazio ou inválido = fuso do computador.
   */
  function withTimeZone(tz, fn) {
    var prev = tzFmt;
    tzFmt = tz ? makeTzFormat(tz) : null;
    try {
      return fn();
    } finally {
      tzFmt = prev;
    }
  }

  // Data e hora que o relógio da pessoa mostra num instante.
  function clockParts(msValue) {
    if (!tzFmt) {
      var d = new Date(msValue);
      return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
    }
    var o = {};
    tzFmt.formatToParts(new Date(msValue)).forEach(function (p) {
      o[p.type] = p.value;
    });
    return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, mi: Number(o.minute) };
  }

  // Instante em que o relógio da pessoa marca a meia-noite de y-m-d (m de 1 a 12; d pode passar do mês).
  function midnight(y, m, d) {
    if (!tzFmt) return new Date(y, m - 1, d).getTime();
    var target = Date.UTC(y, m - 1, d);
    var guess = target;
    // Ajusta pela diferença entre o relógio do fuso e o UTC (2 voltas cobrem o horário de verão).
    for (var i = 0; i < 3; i += 1) {
      var p = clockParts(guess);
      var diff = target - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
      if (!diff) break;
      guess += diff;
    }
    return guess;
  }

  function dayKey(msValue) {
    var p = clockParts(msValue);
    return p.y + "-" + ("0" + p.m).slice(-2) + "-" + ("0" + p.d).slice(-2);
  }

  function startOfDay(msValue) {
    var p = clockParts(msValue);
    var t = midnight(p.y, p.m, p.d);
    // Onde a meia-noite não existe (horário de verão), o dia começa na primeira hora que existe.
    return t > msValue ? msValue : t;
  }

  function nextDay(msValue) {
    var p = clockParts(msValue);
    var t = midnight(p.y, p.m, p.d + 1);
    return t > msValue ? t : msValue + 86400000;
  }

  function dayFromKey(key) {
    var p = String(key).split("-");
    return midnight(Number(p[0]), Number(p[1]), Number(p[2]));
  }

  // Dia da semana (0 = domingo) no relógio da pessoa.
  function weekday(msValue) {
    var p = clockParts(msValue);
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  }

  // Parte um trecho em pedaços por dia (um trecho que passa da meia-noite conta nos dois dias).
  function splitByDay(seg) {
    var out = [];
    var a = seg.s0;
    while (a < seg.s1) {
      var b = Math.min(seg.s1, nextDay(a));
      out.push({ day: dayKey(a), s0: a, s1: b, sec: (b - a) / 1000 });
      a = b;
    }
    return out;
  }

  // Corta um trecho a um intervalo [from, to).
  function clip(seg, from, to) {
    var a = Math.max(seg.s0, from == null ? -Infinity : from);
    var b = Math.min(seg.s1, to == null ? Infinity : to);
    return b > a ? (b - a) / 1000 : 0;
  }

  /* ----------------------------------------------------------------------------
   * Somas.
   * -------------------------------------------------------------------------- */

  function emptyStages() {
    var o = {};
    STAGES.forEach(function (s) {
      o[s.id] = 0;
    });
    return o;
  }

  // filter: { from, to, project, video }
  function summarize(segments, filter) {
    filter = filter || {};
    var sum = {
      total: 0,
      byStage: emptyStages(),
      byDay: {},
      byDayStage: {},
      byProject: {},
      byVideo: {},
      byWeekday: [0, 0, 0, 0, 0, 0, 0],
      first: null,
      last: null,
    };
    segments.forEach(function (seg) {
      if (filter.project && (!seg.project || seg.project.key !== filter.project)) return;
      if (filter.video && (!seg.video || seg.video.key !== filter.video)) return;
      splitByDay(seg).forEach(function (piece) {
        var sec = clip(piece, filter.from, filter.to);
        if (sec <= 0) return;
        sum.total += sec;
        if (sum.byStage[seg.stage] !== undefined) sum.byStage[seg.stage] += sec;
        sum.byDay[piece.day] = (sum.byDay[piece.day] || 0) + sec;
        var ds = sum.byDayStage[piece.day] || (sum.byDayStage[piece.day] = emptyStages());
        if (ds[seg.stage] !== undefined) ds[seg.stage] += sec;
        sum.byWeekday[weekday(piece.s0)] += sec;
        var pk = seg.project ? seg.project.key : "";
        var vk = seg.video ? seg.video.key : "";
        var bp = sum.byProject[pk] || (sum.byProject[pk] = { total: 0, byStage: emptyStages(), last: 0, first: Infinity });
        bp.total += sec;
        if (bp.byStage[seg.stage] !== undefined) bp.byStage[seg.stage] += sec;
        bp.last = Math.max(bp.last, piece.s1);
        bp.first = Math.min(bp.first, piece.s0);
        var bv =
          sum.byVideo[vk] || (sum.byVideo[vk] = { total: 0, byStage: emptyStages(), last: 0, first: Infinity, project: pk });
        bv.total += sec;
        if (bv.byStage[seg.stage] !== undefined) bv.byStage[seg.stage] += sec;
        bv.last = Math.max(bv.last, piece.s1);
        bv.first = Math.min(bv.first, piece.s0);
        sum.first = sum.first == null ? piece.s0 : Math.min(sum.first, piece.s0);
        sum.last = sum.last == null ? piece.s1 : Math.max(sum.last, piece.s1);
      });
    });
    return sum;
  }

  /* ----------------------------------------------------------------------------
   * Dinheiro: valor da hora, quanto cobrou, meta.
   * -------------------------------------------------------------------------- */

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : null;
  }

  // Valor da hora: um só, o das Opções ("quanto eu acredito que a minha hora vale").
  // Valores antigos por projeto/vídeo (versão de testes) são ignorados.
  function rateFor(state, user) {
    return num(settings(state, user).rate);
  }

  // Quanto foi cobrado pelo projeto (único lugar onde a pessoa coloca o valor que recebeu).
  function chargedOf(state, projectKey) {
    return num(getMeta(state, "project", projectKey, "charged"));
  }

  /**
   * Quanto a hora está valendo num projeto: o valor cobrado ÷ o tempo do projeto inteiro.
   * Devolve null sem valor cobrado. Com objetivo, diz se está dentro e quanto tempo sobra/passou.
   */
  function projectMoney(state, projectKey, seconds) {
    var charged = chargedOf(state, projectKey);
    var goal = num(settings(state, "me").goal);
    if (!(goal > 0)) goal = null;
    var rate = rateFor(state, "me");
    return {
      charged: charged,
      seconds: seconds,
      perHour: charged != null && seconds > 0 ? charged / (seconds / 3600) : null,
      goal: goal,
      status: charged != null ? goalStatus(charged, seconds, goal) : null,
      rate: rate,
      worth: rate != null ? (seconds / 3600) * rate : null, // quanto este tempo vale pelo valor da hora
    };
  }

  // Situação em relação à meta: dentro (com tempo que sobra) ou abaixo (com o valor real da hora).
  function goalStatus(charged, seconds, goal) {
    if (charged == null || goal == null || goal <= 0) return null;
    var hours = seconds / 3600;
    var budgetSec = (charged / goal) * 3600;
    var perHour = hours > 0 ? charged / hours : null;
    return {
      within: seconds <= budgetSec,
      leftSec: Math.max(0, budgetSec - seconds),
      overSec: Math.max(0, seconds - budgetSec),
      perHour: perHour,
      goal: goal,
      charged: charged,
    };
  }

  /* ----------------------------------------------------------------------------
   * Correções (geram um registro "replace").
   * -------------------------------------------------------------------------- */

  function baseCopy(seg) {
    var out = {};
    ["type", "project", "video", "open", "stage", "stageBy", "where", "device", "user", "clientKey", "activityType", "deliverable", "alteration"].forEach(function (k) {
      if (seg[k] !== undefined) out[k] = seg[k];
    });
    out.type = seg.type || "segment";
    return out;
  }

  function piece(seg, a, b, changes) {
    var out = baseCopy(seg);
    out.id = uuid();
    out.start = iso(a);
    out.end = iso(b);
    out.from = seg.id;
    if (changes) {
      for (var k in changes) if (Object.prototype.hasOwnProperty.call(changes, k)) out[k] = changes[k];
    }
    return out;
  }

  // Tira o intervalo [from, to) de todos os trechos que encostam nele.
  function discount(segments, from, to, reason) {
    var targets = [];
    var pieces = [];
    segments.forEach(function (seg) {
      if (seg.s1 <= from || seg.s0 >= to) return;
      targets.push(seg.id);
      if (seg.s0 < from) pieces.push(piece(seg, seg.s0, from));
      if (seg.s1 > to) pieces.push(piece(seg, to, seg.s1));
    });
    if (!targets.length) return null;
    return { type: "replace", reason: reason || "discount", targets: targets, segments: pieces, range: { start: iso(from), end: iso(to) } };
  }

  /* "Descontar 1h" = tirar a última 1 hora de TRABALHO contado (não de relógio): volta pelos trechos,
   * do mais recente para o mais antigo (mesmo de outro dia ou de antes de reabrir o Premiere), até
   * somar o pedido. Devolve o início do intervalo a descontar e quanto cabe nele (menos se não houver). */
  function workedSince(segments, seconds, until) {
    var need = seconds * 1000;
    var list = segments
      .filter(function (s) {
        return s.s0 < until;
      })
      .sort(function (a, b) {
        return b.s1 - a.s1;
      });
    var from = until;
    var got = 0;
    for (var i = 0; i < list.length && got < need; i += 1) {
      var s1 = Math.min(list[i].s1, from);
      if (s1 <= list[i].s0) continue;
      var take = Math.min(s1 - list[i].s0, need - got);
      got += take;
      from = s1 - take;
    }
    return { from: from, seconds: got / 1000 };
  }

  // Troca a etapa (e/ou o vídeo) no intervalo [from, to) dos trechos que encostam nele.
  function retag(segments, from, to, changes, reason) {
    var targets = [];
    var pieces = [];
    segments.forEach(function (seg) {
      if (seg.s1 <= from || seg.s0 >= to) return;
      targets.push(seg.id);
      var a = Math.max(seg.s0, from);
      var b = Math.min(seg.s1, to);
      if (seg.s0 < a) pieces.push(piece(seg, seg.s0, a));
      pieces.push(piece(seg, a, b, changes));
      if (seg.s1 > b) pieces.push(piece(seg, b, seg.s1));
    });
    if (!targets.length) return null;
    return { type: "replace", reason: reason || "edit", targets: targets, segments: pieces, range: { start: iso(from), end: iso(to) } };
  }

  // Marca o intervalo [from, to) como parado: o tempo sai da conta e aparece listrado (dá para desfazer).
  function toIdle(segments, from, to) {
    var rec = retag(segments, from, to, { type: "idle" }, "to-idle");
    if (!rec) return null;
    rec.segments.forEach(function (p) {
      if (p.type === "idle") delete p.stageBy;
    });
    return rec;
  }

  function editOne(seg, changes) {
    var a = changes.start != null ? ms(changes.start) : seg.s0;
    var b = changes.end != null ? ms(changes.end) : seg.s1;
    if (!(b > a)) return null;
    var rest = {};
    for (var k in changes) if (k !== "start" && k !== "end") rest[k] = changes[k];
    return { type: "replace", reason: "edit", targets: [seg.id], segments: [piece(seg, a, b, rest)] };
  }

  function splitOne(seg, at) {
    if (!(at > seg.s0 && at < seg.s1)) return null;
    return { type: "replace", reason: "split", targets: [seg.id], segments: [piece(seg, seg.s0, at), piece(seg, at, seg.s1)] };
  }

  function removeOne(seg) {
    return { type: "replace", reason: "delete", targets: [seg.id], segments: [] };
  }

  // Um trecho parado vira trabalho (na etapa e no vídeo em que estava).
  function idleToWork(idle) {
    var seg = piece(idle, idle.s0, idle.s1, { type: "segment", stageBy: "hand" });
    return { type: "replace", reason: "idle-to-work", targets: [idle.id], segments: [seg] };
  }

  /* ----------------------------------------------------------------------------
   * Blocos: trechos seguidos do mesmo projeto, vídeo e etapa (com no máximo `gapMs` entre eles)
   * aparecem juntos na tela. Os registros continuam separados; corrigir o bloco corrige as partes.
   * -------------------------------------------------------------------------- */

  function sameKey(a, b) {
    return (a ? a.key : "") === (b ? b.key : "");
  }

  function outsideOf(s) {
    if (typeof s.outsideSec === "number" || typeof s.aeSec === "number") return (s.outsideSec || 0) + (s.aeSec || 0);
    return s.where && s.where !== "premiere" ? (s.s1 - s.s0) / 1000 : 0;
  }

  function mergeBlocks(items, gapMs) {
    var gap = gapMs == null ? 120000 : gapMs;
    var out = [];
    items
      .slice()
      .sort(function (a, b) {
        return a.s0 - b.s0;
      })
      .forEach(function (s) {
        var type = s.type || "segment";
        var last = out[out.length - 1];
        if (
          last &&
          last.type === type &&
          sameKey(last.project, s.project) &&
          sameKey(last.video, s.video) &&
          (type === "idle" || last.stage === s.stage) &&
          (last.activityType || "") === (s.activityType || "") &&
          (last.clientKey || "") === (s.clientKey || "") &&
          s.s0 - last.s1 <= gap
        ) {
          last.parts.push(s);
          last.s1 = Math.max(last.s1, s.s1);
          last.sec += (s.s1 - s.s0) / 1000;
          last.outsideSec += outsideOf(s);
          last.live = last.live || Boolean(s.live);
          last.hand = last.hand || Boolean(s.hand);
          last.recovered = last.recovered || Boolean(s.recovered);
          return;
        }
        out.push({
          id: "g:" + s.id,
          type: type,
          project: s.project,
          video: s.video,
          open: s.open,
          stage: s.stage,
          clientKey: s.clientKey,
          activityType: s.activityType,
          s0: s.s0,
          s1: s.s1,
          sec: (s.s1 - s.s0) / 1000,
          outsideSec: outsideOf(s),
          parts: [s],
          live: Boolean(s.live),
          hand: Boolean(s.hand),
          recovered: Boolean(s.recovered),
        });
      });
    return out;
  }

  // Corrige um bloco inteiro: etapa/vídeo em todas as partes; início no primeiro, fim no último.
  function editGroup(group, changes) {
    var start = changes.start != null ? ms(changes.start) : null;
    var end = changes.end != null ? ms(changes.end) : null;
    var rest = {};
    for (var k in changes) if (k !== "start" && k !== "end") rest[k] = changes[k];
    var hasRest = Object.keys(rest).length > 0;
    var parts = group.parts;
    var targets = [];
    var pieces = [];
    parts.forEach(function (p, i) {
      var a = p.s0;
      var b = p.s1;
      if (start != null) a = i === 0 ? start : Math.max(a, start);
      if (end != null) b = i === parts.length - 1 ? end : Math.min(b, end);
      if (!(b > a)) {
        targets.push(p.id); // ficou fora do novo horário
        return;
      }
      if (!hasRest && a === p.s0 && b === p.s1) return;
      targets.push(p.id);
      pieces.push(piece(p, a, b, rest));
    });
    if (!targets.length) return null;
    return { type: "replace", reason: "edit", targets: targets, segments: pieces };
  }

  function removeGroup(group) {
    return {
      type: "replace",
      reason: "delete",
      targets: group.parts.map(function (p) {
        return p.id;
      }),
      segments: [],
    };
  }

  // Divide no horário `at`: só funciona dentro de uma das partes (entre partes já são separados).
  function splitGroup(group, at) {
    for (var i = 0; i < group.parts.length; i += 1) {
      var p = group.parts[i];
      if (at > p.s0 && at < p.s1) return splitOne(p, at);
    }
    return null;
  }

  function idleGroupToWork(group) {
    var pieces = group.parts.map(function (p) {
      return piece(p, p.s0, p.s1, { type: "segment", stageBy: "hand" });
    });
    return {
      type: "replace",
      reason: "idle-to-work",
      targets: group.parts.map(function (p) {
        return p.id;
      }),
      segments: pieces,
    };
  }

  /* ----------------------------------------------------------------------------
   * Desfazer: descrição curta da alteração e o registro que desfaz.
   * -------------------------------------------------------------------------- */

  var REASON_TEXT = {
    discount: "Descontou tempo",
    edit: "Corrigiu um trecho",
    split: "Dividiu um trecho",
    delete: "Apagou um trecho",
    "idle-to-work": "Contou parado como trabalho",
    "to-idle": "Marcou como parado",
  };
  var FIELD_TEXT = {
    rate: "Valor da hora",
    goal: "Objetivo de valor da hora",
    charged: "Valor cobrado",
    nonBillable: "Projeto não cobrável",
    status: "Status do projeto",
    idleMinutes: "Tempo para pausar parado",
    countOutside: "Contar fora do Premiere",
    countInAE: "Contar no After Effects",
    autoStage: "Descobrir a etapa sozinho",
    own: "Sequência como vídeo próprio",
    fixedClients: "Clientes fixos",
    fixedClientEvents: "Entregas e alterações de clientes fixos",
    method4dPercents: "Percentuais do Método 4D",
    method4dLedger: "Banco do Método 4D",
    variableEntries: "Lançamentos variáveis",
    ignore: "Não contar a sequência",
  };

  function hhmm(t) {
    var p = clockParts(t);
    return ("0" + p.h).slice(-2) + ":" + ("0" + p.mi).slice(-2);
  }

  function describeChange(h) {
    if (!h) return "";
    if (h.type === "meta") return FIELD_TEXT[h.field] || "Alterou um valor";
    var text = REASON_TEXT[h.reason] || "Corrigiu um trecho";
    if (isFinite(h.s0) && isFinite(h.s1)) text += " (" + hhmm(h.s0) + "–" + hhmm(h.s1) + ")";
    return text;
  }

  function revertOf(h) {
    return { type: "revert", targets: [h.id] };
  }

  /* ----------------------------------------------------------------------------
   * Formatação.
   * -------------------------------------------------------------------------- */

  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return (h < 10 ? "0" : "") + h + ":" + ("0" + m).slice(-2) + ":" + ("0" + s).slice(-2);
  }

  function fmtHM(sec) {
    // Menos de 1 minuto aparece em segundos ("8s"), nunca como "0min".
    if (sec > 0 && sec < 59.5) return Math.max(1, Math.round(sec)) + "s";
    sec = Math.max(0, Math.round(sec / 60) * 60);
    var h = Math.floor(sec / 3600);
    var m = Math.round((sec % 3600) / 60);
    if (h === 0) return m + "min";
    return h + "h " + ("0" + m).slice(-2) + "m";
  }

  function fmtMoney(v) {
    if (v == null || !isFinite(v)) return "—";
    try {
      return "R$ " + Math.round(v).toLocaleString((typeof window!=="undefined"&&window.RTI18N)?window.RTI18N.locale():"pt-BR");
    } catch (e) {
      return "R$ " + Math.round(v);
    }
  }

  /* ----------------------------------------------------------------------------
   * Validador do formato (a especificação está em DADOS.md). Devolve a lista de problemas;
   * vazia = registro válido. O servidor da plataforma deve usar este mesmo arquivo.
   * -------------------------------------------------------------------------- */

  var TYPES = ["segment", "idle", "replace", "meta", "revert"];
  var STAGE_BY = ["auto", "manual", "plugin", "hand"];
  var WHERE = ["premiere", "after-effects", "outside"];
  var SCOPES = ["user", "project", "video", "sequence"];
  var ACTIVITY_TYPES = ["criacao", "ajuste", "reuniao"];
  var ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

  function isIso(v) {
    return typeof v === "string" && ISO_RE.test(v) && !isNaN(Date.parse(v));
  }

  function isRef(o) {
    return Boolean(o) && typeof o === "object" && typeof o.key === "string" && o.key.length > 0 && typeof o.name === "string";
  }

  function checkTimed(r, where, out) {
    var p = where ? where + "." : "";
    if (r.type !== "segment" && r.type !== "idle" && r.type !== undefined) out.push(p + "type");
    if (typeof r.id !== "string" || r.id.length < 8 || r.id.length > 64) out.push(p + "id");
    if (!isRef(r.project)) out.push(p + "project");
    if (!isRef(r.video)) out.push(p + "video");
    if (r.open != null && !isRef(r.open)) out.push(p + "open");
    if (!STAGE_BY_ID[r.stage]) out.push(p + "stage");
    if (!isIso(r.start)) out.push(p + "start");
    if (!isIso(r.end)) out.push(p + "end");
    if (isIso(r.start) && isIso(r.end) && !(Date.parse(r.end) > Date.parse(r.start))) out.push(p + "end<=start");
    if (r.type !== "idle" && r.stageBy != null && STAGE_BY.indexOf(r.stageBy) === -1) out.push(p + "stageBy");
    if (r.where != null && WHERE.indexOf(r.where) === -1) out.push(p + "where");
    if (r.activityType != null && ACTIVITY_TYPES.indexOf(r.activityType) === -1) out.push(p + "activityType");
    if (r.clientKey != null && (typeof r.clientKey !== "string" || !r.clientKey || r.clientKey.length > 200)) out.push(p + "clientKey");
    if (r.deliverable != null && typeof r.deliverable !== "string") out.push(p + "deliverable");
    if (r.alteration != null && typeof r.alteration !== "boolean") out.push(p + "alteration");
    ["outsideSec", "aeSec"].forEach(function (k) {
      if (r[k] != null && !(typeof r[k] === "number" && r[k] >= 0)) out.push(p + k);
    });
  }

  function validateRecord(r) {
    var out = [];
    if (!r || typeof r !== "object") return ["registro"];
    if (r.v !== SCHEMA) out.push("v");
    if (typeof r.id !== "string" || r.id.length < 8 || r.id.length > 64) out.push("id");
    if (TYPES.indexOf(r.type) === -1) out.push("type");
    if (!isIso(r.at)) out.push("at");
    if (r.device != null && typeof r.device !== "string") out.push("device");
    if (r.user != null && typeof r.user !== "string") out.push("user");
    if (r.tz != null && typeof r.tz !== "string") out.push("tz");
    if (r.type === "segment" || r.type === "idle") checkTimed(r, "", out);
    if (r.type === "replace") {
      if (!Array.isArray(r.targets) || !r.targets.every(function (t) { return typeof t === "string"; })) out.push("targets");
      if (!Array.isArray(r.segments)) out.push("segments");
      else
        r.segments.forEach(function (sg, i) {
          checkTimed(sg, "segments[" + i + "]", out);
        });
      if (r.range != null && !(isIso(r.range.start) && isIso(r.range.end))) out.push("range");
    }
    if (r.type === "meta") {
      if (SCOPES.indexOf(r.scope) === -1) out.push("scope");
      if (typeof r.key !== "string" || !r.key) out.push("key");
      if (typeof r.field !== "string" || !/^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(r.field)) out.push("field");
      if (r.value === undefined) out.push("value");
    }
    if (r.type === "revert") {
      if (!Array.isArray(r.targets) || !r.targets.length) out.push("targets");
    }
    return out;
  }

  // Chave estável que não expõe o caminho do arquivo (para projetos sem documentID).
  function hashKey(text) {
    var h1 = 0x811c9dc5;
    var h2 = 5381;
    var str = String(text || "");
    for (var i = 0; i < str.length; i += 1) {
      var c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = ((h2 * 33) ^ c) >>> 0;
    }
    return ("00000000" + h1.toString(16)).slice(-8) + ("00000000" + h2.toString(16)).slice(-8);
  }

  function timeZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {
      return "";
    }
  }

  // Confere um registro vindo de fora (página de análise) antes de gravar.
  function validIncoming(r) {
    if (!r || typeof r !== "object") return false;
    if (r.type === "revert") {
      return (
        Array.isArray(r.targets) &&
        r.targets.length > 0 &&
        r.targets.length <= 20 &&
        r.targets.every(function (id) {
          return typeof id === "string" && id.length <= 64;
        })
      );
    }
    if (r.type === "meta") {
      return (
        ["user", "project", "video", "sequence"].indexOf(r.scope) !== -1 &&
        typeof r.key === "string" &&
        r.key.length > 0 &&
        r.key.length < 300 &&
        typeof r.field === "string" &&
        /^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(r.field)
      );
    }
    if (r.type === "replace") {
      if (!Array.isArray(r.targets) || !Array.isArray(r.segments)) return false;
      if (r.targets.length > 500 || r.segments.length > 500) return false;
      return r.segments.every(function (s) {
        var a = ms(s.start);
        var b = ms(s.end);
        return (
          s &&
          typeof s.id === "string" &&
          (s.type === "segment" || s.type === "idle" || s.type === undefined) &&
          a > 0 &&
          b > a &&
          b - a < 1000 * 60 * 60 * 48 &&
          (!s.stage || STAGE_BY_ID[s.stage]) &&
          (s.activityType == null || ACTIVITY_TYPES.indexOf(s.activityType) !== -1)
        );
      });
    }
    return false;
  }

  var api = {
    SCHEMA: SCHEMA,
    STAGES: STAGES,
    STAGE_BY_ID: STAGE_BY_ID,
    ACTIVITY_TYPES: ACTIVITY_TYPES,
    SETTINGS_DEFAULTS: SETTINGS_DEFAULTS,
    uuid: uuid,
    iso: iso,
    ms: ms,
    generalVideo: generalVideo,
    isGeneralVideo: isGeneralVideo,
    resolve: resolve,
    getMeta: getMeta,
    settings: settings,
    withTimeZone: withTimeZone,
    validTimeZone: validTimeZone,
    dayKey: dayKey,
    dayFromKey: dayFromKey,
    weekday: weekday,
    startOfDay: startOfDay,
    nextDay: nextDay,
    splitByDay: splitByDay,
    summarize: summarize,
    rateFor: rateFor,
    chargedOf: chargedOf,
    projectMoney: projectMoney,
    goalStatus: goalStatus,
    discount: discount,
    workedSince: workedSince,
    retag: retag,
    editOne: editOne,
    splitOne: splitOne,
    removeOne: removeOne,
    idleToWork: idleToWork,
    toIdle: toIdle,
    mergeBlocks: mergeBlocks,
    editGroup: editGroup,
    removeGroup: removeGroup,
    splitGroup: splitGroup,
    idleGroupToWork: idleGroupToWork,
    fmtClock: fmtClock,
    fmtHM: fmtHM,
    fmtMoney: fmtMoney,
    validIncoming: validIncoming,
    validateRecord: validateRecord,
    hashKey: hashKey,
    timeZone: timeZone,
    describeChange: describeChange,
    revertOf: revertOf,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TTModel = api;
})(typeof window !== "undefined" ? window : globalThis);
