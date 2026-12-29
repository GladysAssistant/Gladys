class IncomingMessageMock {
  constructor(method, headers, body) {
    this.method = method;
    // Header names are lower-cased like in a Node.js IncomingMessage: the MCP SDK reads them that way
    this.headers = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
    this.rawHeaders = Object.entries(headers).flatMap(([key, value]) => [key, value]);
    this.url = 'http://localhost/mock';
    this.body = body;
    this.listeners = {};
    this.reloadNavigation = false;
  }

  on(event, cb) {
    this.listeners[event] = cb;
  }

  off(event) {
    delete this.listeners[event];
  }

  resume() {
    // The body is already parsed, nothing is left to read
    this.listeners.end?.();

    return this;
  }

  json() {
    return JSON.parse(this.body);
  }

  destroy(error) {
    return this;
  }
}

module.exports = {
  IncomingMessageMock,
};
