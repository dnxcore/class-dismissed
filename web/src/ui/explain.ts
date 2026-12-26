/** The term contract's refusals, numbered in contracts/class-dismissed/src/types.rs. */
const TERM_ERRORS: Record<string, string> = {
  '101': 'There is no term with that number.',
  '102': "The term's figures don't add up: the fee must divide evenly by the weeks.",
  '103': 'Enrolment closed when the first week began.',
  '104': 'This term is full.',
  '105': 'That student key already belongs to another family in this term.',
  '106': 'The first week has not started yet.',
  '107': 'The term is over.',
  '108': 'Two weeks went by with no class, so the term cannot be reopened.',
  '109': "This week's class is already open.",
  '110': 'Every week the fees pay for has been taught.',
  '111': 'The teacher has not opened a class this week.',
  '112': 'This student already checked in this week.',
  '113': 'There is no family with that number.',
  '114': 'There is nothing to pay right now.',
  '115': 'Too early: the refund opens after two weeks with no class, or when the term ends.',
  '116': 'The unearned fees have already been sent back.',
  '117': "The teacher's account can't receive this token yet, so it could never be paid.",
};

/** The refusals of Stellar's own token contract that a person can run into here. */
const TOKEN_ERRORS: Record<string, string> = {
  '6': "This account doesn't exist on the network yet.",
  '10': "This account doesn't have enough test dollars for that.",
  '11': "The token's issuer has frozen one of the accounts involved.",
  '13': "This account can't hold test dollars yet.",
};

/** The words in an error, however it was thrown. Network calls sometimes throw plain objects. */
export function messageOf(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === 'object' && cause !== null) {
    if ('message' in cause) return String(cause.message);
    return JSON.stringify(cause);
  }
  return String(cause);
}

/** Turns whatever went wrong into one sentence for the person who pressed the button. */
export function explain(cause: unknown): string {
  const message = messageOf(cause);
  const code = /Error\(Contract, #(\d+)\)/.exec(message)?.[1] ?? '';
  const known = TERM_ERRORS[code] ?? TOKEN_ERRORS[code];
  if (known) return known;
  if (/failed to fetch|networkerror/i.test(message)) {
    return "The network didn't answer. Check your connection and try again.";
  }
  return message.split('\n')[0]!.slice(0, 240);
}
