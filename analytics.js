(() => {
  "use strict";

  // Medición anónima de descargas iniciadas desde la landing.
  // - Solo se escribe al pulsar un enlace .exe (un evento por clic, con throttle).
  // - No usa cookies, IPs, localStorage ni identificadores de persona.
  // - La API key de Firebase es pública por diseño; las reglas de Firestore
  //   validan el esquema exacto y solo permiten crear; leer es exclusivo del admin.

  const PROJECT_ID = "sapien-analytics";
  const API_KEY = "AIzaSyCc0UW3DhjsFA7i159s9HH7SM6XuPtef9o";
  const COLLECTION = "downloads";
  const ENDPOINT = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${COLLECTION}?key=${API_KEY}`;
  const ASSETS = new Set(["Sapien-Setup.exe", "Sapien.exe"]);
  const THROTTLE_MS = 15000;

  const lastSent = Object.create(null);

  function cleanHost(referrer) {
    if (!referrer) return "";
    try {
      const url = new URL(referrer);
      if (url.hostname === location.hostname) return "";
      return url.hostname.toLowerCase().replace(/^www\./, "").slice(0, 80);
    } catch (_) {
      return "";
    }
  }

  function cleanToken(value, max = 50) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._~-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max);
  }

  function utmParams() {
    const params = new URLSearchParams(location.search);
    return {
      src: cleanToken(params.get("utm_source")),
      med: cleanToken(params.get("utm_medium")),
      cmp: cleanToken(params.get("utm_campaign")),
    };
  }

  function browserName(ua) {
    if (/Edg\//i.test(ua)) return "Edge";
    if (/OPR\/|Opera/i.test(ua)) return "Opera";
    if (/SamsungBrowser\//i.test(ua)) return "Samsung Internet";
    if (/Firefox\/|FxiOS\//i.test(ua)) return "Firefox";
    if (/Chrome\/|CriOS\//i.test(ua)) return "Chrome";
    if (/Safari\//i.test(ua)) return "Safari";
    if (/Trident\/|MSIE /i.test(ua)) return "Internet Explorer";
    return "Otro";
  }

  function osName(ua) {
    if (/Windows NT/i.test(ua)) return "Windows";
    if (/Android/i.test(ua)) return "Android";
    if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
    if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
    if (/CrOS/i.test(ua)) return "ChromeOS";
    if (/Linux/i.test(ua)) return "Linux";
    return "Otro";
  }

  function timezoneName() {
    try {
      return String(Intl.DateTimeFormat().resolvedOptions().timeZone || "")
        .replace(/[^A-Za-z0-9_+./-]/g, "")
        .slice(0, 50);
    } catch (_) {
      return "";
    }
  }

  function languageTag() {
    return String(navigator.language || "")
      .replace(/[^A-Za-z0-9-]/g, "")
      .slice(0, 15);
  }

  function downloadAsset(link) {
    let url;
    try {
      url = new URL(link.href, location.href);
    } catch (_) {
      return null;
    }
    const match = url.pathname.match(/\/([^/]+\.exe)$/i);
    if (!match) return null;
    let name;
    try {
      name = decodeURIComponent(match[1]);
    } catch (_) {
      name = match[1];
    }
    return ASSETS.has(name) ? name : null;
  }

  function buildEvent(asset) {
    const ua = navigator.userAgent || "";
    const utm = utmParams();
    return {
      v: 1,
      t: new Date().toISOString(),
      asset,
      ref: cleanHost(document.referrer),
      src: utm.src,
      med: utm.med,
      cmp: utm.cmp,
      br: browserName(ua),
      os: osName(ua),
      lang: languageTag(),
      tz: timezoneName(),
    };
  }

  function toFirestore(event) {
    return {
      fields: {
        v: { integerValue: String(event.v) },
        t: { timestampValue: event.t },
        asset: { stringValue: event.asset },
        ref: { stringValue: event.ref },
        src: { stringValue: event.src },
        med: { stringValue: event.med },
        cmp: { stringValue: event.cmp },
        br: { stringValue: event.br },
        os: { stringValue: event.os },
        lang: { stringValue: event.lang },
        tz: { stringValue: event.tz },
      },
    };
  }

  function send(event) {
    if (typeof fetch !== "function") return;
    try {
      fetch(ENDPOINT, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toFirestore(event)),
      }).catch(() => {});
    } catch (_) {
      // Nunca debe estorbar la descarga.
    }
  }

  // En captura para registrar el clic antes de que nada lo detenga.
  document.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!link) return;
      const asset = downloadAsset(link);
      if (!asset) return;
      const now = Date.now();
      if (lastSent[asset] && now - lastSent[asset] < THROTTLE_MS) return;
      lastSent[asset] = now;
      send(buildEvent(asset));
    },
    true
  );
})();
