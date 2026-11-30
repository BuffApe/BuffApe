import { loopFacts } from '../../app/test/loop-fixture.tsx';

export function scaleFacts() {
  const state = loopFacts();
  const plan = state.plan;
  const version = state.versions?.[0]?.versions[0];
  if (!plan || !version) throw new Error('Missing test facts');
  state.product.branch = 'main';
  state.work = { worktrees: [], merging: null, clashes: [] };
  state.versions = [
    { change: 'C-016', versions: [version] },
    { change: 'C-018', versions: [{ ...version, version: 2 }] },
  ];
  state.runs['change:C-015'] = { state: 'running' };
  plan.journeys = [{ role: 'Member', where: 'app', names: ['Find notes', 'Write a note'] }];
  const current = {
    15: 'Save a draft offline',
    16: 'Recover an unsaved draft',
    17: 'Search while typing',
    18: 'Choose a saving message',
    19: 'Clear the search',
    20: 'Retry a save online',
    21: 'Find accented words',
  };
  const id = (n: number) => `C-${String(n).padStart(3, '0')}`;
  plan.changes = [];
  let number = 0;
  plan.milestones = Array.from({ length: 22 }, (_, index) => {
    const name = `Milestone ${index + 1}`;
    const count = [6, 5, 10][index] ?? (index < 13 ? 6 : 5);
    const changes = Array.from({ length: count }, () => {
      const n = ++number;
      const change = id(n);
      plan.changes.push({
        id: change,
        title: current[n as keyof typeof current] ?? `Plan change ${n}`,
        milestone: name,
        journey: n === 17 || n === 19 ? 'Write a note' : 'Find notes',
        type: 'feature',
        branch: `change/${change}`,
        dependsOn:
          n === 20 ? [id(15), id(18), id(999)] : n === 21 ? [id(999)] : n > 21 ? [id(21)] : [],
        touches: [],
        state: n <= 14 ? 'merged' : n === 15 || n === 17 ? 'started' : 'planned',
        ...(n === 19 ? { noScreens: true as const } : {}),
      });
      return change;
    });
    return { name, changes };
  });
  return state;
}
