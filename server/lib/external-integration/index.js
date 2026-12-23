const { init } = require('./externalIntegration.init');
const { install } = require('./externalIntegration.install');
const { start } = require('./externalIntegration.start');
const { stop } = require('./externalIntegration.stop');
const { restart } = require('./externalIntegration.restart');
const { uninstall } = require('./externalIntegration.uninstall');
const { destroyDevices } = require('./externalIntegration.destroyDevices');
const { checkNotBeingUninstalled } = require('./externalIntegration.checkNotBeingUninstalled');
const { cancelUninstall } = require('./externalIntegration.cancelUninstall');
const { finishUninstall } = require('./externalIntegration.finishUninstall');
const { removeServiceRow } = require('./externalIntegration.removeServiceRow');
const { clearAiProviderSelection } = require('./externalIntegration.clearAiProviderSelection');
const { get } = require('./externalIntegration.get');
const { getBySelector } = require('./externalIntegration.getBySelector');
const { getLogs } = require('./externalIntegration.getLogs');
const { saveStatus } = require('./externalIntegration.saveStatus');
const { validateManifest } = require('./externalIntegration.validateManifest');
const { buildSelector } = require('./externalIntegration.buildSelector');
const { buildContainerDescriptor } = require('./externalIntegration.buildContainerDescriptor');
const { createIntegrationContainer } = require('./externalIntegration.createIntegrationContainer');
const { ensureDataFolder } = require('./externalIntegration.ensureDataFolder');
const { ensureSubContainerVolumes } = require('./externalIntegration.ensureSubContainerVolumes');
const { ensureNetwork } = require('./externalIntegration.ensureNetwork');
const { getHostApiUrl } = require('./externalIntegration.getHostApiUrl');
const { registerProxyService } = require('./externalIntegration.registerProxyService');
const { clearTimers } = require('./externalIntegration.clearTimers');
const { handleStartupTimeout } = require('./externalIntegration.handleStartupTimeout');
const { isUpdateAvailable } = require('./externalIntegration.isUpdateAvailable');
const { getLatestVersion } = require('./externalIntegration.getLatestVersion');
const { getLatestManifest } = require('./externalIntegration.getLatestManifest');
const { getRequiredGladysVersion } = require('./externalIntegration.getRequiredGladysVersion');
const { getDocsUrls } = require('./externalIntegration.getDocsUrls');
const { update } = require('./externalIntegration.update');
const { validateToken } = require('./externalIntegration.validateToken');
const { verifyContainerToken } = require('./externalIntegration.verifyContainerToken');
const { setDiscoveredDevices } = require('./externalIntegration.setDiscoveredDevices');
const { upsertDeviceParams } = require('./externalIntegration.upsertDeviceParams');
const { upsertFeatureSupportedOptions } = require('./externalIntegration.upsertFeatureSupportedOptions');
const { removeDeviceParams } = require('./externalIntegration.removeDeviceParams');
const { saveCameraImage } = require('./externalIntegration.saveCameraImage');
const { setDeviceTransports } = require('./externalIntegration.setDeviceTransports');
const { getDiscoveredDevices } = require('./externalIntegration.getDiscoveredDevices');
const { saveStates } = require('./externalIntegration.saveStates');
const { getDevices } = require('./externalIntegration.getDevices');
const { getHouses } = require('./externalIntegration.getHouses');
const { getIntegrationConfig } = require('./externalIntegration.getIntegrationConfig');
const { setIntegrationConfig } = require('./externalIntegration.setIntegrationConfig');
const { getConfigForFront } = require('./externalIntegration.getConfigForFront');
const { saveConfigFromFront } = require('./externalIntegration.saveConfigFromFront');
const { setRunning } = require('./externalIntegration.setRunning');
const { handleHeartbeat } = require('./externalIntegration.handleHeartbeat');
const { handleWeatherRefresh } = require('./externalIntegration.handleWeatherRefresh');
const {
  priceEnergyContract,
  getEnergyContractCurrent,
  getEnergyContractProvider,
} = require('./externalIntegration.priceEnergyContract');
const {
  declareEnergyCalendars,
  publishEnergyCalendar,
  getEnergyCalendar,
  getEnergyContracts,
  handleEnergyCalendarRefresh,
} = require('./externalIntegration.energyCalendar');
const { publishEnergyConsumption, recalculateConsumptionCosts } = require('./externalIntegration.energyConsumption');
const { getWidgets } = require('./externalIntegration.getWidgets');
const { getWidgetContent } = require('./externalIntegration.getWidgetContent');
const { getWidgetImage } = require('./externalIntegration.getWidgetImage');
const { runWidgetAction } = require('./externalIntegration.runWidgetAction');
const { handleWidgetRefresh } = require('./externalIntegration.handleWidgetRefresh');
const {
  getWidgetGeneration,
  invalidateWidgetContent,
  clearWidgetCaches,
} = require('./externalIntegration.widgetCache');
const { integrationConnected } = require('./externalIntegration.integrationConnected');
const { integrationDisconnected } = require('./externalIntegration.integrationDisconnected');
const { sendCommand } = require('./externalIntegration.sendCommand');
const { waitForConnection } = require('./externalIntegration.waitForConnection');
const { sendMessage } = require('./externalIntegration.sendMessage');
const { handleCommandResult } = require('./externalIntegration.handleCommandResult');
const { setConnectionStatus } = require('./externalIntegration.setConnectionStatus');
const { getConnectionStatus } = require('./externalIntegration.getConnectionStatus');
const { getOAuthAuthorizeUrl } = require('./externalIntegration.getOAuthAuthorizeUrl');
const { relayOAuthCallback } = require('./externalIntegration.relayOAuthCallback');
const { runAction } = require('./externalIntegration.runAction');
const { aiChat } = require('./externalIntegration.aiChat');
const {
  relayMusicCommand,
  rememberMusicArtworkKeys,
  isMusicArtworkKeyAllowed,
  getMusicArtwork,
} = require('./externalIntegration.music');
const { getAiProviders } = require('./externalIntegration.getAiProviders');
const { setAiProvider } = require('./externalIntegration.setAiProvider');
const { getContainerStartedAt } = require('./externalIntegration.getContainerStartedAt');
const { runNetworkDiscoveryScan } = require('./networkDiscovery/networkDiscovery.runScan');
const { scanUdpBroadcast } = require('./networkDiscovery/networkDiscovery.scanUdpBroadcast');
const { scanUdpActiveBroadcast } = require('./networkDiscovery/networkDiscovery.scanUdpActiveBroadcast');
const { scanMdns } = require('./networkDiscovery/networkDiscovery.scanMdns');
const { scanSsdp } = require('./networkDiscovery/networkDiscovery.scanSsdp');
const { requestScan } = require('./externalIntegration.requestScan');
const { checkHealth } = require('./externalIntegration.checkHealth');
const { scheduleRestart } = require('./externalIntegration.scheduleRestart');
const { createLinkCode } = require('./externalIntegration.createLinkCode');
const { linkContact } = require('./externalIntegration.linkContact');
const { unlinkContact } = require('./externalIntegration.unlinkContact');
const { getContactForUser } = require('./externalIntegration.getContactForUser');
const { getLinkedContacts } = require('./externalIntegration.getLinkedContacts');
const { getContactProfile } = require('./externalIntegration.getContactProfile');
const { getContactProfileForFront } = require('./externalIntegration.getContactProfileForFront');
const { saveContactProfile } = require('./externalIntegration.saveContactProfile');
const { deleteContactProfile } = require('./externalIntegration.deleteContactProfile');
const { getCalendarAccount, getCalendarAccountForUser } = require('./externalIntegration.getCalendarAccount');
const {
  notifyCalendarUpdated,
  notifyCalendarsUpdated,
  notifyCalendarAccountUpdated,
  assertCalendarWriteAllowed,
} = require('./externalIntegration.calendarNotify');
const { saveCalendarAccount } = require('./externalIntegration.saveCalendarAccount');
const { disableCalendarAccount } = require('./externalIntegration.disableCalendarAccount');
const { updateUserCalendar } = require('./externalIntegration.updateUserCalendar');
const { getCalendarAccounts } = require('./externalIntegration.getCalendarAccounts');
const { getIntegrationCalendars } = require('./externalIntegration.getIntegrationCalendars');
const { publishCalendars } = require('./externalIntegration.publishCalendars');
const { deleteIntegrationCalendar } = require('./externalIntegration.deleteIntegrationCalendar');
const { publishCalendarEvents } = require('./externalIntegration.publishCalendarEvents');
const { handleIncomingMessage } = require('./externalIntegration.handleIncomingMessage');
const { getWebhooks } = require('./externalIntegration.getWebhooks');
const { handleGatewayWebhook } = require('./externalIntegration.handleGatewayWebhook');
const { notifyWebhookAvailability } = require('./externalIntegration.notifyWebhookAvailability');
const { getManifestContainers } = require('./externalIntegration.getManifestContainers');
const { ensurePrivateNetwork } = require('./externalIntegration.ensurePrivateNetwork');
const { assignHostPorts } = require('./externalIntegration.assignHostPorts');
const { getDesiredContainers } = require('./externalIntegration.getDesiredContainers');
const { setDesiredContainer } = require('./externalIntegration.setDesiredContainer');
const { getStoredSubContainerEnvs } = require('./externalIntegration.getStoredSubContainerEnvs');
const { findSubContainer } = require('./externalIntegration.findSubContainer');
const { buildSubContainerDescriptor } = require('./externalIntegration.buildSubContainerDescriptor');
const { createSubContainer } = require('./externalIntegration.createSubContainer');
const { startSubContainer } = require('./externalIntegration.startSubContainer');
const { ensureSubContainers } = require('./externalIntegration.ensureSubContainers');
const { stopSubContainers } = require('./externalIntegration.stopSubContainers');
const { removeSubContainers } = require('./externalIntegration.removeSubContainers');
const { getImagesInUse } = require('./externalIntegration.getImagesInUse');
const { ensureImage } = require('./externalIntegration.ensureImage');
const { ensureImagePresent } = require('./externalIntegration.ensureImagePresent');
const { getMissingImages } = require('./externalIntegration.getMissingImages');
const { pullMissingImages, abortImagePull } = require('./externalIntegration.pullMissingImages');
const { removeImages } = require('./externalIntegration.removeImages');
const { cleanImages } = require('./externalIntegration.cleanImages');
const { controlSubContainer } = require('./externalIntegration.controlSubContainer');
const { getSubContainersState } = require('./externalIntegration.getSubContainersState');
const { checkSubContainersHealth } = require('./externalIntegration.checkSubContainersHealth');
const { scheduleSubContainerRestart } = require('./externalIntegration.scheduleSubContainerRestart');
const { setGrantedDevices } = require('./externalIntegration.setGrantedDevices');
const { refreshIndex } = require('./store/store.refreshIndex');
const { getIndex } = require('./store/store.getIndex');
const { getCatalog } = require('./store/store.getCatalog');
const { getStoreEntry } = require('./store/store.getStoreEntry');
const { getStoreIntegration } = require('./store/store.getStoreIntegration');
const { refreshCatalog } = require('./store/store.refreshCatalog');
const { getDocsMarkdown } = require('./store/store.getDocsMarkdown');
const { fetchManifestFromRepo } = require('./store/store.fetchManifestFromRepo');
const { installFromStore } = require('./store/store.installFromStore');
const { installFromRepoUrl } = require('./store/store.installFromRepoUrl');
const { EVENTS } = require('../../utils/constants');
const { eventFunctionWrapper } = require('../../utils/functionsWrapper');
const { wakeOnLan } = require('./externalIntegration.wakeOnLan');
const { publishSceneEvent } = require('./externalIntegration.publishSceneEvent');
const { runSceneAction } = require('./externalIntegration.runSceneAction');
const { getSceneDeclarations } = require('./externalIntegration.getSceneDeclarations');

