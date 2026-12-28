var should = require('should'),
    needle = require('./../'),
    http   = require('http');

var port = 11319;

describe('query params in promise requests', function() {

  if (typeof Promise === 'undefined') return;

  var server, received,
      url = 'http://localhost:' + port + '/search';

  before(function(done) {
    server = http.createServer(function(req, res) {
      received = req;
      res.end();
    }).listen(port, done);
  })

  after(function(done) {
    server.close(done);
  })

  ;['query', 'params'].forEach(function(key) {

    it('sends the `' + key + '` option as querystring, and keeps the other options', function() {
      var options = { headers: { 'x-custom': 'yes' } };
      options[key] = { token: 'hello' };

      return needle('get', url, options).then(function() {
        received.url.should.equal('/search?token=hello');
        received.headers['x-custom'].should.equal('yes');
      })
    })

  })

  it('sends the `query` option if no method is passed', function() {
    return needle(url, { query: { token: 'hello' } }).then(function() {
      received.url.should.equal('/search?token=hello');
    })
  })

  it('sends data as querystring if both data and options are passed', function() {
    return needle('get', url, { token: 'hello' }, {}).then(function() {
      received.url.should.equal('/search?token=hello');
    })
  })

  it('sends no querystring if the options have no query', function() {
    return needle('get', url, { headers: { 'x-custom': 'yes' } }).then(function() {
      received.url.should.equal('/search');
      received.headers['x-custom'].should.equal('yes');
    })
  })

  it('does not fail if the options are null', function() {
    return needle('get', url, null).then(function() {
      received.url.should.equal('/search');
    })
  })

})
