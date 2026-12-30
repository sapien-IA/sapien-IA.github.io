(() => {
  "use strict";

  // Panel de administración de Sapien (separado de la landing).
  // La sesión se guarda solo en sessionStorage; los datos viven en Firestore y
  // las reglas del servidor solo permiten leer al UID administrador.

  const PROJECT_ID = "sapien-analytics";
  const API_KEY = "AIzaSyCc0UW3DhjsFA7i159s9HH7SM6XuPtef9o";
  const COLLECTION = "downloads";
  const ADMIN_UID = "7rVuxpFv6qZIvVm0nZSw4lww5ry1";
  const SESSION_KEY = "sapien-admin-session";
  const QUERY_LIMIT = 3000;
  const RECENT_LIMIT = 50;
  const MAX_DAY_BARS = 90;

  const AUTH_BASE = "https://identitytoolkit.googleapis.com/v1";
  const TOKEN_URL = `https://securetoken.googleapis.com/v1/token?key=${API_KEY}`;
  const QUERY_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`;

  const $ = (id) => document.getElementById(id);
  const numberFmt = new Intl.NumberFormat("es-ES");
  const timeFmt = new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dateTimeFmt = new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const shortDateTimeFmt = new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const dayShortFmt = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit" });
  const dayLongFmt = new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const rangeLabels = {
    1: "hoy",
    7: "últimos 7 días",
    30: "últimos 30 días",
    0: "todo el histórico",
  };

  const state = {
    session: null,
    events: [],
    rangeDays: 7,
    loading: false,
  };

  class AuthError extends Error {}

  // ---------------------------------------------------------------------------
  // Sesión (Firebase Auth REST)
  // ---------------------------------------------------------------------------

  function loadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.uid !== ADMIN_UID || !data.idToken || !data.refreshToken) return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  function saveSession(session) {
    state.session = session;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (_) {}
  }

  function clearSession() {
    state.session = null;
    state.events = [];
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (_) {}
  }

  function authErrorMessage(code) {
    switch (code) {
      case "INVALID_LOGIN_CREDENTIALS":
      case "EMAIL_NOT_FOUND":
      case "INVALID_PASSWORD":
      case "INVALID_EMAIL":
      case "MISSING_PASSWORD":
        return "Correo o contraseña incorrectos.";
      case "TOO_MANY_ATTEMPTS_TRY_LATER":
        return "Demasiados intentos. Espera unos minutos antes de volver a probar.";
      case "USER_DISABLED":
        return "Esta cuenta está desactivada.";
      default:
        return "No se pudo iniciar sesión.";
    }
  }

  async function signIn(email, password) {
    let response;
    try {
      response = await fetch(`${AUTH_BASE}/accounts:signInWithPassword?key=${API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      });
    } catch (_) {
      throw new Error("No hay conexión con el servidor. Inténtalo de nuevo.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(authErrorMessage(data && data.error && data.error.message));
    }
    if (data.localId !== ADMIN_UID) {
      throw new Error("Esta cuenta no tiene acceso al panel.");
    }
    saveSession({
      idToken: data.idToken,
      refreshToken: data.refreshToken,
      expiresAt: Date.now() + (Number(data.expiresIn) || 3600) * 1000,
      email: data.email || email,
      uid: data.localId,
    });
  }

  async function refreshSession() {
    if (!state.session || !state.session.refreshToken) {
      throw new AuthError("Sesión caducada.");
    }
    let response;
    try {
      response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: state.session.refreshToken,
        }),
      });
    } catch (_) {
      throw new Error("No hay conexión con el servidor. Inténtalo de nuevo.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id_token) {
      throw new AuthError("Sesión caducada.");
    }
    saveSession({
      ...state.session,
      idToken: data.id_token,
      refreshToken: data.refresh_token || state.session.refreshToken,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    });
  }

  async function ensureToken() {
    if (!state.session) throw new AuthError("No hay sesión.");
    if (Date.now() > state.session.expiresAt - 60000) {
      await refreshSession();
    }
    return state.session.idToken;
  }

  // ---------------------------------------------------------------------------
  // Consulta a Firestore (solo lectura autenticada)
  // ---------------------------------------------------------------------------

  function startOfLocalDay(date) {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
  }

  function rangeSince(days) {
    if (!days) return null;
    const since = startOfLocalDay(new Date());
    since.setDate(since.getDate() - (days - 1));
    return since.getTime();
  }

  function fieldString(fields, name) {
    const value = fields && fields[name];
    return value && typeof value.stringValue === "string" ? value.stringValue : "";
  }

  async function fetchEvents(retried = false) {
    const token = await ensureToken();
    const since = rangeSince(state.rangeDays);
    const structuredQuery = {
      from: [{ collectionId: COLLECTION }],
      orderBy: [{ field: { fieldPath: "t" }, direction: "DESCENDING" }],
      limit: QUERY_LIMIT,
    };
    if (since !== null) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: "t" },
          op: "GREATER_THAN_OR_EQUAL",
          value: { timestampValue: new Date(since).toISOString() },
        },
      };
    }

    let response;
    try {
      response = await fetch(QUERY_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ structuredQuery }),
        cache: "no-store",
      });
    } catch (_) {
      throw new Error("No se pudieron cargar los datos. Revisa la conexión.");
    }

    if (response.status === 401 && !retried) {
      await refreshSession();
      return fetchEvents(true);
    }
    if (response.status === 401 || response.status === 403) {
      throw new AuthError("La sesión no es válida o caducó.");
    }
    if (!response.ok) {
      throw new Error("No se pudieron cargar los datos.");
    }

    const rows = await response.json().catch(() => null);
    if (!Array.isArray(rows)) {
      throw new Error("Respuesta inesperada del servidor.");
    }

    const events = [];
    for (const row of rows) {
      if (!row || !row.document) continue;
      const fields = row.document.fields || {};
      const t = Date.parse(fields.t && fields.t.timestampValue ? fields.t.timestampValue : "");
      if (!Number.isFinite(t)) continue;
      events.push({
        t,
        asset: fieldString(fields, "asset"),
        ref: fieldString(fields, "ref"),
        src: fieldString(fields, "src"),
        med: fieldString(fields, "med"),
        cmp: fieldString(fields, "cmp"),
        br: fieldString(fields, "br"),
        os: fieldString(fields, "os"),
        lang: fieldString(fields, "lang"),
        tz: fieldString(fields, "tz"),
      });
    }
    events.sort((a, b) => b.t - a.t);
    return events;
  }

  // ---------------------------------------------------------------------------
  // Agregaciones
  // ---------------------------------------------------------------------------

  function fmt(value) {
    return numberFmt.format(value);
  }

  function dayKey(ms) {
    const date = new Date(ms);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function sourceLabel(event) {
    if (event.src) {
      return `utm: ${event.src}${event.med ? ` · ${event.med}` : ""}`;
    }
    if (event.ref) return event.ref;
    return "Directo (sin referente)";
  }

  function utmLabel(event) {
    return [event.src || "—", event.med || "—", event.cmp || "—"].join(" · ");
  }

  function geoLabel(event) {
    return `${event.lang || "—"} · ${event.tz || "—"}`;
  }

  function countBy(events, keyFn) {
    const counts = new Map();
    for (const event of events) {
      const key = keyFn(event) || "—";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"));
  }

  function buildDayBuckets(events, days) {
    const today = startOfLocalDay(new Date());
    let start;
    let truncated = false;

    if (days > 0) {
      start = new Date(today);
      start.setDate(start.getDate() - (days - 1));
    } else if (events.length) {
      const earliest = startOfLocalDay(new Date(Math.min(...events.map((event) => event.t))));
      const oldestAllowed = new Date(today);
      oldestAllowed.setDate(oldestAllowed.getDate() - (MAX_DAY_BARS - 1));
      if (earliest < oldestAllowed) {
        start = oldestAllowed;
        truncated = true;
      } else {
        start = earliest;
      }
    } else {
      start = new Date(today);
    }

    const counts = new Map();
    for (const event of events) {
      const key = dayKey(event.t);
      counts.set(key, (counts.get(key) || 0) + 1);
    }

    const buckets = [];
    const cursor = new Date(start);
    let guard = 0;
    while (cursor <= today && guard < 400) {
      const key = dayKey(cursor.getTime());
      buckets.push({
        key,
        label: dayShortFmt.format(cursor),
        title: `${dayLongFmt.format(cursor)}: ${fmt(counts.get(key) || 0)}`,
        count: counts.get(key) || 0,
      });
      cursor.setDate(cursor.getDate() + 1);
      guard += 1;
    }
    return { buckets, truncated };
  }

  function buildHourBuckets(events) {
    const counts = new Array(24).fill(0);
    for (const event of events) {
      counts[new Date(event.t).getHours()] += 1;
    }
    return counts.map((count, hour) => {
      const label = String(hour).padStart(2, "0");
      return {
        label,
        count,
        title: `${label}:00–${label}:59: ${fmt(count)}`,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  function renderBars(container, items, options = {}) {
    container.textContent = "";
    container.classList.toggle("dense", Boolean(options.dense));

    const total = items.reduce((sum, item) => sum + item.count, 0);
    if (!items.length || total === 0) {
      const empty = document.createElement("div");
      empty.className = "chart-empty";
      empty.textContent = options.emptyText || "Sin descargas en este periodo.";
      container.appendChild(empty);
      return;
    }

    const max = Math.max(1, ...items.map((item) => item.count));
    for (const item of items) {
      const col = document.createElement("div");
      col.className = "col";
      col.title = item.title || `${item.label}: ${fmt(item.count)}`;

      const track = document.createElement("div");
      track.className = "col-track";

      const fill = document.createElement("div");
      fill.className = "col-fill";
      if (!item.count) fill.classList.add("is-zero");
      if (options.peak && item.count > 0 && item.count === max) fill.classList.add("is-peak");
      fill.style.height = item.count
        ? `${Math.max(5, Math.round((item.count / max) * 100))}%`
        : "2%";
      track.appendChild(fill);

      const count = document.createElement("span");
      count.className = "col-count";
      count.textContent = item.count ? fmt(item.count) : "";

      const label = document.createElement("span");
      label.className = "col-label";
      label.textContent = item.label;

      col.append(track, count, label);
      container.appendChild(col);
    }
  }

  function maxCount(events) {
    return events.reduce((max, event) => Math.max(max, event.count), 0);
  }

  function renderRank(container, rows, total, emptyText) {
    container.textContent = "";
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "rank-empty";
      empty.textContent = emptyText || "Sin datos en este periodo.";
      container.appendChild(empty);
      return;
    }

    const max = Math.max(1, maxCount(rows));
    const top = rows.length > 8 ? rows.slice(0, 8) : rows.slice();
    if (rows.length > 8) {
      const rest = rows.slice(8);
      top.push({
        name: `Otros (${fmt(rest.length)})`,
        count: rest.reduce((sum, row) => sum + row.count, 0),
        clipped: true,
      });
    }

    for (const row of top) {
      const line = document.createElement("div");
      line.className = "rank-row";

      const name = document.createElement("span");
      name.className = "rank-name";
      name.textContent = row.name;
      name.title = row.name;

      const bar = document.createElement("span");
      bar.className = "rank-bar";
      const fill = document.createElement("i");
      fill.style.width = `${Math.max(4, Math.round((row.count / max) * 100))}%`;
      bar.appendChild(fill);

      const value = document.createElement("span");
      value.className = "rank-value";
      const percent = total > 0 ? Math.round((row.count / total) * 100) : 0;
      value.textContent = `${fmt(row.count)} · ${percent} %`;
      value.title = `${fmt(row.count)} de ${fmt(total)}`;

      line.append(name, bar, value);
      container.appendChild(line);
    }
  }

  function renderTable(events) {
    const body = $("eventsBody");
    body.textContent = "";
    const hint = $("tableHint");

    if (!events.length) {
      hint.textContent = "";
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 6;
      cell.className = "empty-cell";
      cell.textContent = "Sin descargas registradas en este periodo.";
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    const shown = events.slice(0, RECENT_LIMIT);
    hint.textContent = `Mostrando ${fmt(shown.length)} de ${fmt(events.length)}`;

    for (const event of shown) {
      const row = document.createElement("tr");
      const date = new Date(event.t);
      const source = sourceLabel(event);
      const fullSource = event.cmp ? `${source} · campaña: ${event.cmp}` : source;
      const geo = geoLabel(event);

      const cells = [
        { text: dateTimeFmt.format(date), className: "num", title: date.toISOString() },
        { text: event.asset || "—" },
        { text: fullSource, className: "clip", title: fullSource },
        { text: event.br || "—" },
        { text: event.os || "—" },
        { text: geo, className: "clip", title: geo },
      ];

      for (const item of cells) {
        const cell = document.createElement("td");
        if (item.className) cell.className = item.className;
        if (item.title) cell.title = item.title;
        cell.textContent = item.text;
        row.appendChild(cell);
      }
      body.appendChild(row);
    }
  }

  function renderAll() {
    const events = state.events;
    const total = events.length;
    const todayStart = startOfLocalDay(new Date()).getTime();
    const weekStartDate = startOfLocalDay(new Date());
    weekStartDate.setDate(weekStartDate.getDate() - 6);
    const weekStart = weekStartDate.getTime();
    const todayCount = events.filter((event) => event.t >= todayStart).length;
    const weekCount = events.filter((event) => event.t >= weekStart).length;

    $("kpiTotal").textContent = fmt(total);
    $("kpiTotalHint").textContent = rangeLabels[state.rangeDays] || "en el periodo";
    $("kpiToday").textContent = fmt(todayCount);
    $("kpiWeek").textContent = fmt(weekCount);

    if (events.length) {
      $("kpiLast").textContent = shortDateTimeFmt.format(new Date(events[0].t));
      $("kpiLastHint").textContent = "hora local";
    } else {
      $("kpiLast").textContent = "—";
      $("kpiLastHint").textContent = "sin descargas";
    }

    const dayData = buildDayBuckets(events, state.rangeDays);
    $("daysHint").textContent = dayData.truncated
      ? `últimos ${MAX_DAY_BARS} días (el periodo completo está en los totales)`
      : rangeLabels[state.rangeDays] || "";
    renderBars($("chartDays"), dayData.buckets, {
      dense: dayData.buckets.length > 16,
      emptyText: "Sin descargas en este periodo.",
    });

    const hours = buildHourBuckets(events);
    $("chartHours").classList.toggle("dense", false);
    renderBars($("chartHours"), hours, {
      peak: true,
      emptyText: "Sin descargas en este periodo.",
    });

    renderRank(
      $("listBrowser"),
      countBy(events, (event) => event.br),
      total,
      "Sin datos de navegador."
    );
    renderRank(
      $("listSource"),
      countBy(events, sourceLabel),
      total,
      "Sin datos de origen."
    );
    renderRank(
      $("listOs"),
      countBy(events, (event) => event.os),
      total,
      "Sin datos de sistema operativo."
    );
    renderRank(
      $("listGeo"),
      countBy(events, geoLabel),
      total,
      "Sin datos de ubicación aproximada."
    );

    const withUtm = events.filter((event) => event.src || event.med || event.cmp);
    renderRank(
      $("listUtm"),
      countBy(withUtm, utmLabel),
      total,
      "Sin campañas UTM en este periodo."
    );

    renderTable(events);
  }

  // ---------------------------------------------------------------------------
  // Vistas y eventos
  // ---------------------------------------------------------------------------

  function showLoginError(message) {
    const error = $("loginError");
    error.textContent = message || "";
    error.hidden = !message;
  }

  function showLogin() {
    $("appView").hidden = true;
    $("loginView").hidden = false;
    $("statusLine").textContent = "";
  }

  function showApp() {
    $("loginView").hidden = true;
    $("appView").hidden = false;
    showLoginError("");
    $("sessionInfo").textContent = state.session
      ? `Sesión de ${state.session.email} · datos anónimos de la landing`
      : "";
  }

  function setBusy(busy) {
    $("refreshBtn").disabled = busy;
    $("rangeSelect").disabled = busy;
    $("refreshBtn").textContent = busy ? "Cargando…" : "Actualizar";
  }

  async function refreshDashboard() {
    if (state.loading) return;
    state.loading = true;
    setBusy(true);
    $("statusLine").textContent = "Cargando…";
    try {
      const events = await fetchEvents();
      state.events = events;
      renderAll();
      const now = new Date();
      let status = `Actualizado a las ${timeFmt.format(now)} · ${fmt(events.length)} evento${events.length === 1 ? "" : "s"} en el periodo`;
      if (events.length >= QUERY_LIMIT) {
        status += ` (se muestran los últimos ${fmt(QUERY_LIMIT)}; acota el periodo para ver el detalle completo)`;
      }
      $("statusLine").textContent = status;
    } catch (error) {
      if (error instanceof AuthError) {
        clearSession();
        showLogin();
        showLoginError("La sesión caducó. Vuelve a entrar.");
      } else {
        $("statusLine").textContent = error.message || "No se pudieron cargar los datos.";
      }
    } finally {
      state.loading = false;
      setBusy(false);
    }
  }

  function bindEvents() {
    $("loginForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      showLoginError("");
      const email = $("loginEmail").value.trim();
      const password = $("loginPassword").value;
      if (!email || !password) {
        showLoginError("Escribe tu correo y contraseña.");
        return;
      }
      const submit = $("loginSubmit");
      submit.disabled = true;
      submit.textContent = "Entrando…";
      try {
        await signIn(email, password);
        $("loginPassword").value = "";
        showApp();
        await refreshDashboard();
      } catch (error) {
        showLoginError(error.message || "No se pudo iniciar sesión.");
      } finally {
        submit.disabled = false;
        submit.textContent = "Entrar";
      }
    });

    $("logoutBtn").addEventListener("click", () => {
      clearSession();
      showLogin();
      $("loginPassword").value = "";
      $("loginEmail").focus();
    });

    $("refreshBtn").addEventListener("click", () => {
      refreshDashboard();
    });

    $("rangeSelect").addEventListener("change", () => {
      const value = Number($("rangeSelect").value);
      state.rangeDays = Number.isFinite(value) ? value : 7;
      refreshDashboard();
    });
  }

  function init() {
    bindEvents();
    const session = loadSession();
    if (session) {
      state.session = session;
      showApp();
      refreshDashboard();
    } else {
      showLogin();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
