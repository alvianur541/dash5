export class RealtimeClient {
  setAuth(): Promise<void> { return Promise.resolve(); }
  getChannels(): never[] { return []; }
}

export class FunctionsClient {}
export class FunctionsError extends Error {}
export class FunctionsFetchError extends FunctionsError {}
export class FunctionsHttpError extends FunctionsError {}
export class FunctionsRelayError extends FunctionsError {}
export const FunctionRegion = {};
