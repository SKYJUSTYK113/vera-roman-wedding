import express from "express";
import { createServer as createViteServer } from "vite";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, timingSafeEqual } from "node:crypto";

const root = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT || 5173);
const adminKey = process.env.ADMIN_KEY || "VR130327";
const dataFile = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(root, "data", "rsvps.json");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));

let records = [];
let writeChain = Promise.resolve();

async function loadRecords() {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  try {
    const content = await fs.readFile(dataFile, "utf8");
    const parsed = JSON.parse(content);
    records = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("Не удалось прочитать файл ответов, создан новый:", error.message);
    }
    records = [];
    await persistRecords();
  }
}

async function persistRecords() {
  const temporaryFile = `${dataFile}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(records, null, 2), "utf8");
  await fs.rename(temporaryFile, dataFile);
}

function mutateRecords(mutator) {
  const operation = writeChain.then(async () => {
    const result = mutator();
    await persistRecords();
    return result;
  });
  writeChain = operation.catch(() => {});
  return operation;
}

function cleanText(value, maxLength) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maxLength);
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function validatePayload(body) {
  if (!body || typeof body !== "object") {
    throw httpError(400, "Проверьте данные формы и попробуйте ещё раз.");
  }

  const name = cleanText(body.name, 100);
  const attendance = String(body.attendance || "");
  const guests = attendance === "yes" ? Number(body.guests) : 0;
  const allowedMenus = ["Без предпочтений", "Мясное меню", "Рыбное меню", "Вегетарианское меню"];
  const menu = attendance === "yes" ? cleanText(body.menu, 50) : "";

  if (name.length < 2) throw httpError(400, "Пожалуйста, укажите имя и фамилию.");
  if (!["yes", "no"].includes(attendance)) throw httpError(400, "Выберите, сможете ли вы прийти.");
  if (attendance === "yes" && (!Number.isInteger(guests) || guests < 1 || guests > 10)) {
    throw httpError(400, "Укажите количество гостей от 1 до 10.");
  }
  if (attendance === "yes" && !allowedMenus.includes(menu)) {
    throw httpError(400, "Выберите один из вариантов меню.");
  }

  return {
    name,
    attendance,
    guests,
    menu,
    allergies: attendance === "yes" ? cleanText(body.allergies, 500) : "",
    message: cleanText(body.message, 1000),
  };
}

function publicRecord(record) {
  const { editToken, ...safeRecord } = record;
  return safeRecord;
}

function getStats() {
  const attending = records.filter((record) => record.attendance === "yes");
  const declined = records.filter((record) => record.attendance === "no");
  const menu = {};
  attending.forEach((record) => {
    menu[record.menu] = (menu[record.menu] || 0) + record.guests;
  });

  return {
    attendingGuests: attending.reduce((sum, record) => sum + record.guests, 0),
    attendingResponses: attending.length,
    declinedResponses: declined.length,
    totalResponses: records.length,
    menu,
    lastUpdated: records.reduce((latest, record) => {
      const date = record.updatedAt || record.createdAt;
      return date > latest ? date : latest;
    }, ""),
  };
}

function tokensMatch(received, expected) {
  const left = Buffer.from(String(received || ""));
  const right = Buffer.from(String(expected || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

function requireAdmin(req, res, next) {
  const authorization = req.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!tokensMatch(token, adminKey)) {
    return res.status(401).json({ error: "Неверный код доступа." });
  }
  next();
}

const requestLog = new Map();
function limitPublicRequests(req, res, next) {
  const now = Date.now();
  const windowStart = now - 10 * 60 * 1000;
  const recent = (requestLog.get(req.ip) || []).filter((time) => time > windowStart);
  if (recent.length >= 30) {
    return res.status(429).json({ error: "Слишком много попыток. Пожалуйста, попробуйте немного позже." });
  }
  recent.push(now);
  requestLog.set(req.ip, recent);
  next();
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.post("/api/rsvp", limitPublicRequests, async (req, res, next) => {
  try {
    const payload = validatePayload(req.body);
    const id = cleanText(req.body.id, 100);
    const editToken = cleanText(req.body.editToken, 100);
    const now = new Date().toISOString();

    const result = await mutateRecords(() => {
      if (id) {
        const index = records.findIndex((record) => record.id === id);
        if (index === -1) throw httpError(404, "Прежний ответ не найден. Отправьте новый ответ.");
        if (!tokensMatch(editToken, records[index].editToken)) {
          throw httpError(403, "Не удалось подтвердить право на изменение ответа.");
        }

        const updated = {
          ...records[index],
          ...payload,
          updatedAt: now,
        };
        records[index] = updated;
        return { response: publicRecord(updated), editToken: updated.editToken };
      }

      const created = {
        id: randomUUID(),
        editToken: randomUUID(),
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      records.push(created);
      return { response: publicRecord(created), editToken: created.editToken };
    });

    res.status(id ? 200 : 201).json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/responses", requireAdmin, (req, res) => {
  const responses = records
    .map(publicRecord)
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  res.json({ responses, stats: getStats() });
});

app.delete("/api/admin/responses/:id", requireAdmin, async (req, res, next) => {
  try {
    await mutateRecords(() => {
      const index = records.findIndex((record) => record.id === req.params.id);
      if (index === -1) throw httpError(404, "Ответ уже удалён.");
      records.splice(index, 1);
    });
    res.json({ success: true, stats: getStats() });
  } catch (error) {
    next(error);
  }
});

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

app.get("/api/admin/export", requireAdmin, (req, res) => {
  const header = ["Имя и фамилия", "Ответ", "Количество гостей", "Меню", "Аллергии и пожелания", "Сообщение", "Дата ответа"];
  const rows = records.map((record) => [
    record.name,
    record.attendance === "yes" ? "Придёт" : "Не сможет",
    record.guests,
    record.menu,
    record.allergies,
    record.message,
    record.updatedAt,
  ]);
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n")}`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="guests-vera-roman-13-03-2027.csv"');
  res.send(csv);
});

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API-запрос не найден." });
});

