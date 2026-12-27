import type { AppChoice } from '../../shared/ipc.js';
import type { Switcher } from '../core/switcher.js';
import type { FocusReading } from './focus-watcher.js';

export type FocusTrackerDeps = {
  switcher: Pick<Switcher, 'focus' | 'noFocus' | 'focusMark'>;
  /** Whether this web app's key is linked or ignored; if not, it counts as its browser (D56). */
  isKnown: (key: string) => boolean;
  /** Another app came to the front (not again for each title change). */
  onApp: (app: AppChoice) => void;
  log: (message: string) => void;
};

/**
 * Passes each focus change to the core. Only the process name is logged (marked "(ignored)" for
 * neutral windows or "(desktop)" for the desktop, D48; never with a title), and only when that line
 * changes. A web app (D56) is logged as its browser: its key holds the website's address.
 */
export function focusTracker(deps: FocusTrackerDeps): (reading: FocusReading, webApp: AppChoice | null) => void {
  const { switcher } = deps;
  let lastApp: string | null = null;
  let lastLine = '';

  const logOnce = (line: string) => {
    if (line !== lastLine) deps.log(line);
    lastLine = line;
  };

  return (reading, webApp) => {
    if (reading === null) {
      logOnce('focus: (no focused window)');
      lastApp = null;
      switcher.noFocus();
      return;
    }
    const { processName, title } = reading;
    const app = webApp ?? reading;
    const coreName = webApp !== null && deps.isKnown(webApp.processName) ? webApp.processName : processName;
    const mark = switcher.focusMark(coreName, title);
    logOnce(`focus: ${processName}${webApp === null ? '' : ' (web app)'}${mark === null ? '' : ` (${mark})`}`);
    if (app.processName !== lastApp) deps.onApp({ processName: app.processName, description: app.description });
    lastApp = app.processName;
    switcher.focus(coreName, title);
  };
}
