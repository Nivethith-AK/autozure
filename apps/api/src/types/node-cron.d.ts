declare module 'node-cron' {
  export interface ScheduledTask {
    start(): void;
    stop(): void;
  }
  export interface ScheduleOptions {
    scheduled?: boolean;
    timezone?: string;
    recoverMissedExecutions?: boolean;
  }
  export function validate(cronExpression: string): boolean;
  export function schedule(
    cronExpression: string,
    func: (now: Date | 'manual' | 'init') => void,
    options?: ScheduleOptions
  ): ScheduledTask;
}
