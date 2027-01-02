'use strict';

const express = require('express');

const { publicPath } = require('./config/env');

const { initializeDatabaseIndexes } = require('./config/database-indexes');
const { getDatabaseUsage, isDatabaseConnected } = require('./config/database');
const { configureSession } = require('./config/session');
const dropboxService = require('./integrations/dropbox/dropbox.service');
const { registerDropboxRoutes } = require('./integrations/dropbox/dropbox.routes');
const oneSignalService = require('./integrations/onesignal/onesignal.service');
const { createPodcastReader } = require('./integrations/spotify/podcast-reader');
const { createEpisodeFinder } = require('./integrations/youtube/episode-finder');
const { createLiveStreamFinder } = require('./integrations/youtube/live-stream-finder');
const {
  configureCoreMiddleware,
  configureStaticFiles
} = require('./middleware/http');
const rateLimiters = require('./middleware/rate-limits');
const { uploadErrorHandler } = require('./middleware/upload-error');
const { createUploadMiddleware } = require('./middleware/uploads');
const { createAccountModule } = require('./modules/accounts/account.factory');
const { registerAccountRoutes } = require('./modules/accounts/account.routes');
const activityModels = require('./modules/activity/activity.models');
const { registerActivityRoutes } = require('./modules/activity/activity.routes');
const { createActivityService } = require('./modules/activity/activity.service');
const { createAdminOverviewService } = require('./modules/activity/admin-overview.service');
const { createSiteActivityLogService } = require('./modules/activity/site-activity-log.service');
const { registerAnnouncementRoutes } = require('./modules/announcements/announcement.routes');
const { createAnnouncementService } = require('./modules/announcements/announcement.service');
const { createAuthMiddleware } = require('./modules/auth/auth.middleware');
const { registerAdminAuthRoutes } = require('./modules/auth/admin-auth.routes');
const { registerAuthRoutes } = require('./modules/auth/auth.routes');
const { registerGoogleAuthRoutes } = require('./modules/auth/google-auth.routes');
const { registerBookRoutes } = require('./modules/books/book.routes');
const { createBookMediaService } = require('./modules/books/book-media.service');
const { createBookService } = require('./modules/books/book.service');
const { registerCeteleRoutes } = require('./modules/cetele/cetele.routes');
const { createCeteleService, getCeteleConfig } = require('./modules/cetele/cetele.service');
const { registerHabitWidgetRoutes } = require('./modules/habit-widget/habit-widget.routes');
const { createHabitWidgetService } = require('./modules/habit-widget/habit-widget.service');
const { recordGroupVisit } = require('./modules/auth/group-visit.service');
const { createArticleService } = require('./modules/content/article.service');
const { registerContentRoutes } = require('./modules/content/content.routes');
const { getContentCollection } = require('./modules/content/content-db');
const { registerVideoCommentRoutes } = require('./modules/content/video-comment.routes');
const { createVideoCommentService } = require('./modules/content/video-comment.service');
const { registerVideoRoutes } = require('./modules/content/video.routes');
const { createVideoSearchService } = require('./modules/content/video-search.service');
const { createVideoService } = require('./modules/content/video.service');
const groupModels = require('./modules/groups/group.models');
const groupService = require('./modules/groups/group.service');
const { createGroupMonthStatsService } = require('./modules/groups/group-month-stats.service');
const groupSettings = require('./modules/groups/group-settings');
const inactiveMemberPolicy = require('./modules/groups/inactive-member-policy');
const { registerGroupRoutes } = require('./modules/groups/group.routes');
const invitationModel = require('./modules/invitations/invitation.models');
const { registerInvitationRoutes } = require('./modules/invitations/invitation.routes');
const { createInvitationService } = require('./modules/invitations/invitation.service');
const inspirationModels = require('./modules/inspiration/inspiration.models');
const inspirationService = require('./modules/inspiration/inspiration.service');
const { registerInspirationRoutes } = require('./modules/inspiration/inspiration.routes');
const { createIlahiService } = require('./modules/inspiration/ilahi.service');
const { createLiveBroadcastService } = require('./modules/inspiration/canli-yayin.service');
const { createNurPenceresiService } = require('./modules/inspiration/nur-penceresi.service');
const { createKirklarService } = require('./modules/inspiration/kirklar.service');
const { createPodcastService } = require('./modules/inspiration/podcast.service');
const { registerTefekkurRoutes } = require('./modules/inspiration/tefekkur.routes');
const { createTefekkurService } = require('./modules/inspiration/tefekkur.service');
const joinRequestModel = require('./modules/join-requests/join-request.models');
const { registerJoinRequestRoutes } = require('./modules/join-requests/join-request.routes');
const { registerProtectedPageRoutes, registerPublicPageRoutes } = require('./modules/pages/page.routes');
const readingEditPolicy = require('./modules/readings/reading-edit-policy');
const { registerReadingRoutes } = require('./modules/readings/reading.routes');
const { createReadingSummaryService } = require('./modules/readings/reading-summary.service');
const { createErrorLogService } = require('./modules/system/error-log.service');
const { registerHealthRoutes } = require('./modules/system/health.routes');
const { createJobStatusService } = require('./modules/system/job-status.service');
const { createReverseGeocoder } = require('./integrations/geocoding/reverse-geocoder');
const { createMosqueFinder } = require('./integrations/overpass/mosque-finder');
const { registerTesbihatRoutes } =require('./modules/tesbihat/tesbihat.routes');
const { createTesbihatService } = require('./modules/tesbihat/tesbihat.service');
const { createMosqueService } = require('./modules/tesbihat/mosque.service');
const { registerProfileRoutes } = require('./modules/users/profile.routes');
const userService = require('./modules/users/user.service');
const userVisibility = require('./modules/users/user-visibility');
const { registerUserRoutes } = require('./modules/users/user.routes');
const dateTime = require('./shared/date-time');
const { isSafeGroupId } = require('./shared/group-id');
const validation = require('./shared/validation');

