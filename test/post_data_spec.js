var needle  = require('..'),
    http    = require('http'),
    should  = require('should'),
    sinon   = require('sinon'),
    stream  = require('stream'),
    helpers = require('./helpers');

var multiparts = ['----------------------NODENEEDLEHTTPCLIENT'];
multiparts.push(['Content-Disposition: form-data; name=\"foo\"'])
multiparts.push(['\r\nbar\r\n----------------------NODENEEDLEHTTPCLIENT--'])
// multiparts.push(['Content-Disposition: form-data; name=\"test\"'])
// multiparts.push(['\r\næµè¯\r\n----------------------NODENEEDLEHTTPCLIENT--'])
// multiparts.push(['\r\n' + Buffer.from('测试').toString() + '\r\n----------------------NODENEEDLEHTTPCLIENT--'])


describe('post data (e.g. request body)', function() {

  var stub, spy, server;

  before(function(done) {
    server = helpers.server({ port: 4321 }, done);
  })

  after(function(done) {
    server.close(done);
  })

  afterEach(function() {
    if (stub) stub.restore();
    if (spy) spy.restore();
  })

  function get(data, opts, cb) {
    return needle.request('get', 'http://localhost:' + 4321, data, opts, cb)
  }

  function post(data, opts, cb) {
    return needle.request('post', 'http://localhost:' + 4321, data, opts, cb)
  }

  function spystub_request() {
    var http_req = http.request;
    stub = sinon.stub(http, 'request').callsFake(function(opts, cb) {
      var req = http_req(opts, cb);
      spy = sinon.spy(req, 'write');
      return req;
    })
  }

  function check_request(method) {
    stub.calledOnce.should.be.true;
    stub.args[0][0]['headers']['host'].should.equal('localhost:4321');
    stub.args[0][0]['method'].should.equal(method);
  }

  describe('with multipart: true', function() {

    describe('with falsy field values', function() {

      var values = [
        { name: 'zero', value: 0, text: '0' },
        { name: 'false', value: false, text: 'false' },
        { name: 'empty string', value: '', text: '' }
      ];

      values.forEach(function(item) {

        function check(data, name, content_type, done) {
          post(data, { multipart: true }, function(err, resp) {
            should.not.exist(err);
            var headers = 'Content-Disposition: form-data; name="' + name + '"';
            if (content_type) headers += '\r\nContent-Type: ' + content_type;
            resp.body.body.should.containEql(headers + '\r\n\r\n' + item.text + '\r\n');
            done();
          })
        }

        it('sends ' + item.name + ' as a field', function(done) {
          check({ field: item.value }, 'field', null, done);
        })

        it('sends ' + item.name + ' as a nested field', function(done) {
          check({ fields: { field: item.value } }, 'fields[field]', null, done);
        })

        it('sends ' + item.name + ' as an array item', function(done) {
          check({ fields: [item.value] }, 'fields[0]', null, done);
        })

        it('sends ' + item.name + ' with a custom Content-Type', function(done) {
          check({ field: { value: item.value, content_type: 'text/plain' } }, 'field', 'text/plain', done);
        })

      })

    })

    describe('with Date fields', function() {

      var iso = '2026-01-02T03:04:05.006Z';

      function check(data, fields, done) {
        post(data, { multipart: true }, function(err, resp) {
          if (err) return done(err);
          Object.keys(fields).forEach(function(name) {
            resp.body.body.should.containEql('name="' + name + '"\r\n\r\n' + fields[name] + '\r\n');
          });
          done();
        });
      }

      it('sends a Date as the only field', function(done) {
        check({ created: new Date(iso) }, { created: iso }, done);
      });

      it('sends nested Dates without changing the input', function(done) {
        var date = new Date(iso), data = { meta: { created: date }, title: 'kept' };
        check(data, { 'meta[created]': iso, title: 'kept' }, function(err) {
          if (err) return done(err);
          data.meta.created.should.equal(date);
          date.toISOString().should.equal(iso);
          done();
        });
      });

      it('sends Dates in arrays', function(done) {
        check({ dates: [new Date(iso), new Date(0)] }, {
          'dates[0]': iso,
          'dates[1]': '1970-01-01T00:00:00.000Z'
        }, done);
      });

      it('sends a Date alongside a buffer upload', function(done) {
        check({ created: new Date(iso), upload: {
          buffer: Buffer.from('file contents'), filename: 'data.txt', content_type: 'text/plain'
        } }, { created: iso }, done);
      });

      it('sends a Date alongside an asynchronous file upload', function(done) {
        check({ created: new Date(iso), upload: {
          file: __dirname + '/keys/ssl.cert', content_type: 'text/plain'
        } }, { created: iso }, done);
      });

      it('sends a Date from another realm', function(done) {
        var date = require('vm').runInNewContext('new Date("' + iso + '")');
        check({ created: date }, { created: iso }, done);
      });

      it('sends Date values with an explicit Content-Type', function(done) {
        var date = new Date(iso), field = { value: date, content_type: 'text/plain' };
        post({ created: field }, { multipart: true }, function(err, resp) {
          if (err) return done(err);
          resp.body.body.should.containEql('name="created"\r\nContent-Type: text/plain\r\n\r\n' + iso + '\r\n');
          field.value.should.equal(date);
          done();
        });
      });

    });

    describe('with file uploads without a content_type', function() {

      it('sends a buffer upload as application/octet-stream', function(done) {
        post({ upload: { buffer: Buffer.from('file contents'), filename: 'data.txt' } },
          { multipart: true }, function(err, resp) {
            should.not.exist(err);
            resp.body.body.should.containEql(
              'name="upload"; filename="data.txt"\r\n' +
              'Content-Transfer-Encoding: binary\r\n' +
              'Content-Type: application/octet-stream\r\n\r\nfile contents\r\n');
            done();
          });
      });

      it('sends a file upload as application/octet-stream', function(done) {
        post({ upload: { file: __dirname + '/keys/ssl.cert' } },
          { multipart: true }, function(err, resp) {
            should.not.exist(err);
            resp.body.body.should.containEql(
              'name="upload"; filename="ssl.cert"\r\n' +
              'Content-Transfer-Encoding: binary\r\n' +
              'Content-Type: application/octet-stream\r\n\r\n');
            done();
          });
      });

    })

    describe('with absent field values', function() {

      [null, undefined].forEach(function(value) {
        it('omits an ordinary ' + value + ' field', function(done) {
          post({ omitted: value, field: 'kept' }, { multipart: true }, function(err, resp) {
            should.not.exist(err);
            resp.body.body.should.not.containEql('name="omitted"');
            resp.body.body.should.containEql('name="field"\r\n\r\nkept\r\n');
            done();
          })
        })
      });

      [
        { name: 'missing', data: { content_type: 'text/plain' } },
        { name: 'null', data: { value: null, content_type: 'text/plain' } },
        { name: 'undefined', data: { value: undefined, content_type: 'text/plain' } }
      ].forEach(function(item) {
        it('rejects a field descriptor whose value is ' + item.name, function() {
          (function() {
            post({ field: item.data }, { multipart: true });
          }).should.throw('value missing for multipart!');
        })
      })

    })

    describe('with inherited properties', function() {

      it('does not send enumerable properties from the prototype', function(done) {
        var data = Object.create({ inherited: 'leaked' });
        data.own = 'kept';
        data.nested = Object.create({ secret: 'leaked' });
        data.nested.visible = 'kept';
        post(data, { multipart: true }, function(err, resp) {
          should.not.exist(err);
          resp.body.body.should.containEql('name="own"\r\n\r\nkept\r\n');
          resp.body.body.should.containEql('name="nested[visible]"\r\n\r\nkept\r\n');
          resp.body.body.should.not.containEql('leaked');
          done();
        })
      })

      it('does not send properties added to Object.prototype', function(done) {
        Object.prototype.filename = '/etc/passwd';
        post({ foo: 'bar' }, { multipart: true }, function(err, resp) {
          delete Object.prototype.filename;
          should.not.exist(err);
          resp.body.body.should.containEql('name="foo"\r\n\r\nbar\r\n');
          resp.body.body.should.not.containEql('filename');
          resp.body.body.should.not.containEql('/etc/passwd');
          done();
        })
      })

    })

    describe('when null', function() {

      it('sends request (non multipart)', function(done) {
        spystub_request();

        post(null, { multipart: true }, function(err, resp) {
          check_request('post');
          done();
        })
      })

      it('doesnt set Content-Type header', function(done) {
        post(null, { multipart: true }, function(err, resp) {
          should.not.exist(resp.body.headers['content-type']);
          done();
        })
      })

      it('doesnt change default Accept header', function(done) {
        post(null, { multipart: true }, function(err, resp) {
          // resp.body contains 'header' and 'body', mirroring what we sent
          resp.body.headers['accept'].should.equal('*/*');
          done();
        })
      })

      it('doesnt write anything', function(done) {
        spystub_request();

        post(null, { multipart: true }, function(err, resp) {
          spy.called.should.be.false;
          resp.body.body.should.eql('');
          done();
        })
      })

    })

    describe('when string', function() {

      it('explodes', function() {
        (function() {
          post('foobar', { multipart: true })
        }).should.throw()
      })

    })

    describe('when object', function() {

      describe('get request', function() {

        it('sends request', function(done) {
          spystub_request();

          get({ foo: 'bar', test: '测试' }, { multipart: true }, function(err, resp) {
            check_request('get');
            done();
          })
        })

        it('sets Content-Type header', function(done) {
          post({ foo: 'bar', test: '测试' }, { multipart: true }, function(err, resp) {
            resp.body.headers['content-type'].should.match(/^multipart\/form-data; boundary=NeedleBoundary[0-9a-f]{32}$/);
            done();
          })
        })

        it('doesnt change default Accept header', function(done) {
          post({ foo: 'bar', test: '测试' }, { multipart: true }, function(err, resp) {
            resp.body.headers['accept'].should.equal('*/*');
            done();
          })
        })

        it('writes string as buffer', function(done) {
          spystub_request();

          get({ foo: 'bar' }, { multipart: true, boundary: '--------------------NODENEEDLEHTTPCLIENT' }, function(err, resp) {
            spy.called.should.be.true;

            spy.args[0][0].should.be.an.instanceof(String);
            spy.args[0][0].toString().should.equal(multiparts.join('\r\n'));
            resp.body.body.should.eql(multiparts.join('\r\n'));
            done();
          })
        })

        it('writes japanese chars correctly as binary', function(done) {
          spystub_request();

          post({ foo: 'bar', test: '测试' }, { multipart: true, boundary: '--------------------NODENEEDLEHTTPCLIENT' }, function(err, resp) {
            spy.called.should.be.true;

            spy.args[0][0].should.be.an.instanceof(String);
            Buffer.from(spy.args[0][0]).toString('hex').should.eql('2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e540d0a436f6e74656e742d446973706f736974696f6e3a20666f726d2d646174613b206e616d653d22666f6f220d0a0d0a6261720d0a2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e540d0a436f6e74656e742d446973706f736974696f6e3a20666f726d2d646174613b206e616d653d2274657374220d0a0d0ac3a6c2b5c28bc3a8c2afc2950d0a2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e542d2d')
            done();
          })
        })

        describe('when buffer', function() {

          it('includes Content-Transfer-Encoding: binary header', function(done) {
            spystub_request();

            post({ foo: { buffer: Buffer.from('test content'), content_type: 'application/octet-stream' } }, { multipart: true }, function(err, resp) {
              spy.called.should.be.true;
              resp.body.body.should.containEql('Content-Transfer-Encoding: binary');
              done();
            })
          })

        })

        describe('when file', function() {

          it('includes Content-Transfer-Encoding: binary header', function(done) {
            spystub_request();

            post({ foo: { file: __dirname + '/keys/ssl.key', content_type: 'application/octet-stream' } }, { multipart: true }, function(err, resp) {
              spy.called.should.be.true;
              resp.body.body.should.containEql('Content-Transfer-Encoding: binary');
              done();
            })
          })

        })

      })

      describe('post request', function() {

        it('sends request', function(done) {
          spystub_request();

          post({ foo: 'bar', test: '测试' }, { multipart: true }, function(err, resp) {
            check_request('post');
            done();
          })
        })

        it('writes string as buffer', function(done) {
          spystub_request();

          post({ foo: 'bar' }, { multipart: true, boundary: '--------------------NODENEEDLEHTTPCLIENT' }, function(err, resp) {
            spy.called.should.be.true;
            spy.args[0][0].should.be.an.instanceof(String);
            spy.args[0][0].toString().should.equal(multiparts.join('\r\n'));
            resp.body.body.should.eql(multiparts.join('\r\n'));
            done();
          })
        })

        it('writes japanese chars correctly as binary', function(done) {
          spystub_request();

          post({ foo: 'bar', test: '测试' }, { multipart: true, boundary: '--------------------NODENEEDLEHTTPCLIENT' }, function(err, resp) {
            spy.called.should.be.true;
            spy.args[0][0].should.be.an.instanceof(String);
            Buffer.from(spy.args[0][0]).toString('hex').should.eql('2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e540d0a436f6e74656e742d446973706f736974696f6e3a20666f726d2d646174613b206e616d653d22666f6f220d0a0d0a6261720d0a2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e540d0a436f6e74656e742d446973706f736974696f6e3a20666f726d2d646174613b206e616d653d2274657374220d0a0d0ac3a6c2b5c28bc3a8c2afc2950d0a2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d4e4f44454e4545444c4548545450434c49454e542d2d')
            done();
          })
        })

      })

    })

    describe('when stream', function() {

      var stream_for_multipart;

      before(function() {
        stream_for_multipart = new stream.Readable();
        stream_for_multipart._read = function() {
          this.push('foobar');
          this.push(null);
        }
      })

      it('explodes', function() {
        (function() {
          post(stream_for_multipart, { multipart: true })
        }).should.throw()
      })

    })

  })

  describe('non multipart', function() {

    describe('when null', function() {

      describe('get request', function() {

        it('sends request', function(done) {
          spystub_request();

          get(null, {}, function(err, resp) {
            check_request('get');
            done();
          })
        })

        it('doesnt write anything', function(done) {
          spystub_request();

          get(null, {}, function(err, resp) {
            spy.called.should.be.false;
            resp.body.body.should.eql('');
            done();
          })
        })

      })

      describe('post request', function() {

        it('sends request', function(done) {
          spystub_request();

          post(null, {}, function(err, resp) {
            check_request('post');
            done();
          })
        })

        it('doesnt write anything', function(done) {
          spystub_request();

          post(null, {}, function(err, resp) {
            spy.called.should.be.false;
            resp.body.body.should.eql('');
            done();
          })
        })

      })

    })

    describe('when string with no equal sign', function() {

      describe('get request', function() {

        it('explodes', function() {
          (function() {
            get('foobar', {})
          }).should.throw()
        })

      })

      describe('post request', function() {

        it('sends request', function(done) {
          spystub_request();

          post('foobar', {}, function(err, resp) {
            check_request('post');
            done();
          })
        })

        it('writes string as buffer', function(done) {
          spystub_request();

          post('foobar', {}, function(err, resp) {
            spy.called.should.be.true;
            spy.args[0][0].should.be.an.instanceof(Buffer);
            spy.args[0][0].toString().should.equal('foobar');
            resp.body.body.should.eql('foobar');
            done();
          })
        })

      })

    })

    describe('when string WITH equal sign', function() {

      describe('get request', function() {

        describe('with json: false (default)', function() {

          it('sends request, adding data as querystring', function(done) {
            spystub_request();

            get('foo=bar', { json: false }, function(err, resp) {
              check_request('get');
              stub.args[0][0]['path'].should.equal('/?foo=bar')
              done();
            })
          })

          it('doesnt set Content-Type header', function(done) {
            get('foo=bar', { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              should.not.exist(resp.body.headers['content-type']);
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            get('foo=bar', { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('doesnt write anything', function(done) {
            get('foo=bar', { json: false }, function(err, resp) {
              spy.called.should.be.false;
              resp.body.body.should.eql('');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request, without setting a querystring', function(done) {
            spystub_request();

            get('foo=bar', { json: true }, function(err, resp) {
              check_request('get');
              stub.args[0][0]['path'].should.equal('/')
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            get('foo=bar', { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            get('foo=bar', { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes raw string (assuming it already is JSON, so no JSON.stringify)', function(done) {
            get('foo=bar', { json: true }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].toString().should.eql('foo=bar')
              resp.body.body.should.eql('foo=bar');
              done();
            })
          })

        })

      })

      describe('post request', function() {

        describe('with json: false (default)', function() {

          it('sends request', function(done) {
            spystub_request();

            post('foo=bar', { json: false }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to www-form-urlencoded', function(done) {
            post('foo=bar', { json: false }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/x-www-form-urlencoded');
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            post('foo=bar', { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            post('foo=bar', { json: false }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].should.be.an.instanceof(Buffer);
              spy.args[0][0].toString().should.equal('foo=bar');
              resp.body.body.should.eql('foo=bar');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request', function(done) {
            spystub_request();

            post('foo=bar', { json: true }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            post('foo=bar', { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            post('foo=bar', { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes raw string (assuming it already is JSON, so no JSON.stringify)', function(done) {
            post('foo=bar', { json: true }, function(err, resp) {
              spy.called.should.be.true;
              var json = JSON.stringify('foo=bar');
              spy.args[0][0].toString().should.eql('foo=bar')
              resp.body.body.should.eql('foo=bar');
              done();
            })
          })

        })

      })

    })

    describe('when object', function() {

      describe('get request', function() {

        describe('with json: false (default)', function() {

          it('sends request, adding data as querystring', function(done) {
            spystub_request();

            get({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              check_request('get');
              stub.args[0][0]['path'].should.equal('/?foo=bar&test=%E6%B5%8B%E8%AF%95')
              done();
            })
          })

          it('doesnt set Content-Type header', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              should.not.exist(resp.body.headers['content-type']);
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('doesnt write anything', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              spy.called.should.be.false;
              resp.body.body.should.eql('');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request, without setting a querystring', function(done) {
            spystub_request();

            get({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              check_request('get');
              stub.args[0][0]['path'].should.equal('/')
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes JSON.stringify version of object', function(done) {
            get({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              spy.called.should.be.true;
              var json = JSON.stringify({ foo: 'bar', test: '测试' })
              spy.args[0][0].toString().should.eql(json)
              resp.body.body.should.eql(json);
              done();
            })
          })

        })

      })

      describe('post request', function() {

        describe('with json: false (default)', function() {

          it('sends request', function(done) {
            spystub_request();

            post({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to www-form-urlencoded', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/x-www-form-urlencoded');
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: false }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].should.be.an.instanceof(Buffer);
              spy.args[0][0].toString().should.equal('foo=bar&test=%E6%B5%8B%E8%AF%95');
              resp.body.body.should.eql('foo=bar&test=%E6%B5%8B%E8%AF%95');
              done();
            })
          })

        })

        describe('with json: false and content_type = "application/json"', function() {

          var opts = { json: false, content_type: 'application/json' };

          it('sends request', function(done) {
            spystub_request();

            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to application/json', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json');
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].constructor.name.should.eql('Buffer');
              spy.args[0][0].toString().should.equal('foo=bar&test=%E6%B5%8B%E8%AF%95');
              resp.body.body.should.eql('foo=bar&test=%E6%B5%8B%E8%AF%95');
              done();
            })
          })

        })

        ;['application/json; charset=utf-8', 'Application/JSON', 'application/vnd.api+json'].forEach(function(type) {

          describe('with json: undefined but content-type = ' + type, function() {

            it('writes JSON.stringified object and keeps the Content-Type header', function(done) {
              post({ foo: 'bar', test: '测试' }, { headers: { 'Content-Type': type } }, function(err, resp) {
                resp.body.headers['content-type'].should.equal(type);
                resp.body.body.should.eql(JSON.stringify({ foo: 'bar', test: '测试' }));
                done();
              })
            })

            it('leaves strings as they are', function(done) {
              post('{"foo":1}', { headers: { 'Content-Type': type } }, function(err, resp) {
                resp.body.body.should.eql('{"foo":1}');
                done();
              })
            })

            it('sends a form with json: false', function(done) {
              post({ foo: 'bar' }, { json: false, headers: { 'Content-Type': type } }, function(err, resp) {
                resp.body.body.should.eql('foo=bar');
                done();
              })
            })

          })

        })

        describe('with json: undefined but content-type = application/json', function() {

          var opts = { headers: { 'content-type': 'application/json' } };

          it('sends request', function(done) {
            spystub_request();

            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('doesnt change Content-Type header', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json');
              done();
            })
          })

          it('leaves default Accept header', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes JSON.stringified object', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              spy.called.should.be.true;
              var json = JSON.stringify({ foo: 'bar', test: '测试' })
              spy.args[0][0].toString().should.eql(json)
              resp.body.body.should.eql(json);
              done();
            })
          })
        })

        describe('with json: true', function() {

          it('sends request', function(done) {
            spystub_request();

            post({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes JSON.stringified object', function(done) {
            post({ foo: 'bar', test: '测试' }, { json: true }, function(err, resp) {
              spy.called.should.be.true;
              var json = JSON.stringify({ foo: 'bar', test: '测试' })
              spy.args[0][0].toString().should.eql(json)
              resp.body.body.should.eql(json);
              done();
            })
          })

        })


        it('preserves a custom Accept header when posting JSON', function(done) {
          var data = { foo: 'bar' },
              accept = 'application/vnd.github.everest-preview+json';

          post(data, { json: true, headers: { Accept: accept } }, function(err, resp) {
            should.not.exist(err);
            resp.body.headers['accept'].should.equal(accept);
            resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
            resp.body.body.should.equal(JSON.stringify(data));
            done();
          })
        })

        describe('with json: true and content_type: */* (passed, not default)', function() {

          var opts = { json: true, accept: '*/*' };

          it('sends request', function(done) {
            spystub_request();

            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to application/json', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('respects Accept header set by user', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes JSON.stringified object', function(done) {
            post({ foo: 'bar', test: '测试' }, opts, function(err, resp) {
              spy.called.should.be.true;
              var json = JSON.stringify({ foo: 'bar', test: '测试' })
              spy.args[0][0].toString().should.eql(json)
              resp.body.body.should.eql(json);
              done();
            })
          })

        })

      })

    })

    describe('when buffer', function() {

      describe('get request', function() {

        describe('with json: false (default)', function() {

          it('sends request', function(done) {
            spystub_request();

            get(Buffer.from('foobar'), { json: false }, function(err, resp) {
              check_request('get');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            get(Buffer.from('foobar'), { json: false }, function(err, resp) {
              // should.not.exist(resp.body.headers['content-type']);
              resp.body.headers['content-type'].should.equal('application/x-www-form-urlencoded');

              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            get(Buffer.from('foobar'), { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            get(Buffer.from('foobar'), { json: false }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].should.be.an.instanceof(Buffer);
              spy.args[0][0].toString().should.equal('foobar');
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request, without setting a querystring', function(done) {
            spystub_request();

            get(Buffer.from('foobar'), { json: true }, function(err, resp) {
              check_request('get');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            get(Buffer.from('foobar'), { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            get(Buffer.from('foobar'), { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes JSON.stringify version of object', function(done) {
            get(Buffer.from('foobar'), { json: true }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].toString().should.eql('foobar')
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

      })

      describe('post request', function() {

        describe('with json: false (default)', function() {

          it('sends request', function(done) {
            spystub_request();

            post(Buffer.from('foobar'), { json: false }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to www-form-urlencoded', function(done) {
            post(Buffer.from('foobar'), { json: false }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/x-www-form-urlencoded');
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            post(Buffer.from('foobar'), { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            post(Buffer.from('foobar'), { json: false }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].should.be.an.instanceof(Buffer);
              spy.args[0][0].toString().should.equal('foobar');
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request', function(done) {
            spystub_request();

            post(Buffer.from('foobar'), { json: true }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            post(Buffer.from('foobar'), { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            post(Buffer.from('foobar'), { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('passes raw buffer (assuming its a JSON string beneath)', function(done) {
            post(Buffer.from('foobar'), { json: true }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].toString().should.eql('foobar')
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

      })

    })

    describe('when stream', function() {

      var input_stream;

      beforeEach(function() {
        input_stream = new stream.Readable();
        input_stream._read = function() {
          this.push('foobar');
          this.push(null);
        }
      })

      describe('get request', function() {

        it('explodes', function() {
          (function() {
            get(input_stream, {})
          }).should.throw()
        })

      });

      describe('post request', function() {

        describe('with json: false (default)', function() {

          it('sends request', function(done) {
            spystub_request();

            post(input_stream, { json: false }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header to www-form-urlencoded', function(done) {
            post(input_stream, { json: false }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/x-www-form-urlencoded');
              done();
            })
          })

          it('doesnt change default Accept header', function(done) {
            post(input_stream, { json: false }, function(err, resp) {
              // resp.body contains 'header' and 'body', mirroring what we sent
              resp.body.headers['accept'].should.equal('*/*');
              done();
            })
          })

          it('writes as buffer', function(done) {
            post(input_stream, { json: false }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].should.be.an.instanceof(Buffer);
              spy.args[0][0].toString().should.equal('foobar');
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

        describe('with json: true', function() {

          it('sends request', function(done) {
            spystub_request();

            post(input_stream, { json: true }, function(err, resp) {
              check_request('post');
              done();
            })
          })

          it('sets Content-Type header', function(done) {
            post(input_stream, { json: true }, function(err, resp) {
              resp.body.headers['content-type'].should.equal('application/json; charset=utf-8');
              done();
            })
          })

          it('set Accept header to application/json', function(done) {
            post(input_stream, { json: true }, function(err, resp) {
              resp.body.headers['accept'].should.equal('application/json');
              done();
            })
          })

          it('writes JSON.stringified object', function(done) {
            post(input_stream, { json: true }, function(err, resp) {
              spy.called.should.be.true;
              spy.args[0][0].toString().should.eql('foobar')
              resp.body.body.should.eql('foobar');
              done();
            })
          })

        })

      })

    })

  })

})
