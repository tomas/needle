// based on the qs module, but handles null objects as expected
// fixes by Tomas Pollak.

var toString = Object.prototype.toString;

function stringify(obj, prefix) {
  if (prefix && (obj === null || typeof obj == 'undefined')) {
    return prefix + '=';
  } else if (toString.call(obj) == '[object Array]') {
    return stringifyArray(obj, prefix);
  } else if (toString.call(obj) == '[object Object]') {
    return stringifyObject(obj, prefix);
  } else if (toString.call(obj) == '[object Date]') {
    var date = obj.toISOString();
    return prefix ? prefix + '=' + encodeURIComponent(date) : date;
  } else if (prefix) { // string inside array or hash
    return prefix + '=' + encodeURIComponent(String(obj));
  } else if (String(obj).indexOf('=') !== -1) { // string with equal sign
    return String(obj);
  } else {
    throw new TypeError('Cannot build a querystring out of: ' + obj);
  }
};

function is_nested(obj) {
  var type = toString.call(obj);
  return type == '[object Array]' || type == '[object Object]';
}

function stringifyArray(arr, prefix) {
  var ret = [];

  // when an item has fields of its own we need to send the indexes, otherwise
  // the receiver cannot tell which item each of those fields belongs to.
  var indexed = arr.some(is_nested);

  for (var i = 0, len = arr.length; i < len; i++) {
    if (prefix)
      ret.push(stringify(arr[i], prefix + (indexed ? '[' + i + ']' : '[]')));
    else
      ret.push(stringify(arr[i]));
  }

  return ret.filter(Boolean).join('&');
}

function stringifyObject(obj, prefix) {
  var ret = [];

  Object.keys(obj).forEach(function(key) {
    ret.push(stringify(obj[key], prefix
      ? prefix + '[' + encodeURIComponent(key) + ']'
      : encodeURIComponent(key)));
  })

  // an empty array or object contributes no pair, so drop it instead of
  // leaving a leading, trailing or doubled '&' in the querystring.
  return ret.filter(Boolean).join('&');
}

exports.build = stringify;
