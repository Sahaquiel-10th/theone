import type { Express, RequestHandler } from "express";
import { asyncRoute } from "./middleware.js";
import type { OneKeyPresence } from "./oneKeyPresence.js";

/** Only a wake-up signal. Neither outcome can authorize any business request. */
export function installKeyPresenceWatch(app: Express, keyAuth: readonly RequestHandler[], presence: Pick<OneKeyPresence, "waitForDisconnect">) {
  app.get("/api/me/key-presence", ...keyAuth, asyncRoute(async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (res.destroyed) return;
    const controller = new AbortController();
    const stop = () => controller.abort();
    res.once("close", stop);
    try {
      const state = await presence.waitForDisconnect({
        deviceId: req.oneKeyDeviceId!, installationId: req.oneKeyInstallationId,
        userId: req.user!.id, workspaceId: req.workspaceId!
      }, controller.signal);
      if (!res.destroyed) res.json({ state });
    } finally {
      res.off("close", stop);
    }
  }));
}
