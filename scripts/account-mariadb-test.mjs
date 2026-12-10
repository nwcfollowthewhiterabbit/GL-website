// Called by the integration suite, which supplies synthetic payment config.
// Always create a disposable local server. Never accept an existing DB target.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import mysql from "mysql2/promise";
import { exercisePayments } from "./payment-integrity-test.mjs";
import { migration as paymentTable } from "../api/migrations/002-website-payment-event.mjs";
import { checkStockJoin } from "./sellable-stock-test.mjs";
import { seedOwnership, checkOwnership } from "./account-ownership-test.mjs";

const image = "mariadb@sha256:6422478cb8e159f080fb1d8ccf65101e26fe51385787fde7d16c3b165a331f15";
const password = randomBytes(24).toString("hex");
const docker = (...args) => execFileSync("docker", args, {
  encoding: "utf8", env: { ...process.env, MARIADB_ROOT_PASSWORD: password }
}).trim();
const id = docker("run", "-d", "--rm", "--tmpfs", "/var/lib/mysql:rw,size=256m",
  "-e", "MARIADB_ROOT_PASSWORD", "-e", "MARIADB_DATABASE=ownership_test",
  "-p", "127.0.0.1::3306", image, "--innodb-buffer-pool-size=48M",
  "--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci");
assert.match(id, /^[a-f0-9]{64}$/);
let db;
try {
  const address = docker("port", id, "3306/tcp");
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const config = {
    host: "127.0.0.1", port: Number(address.split(":")[1]), user: "root", password,
    database: "ownership_test", namedPlaceholders: true, connectTimeout: 2000
  };
  for (let attempt = 0; attempt < 60 && !db; attempt++) {
    try {
      db = await mysql.createConnection(config);
    } catch {
      await delay(1000);
    }
  }
  assert.ok(db, "Disposable MariaDB startup failed");
  const [[server]] = await db.query("SELECT @@hostname AS host, DATABASE() AS db, VERSION() AS version");
  assert.equal(server.host, id.slice(0, 12));
  assert.equal(server.db, "ownership_test");
  const execute = db.execute.bind(db);
  await checkStockJoin(async (sql, params) => (await execute(sql, params))[0]);
  console.log("Sellable stock queries passed on", server.version);
  await seedOwnership(execute);
  for (const sql of paymentTable.statements) await execute(sql);
  const locks = mysql.createPool({ ...config, connectionLimit: 3 });
  try {
    await exercisePayments({ execute, getConnection: () => locks.getConnection() });
  } finally {
    await locks.end();
  }
  await checkOwnership(execute);
  console.log("Personal document isolation passed on", server.version);
} finally {
  try { await db?.end(); } finally { docker("rm", "-f", id); }
}
