// Prepare an ephemeral Wrangler config for the existing production Worker.
import { readFileSync, writeFileSync } from 'node:fs';

const id = process.env.D1_DATABASE_ID?.trim();
if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id ?? '')) {
  throw new Error('Set D1_DATABASE_ID to the existing D1 database UUID before deploying.');
}
const template = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const marker = 'database_id = "REPLACE_WITH_YOUR_D1_ID"';
if (template.split(marker).length !== 2 ||
    !/^name = "xiaomiev-cf"$/m.test(template) ||
    !/^database_name = "xiaomiev-cf-db"$/m.test(template) ||
    !/^binding = "DB"$/m.test(template)) {
  throw new Error('Check the Worker and D1 bindings in wrangler.toml before deploying.');
}
const output = new URL('../wrangler.production.toml', import.meta.url);
const config = template.replace(marker, 'database_id = "' + id + '"');
writeFileSync(output, config, { mode: 0o600 });
