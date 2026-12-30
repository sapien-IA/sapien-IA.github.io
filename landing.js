(() => {
  "use strict";

  const REPO = "sapien-IA/sapien-IA.github.io";
  const RELEASES_URL = `https://github.com/${REPO}/releases`;
  const LATEST_URL = `${RELEASES_URL}/latest`;
  const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
  const LATEST_DOWNLOAD_URL = `${LATEST_URL}/download/Sapien-Setup.exe`;
  const THEME_KEY = "sapien-theme";

  const themeButtons = document.querySelectorAll("[data-theme-choice]");
  const themeMeta = document.getElementById("themeColor");

  function setTheme(theme, persist = true) {
    const selected = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = selected;
    themeButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === selected));
    });
    if (themeMeta) {
      themeMeta.setAttribute("content", selected === "dark" ? "#16130f" : "#f7f4ec");
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, selected);
      } catch (_) {}
    }
  }

  themeButtons.forEach((button) => {
    button.addEventListener("click", () => setTheme(button.dataset.themeChoice));
  });
  setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light", false);

  function formatMegabytes(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return null;
    return `${Math.round(value / 1e6)} MB`;
  }

  function formatDate(iso) {
    if (typeof iso !== "string") return null;
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return `${match[3]}/${match[2]}/${match[1]}`;
  }

  function setText(id, value) {
    if (!value) return;
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function applyRelease(release) {
    if (!release) return;
    const version = String(release.version || "").replace(/^v/i, "");
    const versionLabel = version ? `v${version}` : null;
    const sizeLabel = formatMegabytes(release.setup_size)
      || formatMegabytes(release.size)
      || release.setup_size_label
      || release.size_label
      || null;
    const dateLabel = formatDate(release.built_at || release.published_at);
    const downloadUrl = release.setup_download_url || release.download_url || LATEST_DOWNLOAD_URL;
    const releaseUrl = release.release_url
      || (versionLabel ? `${RELEASES_URL}/tag/${versionLabel}` : LATEST_URL);

    document.querySelectorAll("[data-release-link]").forEach((link) => {
      link.href = downloadUrl;
    });
    const releaseLink = document.getElementById("releaseLink");
    if (releaseLink) releaseLink.href = releaseUrl;

    setText("downloadVersion", versionLabel);
    setText("downloadSize", sizeLabel);
    setText("releaseVersion", versionLabel);
    setText("releaseDate", dateLabel);
    setText("footerVersion", versionLabel);
    document.querySelectorAll("[data-release-size]").forEach((element) => {
      if (sizeLabel) element.textContent = sizeLabel;
    });
  }

  // Primero se muestra la metadata embebida al compilar; después se consulta
  // el último release público para que la landing se actualice sola.
  applyRelease(window.SAPIEN_RELEASE);

  // El video se reproduce en silencio y en bucle; los controles nativos quedan disponibles.
  document.querySelectorAll("video[autoplay]").forEach((video) => {
    const attempt = video.play();
    if (attempt && typeof attempt.catch === "function") {
      attempt.catch(() => {
        video.removeAttribute("autoplay");
      });
    }
  });

  async function refreshRelease() {
    try {
      const response = await fetch(API_URL, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = await response.json();
      if (!data || !data.tag_name) return;
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const asset = assets.find((item) => item.name === "Sapien-Setup.exe")
        || assets.find((item) => item.name === "Sapien.exe");
      if (!asset) return;
      const esInstalador = asset.name === "Sapien-Setup.exe";
      applyRelease({
        version: data.tag_name,
        setup_size: esInstalador ? asset.size : undefined,
        size: esInstalador ? undefined : asset.size,
        built_at: data.published_at,
        setup_download_url: esInstalador ? asset.browser_download_url : undefined,
        download_url: esInstalador ? undefined : asset.browser_download_url,
        release_url: data.html_url || LATEST_URL,
      });
    } catch (_) {
      // Sin red o con el límite de la API: queda la metadata embebida.
    }
  }

  refreshRelease();
})();
