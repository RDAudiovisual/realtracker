(function(){
  "use strict";

  var M = window.TTModel, L = window.TTLocal;
  var project = document.getElementById("rt-project");
  var destinationEl = document.getElementById("rt-destination");
  var stage = document.getElementById("rt-stage");
  var ACTIVITY_LABEL = { criacao: "Criação", ajuste: "Ajuste", reuniao: "Reunião" };
  var startBtn = document.getElementById("rt-start");
  var newBtn = document.getElementById("rt-new");
  var renameBtn = document.getElementById("rt-rename");
  var completeBtn = document.getElementById("rt-complete");
  var clockEl = document.getElementById("rt-clock");

  // 0.3.2.2: seletores nativos estilizados, como no começo (simples e com busca/teclado).
  document.addEventListener("contextmenu", function(e){ e.preventDefault(); });

  /* Barra lateral retrátil (0.3.2.13): recolhida mostra só ícones, com o
     nome de cada item no tooltip. Estado persistido (meta + localStorage). */
  (function initSidebar(){
    var btn = document.getElementById("rt-side-toggle");
    if (!btn) return;
    function trSide(t){ return window.RTI18N ? RTI18N.translateText(t) : t; }
    document.querySelectorAll(".side-nav a[data-nav]").forEach(function(a){
      var label = a.querySelector(".side-text");
      if (label) { a.title = trSide(label.textContent.trim()); a.setAttribute("aria-label", a.title); }
    });
    var collapsed = false;
    try { collapsed = L.meta("user", "me", "sidebarCollapsed") === "1"; } catch(e) {}
    if (!collapsed) { try { collapsed = localStorage.getItem("rt.sidebarCollapsed") === "1"; } catch(e) {} }
    function apply(){
      document.body.classList.toggle("rt-side-collapsed", collapsed);
      btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      var label = trSide(collapsed ? "Expandir menu" : "Recolher menu");
      btn.title = label; btn.setAttribute("aria-label", label);
      var text = btn.querySelector(".side-text");
      if (text) text.textContent = label;
    }
    apply();
    btn.addEventListener("click", function(){
      collapsed = !collapsed;
      apply();
      try { L.setMeta("user", "me", "sidebarCollapsed", collapsed ? "1" : "0"); } catch(e) {}
      try { localStorage.setItem("rt.sidebarCollapsed", collapsed ? "1" : "0"); } catch(e) {}
    });
  })();

  var stageMode = null;
  function setStageOptions(isClient, keep) {
    var mode = isClient ? "client" : "project";
    if (stageMode === mode && stage.options.length) {
      if (keep && Array.prototype.some.call(stage.options, function(o){ return o.value === keep; })) stage.value = keep;
      return;
    }
    stageMode = mode;
    stage.innerHTML = "";
    var opts = isClient
      ? Object.keys(ACTIVITY_LABEL).map(function(k){ return { id: k, label: ACTIVITY_LABEL[k] }; })
      : M.STAGES;
    opts.forEach(function(s){
      var o = document.createElement("option");
      o.value = s.id;
      o.textContent = window.RTI18N ? RTI18N.translateText(s.label) : s.label;
      stage.appendChild(o);
    });
    stage.setAttribute("aria-label", window.RTI18N ? RTI18N.translateText(isClient ? "Tipo de atividade" : "Etapa") : (isClient ? "Tipo de atividade" : "Etapa"));
    if (keep && Array.prototype.some.call(stage.options, function(o){ return o.value === keep; })) stage.value = keep;
    else stage.value = isClient ? "criacao" : "montagem";
  }
  setStageOptions(false);
  function destination() { return destinationEl ? destinationEl.value : "project"; }
  /* 0.3.2.20: "Nenhum projeto" é uma seleção de verdade, persistida.
     Reabrir o app sem projeto continua sem projeto. */
  function trTop(t){ return window.RTI18N ? RTI18N.translateText(t) : t; }
  function persistedNone(){
    try { if (L.meta("user","me","topSelection") === "__none") return true; } catch(e) {}
    try { return localStorage.getItem("rt.topSelection") === "__none"; } catch(e) { return false; }
  }
  function persistSelection(v){
    try { L.setMeta("user","me","topSelection", v || ""); } catch(e) {}
    try { localStorage.setItem("rt.topSelection", v || ""); } catch(e) {}
  }
  var PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
  var PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  try {
    var savedDest = sessionStorage.getItem("rt.destination");
    if (destinationEl && (savedDest === "client" || savedDest === "project")) destinationEl.value = savedDest;
  } catch(e) {}

  function startTimer(p, opts) {
    if (!p) return;
    opts = opts || {};
    if (!opts.clientKey && p.clientKey) { opts.clientKey = p.clientKey; opts.activityType = opts.activityType || p.activityType || "criacao"; }
    var res = L.start(p, stage.value || "montagem", opts);
    if (!res.ok) {
      rtAlert(res.error || "Não foi possível iniciar o timer.");
    }
    refresh();
  }
  function rtChoice(message, options) {
    return new Promise(function(resolve){
      var overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.72);backdrop-filter:blur(6px)";
      var panel = document.createElement("div");
      panel.style.cssText = "width:100%;max-width:400px;padding:28px;border:1px solid #333;border-radius:16px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.5);font-family:inherit";
      var text = document.createElement("p");
      text.textContent = message;
      text.style.cssText = "margin:0 0 18px;font-size:15px;line-height:1.5";
      panel.appendChild(text);
      function close(result) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        resolve(result);
      }
      function onKey(e) { if (e.key === "Escape") close(null); }
      options.forEach(function(opt){
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = opt.label;
        b.setAttribute("data-choice", opt.value);
        b.style.cssText = "display:block;width:100%;height:42px;margin:0 0 10px;padding:0 15px;border:1px solid #3f3f46;border-radius:8px;background:transparent;color:#fff;cursor:pointer;text-align:left;font:inherit";
        b.addEventListener("click", function(){ close(opt.value); });
        panel.appendChild(b);
      });
      var cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "Cancelar";
      cancel.style.cssText = "height:38px;padding:0 15px;border:0;background:transparent;color:#a1a1aa;cursor:pointer";
      cancel.addEventListener("click", function(){ close(null); });
      panel.appendChild(cancel);
      overlay.appendChild(panel);
      overlay.addEventListener("click", function(e){ if (e.target === overlay) close(null); });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      var first = panel.querySelector("[data-choice]");
      if (first) first.focus();
    });
  }
  function askAfterStop(info) {
    if (!info || !info.clientKey) return Promise.resolve();
    var client = L.fixedClients().find(function(c){ return c.id === info.clientKey; });
    if (!client) return Promise.resolve();
    var segmentId = info.segmentIds && info.segmentIds.length ? info.segmentIds[info.segmentIds.length - 1] : null;
    var done = function(){
      refresh();
      if (/cliente-fixo|clientes-fixos|resumo/.test(location.hash)) location.reload();
    };
    if (info.activityType === "criacao") {
      var opts = (client.scope || []).map(function(it){ return { value: it.id || it.name, label: "Entregou: " + it.name }; });
      opts.push({ value: "", label: "Nada ainda" });
      return rtChoice("Isso entregou o quê?", opts).then(function(choice){
        if (choice) {
          var item = (client.scope || []).find(function(it){ return (it.id || it.name) === choice; });
          L.addFixedEvent({ kind: "delivery", clientKey: client.id, scopeItemId: item ? (item.id || item.name) : choice,
            scopeItemName: item ? item.name : choice, at: Date.now(), origin: "timer", segmentId: segmentId,
            included: Number(client.alterationsPerDelivery) || 0 });
        }
        done();
      });
    }
    if (info.activityType === "ajuste") {
      return rtChoice("Isso foi uma alteração pedida pelo cliente?", [
        { value: "sim", label: "Sim, foi alteração" },
        { value: "nao", label: "Não, só tempo" }
      ]).then(function(choice){
        if (choice !== "sim") { done(); return; }
        var deliveries = L.fixedEvents().filter(function(e){ return e.kind === "delivery" && e.clientKey === client.id; })
          .sort(function(a,b){ return b.at - a.at; }).slice(0, 10);
        if (!deliveries.length) {
          L.addFixedEvent({ kind: "alteration", clientKey: client.id, at: Date.now(), origin: "timer", segmentId: segmentId, deliveryId: null });
          done();
          return;
        }
        var dopts = deliveries.map(function(ev){
          var ds = window.__rtFixed ? window.__rtFixed.deliveryStatus(ev, L.fixedEvents()) : { label: "" };
          return { value: ev.id, label: (ev.scopeItemName || "Entrega") + " · " + new Date(ev.at).toLocaleDateString(window.RTI18N?RTI18N.locale():"pt-BR") + " · " + ds.label };
        });
        dopts.push({ value: "", label: "Sem entrega vinculada" });
        return rtChoice("Alteração de qual entrega?", dopts).then(function(deliveryId){
          L.addFixedEvent({ kind: "alteration", clientKey: client.id, at: Date.now(), origin: "timer",
            segmentId: segmentId, deliveryId: deliveryId || null });
          done();
        });
      });
    }
    return Promise.resolve();
  }

  function rtDialog(message, opts) {
    opts = opts || {};
    return new Promise(function(resolve){
      var overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.72);backdrop-filter:blur(6px)";
      var panel = document.createElement("div");
      panel.style.cssText = "width:100%;max-width:400px;padding:28px;border:1px solid #333;border-radius:16px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.5);font-family:inherit";
      var text = document.createElement("p");
      text.textContent = message;
      text.style.cssText = "margin:0 0 22px;font-size:15px;line-height:1.5";
      panel.appendChild(text);
      var input = null;
      if (opts.prompt) {
        input = document.createElement("input");
        input.type = "text";
        input.value = opts.value || "";
        input.maxLength = 300;
        input.style.cssText = "box-sizing:border-box;width:100%;height:44px;padding:0 13px;margin:0 0 22px;border:1px solid #3f3f46;border-radius:8px;outline:none;background:#09090b;color:#fff;font:inherit;font-size:14px";
        panel.appendChild(input);
      }
    var buttons = document.createElement("div");
      buttons.style.cssText = "display:flex;justify-content:flex-end;gap:10px";
      function close(result) {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape") close(opts.prompt ? null : false);
        if (e.key === "Enter" && opts.prompt) close(input.value);
      }
      if (!opts.alert) {
        var cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Cancelar";
        cancel.style.cssText = "height:38px;padding:0 15px;border:1px solid #3f3f46;border-radius:8px;background:transparent;color:#ddd;cursor:pointer";
        cancel.addEventListener("click", function(){ close(opts.prompt ? null : false); });
        buttons.appendChild(cancel);
      }
      var ok = document.createElement("button");
      ok.type = "button";
      ok.textContent = opts.okLabel || "Confirmar";
      ok.style.cssText = "height:38px;padding:0 16px;border:0;border-radius:8px;background:#FB3640;color:white;font-weight:600;cursor:pointer";
      ok.addEventListener("click", function(){ close(opts.prompt ? input.value : true); });
      buttons.appendChild(ok);
      panel.appendChild(buttons);
      overlay.appendChild(panel);
      overlay.addEventListener("click", function(e){
        if (e.target === overlay) close(opts.prompt ? null : false);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlay);
      if (input) { input.focus(); input.select(); } else { ok.focus(); }
    });
  }
  function rtAlert(message) { return rtDialog(message, {alert:true, okLabel:"OK"}); }
  function rtConfirm(message, okLabel) { return rtDialog(message, {okLabel:okLabel || "Confirmar"}); }
  function rtPrompt(message, value) { return rtDialog(message, {prompt:true, value:value, okLabel:"Salvar"}); }

  function rtToast(message) {
    var old = document.getElementById("rt-toast");
    if (old) old.remove();
    var toast = document.createElement("div");
    toast.id = "rt-toast";
    toast.setAttribute("role", "status");
    toast.textContent = message;
    toast.style.cssText = "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:100003;max-width:min(560px,calc(100vw - 32px));padding:13px 18px;border:1px solid #3f3f46;border-radius:999px;background:#18181b;color:#fff;box-shadow:0 18px 50px rgba(0,0,0,.45);font:inherit;font-size:14px;text-align:center";
    document.body.appendChild(toast);
    setTimeout(function(){ if (toast.parentNode) toast.remove(); }, 4200);
  }
  function rtFlash(message) {
    rtToast(message);
    try { sessionStorage.setItem("rt.flash", message); } catch (e) {}
  }
  try {
    var flash = sessionStorage.getItem("rt.flash");
    if (flash) {
      sessionStorage.removeItem("rt.flash");
      setTimeout(function(){ rtToast(flash); }, 80);
    }
  } catch (e) {}

  /* Modal de projeto (0.3.2.8; 0.3.2.12): cria e edita. Fixo escolhe um
     cliente existente OU cadastra um novo no próprio modal, sem perder o
     projeto em criação. Freela cadastra/reutiliza pelo nome. Salvar tem
     trava de envio + clientRequestId idempotente: clique repetido não
     duplica projeto. */
  function projectModal(opts) {
    opts = opts || {};
    var existing = opts.existing || null;
    var onCreated = opts.onCreated || null;
    var existingModal = document.getElementById("rt-project-modal");
    if (existingModal) existingModal.remove();
    var previousValue = project.value;
    var saving = false;
    var requestId = "modal:" + M.uuid();
    function tr(t) { return window.RTI18N ? RTI18N.translateText(t) : t; }
    function todayKey() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    function parseMoney(v) {
      var n = Number(String(v || "").replace(/\./g, "").replace(",", "."));
      return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
    }

    var overlay = document.createElement("div");
    overlay.id = "rt-project-modal";
    overlay.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.72);backdrop-filter:blur(6px)";
    var panel = document.createElement("div");
    panel.style.cssText = "width:100%;max-width:880px;max-height:92vh;overflow:auto;padding:28px;border:1px solid #333;border-radius:16px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.5);font-family:inherit";
    var title = document.createElement("h2");
    title.textContent = tr(existing ? "Editar projeto" : "Novo projeto");
    title.style.cssText = "margin:0 0 8px;font-size:20px;font-weight:600;text-align:center";
    var description = document.createElement("p");
    description.textContent = tr("Freela e cliente fixo novo podem ser cadastrados aqui mesmo");
    description.style.cssText = "margin:0 0 22px;color:#a1a1aa;font-size:13px;text-align:center";
    var form = document.createElement("form");
    var grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px";
    var inputCss = "box-sizing:border-box;width:100%;height:44px;padding:0 13px;border:1px solid #3f3f46;border-radius:8px;outline:none;background:#09090b;color:#fff;font:inherit;font-size:14px;color-scheme:dark";
    function field(labelText, control, span) {
      var wrap = document.createElement("label");
      wrap.style.cssText = "display:flex;flex-direction:column;gap:7px;min-width:0" + (span ? ";grid-column:span " + span : "");
      var lab = document.createElement("span");
      lab.textContent = tr(labelText);
      lab.style.cssText = "font-size:12px;color:#a1a1aa;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      control.style.cssText = inputCss;
      wrap.appendChild(lab); wrap.appendChild(control);
      return wrap;
    }
    function textInput(id, value, placeholder) {
      var i = document.createElement("input");
      i.type = "text"; i.id = id; i.value = value || ""; i.maxLength = 300;
      if (placeholder) i.placeholder = tr(placeholder);
      return i;
    }
    function selectInput(id, pairs, value) {
      var sel = document.createElement("select"); sel.id = id;
      pairs.forEach(function(pair){
        var o = document.createElement("option");
        o.value = pair[0]; o.textContent = tr(pair[1]);
        sel.appendChild(o);
      });
      if (value != null) sel.value = value;
      return sel;
    }

    var nameInput = textInput("rt-pm-name", existing ? existing.name : "", "Nome do projeto");
    nameInput.required = true;
    var freelaInput = textInput("rt-pm-client", existing && !existing.clientKey ? (existing.clientName || "") : "", "Nome do cliente");
    freelaInput.setAttribute("list", "rt-pm-freelas");
    var datalist = document.createElement("datalist"); datalist.id = "rt-pm-freelas";
    L.freelaClients().filter(function(c){ return !c.archived; }).forEach(function(c){
      var o = document.createElement("option"); o.value = c.name; datalist.appendChild(o);
    });
    var fixedSelect = document.createElement("select"); fixedSelect.id = "rt-pm-fixed";
    L.fixedClients().filter(function(c){ return c.status !== "encerrado" || (existing && existing.clientKey === c.id); }).forEach(function(c){
      var o = document.createElement("option"); o.value = c.id; o.textContent = c.name;
      if (existing && existing.clientKey === c.id) o.selected = true;
      fixedSelect.appendChild(o);
    });
    var newFixedOption = document.createElement("option");
    newFixedOption.value = "__new_fixed";
    newFixedOption.textContent = tr("+ Novo cliente fixo…");
    fixedSelect.appendChild(newFixedOption);
    if (!existing || !existing.clientKey) fixedSelect.value = fixedSelect.options.length > 1 ? fixedSelect.options[0].value : "__new_fixed";

    var clientWrap = document.createElement("div");
    clientWrap.style.cssText = "display:flex;flex-direction:column;gap:7px;min-width:0";
    var clientLab = document.createElement("span");
    clientLab.textContent = tr("Nome do cliente");
    clientLab.style.cssText = "font-size:12px;color:#a1a1aa;font-weight:500;white-space:nowrap";
    freelaInput.style.cssText = inputCss; fixedSelect.style.cssText = inputCss;
    clientWrap.appendChild(clientLab); clientWrap.appendChild(freelaInput); clientWrap.appendChild(fixedSelect); clientWrap.appendChild(datalist);

    var serviceSelect = document.createElement("select"); serviceSelect.id = "rt-pm-service";
    var noneSvc = document.createElement("option"); noneSvc.value = ""; noneSvc.textContent = tr("Sem serviço");
    serviceSelect.appendChild(noneSvc);
    var services = window.__rtQuote && window.__rtQuote.services ? window.__rtQuote.services() : [];
    services.forEach(function(sv){
      var o = document.createElement("option"); o.value = sv.id; o.textContent = sv.name;
      if (existing && existing.serviceId === sv.id) o.selected = true;
      serviceSelect.appendChild(o);
    });
    if (existing && existing.serviceId && !services.some(function(sv){ return sv.id === existing.serviceId; })) {
      var oldSvc = document.createElement("option");
      oldSvc.value = existing.serviceId; oldSvc.textContent = existing.serviceName || existing.serviceId; oldSvc.selected = true;
      serviceSelect.appendChild(oldSvc);
    }
    var startInput = document.createElement("input");
    startInput.type = "date"; startInput.id = "rt-pm-start";
    startInput.value = existing && existing.startDate ? existing.startDate : todayKey();
    var dueInput = document.createElement("input");
    dueInput.type = "date"; dueInput.id = "rt-pm-due";
    dueInput.value = existing && existing.dueDate ? existing.dueDate : "";
    var typeSelect = selectInput("rt-pm-type", [["freela", "Freela"], ["fixo", "Fixo"]],
      existing && existing.clientKey ? "fixo" : "freela");
    var chargedInput = textInput("rt-pm-charged", "", "Ex.: 1500");
    chargedInput.inputMode = "decimal";
    if (existing) {
      var curCharged = L.meta("project", existing.key, "charged");
      if (curCharged != null && curCharged !== "") chargedInput.value = String(curCharged).replace(".", ",");
    }
    var activitySelect = selectInput("rt-pm-activity",
      Object.keys(ACTIVITY_LABEL).map(function(k){ return [k, ACTIVITY_LABEL[k]]; }),
      existing && existing.activityType ? existing.activityType : "criacao");
    var activityField = field("Tipo de atividade no cliente fixo", activitySelect);
    var deliveredInput = document.createElement("input");
    deliveredInput.type = "date"; deliveredInput.id = "rt-pm-delivered";
    deliveredInput.value = existing ? (L.meta("project", existing.key, "deliveredAt") || "") : "";
    var paidInput = document.createElement("input");
    paidInput.type = "date"; paidInput.id = "rt-pm-paid";
    paidInput.value = existing ? (L.meta("project", existing.key, "paidAt") || "") : "";
    var paidField = field("Pago em", paidInput);
    var paidLabel = paidField.firstChild;

    /* Cadastro mínimo do cliente fixo novo, dentro do modal. Nome é o único
       obrigatório; valores/escopo/alterações nascem editáveis e podem ser
       completados depois em Clientes Fixos sem travar a criação. */
    var newPanel = document.createElement("div");
    newPanel.id = "rt-pm-new-fixed";
    newPanel.style.cssText = "display:none;margin-top:16px;padding:16px;border:1px solid #333;border-radius:12px;background:#101012";
    var newTitle = document.createElement("div");
    newTitle.textContent = tr("Novo cliente fixo");
    newTitle.style.cssText = "margin:0 0 4px;font-size:15px;font-weight:600";
    var newHint = document.createElement("p");
    newHint.textContent = tr("Só o nome é obrigatório. Escopo, valores e alterações podem ser completados depois em Clientes Fixos.");
    newHint.style.cssText = "margin:0 0 14px;color:#a1a1aa;font-size:12.5px";
    var newGrid = document.createElement("div");
    newGrid.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px";
    var newName = textInput("rt-pm-new-name", "", "Nome do cliente fixo");
    var newPaymentType = selectInput("rt-pm-new-payment-type",
      [["dinheiro", "Dinheiro"], ["permuta", "Permuta"], ["misto", "Misto"]], "dinheiro");
    var newMonthly = textInput("rt-pm-new-monthly", "", "Ex.: 1500"); newMonthly.inputMode = "decimal";
    var newBarterValue = textInput("rt-pm-new-barter-value", "", "Ex.: 350"); newBarterValue.inputMode = "decimal";
    var newBarterDescription = textInput("rt-pm-new-barter-description", "", "Ex.: aula de inglês de 1h");
    var newBarterQty = textInput("rt-pm-new-barter-qty", "", "Ex.: 1"); newBarterQty.inputMode = "decimal";
    var newBarterPeriod = selectInput("rt-pm-new-barter-period",
      [["semana", "por semana"], ["mes", "por mês"]], "semana");
    var newDue = textInput("rt-pm-new-due", "", "Ex.: 10"); newDue.inputMode = "numeric";
    var newPerDelivery = textInput("rt-pm-new-per-delivery", "1", ""); newPerDelivery.inputMode = "numeric";
    var newExtraPercent = textInput("rt-pm-new-extra-percent", "20", ""); newExtraPercent.inputMode = "decimal";
    var scope1Name = textInput("rt-pm-new-scope1-name", "Vídeos", "Item do escopo");
    var scope1Qty = textInput("rt-pm-new-scope1-qty", "", "Ex.: 4"); scope1Qty.inputMode = "numeric";
    var scope2Name = textInput("rt-pm-new-scope2-name", "Artes", "Item do escopo");
    var scope2Qty = textInput("rt-pm-new-scope2-qty", "", "Ex.: 4"); scope2Qty.inputMode = "numeric";
    var newMonthlyField = field("Valor mensal em dinheiro (R$)", newMonthly);
    var newBarterValueField = field("Permuta equivalente (R$/mês)", newBarterValue);
    var newBarterDescriptionField = field("O que você recebe na permuta", newBarterDescription, 2);
    var newBarterQtyField = field("Quantidade da permuta", newBarterQty);
    var newBarterPeriodField = field("Periodicidade da permuta", newBarterPeriod);
    newGrid.appendChild(field("Nome do cliente fixo", newName, 2));
    newGrid.appendChild(field("Forma de pagamento", newPaymentType));
    newGrid.appendChild(newMonthlyField);
    newGrid.appendChild(newBarterValueField);
    newGrid.appendChild(field("Dia de vencimento", newDue));
    newGrid.appendChild(newBarterDescriptionField);
    newGrid.appendChild(newBarterQtyField);
    newGrid.appendChild(newBarterPeriodField);
    newGrid.appendChild(field("Alterações incluídas por entrega", newPerDelivery));
    newGrid.appendChild(field("Alteração extra (% do contrato)", newExtraPercent));
    newGrid.appendChild(field("Item do escopo 1", scope1Name));
    newGrid.appendChild(field("Quantidade/mês", scope1Qty));
    newGrid.appendChild(field("Item do escopo 2", scope2Name));
    newGrid.appendChild(field("Quantidade/mês", scope2Qty));
    newPanel.appendChild(newTitle); newPanel.appendChild(newHint); newPanel.appendChild(newGrid);

    var hint = document.createElement("p");
    hint.style.cssText = "margin:18px 0 0;color:#a1a1aa;font-size:12.5px";
    function selectedFixedClient() {
      if (typeSelect.value !== "fixo" || fixedSelect.value === "__new_fixed") return null;
      return L.fixedClients().find(function(c){ return c.id === fixedSelect.value; }) || null;
    }
    function effectivePaymentType() {
      if (typeSelect.value !== "fixo") return "dinheiro";
      if (fixedSelect.value === "__new_fixed") return newPaymentType.value;
      var c = selectedFixedClient();
      return c && c.paymentType ? c.paymentType : "dinheiro";
    }
    function syncNewPayment() {
      var t = newPaymentType.value;
      newMonthlyField.style.display = t === "permuta" ? "none" : "flex";
      var showBarter = t !== "dinheiro";
      [newBarterValueField, newBarterDescriptionField, newBarterQtyField, newBarterPeriodField]
        .forEach(function(f){ f.style.display = showBarter ? "flex" : "none"; });
    }
    function syncType() {
      var fixo = typeSelect.value === "fixo";
      freelaInput.style.display = fixo ? "none" : "block";
      fixedSelect.style.display = fixo ? "block" : "none";
      activityField.style.display = fixo ? "flex" : "none";
      newPanel.style.display = fixo && fixedSelect.value === "__new_fixed" ? "block" : "none";
      syncNewPayment();
      var pt = effectivePaymentType();
      paidLabel.textContent = tr(pt === "permuta" ? "Permuta recebida em" : pt === "misto" ? "Recebido em" : "Pago em");
      hint.textContent = tr(fixo
        ? (fixedSelect.value === "__new_fixed"
          ? "O cliente fixo novo é cadastrado e vinculado ao salvar."
          : "Tipo Fixo vincula ao cliente fixo escolhido.")
        : "Freela cadastra e vincula aqui mesmo.");
    }
    typeSelect.addEventListener("change", syncType);
    fixedSelect.addEventListener("change", syncType);
    newPaymentType.addEventListener("change", syncType);

    grid.appendChild(field("Nome do projeto", nameInput));
    grid.appendChild(clientWrap);
    grid.appendChild(field("Serviço", serviceSelect));
    grid.appendChild(field("Data de início", startInput));
    grid.appendChild(field("Data de entrega", dueInput));
    var row2 = document.createElement("div");
    row2.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:16px";
    row2.appendChild(field("Tipo de cliente", typeSelect));
    row2.appendChild(field("Quanto você cobrou?", chargedInput));
    row2.appendChild(activityField);
    var row3 = document.createElement("div");
    row3.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:16px";
    row3.appendChild(field("Entregue em", deliveredInput));
    row3.appendChild(paidField);
    syncType();

    var buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;justify-content:flex-end;gap:10px;margin-top:22px";
    var cancel = document.createElement("button");
    cancel.type = "button"; cancel.textContent = tr("Cancelar");
    cancel.style.cssText = "height:44px;padding:0 22px;border:1px solid #3f3f46;border-radius:10px;background:transparent;color:#ddd;cursor:pointer;font:inherit";
    var save = document.createElement("button");
    save.type = "submit"; save.textContent = tr("Salvar");
    save.style.cssText = "height:44px;padding:0 28px;border:0;border-radius:10px;background:#FB3640;color:white;font-weight:600;cursor:pointer;font:inherit";
    function closeModal() {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      if (project.value === "__new") {
        if (previousValue && previousValue !== "__new") project.value = previousValue;
        else {
          var first = Array.prototype.find.call(project.options, function(o){ return o.value !== "__new"; });
          project.value = first ? first.value : "";
        }
        refresh();
      }
    }
    function onKeyDown(e) { if (e.key === "Escape" && !saving) closeModal(); }
    cancel.addEventListener("click", function(){ if (!saving) closeModal(); });
    overlay.addEventListener("click", function(e){ if (e.target === overlay && !saving) closeModal(); });

    function readNewFixedClient() {
      var scope = [[scope1Name, scope1Qty], [scope2Name, scope2Qty]].map(function(pair){
        var itemName = pair[0].value.trim();
        var qty = Number(String(pair[1].value || "").replace(",", ".")) || 0;
        if (!itemName && !qty) return null;
        return { id: "item:" + itemName.toLowerCase().replace(/\s+/g, "-"), name: itemName, qty: Math.max(0, qty) };
      }).filter(Boolean);
      var due = newDue.value.trim() ? Number(newDue.value.trim()) : null;
      if (due != null && !(due >= 1 && due <= 31)) return { error: tr("Dia de vencimento precisa ser de 1 a 31.") };
      return { data: {
        name: newName.value.trim(),
        paymentType: newPaymentType.value,
        monthlyValue: newPaymentType.value === "permuta" ? 0 : parseMoney(newMonthly.value),
        barterValue: newPaymentType.value === "dinheiro" ? 0 : parseMoney(newBarterValue.value),
        barterDescription: newPaymentType.value === "dinheiro" ? "" : newBarterDescription.value.trim(),
        barterQty: newPaymentType.value === "dinheiro" ? 0 : Math.max(0, Number(String(newBarterQty.value || "").replace(",", ".")) || 0),
        barterPeriod: newBarterPeriod.value,
        dueDay: due,
        alterationsPerDelivery: Math.max(0, Math.round(Number(newPerDelivery.value) || 0)),
        extraPercent: Math.max(0, Number(String(newExtraPercent.value || "").replace(",", ".")) || 0),
        scope: scope
      } };
    }

    form.addEventListener("submit", function(e){
      e.preventDefault();
      if (saving) return;
      var name = nameInput.value.trim();
      if (!name) { nameInput.focus(); return; }
      var fixo = typeSelect.value === "fixo";
      if (fixo && fixedSelect.value === "__new_fixed" && !newName.value.trim()) {
        newName.focus();
        rtAlert(tr("Informe o nome do cliente fixo."));
        return;
      }
      if (fixo && !fixedSelect.value) {
        rtAlert(tr("Escolha um cliente fixo ou cadastre um novo aqui mesmo."));
        return;
      }
      saving = true;
      save.disabled = true;
      cancel.disabled = true;
      save.textContent = tr("Salvando…");
      save.style.opacity = ".65";
      save.style.cursor = "wait";
      try {
        var svc = services.find(function(sv){ return sv.id === serviceSelect.value; });
        var fields = {
          serviceId: serviceSelect.value || null,
          serviceName: svc ? svc.name : (serviceSelect.value && existing ? existing.serviceName : null),
          startDate: startInput.value || null,
          dueDate: dueInput.value || null
        };
        var reusedFixed = false;
        if (fixo) {
          var fc = null;
          if (fixedSelect.value === "__new_fixed") {
            var read = readNewFixedClient();
            if (read.error) throw new Error(read.error);
            var ensured = L.ensureFixedClient(read.data);
            if (!ensured.ok) throw new Error(ensured.error || tr("Não foi possível cadastrar o cliente fixo."));
            fc = ensured.client;
            reusedFixed = Boolean(ensured.reused);
          } else {
            fc = selectedFixedClient();
            if (!fc) throw new Error(tr("Cliente fixo não encontrado."));
          }
          fields.clientKey = fc.id;
          fields.activityType = activitySelect.value;
          fields.freelaKey = null;
          fields.clientName = fc.name;
        } else {
          var clientName = freelaInput.value.trim();
          var freela = clientName ? L.ensureFreela(clientName) : null;
          fields.clientKey = null;
          fields.activityType = null;
          fields.freelaKey = freela ? freela.id : null;
          fields.clientName = clientName || null;
        }
        var charged = parseMoney(chargedInput.value);
        var p;
        if (existing) {
          var res = L.updateProject(existing.key, Object.assign({ name: name }, fields));
          if (!res.ok) throw new Error(res.error || tr("Não foi possível salvar o projeto."));
          L.setMeta("project", existing.key, "charged", charged > 0 ? charged : "");
          var prevDelivered = L.meta("project", existing.key, "deliveredAt") || "";
          var prevPaidAt = L.meta("project", existing.key, "paidAt") || "";
          if (deliveredInput.value !== prevDelivered) {
            L.setMeta("project", existing.key, "deliveredAt", deliveredInput.value || "");
            L.setMeta("project", existing.key, "status", deliveredInput.value ? "entregue" : "andamento");
          }
          if (paidInput.value !== prevPaidAt) {
            L.setMeta("project", existing.key, "paidAt", paidInput.value || "");
            L.setMeta("project", existing.key, "paid", paidInput.value ? "1" : "");
          }
          p = L.projects().find(function(x){ return x.key === existing.key; }) || existing;
        } else {
          fields.clientRequestId = requestId;
          p = L.createProject(name, charged, fields);
          if (!p) throw new Error(tr("Não foi possível salvar o projeto."));
          if (deliveredInput.value) { L.setMeta("project", p.key, "deliveredAt", deliveredInput.value); L.setMeta("project", p.key, "status", "entregue"); }
          if (paidInput.value) { L.setMeta("project", p.key, "paidAt", paidInput.value); L.setMeta("project", p.key, "paid", "1"); }
          if (destination() === "project") {
            var existsOption = Array.prototype.some.call(project.options, function(o){ return o.value === p.key; });
            if (!existsOption) {
              var option = document.createElement("option");
              option.value = p.key; option.textContent = p.name;
              var newOption = project.querySelector('option[value="__new"]');
              if (newOption && newOption.parentNode) newOption.parentNode.insertBefore(option, newOption); else project.appendChild(option);
            }
            project.value = p.key;
          }
        }
        var timerActive = !existing && L.live().localTimer.active && !onCreated;
        var message = existing
          ? tr("Projeto salvo.")
          : (reusedFixed
            ? tr("Cliente fixo já existia e foi reutilizado. Projeto criado e salvo.")
            : tr("Projeto criado e salvo."));
        if (timerActive) message += " " + tr("Ele fica disponível para selecionar quando o timer atual encerrar.");
        closeModal();
        rtFlash(message);
        if (typeof onCreated === "function") onCreated(p);
        refresh();
        setTimeout(function(){ location.reload(); }, 60);
      } catch (err) {
        if (window.console && console.error) console.error("Erro ao salvar projeto:", err);
        saving = false;
        save.disabled = false;
        cancel.disabled = false;
        save.textContent = tr("Salvar");
        save.style.opacity = "";
        save.style.cursor = "pointer";
        rtAlert(err && err.message ? err.message : tr("Não foi possível salvar o projeto."));
      }
    });
    buttons.appendChild(cancel); buttons.appendChild(save);
    form.appendChild(grid); form.appendChild(row2); form.appendChild(newPanel);
    form.appendChild(row3); form.appendChild(hint); form.appendChild(buttons);
    panel.appendChild(title); panel.appendChild(description); panel.appendChild(form);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKeyDown);
    nameInput.focus();
  }
  function addProject(onCreated) { projectModal({ onCreated: onCreated }); }
  window.__rtProjectModal = { openNew: function(){ projectModal({}); },
    openEdit: function(key){
      var p = L.projects().find(function(x){ return x.key === key; });
      if (p) projectModal({ existing: p });
    } };

  var optionsSig = null;
  function refresh() {
    if (document.getElementById("rt-project-modal")) return;
    var live = L.live();
    var timer = live.localTimer;
    var mode = timer.active && timer.project
      ? (String(timer.project.key).indexOf("client:") === 0 ? "client" : "project")
      : (String(project.value).indexOf("client:") === 0 ? "client" : destination());
    if (destinationEl) {
      if (destinationEl.value !== mode) destinationEl.value = mode;
      destinationEl.disabled = true;
    }
    var keep = project.value;
    var ps = L.projects();
    var clients = L.fixedClients().filter(function(c){ return c.status !== "encerrado"; });
    var sig = (timer.active ? timer.project.key : "") + "|" +
      clients.map(function(c){ return c.id + ":" + c.name + ":" + c.status; }).join(",") + "|" +
      ps.map(function(p){ return p.key + ":" + p.name + ":" + (p.status || "") + ":" + (p.clientKey || ""); }).join(",");
    if (sig !== optionsSig) {
      optionsSig = sig;
      project.innerHTML = "";
      var noneOpt=document.createElement("option"); noneOpt.value="__none";
      noneOpt.textContent=trTop("Nenhum projeto"); project.appendChild(noneOpt);
      var gP = document.createElement("optgroup"); gP.label = window.RTI18N ? RTI18N.translateText("Projetos avulsos") : "Projetos avulsos";
      if (!ps.length) { var e1=document.createElement("option"); e1.value=""; e1.textContent=window.RTI18N?RTI18N.translateText("Escolha projeto"):"Escolha projeto"; gP.appendChild(e1); }
      ps.forEach(function(p){ var o=document.createElement("option"); o.value=p.key; o.textContent=p.name+(p.status==="completed"?" · concluído":""); gP.appendChild(o); });
      var add=document.createElement("option"); add.value="__new"; add.textContent=window.RTI18N?RTI18N.translateText("＋ Novo projeto…"):"＋ Novo projeto…"; gP.appendChild(add);
      project.appendChild(gP);
      var gC = document.createElement("optgroup"); gC.label = window.RTI18N ? RTI18N.translateText("Clientes fixos") : "Clientes fixos";
      if (!clients.length) { var e2=document.createElement("option"); e2.value="__noclient"; e2.textContent=window.RTI18N?RTI18N.translateText("Nenhum cliente fixo"):"Nenhum cliente fixo"; gC.appendChild(e2); }
      clients.forEach(function(c){ var o=document.createElement("option"); o.value="client:"+c.id; o.textContent=c.name+(c.status==="pausado"?" · pausado":""); gC.appendChild(o); });
      project.appendChild(gC);
      if (timer.active && timer.project &&
          !Array.prototype.some.call(project.options, function(o){ return o.value === timer.project.key; })) {
        var cur=document.createElement("option"); cur.value=timer.project.key; cur.textContent=timer.project.name; gP.insertBefore(cur,gP.firstChild);
      }
      if (keep && Array.prototype.some.call(project.options, function(o){ return o.value === keep; })) project.value = keep;
      else if (!timer.active && persistedNone()) project.value = "__none";
      else if (destination()==="client" && clients.length) project.value = "client:"+clients[0].id;
    }
    if (timer.active && timer.project) {
      project.value = timer.project.key;
    }
    var selectedProject = mode === "project"
      ? ps.find(function(p){ return p.key === project.value; }) : null;
    var isClientTimer = Boolean(timer.clientKey) || mode === "client" ||
      Boolean(selectedProject && selectedProject.clientKey);
    setStageOptions(isClientTimer,
      timer.active ? (timer.activityType || timer.stage) : stage.value);
    // Regra do Ruan (0.3.2.3): seletor só não abre com timer RODANDO; pausado/parado troca.
    var running = timer.active && !timer.paused;
    project.disabled = running;
    project.title = running ? "Pause o timer para trocar de projeto" : "";
    var lockNote = document.getElementById("rt-lock-note");
    if (lockNote) lockNote.hidden = !running;
    stage.disabled = false;
    var selectedCompleted = selectedProject && selectedProject.status === "completed";
    var noProject = !timer.active && project.value === "__none";
    stage.hidden = noProject;
    /* Play/pause num botão só (0.3.2.20): rodando mostra pause, senão play. */
    startBtn.innerHTML = running ? PAUSE_SVG : PLAY_SVG;
    startBtn.disabled = noProject || !!selectedCompleted;
    startBtn.title = running ? "Pause" : timer.active && timer.paused ? trTop("Play — continuar") : selectedCompleted ? trTop("Projeto concluído") : "Play";
    startBtn.setAttribute("aria-label", startBtn.title);
    renameBtn.disabled = noProject || (mode === "client" ? !project.value : !selectedProject);
    completeBtn.disabled = noProject || mode === "client" || !selectedProject ||
      selectedCompleted ||
      (timer.active && timer.project &&
       timer.project.key === selectedProject.key);
    var mins = Math.max(0, Math.ceil(timer.remainingMs / 1000));
    clockEl.textContent = noProject ? "00:00"
      : timer.activityType === "reuniao" && mins >= 3600
        ? M.fmtClock(mins) : M.fmtClock(mins).slice(3);
    clockEl.classList.toggle("is-dim", noProject);
    var todayEl = document.getElementById("rt-today-actual");
    if (todayEl) {
      var startDay = new Date(); startDay.setHours(0,0,0,0);
      var secs = 0, idleSecs = 0;
      L.records().forEach(function(r){
        if ((r.type === "segment" || r.type === "idle") && r.start && r.end) {
          var a = Math.max(new Date(r.start).getTime(), startDay.getTime());
          var b = new Date(r.end).getTime();
          if (b > a) { if (r.type === "idle") idleSecs += (b-a)/1000; else secs += (b-a)/1000; }
        }
      });
      if (timer.active && !timer.paused && timer.phase === "work" && timer.currentStart) secs += (Date.now()-timer.currentStart)/1000;
      var daily = Number(L.meta("user","me","dailyHours")) || 8;
      var pct = Math.min(100, Math.round(secs/3600/daily*100));
      todayEl.textContent = (window.RTI18N ? RTI18N.t("todayActual",{time:M.fmtHM(secs),daily:daily,pct:pct}) : M.fmtHM(secs)) + (idleSecs>60 ? (window.RTI18N ? RTI18N.t("todayIdle",{time:M.fmtHM(idleSecs)}) : " · " + M.fmtHM(idleSecs) + " parado") : "");
    }
    var stageClockEl = document.getElementById("rt-stage-clock");
    if (stageClockEl) {
      var elapsedMs = Number(timer.stageElapsedMs) || 0;
      stageClockEl.textContent = M.fmtClock(Math.floor(elapsedMs / 1000));
      var stageTotalEl = document.getElementById("rt-stage-total");
      if (stageTotalEl) {
        var baseTotal = Number(stageTotalEl.getAttribute("data-total-seconds")) || 0;
        var baseElapsed = Number(stageTotalEl.getAttribute("data-elapsed-ms")) || 0;
        stageTotalEl.textContent = M.fmtHM(baseTotal + Math.max(0, elapsedMs - baseElapsed) / 1000);
      }
    }
  }

  startBtn.addEventListener("click", function(){
    var t0 = L.live().localTimer;
    if (t0.active) { L.pause(); refresh(); return; }
    if (project.value === "__none") { refresh(); return; }
    if (String(project.value).indexOf("client:") === 0) {
      var cid = project.value.indexOf("client:") === 0 ? project.value.slice(7) : "";
      var client = L.fixedClients().find(function(c){ return c.id === cid; });
      if (!client) {
        rtAlert("Cadastre um cliente fixo na aba Clientes fixos para iniciar o timer dele.").then(function(){
          location.hash = "#/clientes-fixos";
        });
        return;
      }
      startTimer({ key: "client:" + client.id, name: client.name },
        { clientKey: client.id, activityType: stage.value || "criacao" });
      return;
    }
    var selected = project.value;
    var p = null;
    if (selected && selected !== "__new") {
      p = L.projects().find(function(x){ return x.key === selected; }) || null;
    }
    if (p) {
      startTimer(p, p.clientKey ? { clientKey: p.clientKey, activityType: stage.value || p.activityType || "criacao" } : null);
    } else {
      addProject(function(created){ startTimer(created); });
    }
  });
  if (destinationEl) destinationEl.addEventListener("change", function(){
    try { sessionStorage.setItem("rt.destination", destinationEl.value); } catch(e) {}
    optionsSig = null;
    refresh();
  });

  newBtn.addEventListener("click", function(){
    if (String(project.value).indexOf("client:") === 0) { location.hash = "#/clientes-fixos"; return; }
    addProject();
  });

  renameBtn.addEventListener("click", function(){
    if (String(project.value).indexOf("client:") === 0) {
      var cid = project.value.indexOf("client:") === 0 ? project.value.slice(7) : "";
      var client = L.fixedClients().find(function(c){ return c.id === cid; });
      if (!client) { rtAlert("Escolha um cliente fixo primeiro."); return; }
      rtPrompt("Novo nome do cliente fixo:", client.name).then(function(name){
        if (name === null || !name.trim()) return;
        var list = L.fixedClients().map(function(c){ return c.id === client.id ? Object.assign({}, c, { name: name.trim() }) : c; });
        L.saveFixedClients(list);
        optionsSig = null;
        refresh();
        location.reload();
      });
      return;
    }
    var p = L.projects().find(function(x) {
      return x.key === project.value;
    });

    if (!p) {
      rtAlert("Escolha um projeto primeiro.");
      return;
    }

    rtPrompt("Novo nome do projeto:", p.name).then(function(name){
      if (name === null) return;
      var result = L.renameProject(p.key, name);
      if (!result.ok) {
        rtAlert(result.error || "Não foi possível renomear.");
      }
      refresh();
    });
  });

  completeBtn.addEventListener("click", function(){
    var p = L.projects().find(function(x) {
      return x.key === project.value;
    });

    if (!p) {
      rtAlert("Escolha um projeto primeiro.");
      return;
    }

    rtConfirm(
      'Concluir o projeto "' + p.name +
      '"? Ele continuará disponível no histórico.',
      "Concluir"
    ).then(function(confirmed){
      if (!confirmed) return;
      var result = L.completeProject(p.key);
      if (!result.ok) {
        rtAlert(result.error || "Não foi possível concluir o projeto.");
      }
      refresh();
    });
  });


  stage.addEventListener("change", function(){
    L.changeStage(stage.value);
    refresh();
  });

  function switchPausedTo(p, opts) {
    opts = opts || {};
    if (!opts.clientKey && p && p.clientKey) { opts.clientKey = p.clientKey; opts.activityType = opts.activityType || p.activityType || "criacao"; }
    var res = L.switchPaused(p, stage.value, opts);
    if (!res.ok) rtAlert(res.error || "Não foi possível trocar de projeto.");
    optionsSig = null;
    refresh();
  }
  project.addEventListener("change", function(){
    if (destinationEl) destinationEl.value = String(project.value).indexOf("client:") === 0 ? "client" : "project";
    try { sessionStorage.setItem("rt.destination", destinationEl.value); } catch(e) {}
    var t = L.live().localTimer;
    var paused = t.active && t.paused;
    if (project.value === "__none") {
      persistSelection("__none");
      if (paused) {
        /* Desselecionar pausado encerra a sessão: o segmento já fechou no
           pause, o tempo fica no projeto e o cartão some da Visão geral. */
        var stoppedRes = L.stop();
        optionsSig = null;
        refresh();
        if (stoppedRes && stoppedRes.stopped) askAfterStop(stoppedRes.stopped);
        if (location.hash === "#/" || location.hash === "") location.reload();
      } else refresh();
      return;
    }
    persistSelection(project.value);
    if (project.value === "__noclient") { location.hash = "#/clientes-fixos"; refresh(); return; }
    if (project.value === "__new") {
      if (paused) addProject(function(created){ switchPausedTo(created); });
      else addProject();
      return;
    }
    if (!paused) { refresh(); return; }
    if (String(project.value).indexOf("client:") === 0) {
      var cid = project.value.slice(7);
      var client = L.fixedClients().find(function(c){ return c.id === cid; });
      if (!client) { refresh(); return; }
      switchPausedTo({ key: "client:" + client.id, name: client.name },
        { clientKey: client.id, activityType: ACTIVITY_LABEL[stage.value] ? stage.value : "criacao" });
      return;
    }
    var p = L.projects().find(function(x){ return x.key === project.value; });
    if (p) switchPausedTo(p); else refresh();
  });

  // Selects do Financeiro novo: tipo da variável, Pago/Pendente do custo
  // no mês e percentuais do Método 4D.
  document.addEventListener("change", function(e){
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-var-type")) {
      var cur = L.variableEntries().find(function(x){ return x.id === t.getAttribute("data-var-type"); });
      if (cur) {
        L.updateVariable(cur.id, { name: cur.name, value: cur.value, type: t.value, date: cur.date });
        location.reload();
      }
    } else if (t.getAttribute("data-cost-status")) {
      L.setCostMonth(t.getAttribute("data-cost-status"), t.getAttribute("data-month"), t.value);
      location.reload();
    } else if (t.getAttribute("data-method4d-pct")) {
      var pctVal = Number(String(t.value || "").replace(",", "."));
      if (!isFinite(pctVal) || pctVal < 0 || pctVal > 100) {
        rtAlert("Use um percentual entre 0 e 100.");
        location.reload();
        return;
      }
      var patch = {}; patch[t.getAttribute("data-method4d-pct")] = pctVal;
      L.setMethod4dPercents(patch);
      location.reload();
    }
  });

  // Os registros importados são mesclados localmente.
  document.addEventListener("change", function(e){
    if (
      e.target &&
      e.target.id === "local-import" &&
      e.target.files &&
      e.target.files[0]
    ) {
      var f = e.target.files[0];
      var reader = new FileReader();

      reader.onload = function(){
        try {
          var parsed = JSON.parse(String(reader.result || "{}"));
          var n = L.importData ? L.importData(parsed) : L.importRecords(parsed.records || []);
          rtAlert("Backup importado. " + n + " registro(s) novo(s) foram adicionados.");
          location.reload();
        } catch (_) {
          rtAlert("Esse arquivo não parece ser um backup JSON válido.");
        }
      };

      reader.readAsText(f);
      e.target.value = "";
    }
  });


  var view = document.getElementById("view");

  var mo = new MutationObserver(function(){
    if (
      location.hash.indexOf("/opcoes") >= 0 &&
      !document.getElementById("local-import")
    ) {
      var target = view.querySelector("#rt-config-geral") || view.querySelector(".card");

      if (target) {
        var row = document.createElement("div");
        row.className = "opt";
        row.innerHTML =
          '<div class="opt-text"><div class="opt-title">Restaurar backup</div>' +
          '<div class="opt-sub">Importa um arquivo JSON exportado anteriormente neste aplicativo.</div></div>' +
          '<label class="btn btn-sm" for="local-import">Escolher JSON</label>' +
          '<input id="local-import" type="file" accept="application/json,.json" hidden>';

        target.appendChild(row);
      }
    }
  });

  mo.observe(view, {childList:true, subtree:true});


  function scopeRowMarkup() {
    return '<div class="rt-fc-scope-row">' +
      '<label class="rt-field"><span>Item do escopo</span><input class="input rt-fc-scope-name" placeholder="Ex.: Vídeos"></label>' +
      '<label class="rt-field"><span>Quantidade/mês</span><input class="input rt-fc-scope-qty" inputmode="numeric" placeholder="0"></label>' +
      '<button type="button" class="btn btn-sm btn-danger" data-rt-action="fixed-scope-remove">Remover item</button></div>';
  }
  function fcNum(id) {
    var e = document.getElementById(id);
    return e ? Number(String(e.value || "").replace(/\./g, "").replace(",", ".")) : NaN;
  }
  function fcVal(id) {
    var e = document.getElementById(id);
    return e ? e.value.trim() : "";
  }
  function readFixedForm(prefix, existing) {
    var name = fcVal(prefix + "-name");
    if (!name) return { error: "Informe o nome do cliente fixo." };
    var paymentType = fcVal(prefix + "-payment-type") || "dinheiro";
    if (["dinheiro", "permuta", "misto"].indexOf(paymentType) < 0) paymentType = "dinheiro";
    var monthly = fcNum(prefix + "-monthly");
    if (paymentType === "permuta") monthly = 0;
    if (!(monthly >= 0)) return { error: "Informe o valor mensal em dinheiro do contrato." };
    var barterValue = fcNum(prefix + "-barter-value");
    if (paymentType === "dinheiro") barterValue = 0;
    if (!(barterValue >= 0)) return { error: "Informe o valor equivalente da permuta." };
    var barterQty = fcNum(prefix + "-barter-qty");
    if (paymentType === "dinheiro") barterQty = 0;
    if (!(barterQty >= 0)) return { error: "Informe a quantidade da permuta." };
    var due = fcVal(prefix + "-due");
    if (due && (!(Number(due) >= 1 && Number(due) <= 31))) return { error: "Dia de vencimento precisa ser de 1 a 31." };
    var perDelivery = fcNum(prefix + "-per-delivery");
    if (!(perDelivery >= 0)) return { error: "Informe as alterações incluídas por entrega." };
    var extraPercent = fcNum(prefix + "-extra-percent");
    if (!(extraPercent >= 0)) return { error: "Informe o percentual da alteração extra." };
    var scope = [];
    var box = document.getElementById(prefix + "-scope");
    if (box) {
      var rows = box.querySelectorAll(".rt-fc-scope-row");
      for (var i = 0; i < rows.length; i += 1) {
        var itemName = rows[i].querySelector(".rt-fc-scope-name").value.trim();
        var qty = Number(String(rows[i].querySelector(".rt-fc-scope-qty").value || "").replace(",", ".")) || 0;
        if (!itemName && !qty) continue;
        if (!itemName) return { error: "Item do escopo sem nome." };
        var old = existing && (existing.scope || [])[i];
        scope.push({ id: old && old.name === itemName ? old.id : "item:" + itemName.toLowerCase().replace(/\s+/g, "-"),
          name: itemName, qty: Math.max(0, qty) });
      }
    }
    var status = fcVal(prefix + "-status") || "ativo";
    var client = Object.assign({}, existing || {}, {
      id: existing ? existing.id : "fc:" + M.uuid(),
      name: name,
      paymentType: paymentType,
      monthlyValue: Math.round(monthly * 100) / 100,
      barterValue: Math.round(barterValue * 100) / 100,
      barterDescription: paymentType === "dinheiro" ? "" : fcVal(prefix + "-barter-description"),
      barterQty: barterQty,
      barterPeriod: fcVal(prefix + "-barter-period") === "semana" ? "semana" : "mes",
      dueDay: due ? Number(due) : null,
      status: status,
      planOrigin: fcVal(prefix + "-plan") || "",
      startMonth: fcVal(prefix + "-start") || "",
      alterationsPerDelivery: Math.round(perDelivery),
      extraPercent: extraPercent,
      ruleText: fcVal(prefix + "-rule"),
      scope: scope
    });
    if (existing && (existing.status || "ativo") !== status && status !== "ativo") {
      var n = new Date();
      client.statusSinceMonth = n.getFullYear() + "-" + ("0" + (n.getMonth() + 1)).slice(-2);
    }
    if (status === "ativo") delete client.statusSinceMonth;
    return { client: client };
  }
  function monthTimestamp(ym) {
    var now = new Date();
    var cur = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2);
    if (!ym || ym === cur) return Date.now();
    var p = ym.split("-");
    return new Date(Number(p[0]), Number(p[1]), 0, 12, 0, 0).getTime(); // último dia do mês, meio-dia
  }

  /* Modal de cliente fixo (0.3.2.14): a tela abre na lista; criar e editar
     usam o mesmo formulário inteiro dentro do modal. Salvar tem trava +
     clientRequestId idempotente, como o modal de projeto. */
  var fixedModalSaving = false;
  function closeFixedModal() {
    var m = document.getElementById("rt-fixed-modal");
    if (m) m.remove();
    document.removeEventListener("keydown", fixedModalKey);
  }
  function fixedModalKey(e) { if (e.key === "Escape" && !fixedModalSaving) closeFixedModal(); }
  function fixedClientModal(existing) {
    closeFixedModal();
    fixedModalSaving = false;
    function tr(t){ return window.RTI18N ? RTI18N.translateText(t) : t; }
    var overlay = document.createElement("div");
    overlay.id = "rt-fixed-modal";
    overlay.setAttribute("data-request-id", "fixed-modal:" + M.uuid());
    overlay.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.72);backdrop-filter:blur(6px)";
    var panel = document.createElement("div");
    panel.style.cssText = "width:100%;max-width:980px;max-height:92vh;overflow:auto;padding:28px;border:1px solid #333;border-radius:16px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.5);font-family:inherit";
    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:16px;margin:0 0 18px";
    var title = document.createElement("h2");
    title.textContent = tr(existing ? "Editar cliente fixo" : "Novo cliente fixo");
    title.style.cssText = "margin:0;font-size:20px;font-weight:600";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button"; closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", tr("Cancelar"));
    closeBtn.style.cssText = "width:38px;height:38px;flex:none;border:1px solid #3f3f46;border-radius:10px;background:transparent;color:#ddd;cursor:pointer;font:inherit";
    closeBtn.addEventListener("click", function(){ if (!fixedModalSaving) closeFixedModal(); });
    head.appendChild(title); head.appendChild(closeBtn);
    var body = document.createElement("div");
    body.innerHTML = window.__rtFixed && window.__rtFixed.form
      ? window.__rtFixed.form("rt-modal-fc", existing, existing ? "fixed-save" : "fixed-add",
          existing ? "Salvar cliente" : "Adicionar cliente fixo")
      : "";
    panel.appendChild(head); panel.appendChild(body);
    overlay.appendChild(panel);
    overlay.addEventListener("click", function(e){ if (e.target === overlay && !fixedModalSaving) closeFixedModal(); });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", fixedModalKey);
    syncFixedPaymentFields("rt-modal-fc");
    var nameInput = document.getElementById("rt-modal-fc-name");
    if (nameInput) nameInput.focus();
  }
  function handleFixedAction(action, el) {
    if (action === "fixed-new") { fixedClientModal(null); return; }
    if (action === "fixed-edit") {
      var fcEdit = L.fixedClients().find(function(c){ return c.id === el.getAttribute("data-id"); });
      if (fcEdit) fixedClientModal(fcEdit);
      return;
    }
    if (action === "fixed-modal-cancel") { if (!fixedModalSaving) closeFixedModal(); return; }
    if (action === "fixed-scope-add") {
      var box = document.getElementById(el.getAttribute("data-prefix") + "-scope");
      if (box) {
        var div = document.createElement("div");
        div.innerHTML = scopeRowMarkup();
        box.appendChild(div.firstChild);
      }
      return;
    }
    if (action === "fixed-scope-remove") {
      var row = el.closest ? el.closest(".rt-fc-scope-row") : null;
      if (row) row.remove();
      return;
    }
    if (action === "open-fixed") {
      location.hash = "#/cliente-fixo/" + encodeURIComponent(el.getAttribute("data-id"));
      return;
    }
    if (action === "fixed-month") {
      location.hash = "#/cliente-fixo/" + encodeURIComponent(el.getAttribute("data-id")) +
        "?month=" + el.getAttribute("data-month");
      return;
    }
    if (action === "fixed-add" || action === "fixed-save") {
      if (fixedModalSaving || el.disabled) return;
      var prefix = el.getAttribute("data-prefix");
      var existing = action === "fixed-save"
        ? L.fixedClients().find(function(c){ return c.id === el.getAttribute("data-id"); }) : null;
      var modal = document.getElementById("rt-fixed-modal");
      var requestId = modal ? modal.getAttribute("data-request-id") : null;
      function trF(t){ return window.RTI18N ? RTI18N.translateText(t) : t; }
      var originalLabel = el.textContent;
      fixedModalSaving = true;
      el.disabled = true;
      el.textContent = trF("Salvando…");
      el.style.opacity = ".65"; el.style.cursor = "wait";
      function unlock() {
        fixedModalSaving = false;
        el.disabled = false;
        el.textContent = originalLabel;
        el.style.opacity = ""; el.style.cursor = "";
      }
      try {
        var list = L.fixedClients().slice();
        if (!existing && requestId) {
          var already = list.find(function(c){ return c.clientRequestId === requestId; });
          if (already) {
            fixedModalSaving = false;
            closeFixedModal();
            rtFlash(trF("Cliente fixo criado e salvo."));
            optionsSig = null;
            setTimeout(function(){ location.reload(); }, 50);
            return;
          }
        }
        var read = readFixedForm(prefix, existing);
        if (read.error) { unlock(); rtAlert(read.error); return; }
        var duplicate = list.find(function(c){
          return (!existing || c.id !== existing.id) &&
            String(c.name || "").trim().toLowerCase() === read.client.name.trim().toLowerCase();
        });
        if (duplicate) { unlock(); rtAlert("Esse cliente fixo já está cadastrado."); return; }
        if (existing) {
          list = list.map(function(c){ return c.id === existing.id ? read.client : c; });
        } else {
          if (requestId) read.client.clientRequestId = requestId;
          list.push(read.client);
        }
        L.saveFixedClients(list);
        if (window.__rtEdit) window.__rtEdit.set(null);
        fixedModalSaving = false;
        closeFixedModal();
        rtFlash(trF(existing ? "Cliente fixo salvo." : "Cliente fixo criado e salvo."));
        optionsSig = null;
        setTimeout(function(){ location.reload(); }, 50);
      } catch (err) {
        if (window.console && console.error) console.error("Erro ao salvar cliente fixo:", err);
        unlock();
        rtAlert(err && err.message ? err.message : "Não foi possível salvar o cliente fixo.");
      }
      return;
    }
    if (action === "fixed-delete") {
      var id = el.getAttribute("data-id");
      var name = el.getAttribute("data-name") || "este cliente fixo";
      rtConfirm('Excluir o cliente fixo "' + name + '" e todos os registros de tempo, entregas e alterações dele? Isso não tem desfazer.', "Excluir")
        .then(function(confirmed){
          if (!confirmed) return;
          var result = L.deleteFixedClient(id);
          if (!result.ok) { rtAlert(result.error || "Não foi possível excluir."); return; }
          optionsSig = null;
          if (/cliente-fixo/.test(location.hash)) location.hash = "#/clientes-fixos";
          setTimeout(function(){ location.reload(); }, 50);
        });
      return;
    }
    var clientId = el.getAttribute("data-id") || el.getAttribute("data-client");
    var client = L.fixedClients().find(function(c){ return c.id === clientId; });
    if (action === "fixed-scope-plus" || action === "fixed-scope-minus") {
      if (!client) return;
      var itemKey = el.getAttribute("data-item");
      var item = (client.scope || []).find(function(it){ return (it.id || it.name) === itemKey; });
      var ym = el.getAttribute("data-month");
      if (action === "fixed-scope-plus") {
        L.addFixedEvent({ kind: "delivery", clientKey: client.id,
          scopeItemId: item ? (item.id || item.name) : itemKey,
          scopeItemName: item ? item.name : itemKey,
          at: monthTimestamp(ym), origin: "manual", segmentId: null,
          included: Number(client.alterationsPerDelivery) || 0 });
      } else {
        var evs = L.fixedEvents();
        var idx = -1;
        evs.forEach(function(ev, i){
          if (ev.kind === "delivery" && ev.clientKey === client.id &&
              (ev.scopeItemId === itemKey || ev.scopeItemName === itemKey) &&
              new Date(ev.at).getFullYear() + "-" + ("0" + (new Date(ev.at).getMonth() + 1)).slice(-2) === ym) idx = i;
        });
        if (idx < 0) { rtAlert("Nenhuma entrega deste item neste mês para tirar."); return; }
        evs.splice(idx, 1);
        L.saveFixedEvents(evs);
      }
      setTimeout(function(){ location.reload(); }, 50);
      return;
    }
    if (action === "fixed-delivery-delete") {
      var eventId = el.getAttribute("data-event");
      rtConfirm("Excluir esta entrega? As alterações incluídas dela saem da conta.", "Excluir").then(function(confirmed){
        if (!confirmed) return;
        L.saveFixedEvents(L.fixedEvents().filter(function(ev){ return ev.id !== eventId; }));
        setTimeout(function(){ location.reload(); }, 50);
      });
      return;
    }
    if (action === "fixed-alteration-add") {
      if (!client) return;
      L.addFixedEvent({ kind: "alteration", clientKey: client.id,
        at: monthTimestamp(el.getAttribute("data-month")), origin: "manual", segmentId: null, deliveryId: null });
      setTimeout(function(){ location.reload(); }, 50);
      return;
    }
    if (action === "fixed-manual-add") {
      if (!client) return;
      var date = fcVal("rt-fc-manual-date");
      var time = fcVal("rt-fc-manual-time") || "09:00";
      var minutes = Number(fcVal("rt-fc-manual-min").replace(",", "."));
      var type = fcVal("rt-fc-manual-type") || "criacao";
      var start = new Date(date + "T" + time + ":00").getTime();
      if (!date || !isFinite(start) || !(minutes > 0)) { rtAlert("Confira data, hora e duração do lançamento."); return; }
      var end = start + minutes * 60000;
      if (end > Date.now()) { rtAlert("O lançamento não pode terminar no futuro."); return; }
      var res = L.addManualActivity(client, type, start, end);
      if (!res.ok) { rtAlert(res.error); return; }
      var isDelivery = document.getElementById("rt-fc-manual-is-delivery");
      var isAlteration = document.getElementById("rt-fc-manual-is-alteration");
      if (isDelivery && isDelivery.checked) {
        var itemKey2 = fcVal("rt-fc-manual-item");
        var item2 = (client.scope || []).find(function(it){ return (it.id || it.name) === itemKey2; });
        L.addFixedEvent({ kind: "delivery", clientKey: client.id,
          scopeItemId: item2 ? (item2.id || item2.name) : itemKey2,
          scopeItemName: item2 ? item2.name : itemKey2,
          at: end, origin: "manual", segmentId: res.segmentId,
          included: Number(client.alterationsPerDelivery) || 0 });
      }
      if (isAlteration && isAlteration.checked) {
        L.addFixedEvent({ kind: "alteration", clientKey: client.id, at: end, origin: "manual",
          segmentId: res.segmentId, deliveryId: fcVal("rt-fc-manual-delivery") || null });
      }
      setTimeout(function(){ location.reload(); }, 50);
      return;
    }
    if (action === "fixed-activity-save") {
      var segId = el.getAttribute("data-id");
      var aDate = fcVal("rt-act-date");
      var aStart = new Date(aDate + "T" + (fcVal("rt-act-start") || "09:00") + ":00").getTime();
      var aEnd = new Date(aDate + "T" + (fcVal("rt-act-end") || "10:00") + ":00").getTime();
      if (!isFinite(aStart) || !(aEnd > aStart)) { rtAlert("Confira a data e os horários da atividade."); return; }
      if (aEnd > Date.now()) { rtAlert("O fim da atividade não pode ficar no futuro."); return; }
      var prevEvents = L.fixedEvents().filter(function(ev){ return ev.segmentId === segId; });
      var upd = L.updateActivity(segId, { start: aStart, end: aEnd, activityType: fcVal("rt-act-type") });
      if (!upd.ok) { rtAlert(upd.error); return; }
      L.saveFixedEvents(L.fixedEvents().filter(function(ev){ return ev.segmentId !== segId; }));
      var itemKey3 = fcVal("rt-act-item");
      if (itemKey3 && client) {
        var item3 = (client.scope || []).find(function(it){ return (it.id || it.name) === itemKey3; });
        var prevD = prevEvents.find(function(ev){ return ev.kind === "delivery"; });
        L.addFixedEvent({ kind: "delivery", clientKey: client.id,
          scopeItemId: item3 ? (item3.id || item3.name) : itemKey3,
          scopeItemName: item3 ? item3.name : itemKey3,
          at: prevD ? prevD.at : aEnd, origin: prevD ? prevD.origin : "manual", segmentId: segId,
          included: Number(client.alterationsPerDelivery) || 0 });
      }
      var altCheck = document.getElementById("rt-act-alteration");
      if (altCheck && altCheck.checked && client) {
        var prevA = prevEvents.find(function(ev){ return ev.kind === "alteration"; });
        L.addFixedEvent({ kind: "alteration", clientKey: client.id,
          at: prevA ? prevA.at : aEnd, origin: prevA ? prevA.origin : "manual",
          segmentId: segId, deliveryId: prevA ? prevA.deliveryId : null });
      }
      if (window.__rtEdit) window.__rtEdit.set(null);
      setTimeout(function(){ location.reload(); }, 50);
      return;
    }
    if (action === "fixed-activity-delete") {
      var delId = el.getAttribute("data-id");
      rtConfirm("Excluir esta atividade e a entrega/alteração vinculada a ela? Isso não tem desfazer.", "Excluir")
        .then(function(confirmed){
          if (!confirmed) return;
          var result = L.deleteActivity(delId);
          if (!result.ok) { rtAlert(result.error || "Não foi possível excluir."); return; }
          setTimeout(function(){ location.reload(); }, 50);
        });
    }
  }

  document.addEventListener("click", function(e){
    var el = e.target.closest ? e.target.closest("[data-rt-action]") : null;
    if (!el) return;
    var action = el.getAttribute("data-rt-action");
    if (action === "day-plan-open") {
      openDayPlan();
    } else if (action === "pipeline-stages-edit") {
      var stagesNow = window.__rtPipeline ? window.__rtPipeline.stages() : [];
      rtPrompt("Etapas do pipeline, separadas por vírgula:", stagesNow.join(", ")).then(function(text){
        if (text == null) return;
        var list = String(text).split(",").map(function(x){ return x.trim(); }).filter(Boolean);
        if (!list.length) { rtAlert("Deixe pelo menos uma etapa no pipeline."); return; }
        L.setMeta("user", "me", "pipelineStages", JSON.stringify(list));
        setTimeout(function(){ location.reload(); }, 50);
      });
    } else if (action === "open-project") {
      location.hash = "#/projeto/" + encodeURIComponent(el.getAttribute("data-key"));
    } else if (action === "delete-project") {
      var key = el.getAttribute("data-key");
      var name = el.getAttribute("data-name") || "este projeto";
      rtConfirm('Excluir o projeto "' + name + '" e todos os registros de tempo dele? Isso não tem desfazer.', "Excluir")
        .then(function(confirmed){
          if (!confirmed) return;
          var result = L.deleteProject(key);
          if (!result.ok) { rtAlert(result.error || "Não foi possível excluir."); return; }
          refresh();
          location.reload();
        });
    } else if (action === "add-cost") {
      var nameEl = document.getElementById("rt-cost-name");
      var valueEl = document.getElementById("rt-cost-value");
      var periodEl = document.getElementById("rt-cost-period");
      var categoryEl = document.getElementById("rt-cost-category");
      var dueEl = document.getElementById("rt-cost-dueday");
      var value = Number(String(valueEl.value || "").replace(/\./g, "").replace(",", "."));
      var result2 = L.addCost(nameEl.value, value, periodEl.value, categoryEl ? categoryEl.value : "Outros",
        dueEl && dueEl.value.trim() ? Number(dueEl.value) : null);
      if (!result2.ok) { rtAlert(result2.error || "Não foi possível adicionar o custo."); return; }
      location.reload();
    } else if (action === "app-update") {
      var statusEl = document.getElementById("rt-update-status");
      var setStatus = function(t){ if (statusEl) statusEl.textContent = t; };
      if (!window.RTUpdate) { setStatus("Atualização indisponível nesta versão."); }
      else {
        el.disabled = true;
        window.RTUpdate.run(setStatus).catch(function(err){
          el.disabled = false;
          setStatus("Não consegui atualizar agora. Confira sua internet e tente de novo.");
          console.error("Erro ao atualizar:", err);
        });
      }
    } else if (action.indexOf("theme-") === 0) {
      L.setMeta("user", "me", "theme", action.slice(6));
      applyTheme();
    } else if (action.indexOf("lang-") === 0) {
      L.setMeta("user", "me", "language", action.slice(5)); if (window.RTI18N) RTI18N.setLang(action.slice(5));
      location.reload();
    } else if (action === "quote-create") {
      var q = quoteCalc();
      var nameEl = document.getElementById("rt-quote-name");
      var name = nameEl && nameEl.value.trim() ? nameEl.value.trim() : (q ? q.service : "Projeto");
      if (q && q.total > 0) {
        var qClient = nameEl && nameEl.value.trim() ? nameEl.value.trim() : null;
        L.createProject(name, Math.round(q.total*100)/100, {
          serviceId: q.serviceId || null, serviceName: q.service || null,
          clientName: qClient
        });
        location.hash = "#/projetos"; setTimeout(function(){ location.reload(); }, 50);
      }
    } else if (action === "service-add") {
      var gv = function(id){ var e=document.getElementById(id); return e ? e.value.trim() : ""; };
      var gn = function(id){ return Number(gv(id).replace(/\./g,"").replace(",",".")) || 0; };
      var sn = gv("rt-newsvc-name"), sh = gn("rt-newsvc-hours"), sb = gn("rt-newsvc-base") || 60;
      if (sn && sh > 0) {
        var list = window.__rtQuote.services().slice();
        list.push({id:"svc-"+Date.now(),cat:gv("rt-newsvc-cat")||"Personalizado",name:sn,hours:sh,base:sb,scope:gv("rt-newsvc-scope")});
        window.__rtQuote.setServices(list); L.setMeta("user","me","services",JSON.stringify(list));
        setTimeout(function(){ location.reload(); }, 50);
      } else rtAlert("Preencha nome e horas estimadas do serviço.");
    } else if (action === "service-delete") {
      var sid = el.getAttribute("data-id"), sname = el.getAttribute("data-name") || "este serviço";
      rtConfirm('Excluir o serviço "' + sname + '" da tabela? Isso não tem desfazer.', "Excluir").then(function(confirmed){
        if (!confirmed) return;
        var list2 = window.__rtQuote.services().filter(function(sv){ return sv.id !== sid; });
        window.__rtQuote.setServices(list2); L.setMeta("user","me","services",JSON.stringify(list2));
        setTimeout(function(){ location.reload(); }, 50);
      });
    } else if (action === "equip-add") {
      var en = document.getElementById("rt-equip-name").value.trim();
      var ev = Number(String(document.getElementById("rt-equip-value").value).replace(",", ".")) || 0;
      var el2 = Number(document.getElementById("rt-equip-life").value) || 36;
      if (en && ev > 0 && el2 > 0) {
        var items = [];
        try { items = JSON.parse(L.meta("user","me","equipment") || "[]"); } catch(e) {}
        items.push([en, ev, el2]);
        L.setMeta("user","me","equipment", JSON.stringify(items));
        setTimeout(function(){ location.reload(); }, 50);
      } else rtAlert("Preencha nome e valor do equipamento.");
    } else if (action === "project-edit") {
      if (window.__rtProjectModal) window.__rtProjectModal.openEdit(el.getAttribute("data-key"));
    } else if (action === "freela-save") {
      var edF = null; try { edF = JSON.parse(sessionStorage.getItem("rt.editing") || "null"); } catch(e) {}
      var nameF = ((document.getElementById("rt-edit-name") || {}).value || "").trim();
      if (!edF || !nameF) { rtAlert("Informe o nome do cliente freela."); return; }
      var rF = L.renameFreela(edF.id, nameF);
      if (!rF.ok) { rtAlert(rF.error); return; }
      if (window.__rtEdit) window.__rtEdit.set(null);
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "freela-archive") {
      var fId = el.getAttribute("data-id");
      var fCur = L.freelaClients().find(function(c){ return c.id === fId; });
      if (fCur) L.setFreelaArchived(fId, !fCur.archived);
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "freela-delete") {
      var fDelId = el.getAttribute("data-id"), fDelName = el.getAttribute("data-name") || "este freela";
      rtConfirm('Excluir o cadastro de "' + fDelName + '"? Os projetos e o tempo dele continuam, com o nome do cliente guardado no projeto.', "Excluir")
        .then(function(confirmed){
          if (!confirmed) return;
          L.deleteFreela(fDelId);
          setTimeout(function(){ location.reload(); }, 50);
        });
    } else if (action === "freela-add") {
      var fNameEl = document.getElementById("rt-freela-name");
      var fName = fNameEl ? fNameEl.value.trim() : "";
      if (!fName) { rtAlert("Informe o nome do cliente freela."); return; }
      var fList = L.freelaClients();
      var fExists = fList.find(function(c){ return c.name.toLowerCase() === fName.toLowerCase() && !c.archived; });
      if (fExists) { rtAlert("Esse freela já está cadastrado."); return; }
      fList.push({ id: "freela:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: fName, archived: false });
      L.saveFreelaClients(fList);
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "toggle-paid") {
      var pk = el.getAttribute("data-key");
      var cur = L.meta("project", pk, "paid");
      if (cur) {
        L.setMeta("project", pk, "paid", "");
      } else {
        L.setMeta("project", pk, "paid", "1");
        if (!L.meta("project", pk, "paidAt")) {
          var nowD = new Date();
          L.setMeta("project", pk, "paidAt", nowD.getFullYear() + "-" + String(nowD.getMonth() + 1).padStart(2, "0") + "-" + String(nowD.getDate()).padStart(2, "0"));
        }
      }
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "toggle-delivered") {
      var dk = el.getAttribute("data-key");
      if (L.meta("project", dk, "deliveredAt")) {
        L.setMeta("project", dk, "deliveredAt", "");
        L.setMeta("project", dk, "status", "andamento");
      } else {
        var nowD2 = new Date();
        L.setMeta("project", dk, "deliveredAt", nowD2.getFullYear() + "-" + String(nowD2.getMonth() + 1).padStart(2, "0") + "-" + String(nowD2.getDate()).padStart(2, "0"));
        L.setMeta("project", dk, "status", "entregue");
      }
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "fixed-new" || action === "fixed-edit" || action === "fixed-modal-cancel" ||
               action === "fixed-add" || action === "fixed-save" || action === "fixed-delete" ||
               action === "fixed-scope-add" || action === "fixed-scope-remove" ||
               action === "open-fixed" || action === "fixed-month" ||
               action === "fixed-scope-plus" || action === "fixed-scope-minus" ||
               action === "fixed-delivery-delete" || action === "fixed-alteration-add" ||
               action === "fixed-manual-add" || action === "fixed-activity-save" ||
               action === "fixed-activity-delete") {
      handleFixedAction(action, el);
    } else if (action === "select-toggle" || action === "select-cancel") {
      if (window.__rtSelect) window.__rtSelect.set(el.getAttribute("data-list"), action === "select-toggle");
      refresh(); location.reload();
    } else if (action === "equip-delete") {
      var eix = Number(el.getAttribute("data-id"));
      rtConfirm('Excluir o equipamento "' + (el.getAttribute("data-name") || "este equipamento") + '"? Isso não tem desfazer.', "Excluir").then(function(confirmed){
        if (!confirmed) return;
        var items2 = [];
        try { items2 = JSON.parse(L.meta("user","me","equipment") || "[]"); } catch(e) {}
        items2.splice(eix, 1);
        L.setMeta("user","me","equipment", JSON.stringify(items2));
        setTimeout(function(){ location.reload(); }, 50);
      });
    } else if (action === "select-delete") {
      var listName = el.getAttribute("data-list");
      var ids = [];
      document.querySelectorAll('[data-sel-check="' + listName + '"]:checked').forEach(function(c){ ids.push(c.value); });
      if (!ids.length) { rtAlert("Selecione pelo menos um item para excluir."); return; }
      var labels = { services: "serviço(s)", projects: "projeto(s)", costs: "custo(s)", equipment: "equipamento(s)", fixedClients: "cliente(s) fixo(s)" };
      var extra = listName === "projects" ? " Os registros de tempo desses projetos também serão apagados."
        : listName === "fixedClients" ? " Os registros de tempo, entregas e alterações deles também serão apagados." : "";
      rtConfirm("Excluir " + ids.length + " " + (labels[listName] || "item(ns)") + " selecionado(s)?" + extra + " Isso não tem desfazer.", "Excluir").then(function(confirmed){
        if (!confirmed) return;
        if (listName === "services") {
          var rest = window.__rtQuote.services().filter(function(sv){ return ids.indexOf(String(sv.id)) < 0; });
          window.__rtQuote.setServices(rest); L.setMeta("user","me","services",JSON.stringify(rest));
        } else if (listName === "projects") {
          var failed = [];
          ids.forEach(function(k){ var r = L.deleteProject(k); if (!r.ok) failed.push(r.error || k); });
          if (failed.length) rtAlert("Alguns projetos não foram excluídos: " + failed.join(" "));
        } else if (listName === "fixedClients") {
          var failedFc = [];
          ids.forEach(function(id){ var r = L.deleteFixedClient(id); if (!r.ok) failedFc.push(r.error || id); });
          if (failedFc.length) rtAlert("Alguns clientes fixos não foram excluídos: " + failedFc.join(" "));
        } else if (listName === "costs") {
          ids.forEach(function(id){ L.deleteCost(id); });
        } else if (listName === "equipment") {
          var items3 = [];
          try { items3 = JSON.parse(L.meta("user","me","equipment") || "[]"); } catch(e) {}
          var drop = ids.map(Number);
          items3 = items3.filter(function(_, ix){ return drop.indexOf(ix) < 0; });
          L.setMeta("user","me","equipment", JSON.stringify(items3));
        }
        if (window.__rtSelect) window.__rtSelect.set(listName, false);
        setTimeout(function(){ location.reload(); }, 50);
      });
    } else if (action === "edit-start") {
      if (window.__rtEdit) window.__rtEdit.set(el.getAttribute("data-list"), el.getAttribute("data-id"));
      location.reload();
      setTimeout(function(){ var f=document.getElementById("rt-edit-name"); if(f){f.focus(); f.select();} }, 80);
    } else if (action === "edit-cancel") {
      if (window.__rtEdit) window.__rtEdit.set(null);
      location.reload();
    } else if (action === "service-edit") {
      var srow = el.closest ? el.closest("tr") : null;
      if (srow) {
        document.querySelectorAll(".rt-editing-row").forEach(function(r){ r.classList.remove("rt-editing-row"); });
        srow.classList.add("rt-editing-row");
        var first = srow.querySelector('[data-svc-field="name"]') || srow.querySelector("input,textarea");
        if (first) { first.focus(); if (first.select) first.select(); }
      }
    } else if (action === "equip-save" || action === "cost-save" || action === "project-save") {
      var ed = null; try { ed = JSON.parse(sessionStorage.getItem("rt.editing") || "null"); } catch(e) {}
      if (!ed) { location.reload(); return; }
      var money2 = function(id){ var e=document.getElementById(id); return e ? Number(String(e.value||"").replace(/\./g,"").replace(",",".")) || 0 : 0; };
      var nameV = (document.getElementById("rt-edit-name") || {}).value || "";
      nameV = nameV.trim();
      if (action === "equip-save") {
        var ev2 = money2("rt-edit-value");
        var elife = Number((document.getElementById("rt-edit-life") || {}).value) || 0;
        if (!nameV || !(ev2 > 0) || !(elife > 0)) { rtAlert("Preencha nome, valor e vida útil do equipamento."); return; }
        var itemsE = []; try { itemsE = JSON.parse(L.meta("user","me","equipment") || "[]"); } catch(e) {}
        var ixE = Number(ed.id);
        if (!itemsE[ixE]) { rtAlert("Equipamento não encontrado."); return; }
        itemsE[ixE] = [nameV, ev2, elife];
        L.setMeta("user","me","equipment", JSON.stringify(itemsE));
      } else if (action === "cost-save") {
        var dueEditEl = document.getElementById("rt-edit-dueday");
        var rC = L.updateCost(ed.id, nameV, money2("rt-edit-value"),
          (document.getElementById("rt-edit-period") || {}).value,
          (document.getElementById("rt-edit-category") || {}).value,
          dueEditEl && dueEditEl.value.trim() ? Number(dueEditEl.value) : null);
        if (!rC.ok) { rtAlert(rC.error || "Não foi possível salvar o custo."); return; }
      } else {
        var rP = L.renameProject(ed.id, nameV);
        if (!rP.ok) { rtAlert(rP.error || "Não foi possível renomear o projeto."); return; }
        var clientEl = document.getElementById("rt-edit-client");
        var actEl = document.getElementById("rt-edit-activity");
        if (clientEl) L.linkProjectClient(ed.id, clientEl.value || null, actEl ? actEl.value : "criacao");
      }
      if (window.__rtEdit) window.__rtEdit.set(null);
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "delete-cost") {
      L.deleteCost(el.getAttribute("data-id"));
      location.reload();
    } else if (action === "var-add" || action === "var-save" || action === "var-delete" ||
               action === "withdrawal-add" || action === "withdrawal-save" || action === "withdrawal-delete") {
      var gv2 = function(id){ var e = document.getElementById(id); return e ? e.value : ""; };
      var gm2 = function(id){ return Number(String(gv2(id) || "").replace(/\./g, "").replace(",", ".")) || 0; };
      if (action === "var-add") {
        var rV = L.addVariable({ name: gv2("rt-var-name"), value: gm2("rt-var-value"),
          type: gv2("rt-var-type"), date: gv2("rt-var-date") });
        if (!rV.ok) { rtAlert(rV.error); return; }
        location.reload();
      } else if (action === "var-save") {
        var edV = null; try { edV = JSON.parse(sessionStorage.getItem("rt.editing") || "null"); } catch(e) {}
        if (!edV) { location.reload(); return; }
        var rV2 = L.updateVariable(edV.id, { name: gv2("rt-edit-name"), value: gm2("rt-edit-value"),
          type: gv2("rt-edit-type"), date: gv2("rt-edit-date") });
        if (!rV2.ok) { rtAlert(rV2.error); return; }
        if (window.__rtEdit) window.__rtEdit.set(null);
        location.reload();
      } else if (action === "var-delete") {
        rtConfirm('Excluir o lançamento "' + (el.getAttribute("data-name") || "este lançamento") + '"? Isso não tem desfazer.', "Excluir")
          .then(function(confirmed){
            if (!confirmed) return;
            L.deleteVariable(el.getAttribute("data-id"));
            location.reload();
          });
      } else if (action === "withdrawal-add") {
        var rW = L.addWithdrawal({ division: gv2("rt-wd-division"), amount: gm2("rt-wd-value"),
          reason: gv2("rt-wd-reason"), date: gv2("rt-wd-date") });
        if (!rW.ok) { rtAlert(rW.error); return; }
        location.reload();
      } else if (action === "withdrawal-save") {
        var edW = null; try { edW = JSON.parse(sessionStorage.getItem("rt.editing") || "null"); } catch(e) {}
        if (!edW) { location.reload(); return; }
        var rW2 = L.updateWithdrawal(edW.id, { division: gv2("rt-edit-division"), amount: gm2("rt-edit-value"),
          reason: gv2("rt-edit-name"), date: gv2("rt-edit-date") });
        if (!rW2.ok) { rtAlert(rW2.error); return; }
        if (window.__rtEdit) window.__rtEdit.set(null);
        location.reload();
      } else if (action === "withdrawal-delete") {
        rtConfirm("Excluir esta retirada do Método 4D? O saldo da divisão volta. Isso não tem desfazer.", "Excluir")
          .then(function(confirmed){
            if (!confirmed) return;
            L.deleteWithdrawal(el.getAttribute("data-id"));
            location.reload();
          });
      }
    }
  }, true);


  /* --- Jornada do dia (0.3.2.6, desenho do Ruan) ---
     Modal diário "Como vai ser hoje?": Jornada de Trabalho começo/fim e
     Horário de almoço começo/fim, Cancelar/Salvar. Abre uma vez por dia
     (depois do onboarding); Cancelar usa o padrão e não reabre no mesmo dia.
     Salvo em meta user|me|dayPlan (dia) e dayPlanDefault (padrão). */
  function dayKeyLocal(d) {
    d = d || new Date();
    var m = String(d.getMonth() + 1), dd = String(d.getDate());
    return d.getFullYear() + "-" + (m.length < 2 ? "0" + m : m) + "-" + (dd.length < 2 ? "0" + dd : dd);
  }
  function readDayPlan(field) {
    try { var v = L.meta("user", "me", field); return v ? JSON.parse(v) : null; } catch(e) { return null; }
  }
  function dayPlanDefaults() {
    var d = readDayPlan("dayPlanDefault") || {};
    return {
      workStart: d.workStart || "08:00", workEnd: d.workEnd || "19:00",
      lunchStart: d.lunchStart || "12:00", lunchEnd: d.lunchEnd || "13:00"
    };
  }
  function todayPlan() {
    var plan = readDayPlan("dayPlan");
    return plan && plan.date === dayKeyLocal() ? plan : null;
  }
  function fillDayPlanSummary() {
    var el = document.getElementById("rt-day-plan-summary");
    if (!el) return;
    var plan = todayPlan() || dayPlanDefaults();
    var tr = function(t){ return window.RTI18N ? RTI18N.translateText(t) : t; };
    el.textContent = tr("Jornada") + " " + plan.workStart + "–" + plan.workEnd + " · " + tr("Almoço") + " " + plan.lunchStart + "–" + plan.lunchEnd;
  }
  function openDayPlan() {
    if (document.getElementById("rt-day-plan")) return;
    var cur = todayPlan() || dayPlanDefaults();
    var tr = function(t){ return window.RTI18N ? RTI18N.translateText(t) : t; };
    var overlay = document.createElement("div");
    overlay.id = "rt-day-plan";
    overlay.style.cssText = "position:fixed;inset:0;z-index:100002;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.72);backdrop-filter:blur(6px)";
    var panel = document.createElement("div");
    panel.style.cssText = "width:100%;max-width:440px;padding:30px 28px;border:1px solid #333;border-radius:18px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.5);font-family:inherit;text-align:center";
    function timeField(id, label, value) {
      return '<label style="display:flex;flex-direction:column;gap:7px;flex:1;min-width:0;text-align:left">' +
        '<span style="font-size:12px;color:#a1a1aa;font-weight:500;white-space:nowrap">' + label + '</span>' +
        '<input id="' + id + '" type="time" value="' + value + '" style="box-sizing:border-box;width:100%;height:44px;padding:0 12px;border:1px solid #3f3f46;border-radius:999px;outline:none;background:#09090b;color:#fff;font:inherit;font-size:15px;text-align:center"></label>';
    }
    panel.innerHTML =
      '<h2 style="margin:0 0 22px;font-size:21px;font-weight:600">' + tr("Como vai ser hoje?") + '</h2>' +
      '<div style="font-size:14px;margin:0 0 10px">' + tr("Jornada de Trabalho") + '</div>' +
      '<div style="display:flex;gap:14px;margin:0 0 20px">' + timeField("rt-day-work-start", tr("Início"), cur.workStart) + timeField("rt-day-work-end", tr("Fim"), cur.workEnd) + '</div>' +
      '<div style="font-size:14px;margin:0 0 10px">' + tr("Horário de almoço") + '</div>' +
      '<div style="display:flex;gap:14px;margin:0 0 26px">' + timeField("rt-day-lunch-start", tr("Início"), cur.lunchStart) + timeField("rt-day-lunch-end", tr("Fim"), cur.lunchEnd) + '</div>' +
      '<div style="display:flex;gap:14px;justify-content:center">' +
      '<button type="button" id="rt-day-cancel" style="height:42px;padding:0 26px;border:1px solid #3f3f46;border-radius:999px;background:transparent;color:#fff;cursor:pointer;font:inherit">' + tr("Cancelar") + '</button>' +
      '<button type="button" id="rt-day-save" style="height:42px;padding:0 26px;border:1px solid #FB3640;border-radius:999px;background:#FB3640;color:#fff;cursor:pointer;font:inherit;font-weight:600">' + tr("Salvar") + '</button></div>';
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    function close() { document.removeEventListener("keydown", onKey); overlay.remove(); }
    function onKey(e) { if (e.key === "Escape") cancel(); }
    function cancel() {
      L.setMeta("user", "me", "dayPlanDismissed", dayKeyLocal());
      close();
    }
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("click", function(e){ if (e.target === overlay) cancel(); });
    panel.querySelector("#rt-day-cancel").addEventListener("click", cancel);
    panel.querySelector("#rt-day-save").addEventListener("click", function(){
      var v = function(id){ return panel.querySelector(id).value; };
      var plan = { date: dayKeyLocal(), workStart: v("#rt-day-work-start"), workEnd: v("#rt-day-work-end"),
        lunchStart: v("#rt-day-lunch-start"), lunchEnd: v("#rt-day-lunch-end") };
      var mins = function(t){ var a = String(t || "").split(":"); return a.length === 2 ? Number(a[0]) * 60 + Number(a[1]) : NaN; };
      var ws = mins(plan.workStart), we = mins(plan.workEnd), ls = mins(plan.lunchStart), le = mins(plan.lunchEnd);
      if (!isFinite(ws) || !isFinite(we) || !isFinite(ls) || !isFinite(le) || we <= ws || le <= ls || ls < ws || le > we) {
        rtAlert("Confira os horários: o fim precisa ser depois do início e o almoço dentro da jornada.");
        return;
      }
      L.setMeta("user", "me", "dayPlan", JSON.stringify(plan));
      L.setMeta("user", "me", "dayPlanDefault", JSON.stringify({ workStart: plan.workStart, workEnd: plan.workEnd, lunchStart: plan.lunchStart, lunchEnd: plan.lunchEnd }));
      L.setMeta("user", "me", "dayPlanDismissed", "");
      close();
      fillDayPlanSummary();
    });
    var first = panel.querySelector("#rt-day-work-start");
    if (first) first.focus();
  }
  function maybeOpenDayPlan() {
    if (!L.meta("user", "me", "onboardingDone")) return;
    if (todayPlan()) return;
    if (L.meta("user", "me", "dayPlanDismissed") === dayKeyLocal()) return;
    openDayPlan();
  }
  window.__rtDayPlan = { open: openDayPlan, today: todayPlan, defaults: dayPlanDefaults };

  function onboarding() {
    if (L.meta("user", "me", "onboardingDone")) return;
    var step = 1;
    var overlay = document.createElement("div");
    overlay.id = "rt-onboarding";
    overlay.style.cssText = "position:fixed;inset:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.82);backdrop-filter:blur(8px)";
    var panel = document.createElement("div");
    panel.style.cssText = "width:100%;max-width:520px;max-height:92vh;overflow:auto;padding:32px;border:1px solid #333;border-radius:18px;background:#18181b;color:#fff;box-shadow:0 24px 80px rgba(0,0,0,.55);font-family:inherit";
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    function money(v){ return Number(String(v||"").replace(/\./g,"").replace(",",".")) || 0; }
    function fmt(v){ return "R$ " + Math.round(v).toLocaleString(window.RTI18N?RTI18N.locale():"pt-BR"); }
    function monthly(){ return L.costs().reduce(function(a,c){ return a + (c.period==="year"?Number(c.value)/12:Number(c.value)); },0); }
    function field(label,id,placeholder,type){
      return '<label style="display:block;margin:16px 0 7px;font-size:12px;color:#a1a1aa;font-weight:500">'+label+'</label>'+
      '<input id="'+id+'" type="'+(type||"text")+'" placeholder="'+placeholder+'" style="box-sizing:border-box;width:100%;height:44px;padding:0 13px;border:1px solid #3f3f46;border-radius:8px;outline:none;background:#09090b;color:#fff;font:inherit;font-size:14px">';
    }
    function head(title,sub){
      return '<div style="font-size:12px;color:#FB3640;font-weight:600;letter-spacing:.08em">PASSO '+step+' DE 3</div>'+
      '<h2 style="margin:8px 0 8px;font-size:24px">'+title+'</h2><p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.5">'+sub+'</p>';
    }
    function button(id,label,primary){
      return '<button id="'+id+'" type="button" style="height:42px;padding:0 18px;border:'+(primary?'0':'1px solid #3f3f46')+';border-radius:8px;background:'+(primary?'#FB3640':'transparent')+';color:#fff;font-weight:600;cursor:pointer">'+label+'</button>';
    }
    function foot(back,next){
      return '<div style="display:flex;justify-content:space-between;gap:10px;margin-top:26px">'+(back?button("ob-back","Voltar"):'<span></span>')+button("ob-next",next,true)+'</div><p id="ob-error" style="color:#f87171;font-size:13px;min-height:18px"></p>';
    }
    function error(msg){ document.getElementById("ob-error").textContent = msg || ""; }

    function render(){
      if (step === 1) {
        panel.innerHTML = head("Como você se chama?","Isso identifica seu perfil no RealTracker.") +
          field("Seu nome","ob-name","Ex.: Ruan") + foot(false,"Continuar");
        document.getElementById("ob-name").value = L.meta("user","me","userName") || "";
        document.getElementById("ob-next").onclick = function(){
          var name = document.getElementById("ob-name").value.trim();
          if (!name) return error("Coloque seu nome para continuar.");
          L.setMeta("user","me","userName",name);
          step = 2; render();
        };
      } else if (step === 2) {
        var list = L.costs().map(function(c){
          return '<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #27272a;font-size:14px"><span>'+c.name+' <span style="color:#a1a1aa">· '+(c.category||"Outros")+'</span></span><strong>'+fmt(Number(c.value))+'/'+(c.period==="year"?"ano":"mês")+'</strong></div>';
        }).join("");
        panel.innerHTML = head("Seus custos operacionais","Obrigatório: sem custos, o valor da sua hora não existe. Adicione assinaturas, programas, internet, MEI e o resto da operação.") +
          '<div style="margin-top:18px">'+(list || '<p style="color:#a1a1aa;font-size:14px">Nenhum custo ainda.</p>')+'</div>' +
          field("Nome do custo","ob-cost-name","Ex.: Premiere") +
          field("Valor (R$)","ob-cost-value","Ex.: 150") +
          '<label style="display:block;margin:16px 0 7px;font-size:12px;color:#a1a1aa;font-weight:500">Categoria</label>'+
          '<select id="ob-cost-category" style="box-sizing:border-box;width:100%;height:44px;padding:0 13px;border:1px solid #3f3f46;border-radius:8px;background:#09090b;color:#fff;font:inherit"><option>Assinaturas e programas</option><option>Equipamentos</option><option>Internet e telefone</option><option>Impostos e MEI</option><option>Transporte</option><option>Alimentação</option><option>Marketing</option><option>Outros</option></select>'+
          '<label style="display:block;margin:16px 0 7px;font-size:12px;color:#a1a1aa;font-weight:500">Período</label>'+
          '<select id="ob-cost-period" style="box-sizing:border-box;width:100%;height:44px;padding:0 13px;border:1px solid #3f3f46;border-radius:8px;background:#09090b;color:#fff;font:inherit"><option value="month">por mês</option><option value="year">por ano</option></select>'+
          '<div style="margin-top:18px">'+button("ob-add-cost","Adicionar custo")+'</div>' +
          '<p style="font-size:14px">Total mensal: <strong>'+fmt(monthly())+'/mês</strong></p>' +
          foot(true,"Continuar");
        document.getElementById("ob-add-cost").onclick = function(){
          var result = L.addCost(document.getElementById("ob-cost-name").value, money(document.getElementById("ob-cost-value").value), document.getElementById("ob-cost-period").value, document.getElementById("ob-cost-category").value);
          if (!result.ok) return error(result.error);
          render();
        };
        document.getElementById("ob-back").onclick = function(){ step = 1; render(); };
        document.getElementById("ob-next").onclick = function(){
          if (!L.costs().length || !(monthly() > 0)) return error("Adicione pelo menos um custo operacional.");
          step = 3; render();
        };
      } else {
        panel.innerHTML = head("Quanto você quer faturar no mês?","Somando seus custos com o que você quer faturar, e dividindo pelo seu objetivo de valor por hora, sai quantas horas você precisa trabalhar de fato.") +
          field("Quanto quer faturar por mês (R$)","ob-revenue","Ex.: 8000") +
          field("Objetivo de valor da sua hora (R$/h)","ob-goal","Ex.: 100") +
          '<div id="ob-result" style="margin-top:22px;padding:18px;border:1px solid #3f3f46;border-radius:12px;background:#09090b;font-size:14px;line-height:1.7"></div>' +
          foot(true,"Confirmar e começar");
        var revenueEl = document.getElementById("ob-revenue");
        var goalEl = document.getElementById("ob-goal");
        revenueEl.value = L.meta("user","me","revenueGoal") || "";
        goalEl.value = L.meta("user","me","goal") || 100;
        function calc(){
          var revenue = money(revenueEl.value), goal = money(goalEl.value), costs = monthly();
          var total = costs + revenue;
          var hours = goal > 0 ? total / goal : 0;
          document.getElementById("ob-result").innerHTML =
            'Custos operacionais: <strong>'+fmt(costs)+'/mês</strong><br>'+
            'Faturamento desejado: <strong>'+fmt(revenue)+'/mês</strong><br>'+
            'Total que precisa entrar: <strong>'+fmt(total)+'/mês</strong><br>'+
            'Horas que você precisa trabalhar: <strong style="font-size:20px">'+hours.toFixed(1).replace(".",",")+'h/mês</strong><br>'+
            '<span style="color:#a1a1aa">Isso dá '+(hours/4.33).toFixed(1).replace(".",",")+'h por semana, ou '+(hours/22).toFixed(1).replace(".",",")+'h por dia útil (22 dias).</span>';
          return {revenue:revenue,goal:goal,hours:hours};
        }
        revenueEl.oninput = calc; goalEl.oninput = calc; calc();
        document.getElementById("ob-back").onclick = function(){ step = 2; render(); };
        document.getElementById("ob-next").onclick = function(){
          var c = calc();
          if (!(c.revenue > 0)) return error("Coloque quanto você quer faturar no mês.");
          if (!(c.goal > 0)) return error("Coloque seu objetivo de valor por hora.");
          L.setMeta("user","me","revenueGoal",c.revenue);
          L.setMeta("user","me","goal",c.goal);
          L.setMeta("user","me","hoursMonth",Math.round(c.hours));
          L.setMeta("user","me","onboardingDone",true);
          overlay.remove();
          refresh();
          location.reload();
        };
      }
      var first = panel.querySelector("input");
      if (first) first.focus();
    }
    render();
  }


  /* "Você ainda está editando?" (0.3.2.16, desenho e regra do Ruan):
     timer rodando e fora do Premiere por 2 min (mexendo ou não) toca som e
     abre o modal Sim/Não. Sim continua normal e pergunta de novo depois de
     outro período de 2 min fora. Não subtrai o período fora do tempo
     calculado e registra como fora do programa. 1 min sem clicar pausa
     automático igual ao Não. Voltar pro Premiere fecha sem descontar.
     Reunião nunca pergunta nem pausa sozinha. Substitui a regra antiga
     (fora + 2 min sem mouse/teclado). */
  var AWAY_LIMIT_MS = 120000, ASK_TIMEOUT_MS = 60000;
  var idleChecking = false, awaySince = null, askEl = null, askTimeout = null;
  function trAsk(t){ return window.RTI18N ? RTI18N.translateText(t) : t; }
  function closeAsk(){
    if (askTimeout) { clearTimeout(askTimeout); askTimeout = null; }
    if (askEl) { askEl.remove(); askEl = null; }
  }
  function answerNo(){
    var live = L.live(), timer = live.localTimer;
    var start = awaySince, now = Date.now();
    closeAsk(); awaySince = null;
    if (!timer.active || timer.paused || !start) { refresh(); return; }
    if (timer.currentStart && start < timer.currentStart) start = timer.currentStart;
    var project = timer.project;
    L.pauseAt(start);
    L.addIdle(project, start, now);
    refresh();
    rtToast(trAsk("Timer pausado: o tempo fora do Premiere ficou registrado como fora do programa."));
  }
  function answerYes(){
    closeAsk();
    awaySince = Date.now(); // outro período de 2 min fora pergunta de novo
  }
  function openAsk(){
    if (askEl) return;
    if (L.askTone) L.askTone();
    try {
      var win = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow();
      if (win) {
        if (win.unminimize) win.unminimize().catch(function(){});
        if (win.show) win.show().catch(function(){});
        if (win.setFocus) win.setFocus().catch(function(){});
        if (win.requestUserAttention) win.requestUserAttention(1).catch(function(){});
      }
    } catch (e) {}
    askEl = document.createElement("div");
    askEl.id = "rt-still-editing";
    askEl.className = "rt-ask-overlay";
    askEl.setAttribute("role", "alertdialog");
    askEl.setAttribute("aria-label", trAsk("Você ainda está editando?"));
    var card = document.createElement("div"); card.className = "rt-ask-card";
    var q = document.createElement("div"); q.className = "rt-ask-question";
    q.textContent = trAsk("Você ainda está editando?");
    var row = document.createElement("div"); row.className = "rt-ask-actions";
    var yes = document.createElement("button");
    yes.type = "button"; yes.className = "rt-ask-btn rt-ask-yes"; yes.textContent = trAsk("Sim");
    yes.addEventListener("click", answerYes);
    var no = document.createElement("button");
    no.type = "button"; no.className = "rt-ask-btn rt-ask-no"; no.textContent = trAsk("Não");
    no.addEventListener("click", answerNo);
    row.appendChild(yes); row.appendChild(no);
    card.appendChild(q); card.appendChild(row);
    askEl.appendChild(card);
    document.body.appendChild(askEl);
    yes.focus();
    askTimeout = setTimeout(answerNo, ASK_TIMEOUT_MS);
  }
  function checkPremiereIdle() {
    if (idleChecking) return;
    var live = L.live();
    var timer = live.localTimer;
    if (!timer.active || timer.paused || timer.phase !== "work" || timer.activityType === "reuniao") {
      awaySince = null; closeAsk(); return;
    }
    if (!window.__TAURI__ || !window.__TAURI__.core) return;
    idleChecking = true;
    window.__TAURI__.core.invoke("activity_status").then(function(status){
      idleChecking = false;
      var front = String(status.front_app || "");
      var inPremiere = /premiere/i.test(front);
      var now = Date.now();
      if (inPremiere) { awaySince = null; closeAsk(); return; }
      if (!awaySince) awaySince = now;
      if (!askEl && now - awaySince >= AWAY_LIMIT_MS) openAsk();
    }).catch(function(){ idleChecking = false; });
  }
  setInterval(checkPremiereIdle, 5000);
  // Gancho de teste (harness): simula a saída do Premiere sem esperar 2 min.
  window.__rtStillEditing = {
    check: checkPremiereIdle,
    setAwaySince: function(ts){ awaySince = ts; },
    awaySince: function(){ return awaySince; },
    isOpen: function(){ return !!askEl; }
  };

  function greeting() {
    var el = document.getElementById("rt-greeting");
    if (!el) return;
    var name = L.meta("user", "me", "userName");
    var hour = new Date().getHours();
    var text = window.RTI18N ? RTI18N.t(hour < 12 ? "greetingMorning" : hour < 17 ? "greetingAfternoon" : "greetingEvening") : (hour < 12 ? "Bom dia" : hour < 17 ? "Boa tarde" : "Boa noite");
    el.textContent = name ? text + ", " + name : text;
    el.style.textTransform = "none";
    el.style.letterSpacing = "0";
    el.style.fontSize = "14px";
    el.style.color = "var(--foreground)";
  }
  greeting();
  setInterval(greeting, 60000);

  /* Idioma completo: ver i18n.js (chaves p/ textos gerados + dicionário completo). */
  if (window.RTI18N) RTI18N.translatePage();

  function applyTheme() {
    var theme = L.meta("user", "me", "theme") || "dark";
    var light = theme === "light" || (theme === "auto" && window.matchMedia("(prefers-color-scheme: light)").matches);
    document.body.classList.toggle("light", light);
  }
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", applyTheme);
  applyTheme();

  function quoteCalc() {
    var svcEl = document.getElementById("rt-quote-service");
    if (!svcEl || !window.__rtQuote) return null;
    if (!window.__rtQuote.services().length) return null;
    var sv = window.__rtQuote.services()[Number(svcEl.value) || 0];
    var qty = Math.max(1, Number(document.getElementById("rt-quote-qty").value) || 1);
    var urgency = Number(document.getElementById("rt-quote-urgency").value) || 0;
    var extras = Number(String(document.getElementById("rt-quote-extras").value).replace(",", ".")) || 0;
    var discount = Number(document.getElementById("rt-quote-discount").value) || 0;
    var hours = (Number(sv.hours)||0) * qty;
    var addons = (document.getElementById("rt-quote-revision") && document.getElementById("rt-quote-revision").checked ? 20 : 0) + (document.getElementById("rt-quote-raw") && document.getElementById("rt-quote-raw").checked ? 40 : 0);
    var total = (((Number(sv.hours)||0)*(Number(sv.base)||0)) * qty * (1 + (urgency+addons)/100) + extras) * (1 - discount/100);
    var perHour = hours > 0 ? (total - extras) / hours : 0;
    var lv = window.__rtQuote.levels();
    var diagKey = !lv ? "" : perHour >= lv.ideal ? "quoteDiagIdeal" : perHour >= lv.saudavel ? "quoteDiagHealthy" : perHour >= lv.piso ? "quoteDiagFloor" : "quoteDiagBelow";
    var diag = diagKey && window.RTI18N ? RTI18N.t(diagKey) : diagKey;
    var el = document.getElementById("rt-quote-result");
    if (el) el.textContent = window.RTI18N ? RTI18N.t("quoteTotal",{total:M.fmtMoney(total),hours:hours,perHour:M.fmtMoney(perHour),diag:diag,deposit:M.fmtMoney(total/2)}) : "Total " + M.fmtMoney(total);
    return { total: total, hours: hours, perHour: perHour, service: sv.name, serviceId: sv.id };
  }
  document.addEventListener("input", function(e){ if (e.target && e.target.id && e.target.id.indexOf("rt-quote-") === 0) quoteCalc(); });
  document.addEventListener("input", function(e){
    if (!e.target || (e.target.id !== "rt-newsvc-hours" && e.target.id !== "rt-newsvc-base")) return;
    var out = document.getElementById("rt-newsvc-calc");
    if (!out) return;
    var h = parseNum(document.getElementById("rt-newsvc-hours").value);
    var b = parseNum(document.getElementById("rt-newsvc-base").value);
    out.textContent = h > 0 && b > 0 ? M.fmtMoney(h*b) : "horas × base";
  });
  document.addEventListener("change", function(e){ if (e.target && e.target.id === "rt-quote-service") quoteCalc(); });

  function parseNum(v){ return Number(String(v||"").replace(/\./g,"").replace(",",".")) || 0; }
  document.addEventListener("change", function(e){
    var el = e.target;
    if (!el.getAttribute || !el.getAttribute("data-svc-field")) return;
    var id = el.getAttribute("data-svc-id"), field = el.getAttribute("data-svc-field");
    var list = window.__rtQuote.services().map(function(sv){ return Object.assign({}, sv); });
    var sv = list.filter(function(x){ return x.id === id; })[0];
    if (!sv) return;
    if (field === "hours" || field === "base") sv[field] = parseNum(el.value);
    else sv[field] = el.value.trim();
    list.forEach(function(x){ delete x.price; });
    window.__rtQuote.setServices(list); L.setMeta("user","me","services",JSON.stringify(list));
    var cell = document.querySelector('[data-svc-calc="' + id + '"]');
    if (cell) cell.textContent = M.fmtMoney((Number(sv.hours)||0)*(Number(sv.base)||0));
  });
  document.addEventListener("input", function(e){
    var el = e.target;
    if (!el.getAttribute || !el.getAttribute("data-plan-qty") || !window.__rtPlans) return;
    var card = el.closest("[data-plan-card]");
    var planId = el.getAttribute("data-plan-id");
    var qtys = {};
    document.querySelectorAll("[data-plan-qty]").forEach(function(inp){
      var pid = inp.getAttribute("data-plan-id");
      qtys[pid] = qtys[pid] || {};
      qtys[pid][inp.getAttribute("data-plan-qty")] = Math.max(0, parseNum(inp.value));
    });
    L.setMeta("user","me","planQty",JSON.stringify(qtys));
    var pl = window.__rtPlans.plans.filter(function(x){ return x.id === planId; })[0];
    if (!pl || !card) return;
    var c = window.__rtPlans.calc(pl, qtys[planId], window.__rtPlans.refs());
    var set = function(k,v){ var n=card.querySelector('[data-plan-out="'+k+'"]'); if(n) n.textContent=v; };
    set("avulso", M.fmtMoney(c.avulso));
    set("discount", c.discount.toFixed(1).replace(".",",")+"%");
    set("mensal", M.fmtMoney(c.mensal));
    set("hours", String(Math.round(c.hours*100)/100).replace(".",","));
    set("perHour", M.fmtMoney(c.perHour));
  });

  document.addEventListener("change", function(e){
    var c = e.target;
    if (!c.getAttribute || !c.getAttribute("data-sel-check")) return;
    var ln = c.getAttribute("data-sel-check");
    var n = document.querySelectorAll('[data-sel-check="' + ln + '"]:checked').length;
    var btn = document.querySelector('[data-rt-action="select-delete"][data-list="' + ln + '"]');
    if (btn) btn.textContent = "Excluir selecionados (" + n + ")";
  });

  function syncFixedPaymentFields(prefix) {
    var sel = document.getElementById(prefix + "-payment-type");
    if (!sel) return;
    var t = sel.value || "dinheiro";
    document.querySelectorAll('[data-fc-cash-field="' + prefix + '"]').forEach(function(f){
      f.style.display = t === "permuta" ? "none" : "";
    });
    document.querySelectorAll('[data-fc-barter-field="' + prefix + '"]').forEach(function(f){
      f.style.display = t === "dinheiro" ? "none" : "";
    });
  }
  document.addEventListener("change", function(e){
    var el = e.target;
    if (el.getAttribute && el.getAttribute("data-fc-payment-type")) {
      syncFixedPaymentFields(el.getAttribute("data-fc-payment-type"));
      return;
    }
    if (el.getAttribute && el.getAttribute("data-fc-month") && el.value) {
      location.hash = "#/cliente-fixo/" + encodeURIComponent(el.getAttribute("data-fc-month")) + "?month=" + el.value;
      return;
    }
    if (!el.getAttribute || !el.getAttribute("data-fc-plan") || !el.value || !window.__rtPlans) return;
    var prefix = el.getAttribute("data-fc-plan");
    var pl = window.__rtPlans.plans.filter(function(x){ return x.id === el.value; })[0];
    if (!pl) return;
    var q = window.__rtPlans.qty()[pl.id];
    var c = window.__rtPlans.calc(pl, q, window.__rtPlans.refs());
    var scopeBox = document.getElementById(prefix + "-scope");
    if (scopeBox) {
      var rows = scopeBox.querySelectorAll(".rt-fc-scope-row");
      var wanted = [["Vídeos", q.videos], ["Artes", q.artes]];
      wanted.forEach(function(w, i){
        if (!rows[i]) {
          var div = document.createElement("div");
          div.innerHTML = scopeRowMarkup();
          scopeBox.appendChild(div.firstChild);
          rows = scopeBox.querySelectorAll(".rt-fc-scope-row");
        }
        var nameIn = rows[i].querySelector(".rt-fc-scope-name");
        var qtyIn = rows[i].querySelector(".rt-fc-scope-qty");
        if (nameIn && !nameIn.value) nameIn.value = w[0];
        if (qtyIn) qtyIn.value = w[1];
      });
    }
    var monthlyIn = document.getElementById(prefix + "-monthly");
    if (monthlyIn && !monthlyIn.value) monthlyIn.value = String(Math.round(c.mensal)).replace(".", ",");
  });

  document.addEventListener("click", function(e){
    var row = e.target.closest ? e.target.closest("[data-rt-row-open]") : null;
    if (!row) return;
    if (e.target.closest("button,input,select,textarea,a,label")) return;
    location.hash = "#/projeto/" + encodeURIComponent(row.getAttribute("data-rt-row-open"));
  });
  document.addEventListener("change", function(e){
    var sel = e.target;
    if (!sel.getAttribute || !sel.getAttribute("data-pipeline")) return;
    L.setMeta("project", sel.getAttribute("data-pipeline"), "pipeline", sel.value);
  });

  new MutationObserver(function(){
    document.querySelectorAll("[data-fc-payment-type]").forEach(function(sel){
      syncFixedPaymentFields(sel.getAttribute("data-fc-payment-type"));
    });
  }).observe(document.getElementById("view"), { childList: true, subtree: true });
  refresh();
  onboarding();
  maybeOpenDayPlan();
  fillDayPlanSummary();
  setInterval(fillDayPlanSummary, 1000);
  setInterval(refresh, 1000);
})();
