import { CHAT_RATE_LIMITED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

/** `CHAT_RATE_LIMITED` con `Retry-After` (AC-C7). */
export class ChatRateLimitedError extends BusinessError {
  readonly retryAfterSec: number;

  constructor(retryAfterSec: number) {
    super(CHAT_RATE_LIMITED);
    this.retryAfterSec = retryAfterSec;
  }
}
