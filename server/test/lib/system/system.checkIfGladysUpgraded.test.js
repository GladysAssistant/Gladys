const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const System = require('../../../lib/system');
const Job = require('../../../lib/job');
const { SYSTEM_VARIABLE_NAMES, USER_ROLE } = require('../../../utils/constants');

const sequelize = {
  close: fake.resolves(null),
};

const event = {
  on: fake.resolves(null),
  emit: fake.resolves(null),
};

const job = new Job(event);

const config = {
  tempFolder: process.env.TEMP_FOLDER || '/tmp/gladys',
};

describe('system.checkIfGladysUpgraded', () => {
  // Define admin users with different languages
  const frenchAdmin = {
    id: '0cd30aef-9c4e-4a23-88e3-3547971296e5',
    language: 'fr',
    selector: 'french-admin',
    role: USER_ROLE.ADMIN,
  };
  const englishAdmin = {
    id: '7a137a56-069e-4996-8816-36558174b727',
    language: 'en',
    selector: 'english-admin',
    role: USER_ROLE.ADMIN,
  };
  const germanAdmin = {
    id: '5df52f35-f2f5-4c33-a6b8-24d5e3f9c8e8',
    language: 'de',
    selector: 'german-admin',
    role: USER_ROLE.ADMIN,
  };

  // Mock version information
  const previousVersion = 'v4.0.0';
  const currentVersion = 'v4.1.0';

  // Mock release notes
  const releaseNotes = {
    name: 'v4.1.0',
    fr_release_note_link: 'https://gladysassistant.com/fr/blog/release-notes-4-1-0',
    default_release_note_link: 'https://gladysassistant.com/en/blog/release-notes-4-1-0',
  };

  let system;
  let variableGetValueStub;
  let variableSetValueStub;
  let userGetByRoleStub;
  let brainGetReplyStub;
  let messageSendSystemMessageStub;
  let gatewayGetLatestGladysVersionStub;

  beforeEach(() => {
    // Create stubs
    variableGetValueStub = sinon.stub();
    variableSetValueStub = sinon.stub().resolves(null);
    userGetByRoleStub = sinon.stub();
    brainGetReplyStub = sinon.stub();
    messageSendSystemMessageStub = sinon.stub().resolves(null);
    gatewayGetLatestGladysVersionStub = sinon.stub().resolves(releaseNotes);

    // Initialize system
    system = new System(sequelize, event, config, job);

    // Setup system properties
    system.variable = {
      getValue: variableGetValueStub,
      setValue: variableSetValueStub,
    };
    system.user = {
      getByRole: userGetByRoleStub,
    };
    system.brain = {
      getReply: brainGetReplyStub,
    };
    system.message = {
      sendSystemMessage: messageSendSystemMessageStub,
    };
  });

  it('should send upgrade notifications to all admins with appropriate language when upgrade detected', async () => {
    // Setup stubs
    variableGetValueStub.resolves(previousVersion);
    userGetByRoleStub.resolves([frenchAdmin, englishAdmin, germanAdmin]);
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify variable was retrieved and set
    assert.calledOnceWithExactly(variableGetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION);
    assert.calledOnceWithExactly(variableSetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, currentVersion);

    // Verify admins were fetched
    assert.calledOnceWithExactly(userGetByRoleStub, USER_ROLE.ADMIN);

    // Verify messages were sent to each admin
    assert.callCount(messageSendSystemMessageStub, 6); // 3 admins × 2 messages each (upgrade message + release note)

    // Verify brain.getReply was called for each admin with correct language
    assert.calledWith(brainGetReplyStub, 'fr', 'gladys-upgraded.success', {
      previousGladysVersion: previousVersion,
      gladysVersion: currentVersion,
    });
    assert.calledWith(brainGetReplyStub, 'en', 'gladys-upgraded.success', {
      previousGladysVersion: previousVersion,
      gladysVersion: currentVersion,
    });
    assert.calledWith(brainGetReplyStub, 'de', 'gladys-upgraded.success', {
      previousGladysVersion: previousVersion,
      gladysVersion: currentVersion,
    });

    // Verify French admin received French release notes
    assert.calledWith(messageSendSystemMessageStub, frenchAdmin.selector, releaseNotes.fr_release_note_link);

    // Verify English and German admins received default (English) release notes
    assert.calledWith(messageSendSystemMessageStub, englishAdmin.selector, releaseNotes.default_release_note_link);
    assert.calledWith(messageSendSystemMessageStub, germanAdmin.selector, releaseNotes.default_release_note_link);
  });

  it('should only send the upgrade message and save the version when the version check is skipped', async () => {
    // getLatestGladysVersion resolves null when the instance is not an official release image
    variableGetValueStub.resolves(previousVersion);
    userGetByRoleStub.resolves([frenchAdmin, englishAdmin]);
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;
    gatewayGetLatestGladysVersionStub.resolves(null);

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    await system.checkIfGladysUpgraded(gateway, 0);

    // Only the upgrade message, no release note
    assert.calledTwice(messageSendSystemMessageStub);
    assert.calledWith(messageSendSystemMessageStub.firstCall, frenchAdmin.selector, 'Upgrade message');
    assert.calledWith(messageSendSystemMessageStub.secondCall, englishAdmin.selector, 'Upgrade message');

    // The version is still saved, so the upgrade message is not sent again at the next start
    assert.calledOnceWithExactly(variableSetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, currentVersion);
  });

  it('should not send notifications when no upgrade detected', async () => {
    // Setup stubs for no upgrade scenario
    variableGetValueStub.resolves(currentVersion);
    system.gladysVersion = currentVersion;

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify variable was retrieved but not set
    assert.calledOnceWithExactly(variableGetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION);
    assert.notCalled(variableSetValueStub);

    // Verify no messages were sent
    assert.notCalled(userGetByRoleStub);
    assert.notCalled(brainGetReplyStub);
    assert.notCalled(messageSendSystemMessageStub);
  });

  it('should only send notifications once when called multiple times', async () => {
    // First call - with upgrade
    variableGetValueStub.onFirstCall().resolves(previousVersion);
    userGetByRoleStub.resolves([frenchAdmin, englishAdmin, germanAdmin]);
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function first time
    await system.checkIfGladysUpgraded(gateway, 0);

    // Reset stubs for second call
    variableGetValueStub.reset();
    userGetByRoleStub.reset();
    brainGetReplyStub.reset();
    messageSendSystemMessageStub.reset();
    gatewayGetLatestGladysVersionStub.reset();

    // Second call - version now matches (no upgrade)
    variableGetValueStub.resolves(currentVersion);

    // Execute function second time
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify second call didn't send notifications
    assert.calledOnce(variableGetValueStub);
    assert.notCalled(userGetByRoleStub);
    assert.notCalled(brainGetReplyStub);
    assert.notCalled(messageSendSystemMessageStub);
  });

  it('should handle errors gracefully', async () => {
    // Setup stubs to throw error
    variableGetValueStub.rejects(new Error('Database error'));

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify no messages were sent
    assert.notCalled(userGetByRoleStub);
    assert.notCalled(brainGetReplyStub);
    assert.notCalled(messageSendSystemMessageStub);
  });

  it('should continue processing when sendSystemMessage fails for upgrade message', async () => {
    // Setup stubs
    variableGetValueStub.resolves(previousVersion);
    userGetByRoleStub.resolves([frenchAdmin, englishAdmin]);
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;

    // First call to sendSystemMessage fails, subsequent calls succeed
    messageSendSystemMessageStub.onFirstCall().rejects(new Error('Message service unavailable'));
    messageSendSystemMessageStub.resolves(null);

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function - should not throw
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify that processing continued despite the error
    // Should have attempted to send messages to both admins
    assert.calledWith(messageSendSystemMessageStub, frenchAdmin.selector);
    assert.calledWith(messageSendSystemMessageStub, englishAdmin.selector);

    // Verify version was still saved
    assert.calledOnceWithExactly(variableSetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, currentVersion);
  });

  it('should continue processing when sendSystemMessage fails for release note message', async () => {
    // Setup stubs
    variableGetValueStub.resolves(previousVersion);
    userGetByRoleStub.resolves([frenchAdmin]);
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;

    // First call succeeds (upgrade message), second call fails (release note)
    messageSendSystemMessageStub.onFirstCall().resolves(null);
    messageSendSystemMessageStub.onSecondCall().rejects(new Error('Message service unavailable'));

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    // Execute function - should not throw
    await system.checkIfGladysUpgraded(gateway, 0);

    // Verify that both messages were attempted
    assert.calledTwice(messageSendSystemMessageStub);
    assert.calledWith(messageSendSystemMessageStub.firstCall, frenchAdmin.selector, 'Upgrade message');
    assert.calledWith(messageSendSystemMessageStub.secondCall, frenchAdmin.selector, releaseNotes.fr_release_note_link);

    // Verify version was still saved despite the error
    assert.calledOnceWithExactly(variableSetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, currentVersion);
  });

  it('should send the upgrade message in English to an admin whose language has no brain answers', async () => {
    const japaneseAdmin = {
      id: '3b0d5f4e-8a3c-4f0e-9f57-1c2a6f1d9b21',
      language: 'ja',
      selector: 'japanese-admin',
      role: USER_ROLE.ADMIN,
    };
    variableGetValueStub.resolves(previousVersion);
    userGetByRoleStub.resolves([japaneseAdmin, frenchAdmin]);
    brainGetReplyStub.withArgs('ja').throws(new Error('No answer'));
    brainGetReplyStub.returns('Upgrade message');
    system.gladysVersion = currentVersion;

    const gateway = {
      getLatestGladysVersion: gatewayGetLatestGladysVersionStub,
    };

    await system.checkIfGladysUpgraded(gateway, 0);

    assert.calledWith(brainGetReplyStub, 'en', 'gladys-upgraded.success', {
      previousGladysVersion: previousVersion,
      gladysVersion: currentVersion,
    });
    assert.calledWith(messageSendSystemMessageStub, japaneseAdmin.selector, 'Upgrade message');
    assert.calledWith(messageSendSystemMessageStub, frenchAdmin.selector, 'Upgrade message');
    assert.calledOnceWithExactly(variableSetValueStub, SYSTEM_VARIABLE_NAMES.GLADYS_VERSION, currentVersion);
  });
});
