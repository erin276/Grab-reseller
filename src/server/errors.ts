export type ClientStatus = 400 | 401 | 413 | 429 | 502 | 503;

export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly status: ClientStatus = 502,
  ) {
    super(message);
  }
}

export class MarketNote extends Error {}
