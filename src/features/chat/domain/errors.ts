import { BusinessError } from "../../../lib/errors/problem";
import { CHAT_RATE_LIMITED } from "../../../lib/errors/codes";

/** Límite por actor/ventana; `retryAfter` viaja en el header de la respuesta. */
export class ChatRateLimitedError extends BusinessError {
  readonly retryAfterSec: number;

  constructor(retryAfterSec: number) {
    super(CHAT_RATE_LIMITED);
    this.retryAfterSec = retryAfterSec;
  }
}
