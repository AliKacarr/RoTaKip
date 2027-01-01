'use strict';

// Hesap geçişinden ve kaldırılan özelliklerden kalan, ne sitenin ne de WhatsApp botunun okuduğu
// alanları temizler.
//
//   node scripts/cleanup-legacy-fields.js --dry-run               # yalnız rapor verir
//   node scripts/cleanup-legacy-fields.js --backup=<dosya.json>   # yedeği yazar, sonra temizler
//
// Yaptıkları:
//   - users_<groupId>: userpassword (yalnız hesabında şifre varsa) ve loginStreak (seri hesaptadır) silinir.
//   - usergroups: trackingMode, ceteleReadField, ceteleVisibility silinir.
//   - accounts: migratedFrom silinir.
//   - Üyelikteki username/name kopyası hesaptakinden farklıysa bildirilir; yalnız --sync-copies ile eşitlenir
//     (gruplarda görünen ad değişir).
//   - Grubu silinmiş users_/readingstatuses_/cetele_/announcements_ koleksiyonları kaldırılır; yalnız boşsa
//     ya da içinde süresi dolmuş duyurulardan başka bir şey yoksa.
// Yedekte silinen değerler bulunur; şifre özetleri yazılmaz (hesapta zaten vardır). Tekrar çalıştırılabilir.

require('dotenv').config();

const fs = require('fs');
const { connectDatabase, closeDatabase } = require('../src/server/config/database');
const { isSafeGroupId } = require('../src/server/shared/group-id');

const LEGACY_GROUP_FIELDS = ['trackingMode', 'ceteleReadField', 'ceteleVisibility'];
const GROUP_COLLECTION_PATTERN = /^(users|readingstatuses|cetele|announcements)_(.+)$/;

const dryRun = process.argv.includes('--dry-run');
const syncCopies = process.argv.includes('--sync-copies');
const backupPath = process.argv.find(arg => arg.startsWith('--backup='))?.slice('--backup='.length);

function unsetOf(fields) {
  return { $unset: Object.fromEntries(fields.map(field => [field, ''])) };
}

// Grubu olmayan koleksiyon silinebilir mi? Silinemiyorsa null, silinebiliyorsa içindeki kayıtlar döner.
async function removableOrphanDocs(db, name) {
  const docs = await db.collection(name).find({}).limit(1000).toArray();
  if (!docs.length) return docs;
  const onlyExpired = name.startsWith('announcements_')
    && docs.length < 1000
    && docs.every(doc => doc.expiresAt && doc.expiresAt < new Date());
  return onlyExpired ? docs : null;
}

async function collectPlan(db) {
  const collectionNames = (await db.listCollections({}, { nameOnly: true }).toArray()).map(item => item.name);
  const groups = await db.collection('usergroups').find({}).toArray();
  const groupIds = new Set(groups.map(group => group.groupId));
  const accounts = await db.collection('accounts')
    .find({}, { projection: { username: 1, name: 1, passwordHash: 1, migratedFrom: 1 } }).toArray();
  const accountsById = new Map(accounts.map(account => [String(account._id), account]));

  const plan = { passwords: [], passwordsKept: 0, streaks: [], copies: [], copyConflicts: [], groups: [], migrated: [], orphans: [], orphansKept: [] };

  const memberLists = await Promise.all([...groupIds]
    .filter(groupId => isSafeGroupId(groupId) && collectionNames.includes(`users_${groupId}`))
    .map(async groupId => [groupId, await db.collection(`users_${groupId}`)
      .find({}, { projection: { username: 1, name: 1, userpassword: 1, loginStreak: 1 } }).toArray()]));

  for (const [groupId, members] of memberLists) {
    for (const member of members) {
      const account = accountsById.get(String(member._id));
      if ('loginStreak' in member) plan.streaks.push({ groupId, _id: member._id, loginStreak: member.loginStreak });
      if ('userpassword' in member) {
        if (account?.passwordHash) plan.passwords.push({ groupId, _id: member._id });
        else plan.passwordsKept += 1;
      }
      if (!account || (account.username === member.username && account.name === member.name)) continue;
      const taken = members.some(other => other !== member && other.username === account.username);
      const copy = { groupId, _id: member._id, from: { username: member.username, name: member.name }, to: { username: account.username, name: account.name } };
      (taken ? plan.copyConflicts : plan.copies).push(copy);
    }
  }

  groups.forEach(group => {
    const fields = LEGACY_GROUP_FIELDS.filter(field => field in group);
    if (fields.length) plan.groups.push({ groupId: group.groupId, _id: group._id, values: Object.fromEntries(fields.map(field => [field, group[field]])) });
  });
  accounts.forEach(account => {
    if ('migratedFrom' in account) plan.migrated.push({ _id: account._id, migratedFrom: account.migratedFrom });
  });

  for (const name of collectionNames) {
    const match = GROUP_COLLECTION_PATTERN.exec(name);
    if (!match || groupIds.has(match[2])) continue;
    const docs = await removableOrphanDocs(db, name);
    if (docs) plan.orphans.push({ name, docs });
    else plan.orphansKept.push(name);
  }
  return plan;
}

