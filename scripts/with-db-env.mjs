#!/usr/bin/env node
// Runs a command with a normalized DATABASE_URL in its environment.
//
//   node scripts/with-db-env.mjs <command...>          -> primary database (DATABASE_URL / DB_*)
//   node scripts/with-db-env.mjs --test <command...>   -> isolated test database (TEST_DATABASE_URL / TEST_DB_*)
//
// --test refuses to run if the test database resolves to the same host/schema as the primary one.
// Connection strings are never printed.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DatabaseUrlError,
  databaseIdentity,
  resolveDatabaseUrl,
  resolveTestDatabaseUrl,
} from "../lib/database-url.mjs";

function loadDotEnv(file) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8").replace(/^﻿/, "");
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    const [, key, rawValue] = m;
    if (process.env[key] !== undefined) continue; // real environment wins
    let value = rawValue;
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const args = process.argv.slice(2);
const testMode = args[0] === "--test";
const command = testMode ? args.slice(1) : args;
if (command.length === 0) {
  console.error("Usage: node scripts/with-db-env.mjs [--test] <command...>");
  process.exit(2);
}

loadDotEnv(".env.local");
loadDotEnv(".env");

const env = { ...process.env };
try {
  if (testMode) {
    const testUrl = resolveTestDatabaseUrl(env);
    let primaryIdentity = null;
    try {
      primaryIdentity = databaseIdentity(resolveDatabaseUrl(env));
    } catch {
      primaryIdentity = null;
    }
    const testIdentity = databaseIdentity(testUrl);
    if (primaryIdentity && primaryIdentity === testIdentity) {
      console.error(
        "Refusing to run: the test database is the same as the primary database. Point TEST_DATABASE_URL at a separate, empty schema."
      );
      process.exit(3);
    }
    env.DATABASE_URL = testUrl;
    env.ORBIT_TEST_DATABASE = "1";
    console.error(`[with-db-env] using isolated test database (schema: ${testIdentity.split("/").pop()})`);
  } else {
    try {
      env.DATABASE_URL = resolveDatabaseUrl(env);
    } catch (err) {
      // Allow commands that don't need a database (e.g. `next dev` for public pages) to start.
      if (!(err instanceof DatabaseUrlError)) throw err;
      console.error(`[with-db-env] warning: ${err.message}`);
    }
  }
} catch (err) {
  if (err instanceof DatabaseUrlError) {
    console.error(`[with-db-env] ${err.message}`);
    process.exit(2);
  }
  throw err;
}

const child = spawn(command.join(" "), { stdio: "inherit", shell: true, env });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
