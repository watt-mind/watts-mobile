type WatchGoal = { type: 'time' | 'distance' | 'open'; value: number };

type WatchStep = {
  purpose: 'work' | 'recovery';
  name: string | null;
  goal: WatchGoal;
  targets: { metric: 'power' | 'heartRate' | 'speed' | 'cadence'; low: number; high: number }[];
};

/** A planned workout as the server prepares it for the watch. The app only passes it on. */
export type WatchWorkout = {
  id: string;
  /** Changes with the content, so that only changed workouts are sent again. */
  revision: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  activity: string;
  openWater?: boolean;
  indoor: boolean;
  goal: WatchGoal;
  warmup: WatchStep | null;
  blocks: { iterations: number; steps: WatchStep[] }[];
  cooldown: WatchStep | null;
};

export type ScheduledWatchWorkout = { id: string; date: string; complete: boolean };

export type WatchAuthorization = 'authorized' | 'notDetermined' | 'denied';

export type WatchWorkoutsNativeModule = {
  isSupported(): boolean;
  maxScheduledWorkouts(): number;
  getAuthorization(): Promise<WatchAuthorization>;
  requestAuthorization(): Promise<WatchAuthorization>;
  getScheduled(): Promise<ScheduledWatchWorkout[]>;
  schedule(workout: WatchWorkout): Promise<void>;
  remove(id: string): Promise<void>;
  removeAll(): Promise<void>;
};
