import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";

const ROOT_DIR = process.cwd();
const PG_DATA_DIR = path.join(ROOT_DIR, ".pgdata");
const PG_LOG_FILE = path.join(ROOT_DIR, ".pgdata.log");
const PG_PORT = "5439";
const PG_USER = "cls_user";
const PG_PASSWORD = "cls_password";
const PG_DB = "cls_scheduling";

function findPgBinDir(): string {
  if (process.env.PG_BIN_DIR && fs.existsSync(process.env.PG_BIN_DIR)) {
    return process.env.PG_BIN_DIR;
  }
  const winBase = "C:\\Program Files\\PostgreSQL";
  if (fs.existsSync(winBase)) {
    const versions = fs
      .readdirSync(winBase)
      .sort((a, b) => Number(b) - Number(a));
    for (const ver of versions) {
      const binDir = path.join(winBase, ver, "bin");
      if (fs.existsSync(path.join(binDir, "pg_ctl.exe"))) {
        return binDir;
      }
    }
  }
  return "";
}

function pgBin(name: string): string {
  const binDir = findPgBinDir();
  if (!binDir) return name;
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  return path.join(binDir, exe);
}

function run(cmd: string, args: string[], envExtra?: Record<string, string>) {
  return execFileSync(cmd, args, {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, ...envExtra },
  });
}

function isRunning(): boolean {
  if (!fs.existsSync(path.join(PG_DATA_DIR, "PG_VERSION"))) return false;
  try {
    run(pgBin("pg_ctl"), ["-D", PG_DATA_DIR, "status"]);
    return true;
  } catch {
    return false;
  }
}

function start() {
  if (!fs.existsSync(path.join(PG_DATA_DIR, "PG_VERSION"))) {
    console.log(`Initializing local PostgreSQL 17 cluster in .pgdata on port ${PG_PORT}...`);
    fs.mkdirSync(PG_DATA_DIR, { recursive: true });
    const pwFile = path.join(ROOT_DIR, ".pgpass_init.tmp");
    fs.writeFileSync(pwFile, PG_PASSWORD, "utf8");
    try {
      run(pgBin("initdb"), [
        "-D",
        PG_DATA_DIR,
        "-U",
        PG_USER,
        "--pwfile",
        pwFile,
        "-E",
        "UTF8",
        "--auth=scram-sha-256",
        "--no-locale",
      ]);
    } finally {
      if (fs.existsSync(pwFile)) fs.unlinkSync(pwFile);
    }

    const confPath = path.join(PG_DATA_DIR, "postgresql.conf");
    fs.appendFileSync(
      confPath,
      `\nport = ${PG_PORT}\nlisten_addresses = '127.0.0.1'\ntimezone = 'Asia/Colombo'\nlog_timezone = 'Asia/Colombo'\nmax_connections = 100\n`,
      "utf8"
    );
  }

  if (!isRunning()) {
    console.log(`Starting PostgreSQL on 127.0.0.1:${PG_PORT}...`);
    execFileSync(
      pgBin("pg_ctl"),
      ["-D", PG_DATA_DIR, "-l", PG_LOG_FILE, "-w", "start"],
      { stdio: "ignore" }
    );
  } else {
    console.log(`PostgreSQL is already running on 127.0.0.1:${PG_PORT}.`);
  }

  // Ensure database cls_scheduling exists
  const existing = run(
    pgBin("psql"),
    [
      "-h",
      "127.0.0.1",
      "-p",
      PG_PORT,
      "-U",
      PG_USER,
      "-d",
      "postgres",
      "-tAc",
      `SELECT 1 FROM pg_database WHERE datname='${PG_DB}'`,
    ],
    { PGPASSWORD: PG_PASSWORD }
  ).trim();

  if (existing !== "1") {
    console.log(`Creating database '${PG_DB}'...`);
    run(
      pgBin("psql"),
      [
        "-h",
        "127.0.0.1",
        "-p",
        PG_PORT,
        "-U",
        PG_USER,
        "-d",
        "postgres",
        "-c",
        `CREATE DATABASE ${PG_DB} OWNER ${PG_USER};`,
      ],
      { PGPASSWORD: PG_PASSWORD }
    );
  }
  console.log(`Local PostgreSQL ready at postgresql://${PG_USER}:***@127.0.0.1:${PG_PORT}/${PG_DB}`);
}

function stop() {
  if (isRunning()) {
    console.log("Stopping local PostgreSQL cluster...");
    run(pgBin("pg_ctl"), ["-D", PG_DATA_DIR, "-m", "fast", "stop"]);
    console.log("Stopped.");
  } else {
    console.log("Local PostgreSQL cluster is not running.");
  }
}

const cmd = process.argv[2] || "status";
if (cmd === "start") start();
else if (cmd === "stop") stop();
else {
  console.log(isRunning() ? `Running on 127.0.0.1:${PG_PORT}` : "Stopped");
}
