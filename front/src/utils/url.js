function isUrlInArray(url, array) {
  let splittedUrl = url.split('?')[0];
  if (splittedUrl.substring(splittedUrl.length - 1) === '/') {
    splittedUrl = splittedUrl.substring(0, splittedUrl.length - 1);
  }
  if (array.includes(splittedUrl)) {
    return true;
  }
  return false;
}

// A return URL is only accepted when it is a path on this same origin:
// it must start with "/" but not with "//" or "/\\" (which browsers treat as
// protocol-relative URLs pointing to another domain).
function isSafeReturnUrl(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\');
}

// Shown in place of the password of a URL: always the same length, so it says
// nothing about the real one
const HIDDEN_PASSWORD = '••••••';

// scheme://user:password@host... As in any URL parser, the user stops at the
// first ":" and the password at the last "@" before the path: a password
// holding an unencoded "@" is hidden whole. A URL without a password
// (rtsp://user@host:554) is left as is. The scheme is bounded so that a long
// value without any URL (a token, a key) is scanned in linear time.
const URL_PASSWORD_REGEX = /([a-z][a-z0-9+.-]{0,31}:\/\/[^\s/?#:]*:)[^\s/?#]+@/gi;

// Display only: a device param such as CAMERA_URL must keep its password,
// the server needs it to open the stream
function hideUrlPassword(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return value.replace(URL_PASSWORD_REGEX, `$1${HIDDEN_PASSWORD}@`);
}

export { isUrlInArray, isSafeReturnUrl, hideUrlPassword };
