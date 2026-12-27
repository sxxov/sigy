import { describe, it, expect, vi } from 'vitest';
import { Signal } from './Signal';

describe(Signal, () => {
	it('get/set/update: works', () => {
		const s = new Signal(0);
		expect(s.get()).toBe(0);

		s.set(1);
		expect(s.get()).toBe(1);

		s.update((v) => v + 1);
		expect(s.get()).toBe(2);
	});

	it('subscribe: calls immediately & on updates', () => {
		const s = new Signal(1);
		const values: number[] = [];

		const unsubscribe = s.subscribe((v) => {
			values.push(v);
		});

		expect(values).toEqual([1]);

		s.set(2);
		s.set(3);
		expect(values).toEqual([1, 2, 3]);

		unsubscribe();
		s.set(4);
		expect(values).toEqual([1, 2, 3]);
	});

	it('subscribeSoon: skips immediate call', () => {
		const s = new Signal(1);
		const values: number[] = [];

		const unsubscribe = s.subscribeSoon((v) => {
			values.push(v);
		});

		expect(values).toEqual([]);
		s.set(2);
		expect(values).toEqual([2]);

		unsubscribe();
	});

	it('start/stop lifecycle: via subscribers', () => {
		const s = new Signal(0);
		let started = 0;
		let stopped = 0;

		// register start handler that returns a stopper
		const unstart = s.subscribeStart(() => {
			started += 1;
			return () => {
				stopped += 1;
			};
		});

		// not started yet
		expect(started).toBe(0);

		// adding a subscriber starts the signal
		const unsubscribe = s.subscribeSoon(() => {});
		expect(started).toBe(1);

		// removing last subscriber stops it (calls stopper)
		unsubscribe();
		expect(stopped).toBe(1);

		// clean up registered start listener
		unstart();
	});

	it('start/stop lifecycle: via get/set', () => {
		const s = new Signal(0);
		let started = 0;

		const unstart = s.subscribeStartSoon(() => {
			started += 1;
		});

		// calling set should start & invoke the starter once
		s.set(1);
		expect(started).toBe(1);

		// immediately subscribe & unsubscribe to stop the store
		s.subscribe(() => {})();

		// calling get should start & invoke the starter again
		s.get();
		expect(started).toBe(2);

		// clean up
		unstart();
	});

	it('in: connects source to target & updates on start', () => {
		const source = new Signal(1);
		const target = new Signal(100);

		target.in(source);

		// starting via get should pull from source synchronously
		expect(target.get()).toBe(1);

		const seen: number[] = [];
		const unsub = target.subscribe((v) => {
			seen.push(v);
		});
		expect(seen).toEqual([1]);

		source.set(2);
		expect(seen).toEqual([1, 2]);

		unsub();
	});

	it('out: pushes updates into target when target starts', () => {
		const from = new Signal(5);
		const to = new Signal(0);

		from.out(to);

		const seen: number[] = [];
		// starting the `to` signal triggers wiring & immediate sync push from `from`
		const unsub = to.subscribe((v) => {
			seen.push(v);
		});

		expect(seen).toEqual([5]);

		from.set(7);
		expect(seen).toEqual([5, 7]);

		unsub();
	});

	it('derive: produces mapped signal, updates while started, & caches per mapper', () => {
		const base = new Signal(2);
		const mapper = (v: number) => v * 10;

		const d1 = base.derive(mapper);
		const d2 = base.derive(mapper);

		// same mapper returns same derived signal instance
		expect(d2).toBe(d1);
		expect(d1.get()).toBe(20);

		const seen: number[] = [];
		const unsub = d1.subscribe((v) => {
			seen.push(v);
		});
		expect(seen).toEqual([20]);

		base.set(3);
		expect(seen).toEqual([20, 30]);

		unsub();
	});

	it('start/stop lifecycle: starter receives bound methods & stopper runs on stop', () => {
		let started = 0;
		let stopped = 0;

		const s = new Signal(0, (store) => {
			// using bound methods inside onStart should work
			store.set(5);
			store.update((v) => v + 1);
			started += 1;
			return () => {
				stopped += 1;
			};
		});

		// reading starts the signal & invokes onStart once
		expect(s.get()).toBe(6);
		expect(started).toBe(1);

		// add a subscriber to allow a subsequent stop transition
		const unsub = s.subscribeSoon(() => {});
		// now remove last subscriber which should stop & invoke stopper
		unsub();
		expect(stopped).toBe(1);
	});

	it('readonly: returns read-only view sharing identity & behavior', () => {
		const s = new Signal(1);
		expect(s.started).toBe(false);

		const r = s.readonly;
		// same underlying object (runtime identity)
		expect(r).toBe(s);

		// reading via readonly starts the signal and returns value
		expect(r.get()).toBe(1);
		expect(s.started).toBe(true);

		const seen: number[] = [];
		const unsub = r.subscribe((v) => {
			seen.push(v);
		});
		expect(seen).toEqual([1]);

		s.set(2);
		expect(seen).toEqual([1, 2]);

		unsub();
	});

	it('subscribe: runs invalidator once, before next callback & on unsubscribe', () => {
		const s = new Signal(0);
		const calls: string[] = [];

		const unsubscribe = s.subscribe((v) => {
			calls.push(`cb:${v}`);
			return () => {
				calls.push(`inv:${v}`);
			};
		});
		expect(calls).toEqual(['cb:0']);

		s.set(1);
		s.set(2);
		expect(calls).toEqual(['cb:0', 'inv:0', 'cb:1', 'inv:1', 'cb:2']);

		calls.length = 0;
		unsubscribe();
		expect(calls).toEqual(['inv:2']);

		// nothing is left behind
		s.set(3);
		expect(calls).toEqual(['inv:2']);
	});

	it('subscribeSoon: runs invalidator once, before next callback & on unsubscribe', () => {
		const s = new Signal(0);
		const calls: string[] = [];

		const unsubscribe = s.subscribeSoon((v) => {
			calls.push(`cb:${v}`);
			return () => {
				calls.push(`inv:${v}`);
			};
		});
		expect(calls).toEqual([]);

		s.set(1);
		s.set(2);
		expect(calls).toEqual(['cb:1', 'inv:1', 'cb:2']);

		calls.length = 0;
		unsubscribe();
		expect(calls).toEqual(['inv:2']);
	});

	it('subscribe: unsubscribing only runs own invalidator', () => {
		const s = new Signal(0);
		const invA = vi.fn();
		const invB = vi.fn();

		const unsubscribeA = s.subscribe(() => invA);
		const unsubscribeB = s.subscribe(() => invB);

		unsubscribeA();
		expect(invA).toHaveBeenCalledTimes(1);
		expect(invB).not.toHaveBeenCalled();

		s.set(1);
		expect(invA).toHaveBeenCalledTimes(1);
		expect(invB).toHaveBeenCalledTimes(1);

		unsubscribeB();
		expect(invA).toHaveBeenCalledTimes(1);
		expect(invB).toHaveBeenCalledTimes(2);
	});

	it('subscribe: unsubscribing twice does nothing', () => {
		const s = new Signal(0);
		const inv = vi.fn();
		const stop = vi.fn();
		const callback = vi.fn(() => inv);
		s.subscribeStopSoon(stop);

		const unsubscribeA = s.subscribe(callback);
		unsubscribeA();
		unsubscribeA();
		expect(inv).toHaveBeenCalledTimes(1);
		expect(stop).toHaveBeenCalledTimes(1);

		// not even when the same callback has been subscribed again
		const unsubscribeB = s.subscribe(callback);
		unsubscribeA();
		expect(inv).toHaveBeenCalledTimes(1);
		expect(stop).toHaveBeenCalledTimes(1);

		callback.mockClear();
		s.set(1);
		expect(callback).toHaveBeenCalledTimes(1);

		unsubscribeB();
	});

	it('subscribe: supports async invalidators', async () => {
		const s = new Signal(0);
		const calls: string[] = [];

		const unsubscribe = s.subscribe(async (v) => {
			await Promise.resolve();
			return async () => {
				await Promise.resolve();
				calls.push(`inv:${v}`);
			};
		});

		s.set(1);
		await vi.waitFor(() => {
			expect(calls).toEqual(['inv:0']);
		});

		unsubscribe();
		await vi.waitFor(() => {
			expect(calls).toEqual(['inv:0', 'inv:1']);
		});

		s.set(2);
		await new Promise((resolve) => {
			setTimeout(resolve);
		});
		expect(calls).toEqual(['inv:0', 'inv:1']);
	});

	it('subscribe: runs invalidator returned after unsubscribing from within callback', () => {
		const s = new Signal(0);
		const calls: string[] = [];

		const unsubscribe = s.subscribe((v) => {
			calls.push(`cb:${v}`);
			if (v === 1) unsubscribe();
			return () => {
				calls.push(`inv:${v}`);
			};
		});

		s.set(1);
		expect(calls).toEqual(['cb:0', 'inv:0', 'cb:1', 'inv:1']);

		s.set(2);
		expect(calls).toEqual(['cb:0', 'inv:0', 'cb:1', 'inv:1']);
	});

	it('subscribe: skips subscribers unsubscribed from within callback', () => {
		const s = new Signal(0);
		const calls: string[] = [];
		const subscribe = (name: string, onValue?: (v: number) => void) =>
			s.subscribe((v) => {
				calls.push(`${name}:${v}`);
				onValue?.(v);
				return () => {
					calls.push(`${name}:inv:${v}`);
				};
			});

		const unsubscribeA = subscribe('a', (v) => {
			if (v === 1) unsubscribeB();
		});
		const unsubscribeB = subscribe('b');
		const unsubscribeC = subscribe('c');

		calls.length = 0;
		s.set(1);
		expect(calls).toEqual(['a:inv:0', 'b:inv:0', 'c:inv:0', 'a:1', 'c:1']);

		calls.length = 0;
		unsubscribeA();
		unsubscribeC();
		expect(calls).toEqual(['a:inv:1', 'c:inv:1']);
	});

	it('subscribe: only notifies subscribers added from within callback of later updates', () => {
		const s = new Signal(0);
		const calls: string[] = [];
		const unsubscribes: (() => void)[] = [];

		unsubscribes.push(
			s.subscribeSoon((v) => {
				if (v !== 1) return;

				unsubscribes.push(
					s.subscribe((v) => {
						calls.push(`now:${v}`);
						return () => {
							calls.push(`now:inv:${v}`);
						};
					}),
					s.subscribeSoon((v) => {
						calls.push(`soon:${v}`);
						return () => {
							calls.push(`soon:inv:${v}`);
						};
					}),
				);
			}),
		);

		s.set(1);
		expect(calls).toEqual(['now:1']);

		s.set(2);
		expect(calls).toEqual(['now:1', 'now:inv:1', 'now:2', 'soon:2']);

		calls.length = 0;
		for (const unsubscribe of unsubscribes) unsubscribe();
		expect(calls).toEqual(['now:inv:2', 'soon:inv:2']);
	});

	it('subscribe: runs every invalidator once when set from within callback', () => {
		const s = new Signal(0);
		const callbacks: number[] = [];
		const invalidated: number[] = [];

		const unsubscribe = s.subscribe((v) => {
			callbacks.push(v);
			if (v === 1) s.set(2);
			return () => {
				invalidated.push(v);
			};
		});

		s.set(1);
		expect(callbacks).toEqual([0, 1, 2]);

		s.set(3);
		unsubscribe();
		expect(callbacks).toEqual([0, 1, 2, 3]);
		expect(invalidated.toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3]);
	});

	it('start/stop lifecycle: returned stoppers run once per start', () => {
		const calls: string[] = [];
		const createStarter = (name: string) => {
			let count = 0;
			return () => {
				count += 1;
				const id = `${name}:${count}`;
				return () => {
					calls.push(id);
				};
			};
		};

		const s = new Signal(0, createStarter('ctor'));
		s.subscribeStart(createStarter('start'));
		s.subscribeStartSoon(createStarter('soon'));

		s.subscribe(() => {})();
		expect(calls).toEqual(['ctor:1', 'start:1', 'soon:1']);

		calls.length = 0;
		s.subscribe(() => {})();
		expect(calls).toEqual(['ctor:2', 'start:2', 'soon:2']);

		calls.length = 0;
		s.subscribe(() => {})();
		expect(calls).toEqual(['ctor:3', 'start:3', 'soon:3']);
	});

	it('start/stop lifecycle: subscribed stoppers run on every stop until unsubscribed', () => {
		const s = new Signal(0);
		const stop = vi.fn();
		const stopSoon = vi.fn();

		// not started yet, so only this one is invoked immediately
		const unstop = s.subscribeStop(stop);
		const unstopSoon = s.subscribeStopSoon(stopSoon);
		expect(stop).toHaveBeenCalledTimes(1);
		expect(stopSoon).toHaveBeenCalledTimes(0);

		s.subscribe(() => {})();
		s.subscribe(() => {})();
		expect(stop).toHaveBeenCalledTimes(3);
		expect(stopSoon).toHaveBeenCalledTimes(2);

		unstop();
		unstopSoon();
		s.subscribe(() => {})();
		expect(stop).toHaveBeenCalledTimes(3);
		expect(stopSoon).toHaveBeenCalledTimes(2);
	});

	it('start/stop lifecycle: starting from within stopper keeps new stopper for next stop', () => {
		const s = new Signal(0);
		const calls: string[] = [];
		let starts = 0;

		s.subscribeStartSoon(() => {
			starts += 1;
			const id = starts;
			return () => {
				calls.push(`stop:${id}`);
				if (id === 1) s.get();
			};
		});

		s.subscribe(() => {})();
		expect(s.started).toBe(true);
		expect(calls).toEqual(['stop:1']);

		s.subscribe(() => {})();
		expect(s.started).toBe(false);
		expect(calls).toEqual(['stop:1', 'stop:2']);
	});

	it('destroy: runs each pending invalidator & stopper once', () => {
		const invA = vi.fn();
		const invB = vi.fn();
		const stopper = vi.fn();
		const s = new Signal(0, () => stopper);

		const unsubscribeA = s.subscribe(() => invA);
		const unsubscribeB = s.subscribeSoon(() => invB);

		s.set(1);
		expect(invA).toHaveBeenCalledTimes(1);
		expect(invB).toHaveBeenCalledTimes(0);

		s.destroy();
		expect(invA).toHaveBeenCalledTimes(2);
		expect(invB).toHaveBeenCalledTimes(1);
		expect(stopper).toHaveBeenCalledTimes(1);

		// neither unsubscribing nor destroying again repeats them
		unsubscribeA();
		unsubscribeB();
		s.destroy();
		expect(invA).toHaveBeenCalledTimes(2);
		expect(invB).toHaveBeenCalledTimes(1);
		expect(stopper).toHaveBeenCalledTimes(1);
	});

	it('destroy: runs invalidators returned while destroying', () => {
		const s = new Signal(0);
		const callbacks: number[] = [];
		const invalidated: number[] = [];

		s.subscribe((v) => {
			callbacks.push(v);
			return () => {
				invalidated.push(v);
			};
		});
		s.subscribeStopSoon(() => {
			s.set(1);
		});

		s.destroy();
		expect(callbacks).toEqual([0, 1]);
		expect(invalidated).toEqual([0, 1]);
	});

	it('in/out/derive: resubscribe to source once per start', () => {
		const source = new Signal(1);
		const mapper = vi.fn((v: number) => v * 10);

		const derived = source.derive(mapper);
		const targetIn = new Signal(0).in(source);
		const targetOut = source.out(new Signal(0));

		for (const [store, scale] of [
			[derived, 10],
			[targetIn, 1],
			[targetOut, 1],
		] as const)
			for (const base of [2, 4, 6]) {
				const seen: number[] = [];
				const unsubscribe = store.subscribe((v) => {
					seen.push(v);
				});
				expect(source.subscribed).toBe(true);

				source.set(base);
				source.set(base + 1);
				expect(seen.slice(-2)).toEqual([
					base * scale,
					(base + 1) * scale,
				]);

				unsubscribe();
				expect(source.subscribed).toBe(false);
				expect(source.started).toBe(false);
			}

		// once on creation, then once per start & per change
		expect(mapper).toHaveBeenCalledTimes(1 + 3 * 3);
	});
});
