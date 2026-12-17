import { SlaService } from './sla.service.js';

/** SLA scheduler against an in-memory fake queue (no Redis). */
function setup() {
  const jobs = new Map<
    string,
    {
      id: string;
      data: any;
      opts: any;
      removed?: boolean;
      promoted?: boolean;
      timestamp: number;
    }
  >();
  const queue = {
    getJob: vi.fn(async (id: string) => {
      const j = jobs.get(id);
      return j && !j.removed
        ? {
            ...j,
            remove: async () => {
              j.removed = true;
            },
            isDelayed: async () => true,
          }
        : undefined;
    }),
    add: vi.fn(async (_name: string, data: any, opts: any) => {
      jobs.set(opts.jobId, {
        id: opts.jobId,
        data,
        opts,
        timestamp: Date.now(),
      });
    }),
    getDelayed: vi.fn(async () =>
      [...jobs.values()]
        .filter((j) => !j.removed)
        .map((j) => ({
          ...j,
          promote: async () => {
            j.promoted = true;
          },
        })),
    ),
  };
  const queues = { queue: () => queue, registerWorker: vi.fn() } as any;
  const tickets = { addEvent: vi.fn() } as any;
  const dispatcher = { dispatch: vi.fn() } as any;
  const svc = new SlaService({} as any, queues, dispatcher, {} as any, tickets);
  return { svc, jobs, queue, dispatcher, tickets };
}

describe('SlaService scheduler', () => {
  it('schedules a delayed job with a deterministic id and the right delay', async () => {
    const { svc, jobs } = setup();
    const at = new Date(Date.now() + 60 * 60_000).toISOString();
    const r = await svc.schedule({
      ticketId: 't1',
      kind: 'escalation',
      level: 0,
      at,
    });
    expect(r.jobId).toBe('sla__t1__0');
    const j = jobs.get('sla__t1__0')!;
    expect(j.opts.delay).toBeGreaterThan(59 * 60_000);
    expect(j.opts.delay).toBeLessThanOrEqual(60 * 60_000);
    expect(j.data).toMatchObject({
      ticketId: 't1',
      kind: 'escalation',
      level: 0,
    });
  });

  it('re-scheduling the same timer replaces it (idempotent)', async () => {
    const { svc, queue } = setup();
    const at = new Date(Date.now() + 1000).toISOString();
    await svc.schedule({ ticketId: 't1', kind: 'escalation', level: 0, at });
    await svc.schedule({ ticketId: 't1', kind: 'escalation', level: 0, at });
    expect(queue.add).toHaveBeenCalledTimes(2);
    const live = (await queue.getDelayed()).filter(
      (j: any) => j.id === 'sla__t1__0',
    );
    expect(live).toHaveLength(1);
  });

  it('never schedules in the past (delay clamps to 0)', async () => {
    const { svc, jobs } = setup();
    await svc.schedule({
      ticketId: 't2',
      kind: 'auto_close',
      at: new Date(Date.now() - 5000).toISOString(),
    });
    expect(jobs.get('autoclose__t2')!.opts.delay).toBe(0);
  });

  it('cancels all timers of a ticket', async () => {
    const { svc } = setup();
    const at = new Date(Date.now() + 1000).toISOString();
    await svc.schedule({ ticketId: 't3', kind: 'escalation', level: 1, at });
    await svc.schedule({ ticketId: 't3', kind: 'auto_close', at });
    expect(await svc.cancelAll('t3')).toBe(2);
  });

  it('fast-forward promotes only the selected ticket', async () => {
    const { svc } = setup();
    const at = new Date(Date.now() + 1000).toISOString();
    await svc.schedule({ ticketId: 'a', kind: 'escalation', level: 0, at });
    await svc.schedule({ ticketId: 'b', kind: 'escalation', level: 0, at });
    const r = await svc.fastForward('a');
    expect(r.promoted.map((p) => p.ticketId)).toEqual(['a']);
  });

  it('a fired timer only emits an agent event', async () => {
    const { svc, dispatcher } = setup();
    await (svc as any).fire({
      data: { ticketId: 't9', kind: 'escalation', level: 1 },
    });
    expect(dispatcher.dispatch).toHaveBeenCalledWith({
      type: 'sla_breach',
      ticketId: 't9',
      level: 1,
    });
    await (svc as any).fire({ data: { ticketId: 't9', kind: 'auto_close' } });
    expect(dispatcher.dispatch).toHaveBeenCalledWith({
      type: 'auto_close',
      ticketId: 't9',
    });
  });
});
