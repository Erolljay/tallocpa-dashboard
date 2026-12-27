/**
 * "Training before work" (migration 20270208000001_staff_training.sql): what stays open to
 * a staff member who has not finished their training. The database decides who is held
 * (private.training_blocked); the proxy uses this to decide which pages that covers.
 */
export const TRAINING_HOME = "/app/training";

const ALWAYS_OPEN = [TRAINING_HOME, "/app/notifications", "/app/settings/notifications"] as const;

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** Whether a path is a working page of the staff app, closed until the training is done. */
export function heldForTraining(path: string): boolean {
  return under(path, "/app") && !ALWAYS_OPEN.some((p) => under(path, p));
}
