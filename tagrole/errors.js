'use strict';

/**
 * An expected, safe-to-show error. Anything that is not a UserError is treated
 * as an unexpected bug and only logged to the console.
 */
class UserError extends Error {
  constructor(message, code = 'USER_ERROR') {
    super(message);
    this.name = 'UserError';
    this.code = code;
  }
}

module.exports = { UserError };
