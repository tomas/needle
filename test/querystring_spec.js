var should    = require('should'),
	  stringify = require('../lib/querystring').build;

describe('stringify', function() {

	describe('with Date fields', function() {

		var iso = '2026-01-02T03:04:05.006Z';

		it('retains a top-level Date representation', function() {
			stringify(new Date(iso)).should.eql(iso);
		});

		it('retains and encodes a Date field name', function() {
			stringify({ 'created date': new Date(iso) }).should.eql('created%20date=' + encodeURIComponent(iso));
		});

		it('retains the prefix of nested Date fields', function() {
			stringify({ meta: { created: new Date(iso) } }).should.eql('meta[created]=' + encodeURIComponent(iso));
		});

		it('retains repeated Date array field names', function() {
			stringify({ dates: [new Date(iso), new Date(0)] }).should.eql('dates[]=' + encodeURIComponent(iso) + '&dates[]=' + encodeURIComponent('1970-01-01T00:00:00.000Z'));
		});

		it('recognizes a Date from another realm', function() {
			var date = require('vm').runInNewContext('new Date("' + iso + '")');
			stringify({ created: date }).should.eql('created=' + encodeURIComponent(iso));
		});

	})

	describe('with null', function() {

		it('throws', function() {
			(function() {
				var res = stringify(null);
			}).should.throw();
		})

	})

	describe('with a number', function() {

		it('throws', function() {
			(function() {
				var res = stringify(100);
			}).should.throw();
		})

	})

	describe('with a string', function() {

		describe('that is empty', function() {

			it('throws', function() {
				(function() {
					var res = stringify('');
				}).should.throw();
			})

		})

		describe('that doesnt contain an equal sign', function() {

			it('throws', function() {
				(function() {
					var res = stringify('boomshagalaga');
				}).should.throw();
			})

		})

		describe('that contains an equal sign', function() {

			it('works', function() {
				var res = stringify('hello=123');
				res.should.eql('hello=123');
			})

		})

	})

	describe('with an array', function() {

		describe('with key val objects', function() {

			it('works', function() {
				var res = stringify([ {foo: 'bar'} ]);
				res.should.eql('foo=bar');
			})

		})

		describe('where all elements are strings with an equal sign', function() {

			it('works', function() {
				var res = stringify([ 'bar=123', 'quux=' ]);
				res.should.eql('bar=123&quux=');
			})

		})

		describe('with random words', function() {

			it('throws', function() {
				(function() {
					var res = stringify(['hello', 'there']);
				}).should.throw();
			})

		})

		describe('with integers', function() {

			it('throws', function() {
				(function() {
					var res = stringify([123, 432]);
				}).should.throw();
			})

		})

	})

	describe('with an object', function() {

			it('works', function() {
				var res = stringify({ test: 100 });
				res.should.eql('test=100');
			})

			describe('with object where val is an array', function() {

				it('works', function() {
					var res = stringify({ foo: ['bar', 'baz'] });
					res.should.eql('foo[]=bar&foo[]=baz');
				})

			})

			describe('with object where val is an array of key val objects', function() {

				it('works', function() {
					var res = stringify({ foo: [{'1': 'bar'}, {'2': 'baz'}] });
					res.should.eql('foo[0][1]=bar&foo[1][2]=baz');
				})

				it('keeps the fields of each item together', function() {
					var res = stringify({ foo: [{ a: 'x', b: ['y', 'z'] }, { a: 'w', b: ['v'] }] });
					res.should.eql('foo[0][a]=x&foo[0][b][]=y&foo[0][b][]=z&foo[1][a]=w&foo[1][b][]=v');
				})

				it('keeps the order when other values are mixed in', function() {
					var res = stringify({ foo: ['x', { a: 'y', b: 'z' }, null] });
					res.should.eql('foo[0]=x&foo[1][a]=y&foo[1][b]=z&foo[2]=');
				})

			})

			describe('with object where val is an array of arrays', function() {

				it('keeps the items of each array together', function() {
					var res = stringify({ foo: [['a', 'b'], ['c']] });
					res.should.eql('foo[0][]=a&foo[0][]=b&foo[1][]=c');
				})

			})

	})

	describe('with empty arrays and objects', function() {

		it('omits them instead of leaving empty pairs', function() {
			stringify({ a: [], b: 1 }).should.eql('b=1');
			stringify({ a: 1, b: {} }).should.eql('a=1');
			stringify({ a: { b: [] }, c: 2 }).should.eql('c=2');
			stringify({ foo: [{ a: 'x' }, {}, { b: 'y' }] }).should.eql('foo[0][a]=x&foo[2][b]=y');
		});

	})

})
