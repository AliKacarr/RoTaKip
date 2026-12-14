'use strict';

// Grup başına kullanıcılardan (users_<groupId>) kişisel hesaplara (accounts) geçiş.
//
//   node scripts/migrate-accounts.js --dry-run   # yalnız rapor verir, hiçbir şey yazmaz
//   node scripts/migrate-accounts.js             # hesapları oluşturur
//   node scripts/migrate-accounts.js --cleanup   # + hesabı oluşmuş üyeliklerden eski şifre özetini,
//                                                #   artık kullanılmayan kişiye özel davet kodlarını (invites)
//                                                #   ve hesaplardaki eski siteRole alanını siler
//
// Gerekli ortam değişkenleri: MONGO_URI, DB_NAME (.env). Çalıştırmadan önce yedek alın.
//
// Her users_<groupId> dokümanı ayrı bir hesap olur; hesap _id'si = doküman _id'si, böylece
// readingstatuses_/cetele_ kayıtlarındaki userId'ler değişmez. Eski kullanıcı adı ve şifre
// (bcrypt özeti olduğu gibi) hesaba geçer; kişi eskisi gibi giriş yapar. Kuralların ayrıntısı:
// src/server/modules/accounts/account-migration.js. Betik tekrar çalıştırılabilir: var olan
// hesaplar yeniden oluşturulmaz, yalnız eksik grup bağlantıları eklenir. users_ dokümanlarındaki
// username hesabın kopyası olarak kalır; eski şifre özeti (userpassword) yalnız --cleanup ile ve
// yalnız aynı _id'li hesabı bu grubu içeren dokümanlardan silinir (hesaba geçmemiş şifre kaybolmaz).
// --cleanup'ı yeni sürüm yayına alındıktan ve betik son kez çalıştırıldıktan sonra kullanın.

require('dotenv').config();

const { connectDatabase, closeDatabase } = require('../src/server/config/database');
const { Account } = require('../src/server/modules/accounts/account.models');
const { buildAccountMigrationPlan } = require('../src/server/modules/accounts/account-migration');
const { UserGroup } = require('../src/server/modules/groups/group.models');
const { isSafeGroupId } = require('../src/server/shared/group-id');

const INSERT_BATCH_SIZE = 500;

