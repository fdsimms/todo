import { clientAddress, onFly } from '../clientAddress';

describe('clientAddress', () => {
  const shared = '198.51.100.1';

  it('is the caller Fly names, not the address every request shares there', () => {
    expect(clientAddress('203.0.113.7', shared, true)).toBe('203.0.113.7');
    expect(clientAddress(' 2001:db8::7 ', shared, true)).toBe('2001:db8::7');
  });

  it('is Express\'s answer anywhere else, whatever the header says', () => {
    expect(clientAddress('203.0.113.7', shared, false)).toBe(shared);
  });

  it('falls back when the header is missing or is not one address', () => {
    expect(clientAddress(undefined, shared, true)).toBe(shared);
    expect(clientAddress('', shared, true)).toBe(shared);
    expect(clientAddress('203.0.113.7, 203.0.113.8', shared, true)).toBe(shared);
    expect(clientAddress('somebody', shared, true)).toBe(shared);
  });

  it('gives requests with no address one key between them', () => {
    expect(clientAddress(undefined, undefined, true)).toBe(clientAddress(undefined, undefined, false));
  });
});

describe('onFly', () => {
  it('goes by the name Fly gives the app', () => {
    expect(onFly({ FLY_APP_NAME: 'x' })).toBe(true);
    expect(onFly({})).toBe(false);
  });
});
