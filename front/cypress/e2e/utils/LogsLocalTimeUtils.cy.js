import { showLogsInLocalTime } from '../../../src/utils/logsLocalTime';

// Computed without dayjs, so the test holds in any time zone.
const pad = value => String(value).padStart(2, '0');
const localTime = (timestamp, fraction = '') => {
  const date = new Date(timestamp);
  const minutes = -date.getTimezoneOffset();
  const offset = `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${fraction} ${offset}`
  );
};

describe('Logs utils - showLogsInLocalTime', () => {
  it('shows the UTC time of the integration SDK in local time, winter and summer', () => {
    expect(showLogsInLocalTime('[2026-12-23T19:21:43.390Z] [INFO] Ready')).to.equal(
      `[${localTime('2026-12-23T19:21:43Z', '.390')}] [INFO] Ready`
    );
    expect(showLogsInLocalTime('[2026-07-01T22:30:00.005Z] [INFO] Ready')).to.equal(
      `[${localTime('2026-07-01T22:30:00Z', '.005')}] [INFO] Ready`
    );
  });

  it('never shifts twice a time already written with its offset, with or without a colon', () => {
    const expected = `[${localTime('2026-12-23T19:21:43Z', '.390')}] Ready`;
    ['+01:00', '+0100'].forEach(offset => {
      expect(showLogsInLocalTime(`[2026-12-23T20:21:43.390${offset}] Ready`)).to.equal(expected);
    });
    expect(showLogsInLocalTime('[2026-12-23T15:51:43.390-0330] Ready')).to.equal(expected);
  });

  it('converts every line, with or without brackets, and keeps the others', () => {
    const local = localTime('2026-12-23T19:21:43Z', '.390');
    expect(
      showLogsInLocalTime('[2026-12-23T19:21:43.390Z] one\n    at stack.js:12\n2026-12-23T19:21:43.390Z two\n')
    ).to.equal(`[${local}] one\n    at stack.js:12\n${local} two\n`);
  });

  it('keeps the fraction of a second as it was written', () => {
    ['', '.4', '.123456', '.123789012'].forEach(fraction => {
      expect(showLogsInLocalTime(`[2026-12-23T19:21:43${fraction}Z] Ready`)).to.equal(
        `[${localTime('2026-12-23T19:21:43Z', fraction)}] Ready`
      );
    });
  });

  it('leaves alone a time without a zone, a time inside a message and an impossible date', () => {
    [
      '2026-12-23T19:21:43: mosquitto version 2.0 starting',
      '[2026-12-23 19:21:43] Ready',
      'Next run at 2026-12-23T19:21:43.390Z',
      '[2026-99-99T19:21:43.390Z] Ready',
      ''
    ].forEach(line => {
      expect(showLogsInLocalTime(line)).to.equal(line);
    });
  });
});
