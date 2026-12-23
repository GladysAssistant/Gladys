const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake, assert } = sinon;

const Service = require('../../../lib/service');
const StateManager = require('../../../lib/state');
const db = require('../../../models');
const { SERVICE_STATUS } = require('../../../utils/constants');
const { ServiceNotConfiguredError } = require('../../../utils/coreErrors');

const services = {};
const serviceName = 'fake-service';

describe('service.start', () => {
  let serviceImpl;
  let stateManager;
  let service;

  beforeEach(async () => {
    serviceImpl = {
      selector: serviceName,
      name: serviceName,
      version: '0.1.0',
    };

    stateManager = new StateManager();
    stateManager.setState('service', serviceName, serviceImpl);
    service = new Service(services, stateManager);

    await db.Service.create(serviceImpl);
  });

  afterEach(async () => {
    const serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });

    await serviceInDb.destroy();

    sinon.reset();
  });

  it('should start a service, and set status to RUNNING', async () => {
    serviceImpl.start = fake.resolves(null);

    const result = await service.start(serviceName);

    const serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });

    expect(serviceInDb.status).eq(SERVICE_STATUS.RUNNING);
    expect(result.status).eq(SERVICE_STATUS.RUNNING);
    assert.calledOnce(serviceImpl.start);
  });

  it('should fail starting a service, and set status to ERROR', async () => {
    serviceImpl.start = fake.rejects(null);

    const result = await service.start(serviceName);

    const serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });

    expect(serviceInDb.status).eq(SERVICE_STATUS.ERROR);
    expect(result.status).eq(SERVICE_STATUS.ERROR);
    assert.calledOnce(serviceImpl.start);
  });

  it('should fail starting a service (dut to config), and set status to RUNNING', async () => {
    serviceImpl.start = fake.rejects(new ServiceNotConfiguredError('error'));

    const result = await service.start(serviceName);

    const serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });

    expect(serviceInDb.status).eq(SERVICE_STATUS.RUNNING);
    expect(result.status).eq(SERVICE_STATUS.RUNNING);
    assert.calledOnce(serviceImpl.start);
  });

  it('should not start service, and not change status', async () => {
    serviceImpl.start = fake.resolves(null);

    let serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });
    serviceInDb.update({ status: SERVICE_STATUS.LOADING });

    const result = await service.start(serviceName);

    serviceInDb = await db.Service.findOne({
      where: {
        name: serviceName,
      },
    });

    expect(serviceInDb.status).eq(SERVICE_STATUS.RUNNING);
    expect(result.status).eq(SERVICE_STATUS.RUNNING);
    assert.calledOnce(serviceImpl.start);
  });

  it('should leave the status of a service which is not loaded as it is', async () => {
    // the row of an external integration whose uninstall waits for its last devices: an ERROR
    // written over STOPPED would start it again with Gladys
    stateManager.deleteState('service', serviceName);
    await db.Service.update({ status: SERVICE_STATUS.STOPPED }, { where: { name: serviceName } });

    const result = await service.start(serviceName);

    const serviceInDb = await db.Service.findOne({ where: { name: serviceName } });
    expect(serviceInDb.status).eq(SERVICE_STATUS.STOPPED);
    expect(result.status).eq(SERVICE_STATUS.STOPPED);
  });

  it('should not write its final status over the one of an uninstall made during the start', async () => {
    serviceImpl.start = fake(async () => {
      stateManager.deleteState('service', serviceName);
      await db.Service.update({ status: SERVICE_STATUS.STOPPED }, { where: { name: serviceName } });
      throw new Error('EXTERNAL_INTEGRATION_NOT_FOUND');
    });

    const result = await service.start(serviceName);

    const serviceInDb = await db.Service.findOne({ where: { name: serviceName } });
    expect(serviceInDb.status).eq(SERVICE_STATUS.STOPPED);
    expect(result.status).eq(SERVICE_STATUS.STOPPED);
  });

  it('should return null when the service does not exist', async () => {
    expect(await service.start('unknown-service')).to.equal(null);
  });
});
