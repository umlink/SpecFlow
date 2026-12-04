import { beforeAll, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { WorkCalendarService } from './work-calendar.service.js';
import { festivalRulesSchema } from './dto/work-calendar.dto.js';
let calendar: WorkCalendarService;
beforeAll(async () => {
  const module = await Test.createTestingModule({
    providers: [
      WorkCalendarService,
      { provide: PrismaService, useValue: {} },
      { provide: AccessService, useValue: {} },
    ],
  }).compile();
  calendar = module.get(WorkCalendarService);
});
it('calculates recurring Gregorian and lunar festivals across years', () => {
  expect(calendar.day('2026-01-01', [1, 2, 3, 4, 5]).festivals).toContainEqual({
    id: 'new_year',
    name: '元旦',
  });
  expect(calendar.day('2027-01-01', [1, 2, 3, 4, 5]).festivals).toContainEqual({
    id: 'new_year',
    name: '元旦',
  });
  expect(calendar.day('2026-03-03', [1, 2, 3, 4, 5])).toMatchObject({
    lunarDateText: '正月十五',
    festivals: [{ id: 'lantern', name: '元宵节' }],
    isWorkday: true,
  });
  expect(calendar.day('2027-02-20', [1, 2, 3, 4, 5]).festivals).toContainEqual({
    id: 'lantern',
    name: '元宵节',
  });
});
it('finds New Year eve before either a 29-day or 30-day lunar month end', () => {
  expect(calendar.day('2022-01-31', [])).toMatchObject({
    lunarDateText: '腊月廿九',
    festivals: [{ id: 'lunar_new_year_eve', name: '除夕' }],
  });
  expect(calendar.day('2023-01-21', []).festivals).toContainEqual({
    id: 'lunar_new_year_eve',
    name: '除夕',
  });
});
it('calculates Qingming and merges coincident festivals without marking them as leave', () => {
  expect(calendar.day('2026-04-05', []).festivals).toContainEqual({
    id: 'qingming',
    name: '清明节',
  });
  const day = calendar.day('2020-10-01', [4]);
  expect(day.festivals.map(({ name }) => name)).toEqual(['中秋节', '国庆节']);
  expect(day.lunarDateText).toBe('八月十五');
  expect(day.isWorkday).toBe(true);
  expect(day.scheduleSource).toBe('tenant_workdays');
});
it('uses ISO weekdays and excludes repeated festivals in leap lunar months', () => {
  expect(calendar.day('2023-02-21', []).festivals).toContainEqual({
    id: 'dragon_head',
    name: '龙抬头',
  });
  expect(calendar.day('2023-03-23', []).festivals).toEqual([]);
  expect(calendar.day('2023-03-23', []).lunarDateText).toBe('闰二月初二');
  expect(calendar.day('2027-01-03', [7]).isWorkday).toBe(true);
  expect(calendar.day('2027-01-03', []).isWorkday).toBe(false);
});
it('rejects invalid static rule dates and duplicate identifiers', () => {
  const base = { schemaVersion: 1, calendarCode: 'CN', calendarTimeZone: 'Asia/Shanghai' };
  const rule = { id: 'x', name: 'x', type: 'gregorian', month: 2, day: 30 };
  expect(festivalRulesSchema.safeParse({ ...base, rules: [rule] }).success).toBe(false);
  const valid = { ...rule, day: 29 };
  expect(festivalRulesSchema.safeParse({ ...base, rules: [valid, valid] }).success).toBe(false);
});
