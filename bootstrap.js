import Database from "@tauri-apps/plugin-sql";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

// Atualização automática via GitHub Releases (botão em Configurações).
window.RTUpdate = {
  async run(onStatus) {
    onStatus(window.RTI18N?RTI18N.t("updateChecking"):"Verificando atualização…");
    const update = await check();
    if (!update) { onStatus(window.RTI18N?RTI18N.t("updateLatest"):"Você já está na versão mais recente."); return; }
    onStatus(window.RTI18N?RTI18N.t("updateDownloading",{v:update.version}):"Baixando a versão " + update.version + "…");
    await update.downloadAndInstall((event) => {
      if (event.event === "Progress" && event.data.contentLength) {
        onStatus(window.RTI18N?RTI18N.t("updateProgress",{p:Math.round((event.data.chunkLength / event.data.contentLength) * 100)}):"Baixando…");
      }
    });
    onStatus(window.RTI18N?RTI18N.t("updateInstalled"):"Instalado. Reiniciando…");
    await relaunch();
  }
};

async function startApp() {
  const db = await Database.load("sqlite:realtracker.db");

  await db.execute(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  async function readState(key, fallback) {
    const rows = await db.select(
      "SELECT value FROM app_state WHERE key = ?",
      [key]
    );

    if (!rows.length) return fallback;

    try {
      return JSON.parse(rows[0].value);
    } catch {
      return fallback;
    }
  }

  const records = await readState("records", []);
  const timer = await readState("timer", null);
  const projects = await readState("projects", []);
  const costs = await readState("costs", []);

  let writeQueue = Promise.resolve();

  function persist(key, value) {
    const serialized = JSON.stringify(value);

    writeQueue = writeQueue
      .catch(() => {})
      .then(() =>
        db.execute(
          "INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)",
          [key, serialized]
        )
      );

    writeQueue.catch(error => {
      console.error("Erro ao salvar no SQLite:", error);
    });

    return writeQueue;
  }

  window.RealTrackerDB = {
    records,
    timer,
    projects,
    costs,

    saveRecords(value) {
      return persist("records", value);
    },

    saveTimer(value) {
      return persist("timer", value);
    },

    saveProjects(value) {
      return persist("projects", value);
    },

    saveCosts(value) {
      return persist("costs", value);
    }
  };

  await import("./i18n.js");
  await import("./model.js");
  await import("./local-api.js");
  await import("./app.js");
  await import("./local-app.js");
}

startApp().catch(error => {
  console.error("Falha ao iniciar o RealTracker:", error);

  document.body.innerHTML = `
    <main style="padding:40px;font-family:system-ui;color:#fff;background:#09090b;min-height:100vh">
      <h2>${window.RTI18N?RTI18N.t("startFailed"):"Não foi possível iniciar o RealTracker"}</h2>
      <p>${window.RTI18N?RTI18N.t("startFailedSub"):"O banco de dados local apresentou um erro."}</p>
      <p style="color:#aaa">${window.RTI18N?RTI18N.t("startFailedHint"):"Verifique o console para obter detalhes."}</p>
    </main>
  `;
});
