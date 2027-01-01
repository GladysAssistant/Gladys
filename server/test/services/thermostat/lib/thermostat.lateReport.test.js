const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const {
  noteReplacedSetpoint,
  forgetReplacedSetpoint,
  forgetAllReplacedSetpoints,
  isLateReport,
} = require('../../../../services/thermostat/lib/thermostat.lateReport');

describe('thermostat.lateReport', () => {
  let clock;
  let selfWritten;

  beforeEach(() => {
    clock = sinon.useFakeTimers({ now: 1798692303000, toFake: ['Date'] });
    selfWritten = new Map();
  });

  afterEach(() => {
    sinon.restore();
  });

  it('should not take a report for a late one when nothing was written', () => {
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(false);
  });

  it('should recognise the replaced setpoint of the written feature only', () => {
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 16.5);

    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(true);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 19)).to.equal(false);
    expect(isLateReport(selfWritten, 'other-setpoint', 16.5)).to.equal(false);
    expect(isLateReport(new Map(), 'netatmo-setpoint', 16.5)).to.equal(false);
  });

  it('should stop recognising it 3 seconds after the write', () => {
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 16.5);

    clock.tick(2999);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(true);
    clock.tick(1);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(false);
  });

  it('should give each of two close writes its own delay', () => {
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 16.5);
    clock.tick(2000);
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 22.5);

    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(true);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 22.5)).to.equal(true);
    clock.tick(1500);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(false);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 22.5)).to.equal(true);
  });

  it('should forget the setpoint of a failed write, and keep the others', () => {
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 16.5);
    const failed = noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 22.5);

    forgetReplacedSetpoint(selfWritten, 'netatmo-setpoint', failed);

    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(true);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 22.5)).to.equal(false);
  });

  it('should forget every replaced setpoint of a feature, and keep those of the others', () => {
    forgetAllReplacedSetpoints(selfWritten, 'netatmo-setpoint');
    noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 16.5);
    const pending = noteReplacedSetpoint(selfWritten, 'netatmo-setpoint', 22.5);
    noteReplacedSetpoint(selfWritten, 'other-setpoint', 16.5);

    forgetAllReplacedSetpoints(selfWritten, 'netatmo-setpoint');
    // The write still pending fails afterwards.
    forgetReplacedSetpoint(selfWritten, 'netatmo-setpoint', pending);

    expect(isLateReport(selfWritten, 'netatmo-setpoint', 16.5)).to.equal(false);
    expect(isLateReport(selfWritten, 'netatmo-setpoint', 22.5)).to.equal(false);
    expect(isLateReport(selfWritten, 'other-setpoint', 16.5)).to.equal(true);
  });
});
