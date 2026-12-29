var readFile = require('fs').readFile,
    basename = require('path').basename,
    toString = Object.prototype.toString;

exports.build = function(data, boundary, callback) {

  if (typeof data != 'object' || typeof data.pipe == 'function')
    return callback(new Error('Multipart builder expects data as key/val object.'));

  var body   = '',
      object = flatten(data),
      count  = Object.keys(object).length,
      failed = false;

  if (count === 0)
    return callback(new Error('Empty multipart body. Invalid data.'))

  function done(err, section) {
    if (failed) return; // error already reported
    if (err) {
      failed = true;
      return callback(err);
    }
    if (section) body += section;
    --count || callback(null, body + '--' + boundary + '--');
  };

  for (var key in object) {
    // only own properties are fields; inherited ones (e.g. from a
    // polluted Object.prototype) must not end up in the body
    if (!Object.prototype.hasOwnProperty.call(object, key)) continue;
    var value = object[key];
    if (value === null || typeof value == 'undefined') {
      done();
    } else if (Buffer.isBuffer(value)) {
      var part = { buffer: value, content_type: 'application/octet-stream' };
      generate_part(key, part, boundary, done);
    } else {
      var part = (value.buffer || value.file || value.content_type) ? value : { value: value };
      generate_part(key, part, boundary, done);
    }
  }

}

// the body is written as latin1, which would cut 'Ģ' down to a quote. encode first.
function to_binary(str) {
  return Buffer.from(str, 'utf8').toString('binary');
}

// keep quotes and newlines from breaking out of a header
function escape_name(name) {
  return to_binary(String(name).replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22'));
}

function strip_newlines(value) {
  return to_binary(String(value).replace(/[\r\n]/g, ''));
}

function generate_part(name, part, boundary, callback) {

  var return_part = '--' + boundary + '\r\n';
  return_part += 'Content-Disposition: form-data; name="' + escape_name(name) + '"';

  function append(data, filename, force_binary) {
    if (data) {
      // a file or buffer upload without an explicit type is binary data,
      // the same default a bare Buffer field already gets in build()
      var content_type = part.content_type || 'application/octet-stream';
      var binary = force_binary || content_type.indexOf('text') == -1;
      return_part += '; filename="' + encodeURIComponent(filename) + '"\r\n';
      if (binary) return_part += 'Content-Transfer-Encoding: binary\r\n';
      return_part += 'Content-Type: ' + strip_newlines(content_type) + '\r\n\r\n';
      return_part += binary ? data.toString('binary') : data.toString('utf8');
    }

    callback(null, return_part + '\r\n');
  };

  if (part.file || part.buffer) {

    var filename = part.filename ? part.filename : part.file ? basename(part.file) : name;
    if (part.buffer) return append(part.buffer, filename, true);

    readFile(part.file, function(err, data) {
      if (err) return callback(err);
      append(data, filename, true);
    });

  } else {
    var value = part.value;
    if (value === null || typeof value == 'undefined')
      throw new Error('value missing for multipart!')

    if (toString.call(value) == '[object Date]')
      value = value.toISOString();

    if (typeof value == 'object')
      return callback(new Error('Object received for ' + name + ', expected string.'))

    if (part.content_type) {
      return_part += '\r\n';
      return_part += 'Content-Type: ' + strip_newlines(part.content_type);
    }

    return_part += '\r\n\r\n';
    return_part += Buffer.from(String(value), 'utf8').toString('binary');
    append();

  }

}

// flattens nested objects for multipart body
function flatten(object, into, prefix) {
  into = into || {};

  for(var key in object) {
    // skip inherited enumerable properties, they are not form fields
    if (!Object.prototype.hasOwnProperty.call(object, key)) continue;
    var prefix_key = prefix ? prefix + '[' + key + ']' : key;
    var prop = object[key];

    if (prop && typeof prop === 'object' && toString.call(prop) != '[object Date]' && !(prop.buffer || prop.file || prop.content_type))
      flatten(prop, into, prefix_key)
    else
      into[prefix_key] = prop;
  }

  return into;
}
