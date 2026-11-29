import { formatWindow } from './format';
import { localParts, startOfLocalDay } from './local-time';

describe('local time helpers', () => {
  it('reads wall-clock parts in the garage time zone', () => {
    // 2026-12-04 18:30 UTC is Saturday 00:30 in Dhaka
    expect(localParts(new Date('2026-12-04T18:30:00Z'), 'Asia/Dhaka')).toEqual({
      date: '2026-12-05',
      weekday: 'sat',
      minutes: 30,
    });
  });

  it('finds local midnight as a UTC instant', () => {
    expect(startOfLocalDay('2026-12-05', 'Asia/Dhaka').toISOString()).toBe(
      '2026-12-04T18:00:00.000Z',
    );
    expect(startOfLocalDay('2026-07-01', 'Europe/London').toISOString()).toBe(
      '2026-06-30T23:00:00.000Z',
    );
  });

  it('formats booking windows for messages', () => {
    expect(
      formatWindow(
        new Date('2026-12-01T04:00:00Z'),
        new Date('2026-12-01T06:00:00Z'),
        'Asia/Dhaka',
      ),
    ).toBe('Tue 1 Dec, 10:00–12:00');
  });
});
