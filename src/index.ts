import { Hono } from "hono";
import { apiRoutes } from "./routes/api";
import { renderPage } from "./ui/page";
import type { HonoEnv } from "./types";

const app = new Hono<HonoEnv>();

app.get("/healthz", (c) => c.json({ status: "healthy" }));
app.get("/", (c) => c.html(renderPage()));
app.route("/", apiRoutes);

export default app;
