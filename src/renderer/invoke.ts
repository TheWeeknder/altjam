import type { Channel, Request, Response, Result } from '../shared/ipc.js';

/** Calls the main process. Never rejects: a broken IPC call becomes an error the user can read. */
export async function invoke<C extends Channel>(channel: C, request: Request<C>): Promise<Result<Response<C>>> {
  try {
    return await window.playapp.invoke(channel, request);
  } catch {
    return { ok: false, error: { code: 'internal', message: "playapp didn't answer. Try again, or restart it." } };
  }
}
