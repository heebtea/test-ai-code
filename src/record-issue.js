// A validation error still has the same message for existing consumers.
export const recordIssue = (message, ...fields) => Object.assign(new Error(message), { fields });
