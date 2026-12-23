var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11313;

describe('Content-Type header parsing', function() {

  var server, type, body;

  before(function(done) {
    server = http.createServer(function(req, res) {
      res.writeHead(200, { 'Content-Type': type });
      res.end(body);
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  ;[
    'application/json',
    'Application/JSON',
    'application/json ; charset=utf-8'
  ].forEach(function(value) {
    it('parses JSON sent as "' + value + '"', function(done) {
      type = value;
      body = '{"foo":"bar"}';

      needle.get('localhost:' + port, function(err, resp) {
        should.not.exist(err);
        resp.body.should.eql({ foo: 'bar' });
        resp.parser.should.eql('json');
        done();
      })
    })
  })

  ;[
    'text/plain; charset=iso-8859-1',
    'text/plain; charset="iso-8859-1"',
    'text/plain;charset=ISO-8859-1',
    'text/plain; Charset=iso-8859-1',
    'text/plain; format=flowed; charset=iso-8859-1',
    'text/plain; charset=iso-8859-1 ; format=flowed'
  ].forEach(function(value) {
    it('decodes the body sent as "' + value + '"', function(done) {
      type = value;
      body = Buffer.from([0x63, 0x61, 0x66, 0xe9]);

      needle.get('localhost:' + port, function(err, resp) {
        should.not.exist(err);
        resp.body.should.eql('caf\u00e9');
        done();
      })
    })
  })

})
