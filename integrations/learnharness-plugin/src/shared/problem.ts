import type { Problem, ProblemCode } from "./types.ts";

/** An expected failure with a way out. Thrown by backend handlers and, after travelling
 * as an Envelope, thrown again by the frontend's `call`. */
export class ProblemError extends Error {
	readonly problem: Problem;
	constructor(problem: Problem) {
		super(problem.message);
		this.name = "ProblemError";
		this.problem = problem;
	}
}
export const isProblem = (error: unknown, code?: ProblemCode): error is ProblemError =>
	error instanceof ProblemError && (code === undefined || error.problem.code === code);
