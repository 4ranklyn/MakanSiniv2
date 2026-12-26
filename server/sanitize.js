export const MAX_SWIPE_RESTAURANT_NAME_LEN = 120;
export const MAX_SWIPE_RESTAURANT_ID_LEN = 160;
export const MAX_COMMUNITY_USER_NAME_LEN = 80;
export const MAX_COMMUNITY_RESTAURANT_NAME_LEN = 120;
export const MAX_COMMUNITY_RESTAURANT_ID_LEN = 160;
export const MAX_COMMUNITY_REVIEW_LEN = 1000;
export const MAX_COMMUNITY_COMMENT_LEN = 500;
export const MAX_CRAVING_LEN = 300;
export const MAX_TRENDS_REVIEW_SNIPPET_LEN = 200;
export const MAX_TRENDS_REVIEWS_COUNT = 25;

/**
 * Strips ASCII and C1 Unicode control characters (0x00-0x1F, 0x7F-0x9F)
 * including CR, LF, and TAB, collapses runs of whitespace to a single space,
 * and trims surrounding whitespace.
 */
export function stripControlChars(input) {
  if (typeof input !== 'string') return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const isControl = (code >= 0x00 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f);
    if (isControl) {
      out += ' ';
    } else {
      out += input[i];
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function validateSwipeRestaurantName(raw, maxLen = MAX_SWIPE_RESTAURANT_NAME_LEN) {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'restaurant_name must be a string' };
  }
  const cleaned = stripControlChars(raw);
  if (!cleaned) {
    return { valid: false, error: 'restaurant_name is required' };
  }
  if (cleaned.length > maxLen) {
    return {
      valid: false,
      error: `restaurant_name must be at most ${maxLen} characters`,
    };
  }
  return { valid: true, value: cleaned };
}

export function validateStringField(
  raw,
  { fieldName, maxLen, required = true }
) {
  if (raw === undefined || raw === null || raw === '') {
    if (required) {
      return { valid: false, error: `${fieldName} is required` };
    }
    return { valid: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: `${fieldName} must be a string` };
  }
  const cleaned = stripControlChars(raw);
  if (required && !cleaned) {
    return { valid: false, error: `${fieldName} is required` };
  }
  if (cleaned.length > maxLen) {
    return {
      valid: false,
      error: `${fieldName} must be at most ${maxLen} characters`,
    };
  }
  return { valid: true, value: cleaned };
}

export function buildStructuredTasteProfile(swipeHistory, userId) {
  if (!userId || !Array.isArray(swipeHistory)) {
    return { liked: [], disliked: [] };
  }

  const liked = [];
  const disliked = [];

  for (let i = swipeHistory.length - 1; i >= 0; i--) {
    const entry = swipeHistory[i];
    if (!entry || entry.userId !== userId) continue;

    const cleanName = stripControlChars(entry.restaurantName).slice(
      0,
      MAX_SWIPE_RESTAURANT_NAME_LEN
    );
    if (!cleanName) continue;

    if (entry.action === 'like' && liked.length < 30) {
      liked.push(cleanName);
    } else if (entry.action === 'dislike' && disliked.length < 30) {
      disliked.push(cleanName);
    }

    if (liked.length >= 30 && disliked.length >= 30) break;
  }

  liked.reverse();
  disliked.reverse();

  return { liked, disliked };
}
