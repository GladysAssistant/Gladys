const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { assert: sinonAssert, fake } = sinon;

const db = require('../../../models');
const { NotFoundError } = require('../../../utils/coreErrors');
const { buildSupervisor, seedExternalService, TEST_CONTAINERS_MANIFEST } = require('./testUtils.test');

describe('externalIntegration.createIntegrationContainer', () => {
  it('should rotate the token and save the new container id', async () => {
    const service = await seedExternalService({ container_id: null, token_version: 4 });
    const { externalIntegration, system } = buildSupervisor();
    const container = await externalIntegration.createIntegrationContainer(service);
    expect(container).to.have.property('id', 'container-1');
    sinonAssert.notCalled(system.removeContainer);
    const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
    expect(serviceInDb.token_version).to.equal(5);
    expect(serviceInDb.container_id).to.equal('container-1');
  });

  it('should recreate the container even when the old one cannot be removed', async () => {
    const service = await seedExternalService({ container_id: 'old-container' });
    const { externalIntegration, system } = buildSupervisor({
      system: {
        removeContainer: fake.rejects(new Error('CANNOT_REMOVE')),
      },
    });
    const container = await externalIntegration.createIntegrationContainer(service);
    expect(container).to.have.property('id', 'container-1');
    sinonAssert.calledOnce(system.createContainer);
  });

  it('should connect the main container to the private network of a multi-container integration', async () => {
    const service = await seedExternalService({ container_id: null, manifest: TEST_CONTAINERS_MANIFEST });
    const { externalIntegration, system } = buildSupervisor();
    await externalIntegration.createIntegrationContainer(service);
    sinonAssert.calledWith(system.connectToNetwork, 'gladys-int-ext-dev-open-meteo-demo', 'container-1');
  });

  it('should not touch the private network without declared sub-containers', async () => {
    const service = await seedExternalService({ container_id: null });
    const { externalIntegration, system } = buildSupervisor();
    await externalIntegration.createIntegrationContainer(service);
    sinonAssert.notCalled(system.connectToNetwork);
  });

  describe('when the integration was uninstalled in the meantime', () => {
    // a start or an update read the row, then the uninstall revoked the tokens. The uninstall
    // may even be over when the container is created
    const uninstallThenCreate = async (overrides) => {
      const service = await seedExternalService({ container_id: null, token_version: 4 });
      const supervisor = buildSupervisor(overrides);
      const { externalIntegration } = supervisor;
      await db.Service.update({ token_version: 5 }, { where: { id: service.id } });
      try {
        await externalIntegration.createIntegrationContainer(service);
        throw new Error('should have thrown');
      } catch (e) {
        expect(e).to.be.instanceOf(NotFoundError);
      }
      const serviceInDb = await db.Service.findOne({ where: { id: service.id } });
      expect(serviceInDb.container_id).to.equal(null);
      return supervisor;
    };

    it('should remove the container it has just created', async () => {
      const { system } = await uninstallThenCreate();
      sinonAssert.calledOnceWithExactly(system.removeContainer, 'container-1', { force: true });
    });

    it('should still refuse when that container cannot be removed', async () => {
      const removeContainer = fake.rejects(new Error('CANNOT_REMOVE'));
      await uninstallThenCreate({ system: { removeContainer } });
      sinonAssert.calledOnce(removeContainer);
    });
  });
});
