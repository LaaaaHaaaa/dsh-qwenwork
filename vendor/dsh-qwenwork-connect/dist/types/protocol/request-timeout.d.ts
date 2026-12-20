export interface RequestDeadline {
    readonly label: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
}
/** The caller decides which stages share the deadline and how to classify errors. */
export declare function withRequestTimeout<T>({ label, timeoutMs, signal }: RequestDeadline, run: (signal: AbortSignal) => Promise<T>): Promise<T>;
//# sourceMappingURL=request-timeout.d.ts.map