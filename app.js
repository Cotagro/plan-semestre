/* Plan de arranque del semestre — app.js
   Interfaz de cronograma y tablero sobre Supabase.
   Las fechas se manejan como texto YYYY-MM-DD, igual que las columnas date de Postgres. */
(function () {
  "use strict";

  /* ---------------- rango del plan ---------------- */
  var START = "2026-12-01", END = "2027-02-07", MS = 86400000;
  function ms(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  var S = ms(START), E = ms(END), NDAYS = Math.round((E - S) / MS) + 1;
  function idx(s) { return Math.round((ms(s) - S) / MS); }
  function iso(i) { return new Date(S + i * MS).toISOString().slice(0, 10); }
  function clampIdx(i) { return Math.max(0, Math.min(NDAYS - 1, i)); }
  function todayIso() {
    var d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  }

  var AREAS = [
    { k: "academica", n: "Académica", v: "--a-aca" },
    { k: "personas", n: "Personas", v: "--a-per" },
    { k: "infraestructura", n: "Infraestructura", v: "--a-inf" },
    { k: "bodega", n: "Bodega y pañol", v: "--a-bod" },
    { k: "compras", n: "Compras", v: "--a-com" }
  ];
  var ESTADOS = [
    { k: "por_iniciar", n: "Por iniciar" },
    { k: "en_curso", n: "En curso" },
    { k: "bloqueada", n: "Bloqueada" },
    { k: "terminada", n: "Terminada" }
  ];
  var PRIOS = [{ k: "alta", n: "Alta" }, { k: "media", n: "Media" }, { k: "baja", n: "Baja" }];
  var MESES = { 11: "Diciembre 2026", 0: "Enero 2027", 1: "Febrero 2027" };
  var LETRA = ["L", "M", "M", "J", "V", "S", "D"];

  function $(id) { return document.getElementById(id); }
  function areaOf(k) { for (var i = 0; i < AREAS.length; i++) if (AREAS[i].k === k) return AREAS[i]; return AREAS[0]; }
  function nameOf(list, k) { for (var i = 0; i < list.length; i++) if (list[i].k === k) return list[i].n; return k; }
  function color(a) { return getComputedStyle(document.documentElement).getPropertyValue(areaOf(a).v).trim() || "#888"; }

  var tasks = [], hidden = {}, view = "crono", editing = null, cargado = false, sb = null, canal = null;

  /* ---------------- acceso ---------------- */
  function gateMsg(text, kind) {
    var el = $("gatemsg");
    el.textContent = text;
    el.className = "msg" + (kind ? " " + kind : "");
    el.hidden = !text;
  }
  function warn(msg) { var n = $("notice"); n.textContent = msg; n.hidden = !msg; }

  function arranque() {
    if (!window.supabase || !window.CONFIG || /PEGUE-AQUI/.test(window.CONFIG.SUPABASE_URL)) {
      gateMsg("Falta configurar la conexión: complete SUPABASE_URL y SUPABASE_ANON_KEY en config.js.", "bad");
      $("sendlink").disabled = true;
      return;
    }
    sb = window.supabase.createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_ANON_KEY);

    $("loginform").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var correo = $("email").value.trim().toLowerCase();
      var clave = $("pass").value;
      if (!correo || !clave) return;
      $("entrar").disabled = true;
      gateMsg("Entrando…");
      sb.auth.signInWithPassword({ email: correo, password: clave }).then(function (r) {
        $("entrar").disabled = false;
        if (r.error) {
          var m = (r.error.message || "").toLowerCase();
          if (m.indexOf("invalid login") >= 0 || m.indexOf("credentials") >= 0) {
            gateMsg("Correo o contraseña incorrectos. Revise que el correo esté bien escrito.", "bad");
          } else if (m.indexOf("not confirmed") >= 0) {
            gateMsg("Esta cuenta todavía no está confirmada. Avise a la coordinación.", "bad");
          } else {
            gateMsg("No se pudo entrar: " + r.error.message, "bad");
          }
          return;
        }
        gateMsg("");
        $("pass").value = "";
      });
    });

    $("logout").addEventListener("click", function () {
      sb.auth.signOut().then(function () { location.reload(); });
    });

    sb.auth.getSession().then(function (r) { sesion(r.data ? r.data.session : null); });
    sb.auth.onAuthStateChange(function (_e, session) { sesion(session); });
  }

  function sesion(session) {
    if (!session) { $("gate").hidden = false; $("app").hidden = true; return; }
    // La autorización real la imponen las políticas RLS; esta consulta solo da un mensaje claro.
    sb.from("permitidos").select("correo").limit(1).then(function (r) {
      if (r.error || !r.data || !r.data.length) {
        $("gate").hidden = false; $("app").hidden = true;
        gateMsg("Su correo no está en la lista de personas autorizadas. Pida que lo agreguen a la tabla permitidos.", "bad");
        return;
      }
      $("gate").hidden = true; $("app").hidden = false;
      iniciarApp();
    });
  }

  var appLista = false;
  function iniciarApp() {
    if (appLista) return;
    appLista = true;
    fill($("f-area"), AREAS); fill($("f-estado"), ESTADOS); fill($("f-prio"), PRIOS);
    buildHeader(); buildChips(); renderAll();
    conectarEventos();
    cargar();
    canal = sb.channel("tareas-vivo")
      .on("postgres_changes", { event: "*", schema: "public", table: "tareas" }, function () { cargar(); })
      .subscribe();
  }

  /* ---------------- datos ---------------- */
  function fila(r) {
    return {
      id: r.id,
      titulo: r.titulo || "Tarea sin nombre",
      area: r.area || "academica",
      estado: r.estado || "por_iniciar",
      prioridad: r.prioridad || "media",
      inicio: r.inicio || START,
      termino: r.termino || r.inicio || START,
      responsable: r.responsable || "",
      notas: r.notas || ""
    };
  }
  function cargar() {
    sb.from("tareas").select("*").order("inicio", { ascending: true }).then(function (r) {
      if (r.error) { warn("No se pudieron cargar las tareas: " + r.error.message); return; }
      tasks = (r.data || []).map(fila);
      cargado = true; warn("");
      renderAll();
    });
  }
  function cuerpo(t) {
    return {
      id: t.id, titulo: t.titulo, area: t.area, estado: t.estado, prioridad: t.prioridad,
      inicio: t.inicio, termino: t.termino, responsable: t.responsable || "", notas: t.notas || "",
      actualizado_en: new Date().toISOString()
    };
  }
  function persist(t) {
    var i = tasks.map(function (x) { return x.id; }).indexOf(t.id);
    if (i < 0) tasks.push(t); else tasks[i] = t;
    renderAll();
    sb.from("tareas").upsert(cuerpo(t)).then(function (r) {
      if (r.error) warn("No se pudo guardar: " + r.error.message);
    });
  }
  function removeTask(id) {
    tasks = tasks.filter(function (t) { return t.id !== id; });
    renderAll();
    sb.from("tareas").delete().eq("id", id).then(function (r) {
      if (r.error) warn("No se pudo eliminar: " + r.error.message);
    });
  }
  function nuevoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  /* ---------------- cabecera del calendario ---------------- */
  function buildHeader() {
    var months = $("months"), days = $("days"), hoy = todayIso();
    months.textContent = ""; days.textContent = "";
    var run = 0, cur = null;
    for (var i = 0; i < NDAYS; i++) {
      var d = new Date(S + i * MS), m = d.getUTCMonth(), wd = (d.getUTCDay() + 6) % 7;
      if (cur === null) cur = m;
      if (m !== cur) { addMonth(months, cur, run); cur = m; run = 0; }
      run++;
      var cell = document.createElement("div");
      cell.className = "day" + (wd > 4 ? " we" : "") + (wd === 0 ? " mon" : "") + (iso(i) === hoy ? " today" : "");
      var b = document.createElement("b"); b.textContent = String(d.getUTCDate());
      var s = document.createElement("span"); s.textContent = LETRA[wd];
      cell.appendChild(b); cell.appendChild(s); days.appendChild(cell);
    }
    addMonth(months, cur, run);
  }
  function addMonth(host, m, n) {
    var el = document.createElement("div");
    el.className = "month"; el.textContent = MESES[m] || "";
    el.style.width = "calc(var(--dw) * " + n + ")";
    host.appendChild(el);
  }

  function visible() {
    return tasks.filter(function (t) { return !hidden[t.area]; }).slice().sort(function (a, b) {
      if (a.inicio !== b.inicio) return a.inicio < b.inicio ? -1 : 1;
      return (a.titulo || "") < (b.titulo || "") ? -1 : 1;
    });
  }

  /* ---------------- cronograma ---------------- */
  function renderTimeline() {
    var host = $("tlbody"); host.textContent = "";
    var list = visible();
    if (!list.length) {
      var e = document.createElement("div"); e.className = "empty";
      var h = document.createElement("h2"), p = document.createElement("p");
      h.textContent = cargado ? "Todavía no hay tareas en el plan" : "Cargando el plan…";
      p.textContent = cargado ? "Use «Nueva tarea» para agregar la primera." : "Las tareas guardadas aparecen aquí en unos segundos.";
      e.appendChild(h); e.appendChild(p); host.appendChild(e); return;
    }
    list.forEach(function (t) {
      var row = document.createElement("div"); row.className = "row";
      var nm = document.createElement("div"); nm.className = "rowname";
      var st = document.createElement("i"); st.className = "stripe"; st.style.background = color(t.area);
      var sp = document.createElement("span"); sp.textContent = t.titulo; sp.title = t.titulo;
      nm.appendChild(st); nm.appendChild(sp);
      var tr = document.createElement("div"); tr.className = "track";
      tr.style.width = "calc(var(--dw) * " + NDAYS + ")";
      var a = clampIdx(idx(t.inicio)), b = clampIdx(idx(t.termino));
      if (b < a) b = a;
      var bar = document.createElement("button");
      bar.className = "bar" + (t.estado === "terminada" ? " done" : "");
      bar.style.background = color(t.area);
      bar.style.left = "calc(var(--dw) * " + a + " + 2px)";
      bar.style.width = "calc(var(--dw) * " + (b - a + 1) + " - 4px)";
      bar.textContent = t.titulo;
      bar.setAttribute("aria-label", t.titulo + ", del " + t.inicio + " al " + t.termino);
      var gl = document.createElement("i"); gl.className = "grip l";
      var gr = document.createElement("i"); gr.className = "grip r";
      bar.appendChild(gl); bar.appendChild(gr);
      dragify(bar, gl, gr, t);
      tr.appendChild(bar); row.appendChild(nm); row.appendChild(tr); host.appendChild(row);
    });
    var hoy = todayIso();
    if (hoy >= START && hoy <= END) {
      var line = document.createElement("div"); line.className = "nowline";
      line.style.left = "calc(var(--sidew) + var(--dw) * " + (idx(hoy) + 0.5) + ")";
      host.appendChild(line);
    }
  }

  function dragify(bar, gl, gr, t) {
    var mode = null, x0 = 0, a0 = 0, b0 = 0, dw = 0, moved = false;
    function dayWidth() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dw")) || 28; }
    function down(e, m) {
      e.preventDefault(); e.stopPropagation();
      mode = m; x0 = e.clientX; dw = dayWidth(); moved = false;
      a0 = clampIdx(idx(t.inicio)); b0 = clampIdx(idx(t.termino));
      bar.classList.add("drag"); bar.setPointerCapture(e.pointerId);
    }
    function move(e) {
      if (!mode) return;
      var d = Math.round((e.clientX - x0) / dw);
      if (d !== 0) moved = true;
      var a = a0, b = b0;
      if (mode === "move") { var len = b0 - a0; a = clampIdx(a0 + d); b = clampIdx(a + len); a = clampIdx(b - len); }
      else if (mode === "l") { a = Math.min(clampIdx(a0 + d), b0); }
      else { b = Math.max(clampIdx(b0 + d), a0); }
      bar.style.left = "calc(var(--dw) * " + a + " + 2px)";
      bar.style.width = "calc(var(--dw) * " + (b - a + 1) + " - 4px)";
      bar.dataset.a = a; bar.dataset.b = b;
    }
    function up(e) {
      if (!mode) return;
      bar.classList.remove("drag");
      try { bar.releasePointerCapture(e.pointerId); } catch (err) { }
      mode = null;
      if (!moved) { openPanel(t); return; }
      t.inicio = iso(+bar.dataset.a); t.termino = iso(+bar.dataset.b);
      persist(t);
    }
    bar.addEventListener("pointerdown", function (e) { down(e, "move"); });
    gl.addEventListener("pointerdown", function (e) { down(e, "l"); });
    gr.addEventListener("pointerdown", function (e) { down(e, "r"); });
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
    bar.addEventListener("pointercancel", function () { mode = null; bar.classList.remove("drag"); renderAll(); });
    bar.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPanel(t); } });
  }

  /* ---------------- tablero ---------------- */
  function renderBoard() {
    var host = $("board"); host.textContent = "";
    var list = visible(), hoy = todayIso();
    ESTADOS.forEach(function (es) {
      var col = document.createElement("div"); col.className = "col";
      var items = list.filter(function (t) { return t.estado === es.k; });
      var h = document.createElement("div"); h.className = "colhead";
      var hn = document.createElement("span"); hn.textContent = es.n;
      var hc = document.createElement("span"); hc.textContent = String(items.length);
      h.appendChild(hn); h.appendChild(hc); col.appendChild(h);
      items.forEach(function (t) {
        var c = document.createElement("button"); c.className = "card";
        c.style.borderLeftColor = color(t.area);
        c.draggable = true;
        var ti = document.createElement("h3"); ti.textContent = t.titulo;
        var m = document.createElement("div"); m.className = "cardmeta";
        var tag = document.createElement("span"); tag.className = "tag";
        tag.textContent = nameOf(AREAS, t.area); tag.style.background = color(t.area); tag.style.color = "#fff";
        var f = document.createElement("span");
        f.textContent = t.inicio.slice(8) + "/" + t.inicio.slice(5, 7) + " – " + t.termino.slice(8) + "/" + t.termino.slice(5, 7);
        if (t.termino < hoy && t.estado !== "terminada") { f.className = "late"; f.textContent += " · atrasada"; }
        m.appendChild(tag); m.appendChild(f);
        if (t.responsable) { var r = document.createElement("span"); r.textContent = "· " + t.responsable; m.appendChild(r); }
        c.appendChild(ti); c.appendChild(m);
        c.addEventListener("click", function () { openPanel(t); });
        c.addEventListener("dragstart", function (ev) { ev.dataTransfer.setData("text/plain", t.id); ev.dataTransfer.effectAllowed = "move"; });
        col.appendChild(c);
      });
      col.addEventListener("dragover", function (ev) { ev.preventDefault(); col.classList.add("over"); });
      col.addEventListener("dragleave", function () { col.classList.remove("over"); });
      col.addEventListener("drop", function (ev) {
        ev.preventDefault(); col.classList.remove("over");
        var id = ev.dataTransfer.getData("text/plain");
        var t = tasks.filter(function (x) { return x.id === id; })[0];
        if (t && t.estado !== es.k) { t.estado = es.k; persist(t); }
      });
      host.appendChild(col);
    });
  }


  /* ---------------- imprimir y exportar a calendario ---------------- */
  function fechaLarga(d) {
    var m = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
    return d.getDate() + " de " + m[d.getMonth()] + " de " + d.getFullYear();
  }
  function imprimir() {
    var activas = visible();
    $("printdate").textContent = "Plan de arranque del semestre · " + activas.length +
      " tareas · impreso el " + fechaLarga(new Date());
    window.print();
  }

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  }
  function compacta(f) { return f.replace(/-/g, ""); }
  function masUnDia(f) {
    var d = new Date(ms(f) + MS);
    return d.toISOString().slice(0, 10).replace(/-/g, "");
  }
  function plegar(linea) {
    // RFC 5545: ninguna línea pasa de 75 octetos; las siguientes van con un espacio delante.
    if (linea.length <= 73) return linea;
    var out = linea.slice(0, 73), resto = linea.slice(73);
    while (resto.length > 72) { out += "\r\n " + resto.slice(0, 72); resto = resto.slice(72); }
    return out + "\r\n " + resto;
  }
  function construirIcs(lista) {
    var sello = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0",
             "PRODID:-//INACAP Sede Maipu//Plan de arranque del semestre//ES",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             "X-WR-CALNAME:Plan de arranque del semestre - Area Gastronomia"];
    lista.forEach(function (t) {
      var det = "Área: " + nameOf(AREAS, t.area) +
                "\nEstado: " + nameOf(ESTADOS, t.estado) +
                "\nPrioridad: " + nameOf(PRIOS, t.prioridad) +
                (t.responsable ? "\nResponsable: " + t.responsable : "") +
                (t.notas ? "\n\n" + t.notas : "");
      L.push("BEGIN:VEVENT");
      L.push("UID:" + t.id + "@plan-semestre.inacap.maipu");
      L.push("DTSTAMP:" + sello);
      L.push("DTSTART;VALUE=DATE:" + compacta(t.inicio));
      L.push("DTEND;VALUE=DATE:" + masUnDia(t.termino));
      L.push(plegar("SUMMARY:" + esc(t.titulo)));
      L.push(plegar("DESCRIPTION:" + esc(det)));
      L.push(plegar("CATEGORIES:" + esc(nameOf(AREAS, t.area))));
      L.push("TRANSP:TRANSPARENT");
      L.push("END:VEVENT");
    });
    L.push("END:VCALENDAR");
    return L.join("\r\n") + "\r\n";
  }
  function descargarIcs() {
    var lista = visible();
    if (!lista.length) { warn("No hay tareas visibles para exportar. Revise los filtros de área."); return; }
    var blob = new Blob([construirIcs(lista)], { type: "text/calendar;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = "plan-arranque-semestre.ics";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  /* ---------------- resumen, filtros, panel ---------------- */
  function renderStats() {
    var host = $("stats"); host.textContent = "";
    var hoy = todayIso(), late = 0;
    tasks.forEach(function (t) { if (t.termino < hoy && t.estado !== "terminada") late++; });
    [["Tareas", tasks.length, "var(--fg-muted)"],
     ["En curso", tasks.filter(function (t) { return t.estado === "en_curso"; }).length, "var(--warn)"],
     ["Terminadas", tasks.filter(function (t) { return t.estado === "terminada"; }).length, "var(--ok)"],
     ["Atrasadas", late, "var(--danger)"]].forEach(function (p) {
      var s = document.createElement("div"); s.className = "stat";
      var d = document.createElement("i"); d.className = "dot"; d.style.background = p[2];
      var b = document.createElement("b"); b.textContent = String(p[1]);
      var l = document.createElement("span"); l.textContent = p[0];
      s.appendChild(d); s.appendChild(b); s.appendChild(l); host.appendChild(s);
    });
  }
  function buildChips() {
    var host = $("chips"); host.textContent = "";
    AREAS.forEach(function (a) {
      var c = document.createElement("button"); c.className = "chip"; c.type = "button";
      c.setAttribute("aria-pressed", hidden[a.k] ? "false" : "true");
      c.style.color = color(a.k);
      var d = document.createElement("i"); d.className = "dot"; d.style.background = color(a.k);
      var s = document.createElement("span"); s.textContent = a.n;
      c.appendChild(d); c.appendChild(s);
      c.addEventListener("click", function () { hidden[a.k] = !hidden[a.k]; buildChips(); renderAll(); });
      host.appendChild(c);
    });
  }
  function renderAll() { renderStats(); if (view === "crono") renderTimeline(); else renderBoard(); }

  function fill(sel, list) {
    sel.textContent = "";
    list.forEach(function (o) { var op = document.createElement("option"); op.value = o.k; op.textContent = o.n; sel.appendChild(op); });
  }
  function openPanel(t) {
    editing = t;
    $("ptitle").textContent = t.nuevo ? "Nueva tarea" : "Editar tarea";
    $("f-titulo").value = t.titulo || ""; $("f-area").value = t.area; $("f-estado").value = t.estado;
    $("f-inicio").value = t.inicio; $("f-termino").value = t.termino;
    $("f-resp").value = t.responsable || ""; $("f-prio").value = t.prioridad || "media"; $("f-notas").value = t.notas || "";
    $("overlay").hidden = false; $("f-titulo").focus();
  }
  function closePanel() { $("overlay").hidden = true; editing = null; }

  function conectarEventos() {
    $("tab-crono").addEventListener("click", function () {
      view = "crono"; $("tab-crono").setAttribute("aria-selected", "true"); $("tab-board").setAttribute("aria-selected", "false");
      $("view-crono").hidden = false; $("view-board").hidden = true; renderAll();
    });
    $("tab-board").addEventListener("click", function () {
      view = "board"; $("tab-board").setAttribute("aria-selected", "true"); $("tab-crono").setAttribute("aria-selected", "false");
      $("view-board").hidden = false; $("view-crono").hidden = true; renderAll();
    });
    $("add").addEventListener("click", function () {
      var hoy = todayIso(); var a = hoy < START ? START : (hoy > END ? END : hoy);
      openPanel({
        id: nuevoId(), titulo: "", area: "academica", estado: "por_iniciar", prioridad: "media",
        inicio: a, termino: iso(clampIdx(idx(a) + 4)), responsable: "", notas: "", nuevo: true
      });
    });
    $("print").addEventListener("click", imprimir);
    $("ics").addEventListener("click", descargarIcs);
    $("close").addEventListener("click", closePanel);
    $("scrim").addEventListener("click", closePanel);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("overlay").hidden) closePanel(); });
    $("save").addEventListener("click", function () {
      if (!editing) return;
      var t = editing;
      t.titulo = $("f-titulo").value.trim() || "Tarea sin nombre";
      t.area = $("f-area").value; t.estado = $("f-estado").value; t.prioridad = $("f-prio").value;
      t.inicio = $("f-inicio").value || START; t.termino = $("f-termino").value || t.inicio;
      if (t.termino < t.inicio) t.termino = t.inicio;
      t.responsable = $("f-resp").value.trim(); t.notas = $("f-notas").value.trim();
      delete t.nuevo; persist(t); closePanel();
    });
    $("del").addEventListener("click", function () { if (editing) { removeTask(editing.id); closePanel(); } });
  }

  arranque();
})();
