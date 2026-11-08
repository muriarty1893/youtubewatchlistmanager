export type WlmErrorName =
  | 'NotLoggedIn'
  | 'RateLimited'
  | 'YouTubeFormatChanged'
  | 'RequestFailed'
  | 'Rejected'
  | 'ConnectorUnavailable'
  | 'Unknown';

export interface SerializedWlmError {
  name: WlmErrorName;
  message: string;
  details?: Record<string, unknown>;
}

export class WlmError extends Error {
  override readonly name: WlmErrorName;
  readonly details?: Record<string, unknown>;

  constructor(name: WlmErrorName, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = name;
    if (details !== undefined) this.details = details;
  }
}

export function serializeError(e: unknown): SerializedWlmError {
  if (e instanceof WlmError) {
    const s: SerializedWlmError = { name: e.name, message: e.message };
    if (e.details !== undefined) s.details = e.details;
    return s;
  }
  if (e instanceof Error) return { name: 'Unknown', message: e.message };
  return { name: 'Unknown', message: String(e) };
}

export function deserializeError(s: SerializedWlmError): WlmError {
  return new WlmError(s.name, s.message, s.details);
}

export function formatChanged(path: string, note?: string): WlmError {
  const message = `YouTube's response format changed at ${path}${note ? `: ${note}` : ''}`;
  return new WlmError('YouTubeFormatChanged', message, { path });
}