/**
 * @description External integration supervisor: complete lifecycle of the
 * community integrations running in locked-down Docker containers
 * (state machine + backoff + health), registry of the integration WebSocket
 * connections, proxy services in the stateManager.
 * @param {object} event - Event manager.
 * @param {object} system - System manager (dockerode).
 * @param {object} serviceManager - Service manager.
 * @param {object} stateManager - State manager.
 * @param {object} device - Device manager.
 * @param {object} variable - Variable manager.
 * @param {object} energyContract - Energy contract manager (default electric meter, calendars, delegated pricing).
 * @param {string} jwtSecret - Secret to sign integration JWTs.
 * @param {object} cache - In-memory cache (contact link codes).
 * @param {object} calendar - Calendar manager (calendar-type integrations).
 * @example
 * const externalIntegration = new ExternalIntegration(event, system, service, state, device, variable, price, 's');
 */
const ExternalIntegration = function ExternalIntegration(
  event,
  system,
  serviceManager,
  stateManager,
  device,
  variable,
  energyContract,
  jwtSecret,
  cache,
  calendar,
) {
  this.event = event;
  this.system = system;
  this.serviceManager = serviceManager;
  this.stateManager = stateManager;
  this.device = device;
  this.variable = variable;
  this.energyContract = energyContract;
  this.jwtSecret = jwtSecret;
  this.cache = cache;
  this.calendar = calendar;
  this.available = false;
  // serviceId -> WebSocket connection of the integration
  this.connections = new Map();
  // serviceIds of the integrations being uninstalled, until their t_service row is removed:
  // already gone for the user (see uninstall)
  this.uninstallsInProgress = new Set();
  // serviceId -> Set of callbacks waiting for that connection during the
  // startup window (message relay, see waitForConnection)
  this.connectionWaiters = new Map();
  // messageId -> { resolve, reject, timer } of commands waiting for their ack
  this.pendingCommands = new Map();
  // serviceId -> in-memory list of discovered devices published by the integration
  this.discoveredDevices = new Map();
  // serviceId -> { connected, message } application-level connection status
  // published by the integration (POST /connection_status), in memory only
  this.connectionStatuses = new Map();
  // serviceIds with a mediated network discovery scan in progress
  // (one scan at a time per integration)
  this.networkDiscoveryScans = new Set();
  // serviceId -> timestamp of the last active broadcast scan (1/10s)
  this.networkDiscoveryActiveScanTimes = new Map();
  // serviceId -> { count, resetAt } fixed one-minute window rate limit on
  // the calendar write endpoints (POST/DELETE /calendar*)
  this.calendarWriteRateLimits = new Map();
  // serviceId -> timestamp of the last Wake-on-LAN emission (1/2s)
  this.networkWakeTimes = new Map();
  // supervision timers
  this.startupTimers = new Map();
  this.restartTimers = new Map();
  this.stableRunningTimers = new Map();
  this.startedAt = new Map();
  // in-flight background pulls of missing images (restore case), by
  // service id: the AbortController that stop/uninstall abort
  this.imagePulls = new Map();
  // serviceId -> missed WS pings count
  this.missedPings = new Map();
  // serviceId -> { count, resetAt } sliding rate limit on POST /state
  this.stateRateLimits = new Map();
  // deviceExternalId -> { count, resetAt } rate limit on POST /camera/image
  this.cameraImageRateLimits = new Map();
  // requests in flight per AI provider integration (service id -> count), see aiChat
  this.aiChatInFlight = new Map();
  // music commands in flight per integration (service id -> count), see relayMusicCommand
  this.musicCommandsInFlight = new Map();
  // serviceId -> LRU Map of artwork key -> expiry of its allowlisting (capabilities/music.md, section 3)
  this.musicArtworkKeys = new Map();
  // serviceId -> timestamp of the last accepted weather freshness nudge
  this.weatherRefreshTimes = new Map();
  // serviceId -> last energy-calendar.refresh nudge (capabilities/energy-contracts.md)
  this.energyCalendarRefreshTimes = new Map();
  // serviceId -> { count, resetAt } rate limit on POST /scene/event, a
  // counter separate from the states'
  this.sceneEventRateLimits = new Map();
  // serviceId -> number of scene actions in flight (reserved before any
  // connection wait, released on every terminal outcome)
  this.pendingSceneActions = new Map();
  // dashboard widgets declared by integrations (capabilities/dashboard-
  // widgets.md): per-integration caches and counters, all keyed by service
  // id and dropped in full on stop / update / uninstall (clearWidgetCaches)
  // serviceId -> LRU Map of cacheKey -> normalized content entry
  this.widgetContentCache = new Map();
  // serviceId -> Map of cacheKey -> { promise, generation } of the widget.get in flight
  this.widgetInFlight = new Map();
  // `${serviceId}:${widgetKey}` -> generation counter (bumped by every invalidation)
  this.widgetGenerations = new Map();
  // serviceId -> { active, queue } concurrency limit of widget.get commands
  this.widgetPullSlots = new Map();
  // serviceId -> { count, resetAt } cache-miss rate limit per minute
  this.widgetPullRates = new Map();
  // `${serviceId}:${widgetKey}` -> timestamp of the last accepted widget nudge
  this.widgetRefreshTimes = new Map();
  // serviceId -> LRU Map of imageKey -> { image, expiresAt }
  this.widgetImageCache = new Map();
  // serviceId -> Map of imageKey -> promise of the widget.get-image in flight
  this.widgetImageInFlight = new Map();
  // serviceId -> { active, queue } concurrency limit of widget.get-image commands
  this.widgetImageSlots = new Map();
  // serviceId -> { count, resetAt } widget action rate limit per minute
  this.widgetActionRates = new Map();
  this.checkHealthInterval = null;
  // store index cache (see store/ sub-folder)
  this.storeIndex = null;
  this.storeIndexFetchedAt = 0;
  // last complete store entry fetched (per-integration file), see getStoreEntry
  this.storeEntryCache = null;
  this.storeRefreshInterval = null;
  // storeSlug -> manifest fetched directly from the repo (repo_url installs absent from the index)
  this.repoManifests = new Map();
  // third-party webhooks relayed by the Gladys Plus gateway (B.17): routed
  // to the declared integration; availability recomputed when Plus is
  // linked/unlinked
  this.event.on(
    EVENTS.GATEWAY.NEW_MESSAGE_EXTERNAL_INTEGRATION_WEBHOOK,
    eventFunctionWrapper(this.handleGatewayWebhook.bind(this)),
  );
  this.event.on(EVENTS.GATEWAY.LINK_STATUS_CHANGED, eventFunctionWrapper(this.notifyWebhookAvailability.bind(this)));
  // nightly sweep of the integration images no installed integration needs
  // anymore (config/scheduler-jobs.js)
  this.event.on(EVENTS.EXTERNAL_INTEGRATION.CLEAN_IMAGES, eventFunctionWrapper(this.cleanImages.bind(this)));
};

