'use strict';

// Hesap başına grup kurma sınırı (group.routes.js MAX_GROUPS_PER_ACCOUNT) için tek seferlik doldurma:
// kurucusu kayıtlı olmayan (createdByAccountId boş) her gruba, o grubun EN ESKİ yöneticisini kurucu yazar.
//
//   node scripts/backfill-group-creators.js --dry-run   # yalnız rapor verir
//   node scripts/backfill-group-creators.js             # yazar
//
// "En eski": users_<groupId> içindeki admin yetkili üyeler arasında joinedAt'i (yoksa _id'nin oluşturulma
// zamanı) en küçük olan. Hesabı olmayan (account _id'si bulunmayan) üyeler atlanır. Tekrar çalıştırılabilir:
// zaten kurucusu olan gruplara dokunmaz. Yeni kurulan gruplar kurucuyu kendiliğinden yazar.

require('dotenv').config();

const { connectDatabase, closeDatabase } = require('../src/server/config/database');
const { Account } = require('../src/server/modules/accounts/account.models');
const { UserGroup } = require('../src/server/modules/groups/group.models');
const { isSafeGroupId } = require('../src/server/shared/group-id');

const dryRun = process.argv.includes('--dry-run');

function joinTime(member) {
  const joined = member.joinedAt ? new Date(member.joinedAt).getTime() : NaN;
  if (Number.isFinite(joined)) return joined;
  return typeof member._id?.getTimestamp === 'function' ? member._id.getTimestamp().getTime() : Infinity;
}

async function main() {
  const connection = await connectDatabase();
  const db = connection.db || connection.connection?.db;
  const groups = await UserGroup.find({ $or: [{ createdByAccountId: null }, { createdByAccountId: { $exists: false } }] })
    .select('groupId groupName').lean();
  const perAccount = new Map();
  const noAdmin = [];
  let updated = 0;

  for (const group of groups) {
    if (!isSafeGroupId(group.groupId)) continue;
    const admins = await db.collection(`users_${group.groupId}`).find({ authority: 'admin' }).toArray();
    const sorted = admins.sort((a, b) => joinTime(a) - joinTime(b));
    let chosen = null;
    for (const admin of sorted) {
      if (await Account.exists({ _id: admin._id })) {
        chosen = admin;
        break;
      }
    }
    if (!chosen) {
      noAdmin.push(group.groupId);
      continue;
    }
    const accountId = String(chosen._id);
    perAccount.set(accountId, (perAccount.get(accountId) || 0) + 1);
    if (!dryRun) await UserGroup.updateOne({ _id: group._id }, { createdByAccountId: accountId });
    updated += 1;
  }

  console.log(`\n=== Grup kurucusu ${dryRun ? '(deneme, yazılmadı)' : 'yazıldı'} ===`);
  console.log(`Kurucusu boş grup:  ${groups.length}`);
  console.log(`Kurucu atanan:      ${updated}`);
  console.log(`Yöneticisi/hesabı bulunamayan: ${noAdmin.length}${noAdmin.length ? ` → ${noAdmin.join(', ')}` : ''}`);
  const heavy = [...perAccount.entries()].filter(([, count]) => count >= 10);
  console.log(`10 ve üzeri grubu olan hesap: ${heavy.length}`);
  const top = [...perAccount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [accountId, count] of top) {
    const account = await Account.findById(accountId).select('username').lean();
    console.log(`  ${account?.username || accountId}: ${count} grup`);
  }
}

main()
  .catch(error => {
    console.error('Doldurma başarısız:', error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
