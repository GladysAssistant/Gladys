import 'dayjs/locale/fr';
import { showLogsInLocalTime } from '../../../src/utils/logsLocalTime';

// Computed without dayjs, so the test holds in any time zone.
const pad = (value, length = 2) => String(value).padStart(length, '0');
const localTime = (timestamp, language) => {
  const date = new Date(timestamp);
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const minutes = -date.getTimezoneOffset();
  const offset = `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  const calendar = language === 'fr' ? `${day}/${month}` : `${month}/${day}`;
  return (
    `${calendar}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:` +
    `${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)} ${offset}`
  );
};

describe('Logs utils - showLogsInLocalTime', () => {
  it('shows the UTC time of the integration SDK in local time, winter and summer', () => {
    ['2026-12-23T19:21:43.390Z', '2026-07-01T22:30:00.005Z'].forEach(utc => {
      expect(showLogsInLocalTime(`[${utc}] [INFO] Ready`, 'fr')).to.equal(`[${localTime(utc, 'fr')}] [INFO] Ready`);
      expect(showLogsInLocalTime(`[${utc}] [INFO] Ready`, 'en')).to.equal(`[${localTime(utc, 'en')}] [INFO] Ready`);
    });
  });

  it('never shifts twice a time already written with its offset', () => {
    expect(showLogsInLocalTime('[2026-12-23T20:21:43.390+01:00] [INFO] Ready', 'fr')).to.equal(
      showLogsInLocalTime('[2026-12-23T19:21:43.390Z] [INFO] Ready', 'fr')
    );
  });

  it('converts every line, with or without brackets, and keeps the others', () => {
    const utc = '2026-12-23T19:21:43.390Z';
    const local = localTime(utc, 'fr');
    expect(showLogsInLocalTime(`[${utc}] one\n    at stack.js:12\n${utc} two\n`, 'fr')).to.equal(
      `[${local}] one\n    at stack.js:12\n${local} two\n`
    );
  });

  it('adds no milliseconds to a time written without them', () => {
    const local = localTime('2026-12-23T19:21:43.000Z', 'fr').replace('.000', '');
    expect(showLogsInLocalTime('[2026-12-23T19:21:43Z] Ready', 'fr')).to.equal(`[${local}] Ready`);
  });

  it('falls back to English when the language is unknown', () => {
    const utc = '2026-12-23T19:21:43.390Z';
    [undefined, null, '', 'xx'].forEach(language => {
      expect(showLogsInLocalTime(`[${utc}] Ready`, language)).to.equal(`[${localTime(utc, 'en')}] Ready`);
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
      expect(showLogsInLocalTime(line, 'fr')).to.equal(line);
    });
  });
});