const app = express();
const SITE_ACTIVITY_ADMIN_GROUP_ID = process.env.SITE_ACTIVITY_ADMIN_GROUP_ID || 'catikati23';
if (!isSafeGroupId(SITE_ACTIVITY_ADMIN_GROUP_ID)) {
  throw new Error('SITE_ACTIVITY_ADMIN_GROUP_ID geçerli bir grup kimliği olmalıdır');
}

configureCoreMiddleware(app);

const sessionConfig = configureSession(app);
const uploadMiddleware = createUploadMiddleware({
  unlinkWithRetry: dropboxService.unlinkWithRetry
});
const accountModule = createAccountModule({
  USER_VISIBILITY_ACTIVE: userVisibility.USER_VISIBILITY_ACTIVE,
  getGroupCollections: groupModels.getGroupCollections,
  isActiveUser: userVisibility.isActiveUser
});
const authMiddleware = createAuthMiddleware({
  ...accountModule,
  JoinRequest: joinRequestModel.JoinRequest,
  SITE_ACTIVITY_ADMIN_GROUP_ID,
  UserGroup: groupModels.UserGroup,
  getAuthGroupId: validation.getAuthGroupId,
  isSafeGroupId
});
const bookService = createBookService({ getCollection: getContentCollection });
const articleService = createArticleService({ getCollection: () => getContentCollection('articles') });
const activityService = createActivityService({
  getSessionAccount: authMiddleware.getSessionAccount,
  getArticle: articleService.getArticle,
  getBook: bookService.getBook
});
const siteActivityLogService = createSiteActivityLogService({
  SiteActivityLog: activityModels.SiteActivityLog,
  getTurkeyDayBoundsFromTrDateString: activityService.getTurkeyDayBoundsFromTrDateString
});
const errorLogService = createErrorLogService({ getCollection: getContentCollection });
const jobStatusService = createJobStatusService({ getCollection: getContentCollection });
const adminOverviewService = createAdminOverviewService({
  Account: accountModule.Account,
  SiteActivityLog: activityModels.SiteActivityLog,
  UserGroup: groupModels.UserGroup,
  activeUserQuery: userVisibility.activeUserQuery,
  getCollection: getContentCollection,
  getDatabaseUsage,
  getGroupCollections: groupModels.getGroupCollections,
  listJobs: jobStatusService.listJobs,
  listRecentErrors: errorLogService.listRecentErrors
});
const tesbihatService = createTesbihatService({ reverseGeocode: createReverseGeocoder() });
const mosqueService = createMosqueService({ findProvinceMosques: createMosqueFinder() });
const tefekkurService = createTefekkurService({ models: inspirationModels, publicPath });
const ilahiService = createIlahiService({ getCollection: getContentCollection });
const podcastService = createPodcastService({ ...createPodcastReader(), getCollection: getContentCollection, publicPath });
const kirklarService = createKirklarService({ ...createEpisodeFinder(), publicPath });
const liveBroadcastService = createLiveBroadcastService(createLiveStreamFinder());
const nurPenceresiService = createNurPenceresiService({ getCollection: getContentCollection });
const bookMediaService = createBookMediaService({ getBook: bookService.getBook, listNurSections: nurPenceresiService.listNurSections, publicPath });
const videoService = createVideoService({ getCollection: getContentCollection });
const videoSearchService = createVideoSearchService({ getCollection: getContentCollection });
const videoCommentService = createVideoCommentService({ getCollection: getContentCollection });
const ceteleService = createCeteleService({
  UserGroup: groupModels.UserGroup,
  activeUserQuery: userVisibility.activeUserQuery,
  getGroupCollections: groupModels.getGroupCollections
});
const habitWidgetService = createHabitWidgetService({ ...accountModule, ...ceteleService, ...dateTime, ...readingEditPolicy, ...groupModels, isSafeGroupId });
const announcementService = createAnnouncementService({
  getGroupCollections: groupModels.getGroupCollections,
  istanbulDateKey: dateTime.istanbulDateKey
});

