import { describe, expect, it } from 'vitest';
import { feedUrls } from '@/features/settings/calendarFeedApi';

describe('adres kalendarza', () => {
  it('buduje adres https i webcal dla tokenu', () => {
    const token = 'A'.repeat(43);
    expect(feedUrls(token, 'panel.example.pl')).toEqual({
      https: `https://panel.example.pl/api/calendar/${token}.ics`,
      webcal: `webcal://panel.example.pl/api/calendar/${token}.ics`,
    });
  });
});
