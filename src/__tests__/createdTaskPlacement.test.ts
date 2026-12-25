import { describeCreatedTaskPlacement, describeMovedTaskPlacement, describeRescheduled } from '../utils/createdTaskPlacement';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00', weekStartsOn: 0 as 0 | 1 }),
  },
}));

describe('describeCreatedTaskPlacement', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 9, 0, 0)); // Tue June 10, 2025
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('names the date for a task deferred to later', () => {
    const task = { title: 'Buy milk', dueDate: null, deferUntil: new Date(2025, 5, 12, 9, 0, 0).toISOString() };
    expect(describeCreatedTaskPlacement(task, 'later')).toBe('Created “Buy milk” for Thursday');
  });

  it('falls back to "later" when the task has no dueDate or deferUntil', () => {
    const task = { title: 'Renew passport', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'later')).toBe('Created “Renew passport” for later');
  });

  it('names Unscheduled', () => {
    const task = { title: 'Read that book', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'unscheduled')).toBe('Created “Read that book” in Unscheduled');
  });

  it('names Inbox', () => {
    const task = { title: 'Sort this out', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'inbox')).toBe('Created “Sort this out” in Inbox');
  });

  it('names the project for an undated project task', () => {
    const task = { title: 'Book venue', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'project', undefined, 'Wedding')).toBe('Created “Book venue” in Wedding');
  });

  it('still reads sensibly when the project cannot be found', () => {
    const task = { title: 'Book venue', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'project')).toBe('Created “Book venue” in its project');
  });

  it('names today, for a task added from another screen', () => {
    const task = { title: 'Call the vet', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'today')).toBe('Created “Call the vet” for today');
  });

  it('says only that it was created when no list holds it yet', () => {
    const task = { title: 'Paint the fence', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'none')).toBe('Created “Paint the fence”');
  });
});

describe('describeMovedTaskPlacement', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 9, 0, 0)); // Tue June 10, 2025
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('names the date for a task moved to later', () => {
    const task = { title: 'Buy milk', dueDate: null, deferUntil: new Date(2025, 5, 12, 9, 0, 0).toISOString() };
    expect(describeMovedTaskPlacement(task, 'later')).toBe('Moved “Buy milk” to Thursday');
  });

  it('falls back to "Later" when the task has no dueDate or deferUntil', () => {
    const task = { title: 'Renew passport', dueDate: null, deferUntil: null };
    expect(describeMovedTaskPlacement(task, 'later')).toBe('Moved “Renew passport” to Later');
  });

  it('names Unscheduled', () => {
    const task = { title: 'Read that book', dueDate: null, deferUntil: null };
    expect(describeMovedTaskPlacement(task, 'unscheduled')).toBe('Moved “Read that book” to Unscheduled');
  });

  it('names Inbox', () => {
    const task = { title: 'Sort this out', dueDate: null, deferUntil: null };
    expect(describeMovedTaskPlacement(task, 'inbox')).toBe('Moved “Sort this out” to Inbox');
  });

  it('names Today, and says only that it moved when no list holds it yet', () => {
    const task = { title: 'Paint the fence', dueDate: null, deferUntil: null };
    expect(describeMovedTaskPlacement(task, 'today')).toBe('Moved “Paint the fence” to Today');
    expect(describeMovedTaskPlacement(task, 'none')).toBe('Moved “Paint the fence”');
  });
});

describe('describeRescheduled', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2025, 5, 10, 9, 0, 0)); // Tue June 10, 2025
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('names the day for one task', () => {
    expect(describeRescheduled(1, new Date(2025, 5, 12, 9, 0, 0))).toBe('Task rescheduled to Thursday');
  });

  it('counts several and still names the day', () => {
    expect(describeRescheduled(3, new Date(2025, 5, 11, 9, 0, 0))).toBe('3 tasks rescheduled to Tomorrow');
  });
});

describe('work mode hiding a new task', () => {
  it('says Work mode is hiding it', () => {
    const task = { title: 'Call Sam', dueDate: null, deferUntil: null };
    expect(describeCreatedTaskPlacement(task, 'workHidden')).toBe('Created “Call Sam”, but Work mode is hiding it');
    expect(describeMovedTaskPlacement(task, 'workHidden')).toBe('Moved “Call Sam”, but Work mode is hiding it');
  });
});
