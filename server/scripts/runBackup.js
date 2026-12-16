import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../src/db.js';
import { generateBackupWorkbook } from '../src/backupWorkbook.js';

async function postToGoogleAppsScript(webhookUrl, payload) {
  // Google Apps Script Web Apps respond to POST with a 302 redirect to script.googleusercontent.com
  // where the response JSON is retrieved via GET on the Location URL.
  const firstRes = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'manual',
  });

  let finalRes = firstRes;
  if ([301, 302, 303, 307, 308].includes(firstRes.status)) {
    const loc = firstRes.headers.get('location');
    if (!loc) {
      throw new Error(`Google Apps Script returned HTTP ${firstRes.status} without a Location header.`);
    }
    finalRes = await fetch(loc, { method: 'GET', redirect: 'follow' });
  }

  const text = await finalRes.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(
      `Unexpected response from Google Drive webhook (HTTP ${finalRes.status}). Make sure Web App access is set to "Anyone": ${text.slice(0, 240)}`
    );
  }

  if (!finalRes.ok || !json.ok) {
    throw new Error(`Google Drive upload failed: ${json.error || finalRes.statusText}`);
  }
  return json;
}

async function main() {
  const requireCloud = process.env.REQUIRE_DRIVE_UPLOAD === 'true';
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const webhookUrl = (process.env.DRIVE_WEBHOOK_URL || '').trim();
  const backupKey = (process.env.DRIVE_BACKUP_KEY || '').trim();
  const retentionDays = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS || 60) || 60);

  if (requireCloud) {
    const missing = [];
    if (!dbUrl) missing.push('DATABASE_URL');
    if (!webhookUrl) missing.push('DRIVE_WEBHOOK_URL');
    if (!backupKey) missing.push('DRIVE_BACKUP_KEY');
    if (missing.length > 0) {
      console.error(`❌ Missing required GitHub Repository Secrets: ${missing.join(', ')}`);
      console.error('Add them in GitHub -> Settings -> Secrets and variables -> Actions -> New repository secret.');
      process.exit(1);
    }
  }

  // Optional --out <directory> flag for local disk saving
  const outIdx = process.argv.indexOf('--out');
  const outDir = outIdx >= 0 && process.argv[outIdx + 1] ? process.argv[outIdx + 1] : process.env.BACKUP_OUT_DIR || '';

  console.log(`🔄 Connecting to ${dbUrl ? 'Cloud PostgreSQL (Supabase)' : 'Local SQLite'}...`);
  const db = await getDb();

  try {
    const { buf, filename, summary } = await generateBackupWorkbook(db);
    console.log(`✅ Generated ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    console.log(
      `📊 Summary: ${summary.breakdowns} active breakdowns | ${summary.plants} plants | ${summary.machines} machines | ${summary.technicians} technicians | ${summary.days_off_months} days-off months | ${summary.duplicate_notes} action plans`
    );

    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      const fullPath = path.resolve(outDir, filename);
      fs.writeFileSync(fullPath, buf);
      console.log(`💾 Saved local copy to: ${fullPath}`);
    }

    if (webhookUrl) {
      console.log(`☁️  Uploading ${filename} to Google Drive (retention: ${retentionDays} days)...`);
      const result = await postToGoogleAppsScript(webhookUrl, {
        key: backupKey,
        filename,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        base64: buf.toString('base64'),
        retentionDays,
        summary,
      });
      console.log(`🎉 Uploaded to Google Drive successfully!`);
      if (result.fileUrl) console.log(`🔗 File URL: ${result.fileUrl}`);
      if (typeof result.deletedOldCount === 'number' && result.deletedOldCount > 0) {
        console.log(`🧹 Cleaned up ${result.deletedOldCount} expired backup(s) older than ${retentionDays} days.`);
      }
    } else {
      console.log('ℹ️  DRIVE_WEBHOOK_URL not set; skipping Google Drive upload.');
    }
  } finally {
    if (db.pool) {
      await db.pool.end();
    }
  }
}

main().catch((err) => {
  console.error('❌ Backup failed:', err.message || err);
  process.exit(1);
});
