// The parts of @types/vscode-webview that the viewer uses
declare function acquireVsCodeApi<StateType = unknown>(): {
	postMessage(message: unknown): void;
	getState(): StateType | undefined;
	setState<T extends StateType | undefined>(newState: T): T;
};

declare module '*.css';
