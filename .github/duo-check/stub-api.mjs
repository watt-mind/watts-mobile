// Temporary: made-up answers for the iPhone Duo screenshots. Removed before merge.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';

const DAY = 86_400_000;
const at = (days, hour = 8) => {
  const date = new Date(Date.now() + days * DAY);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
const names = ['Endurance ride', 'Threshold intervals', 'Easy run', 'Long ride with climbs'];
const types = ['Ride', 'Ride', 'Run', 'Ride'];
const row = (prefix, index, days) => ({
  id: `${prefix}-${index}`,
  title: names[index % 4],
  type: types[index % 4],
  date: at(days),
  durationSec: 3600 + index * 900,
  tss: 55 + index * 8,
  trainingLoad: 55 + index * 8,
  description: 'Keep the effort steady and finish strong.',
  aiAnalysisStatus: 'COMPLETED',
  source: 'stub',
});
const planned = Array.from({ length: 6 }, (_, i) => row('planned', i, i));
const done = Array.from({ length: 12 }, (_, i) => ({
  ...row('done', i, -i - 1),
  averageWatts: 182,
  normalizedPower: 205,
  averageHr: 141,
  distanceMeters: 32_500,
  elevationGain: 410,
  calories: 780,
}));
const weeks = Array.from({ length: 4 }, (_, i) => ({
  id: `week-${i}`,
  weekNumber: i + 1,
  startDate: at(i * 7 - 1),
  endDate: at(i * 7 + 5),
  volumeTargetMinutes: 480,
  tssTarget: 420,
  focusLabel: 'Aerobic base',
  workouts: i === 0 ? planned : [],
}));

const room = { roomId: 'room-1', roomName: 'New chat', index: Date.now() };

const routes = [
  [
    /^\/api\/oauth\/userinfo/,
    () => ({ sub: 'duo', name: 'Alex Rider', email: 'alex@example.com' }),
  ],
  [/^\/api\/user\/ai-consent/, () => ({ granted: true, version: '1' })],
  [
    /^\/api\/recommendations\/today/,
    () => ({
      id: 'rec-1',
      recommendation: 'proceed',
      confidence: 0.86,
      reasoning: 'You slept well and your legs are fresh, so today’s ride can go ahead as planned.',
      status: 'COMPLETED',
      createdAt: at(0),
      userAccepted: false,
      analysisJson: {
        key_factors: ['Sleep was above your average', 'Training load is steady'],
        recovery_analysis: { hrv_status: 'Balanced', sleep_quality: 'Good', readiness_score: 82 },
      },
      plannedWorkout: planned[0],
    }),
  ],
  [/^\/api\/recommendations\/status/, () => ({ isRunning: false, task: null })],
  [/^\/api\/planned-workouts\/?(\?|$)/, () => planned],
  [/^\/api\/planned-workouts\/[^/?]+(\?|$)/, () => ({ workout: planned[1], ...planned[1] })],
  [/^\/api\/workouts\/?(\?|$)/, () => done],
  [/^\/api\/workouts\/done-[^/?]+(\?|$)/, () => done[1]],
  [
    /^\/api\/plans\/active/,
    () => ({
      userFtp: 260,
      plan: {
        id: 'plan-1',
        name: 'Spring gran fondo',
        status: 'ACTIVE',
        startDate: at(-1),
        targetDate: at(60),
        currentBlockId: 'block-1',
        goal: { id: 'goal-1', title: 'Finish the gran fondo', events: [] },
        blocks: [
          {
            id: 'block-1',
            order: 1,
            name: 'Base',
            type: 'BASE',
            startDate: at(-1),
            durationWeeks: 4,
            weeks,
          },
        ],
      },
    }),
  ],
  [/^\/api\/chat\/rooms/, (method) => (method === 'POST' ? room : [room])],
  [/^\/api\/chat\/messages/, () => []],
  [/^\/api\/events/, () => []],
];

createServer((request, response) => {
  const signedOut = existsSync('/tmp/duo-signed-out');
  const match = signedOut ? undefined : routes.find(([pattern]) => pattern.test(request.url ?? ''));
  const status = signedOut ? 401 : match ? 200 : 404;
  console.log(status, request.method, request.url);
  request.resume();
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(match ? match[1](request.method) : { message: 'Not found' }));
}).listen(3199, '127.0.0.1');
