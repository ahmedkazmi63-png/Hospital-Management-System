import cookieSession from "cookie-session";
import express from "express";
import { timingSafeEqual, randomBytes } from "node:crypto";
import path from "node:path";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerClinicalRoutes } from "./routes/clinical.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { StorageError } from "./store.js";

const SESSION_MAX_AGE = 31 * 24 * 60 * 60 * 1000;

function csrfMatches(expected, supplied) {
  if (typeof expected !== "string" || typeof supplied !== "string") return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function createRequestLock() {
  let tail = Promise.resolve();
  return (req, res, next) => {
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    previous.then(() => {
      let released = false;
      const unlock = () => {
        if (released) return;
        released = true;
        release();
      };
      res.once("finish", unlock);
      res.once("close", unlock);
      next();
    }, error => {
      release();
      next(error);
    });
  };
}

export function createApp(ctx, options = {}) {
  const app = express();
  const projectRoot = options.projectRoot || process.cwd();
  const staticRoot = path.join(projectRoot, "static");
  const distRoot = options.distRoot || path.join(projectRoot, "frontend", "dist");
  const secretKey = options.secretKey || process.env.SECRET_KEY || "CHANGE-ME-before-deployment";

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(cookieSession({
    name: "session",
    keys: [secretKey],
    maxAge: SESSION_MAX_AGE,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "1",
    proxy: process.env.COOKIE_SECURE === "1",
    path: "/"
  }));
  if (!options.skipBodyParser) {
    app.use(express.json({ limit: "10mb" }));
    app.use(express.urlencoded({ extended: true, limit: "10mb" }));
  }
  app.use((req, _res, next) => {
    req.user = ctx.currentUser(req);
    next();
  });

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use(createRequestLock());
  app.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const supplied = req.get("X-CSRFToken") || req.get("X-CSRF-Token");
    if (!csrfMatches(req.session?.csrf_token, supplied)) {
      return res.status(400).json({
        error: "Your session expired or cookies are blocked. Refresh the page (Ctrl+F5) and try again."
      });
    }
    return next();
  });

  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/csrf-token", (req, res) => {
    if (!req.session) req.session = {};
    if (!req.session.csrf_token) req.session.csrf_token = randomBytes(32).toString("hex");
    res.setHeader("Cache-Control", "no-store");
    return res.json({ token: req.session.csrf_token });
  });

  const router = express.Router();
  registerAuthRoutes(router, ctx);
  registerClinicalRoutes(router, ctx);
  registerAdminRoutes(router, ctx);
  app.use(router);

  app.get("/static/css/style.css", (_req, res) =>
    res.sendFile(path.join(staticRoot, "style.css"))
  );
  app.use("/static", express.static(staticRoot, {
    fallthrough: true,
    index: false,
    setHeaders(response) {
      response.setHeader("Cache-Control", "no-cache");
    }
  }));
  app.get("/", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    return res.sendFile(path.join(distRoot, "index.html"), error => {
      if (error && !res.headersSent) {
        res.status(503).type("text/plain").send(
          "React frontend not built. Run npm --prefix frontend run build."
        );
      }
    });
  });

  app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
      return res.status(404).json({ error: "Resource not found." });
    }
    return res.status(404).type("text/plain").send("Page not found");
  });

  app.use((error, req, res, _next) => {
    if (res.headersSent) {
      res.destroy(error);
      return;
    }
    if (error instanceof StorageError) {
      return res.status(500).json({ error: error.message });
    }
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: "File is too large. Maximum upload size is 10 MB."
      });
    }
    if (error.status === 400 || error instanceof SyntaxError) {
      return res.status(400).json({ error: "Bad request." });
    }
    if (error.status === 413) {
      return res.status(413).json({
        error: "File is too large. Maximum upload size is 10 MB."
      });
    }
    console.error(`Unhandled error on ${req.method} ${req.path}:`, error);
    if (ctx.store?.reload) void ctx.store.reload();
    return res.status(500).json({
      error: `Server error: ${error.name || "Error"}: ${error.message}. See the server console for details.`
    });
  });

  return app;
}