const readingSummaryService = createReadingSummaryService({
  UserGroup: groupModels.UserGroup,
  activeUserQuery: userVisibility.activeUserQuery,
  getGroupCollections: groupModels.getGroupCollections, getCeteleConfig,
  isActiveUser: userVisibility.isActiveUser,
  istanbulDateKey: dateTime.istanbulDateKey,
  normalizeAmountType: groupSettings.normalizeAmountType,
  normalizeReadingEditPolicy: readingEditPolicy.normalizeReadingEditPolicy,
  shiftDateKey: dateTime.shiftDateKey
});

const invitationService = createInvitationService({ ...accountModule, ...invitationModel, ...joinRequestModel, ...groupModels, ...userVisibility });

const groupMonthStatsService = createGroupMonthStatsService({
  activeUserQuery: userVisibility.activeUserQuery,
  getGroupCollections: groupModels.getGroupCollections,
  istanbulDateKey: dateTime.istanbulDateKey
});

const routeDependencies = {
  ...accountModule,
  ...activityModels,
  ...activityService,
  ...adminOverviewService,
  ...siteActivityLogService,
  ...announcementService,
  ...authMiddleware,
  bookService,
  ...bookMediaService,
  ...ceteleService,
  ...dateTime,
  ...dropboxService,
  ...groupModels,
  ...groupService,
  ...groupMonthStatsService,
  ...groupSettings,
  ...habitWidgetService,
  ...ilahiService,
  ...podcastService,
  ...kirklarService,
  ...liveBroadcastService,
  ...nurPenceresiService,
  ...mosqueService,
  ...inactiveMemberPolicy,
  ...invitationService,
  ...invitationModel,
  ...inspirationModels,
  ...joinRequestModel,
  ...rateLimiters,
  ...readingEditPolicy,
  ...readingSummaryService,
  ...tefekkurService,
  ...tesbihatService,
  ...uploadMiddleware,
  ...userService,
  ...userVisibility,
  ...validation,
  SITE_ACTIVITY_ADMIN_GROUP_ID,
  getDailyNotificationBatch: inspirationService.getDailyNotificationBatch,
  getWidgetTexts: inspirationService.getWidgetTexts,
  recordGroupVisit,
  isProduction: sessionConfig.isProduction,
  isSafeGroupId,
  publicPath,
  sessionCookieName: sessionConfig.cookieName,
  videoCommentService,
  videoSearchService,
  videoService
};

registerProtectedPageRoutes(app, routeDependencies);
configureStaticFiles(app, publicPath);
registerPublicPageRoutes(app, routeDependencies);
registerContentRoutes(app, { articleService });
registerBookRoutes(app, routeDependencies);
registerVideoCommentRoutes(app, routeDependencies);
registerVideoRoutes(app, routeDependencies);
registerTesbihatRoutes(app, routeDependencies);
registerDropboxRoutes(app, routeDependencies);
registerGroupRoutes(app, routeDependencies);
registerAccountRoutes(app, routeDependencies);
registerAuthRoutes(app, routeDependencies);
registerGoogleAuthRoutes(app, routeDependencies);
registerUserRoutes(app, routeDependencies);
registerReadingRoutes(app, routeDependencies);
registerCeteleRoutes(app, routeDependencies);
registerHabitWidgetRoutes(app, routeDependencies);
registerAnnouncementRoutes(app, routeDependencies);
registerInvitationRoutes(app, routeDependencies);
registerAdminAuthRoutes(app, routeDependencies);
registerActivityRoutes(app, routeDependencies);
registerInspirationRoutes(app, routeDependencies);
registerTefekkurRoutes(app, routeDependencies);
registerJoinRequestRoutes(app, routeDependencies);
registerHealthRoutes(app, { isDatabaseConnected });
registerProfileRoutes(app, routeDependencies);

app.use(uploadErrorHandler);

let appResourcesClosePromise = null;

function closeAppResources() {
  if (appResourcesClosePromise) return appResourcesClosePromise;

  appResourcesClosePromise = (async () => {
    let initializationError = null;

    // connect-mongo creates its TTL index asynchronously. Closing its client
    // before that work settles can leave an operation using an ended session.
    if (sessionConfig.store.collectionP) {
      try {
        await sessionConfig.store.collectionP;
      } catch (error) {
        initializationError = error;
      }
    }

    if (typeof sessionConfig.store.close === 'function') {
      await sessionConfig.store.close();
    }

    if (initializationError) throw initializationError;
  })();

  return appResourcesClosePromise;
}

module.exports = {
  app,
  closeAppResources,
  errorLogService,
  getRandomVecizeForPush: inspirationService.getRandomVecizeForPush,
  initializeDatabaseIndexes,
  initializeDropbox: dropboxService.initializeDropbox,
  refreshDropboxToken: dropboxService.refreshDropboxToken,
  refreshPodcast: podcastService.refreshPodcast,
  trackJob: jobStatusService.trackJob,
  sendOneSignalNotification: oneSignalService.sendOneSignalNotification
};