ExternalIntegration.prototype.init = init;
ExternalIntegration.prototype.install = install;
ExternalIntegration.prototype.start = start;
ExternalIntegration.prototype.stop = stop;
ExternalIntegration.prototype.restart = restart;
ExternalIntegration.prototype.uninstall = uninstall;
ExternalIntegration.prototype.destroyDevices = destroyDevices;
ExternalIntegration.prototype.checkNotBeingUninstalled = checkNotBeingUninstalled;
ExternalIntegration.prototype.cancelUninstall = cancelUninstall;
ExternalIntegration.prototype.finishUninstall = finishUninstall;
ExternalIntegration.prototype.removeServiceRow = removeServiceRow;
ExternalIntegration.prototype.clearAiProviderSelection = clearAiProviderSelection;
ExternalIntegration.prototype.get = get;
ExternalIntegration.prototype.getBySelector = getBySelector;
ExternalIntegration.prototype.getLogs = getLogs;
ExternalIntegration.prototype.saveStatus = saveStatus;
ExternalIntegration.prototype.validateManifest = validateManifest;
ExternalIntegration.prototype.buildSelector = buildSelector;
ExternalIntegration.prototype.buildContainerDescriptor = buildContainerDescriptor;
ExternalIntegration.prototype.createIntegrationContainer = createIntegrationContainer;
ExternalIntegration.prototype.ensureDataFolder = ensureDataFolder;
ExternalIntegration.prototype.ensureSubContainerVolumes = ensureSubContainerVolumes;
ExternalIntegration.prototype.ensureNetwork = ensureNetwork;
ExternalIntegration.prototype.getHostApiUrl = getHostApiUrl;
ExternalIntegration.prototype.registerProxyService = registerProxyService;
ExternalIntegration.prototype.clearTimers = clearTimers;
ExternalIntegration.prototype.handleStartupTimeout = handleStartupTimeout;
ExternalIntegration.prototype.isUpdateAvailable = isUpdateAvailable;
ExternalIntegration.prototype.getLatestVersion = getLatestVersion;
ExternalIntegration.prototype.getLatestManifest = getLatestManifest;
ExternalIntegration.prototype.getRequiredGladysVersion = getRequiredGladysVersion;
ExternalIntegration.prototype.getDocsUrls = getDocsUrls;
ExternalIntegration.prototype.update = update;
ExternalIntegration.prototype.validateToken = validateToken;
ExternalIntegration.prototype.verifyContainerToken = verifyContainerToken;
ExternalIntegration.prototype.setDiscoveredDevices = setDiscoveredDevices;
ExternalIntegration.prototype.upsertDeviceParams = upsertDeviceParams;
ExternalIntegration.prototype.upsertFeatureSupportedOptions = upsertFeatureSupportedOptions;
ExternalIntegration.prototype.removeDeviceParams = removeDeviceParams;
ExternalIntegration.prototype.saveCameraImage = saveCameraImage;
ExternalIntegration.prototype.setDeviceTransports = setDeviceTransports;
ExternalIntegration.prototype.getDiscoveredDevices = getDiscoveredDevices;
ExternalIntegration.prototype.saveStates = saveStates;
ExternalIntegration.prototype.getDevices = getDevices;
ExternalIntegration.prototype.getHouses = getHouses;
ExternalIntegration.prototype.getIntegrationConfig = getIntegrationConfig;
ExternalIntegration.prototype.setIntegrationConfig = setIntegrationConfig;
ExternalIntegration.prototype.getConfigForFront = getConfigForFront;
ExternalIntegration.prototype.saveConfigFromFront = saveConfigFromFront;
ExternalIntegration.prototype.setRunning = setRunning;
ExternalIntegration.prototype.handleHeartbeat = handleHeartbeat;
ExternalIntegration.prototype.handleWeatherRefresh = handleWeatherRefresh;
ExternalIntegration.prototype.priceEnergyContract = priceEnergyContract;
ExternalIntegration.prototype.getEnergyContractCurrent = getEnergyContractCurrent;
ExternalIntegration.prototype.getEnergyContractProvider = getEnergyContractProvider;
ExternalIntegration.prototype.declareEnergyCalendars = declareEnergyCalendars;
ExternalIntegration.prototype.publishEnergyCalendar = publishEnergyCalendar;
ExternalIntegration.prototype.getEnergyCalendar = getEnergyCalendar;
ExternalIntegration.prototype.getEnergyContracts = getEnergyContracts;
ExternalIntegration.prototype.handleEnergyCalendarRefresh = handleEnergyCalendarRefresh;
ExternalIntegration.prototype.publishEnergyConsumption = publishEnergyConsumption;
ExternalIntegration.prototype.recalculateConsumptionCosts = recalculateConsumptionCosts;
ExternalIntegration.prototype.getWidgets = getWidgets;
ExternalIntegration.prototype.getWidgetContent = getWidgetContent;
ExternalIntegration.prototype.getWidgetImage = getWidgetImage;
ExternalIntegration.prototype.runWidgetAction = runWidgetAction;
ExternalIntegration.prototype.handleWidgetRefresh = handleWidgetRefresh;
ExternalIntegration.prototype.getWidgetGeneration = getWidgetGeneration;
ExternalIntegration.prototype.invalidateWidgetContent = invalidateWidgetContent;
ExternalIntegration.prototype.clearWidgetCaches = clearWidgetCaches;
ExternalIntegration.prototype.integrationConnected = integrationConnected;
ExternalIntegration.prototype.integrationDisconnected = integrationDisconnected;
ExternalIntegration.prototype.sendCommand = sendCommand;
ExternalIntegration.prototype.waitForConnection = waitForConnection;
ExternalIntegration.prototype.sendMessage = sendMessage;
ExternalIntegration.prototype.handleCommandResult = handleCommandResult;
ExternalIntegration.prototype.setConnectionStatus = setConnectionStatus;
ExternalIntegration.prototype.getConnectionStatus = getConnectionStatus;
ExternalIntegration.prototype.getOAuthAuthorizeUrl = getOAuthAuthorizeUrl;
ExternalIntegration.prototype.relayOAuthCallback = relayOAuthCallback;
ExternalIntegration.prototype.runAction = runAction;
ExternalIntegration.prototype.aiChat = aiChat;
ExternalIntegration.prototype.relayMusicCommand = relayMusicCommand;
ExternalIntegration.prototype.rememberMusicArtworkKeys = rememberMusicArtworkKeys;
ExternalIntegration.prototype.isMusicArtworkKeyAllowed = isMusicArtworkKeyAllowed;
ExternalIntegration.prototype.getMusicArtwork = getMusicArtwork;
ExternalIntegration.prototype.getAiProviders = getAiProviders;
ExternalIntegration.prototype.setAiProvider = setAiProvider;
ExternalIntegration.prototype.getContainerStartedAt = getContainerStartedAt;
ExternalIntegration.prototype.runNetworkDiscoveryScan = runNetworkDiscoveryScan;
ExternalIntegration.prototype.scanUdpBroadcast = scanUdpBroadcast;
ExternalIntegration.prototype.scanUdpActiveBroadcast = scanUdpActiveBroadcast;
ExternalIntegration.prototype.scanMdns = scanMdns;
ExternalIntegration.prototype.scanSsdp = scanSsdp;
ExternalIntegration.prototype.requestScan = requestScan;
ExternalIntegration.prototype.checkHealth = checkHealth;
ExternalIntegration.prototype.scheduleRestart = scheduleRestart;
ExternalIntegration.prototype.createLinkCode = createLinkCode;
ExternalIntegration.prototype.linkContact = linkContact;
ExternalIntegration.prototype.unlinkContact = unlinkContact;
ExternalIntegration.prototype.getContactForUser = getContactForUser;
ExternalIntegration.prototype.getLinkedContacts = getLinkedContacts;
ExternalIntegration.prototype.getContactProfile = getContactProfile;
ExternalIntegration.prototype.getContactProfileForFront = getContactProfileForFront;
ExternalIntegration.prototype.saveContactProfile = saveContactProfile;
ExternalIntegration.prototype.deleteContactProfile = deleteContactProfile;
ExternalIntegration.prototype.getCalendarAccount = getCalendarAccount;
ExternalIntegration.prototype.getCalendarAccountForUser = getCalendarAccountForUser;
ExternalIntegration.prototype.notifyCalendarUpdated = notifyCalendarUpdated;
ExternalIntegration.prototype.notifyCalendarsUpdated = notifyCalendarsUpdated;
ExternalIntegration.prototype.notifyCalendarAccountUpdated = notifyCalendarAccountUpdated;
ExternalIntegration.prototype.assertCalendarWriteAllowed = assertCalendarWriteAllowed;
ExternalIntegration.prototype.saveCalendarAccount = saveCalendarAccount;
ExternalIntegration.prototype.disableCalendarAccount = disableCalendarAccount;
ExternalIntegration.prototype.updateUserCalendar = updateUserCalendar;
ExternalIntegration.prototype.getCalendarAccounts = getCalendarAccounts;
ExternalIntegration.prototype.getIntegrationCalendars = getIntegrationCalendars;
ExternalIntegration.prototype.publishCalendars = publishCalendars;
ExternalIntegration.prototype.deleteIntegrationCalendar = deleteIntegrationCalendar;
ExternalIntegration.prototype.publishCalendarEvents = publishCalendarEvents;
ExternalIntegration.prototype.handleIncomingMessage = handleIncomingMessage;
ExternalIntegration.prototype.getWebhooks = getWebhooks;
ExternalIntegration.prototype.handleGatewayWebhook = handleGatewayWebhook;
ExternalIntegration.prototype.notifyWebhookAvailability = notifyWebhookAvailability;
ExternalIntegration.prototype.getManifestContainers = getManifestContainers;
ExternalIntegration.prototype.ensurePrivateNetwork = ensurePrivateNetwork;
ExternalIntegration.prototype.assignHostPorts = assignHostPorts;
ExternalIntegration.prototype.getDesiredContainers = getDesiredContainers;
ExternalIntegration.prototype.setDesiredContainer = setDesiredContainer;
ExternalIntegration.prototype.getStoredSubContainerEnvs = getStoredSubContainerEnvs;
ExternalIntegration.prototype.findSubContainer = findSubContainer;
ExternalIntegration.prototype.buildSubContainerDescriptor = buildSubContainerDescriptor;
ExternalIntegration.prototype.createSubContainer = createSubContainer;
ExternalIntegration.prototype.startSubContainer = startSubContainer;
ExternalIntegration.prototype.ensureSubContainers = ensureSubContainers;
ExternalIntegration.prototype.stopSubContainers = stopSubContainers;
ExternalIntegration.prototype.removeSubContainers = removeSubContainers;
ExternalIntegration.prototype.getImagesInUse = getImagesInUse;
ExternalIntegration.prototype.ensureImage = ensureImage;
ExternalIntegration.prototype.ensureImagePresent = ensureImagePresent;
ExternalIntegration.prototype.getMissingImages = getMissingImages;
ExternalIntegration.prototype.pullMissingImages = pullMissingImages;
ExternalIntegration.prototype.abortImagePull = abortImagePull;
ExternalIntegration.prototype.removeImages = removeImages;
ExternalIntegration.prototype.cleanImages = cleanImages;
ExternalIntegration.prototype.controlSubContainer = controlSubContainer;
ExternalIntegration.prototype.getSubContainersState = getSubContainersState;
ExternalIntegration.prototype.checkSubContainersHealth = checkSubContainersHealth;
ExternalIntegration.prototype.scheduleSubContainerRestart = scheduleSubContainerRestart;
ExternalIntegration.prototype.setGrantedDevices = setGrantedDevices;
ExternalIntegration.prototype.refreshIndex = refreshIndex;
ExternalIntegration.prototype.getIndex = getIndex;
ExternalIntegration.prototype.getCatalog = getCatalog;
ExternalIntegration.prototype.getStoreEntry = getStoreEntry;
ExternalIntegration.prototype.getStoreIntegration = getStoreIntegration;
ExternalIntegration.prototype.refreshCatalog = refreshCatalog;
ExternalIntegration.prototype.getDocsMarkdown = getDocsMarkdown;
ExternalIntegration.prototype.fetchManifestFromRepo = fetchManifestFromRepo;
ExternalIntegration.prototype.installFromStore = installFromStore;
ExternalIntegration.prototype.installFromRepoUrl = installFromRepoUrl;
ExternalIntegration.prototype.wakeOnLan = wakeOnLan;
ExternalIntegration.prototype.publishSceneEvent = publishSceneEvent;
ExternalIntegration.prototype.runSceneAction = runSceneAction;
ExternalIntegration.prototype.getSceneDeclarations = getSceneDeclarations;

module.exports = ExternalIntegration;
