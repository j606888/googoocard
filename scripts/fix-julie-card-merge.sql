-- 一次性修資料（2026-11-30）：Julie（student 100）Lambada fast track 11/27 那筆出席（扣 2 格）。
--
-- 當時沒有「合併課卡」，用了變通辦法：#A0066 剩 1 堂手動停用、#A0107 單堂轉成 #A0112 再停用、
-- 另買一張 $0、2 堂的 #A0113 來扣。結果這堂收入算成 $0，#A0113 還被算成一筆「購買」。
--
-- 改成跟新的合併功能一樣的形狀：#A0066 ＋ #A0107 → 合併成 #A0113（2 堂、帶入價值 $800）。
--   - #A0113：origin CONVERSION、finalPrice 800、合併備註；出席紀錄本來就掛在它上面，不用動
--   - #A0066、#A0107：convertedToId → #A0113，備註寫「已合併到 #A0113」
--   - #A0112（中間那張轉換卡，沒扣過）刪掉，連同它的「課卡轉換」動態
--   - #A0113 的「購買課卡」動態改成「課卡合併」
--
-- 每一步都先檢查現況，跟 2026-11-30 查到的不一樣就整筆中止、什麼都不改。
-- 跑法見交接紀錄（預覽：最後是 ROLLBACK；正式：把最後一行改成 COMMIT）。

\set ON_ERROR_STOP on
BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM "StudentCard" WHERE
        (id = 497 AND "studentId" = 100 AND "serialNumber" = 66  AND "remainingSessions" = 1 AND "expiredAt" IS NOT NULL AND "convertedToId" IS NULL) OR
        (id = 630 AND "studentId" = 100 AND "serialNumber" = 107 AND "remainingSessions" = 1 AND "finalPrice" = 400 AND "convertedToId" = 635) OR
        (id = 635 AND "studentId" = 100 AND "serialNumber" = 112 AND origin = 'CONVERSION' AND "expiredAt" IS NOT NULL) OR
        (id = 636 AND "studentId" = 100 AND "serialNumber" = 113 AND origin = 'PURCHASE' AND "finalPrice" = 0 AND "totalSessions" = 2 AND "remainingSessions" = 0)
     ) <> 4 THEN
    RAISE EXCEPTION '課卡現況跟預期不同，中止';
  END IF;
  IF EXISTS (SELECT 1 FROM "AttendanceRecord" WHERE "studentCardId" = 635) THEN
    RAISE EXCEPTION '#A0112 有出席紀錄，中止';
  END IF;
  IF (SELECT count(*) FROM "AttendanceRecord" WHERE "studentCardId" = 636) <> 1 THEN
    RAISE EXCEPTION '#A0113 的出席紀錄不是剛好一筆，中止';
  END IF;
END $$;

UPDATE "StudentCard" SET "convertedToId" = 636,
  note = '已合併到 #A0113「Zouk 8堂」2 堂（這張剩 1 堂），故停用。',
  "updatedAt" = now()
WHERE id = 630;

UPDATE "StudentCard" SET "convertedToId" = 636,
  note = CASE WHEN note IS NULL OR note = '' THEN '' ELSE note || E'\n' END
         || '已合併到 #A0113「Zouk 8堂」2 堂（這張剩 1 堂），故停用。',
  "updatedAt" = now()
WHERE id = 497;

UPDATE "StudentCard" SET origin = 'CONVERSION', "finalPrice" = 800, "paymentMethod" = NULL,
  note = '由 #A0066「Zouk 8堂」剩 1 堂、#A0107「Zouk單堂」剩 1 堂合併而來。',
  "updatedAt" = now()
WHERE id = 636;

DELETE FROM "Event" WHERE id = 2904 AND "resourceType" = 'studentCard' AND "resourceId" = 635;
DELETE FROM "StudentCard" WHERE id = 635;

UPDATE "Event" SET title = '課卡合併', description = '#A0066、#A0107 合併為 #A0113「Zouk 8堂」2 堂'
WHERE id = 2905 AND "resourceType" = 'studentCard' AND "resourceId" = 636;

-- 改完的樣子
SELECT id, "serialNumber" sn, "totalSessions" tot, "remainingSessions" rem, "finalPrice" fp, origin,
       "expiredAt"::date exp, "convertedToId" conv, note
FROM "StudentCard" WHERE "studentId" = 100 ORDER BY id;
SELECT id, title, description FROM "Event" WHERE id IN (2904, 2905, 2906);

ROLLBACK;