app.use("/api", (error, req, res, next) => {
  console.error("API error:", error.message);
  res.status(error.status || 500).json({
    error: error.status ? error.message : "Не удалось сохранить ответ. Попробуйте ещё раз.",
  });
});

await loadRecords();

function injectPublicUrl(html, req) {
  const publicUrl = `${req.protocol}://${req.get("host")}`;
  return html.replaceAll("__PUBLIC_URL__", publicUrl);
}

if (isProduction) {
  const dist = path.join(root, "dist");
  const serveIndex = async (req, res, next) => {
    try {
      const template = await fs.readFile(path.join(dist, "index.html"), "utf8");
      res.type("html").set("Cache-Control", "no-store").send(injectPublicUrl(template, req));
    } catch (error) {
      next(error);
    }
  };

  app.get(["/", "/index.html"], serveIndex);
  app.get("/admin", (req, res) => res.sendFile(path.join(dist, "admin.html")));
  app.use(express.static(dist, {
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) res.setHeader("Cache-Control", "no-store");
    },
  }));
  app.use(serveIndex);
} else {
  app.get("/admin", (req, res, next) => {
    req.url = "/admin.html";
    next();
  });
  const vite = await createViteServer({
    root,
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.get(["/", "/index.html"], async (req, res, next) => {
    try {
      const template = await fs.readFile(path.join(root, "index.html"), "utf8");
      const html = await vite.transformIndexHtml(req.originalUrl, template);
      res.type("html").set("Cache-Control", "no-store").send(injectPublicUrl(html, req));
    } catch (error) {
      next(error);
    }
  });
  app.use(vite.middlewares);
}

app.listen(port, "0.0.0.0", () => {
  console.log(`Свадебное приглашение запущено на http://0.0.0.0:${port}`);
  console.log(`Режим: ${isProduction ? "production" : "development"}`);
});
