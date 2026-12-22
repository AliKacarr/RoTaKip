'use strict';

const { Account, MAX_ACCOUNT_GROUPS } = require('./account.models');
const { AccountError, createAccountService } = require('./account.service');
const { createAccountStreakService } = require('./account-streak.service');
const { createMembershipService } = require('./membership.service');

// Hesap modülünün servisleri tek yerde kurulur; app.js bunları routeDependencies'e yayar.
function createAccountModule({ USER_VISIBILITY_ACTIVE, getGroupCollections, isActiveUser }) {
  const { accountService } = createAccountService({ Account, getGroupCollections });
  const { membershipService } = createMembershipService({
    Account,
    MAX_ACCOUNT_GROUPS,
    USER_VISIBILITY_ACTIVE,
    getGroupCollections,
    isActiveUser
  });
  const { accountStreakService } = createAccountStreakService({ Account });
  return { Account, AccountError, accountService, accountStreakService, membershipService };
}

module.exports = {
  createAccountModule
};
