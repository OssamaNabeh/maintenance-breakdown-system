/**
 * ============================================================================
 * سكريبت الاستقبال التلقائي للنسخ الاحتياطية على Google Drive
 * Maintenance & Breakdown System — Automated Daily Excel Backup Receiver
 * ============================================================================
 *
 * خطوات التفعيل (مرة واحدة فقط في دقيقتين):
 * 1. افتح Google Drive -> اعمل فولدر جديد (مثلاً باسم: Maintenance-Backups) وافتحه.
 * 2. انسخ الـ ID بتاع الفولدر من آخر الرابط فوق في المتصفح:
 *    https://drive.google.com/drive/folders/XXXXXXXXXXXXXXX  <-- الجزء ده هو الـ FOLDER_ID
 * 3. افتح https://script.google.com -> اضغط "New project" (مشروع جديد).
 * 4. امسح أي كود موجود والزق الكود ده بالكامل، وحط الـ FOLDER_ID وكلمة سر قوية في BACKUP_KEY تحت.
 * 5. اضغط زر الحفظ (Save 💾)، وبعدين فوق على اليمين اضغط:
 *    Deploy -> New deployment -> اضغط أيقونة الترس ⚙️ واختار "Web app"
 *    - Execute as: Me (حسابك أنت)
 *    - Who has access: Anyone (مهم جداً عشان GitHub Actions يقدر يبعتله، والتأمين شغال بالـ BACKUP_KEY)
 * 6. اضغط Deploy -> وافق على الصلاحيات (Authorize access -> Advanced -> Go to project -> Allow).
 * 7. انسخ الرابط اللي هيظهرلك (Web app URL اللي بينتهي بـ /exec) وحطه في GitHub Secrets باسم DRIVE_WEBHOOK_URL.
 */

const FOLDER_ID = 'PUT_YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE';
const BACKUP_KEY = 'PUT_A_STRONG_SECRET_KEY_HERE';

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Empty request payload' });
    }

    const body = JSON.parse(e.postData.contents);
    if (!BACKUP_KEY || body.key !== BACKUP_KEY) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid DRIVE_BACKUP_KEY' });
    }

    const folder = DriveApp.getFolderById(FOLDER_ID);
    const filename = String(body.filename || ('Maintenance-Backup-' + new Date().toISOString().slice(0, 10) + '.xlsx'));
    const mimeType = String(body.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const bytes = Utilities.base64Decode(body.base64);
    const blob = Utilities.newBlob(bytes, mimeType, filename);

    // لو اتشغل أكتر من مرة في نفس اليوم، يستبدل نسخة نفس اليوم بدل ما يكررها
    const existing = folder.getFilesByName(filename);
    while (existing.hasNext()) {
      existing.next().setTrashed(true);
    }

    const file = folder.createFile(blob);
    if (body.summary) {
      file.setDescription(
        'Backup: ' + (body.summary.timestamp || '') +
        ' | Breakdowns: ' + (body.summary.breakdowns || 0) +
        ' | DaysOff Months: ' + (body.summary.days_off_months || 0)
      );
    }

    // تنظيف تلقائي للنسخ الأقدم من عدد أيام الاحتفاظ (الافتراضي 90 يوم) عشان المساحة ما تتمليش
    const retentionDays = Math.max(1, Number(body.retentionDays || 90));
    const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    let deletedOldCount = 0;

    const allFiles = folder.getFiles();
    while (allFiles.hasNext()) {
      const f = allFiles.next();
      const name = f.getName();
      if (name.indexOf('Maintenance-Backup-') === 0 && f.getDateCreated().getTime() < cutoffMs) {
        f.setTrashed(true);
        deletedOldCount++;
      }
    }

    return jsonResponse({
      ok: true,
      fileId: file.getId(),
      fileName: file.getName(),
      fileUrl: file.getUrl(),
      deletedOldCount: deletedOldCount,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
