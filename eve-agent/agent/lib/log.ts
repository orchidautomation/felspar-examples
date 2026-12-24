import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

// One JSON line per entry, in .data/ beside package.json.
export async function appendLine(file: string, entry: object) {
  const folder = path.join(process.cwd(), ".data");
  await mkdir(folder, { recursive: true });
  await appendFile(
    path.join(folder, file),
    `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`
  );
}
