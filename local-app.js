(function(){
  "use strict";

  var M = window.TTModel, L = window.TTLocal;
  var project = document.getElementById("rt-project");
  var destinationEl = document.getElementById("rt-destination");
  var stage = document.getElementById("rt-stage");
  var ACTIVITY_LABEL = { criacao: "Criação", ajuste: "Ajuste", reuniao: "Reunião" };
  var startBtn = document.getElementById("rt-start");
  var stopBtn = document.getElementById("rt-stop");
  var newBtn = document.getElementById("rt-new");
  var renameBtn = document.getElementById("rt-rename");
  var completeBtn = document.getElementById("rt-complete");
  var phaseEl = document.getElementById("rt-phase");
  var clockEl = document.getElementById("rt-clock");
  var liveText = document.getElementById("live-text");

  // 0.3.2.1: seletores próprios da barra do topo. O <select> nativo fica
  // escondido só como estado; quem aparece é botão+menu no visual do app,
  // sem o menu nativo do sistema (Back/Reload).
  function rtDropdown(sel) {
    if (!sel || sel.dataset.rtDd) return;
    sel.dataset.rtDd = "1";
    sel.classList.add("rt-dd-native");
    sel.setAttribute("aria-hidden", "true");
    sel.tabIndex = -1;
    var wrap = document.createElement("span");
    wrap.className = "rt-dd";
    wrap.dataset.for = sel.id;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rt-dd-btn";
    btn.id = sel.id + "-dd";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", sel.getAttribute("aria-label") || "Selecionar");
    var label = document.createElement("span");
    label.className = "rt-dd-label";
    var caret = document.createElement("span");
    caret.className = "rt-dd-caret"; caret.textContent = "▾";
    btn.appendChild(label); btn.appendChild(caret);
    var menu = document.createElement("div");
    menu.className = "rt-dd-menu"; menu.setAttribute("role", "listbox"); menu.hidden = true;
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(btn); wrap.appendChild(menu); wrap.appendChild(sel);
    function sync() {
      var opt = sel.options[sel.selectedIndex];
      label.textContent = opt ? opt.textContent : "";
      btn.title = label.textContent;
      btn.disabled = sel.disabled;
    }
    function close() { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    function open() {
      document.querySelectorAll(".rt-dd-menu").forEach(function(m){ m.hidden = true; });
      menu.innerHTML = "";
      Array.prototype.forEach.call(sel.options, function(o){
        var item = document.createElement("button");
        item.type = "button"; item.className = "rt-dd-item" + (o.value === sel.value ? " is-on" : "");
        item.textContent = o.textContent; item.dataset.value = o.value;
        item.setAttribute("role", "option");
        item.addEventListener("click", function(){
          close();
          if (sel.value !== o.value) {
            sel.value = o.value;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
          }
          sync();
        });
        menu.appendChild(item);
      });
      menu.hidden = false; btn.setAttribute("aria-expanded", "true");
    }
    btn.addEventListener("click", function(e){
      e.stopPropagation();
      if (btn.disabled) return;
      if (menu.hidden) open(); else close();
    });
    document.addEventListener("click", function(e){ if (!wrap.contains(e.target)) close(); });
    document.addEventListener("keydown", function(e){ if (e.key === "Escape") close(); });
    new MutationObserver(sync).observe(sel, { childList: true, attributes: true, attributeFilter: ["disabled"] });
    sel.addEventListener("change", sync);
    setInterval(sync, 600);
    sync();
  }
  rtDropdown(destinationEl); rtDropdown(project); rtDropdown(stage);
  // Sem menu nativo do webview (Back/Reload) ao clicar com botão direito.
  document.addEventListener("contextmenu", function(e){ e.preventDefault(); });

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
      o.textContent = s.label;
      stage.appendChild(o);
    });
    stage.setAttribute("aria-label", isClient ? "Tipo de atividade" : "Etapa");
    if (keep && Array.prototype.some.call(stage.options, function(o){ return o.value === keep; })) stage.value = keep;
    else stage.value = isClient ? "criacao" : "montagem";
  }
  setStageOptions(false);
  function destination() { return destinationEl ? destinationEl.value : "project"; }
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
          return { value: ev.id, label: (ev.scopeItemName || "Entrega") + " · " + new Date(ev.at).toLocaleDateString("pt-BR") + " · " + ds.label };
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
        input.maxLength = 100;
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

  function addProject(onCreated) {
    var existingModal = document.getElementById("rt-project-modal");
    if (existingModal) existingModal.remove();
    var previousValue = project.value;

    var overlay = document.createElement("div");
    overlay.id = "rt-project-modal";

    overlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:99999",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "padding:24px",
      "background:rgba(0,0,0,.72)",
      "backdrop-filter:blur(6px)"
    ].join(";");

    var panel = document.createElement("div");
    panel.style.cssText = [
      "width:100%",
      "max-width:400px",
      "padding:28px",
      "border:1px solid #333",
      "border-radius:16px",
      "background:#18181b",
      "color:#fff",
      "box-shadow:0 24px 80px rgba(0,0,0,.5)",
      "font-family:inherit"
    ].join(";");

    var title = document.createElement("h2");
    title.textContent = "Novo projeto";
    title.style.cssText = "margin:0 0 8px;font-size:20px;font-weight:600";

    var description = document.createElement("p");
    description.textContent = "Nome do projeto e quanto você cobrou. Com o tempo editado, o app mostra se valeu a pena.";
    description.style.cssText = "margin:0 0 22px;color:#a1a1aa;font-size:13px";

    var form = document.createElement("form");

    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Nome do projeto";
    input.required = true;
    input.maxLength = 100;
    input.style.cssText = [
      "box-sizing:border-box",
      "width:100%",
      "height:44px",
      "padding:0 13px",
      "border:1px solid #3f3f46",
      "border-radius:8px",
      "outline:none",
      "background:#09090b",
      "color:#fff",
      "font:inherit",
      "font-size:14px"
    ].join(";");

      var nameLabel = document.createElement("label");
    nameLabel.textContent = "Nome do projeto";
    nameLabel.style.cssText = "display:block;margin:0 0 7px;font-size:12px;color:#a1a1aa;font-weight:500";

    var chargedLabel = document.createElement("label");
    chargedLabel.textContent = "Quanto você cobrou (R$)";
    chargedLabel.style.cssText = "display:block;margin:16px 0 7px;font-size:12px;color:#a1a1aa;font-weight:500";

    var chargedInput = document.createElement("input");
    chargedInput.type = "text";
    chargedInput.inputMode = "decimal";
    chargedInput.placeholder = "Ex.: 1500";
    chargedInput.style.cssText = input.style.cssText;

    var clientLabel = document.createElement("label");
    clientLabel.textContent = "Cliente fixo (opcional)";
    clientLabel.style.cssText = "display:block;margin:16px 0 7px;font-size:12px;color:#a1a1aa;font-weight:500";
    var clientSelect = document.createElement("select");
    clientSelect.id = "rt-new-project-client";
    clientSelect.style.cssText = input.style.cssText;
    var noneOpt = document.createElement("option");
    noneOpt.value = ""; noneOpt.textContent = "Projeto avulso (sem cliente fixo)";
    clientSelect.appendChild(noneOpt);
    L.fixedClients().filter(function(c){ return c.status !== "encerrado"; }).forEach(function(c){
      var o = document.createElement("option");
      o.value = c.id; o.textContent = "Cliente fixo: " + c.name;
      clientSelect.appendChild(o);
    });
    var typeLabel = document.createElement("label");
    typeLabel.textContent = "Tipo de atividade no cliente fixo";
    typeLabel.style.cssText = clientLabel.style.cssText;
    var typeSelect = document.createElement("select");
    typeSelect.id = "rt-new-project-type";
    typeSelect.style.cssText = input.style.cssText;
    Object.keys(ACTIVITY_LABEL).forEach(function(k){
      var o = document.createElement("option");
      o.value = k; o.textContent = ACTIVITY_LABEL[k];
      typeSelect.appendChild(o);
    });
    function syncClientFields() {
      var has = Boolean(clientSelect.value);
      typeLabel.style.display = has ? "block" : "none";
      typeSelect.style.display = has ? "block" : "none";
      chargedLabel.textContent = has ? "Quanto você cobrou (R$) — opcional, o mensal já cobre" : "Quanto você cobrou (R$)";
    }
    clientSelect.addEventListener("change", syncClientFields);
    syncClientFields();

    var buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;justify-content:flex-end;gap:10px;margin-top:22px";

    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    cancel.style.cssText = "height:38px;padding:0 15px;border:1px solid #3f3f46;border-radius:8px;background:transparent;color:#ddd;cursor:pointer";

    var save = document.createElement("button");
    save.type = "submit";
    save.textContent = "Criar projeto";
    save.style.cssText = "height:38px;padding:0 16px;border:0;border-radius:8px;background:#FB3640;color:white;font-weight:600;cursor:pointer";

    function closeModal() {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      if (project.value === "__new") {
        if (previousValue && previousValue !== "__new") {
          project.value = previousValue;
        } else {
          var first = Array.prototype.find.call(project.options, function(o){
            return o.value !== "__new";
          });
          project.value = first ? first.value : "";
        }
        refresh();
      }
    }

    function onKeyDown(e) {
      if (e.key === "Escape") closeModal();
    }

    cancel.addEventListener("click", closeModal);

    overlay.addEventListener("click", function(e){
      if (e.target === overlay) closeModal();
    });

    form.addEventListener("submit", function(e){
      e.preventDefault();

      var name = input.value.trim();
      if (!name) {
        input.focus();
        return;
      }

      var charged = Number(String(chargedInput.value || "").replace(/\./g, "").replace(",", "."));
      var p = L.createProject(name, charged, { clientKey: clientSelect.value || null, activityType: typeSelect.value });
      if (!p) return;

      if (destination() === "project") {
        var option = document.createElement("option");
        option.value = p.key;
        option.textContent = p.name;
        var newOption = project.querySelector('option[value="__new"]');
        if (newOption) project.insertBefore(option, newOption); else project.appendChild(option);
        project.value = p.key;
      }

      closeModal();

      if (L.live().localTimer.active) {
        rtAlert('Projeto "' + p.name + '" criado e salvo. Ele fica disponível para selecionar quando o timer atual encerrar.');
      }

      if (typeof onCreated === "function") {
        onCreated(p);
      }

      refresh();
      // Recarrega os dados da tela para o valor cobrado já aparecer em Projetos.
      setTimeout(function(){ location.reload(); }, 50);
    });

    buttons.appendChild(cancel);
    buttons.appendChild(save);
    form.appendChild(nameLabel);
    form.appendChild(input);
    form.appendChild(chargedLabel);
    form.appendChild(chargedInput);
    form.appendChild(clientLabel);
    form.appendChild(clientSelect);
    form.appendChild(typeLabel);
    form.appendChild(typeSelect);
    form.appendChild(buttons);
    panel.appendChild(title);
    panel.appendChild(description);
    panel.appendChild(form);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    document.addEventListener("keydown", onKeyDown);
    input.focus();
  }

  var optionsSig = null;
  function refresh() {
    if (document.getElementById("rt-project-modal")) return;
    var live = L.live();
    var timer = live.localTimer;
    var mode = timer.active && timer.project && String(timer.project.key).indexOf("client:") === 0
      ? "client" : destination();
    if (destinationEl) {
      if (destinationEl.value !== mode) destinationEl.value = mode;
      destinationEl.disabled = timer.active;
    }
    var keep = project.value;
    var ps = L.projects();
    var clients = L.fixedClients().filter(function(c){ return c.status !== "encerrado"; });
    var sig = mode + "|" + (timer.active ? timer.project.key : "") + "|" +
      (mode === "client"
        ? clients.map(function(c){ return c.id + ":" + c.name + ":" + c.status; }).join(",")
        : ps.map(function(p){ return p.key + ":" + p.name + ":" + (p.status || "") + ":" + (p.clientKey || ""); }).join(","));
    if (sig !== optionsSig) {
      optionsSig = sig;
      project.innerHTML = "";
      if (mode === "client") {
        if (!clients.length) {
          var empty = document.createElement("option");
          empty.value = ""; empty.textContent = "Nenhum cliente fixo";
          project.appendChild(empty);
        }
        clients.forEach(function(c){
          var o = document.createElement("option");
          o.value = "client:" + c.id;
          o.textContent = c.name + (c.status === "pausado" ? " · pausado" : "");
          project.appendChild(o);
        });
      } else {
        if (!ps.length) {
          var emptyP = document.createElement("option");
          emptyP.value = ""; emptyP.textContent = "Escolha projeto";
          project.appendChild(emptyP);
        }
        ps.forEach(function(p){
          var o = document.createElement("option");
          o.value = p.key;
          o.textContent = p.name + (p.status === "completed" ? " · concluído" : "");
          project.appendChild(o);
        });
        var add = document.createElement("option");
        add.value = "__new";
        add.textContent = "＋ Novo projeto…";
        project.appendChild(add);
      }
      if (timer.active && timer.project &&
          !Array.prototype.some.call(project.options, function(o){ return o.value === timer.project.key; })) {
        var cur = document.createElement("option");
        cur.value = timer.project.key;
        cur.textContent = timer.project.name;
        project.insertBefore(cur, project.firstChild);
      }
      if (keep && Array.prototype.some.call(project.options, function(o){ return o.value === keep; })) {
        project.value = keep;
      }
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
    project.disabled = timer.active;
    stage.disabled = false;
    var selectedCompleted = selectedProject && selectedProject.status === "completed";
    startBtn.disabled = timer.active || !!selectedCompleted;
    startBtn.textContent = timer.active
      ? "Timer ativo"
      : selectedCompleted ? "Projeto concluído" : "Iniciar";
    document.getElementById("live-pause").hidden = !timer.active;
    document.getElementById("live-pause").textContent =
      timer.paused ? "Continuar" : "Pausar";
    stopBtn.hidden = !timer.active;
    renameBtn.disabled = mode === "client" ? !project.value : !selectedProject;
    completeBtn.disabled = mode === "client" || !selectedProject ||
      selectedCompleted ||
      (timer.active && timer.project &&
       timer.project.key === selectedProject.key);
    var mins = Math.max(0, Math.ceil(timer.remainingMs / 1000));
    clockEl.textContent = timer.activityType === "reuniao" && mins >= 3600
      ? M.fmtClock(mins) : M.fmtClock(mins).slice(3);
    phaseEl.textContent = !timer.active
      ? "Pronto"
      : timer.paused
        ? "Pausado"
        : timer.activityType === "reuniao"
          ? "Reunião"
          : timer.phase === "break"
            ? "Pausa"
            : timer.activityType ? ACTIVITY_LABEL[timer.activityType] : "Trabalho";
    phaseEl.className =
      "rt-phase" + (timer.phase === "break" && !timer.paused ? " is-break" : "");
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
      todayEl.textContent = M.fmtHM(secs) + " editando de " + daily + "h planejadas (" + pct + "%)" + (idleSecs>60 ? " · " + M.fmtHM(idleSecs) + " parado" : "");
    }
    if (timer.active) {
      var meetingLong = timer.activityType === "reuniao" && !timer.paused &&
        timer.createdAt && Date.now() - timer.createdAt > 2 * 3600000;
      liveText.textContent =
        (timer.phase === "break" && timer.activityType !== "reuniao"
          ? "Pausa · "
          : timer.paused
            ? "Pausado · "
            : timer.activityType
              ? ACTIVITY_LABEL[timer.activityType] + " · "
              : "Trabalhando · ") + timer.project.name +
        (meetingLong ? " · ainda em reunião?" : "");
    } else if (live.status === "noproject") {
      liveText.textContent = "Timer parado";
    }
  }

  startBtn.addEventListener("click", function(){
    if (destination() === "client") {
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
    if (destination() === "client") { location.hash = "#/clientes-fixos"; return; }
    addProject();
  });

  renameBtn.addEventListener("click", function(){
    if (destination() === "client") {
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

  stopBtn.addEventListener("click", function(){
    var timer = L.live().localTimer;
    var what = timer.clientKey ? "deste cliente fixo" : "deste projeto";
    rtConfirm(
      "Encerrar o timer " + what + "? O tempo de trabalho até agora será salvo.",
      "Encerrar"
    ).then(function(confirmed){
      if (!confirmed) return;
      var result = L.stop();
      refresh();
      if (result && result.stopped) askAfterStop(result.stopped);
    });
  });

  stage.addEventListener("change", function(){
    L.changeStage(stage.value);
    refresh();
  });

  project.addEventListener("change", function(){
    if (project.value === "__new") {
      addProject();
    } else {
      refresh();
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
      var cards = view.querySelectorAll(".card");
      var target = cards[cards.length - 1];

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
    var monthly = fcNum(prefix + "-monthly");
    if (!(monthly >= 0)) return { error: "Informe o valor mensal do contrato." };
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
      monthlyValue: Math.round(monthly * 100) / 100,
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
  function handleFixedAction(action, el) {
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
      var prefix = el.getAttribute("data-prefix");
      var existing = action === "fixed-save"
        ? L.fixedClients().find(function(c){ return c.id === el.getAttribute("data-id"); }) : null;
      var read = readFixedForm(prefix, existing);
      if (read.error) { rtAlert(read.error); return; }
      var list = L.fixedClients().slice();
      if (existing) {
        list = list.map(function(c){ return c.id === existing.id ? read.client : c; });
      } else {
        list.push(read.client);
      }
      L.saveFixedClients(list);
      if (window.__rtEdit) window.__rtEdit.set(null);
      optionsSig = null;
      setTimeout(function(){ location.reload(); }, 50);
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
    if (action === "open-project") {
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
      var value = Number(String(valueEl.value || "").replace(/\./g, "").replace(",", "."));
      var result2 = L.addCost(nameEl.value, value, periodEl.value, categoryEl ? categoryEl.value : "Outros");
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
      L.setMeta("user", "me", "language", action.slice(5));
      location.reload();
    } else if (action === "quote-create") {
      var q = quoteCalc();
      var nameEl = document.getElementById("rt-quote-name");
      var name = nameEl && nameEl.value.trim() ? nameEl.value.trim() : (q ? q.service : "Projeto");
      if (q && q.total > 0) { L.createProject(name, Math.round(q.total*100)/100); location.hash = "#/projetos"; setTimeout(function(){ location.reload(); }, 50); }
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
    } else if (action === "toggle-paid") {
      var pk = el.getAttribute("data-key");
      var cur = L.meta("project", pk, "paid");
      L.setMeta("project", pk, "paid", cur ? "" : "1");
      setTimeout(function(){ location.reload(); }, 50);
    } else if (action === "quote-pdf") {
      var q2 = quoteCalc();
      var nameEl2 = document.getElementById("rt-quote-name");
      var client = nameEl2 && nameEl2.value.trim() ? nameEl2.value.trim() : "Cliente";
      var w = window.open("", "_blank");
      if (w && q2) {
        var vista = q2.total * 0.9, half = q2.total / 2;
        var css = "body{font-family:Arial,Helvetica,sans-serif;background:#f4f4f2;color:#141414;margin:0}.page{width:794px;min-height:1123px;margin:0 auto;padding:70px 80px;box-sizing:border-box;background:#fafafa;page-break-after:always}h1{font-size:34px;letter-spacing:1px;margin:0}.sub{letter-spacing:4px;font-size:13px;font-weight:bold;margin:8px 0 50px}h2{letter-spacing:3px;font-size:16px;margin:36px 0 14px}p,li{font-size:16px;line-height:1.55;color:#333}.quote{text-align:center;font-style:italic;letter-spacing:2px;margin:44px 30px}.invest{text-align:center;font-size:20px;margin:30px 0}.foot{margin-top:70px;font-size:12px;letter-spacing:2px;color:#777}.center{text-align:center}.logo{font-size:64px;font-weight:bold;text-align:center;margin-top:60px}";
        var page1 = "<div class=page><h1>DELMUT AUDIOVISUAL</h1><div class=sub>PROPOSTA - " + client.toUpperCase() + "</div>" +
          "<h2>APRESENTAÇÃO</h2><p>Não acreditamos em vídeos ou coberturas mecânicas, nossa missão é capturar a atmosfera real, a energia e a emoção autêntica do seu evento. Priorizamos a narrativa, a estética cinematográfica e a espontaneidade, trazendo um olhar documental moderno e atemporal.</p>" +
          "<p class=quote>\"EVENTOS NÃO SÃO APENAS MOMENTOS CRONOLÓGICOS, SÃO CELEBRAÇÕES VIVAS DA HISTÓRIA DE PESSOAS E MARCAS.\"</p>" +
          "<h2>ESCOPO</h2><ul><li>" + q2.service + "</li><li>Horas estimadas de trabalho: " + q2.hours + "h</li></ul>" +
          "<p class=invest>INVESTIMENTO: <strong>" + M.fmtMoney(q2.total) + "</strong></p>" +
          "<h2>FORMA DE PAGAMENTO</h2><ul><li>À vista, com 10% de desconto: " + M.fmtMoney(vista) + ".</li><li>Parcelado: 50% (" + M.fmtMoney(half) + ") na assinatura do contrato e 50% (" + M.fmtMoney(half) + ") até um dia antes do evento.</li></ul>" +
          "<div class=foot>VALIDADE DA PROPOSTA: 7 DIAS<br>ORÇAMENTO // DELMUT AUDIOVISUAL</div></div>";
        var page2 = "<div class=page><h1>DELMUT AUDIOVISUAL</h1><div class=sub>PROPOSTA - " + client.toUpperCase() + "</div>" +
          "<h2>PERGUNTAS FREQUENTES (FAQ)</h2>" +
          "<p><strong>COMO FUNCIONA O PAGAMENTO E CONDIÇÕES?</strong><br>O pagamento pode ser feito à vista, com 10% de desconto, ou dividido em duas partes: 50% no momento da assinatura do contrato, para a reserva da data e da equipe, e os 50% restantes até um dia antes do evento. Os pagamentos podem ser feitos via PIX.</p>" +
          "<p><strong>ENTREGA DOS MATERIAIS</strong><br>A entrega é feita em até 3 dias úteis via Google Drive, com visualização e download liberados. O material bruto fica em backup por 30 dias.</p>" +
          "<p><strong>QUAL A POLÍTICA DE CANCELAMENTO OU ADIAMENTO?</strong><br>O sinal de 50% tem como objetivo a reserva de data e de equipe exclusivamente para o seu evento. Em caso de cancelamento por parte do cliente, o valor do sinal não é reembolsável. Em caso de adiamento, o valor poderá ser aproveitado para uma nova data, mediante disponibilidade de agenda.</p>" +
          "<p><strong>IMPREVISTOS TÉCNICOS</strong><br>Em caso de mudança de data, horário ou local, o cliente deve avisar a Delmut o quanto antes, e as partes combinam um ajuste. Em caso de imprevisto de força maior com um dos profissionais, a Delmut fará o possível para garantir a cobertura com um profissional substituto ou combinar uma nova data.</p>" +
          "<p><strong>AUTORIZAÇÃO DE USO DE IMAGEM</strong><br>O cliente é responsável por obter, junto aos participantes e aos responsáveis legais dos menores de 18 anos, a autorização de uso de imagem para captação e divulgação do material.</p>" +
          "<div class=logo>D</div><p class=center><strong>DELMUT AUDIOVISUAL</strong><br>ruandelmutaudiovisual@gmail.com | @ruandelmut</p></div>";
        w.document.write("<html><head><title>Proposta - " + client + "</title><style>" + css + "</style></head><body>" + page1 + page2 + "</body></html>");
        w.document.close(); w.focus(); w.print();
      }
    } else if (action === "fixed-add" || action === "fixed-save" || action === "fixed-delete" ||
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
        var rC = L.updateCost(ed.id, nameV, money2("rt-edit-value"),
          (document.getElementById("rt-edit-period") || {}).value,
          (document.getElementById("rt-edit-category") || {}).value);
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
    }
  }, true);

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
    function fmt(v){ return v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}); }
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
        panel.innerHTML = head("Quanto você quer faturar no mês?","Somando seus custos com o que você quer faturar, e dividindo pela sua meta de valor por hora, sai quantas horas você precisa trabalhar de fato.") +
          field("Quanto quer faturar por mês (R$)","ob-revenue","Ex.: 8000") +
          field("Meta de valor da sua hora (R$/h)","ob-goal","Ex.: 100") +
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
          if (!(c.goal > 0)) return error("Coloque sua meta de valor por hora.");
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


  // Premiere + inatividade: fora do Premiere e sem mouse/teclado por 2 min
  // pausa o timer retroativamente e registra o tempo parado no projeto.
  var idleChecking = false;
  function checkPremiereIdle() {
    if (idleChecking) return;
    var live = L.live();
    var timer = live.localTimer;
    if (!timer.active || timer.paused || timer.phase !== "work") return;
    if (timer.activityType === "reuniao") return; // reunião nunca pausa sozinha nem gera tempo parado
    if (!window.__TAURI__ || !window.__TAURI__.core) return;
    idleChecking = true;
    window.__TAURI__.core.invoke("activity_status").then(function(status){
      idleChecking = false;
      var front = String(status.front_app || "");
      var idleSeconds = Number(status.idle_seconds || 0);
      var inPremiere = /premiere/i.test(front);
      if (!inPremiere && idleSeconds >= 120) {
        var now = Date.now();
        var idleStart = now - idleSeconds * 1000;
        var project = timer.project;
        L.pauseAt(idleStart);
        L.addIdle(project, idleStart, now);
        refresh();
        rtAlert("Timer pausado automaticamente: você ficou " + Math.round(idleSeconds / 60) + " min fora do Premiere sem atividade. Esse tempo parado ficou registrado.");
      }
    }).catch(function(){ idleChecking = false; });
  }
  setInterval(checkPremiereIdle, 10000);

  function greeting() {
    var el = document.getElementById("rt-greeting");
    if (!el) return;
    var name = L.meta("user", "me", "userName");
    var hour = new Date().getHours();
    var text = hour < 12 ? "Bom dia" : hour < 17 ? "Boa tarde" : hour < 24 ? "Boa noite" : "Bom dia";
    el.textContent = name ? text + ", " + name : text;
    el.style.textTransform = "none";
    el.style.letterSpacing = "0";
    el.style.fontSize = "14px";
    el.style.color = "var(--foreground)";
  }
  greeting();
  setInterval(greeting, 60000);

  /* Idioma: traduz os textos da interface por dicionário, sem mexer nos dados. */
  var I18N = {
    en: {
      "Visão geral":"Overview","Projetos":"Projects","Custos":"Costs","Dia a dia":"Day by day","Configurações":"Settings","Clientes fixos":"Fixed clients","Cliente fixo":"Fixed client","Criação":"Creation","Ajuste":"Adjustment","Reunião":"Meeting",
      "Iniciar":"Start","Timer ativo":"Timer running","Projeto concluído":"Project completed","Encerrar":"Stop",
      "Pausar":"Pause","Continuar":"Resume","Pronto":"Ready","Pausado":"Paused","Pausa":"Break","Trabalho":"Work",
      "Timer parado":"Timer stopped","Novo projeto":"New project","Nome do projeto":"Project name",
      "Quanto você cobrou (R$)":"How much you charged (R$)","Cancelar":"Cancel","Criar projeto":"Create project",
      "Renomear":"Rename","Concluir":"Complete","Aparência":"Appearance","Tema":"Theme","Claro":"Light","Escuro":"Dark",
      "Automático":"Automatic","Idioma":"Language","Português":"Portuguese","Seus dados":"Your data",
      "Bom dia":"Good morning","Boa tarde":"Good afternoon","Boa noite":"Good evening",
      "Tempo total":"Total time","Registros":"Records","Abrir":"Open","Excluir":"Delete","Sua hora":"Your hourly rate",
      "Quanto você cobrou":"How much you charged","Valores":"Rates","Valor da sua hora":"Your hourly rate",
      "Meta de valor da hora":"Hourly rate goal","Horas trabalhadas por mês":"Hours worked per month",
      "Custos operacionais":"Operating costs","Adicionar custo":"Add cost","Categoria":"Category","Período":"Period",
      "Mensal":"Monthly","Anual":"Yearly","Total mensal":"Monthly total","Nome":"Name","Valor":"Amount",
      "Assinaturas e programas":"Subscriptions and software","Equipamentos":"Equipment","Internet e telefone":"Internet and phone",
      "Impostos e MEI":"Taxes","Transporte":"Transport","Alimentação":"Food","Marketing":"Marketing","Outros":"Other"
    },
    es: {
      "Visão geral":"Resumen","Projetos":"Proyectos","Custos":"Costos","Dia a dia":"Día a día","Configurações":"Configuración","Clientes fixos":"Clientes fijos","Cliente fixo":"Cliente fijo","Criação":"Creación","Ajuste":"Ajuste","Reunião":"Reunión",
      "Iniciar":"Iniciar","Timer ativo":"Temporizador activo","Projeto concluído":"Proyecto completado","Encerrar":"Terminar",
      "Pausar":"Pausar","Continuar":"Continuar","Pronto":"Listo","Pausado":"Pausado","Pausa":"Descanso","Trabalho":"Trabajo",
      "Timer parado":"Temporizador detenido","Novo projeto":"Nuevo proyecto","Nome do projeto":"Nombre del proyecto",
      "Quanto você cobrou (R$)":"Cuánto cobraste (R$)","Cancelar":"Cancelar","Criar projeto":"Crear proyecto",
      "Renomear":"Renombrar","Concluir":"Completar","Aparência":"Apariencia","Tema":"Tema","Claro":"Claro","Escuro":"Oscuro",
      "Automático":"Automático","Idioma":"Idioma","Português":"Portugués","Seus dados":"Tus datos",
      "Bom dia":"Buenos días","Boa tarde":"Buenas tardes","Boa noite":"Buenas noches",
      "Tempo total":"Tiempo total","Registros":"Registros","Abrir":"Abrir","Excluir":"Eliminar","Sua hora":"Tu hora",
      "Quanto você cobrou":"Cuánto cobraste","Valores":"Valores","Valor da sua hora":"Valor de tu hora",
      "Meta de valor da hora":"Meta de valor por hora","Horas trabalhadas por mês":"Horas trabajadas por mes",
      "Custos operacionais":"Costos operativos","Adicionar custo":"Agregar costo","Categoria":"Categoría","Período":"Período",
      "Mensal":"Mensual","Anual":"Anual","Total mensal":"Total mensual","Nome":"Nombre","Valor":"Valor",
      "Assinaturas e programas":"Suscripciones y programas","Equipamentos":"Equipos","Internet e telefone":"Internet y teléfono",
      "Impostos e MEI":"Impuestos","Transporte":"Transporte","Alimentação":"Alimentación","Marketing":"Marketing","Outros":"Otros"
    }
  };
  function currentLang() { return L.meta("user", "me", "language") || "pt"; }
  function translatePage() {
    var lang = currentLang();
    if (lang === "pt" || !I18N[lang]) return;
    var dict = I18N[lang];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var t = node.textContent.trim();
      if (dict[t]) node.textContent = node.textContent.replace(t, dict[t]);
      else {
        for (var k in dict) {
          if (t.indexOf(k + ",") === 0) { node.textContent = node.textContent.replace(k, dict[k]); break; }
          if (t.indexOf(k + " ·") === 0) { node.textContent = node.textContent.replace(k, dict[k]); break; }
        }
      }
    }
    document.querySelectorAll("[placeholder]").forEach(function(el){
      if (dict[el.placeholder]) el.placeholder = dict[el.placeholder];
    });
  }
  new MutationObserver(function(){ translatePage(); }).observe(document.body, {childList:true, subtree:true});
  translatePage();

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
    var diag = !lv ? "" : perHour >= lv.ideal ? "Excelente, acima do ideal." : perHour >= lv.saudavel ? "Saudável, acima do mínimo." : perHour >= lv.piso ? "Acima do piso, abaixo do saudável. Negocie com cuidado." : "Abaixo do piso: você paga para trabalhar.";
    var el = document.getElementById("rt-quote-result");
    if (el) el.textContent = "Total " + M.fmtMoney(total) + " · " + hours + "h estimadas · " + M.fmtMoney(perHour) + "/h líquida. " + diag + " Sinal 50%: " + M.fmtMoney(total/2) + ".";
    return { total: total, hours: hours, perHour: perHour, service: sv.name };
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

  document.addEventListener("change", function(e){
    var el = e.target;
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

  refresh();
  onboarding();
  setInterval(refresh, 1000);
})();
