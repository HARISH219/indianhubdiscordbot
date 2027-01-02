import { spawnSync } from "node:child_process";
import path from "node:path";

function run(script, args, env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// `prisma generate` validates DATABASE_URL even though it never connects.
// Use a non-routable placeholder only for generation when no database has been
// configured. Next.js does not receive it, so runtime stays in demo mode rather
// than trying to query a fake database.
const prismaEnv = {
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder",
};

run(path.join(process.cwd(), "node_modules", "prisma", "build", "index.js"), ["generate"], prismaEnv);
run(path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), ["build"]);
