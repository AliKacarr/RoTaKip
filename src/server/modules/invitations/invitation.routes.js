'use strict';

const mongoose = require('mongoose');

const { requireSameOrigin } = require('../../middleware/same-origin');
const { usernameKey } = require('../accounts/account-username');
const { normalizeInviteCode } = require('./invite-code');

const SEARCH_LIMIT = 10;
const SEARCH_MIN_LENGTH = 3;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 3.4. DAVETLER VE GRUP LİNKİ
// Yönetici var olan hesapları kullanıcı adıyla davet eder ya da gruba süreli bir link verir.
// Kural ayrıntıları: invitation.service.js.
function registerInvitationRoutes(app, dependencies) {
  const {
    Account,
    AccountError,
    GROUP_LINK_DURATIONS,
    GroupInvitation,
    GroupLink,
    JoinRequest,
    UserGroup,
    invitationService,
    inviteCodeLimiter,
    isSafeGroupId,
    requireAccount,
    requireGroupAdmin
  } = dependencies;

  function sendError(res, error, fallbackMessage) {
    if (error instanceof AccountError) return res.status(error.status).json({ code: error.code, error: error.message });
    console.error(fallbackMessage, error);
    return res.status(500).json({ error: fallbackMessage });
  }

  function linkResponse(link) {
    if (!link) return { link: null };
    return {
      link: {
        code: link.code,
        url: `/katil/${link.code}`,
        createdAt: link.createdAt,
        expiresAt: link.expiresAt,
        expired: invitationService.isLinkExpired(link),
        uses: link.uses || 0
      }
    };
  }

  // Yöneticinin davet edeceği kişiyi araması: kullanıcı adının tamamı ya da başı (en az 3 harf).
  // Yalnız ad, kullanıcı adı ve profil resmi döner; gruptaki durum (üye/davetli/istekli) eklenir.
  app.get('/api/account/search', requireGroupAdmin, async (req, res) => {
    try {
      const groupId = req.auth.groupId;
      const query = usernameKey(typeof req.query.q === 'string' ? req.query.q.replace(/^@/, '') : '');
      if (query.length < SEARCH_MIN_LENGTH) return res.json({ results: [] });
      const accounts = await Account.find({ usernameLower: { $regex: `^${escapeRegex(query)}` } })
        .select('_id username name profileImage usernameLower')
        .sort({ usernameLower: 1 })
        .limit(SEARCH_LIMIT)
        .lean();
      accounts.sort((a, b) => Number(b.usernameLower === query) - Number(a.usernameLower === query));
      const results = await Promise.all(accounts.map(async account => {
        const status = await invitationService.membershipStatus(groupId, account._id);
        let state = null;
        if (status.member) state = status.member.active ? 'member' : 'passive';
        else if (status.invitation) state = 'invited';
        else if (status.request) state = 'requested';
        return {
          _id: String(account._id),
          username: account.username,
          name: account.name || account.username,
          profileImage: account.profileImage || '/images/default.png',
          state
        };
      }));
      res.json({ results });
    } catch (error) {
      sendError(res, error, 'Kullanıcı aranamadı');
    }
  });

  app.get('/api/groups/:groupId/invitations', requireGroupAdmin, async (req, res) => {
    try {
      const invitations = await GroupInvitation.find({ groupId: req.params.groupId }).sort({ createdAt: -1 }).lean();
      const ids = invitations.map(item => item.accountId).filter(id => mongoose.Types.ObjectId.isValid(id));
      const accounts = await Account.find({ _id: { $in: ids } }).select('_id username name profileImage').lean();
      const byId = new Map(accounts.map(account => [String(account._id), account]));
      res.json({
        invitations: invitations.filter(item => byId.has(item.accountId)).map(item => {
          const account = byId.get(item.accountId);
          return {
            _id: String(item._id),
            accountId: item.accountId,
            username: account.username,
            name: account.name || account.username,
            profileImage: account.profileImage || '/images/default.png',
            createdAt: item.createdAt
          };
        })
      });
    } catch (error) {
      sendError(res, error, 'Davetler alınamadı');
    }
  });

  // Davet: kişi zaten aktif üyeyse hata; isteği bekliyorsa doğrudan üye yapılır.
  app.post('/api/groups/:groupId/invitations', requireSameOrigin, requireGroupAdmin, async (req, res) => {
    try {
      const { groupId } = req.params;
      const accountId = String(req.body?.accountId || '');
      if (!mongoose.Types.ObjectId.isValid(accountId)) return res.status(400).json({ error: 'Geçersiz kullanıcı' });
      const account = await Account.findById(accountId).lean();
      if (!account) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });

      const status = await invitationService.membershipStatus(groupId, accountId);
      if (status.member?.active) return res.status(409).json({ code: 'ALREADY_MEMBER', error: 'Bu kişi zaten grubun üyesi' });
      if (status.member && !status.member.active) {
        return res.status(409).json({ code: 'PASSIVE_MEMBER', error: 'Bu kişi grupta pasif üye; Üyeler listesinden aktif yapabilirsiniz' });
      }
      if (status.request) {
        await invitationService.joinGroup(groupId, account);
        return res.json({ success: true, joined: true, message: `${account.name || account.username} isteği olduğu için gruba eklendi` });
      }

      const inviter = await Account.findById(req.auth.accountId).select('name username').lean();
      await GroupInvitation.findOneAndUpdate(
        { groupId, accountId },
        {
          $set: { invitedBy: req.auth.accountId, invitedByName: inviter?.name || inviter?.username || '' },
          $setOnInsert: { createdAt: new Date(), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) }
        },
        { upsert: true }
      );
      res.json({ success: true, invited: true, message: `${account.name || account.username} davet edildi` });
    } catch (error) {
      sendError(res, error, 'Davet gönderilemedi');
    }
  });

  app.delete('/api/groups/:groupId/invitations/:invitationId', requireSameOrigin, requireGroupAdmin, async (req, res) => {
    try {
      const { groupId, invitationId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(invitationId)) return res.status(400).json({ error: 'Geçersiz davet' });
      await GroupInvitation.deleteOne({ _id: invitationId, groupId });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error, 'Davet geri çekilemedi');
    }
  });

  // Kişinin bekleyen davetleri ve katılma istekleri (Sayfam).
  app.get('/api/account/pending', requireAccount, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const accountId = String(req.account._id);
      const [invitations, requests] = await Promise.all([
        GroupInvitation.find({ accountId }).sort({ createdAt: -1 }).limit(30).lean(),
        JoinRequest.find({ accountId, status: 'pending' }).sort({ createdAt: -1 }).limit(30).lean()
      ]);
      const groupIds = [...new Set([...invitations, ...requests].map(item => item.groupId))];
      const groups = await UserGroup.find({ groupId: { $in: groupIds } }).select('groupId groupName groupImage').lean();
      const byId = new Map(groups.map(group => [group.groupId, group]));
      const withGroup = item => {
        const group = byId.get(item.groupId);
        return group ? { groupId: group.groupId, groupName: group.groupName, groupImage: group.groupImage || null } : null;
      };
      res.json({
        invitations: invitations.filter(item => byId.has(item.groupId)).map(item => ({
          _id: String(item._id),
          ...withGroup(item),
          invitedByName: item.invitedByName || '',
          createdAt: item.createdAt
        })),
        requests: requests.filter(item => byId.has(item.groupId)).map(item => ({
          _id: String(item._id),
          ...withGroup(item),
          createdAt: item.createdAt
        }))
      });
    } catch (error) {
      sendError(res, error, 'Bekleyen davetler alınamadı');
    }
  });

  async function findOwnInvitation(req, res) {
    const { invitationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(invitationId)) {
      res.status(400).json({ error: 'Geçersiz davet' });
      return null;
    }
    const invitation = await GroupInvitation.findOne({ _id: invitationId, accountId: String(req.account._id) }).lean();
    if (!invitation) res.status(404).json({ error: 'Davet bulunamadı ya da süresi dolmuş' });
    return invitation;
  }

  app.post('/api/account/invitations/:invitationId/accept', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const invitation = await findOwnInvitation(req, res);
      if (!invitation) return undefined;
      if (!(await UserGroup.exists({ groupId: invitation.groupId }))) {
        await GroupInvitation.deleteOne({ _id: invitation._id });
        return res.status(404).json({ error: 'Grup artık yok' });
      }
      await invitationService.joinGroup(invitation.groupId, req.account);
      res.json({ success: true, groupId: invitation.groupId });
    } catch (error) {
      sendError(res, error, 'Davet kabul edilemedi');
    }
  });

  app.post('/api/account/invitations/:invitationId/reject', requireSameOrigin, requireAccount, async (req, res) => {
    try {
      const invitation = await findOwnInvitation(req, res);
      if (!invitation) return undefined;
      await GroupInvitation.deleteOne({ _id: invitation._id });
      res.json({ success: true });
    } catch (error) {
      sendError(res, error, 'Davet reddedilemedi');
    }
  });

  // Grup sayfası: hesabın bu gruptaki durumu (üye / davetli / istek bekliyor / hiçbiri).
  app.get('/api/groups/:groupId/my-membership', requireAccount, async (req, res) => {
    try {
      const { groupId } = req.params;
      if (!isSafeGroupId(groupId)) return res.status(400).json({ error: 'Geçersiz grup' });
      res.setHeader('Cache-Control', 'no-store');
      res.json(await invitationService.membershipStatus(groupId, req.account._id));
    } catch (error) {
      sendError(res, error, 'Üyelik durumu alınamadı');
    }
  });

  // ---------- Grup davet linki ----------
  app.get('/api/groups/:groupId/link', requireGroupAdmin, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(linkResponse(await GroupLink.findOne({ groupId: req.params.groupId }).lean()));
    } catch (error) {
      sendError(res, error, 'Davet linki alınamadı');
    }
  });

  // Oluştur / yenile (eski kod geçersiz olur). days: 1 | 7 | 30 | 0 (süresiz).
  app.post('/api/groups/:groupId/link', requireSameOrigin, requireGroupAdmin, async (req, res) => {
    try {
      const days = Number(req.body?.days);
      if (!GROUP_LINK_DURATIONS.includes(days)) return res.status(400).json({ error: 'Geçersiz süre' });
      const link = await invitationService.createLink(req.params.groupId, { days, createdBy: req.auth.accountId });
      res.json(linkResponse(link));
    } catch (error) {
      sendError(res, error, 'Davet linki oluşturulamadı');
    }
  });

  app.delete('/api/groups/:groupId/link', requireSameOrigin, requireGroupAdmin, async (req, res) => {
    try {
      await GroupLink.deleteOne({ groupId: req.params.groupId });
      res.json({ success: true, link: null });
    } catch (error) {
      sendError(res, error, 'Davet linki kapatılamadı');
    }
  });

  // Link önizlemesi (girişsiz de çalışır; giriş kapısının arkasında grup bilgisi gösterilir).
  app.get('/api/group-link/:code', inviteCodeLimiter, async (req, res) => {
    try {
      if (!normalizeInviteCode(req.params.code)) return res.status(400).json({ error: 'Davet kodu 8 karakter olmalıdır' });
      const link = await invitationService.findLink(req.params.code);
      const group = link ? await invitationService.groupSummary(link.groupId) : null;
      if (!group) return res.status(404).json({ error: 'Davet linki geçersiz ya da süresi dolmuş' });
      res.json({ group });
    } catch (error) {
      sendError(res, error, 'Davet linki kontrol edilemedi');
    }
  });

  app.post('/api/group-link/join', requireSameOrigin, inviteCodeLimiter, requireAccount, async (req, res) => {
    try {
      const code = req.body?.code;
      if (!normalizeInviteCode(code)) return res.status(400).json({ error: 'Davet kodu 8 karakter olmalıdır' });
      const link = await invitationService.findLink(code);
      if (!link || !(await UserGroup.exists({ groupId: link.groupId }))) {
        return res.status(404).json({ error: 'Davet linki geçersiz ya da süresi dolmuş' });
      }
      const status = await invitationService.membershipStatus(link.groupId, req.account._id);
      if (status.member?.active) return res.json({ success: true, groupId: link.groupId, alreadyMember: true });
      await invitationService.joinGroup(link.groupId, req.account);
      await GroupLink.updateOne({ _id: link._id }, { $inc: { uses: 1 } });
      res.json({ success: true, groupId: link.groupId });
    } catch (error) {
      sendError(res, error, 'Gruba katılınamadı');
    }
  });
}

module.exports = {
  registerInvitationRoutes
};