async function collectionExists(db, name) {
  return (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0;
}

async function loadGroups(db) {
  const groups = await UserGroup.find({}).select('groupId createdAt').sort({ createdAt: 1 }).lean();
  const result = [];
  const skipped = [];
  for (const group of groups) {
    if (!isSafeGroupId(group.groupId)) {
      skipped.push(group.groupId);
      continue;
    }
    const name = `users_${group.groupId}`;
    const users = await collectionExists(db, name)
      ? await db.collection(name).find({}, {
        projection: { name: 1, profileImage: 1, username: 1, userpassword: 1, authority: 1, lastLoginDate: 1 }
      }).toArray()
      : [];
    result.push({ groupId: group.groupId, createdAt: group.createdAt, users });
  }
  return { groups: result, skipped };
}

function printReport(plan, skippedGroups) {
  const { stats } = plan;
  console.log('\n=== Hesap geçişi raporu ===');
  console.log(`Üyelik dokümanı:            ${stats.members}`);
  console.log(`Oluşturulacak hesap:        ${stats.newAccounts}`);
  console.log(`Var olan hesaba grup ekleme: ${plan.groupAdditions.length}`);
  console.log(`Şifresi olmayan:            ${stats.withoutPassword}`);
  console.log(`Hiç giriş yapmamış:         ${stats.neverLoggedIn}`);
  if (skippedGroups.length) console.log(`Geçersiz kimlikli grup (atlandı): ${skippedGroups.join(', ')}`);
  if (plan.renamed.length) {
    console.log(`\nKullanıcı adı değişenler (${plan.renamed.length}):`);
    plan.renamed.forEach(item => console.log(`  ${item.groupId} · ${item.accountId}: ${item.from ?? '(yok)'} → ${item.to}`));
  }
  if (plan.sharedIds.length) {
    console.log(`\nBirden çok grupta aynı _id (tek hesap olarak birleşti) (${plan.sharedIds.length}):`);
    plan.sharedIds.forEach(item => console.log(`  ${item.accountId} → ${item.groupId}`));
  }
}

async function applyPlan(db, plan) {
  await Account.createIndexes();

  let inserted = 0;
  for (let index = 0; index < plan.accountsToInsert.length; index += INSERT_BATCH_SIZE) {
    const batch = plan.accountsToInsert.slice(index, index + INSERT_BATCH_SIZE);
    try {
      const result = await Account.collection.insertMany(batch, { ordered: false });
      inserted += result.insertedCount;
    } catch (error) {
      inserted += error?.result?.insertedCount || 0;
      const writeErrors = error?.writeErrors || [];
      if (!writeErrors.length) throw error;
      writeErrors.forEach(writeError => {
        const failed = batch[writeError.index];
        console.error(`  HATA: ${failed?._id} (${failed?.username}) eklenemedi: ${writeError.errmsg || writeError.message}`);
      });
    }
  }

  for (const { accountId, groupId, joinedAt } of plan.groupAdditions) {
    await Account.updateOne(
      { _id: accountId, 'groups.groupId': { $ne: groupId } },
      { $push: { groups: { groupId, joinedAt } } }
    );
  }

  // Kullanıcı adı değişenlerin gruptaki kopyası da güncellenir.
  for (const { accountId, groupId, to } of plan.renamed) {
    try {
      const account = await Account.findById(accountId).select('_id').lean();
      if (account) await db.collection(`users_${groupId}`).updateOne({ _id: account._id }, { $set: { username: to } });
    } catch (error) {
      console.error(`  Uyarı: ${groupId} · ${accountId} kopya kullanıcı adı güncellenemedi: ${error.message}`);
    }
  }

  console.log(`\nEklenen hesap: ${inserted} / ${plan.accountsToInsert.length}`);
}

// Hesaba geçmiş üyeliklerdeki eski şifre özetini siler; dryRun'da yalnız sayar.
async function cleanupLegacyPasswords(db, groups, dryRun) {
  let removed = 0;
  let kept = 0;
  for (const { groupId, users } of groups) {
    const withPassword = users.filter(user => user.userpassword).map(user => user._id);
    if (!withPassword.length) continue;
    const migrated = await Account.find({ _id: { $in: withPassword }, 'groups.groupId': groupId }).select('_id').lean();
    kept += withPassword.length - migrated.length;
    if (!migrated.length) continue;
    if (dryRun) {
      removed += migrated.length;
      continue;
    }
    const result = await db.collection(`users_${groupId}`).updateMany(
      { _id: { $in: migrated.map(account => account._id) } },
      { $unset: { userpassword: '' } }
    );
    removed += result.modifiedCount;
  }
  console.log(`\nEski şifre özeti ${dryRun ? 'silinecek' : 'silinen'}: ${removed} · hesaba geçmediği için kalan: ${kept}`);

  // Kişiye özel eski davet kodları (/api/create-invite) hesaplı sistemde kullanılmıyor; yerini group_links aldı.
  if (await collectionExists(db, 'invites')) {
    const count = await db.collection('invites').countDocuments();
    if (!dryRun) await db.collection('invites').drop();
    console.log(`Eski davet kodu koleksiyonu (invites) ${dryRun ? 'silinecek' : 'silindi'}: ${count} kayıt`);
  }

  // siteRole kaldırıldı: site yönetimi yalnız SITE_ACTIVITY_ADMIN_GROUP_ID grubunun yöneticilerine açık.
  const withSiteRole = { siteRole: { $exists: true } };
  const siteRoleCount = dryRun
    ? await Account.collection.countDocuments(withSiteRole)
    : (await Account.collection.updateMany(withSiteRole, { $unset: { siteRole: '' } })).modifiedCount;
  console.log(`Hesaplardaki eski siteRole alanı ${dryRun ? 'silinecek' : 'silinen'}: ${siteRoleCount}`);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const cleanup = process.argv.includes('--cleanup');

  const connection = await connectDatabase();
  const db = connection.db || connection.connection?.db;
  try {
    const { groups, skipped } = await loadGroups(db);
    const existingAccounts = await Account.find({}).select('_id usernameLower groups.groupId').lean();
    const plan = buildAccountMigrationPlan({ groups, existingAccounts });
    printReport(plan, skipped);
    if (dryRun) {
      if (cleanup) await cleanupLegacyPasswords(db, groups, true);
      console.log('\n--dry-run: hiçbir şey yazılmadı.');
      return;
    }
    await applyPlan(db, plan);
    if (cleanup) await cleanupLegacyPasswords(db, groups, false);
  } finally {
    await closeDatabase();
  }
}

main().catch(error => {
  console.error('Hesap geçişi başarısız:', error);
  process.exitCode = 1;
});
