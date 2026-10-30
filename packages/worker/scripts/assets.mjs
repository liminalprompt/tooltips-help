// Collect everything the Worker serves as static assets: the admin UI and the client script.
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
const ui = new URL("../../ui/public/", import.meta.url);
const client = new URL("../../client/dist/tooltips-help.js", import.meta.url);
const out = new URL("../assets/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(new URL("admin/", out), { recursive: true });
cpSync(ui, new URL("admin/", out), { recursive: true });
if (existsSync(client)) cpSync(client, new URL("tooltips-help.js", out));
else console.warn("client not built; /tooltips-help.js will 404 until packages/client is built");
console.log("assets ready");
