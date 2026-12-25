import { errorKey } from '../utils/errorKey';

const row = (message: string, source = 'sync', name = 'string') => ({ source, name, message });
const same = (a: string, b: string) => errorKey(row(a)) === errorKey(row(b));

describe('errorKey', () => {
  it('reads one failure as one, whatever address, record or id each copy carries', () => {
    expect(same(
      '<CKError 0x10a2b3c40: "Partial Failure"; record mb3x9k2aq1b2c3d not saved>',
      '<CKError 0x17ffee001: "Partial Failure"; record mb3xa01zz9y8x7w not saved>',
    )).toBe(true);
    expect(same('request 1B4E28BA-2FA1-11D2-883F-0016D3CCA427 failed', 'request 6FA459EA-EE8A-3CA4-894E-DB77E160355E failed')).toBe(true);
    expect(same('A timer ran 12.3s late', 'A timer ran 4.0s late')).toBe(true);
  });

  it('keeps different failures apart', () => {
    expect(same('API error 429 (model-a)', 'API error 500 (model-a)')).toBe(false);
    expect(same('Network request failed', 'Partial Failure')).toBe(false);
    expect(errorKey(row('x', 'ai'))).not.toBe(errorKey(row('x', 'sync')));
    expect(errorKey(row('x', 'ai', 'TypeError'))).not.toBe(errorKey(row('x', 'ai', 'Error')));
  });
});
