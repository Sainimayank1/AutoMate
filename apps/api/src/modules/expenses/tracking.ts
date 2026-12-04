/**
 * Due dates before a schedule (or loan) is added aren't owed: they were dealt with outside
 * AutoMate, so tracking starts at the first due date, or the account's today if that has passed.
 */
export function trackedFrom(firstDueDate: string, today: string): string {
  return firstDueDate > today ? firstDueDate : today;
}
