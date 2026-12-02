import { assertRuntimeConfig } from "@/lib/config";
import { ensureDataDirs } from "@/lib/store";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    assertRuntimeConfig();
    await ensureDataDirs();
  }
}
