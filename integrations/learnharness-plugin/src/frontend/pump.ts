/** One request in flight, and only the newest wish waits behind it: a drag can never build a queue. */
export function createPump<In, Out>(send: (input: In) => Promise<Out>, show: (output: Out, input: In) => void, fail: (error: unknown) => void) {
	let busy = false, stopped = false;
	let next: { input: In } | undefined;
	async function run(input: In) {
		busy = true;
		try { const output = await send(input); if (!stopped) show(output, input); }
		catch (error) { if (!stopped) fail(error); }
		busy = false;
		const waiting = next; next = undefined;
		if (waiting && !stopped) void run(waiting.input);
	}
	return {
		push(input: In): void { if (stopped) return; if (busy) next = { input }; else void run(input); },
		/** Forget the waiting one; the one in flight still arrives. */
		clear(): void { next = undefined; },
		stop(): void { stopped = true; next = undefined; },
		get busy(): boolean { return busy; },
	};
}
/** Repeats a read while hints keep arriving, never two at once. */
export function createReader(read: () => Promise<void>): () => Promise<void> {
	let running: Promise<void> | undefined, again = false;
	return function ask(): Promise<void> {
		if (running) { again = true; return running; }
		running = (async () => { do { again = false; await read(); } while (again); })().finally(() => { running = undefined; });
		return running;
	};
}
