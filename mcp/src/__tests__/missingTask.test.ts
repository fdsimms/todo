import { deletedBy, missingTaskMessage } from '../missingTask';

describe('missingTaskMessage', () => {
  it('says no deletion is recorded when there is no tombstone', () => {
    expect(missingTaskMessage('x', null)).toBe(
      'No task with id x, and no deletion of it is recorded here. Either no device has sent it, or it was deleted more than 90 days ago.'
    );
  });

  it('names when and by whom a recorded deletion was made, and what it does to incoming copies', () => {
    const message = missingTaskMessage('x', { deletedAt: '2026-11-30T12:00:00.000Z', receivedAt: '2026-12-01T08:00:00.000Z', source: 'server' });
    expect(message).toContain('It was deleted at 2026-11-30T12:00:00.000Z by a device, through the sync server.');
    expect(message).toContain('A copy a device last changed at or before then is refused here');
  });
});

describe('deletedBy', () => {
  it('tells a deletion made here from one a device sent, and names an unknown transport as it is', () => {
    const at = '2026-11-30T12:00:00.000Z';
    expect(deletedBy({ deletedAt: at, receivedAt: null, source: null })).toBe('this server (a change made through the MCP)');
    expect(deletedBy({ deletedAt: at, receivedAt: at, source: 'server' })).toBe('a device, through the sync server');
    expect(deletedBy({ deletedAt: at, receivedAt: at, source: 'cloudkit' })).toBe('a device, through cloudkit');
  });
});
