import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { Solar } from 'lunar-typescript';
import type { Lunar } from 'lunar-typescript';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate } from '../../common/utils/calendar.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { festivalRulesSchema } from './dto/work-calendar.dto.js';
import type { FestivalRule, WorkCalendarDay, WorkCalendarQuery } from './dto/work-calendar.dto.js';

@Injectable()
export class WorkCalendarService {
  private readonly rules = festivalRulesSchema.parse(
    JSON.parse(
      readFileSync(new URL('./data/cn-work-calendar.rules.json', import.meta.url), 'utf8'),
    ) as unknown,
  );
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private matches(rule: FestivalRule, solar: Solar, lunar: Lunar): boolean {
    switch (rule.type) {
      case 'gregorian':
        return solar.getMonth() === rule.month && solar.getDay() === rule.day;
      case 'solar_term':
        return lunar.getJieQi() === '清明';
      case 'lunar': {
        const target = rule.offsetDays ? solar.next(-rule.offsetDays).getLunar() : lunar;
        return (
          Math.abs(target.getMonth()) === rule.month &&
          target.getDay() === rule.day &&
          target.getMonth() < 0 === rule.leapMonth
        );
      }
    }
  }

  day(date: string, workdays: readonly number[]): WorkCalendarDay {
    const parsed = calendarDate(date);
    const weekday = parsed.getUTCDay() || 7;
    const base = {
      date,
      isWorkday: workdays.includes(weekday),
      scheduleSource: 'tenant_workdays' as const,
    };
    try {
      const solar = Solar.fromYmd(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth() + 1,
        parsed.getUTCDate(),
      );
      const lunar = solar.getLunar();
      return {
        ...base,
        festivalStatus: 'calculated',
        lunarDateText: lunar.getMonthInChinese() + '月' + lunar.getDayInChinese(),
        festivals: this.rules.rules
          .filter((rule) => this.matches(rule, solar, lunar))
          .map(({ id, name }) => ({ id, name })),
      };
    } catch {
      return { ...base, festivalStatus: 'unavailable', lunarDateText: null, festivals: [] };
    }
  }

  async range(actor: Actor, tenantId: string, input: WorkCalendarQuery) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, protect: false });
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId },
        select: { timezone: true, workdays: true },
      });
      if (!settings) throw new BusinessError(503, 'DEPENDENCY_UNAVAILABLE');
      const workdays = z.array(z.number().int().min(1).max(7)).max(7).parse(settings.workdays);
      const start = calendarDate(input.startDate).getTime();
      const count = (calendarDate(input.endDate).getTime() - start) / 86400000 + 1;
      return {
        dateRange: input,
        calendarCode: this.rules.calendarCode,
        timezone: settings.timezone,
        days: Array.from({ length: count }, (_, index) =>
          this.day(new Date(start + index * 86400000).toISOString().slice(0, 10), workdays),
        ),
      };
    });
  }
}