function printReport(plan) {
  console.log(`\n=== Eski alan temizliği ${dryRun ? '(deneme, yazılmadı)' : ''} ===`);
  console.log(`users_ userpassword:     ${plan.passwords.length} (hesabında şifre olmadığı için kalan: ${plan.passwordsKept})`);
  console.log(`users_ loginStreak:      ${plan.streaks.length}`);
  console.log(`accounts migratedFrom:   ${plan.migrated.length}`);
  plan.groups.forEach(group => console.log(`usergroups ${group.groupId}: ${JSON.stringify(group.values)}`));
  console.log(`Hesaptakinden farklı ad kopyası: ${plan.copies.length} (${syncCopies ? 'eşitlenecek' : 'dokunulmayacak'})`);
  plan.copies.forEach(({ groupId, from, to }) => console.log(`  ${groupId}: ${from.username} / ${from.name} → ${to.username} / ${to.name}`));
  plan.copyConflicts.forEach(({ groupId, to }) => console.log(`  ATLANDI ${groupId}: "${to.username}" grupta başka üyede`));
  plan.orphans.forEach(({ name, docs }) => console.log(`Kaldırılacak koleksiyon: ${name} (${docs.length} kayıt)`));
  plan.orphansKept.forEach(name => console.log(`Dolu olduğu için bırakılan sahipsiz koleksiyon: ${name}`));
}

function writeBackup(plan) {
  const content = JSON.stringify({ createdAt: new Date(), ...plan, passwords: plan.passwords.map(({ groupId, _id }) => ({ groupId, _id })) }, null, 2);
  // wx: var olan bir yedeğin üzerine yazılmaz.
  fs.writeFileSync(backupPath, content, { flag: 'wx' });
  if (JSON.parse(fs.readFileSync(backupPath, 'utf8')).streaks.length !== plan.streaks.length) throw new Error('Yedek doğrulanamadı');
  console.log(`\nYedek yazıldı: ${backupPath}`);
}

async function applyPlan(db, plan) {
  let changed = 0;
  const unsetMembers = async (items, field) => {
    const byGroup = new Map();
    items.forEach(({ groupId, _id }) => byGroup.set(groupId, [...(byGroup.get(groupId) || []), _id]));
    for (const [groupId, ids] of byGroup) {
      changed += (await db.collection(`users_${groupId}`).updateMany({ _id: { $in: ids } }, unsetOf([field]))).modifiedCount;
    }
  };
  await unsetMembers(plan.passwords, 'userpassword');
  await unsetMembers(plan.streaks, 'loginStreak');
  for (const { groupId, _id, to } of syncCopies ? plan.copies : []) {
    changed += (await db.collection(`users_${groupId}`).updateOne({ _id }, { $set: to })).modifiedCount;
  }
  for (const { _id, values } of plan.groups) {
    changed += (await db.collection('usergroups').updateOne({ _id }, unsetOf(Object.keys(values)))).modifiedCount;
  }
  changed += (await db.collection('accounts').updateMany({ _id: { $in: plan.migrated.map(item => item._id) } }, unsetOf(['migratedFrom']))).modifiedCount;

  for (const { name, docs } of plan.orphans) {
    const groupId = GROUP_COLLECTION_PATTERN.exec(name)[2];
    const unchanged = await db.collection(name).countDocuments() === docs.length
      && !(await db.collection('usergroups').findOne({ groupId }, { projection: { _id: 1 } }));
    if (unchanged) await db.collection(name).drop();
    else console.log(`Değiştiği için bırakıldı: ${name}`);
  }
  console.log(`Güncelleme sayısı: ${changed}`);
}

async function main() {
  if (!dryRun && !backupPath) throw new Error('--dry-run ya da --backup=<dosya.json> verin');
  const connection = await connectDatabase();
  const plan = await collectPlan(connection.db);
  printReport(plan);
  if (dryRun) return;
  writeBackup(plan);
  await applyPlan(connection.db, plan);
}

main()
  .catch(error => {
    console.error('Temizlik başarısız:', error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
