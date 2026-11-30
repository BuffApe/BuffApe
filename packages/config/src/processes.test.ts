import { describe, expect, it } from 'vitest';
import { type ContainerProcess, isContainer, type ProductProcess } from './processes.ts';
import { defineProduct } from './product.ts';

const base = { name: 'shop', buffcore: '0.6.0', platforms: ['web'], locales: ['en'], features: [] };
const PINNED = `python:3.13.9-alpine@sha256:${'a'.repeat(64)}`;
const counter: ContainerProcess = {
  name: 'counter',
  image: PINNED,
  port: 4410,
  health: ['python', '-c', 'print(1)'],
  volume: '/data',
  size: { cpus: 0.25, memoryMb: 128 },
};
const check =
  (...processes: ProductProcess[]) =>
  () =>
    defineProduct({ ...base, platforms: ['web'], processes });

describe('containers in processes', () => {
  it('takes Node processes and containers, built or pinned, with sizes and counts', () => {
    const processes: ProductProcess[] = [
      { name: 'worker', entry: 'src/worker.ts', size: { cpus: 1, memoryMb: 1024 }, count: 2 },
      counter,
      { name: 'speech', build: 'services/speech', health: ['true'], size: counter.size },
    ];
    expect(check(...processes)().processes).toEqual(processes);
    expect(processes.map(isContainer)).toEqual([false, true, true]);
  });

  it('names what a container lacks or gets wrong', () => {
    const { image: _, ...unpinned } = counter;
    expect(check({ ...unpinned, health: ['true'] } as ContainerProcess)).toThrow(
      /process "counter" needs an entry, an image or a build folder/,
    );
    expect(check({ ...counter, build: 'services/counter' })).toThrow(
      /an image or a build folder, not both/,
    );
    expect(check({ ...counter, image: 'python:3.13-alpine' })).toThrow(
      /must be pinned by its digest/,
    );
    for (const build of ['', '../elsewhere', '/srv/x', 'C:\\x']) {
      expect(check({ ...unpinned, build })).toThrow(
        /build ".*" must be a folder inside the product/,
      );
    }
    expect(check({ ...counter, health: [] })).toThrow(/needs a health check/);
    expect(check({ ...counter, health: [''] })).toThrow(/needs a health check/);
    expect(check({ ...counter, volume: 'data' })).toThrow(/volume "data" must be a folder inside/);
    expect(check({ ...counter, size: undefined } as unknown as ContainerProcess)).toThrow(
      /needs a size/,
    );
  });

  it('keeps ports apart from the server’s and each other, and a port to one copy', () => {
    for (const port of [80, 70000, 4.5]) {
      expect(check({ ...counter, port })).toThrow(/must be a whole number from 1024 to 65535/);
    }
    for (const port of [4300, 5432, 6379, 2019]) {
      expect(check({ ...counter, port })).toThrow(
        new RegExp(`port ${port} is taken on the server`),
      );
    }
    expect(check(counter, { ...counter, name: 'other' })).toThrow(/port 4410 is another process's/);
    expect(check({ ...counter, count: 2 })).toThrow(/has a port, so it runs once/);
    const { port: _, ...portless } = counter;
    expect(check({ ...portless, count: 3 })().processes?.[0]?.count).toBe(3);
  });

  it('checks sizes and counts, and refuses the names of the services beside the API', () => {
    expect(check({ ...counter, size: { cpus: 0, memoryMb: 128 } })).toThrow(
      /size needs cpus above 0/,
    );
    expect(check({ name: 'w', entry: 'src/w.ts', size: { cpus: 1, memoryMb: 8 } })).toThrow(
      /memoryMb, a whole number of at least 16/,
    );
    expect(check({ name: 'w', entry: 'src/w.ts', count: 0 })).toThrow(
      /count must be a whole number/,
    );
    for (const name of ['postgres', 'redis', 'rustfs', 'caddy', 'ape']) {
      expect(check({ ...counter, name })).toThrow(new RegExp(`"${name}" is taken by ape dev`));
    }
    const mixed = { name: 'w', entry: 'src/w.ts', image: PINNED } as unknown as ProductProcess;
    expect(check(mixed)).toThrow(/has an entry, so it is a Node process/);
  });
});
