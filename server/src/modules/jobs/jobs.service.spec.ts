import { describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { JobsService } from './jobs.service.js';
import type { ClaimedJob } from './jobs.service.js';

describe('job failure settlement (injected database boundary)', () => {
  it.each([
    [false, 1, 'lost'],
    [true, 1, 'retry'],
    [true, 3, 'failed'],
  ])('keeps the worker busy until fail settles: %s/%i', async (updated, attempts, expected) => {
    const module = await Test.createTestingModule({
      providers: [JobsService, { provide: PrismaService, useValue: {} }],
    }).compile();
    try {
      const jobs = module.get(JobsService);
      const job: ClaimedJob = {
        id: 'job',
        type: 'attachment_temp_cleanup',
        payloadJson: {},
        runToken: 'token',
        leaseExpiresAt: new Date(Date.now() + 10000),
        attempts,
        maxAttempts: 3,
      };
      const claim = vi.spyOn(jobs, 'claimOne').mockResolvedValue(job);
      let settle: ((value: boolean) => void) | undefined;
      const pending = new Promise<boolean>((resolve) => {
        settle = resolve;
      });
      const fail = vi.spyOn(jobs, 'fail').mockReturnValue(pending);
      const running = jobs.runOnce('worker', {
        attachment_temp_cleanup: { run: () => Promise.reject(new Error('injected')) },
      });
      await vi.waitFor(() => expect(fail).toHaveBeenCalled());
      expect(await jobs.runOnce('worker', {})).toBe('busy');
      settle?.(updated);
      expect(await running).toBe(expected);
      claim.mockResolvedValue(null);
      expect(await jobs.runOnce('worker', {})).toBe('idle');
    } finally {
      await module.close();
    }
  });
});
