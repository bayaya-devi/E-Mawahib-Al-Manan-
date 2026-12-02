import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const [outputDirectory] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apiKeysFile = process.env.SUPABASE_API_KEYS_FILE;
if (!key && apiKeysFile) {
  const response = await readFile(apiKeysFile, "utf8");
  const payload = JSON.parse(response.slice(response.indexOf("[")));
  key = payload.find((entry) => entry.name === "service_role")?.api_key;
  await rm(apiKeysFile, { force: true });
}
if (!outputDirectory || !url || !key) throw new Error("output directory, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
await mkdir(path.join(outputDirectory, "storage"), { recursive: true });
const { data: buckets, error } = await client.storage.listBuckets();
if (error) throw error;
const manifest = [];
const excludedBuckets = new Set((process.env.BACKUP_STORAGE_EXCLUDE_BUCKETS ?? "").split(",").map((name) => name.trim()).filter(Boolean));
for (const bucket of buckets ?? []) if (!excludedBuckets.has(bucket.name)) await downloadFolder(bucket.name, "");
await writeFile(path.join(outputDirectory, "storage-manifest.json"), JSON.stringify(manifest, null, 2));

async function downloadFolder(bucket, prefix) {
  for (let offset = 0; ; offset += 1000) {
    const { data, error: listError } = await client.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (listError) throw listError;
    for (const entry of data ?? []) {
      const objectPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!entry.id) { await downloadFolder(bucket, objectPath); continue; }
      const { data: blob, error: downloadError } = await client.storage.from(bucket).download(objectPath);
      if (downloadError) throw downloadError;
      const target = path.join(outputDirectory, "storage", bucket, ...objectPath.split("/"));
      await mkdir(path.dirname(target), { recursive: true });
      const content = Buffer.from(await blob.arrayBuffer());
      await writeFile(target, content);
      manifest.push({ bucket, path: objectPath, size: content.byteLength, sha256: createHash("sha256").update(content).digest("hex") });
    }
    if ((data ?? []).length < 1000) break;
  }
}
