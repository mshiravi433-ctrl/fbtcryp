/** Conservative lexical guard, NOT an authorization decision. Mixed positive
 * and negative commands need clarification; they must not arm an action.
 */
import { wordPattern } from './multilingualBoundary.js';
const NEGATED = wordPattern("نخر|نفروش|نفرست|اجرا نکن|انجام نده|سواپ نکن|تبدیل نکن|خرید نکن|فروش نکن|واریز نکن|انتقال نده|وام نگیر|do not (?:buy|sell|swap|send|transfer|execute|deposit|borrow)|don't (?:buy|sell|swap|send|transfer|execute|deposit|borrow)|never (?:buy|sell|swap|send|transfer|execute|deposit|borrow)", 'iu');
export function hasNegatedExecution(text = '') {
  return NEGATED.test(String(text).replace(/[’‘]/g, "'").replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200e\u200f]/g, ' ').replace(/\s+/g, ' '));
}
