// Agency-controlled staff provisioning (there is no public registration).
//
//   npm run staff:create -- --email trent@example.com --name "Trent" --role ADMIN
//   npm run staff:create -- --email trent@example.com --reset-password
//   npm run staff:create -- --email someone@example.com --deactivate
//
// The password is read from STAFF_PASSWORD if set, otherwise prompted (min 12 characters).

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function readPassword(): Promise<string> {
  if (process.env.STAFF_PASSWORD) return process.env.STAFF_PASSWORD;
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  const pw = await rl.question("Password (min 12 chars): ");
  rl.close();
  return pw;
}

async function main() {
  const email = arg("email")?.toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("--email is required");
  const prisma = new PrismaClient();
  try {
    if (flag("deactivate")) {
      await prisma.staffUser.update({ where: { email }, data: { active: false } });
      console.log("Staff account deactivated.");
      return;
    }
    const password = await readPassword();
    if (password.length < 12) throw new Error("Password must be at least 12 characters");
    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await prisma.staffUser.findUnique({ where: { email } });
    if (existing) {
      if (!flag("reset-password")) throw new Error("Account exists. Use --reset-password to change its password.");
      await prisma.staffUser.update({ where: { email }, data: { passwordHash, active: true } });
      console.log("Password reset; account active.");
      return;
    }
    const role = (arg("role") ?? "AGENT").toUpperCase();
    if (role !== "ADMIN" && role !== "AGENT") throw new Error("--role must be ADMIN or AGENT");
    await prisma.staffUser.create({
      data: { email, name: arg("name") ?? email.split("@")[0], passwordHash, role },
    });
    console.log(`Staff account created (${role}).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
