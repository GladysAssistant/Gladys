const { expect } = require('chai');
const sinon = require('sinon').createSandbox();

const { fake } = sinon;
const { IncomingMessageMock } = require('../../../../services/mcp/lib/IncomingMessageMock');

describe('IncomingMessageMock', () => {
  it('should initialize with provided values', () => {
    const method = 'POST';
    const headers = {
      'content-type': 'application/json',
      'x-custom-header': 'test-value',
    };
    const body = JSON.stringify({ test: 'data' });

    const request = new IncomingMessageMock(method, headers, body);

    expect(request.method).to.eq(method);
    expect(request.url).to.eq('http://localhost/mock');
    expect(request.body).to.eq(body);
    expect(request.listeners).to.deep.equal({});
    expect(request.reloadNavigation).to.eq(false);
  });

  it('should create rawHeaders array', () => {
    const headers = {
      'content-type': 'application/json',
      'x-custom-header': 'test-value',
    };

    const request = new IncomingMessageMock('GET', headers, '');

    expect(request.rawHeaders).to.deep.equal(['content-type', 'application/json', 'x-custom-header', 'test-value']);
  });

  it('should lower-case the header names and keep the raw headers as received', () => {
    const request = new IncomingMessageMock('POST', { 'Content-Type': 'application/json', Accept: 'text/Plain' }, '');

    expect(request.headers).to.deep.equal({ 'content-type': 'application/json', accept: 'text/Plain' });
    expect(request.rawHeaders).to.deep.equal(['Content-Type', 'application/json', 'Accept', 'text/Plain']);
  });

  it('should register event listeners with on() method', () => {
    const request = new IncomingMessageMock('GET', {}, '');

    const dataListener = fake();
    const endListener = fake();

    request.on('data', dataListener);
    request.on('end', endListener);

    expect(request.listeners.data).to.eq(dataListener);
    expect(request.listeners.end).to.eq(endListener);
  });

  it('should remove event listener with off() method', () => {
    const request = new IncomingMessageMock('GET', {}, '');

    const dataListener = fake();
    const endListener = fake();

    request.on('data', dataListener);
    request.on('end', endListener);
    request.off('data', dataListener);

    expect(request.listeners.data).to.eq(undefined);
    expect(request.listeners.end).to.eq(endListener);
  });

  it('should end the stream at once with resume() method', () => {
    const request = new IncomingMessageMock('POST', {}, '{}');

    const endListener = fake();
    request.on('end', endListener);

    const result = request.resume();

    expect(endListener.callCount).to.eq(1);
    expect(result).to.eq(request);
  });

  it('should not throw when resume() is called without end listener', () => {
    const request = new IncomingMessageMock('POST', {}, '{}');

    expect(() => request.resume()).to.not.throw();
  });

  it('should parse JSON body with json() method', () => {
    const bodyObject = {
      message: 'Hello',
      count: 42,
      nested: { value: true },
    };
    const bodyString = JSON.stringify(bodyObject);

    const request = new IncomingMessageMock('POST', {}, bodyString);

    const parsed = request.json();

    expect(parsed).to.deep.equal(bodyObject);
  });

  it('should return this when calling destroy()', () => {
    const request = new IncomingMessageMock('GET', {}, '');

    const result = request.destroy();

    expect(result).to.eq(request);
  });
});
