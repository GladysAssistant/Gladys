import { hideUrlPassword } from '../../../src/utils/url';

describe('URL utils - hideUrlPassword', () => {
  it('hides the password of an RTSP URL', () => {
    expect(hideUrlPassword('rtsp://admin:MySecret42@192.168.101.119:554/h264Preview_01_main')).to.equal(
      'rtsp://admin:••••••@192.168.101.119:554/h264Preview_01_main'
    );
  });

  it('hides a percent-encoded password whole', () => {
    // p@ss#/1 as the Reolink integration builds it
    expect(hideUrlPassword('rtsp://admin:p%40ss%23%2F1@192.168.1.42:554/h265Preview_01_sub')).to.equal(
      'rtsp://admin:••••••@192.168.1.42:554/h265Preview_01_sub'
    );
  });

  it('hides an unencoded "@" of the password too', () => {
    expect(hideUrlPassword('rtsp://admin:p@ss@192.168.1.42:554/stream')).to.equal(
      'rtsp://admin:••••••@192.168.1.42:554/stream'
    );
  });

  it('splits the user from the password at the first ":"', () => {
    expect(hideUrlPassword('rtsp://user@home:secret@192.168.1.42/stream')).to.equal(
      'rtsp://user@home:••••••@192.168.1.42/stream'
    );
  });

  it('hides the password of any scheme', () => {
    expect(hideUrlPassword('mqtt://gladys:secret@192.168.1.10:1883')).to.equal(
      'mqtt://gladys:••••••@192.168.1.10:1883'
    );
    expect(hideUrlPassword('https://user:secret@example.com/path?query=1')).to.equal(
      'https://user:••••••@example.com/path?query=1'
    );
  });

  it('hides every URL password of a value', () => {
    expect(hideUrlPassword('main rtsp://a:one@10.0.0.1/main, sub rtsp://a:two@10.0.0.1/sub')).to.equal(
      'main rtsp://a:••••••@10.0.0.1/main, sub rtsp://a:••••••@10.0.0.1/sub'
    );
  });

  it('leaves a URL without a password untouched', () => {
    expect(hideUrlPassword('rtsp://192.168.1.42:554/stream')).to.equal('rtsp://192.168.1.42:554/stream');
    expect(hideUrlPassword('rtsp://admin@192.168.1.42:554/stream')).to.equal('rtsp://admin@192.168.1.42:554/stream');
    expect(hideUrlPassword('rtsp://admin:@192.168.1.42:554/stream')).to.equal('rtsp://admin:@192.168.1.42:554/stream');
    // a port, then an "@" in the path or the query: no password there
    expect(hideUrlPassword('https://example.com:8443/@gladys')).to.equal('https://example.com:8443/@gladys');
    expect(hideUrlPassword('http://admin@192.168.1.42:8080?next=a@b')).to.equal(
      'http://admin@192.168.1.42:8080?next=a@b'
    );
  });

  it('leaves other values untouched', () => {
    expect(hideUrlPassword('192.168.1.42')).to.equal('192.168.1.42');
    expect(hideUrlPassword('user:password@host')).to.equal('user:password@host');
    expect(hideUrlPassword('')).to.equal('');
    expect(hideUrlPassword(null)).to.equal(null);
    expect(hideUrlPassword(undefined)).to.equal(undefined);
    expect(hideUrlPassword(42)).to.equal(42);
  });

  it('reads a long value without a URL in linear time', () => {
    // a key or a token published as a param: an unbounded scheme made this
    // quadratic, about a second for 50,000 characters
    const token = 'a'.repeat(200000);
    const start = performance.now();
    expect(hideUrlPassword(token)).to.equal(token);
    expect(performance.now() - start).to.be.lessThan(500);
  });
});
