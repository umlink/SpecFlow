import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { describe, it, expect, vi } from 'vitest';
import { JobsScheduler } from './jobs.scheduler.js';
import { JobsService } from './jobs.service.js';

describe('bounded job scheduler draining', () => {
  it('drains ready jobs sequentially without overlapping ticks, then stops on idle', async () => {
    let active = 0,
      maxActive = 0,
      calls = 0;
    const runOnce = vi.fn(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return ++calls < 4 ? 'succeeded' : 'idle';
    });
    const jobs = {
      recoverExpired: vi.fn(() => Promise.resolve(0)),
      runOnce,
      stop: vi.fn(),
      drain: vi.fn(() => Promise.resolve(true)),
    };
    const module = await Test.createTestingModule({
      providers: [
        JobsScheduler,
        { provide: JobsService, useValue: jobs },
        { provide: ConfigService, useValue: new ConfigService({ NODE_ENV: 'development' }) },
      ],
    }).compile();
    const scheduler = module.get(JobsScheduler);
    await Promise.all([scheduler.tick(), scheduler.tick()]);
    expect(runOnce).toHaveBeenCalledTimes(4);
    expect(maxActive).toBe(1);
    expect(jobs.recoverExpired).toHaveBeenCalledTimes(1);
    scheduler.onModuleDestroy();
    await scheduler.tick();
    expect(runOnce).toHaveBeenCalledTimes(4);
    expect(jobs.stop).toHaveBeenCalled();
    expect(await scheduler.stopAndDrain(1234)).toBe(true);
    expect(jobs.drain).toHaveBeenCalledWith(1234);
    await module.close();
  });
  it('caps a permanently nonempty queue and never starts work in test mode', async () => {
    const jobs = {
      recoverExpired: vi.fn(() => Promise.resolve(0)),
      runOnce: vi.fn(() => Promise.resolve('succeeded')),
      stop: vi.fn(),
      drain: vi.fn(() => Promise.resolve(true)),
    };
    const config = new ConfigService({ NODE_ENV: 'development' });
    const module = await Test.createTestingModule({
      providers: [
        JobsScheduler,
        { provide: JobsService, useValue: jobs },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    const scheduler = module.get(JobsScheduler);
    await scheduler.tick();
    expect(jobs.runOnce).toHaveBeenCalledTimes(20);
    config.set('NODE_ENV', 'test');
    await scheduler.tick();
    expect(jobs.runOnce).toHaveBeenCalledTimes(20);
    await module.close();
  });
});
