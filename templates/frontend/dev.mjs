import { build, preview } from "vite";

// A second build in this process can lose the federation plugin's exposed
// modules. Let the watcher produce both the initial bundle and all rebuilds.
const watcher = await build({ build: { watch: {} } });
let server;
try {
  await new Promise((resolve, reject) => {
    function onBuild(event) {
      // Rollup also emits END after an ERROR. Never serve a stale dist on failure.
      if (event.code !== "END" && event.code !== "ERROR") return;
      watcher.off("event", onBuild);
      if (event.code === "ERROR") reject(event.error);
      else resolve();
    }
    watcher.on("event", onBuild);
  });
  server = await preview();
  server.printUrls();
} catch (error) {
  await watcher.close();
  throw error;
}

async function shutdown() {
  await Promise.all([watcher.close(), server.close()]);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, shutdown);
}
