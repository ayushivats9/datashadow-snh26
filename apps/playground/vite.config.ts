import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { handleInsights } from "./api/insights";
import { handleHealth } from "./api/health";
import { handleRecommend } from "./api/recommend";
import { handleEcho } from "./api/echo";
import { handleLoan } from "./api/loan";

// Serves /api/* during `npm run dev` with the SAME handlers Vercel deploys,
// so local and production behave identically.
const ROUTES: Record<string, (body: unknown) => { status: number; json: unknown }> = {
  "/api/insights": handleInsights,
  "/api/health": handleHealth,
  "/api/recommend": handleRecommend,
  "/api/echo": handleEcho,
  "/api/loan": handleLoan,
};

function localApi(): Plugin {
  return {
    name: "datashadow-local-api",
    configureServer(server) {
      for (const [route, handler] of Object.entries(ROUTES)) {
        server.middlewares.use(route, (req, res) => {
          if (req.method !== "POST") {
            res.statusCode = 405;
            res.end();
            return;
          }
          let raw = "";
          req.on("data", (chunk) => (raw += chunk));
          req.on("end", () => {
            let body: unknown = null;
            try {
              body = JSON.parse(raw);
            } catch {
              body = null;
            }
            const r = handler(body);
            res.statusCode = r.status;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(r.json));
          });
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApi()],
  server: {
    fs: { allow: ["../.."] }, // lets the app load the SDK from ../../packages
  },
});
