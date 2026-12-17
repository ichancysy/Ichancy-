const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false,
});

const ALLOWED_TABLES = new Set([
  "accounts",
  "settings",
  "requests",
  "board",
  "hits",
  "tour",
  "chat",
  "promos",
  "audit_log",
]);

function assertTable(col) {
  if (!ALLOWED_TABLES.has(col)) {
    const err = new Error(`Invalid table: ${col}`);
    err.status = 400;
    throw err;
  }
  return col;
}

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/doc/:col/:id", async (req, res) => {
  try {
    const col = assertTable(req.params.col);
    const { rows } = await pool.query(
      `SELECT id, data, updated_at FROM ${col} WHERE id = $1`,
      [req.params.id]
    );
    if (!rows.length) {
      return res.json({ exists: false, data: null });
    }
    res.json({ exists: true, id: rows[0].id, data: rows[0].data });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post("/api/doc/:col/:id", async (req, res) => {
  try {
    const col = assertTable(req.params.col);
    const payload = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO ${col} (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id)
       DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
       RETURNING id, data`,
      [req.params.id, JSON.stringify(payload)]
    );
    res.json({ ok: true, id: rows[0].id, data: rows[0].data });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.patch("/api/doc/:col/:id", async (req, res) => {
  try {
    const col = assertTable(req.params.col);
    const patch = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO ${col} (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id)
       DO UPDATE SET data = ${col}.data || EXCLUDED.data, updated_at = NOW()
       RETURNING id, data`,
      [req.params.id, JSON.stringify(patch)]
    );
    res.json({ ok: true, id: rows[0].id, data: rows[0].data });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.delete("/api/doc/:col/:id", async (req, res) => {
  try {
    const col = assertTable(req.params.col);
    await pool.query(`DELETE FROM ${col} WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get("/api/col/:col", async (req, res) => {
  try {
    const col = assertTable(req.params.col);
    const dir = String(req.query.dir || "asc").toLowerCase() === "desc" ? "DESC" : "ASC";
    const order = String(req.query.order || "");
    const limit = Math.min(Math.max(parseInt(req.query.limit || "200", 10) || 200, 1), 1000);

    let orderClause = "id ASC";
    if (order === "updated_at") {
      orderClause = `updated_at ${dir}`;
    } else if (order) {
      const safeField = order.replace(/[^a-zA-Z0-9_]/g, "");
      if (safeField) {
        orderClause = `data->>'${safeField}' ${dir}`;
      }
    }

    const { rows } = await pool.query(
      `SELECT id, data FROM ${col} ORDER BY ${orderClause} LIMIT $1`,
      [limit]
    );
    res.json({
      docs: rows.map((r) => ({ id: r.id, ...(r.data || {}) })),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
