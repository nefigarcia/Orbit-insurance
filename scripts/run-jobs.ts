// Processes due notification and AI-call jobs once (for local use or an external scheduler).
import { runDueJobs } from "../lib/jobs";
import { prisma } from "../lib/db";

runDueJobs()
  .then((summary) => console.log(JSON.stringify(summary)))
  .finally(() => prisma.$disconnect());
