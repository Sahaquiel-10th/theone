import { createHash } from "node:crypto";
import type { OneKeyDevice } from "./types.js";

export const factorySerial = /^ONE-USB-F[0-9]{6}-[0-9]{4}$/i;
export const computerHash=(id:string)=>createHash("sha256").update("ONE-COMPUTER-V1\n"+id).digest("hex");
export function trustedComputer(key:OneKeyDevice,installationId:string) {
  if(key.volumeUUID===undefined)return !factorySerial.test(key.serialNumber) && !key.trustedInstallations;
  return Boolean(key.volumeUUID && key.trustedInstallations?.includes(computerHash(installationId)));
}
export function acceptsMedia(key:OneKeyDevice,installationId:string,volumeUUID:unknown) {
  return trustedComputer(key,installationId) && (key.volumeUUID===undefined || key.volumeUUID===volumeUUID);
}
